package com.example.httpreading.service;

import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.example.httpreading.common.web.ErrorCode;

/**
 * 代理 GitHub Releases 更新清单与安装包下载，并做本地磁盘缓存，
 * 让国内客户端无需 VPN 即可直接检查更新与下载安装包。
 */
@Service
public class ClientUpdateProxyService {

    private static final Logger log = LoggerFactory.getLogger(ClientUpdateProxyService.class);
    private static final Pattern SAFE_SEGMENT = Pattern.compile("^[A-Za-z0-9._+-]{1,180}$");
    private static final String DEFAULT_GITHUB_BASE = "https://github.com";

    private final String githubRepo;
    private final String githubBaseUrl;
    private final Duration manifestCacheTtl;
    private final Path cacheDir;
    private final HttpClient httpClient;
    private final Pattern releaseDownloadPattern;
    private final Map<String, Object> downloadLocks = new ConcurrentHashMap<>();

    private volatile String cachedRawManifest;
    private volatile Instant cachedManifestAt = Instant.EPOCH;

    @Autowired
    public ClientUpdateProxyService(
            @Value("${http-reading.updates.github-repo:LLhamster/Noesis}") String githubRepo,
            @Value("${http-reading.updates.cache-ttl-seconds:300}") long cacheTtlSeconds,
            @Value("${http-reading.storage.base-dir:/data/http-reading}") String storageBaseDir,
            @Value("${http-reading.cloud.proxy-host:}") String proxyHost,
            @Value("${http-reading.cloud.proxy-port:0}") int proxyPort) {
        this(githubRepo, DEFAULT_GITHUB_BASE, cacheTtlSeconds,
                Path.of(storageBaseDir, "updates-cache"), proxyHost, proxyPort);
    }

    public ClientUpdateProxyService(
            String githubRepo,
            String githubBaseUrl,
            long cacheTtlSeconds,
            Path cacheDir,
            String proxyHost,
            int proxyPort) {
        this.githubRepo = githubRepo == null ? "" : githubRepo.trim();
        this.githubBaseUrl = stripTrailingSlash(githubBaseUrl == null ? DEFAULT_GITHUB_BASE : githubBaseUrl);
        this.manifestCacheTtl = Duration.ofSeconds(Math.max(10, cacheTtlSeconds));
        this.cacheDir = cacheDir.toAbsolutePath().normalize();
        this.releaseDownloadPattern = Pattern.compile(
                "^" + Pattern.quote(this.githubBaseUrl + "/" + this.githubRepo + "/releases/download/")
                        + "([^/]+)/([^/?#]+)$");

        HttpClient.Builder builder = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .followRedirects(HttpClient.Redirect.NORMAL);
        if (proxyHost != null && !proxyHost.isBlank() && proxyPort > 0) {
            builder.proxy(ProxySelector.of(new InetSocketAddress(proxyHost.trim(), proxyPort)));
            log.info("ClientUpdateProxyService 已启用代理 {}:{}", proxyHost.trim(), proxyPort);
        }
        this.httpClient = builder.build();
    }

    public String fetchLatestManifest(String publicBaseUrl, boolean forceRefresh) {
        String raw = loadRawManifest(forceRefresh);
        return rewriteManifestUrls(raw, stripTrailingSlash(publicBaseUrl));
    }

    String rewriteManifestUrls(String rawManifest, String publicBaseUrl) {
        JSONObject manifest = new JSONObject(rawManifest);
        JSONObject platforms = manifest.optJSONObject("platforms");
        if (platforms != null && publicBaseUrl != null && !publicBaseUrl.isBlank()) {
            for (String key : platforms.keySet()) {
                JSONObject entry = platforms.optJSONObject(key);
                if (entry == null) {
                    continue;
                }
                String originalUrl = entry.optString("url", "");
                Matcher matcher = releaseDownloadPattern.matcher(originalUrl);
                if (matcher.matches()) {
                    String tag = matcher.group(1);
                    String filename = matcher.group(2);
                    if (isSafeSegment(tag) && isSafeSegment(filename)) {
                        String proxiedUrl = publicBaseUrl + "/api/client/updates/download/"
                                + encodePathSegment(tag) + "/" + encodePathSegment(filename);
                        entry.put("url", proxiedUrl);
                    }
                }
            }
        }
        return manifest.toString();
    }

