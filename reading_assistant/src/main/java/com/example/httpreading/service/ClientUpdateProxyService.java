package com.example.httpreading.service;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ProxySelector;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.example.httpreading.common.web.BusinessException;
import com.example.httpreading.common.web.ErrorCode;

import jakarta.annotation.PreDestroy;

/**
 * 代理 GitHub Releases 更新清单与安装包下载，并做本地磁盘缓存，
 * 让国内客户端无需 VPN 即可直接检查更新与下载安装包。
 *
 * <p>下载策略：
 * <ul>
 *   <li>缓存命中：直接返回本地磁盘文件（支持 Range 分片下载）。</li>
 *   <li>缓存未命中：后台单飞（singleflight）拉取 GitHub 安装包写入 {@code .part}，
 *       拿到上游响应头与 {@code Content-Length} 后立即向客户端边下边传（tail-stream），
 *       下载完成后原子重命名为正式缓存文件。</li>
 *   <li>清单预热：拉取 {@code latest.json} 后按平台优先级在后台单线程顺序预热常用平台安装包，
 *       且与客户端按需下载共享同一进行中的下载流，避免重复回源或相互阻塞。</li>
 * </ul>
 */
@Service
public class ClientUpdateProxyService {

    private static final Logger log = LoggerFactory.getLogger(ClientUpdateProxyService.class);
    private static final Pattern SAFE_SEGMENT = Pattern.compile("^[A-Za-z0-9._+-]{1,180}$");
    private static final String DEFAULT_GITHUB_BASE = "https://github.com";
    private static final String DEFAULT_PREWARM_PLATFORMS = "windows-x86_64,darwin-aarch64,android-arm64";
    private static final int PRODUCER_BUFFER_BYTES = 64 * 1024;
    private static final int STREAM_READ_BUFFER_BYTES = 128 * 1024;
    private static final Duration UPSTREAM_DOWNLOAD_TIMEOUT = Duration.ofMinutes(15);

    private final String githubRepo;
    private final String githubBaseUrl;
    private final Duration manifestCacheTtl;
    private final Path cacheDir;
    private final HttpClient httpClient;
    private final Pattern releaseDownloadPattern;
    private final boolean prewarmEnabled;
    private final List<String> defaultPrewarmPlatforms;

    private final ConcurrentHashMap<String, InFlightDownload> inFlightDownloads = new ConcurrentHashMap<>();
    private final Set<String> queuedPrewarmKeys = ConcurrentHashMap.newKeySet();
    private final ExecutorService downloadExecutor;
    private final ExecutorService prewarmExecutor;

    private volatile String cachedRawManifest;
    private volatile Instant cachedManifestAt = Instant.EPOCH;

    @Autowired
    public ClientUpdateProxyService(
            @Value("${http-reading.updates.github-repo:LLhamster/Noesis}") String githubRepo,
            @Value("${http-reading.updates.cache-ttl-seconds:300}") long cacheTtlSeconds,
            @Value("${http-reading.storage.base-dir:${http-reading.storage.root:/data/http-reading}}") String storageBaseDir,
            @Value("${http-reading.cloud.proxy-host:}") String proxyHost,
            @Value("${http-reading.cloud.proxy-port:0}") int proxyPort,
            @Value("${http-reading.updates.prewarm-enabled:true}") boolean prewarmEnabled,
            @Value("${http-reading.updates.prewarm-platforms:" + DEFAULT_PREWARM_PLATFORMS + "}") String prewarmPlatforms) {
        this(githubRepo, DEFAULT_GITHUB_BASE, cacheTtlSeconds,
                Path.of(storageBaseDir, "updates-cache"), proxyHost, proxyPort,
                prewarmEnabled, parsePlatformList(prewarmPlatforms));
    }

    public ClientUpdateProxyService(
            String githubRepo,
            String githubBaseUrl,
            long cacheTtlSeconds,
            Path cacheDir,
            String proxyHost,
            int proxyPort) {
        this(githubRepo, githubBaseUrl, cacheTtlSeconds, cacheDir, proxyHost, proxyPort,
                false, parsePlatformList(DEFAULT_PREWARM_PLATFORMS));
    }