    public Path getOrDownloadAsset(String tag, String filename) {
        validateSegment(tag, "无效的发布标签");
        validateSegment(filename, "无效的文件名");

        Path target = cacheDir.resolve(tag).resolve(filename).normalize();
        if (!target.startsWith(cacheDir)) {
            throw ErrorCode.BAD_REQUEST.toException("非法文件路径");
        }
        if (isNonEmptyFile(target)) {
            return target;
        }

        String lockKey = tag + "/" + filename;
        Object lock = downloadLocks.computeIfAbsent(lockKey, k -> new Object());
        synchronized (lock) {
            if (isNonEmptyFile(target)) {
                return target;
            }
            downloadAssetFromGitHub(tag, filename, target);
            return target;
        }
    }

    private String loadRawManifest(boolean forceRefresh) {
        Instant now = Instant.now();
        String existing = cachedRawManifest;
        if (!forceRefresh && existing != null && now.isBefore(cachedManifestAt.plus(manifestCacheTtl))) {
            return existing;
        }

        String url = githubBaseUrl + "/" + githubRepo + "/releases/latest/download/latest.json";
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("Accept", "application/json")
                .header("User-Agent", "Noesis-Update-Proxy")
                .GET()
                .build();
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (response.statusCode() == 404) {
                throw ErrorCode.RESOURCE_NOT_FOUND.toException("未找到最新版本清单");
            }
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw ErrorCode.INTERNAL_ERROR.toException("拉取更新清单失败: HTTP " + response.statusCode());
            }
            String body = response.body();
            // 校验返回为合法 JSON
            new JSONObject(body);
            cachedRawManifest = body;
            cachedManifestAt = now;
            return body;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ErrorCode.INTERNAL_ERROR.toException("拉取更新清单被中断");
        } catch (IOException e) {
            if (existing != null) {
                log.warn("拉取最新更新清单失败，降级使用本地缓存: {}", e.getMessage());
                return existing;
            }
            throw ErrorCode.INTERNAL_ERROR.toException("无法连接 GitHub 获取更新清单: " + e.getMessage());
        }
    }

    private void downloadAssetFromGitHub(String tag, String filename, Path target) {
        String url = githubBaseUrl + "/" + githubRepo + "/releases/download/"
                + encodePathSegment(tag) + "/" + encodePathSegment(filename);
        Path tempFile = target.resolveSibling(filename + ".part");
        try {
            Files.createDirectories(target.getParent());
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofMinutes(10))
                    .header("User-Agent", "Noesis-Update-Proxy")
                    .GET()
                    .build();
            HttpResponse<InputStream> response = httpClient.send(request, HttpResponse.BodyHandlers.ofInputStream());
            if (response.statusCode() == 404) {
                throw ErrorCode.RESOURCE_NOT_FOUND.toException("未找到安装包: " + filename);
            }
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw ErrorCode.INTERNAL_ERROR.toException("下载安装包失败: HTTP " + response.statusCode());
            }
            try (InputStream in = response.body()) {
                Files.copy(in, tempFile, StandardCopyOption.REPLACE_EXISTING);
            }
            Files.move(tempFile, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            log.info("已缓存客户端更新包: {}/{}", tag, filename);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            deleteQuietly(tempFile);
            throw ErrorCode.INTERNAL_ERROR.toException("下载安装包被中断");
        } catch (IOException e) {
            deleteQuietly(tempFile);
            throw ErrorCode.INTERNAL_ERROR.toException("下载安装包失败: " + e.getMessage());
        }
    }

    private static boolean isNonEmptyFile(Path path) {
        try {
            return Files.isRegularFile(path) && Files.size(path) > 0;
        } catch (IOException e) {
            return false;
        }
    }

    private static void validateSegment(String value, String errorMessage) {
        if (!isSafeSegment(value)) {
            throw ErrorCode.BAD_REQUEST.toException(errorMessage);
        }
    }

    private static boolean isSafeSegment(String value) {
        return value != null && !value.contains("..") && SAFE_SEGMENT.matcher(value).matches();
    }

    private static String encodePathSegment(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String stripTrailingSlash(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private static void deleteQuietly(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException ignored) {
        }
    }
}