    public ClientUpdateProxyService(
            String githubRepo,
            String githubBaseUrl,
            long cacheTtlSeconds,
            Path cacheDir,
            String proxyHost,
            int proxyPort,
            boolean prewarmEnabled,
            List<String> defaultPrewarmPlatforms) {
        this.githubRepo = githubRepo == null ? "" : githubRepo.trim();
        this.githubBaseUrl = stripTrailingSlash(githubBaseUrl == null ? DEFAULT_GITHUB_BASE : githubBaseUrl);
        this.manifestCacheTtl = Duration.ofSeconds(Math.max(10, cacheTtlSeconds));
        this.cacheDir = cacheDir.toAbsolutePath().normalize();
        this.releaseDownloadPattern = Pattern.compile(
                "^" + Pattern.quote(this.githubBaseUrl + "/" + this.githubRepo + "/releases/download/")
                        + "([^/]+)/([^/?#]+)$");
        this.prewarmEnabled = prewarmEnabled;
        this.defaultPrewarmPlatforms = defaultPrewarmPlatforms == null
                ? List.of()
                : List.copyOf(defaultPrewarmPlatforms);

        HttpClient.Builder builder = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .followRedirects(HttpClient.Redirect.NORMAL);
        if (proxyHost != null && !proxyHost.isBlank() && proxyPort > 0) {
            builder.proxy(ProxySelector.of(new InetSocketAddress(proxyHost.trim(), proxyPort)));
            log.info("ClientUpdateProxyService 已启用代理 {}:{}", proxyHost.trim(), proxyPort);
        }
        this.httpClient = builder.build();

        AtomicInteger downloadThreadSeq = new AtomicInteger(1);
        this.downloadExecutor = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "update-proxy-download-" + downloadThreadSeq.getAndIncrement());
            t.setDaemon(true);
            return t;
        });
        this.prewarmExecutor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "update-proxy-prewarm");
            t.setDaemon(true);
            return t;
        });
    }

    @PreDestroy
    public void shutdown() {
        prewarmExecutor.shutdownNow();
        downloadExecutor.shutdownNow();
    }

    public String fetchLatestManifest(String publicBaseUrl, boolean forceRefresh) {
        return fetchLatestManifest(publicBaseUrl, forceRefresh, null);
    }

    public String fetchLatestManifest(String publicBaseUrl, boolean forceRefresh, String platformHint) {
        String raw = loadRawManifest(forceRefresh);
        if (prewarmEnabled) {
            schedulePrewarmFromManifest(raw, platformHint);
        }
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
                AssetRef ref = parseReleaseAsset(entry.optString("url", ""));
                if (ref != null) {
                    String proxiedUrl = publicBaseUrl + "/api/client/updates/download/"
                            + encodePathSegment(ref.tag()) + "/" + encodePathSegment(ref.filename());
                    entry.put("url", proxiedUrl);
                }
            }
        }
        return manifest.toString();
    }

    /**
     * 打开安装包下载句柄：
     * <ul>
     *   <li>若本地已有完整缓存，立即返回缓存文件句柄；</li>
     *   <li>否则启动或复用进行中的 GitHub 回源下载，仅等待上游返回响应头后立即返回流式句柄。</li>
     * </ul>
     */
    public AssetDownloadHandle openAssetDownload(String tag, String filename) {
        Path target = resolveTargetPath(tag, filename);
        if (isNonEmptyFile(target)) {
            return AssetDownloadHandle.cached(target, safeFileSize(target));
        }

        InFlightDownload inFlight = startOrJoinDownload(tag, filename, target);
        if (inFlight == null) {
            return AssetDownloadHandle.cached(target, safeFileSize(target));
        }

        long contentLength = inFlight.awaitHeaders();
        if (inFlight.isMovedToTarget() && isNonEmptyFile(target)) {
            return AssetDownloadHandle.cached(target, safeFileSize(target));
        }
        return AssetDownloadHandle.streaming(inFlight, contentLength);
    }

    /**
     * 同步获取（或等待下载完成）本地缓存的安装包路径。
     */
    public Path getOrDownloadAsset(String tag, String filename) {
        Path target = resolveTargetPath(tag, filename);
        if (isNonEmptyFile(target)) {
            return target;
        }
        InFlightDownload inFlight = startOrJoinDownload(tag, filename, target);
        if (inFlight == null) {
            return target;
        }
        return inFlight.awaitCompletion();
    }

    /**
     * 解析清单并按优先级在后台单线程顺序预热安装包缓存。
     */
    void schedulePrewarmFromManifest(String rawManifest, String platformHint) {
        List<AssetRef> targets = resolvePrewarmAssets(rawManifest, platformHint);
        for (AssetRef asset : targets) {
            Path target;
            try {
                target = resolveTargetPath(asset.tag(), asset.filename());
            } catch (BusinessException ignored) {
                continue;
            }
            if (isNonEmptyFile(target)) {
                continue;
            }
            String lockKey = lockKey(asset.tag(), asset.filename());
            if (inFlightDownloads.containsKey(lockKey) || !queuedPrewarmKeys.add(lockKey)) {
                continue;
            }
            try {
                prewarmExecutor.execute(() -> {
                    try {
                        if (isNonEmptyFile(target)) {
                            return;
                        }
                        log.info("后台预热客户端更新包: {}/{}", asset.tag(), asset.filename());
                        InFlightDownload inFlight = startOrJoinDownload(asset.tag(), asset.filename(), target);
                        if (inFlight != null) {
                            inFlight.awaitCompletion();
                        }
                    } catch (Exception e) {
                        log.warn("后台预热客户端更新包失败 {}/{}: {}", asset.tag(), asset.filename(), e.getMessage());
                    } finally {
                        queuedPrewarmKeys.remove(lockKey);
                    }
                });
            } catch (RejectedExecutionException e) {
                queuedPrewarmKeys.remove(lockKey);
                log.debug("预热线程池已关闭，跳过预热 {}/{}", asset.tag(), asset.filename());
            }
        }
    }

    List<AssetRef> resolvePrewarmAssets(String rawManifest, String platformHint) {
        JSONObject manifest = new JSONObject(rawManifest);
        JSONObject platforms = manifest.optJSONObject("platforms");
        if (platforms == null || platforms.isEmpty()) {
            return List.of();
        }

        LinkedHashSet<String> prioritizedKeys = new LinkedHashSet<>();
        for (String hinted : inferPreferredPlatforms(platformHint)) {
            if (platforms.has(hinted)) {
                prioritizedKeys.add(hinted);
            }
        }
        for (String configured : defaultPrewarmPlatforms) {
            if (platforms.has(configured)) {
                prioritizedKeys.add(configured);
            }
        }

        Map<String, AssetRef> deduplicated = new LinkedHashMap<>();
        for (String key : prioritizedKeys) {
            JSONObject entry = platforms.optJSONObject(key);
            if (entry == null) {
                continue;
            }
            AssetRef ref = parseReleaseAsset(entry.optString("url", ""));
            if (ref != null) {
                deduplicated.putIfAbsent(lockKey(ref.tag(), ref.filename()), ref);
            }
        }
        return new ArrayList<>(deduplicated.values());
    }

    private List<String> inferPreferredPlatforms(String hint) {
        if (hint == null || hint.isBlank()) {
            return List.of();
        }
        String trimmed = hint.trim();
        String lower = trimmed.toLowerCase(Locale.ROOT);
        LinkedHashSet<String> keys = new LinkedHashSet<>();
        if (SAFE_SEGMENT.matcher(trimmed).matches() && (lower.startsWith("android-")
                || lower.startsWith("windows-")
                || lower.startsWith("darwin-")
                || lower.startsWith("linux-"))) {
            keys.add(trimmed);
        }
        if (lower.contains("android")) {
            keys.add("android-arm64");
        }
        if (lower.contains("windows") || lower.contains("win64") || lower.contains("win32")) {
            keys.add("windows-x86_64");
            keys.add("windows-x86_64-portable");
        }
        if (lower.contains("darwin") || lower.contains("mac os") || lower.contains("macos") || lower.contains("macintosh")) {
            keys.add("darwin-aarch64");
            keys.add("darwin-x86_64");
        }
        if (lower.contains("linux") && !lower.contains("android")) {
            keys.add("linux-x86_64-appimage");
        }
        return new ArrayList<>(keys);
    }

    private InFlightDownload startOrJoinDownload(String tag, String filename, Path target) {
        String key = lockKey(tag, filename);
        AtomicReference<InFlightDownload> newlyCreated = new AtomicReference<>();
        InFlightDownload active = inFlightDownloads.compute(key, (k, existing) -> {
            if (existing != null && !existing.isDone()) {
                return existing;
            }
            if (isNonEmptyFile(target)) {
                return null;
            }
            InFlightDownload created = new InFlightDownload(tag, filename, target);
            newlyCreated.set(created);
            return created;
        });

        InFlightDownload toStart = newlyCreated.get();
        if (toStart != null) {
            try {
                downloadExecutor.execute(() -> runDownload(key, toStart));
            } catch (RejectedExecutionException e) {
                BusinessException ex = ErrorCode.INTERNAL_ERROR.toException("更新下载服务正在关闭");
                toStart.markFailed(ex);
                inFlightDownloads.remove(key, toStart);
                throw ex;
            }
        }
        return active;
    }

    private void runDownload(String key, InFlightDownload download) {
        String url = githubBaseUrl + "/" + githubRepo + "/releases/download/"
                + encodePathSegment(download.tag) + "/" + encodePathSegment(download.filename);
        Path target = download.target;
        Path partFile = download.partFile;

        try {
            Files.createDirectories(target.getParent());
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(UPSTREAM_DOWNLOAD_TIMEOUT)
                    .header("User-Agent", "Noesis-Update-Proxy")
                    .GET()
                    .build();

            HttpResponse<InputStream> response = httpClient.send(request, HttpResponse.BodyHandlers.ofInputStream());
            int status = response.statusCode();
            if (status == 404) {
                closeQuietly(response.body());
                failDownload(download, ErrorCode.RESOURCE_NOT_FOUND.toException("未找到安装包: " + download.filename));
                return;
            }
            if (status < 200 || status >= 300) {
                closeQuietly(response.body());
                failDownload(download, ErrorCode.INTERNAL_ERROR.toException("下载安装包失败: HTTP " + status));
                return;
            }

            long contentLength = response.headers().firstValueAsLong("Content-Length").orElse(-1L);
            long written = 0L;

            try (InputStream in = response.body();
                 OutputStream out = Files.newOutputStream(partFile,
                         StandardOpenOption.CREATE,
                         StandardOpenOption.TRUNCATE_EXISTING,
                         StandardOpenOption.WRITE)) {
                download.markHeadersReady(contentLength);

                byte[] buffer = new byte[PRODUCER_BUFFER_BYTES];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (n == 0) {
                        continue;
                    }
                    out.write(buffer, 0, n);
                    written += n;
                    download.advanceBytesWritten(written);
                }
                out.flush();
            }

            if (written <= 0) {
                throw new IOException("上游返回空安装包");
            }
            if (contentLength > 0 && written != contentLength) {
                throw new IOException("安装包下载不完整: 预期 " + contentLength + " 字节，实际 " + written + " 字节");
            }

            download.promotePartToTarget();
            download.markCompleted();
            log.info("已缓存客户端更新包: {}/{} ({} bytes)", download.tag, download.filename, written);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            failDownload(download, ErrorCode.INTERNAL_ERROR.toException("下载安装包被中断"));
        } catch (BusinessException e) {
            failDownload(download, e);
        } catch (IOException e) {
            failDownload(download, ErrorCode.INTERNAL_ERROR.toException("下载安装包失败: " + e.getMessage()));
        } catch (RuntimeException e) {
            failDownload(download, ErrorCode.INTERNAL_ERROR.toException("下载安装包异常: " + e.getMessage()));
        } finally {
            inFlightDownloads.remove(key, download);
        }
    }

    private void failDownload(InFlightDownload download, BusinessException error) {
        download.cleanupPartAndFail(error);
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

    private Path resolveTargetPath(String tag, String filename) {
        validateSegment(tag, "无效的发布标签");
        validateSegment(filename, "无效的文件名");

        Path target = cacheDir.resolve(tag).resolve(filename).normalize();
        if (!target.startsWith(cacheDir)) {
            throw ErrorCode.BAD_REQUEST.toException("非法文件路径");
        }
        return target;
    }

    private AssetRef parseReleaseAsset(String originalUrl) {
        if (originalUrl == null || originalUrl.isBlank()) {
            return null;
        }
        Matcher matcher = releaseDownloadPattern.matcher(originalUrl);
        if (!matcher.matches()) {
            return null;
        }
        String tag = matcher.group(1);
        String filename = matcher.group(2);
        if (!isSafeSegment(tag) || !isSafeSegment(filename)) {
            return null;
        }
        return new AssetRef(tag, filename);
    }

    private static List<String> parsePlatformList(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        List<String> list = new ArrayList<>();
        for (String part : raw.split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) {
                list.add(trimmed);
            }
        }
        return list;
    }

    private static String lockKey(String tag, String filename) {
        return tag + "/" + filename;
    }

    private static boolean isNonEmptyFile(Path path) {
        try {
            return Files.isRegularFile(path) && Files.size(path) > 0;
        } catch (IOException e) {
            return false;
        }
    }

    private static long safeFileSize(Path path) {
        try {
            return Files.size(path);
        } catch (IOException e) {
            return -1L;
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

    private static void closeQuietly(InputStream in) {
        if (in == null) {
            return;
        }
        try {
            in.close();
        } catch (IOException ignored) {
        }
    }

    record AssetRef(String tag, String filename) {
    }

    public static final class AssetDownloadHandle {
        private final Path cachedFile;
        private final InFlightDownload inFlight;
        private final long contentLength;

        private AssetDownloadHandle(Path cachedFile, InFlightDownload inFlight, long contentLength) {
            this.cachedFile = cachedFile;
            this.inFlight = inFlight;
            this.contentLength = contentLength;
        }

        static AssetDownloadHandle cached(Path file, long size) {
            return new AssetDownloadHandle(file, null, size);
        }

        static AssetDownloadHandle streaming(InFlightDownload inFlight, long contentLength) {
            return new AssetDownloadHandle(null, inFlight, contentLength);
        }

        public boolean isCached() {
            return cachedFile != null;
        }

        public Path cachedFile() {
            return cachedFile;
        }

        public long contentLength() {
            return contentLength;
        }

        public void streamTo(OutputStream out) throws IOException {
            if (cachedFile != null) {
                Files.copy(cachedFile, out);
                out.flush();
                return;
            }
            inFlight.streamTo(out);
        }
    }

    static final class InFlightDownload {
        final String tag;
        final String filename;
        final Path target;
        final Path partFile;

        private final CompletableFuture<Long> headersFuture = new CompletableFuture<>();
        private final CompletableFuture<Path> completionFuture = new CompletableFuture<>();
        private final ReentrantReadWriteLock fileLock = new ReentrantReadWriteLock();
        private final Object progressMonitor = new Object();

        private volatile long bytesWritten = 0L;
        private volatile boolean movedToTarget = false;
        private volatile boolean completed = false;
        private volatile RuntimeException failure = null;

        InFlightDownload(String tag, String filename, Path target) {
            this.tag = tag;
            this.filename = filename;
            this.target = target;
            this.partFile = target.resolveSibling(filename + ".part");
        }

        boolean isDone() {
            return completed;
        }

        boolean isMovedToTarget() {
            return movedToTarget;
        }

        void markHeadersReady(long contentLength) {
            headersFuture.complete(contentLength);
        }

        void advanceBytesWritten(long totalWritten) {
            synchronized (progressMonitor) {
                this.bytesWritten = totalWritten;
                progressMonitor.notifyAll();
            }
        }

        void promotePartToTarget() throws IOException {
            fileLock.writeLock().lock();
            try {
                try {
                    Files.move(partFile, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
                } catch (AtomicMoveNotSupportedException e) {
                    Files.move(partFile, target, StandardCopyOption.REPLACE_EXISTING);
                }
                this.movedToTarget = true;
            } finally {
                fileLock.writeLock().unlock();
            }
        }

        void markCompleted() {
            synchronized (progressMonitor) {
                this.completed = true;
                progressMonitor.notifyAll();
            }
            completionFuture.complete(target);
        }

        void cleanupPartAndFail(RuntimeException error) {
            fileLock.writeLock().lock();
            try {
                this.failure = error;
                deleteQuietly(partFile);
            } finally {
                fileLock.writeLock().unlock();
            }
            markFailed(error);
        }

        void markFailed(RuntimeException error) {
            this.failure = error;
            synchronized (progressMonitor) {
                this.completed = true;
                progressMonitor.notifyAll();
            }
            headersFuture.completeExceptionally(error);
            completionFuture.completeExceptionally(error);
        }

        long awaitHeaders() {
            try {
                return headersFuture.join();
            } catch (CompletionException e) {
                throw unwrapFailure(e);
            }
        }

        Path awaitCompletion() {
            try {
                return completionFuture.join();
            } catch (CompletionException e) {
                throw unwrapFailure(e);
            }
        }

        void streamTo(OutputStream out) throws IOException {
            byte[] buffer = new byte[STREAM_READ_BUFFER_BYTES];
            long offset = 0L;
            while (true) {
                long available;
                boolean done;
                RuntimeException err;
                synchronized (progressMonitor) {
                    while (bytesWritten <= offset && !completed) {
                        try {
                            progressMonitor.wait(500);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                            throw new IOException("流式传输被中断", e);
                        }
                    }
                    available = bytesWritten;
                    done = completed;
                    err = failure;
                }

                if (err != null) {
                    throw new IOException("上游下载失败: " + err.getMessage(), err);
                }

                if (available > offset) {
                    int read = readChunk(offset, available - offset, buffer);
                    if (read > 0) {
                        out.write(buffer, 0, read);
                        out.flush();
                        offset += read;
                        continue;
                    }
                    if (done) {
                        throw new IOException("缓存文件读取提前结束: offset=" + offset + ", available=" + available);
                    }
                }

                if (done && offset >= available) {
                    break;
                }
            }
        }

        private int readChunk(long offset, long maxLen, byte[] buffer) throws IOException {
            int toRead = (int) Math.min(buffer.length, maxLen);
            fileLock.readLock().lock();
            try {
                if (failure != null) {
                    throw new IOException("上游下载失败: " + failure.getMessage(), failure);
                }
                Path source = movedToTarget ? target : partFile;
                try (FileChannel channel = FileChannel.open(source, StandardOpenOption.READ)) {
                    ByteBuffer bb = ByteBuffer.wrap(buffer, 0, toRead);
                    int totalRead = 0;
                    while (bb.hasRemaining()) {
                        int n = channel.read(bb, offset + totalRead);
                        if (n <= 0) {
                            break;
                        }
                        totalRead += n;
                    }
                    return totalRead;
                }
            } finally {
                fileLock.readLock().unlock();
            }
        }

        private static RuntimeException unwrapFailure(CompletionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof RuntimeException runtime) {
                return runtime;
            }
            return ErrorCode.INTERNAL_ERROR.toException(
                    "下载安装包失败: " + (cause != null ? cause.getMessage() : e.getMessage()));
        }
    }
}
