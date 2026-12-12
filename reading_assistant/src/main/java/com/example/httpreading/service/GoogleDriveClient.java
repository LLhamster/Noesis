package com.example.httpreading.service;

import java.io.ByteArrayOutputStream;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.example.httpreading.common.web.ErrorCode;

/**
 * 服务端 Google Drive v3 客户端：通过 OAuth2 Refresh Token 与可选 Clash 代理访问云端书库。
 */
@Service
public class GoogleDriveClient {

    private static final Logger log = LoggerFactory.getLogger(GoogleDriveClient.class);
    private static final String DEFAULT_TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final String DEFAULT_API_BASE = "https://www.googleapis.com/drive/v3";
    private static final String DEFAULT_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
    private static final String FOLDER_MIME = "application/vnd.google-apps.folder";

    private final String clientId;
    private final String clientSecret;
    private final String refreshToken;
    private final String tokenUrl;
    private final String apiBaseUrl;
    private final String uploadBaseUrl;
    private final HttpClient httpClient;
    private final Map<String, String> folderIdCache = new ConcurrentHashMap<>();

    private volatile String cachedAccessToken;
    private volatile Instant accessTokenExpiresAt = Instant.EPOCH;

    @Autowired
    public GoogleDriveClient(
            @Value("${http-reading.cloud.google-drive.client-id:}") String clientId,
            @Value("${http-reading.cloud.google-drive.client-secret:}") String clientSecret,
            @Value("${http-reading.cloud.google-drive.refresh-token:}") String refreshToken,
            @Value("${http-reading.cloud.proxy-host:}") String proxyHost,
            @Value("${http-reading.cloud.proxy-port:0}") int proxyPort) {
        this(clientId, clientSecret, refreshToken, proxyHost, proxyPort,
                DEFAULT_TOKEN_URL, DEFAULT_API_BASE, DEFAULT_UPLOAD_BASE);
    }

    public GoogleDriveClient(
            String clientId,
            String clientSecret,
            String refreshToken,
            String proxyHost,
            int proxyPort,
            String tokenUrl,
            String apiBaseUrl,
            String uploadBaseUrl) {
        this.clientId = safeTrim(clientId);
        this.clientSecret = safeTrim(clientSecret);
        this.refreshToken = safeTrim(refreshToken);
        this.tokenUrl = stripTrailingSlash(tokenUrl);
        this.apiBaseUrl = stripTrailingSlash(apiBaseUrl);
        this.uploadBaseUrl = stripTrailingSlash(uploadBaseUrl);
        HttpClient.Builder builder = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .followRedirects(HttpClient.Redirect.NORMAL);
        if (proxyHost != null && !proxyHost.isBlank() && proxyPort > 0) {
            builder.proxy(ProxySelector.of(new InetSocketAddress(proxyHost.trim(), proxyPort)));
            log.info("GoogleDriveClient 已启用代理 {}:{}", proxyHost.trim(), proxyPort);
        }
        this.httpClient = builder.build();
    }

    public boolean isConfigured() {
        return !clientId.isEmpty() && !clientSecret.isEmpty() && !refreshToken.isEmpty();
    }

    public void downloadFileToPath(String drivePath, Path targetFile) {
        ensureConfigured();
        String fileId = resolveFileIdByPath(drivePath);
        if (fileId == null) {
            throw ErrorCode.RESOURCE_NOT_FOUND.toException("Google Drive 中未找到文件: " + drivePath);
        }
        String url = apiBaseUrl + "/files/" + encodeUrl(fileId) + "?alt=media";
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMinutes(5))
                .header("Authorization", "Bearer " + getAccessToken())
                .GET()
                .build();
        try {
            HttpResponse<InputStream> response = httpClient.send(request, HttpResponse.BodyHandlers.ofInputStream());
            if (response.statusCode() == 401) {
                invalidateAccessToken();
                HttpRequest retry = HttpRequest.newBuilder(URI.create(url))
                        .timeout(Duration.ofMinutes(5))
                        .header("Authorization", "Bearer " + getAccessToken())
                        .GET()
                        .build();
                response = httpClient.send(retry, HttpResponse.BodyHandlers.ofInputStream());
            }
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw ErrorCode.INTERNAL_ERROR.toException("从 Google Drive 下载失败: HTTP " + response.statusCode());
            }
            Files.createDirectories(targetFile.getParent());
            try (InputStream body = response.body()) {
                Files.copy(body, targetFile, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 下载被中断");
        } catch (IOException e) {
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 下载失败: " + e.getMessage());
        }
    }

    public String uploadFile(String drivePath, Path sourceFile, String mimeType) {
        ensureConfigured();
        List<String> segments = splitDrivePath(drivePath);
        if (segments.isEmpty()) {
            throw ErrorCode.BAD_REQUEST.toException("非法的 Google Drive 路径: " + drivePath);
        }
        String fileName = segments.get(segments.size() - 1);
        String parentId = ensureFolderPath(segments.subList(0, segments.size() - 1));

        String existingId = findChildId(parentId, fileName, false);
        String boundary = "----NoesisBoundary" + UUID.randomUUID().toString().replace("-", "");
        JSONObject metadata = new JSONObject();
        metadata.put("name", fileName);
        if (existingId == null) {
            metadata.put("parents", new JSONArray(List.of(parentId)));
        }

        byte[] multipartBody = buildMultipartBody(boundary, metadata.toString(), sourceFile, mimeType);
        String url = existingId == null
                ? uploadBaseUrl + "/files?uploadType=multipart&fields=id,name"
                : uploadBaseUrl + "/files/" + encodeUrl(existingId) + "?uploadType=multipart&fields=id,name";
        HttpRequest.Builder reqBuilder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMinutes(5))
                .header("Authorization", "Bearer " + getAccessToken())
                .header("Content-Type", "multipart/related; boundary=" + boundary);
        HttpRequest request = existingId == null
                ? reqBuilder.POST(HttpRequest.BodyPublishers.ofByteArray(multipartBody)).build()
                : reqBuilder.method("PATCH", HttpRequest.BodyPublishers.ofByteArray(multipartBody)).build();

        HttpResponse<String> response = sendStringWithTokenRetry(request, url, existingId == null ? "POST" : "PATCH",
                multipartBody, boundary);
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw ErrorCode.INTERNAL_ERROR.toException(
                    "上传到 Google Drive 失败: HTTP " + response.statusCode() + " - " + response.body());
        }
        return "/" + String.join("/", segments);
    }

    public List<DriveBookEntry> listReadestBooks() {
        ensureConfigured();
        String booksFolderId = resolveFolderId(List.of("Readest", "books"));
        if (booksFolderId == null) {
            return List.of();
        }
        List<DriveBookEntry> results = new ArrayList<>();
        for (DriveNode hashDir : listChildren(booksFolderId, true)) {
            for (DriveNode file : listChildren(hashDir.id(), false)) {
                String lower = file.name().toLowerCase(Locale.ROOT);
                if (lower.endsWith(".epub") || lower.endsWith(".pdf")) {
                    String path = "/Readest/books/" + hashDir.name() + "/" + file.name();
                    results.add(new DriveBookEntry(
                            file.id(),
                            file.name(),
                            path,
                            hashDir.name(),
                            file.md5Checksum(),
                            file.size()));
                }
            }
        }
        return results;
    }

    public String resolveFileIdByPath(String drivePath) {
        List<String> segments = splitDrivePath(drivePath);
        if (segments.isEmpty()) {
            return null;
        }
        String parentId = "root";
        for (int i = 0; i < segments.size(); i++) {
            boolean isFolder = i < segments.size() - 1;
            String key = parentId + "/" + segments.get(i) + (isFolder ? "/" : "");
            String cached = isFolder ? folderIdCache.get(key) : null;
            String id = cached != null ? cached : findChildId(parentId, segments.get(i), isFolder);
            if (id == null) {
                return null;
            }
            if (isFolder) {
                folderIdCache.put(key, id);
            }
            parentId = id;
        }
        return parentId;
    }

    private String resolveFolderId(List<String> segments) {
        String parentId = "root";
        for (String seg : segments) {
            String key = parentId + "/" + seg + "/";
            String id = folderIdCache.get(key);
            if (id == null) {
                id = findChildId(parentId, seg, true);
                if (id == null) {
                    return null;
                }
                folderIdCache.put(key, id);
            }
            parentId = id;
        }
        return parentId;
    }

    private String ensureFolderPath(List<String> segments) {
        String parentId = "root";
        for (String seg : segments) {
            String key = parentId + "/" + seg + "/";
            String id = folderIdCache.get(key);
            if (id == null) {
                id = findChildId(parentId, seg, true);
                if (id == null) {
                    id = createFolder(parentId, seg);
                }
                folderIdCache.put(key, id);
            }
            parentId = id;
        }
        return parentId;
    }

    private String createFolder(String parentId, String name) {
        JSONObject payload = new JSONObject();
        payload.put("name", name);
        payload.put("mimeType", FOLDER_MIME);
        payload.put("parents", new JSONArray(List.of(parentId)));
        String url = apiBaseUrl + "/files?fields=id";
        HttpResponse<String> response = sendJson(url, payload.toString());
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw ErrorCode.INTERNAL_ERROR.toException("创建 Google Drive 目录失败: HTTP " + response.statusCode());
        }
        return new JSONObject(response.body()).getString("id");
    }

    private String findChildId(String parentId, String name, boolean folderOnly) {
        String escapedName = name.replace("'", "\\'");
        StringBuilder q = new StringBuilder()
                .append("'").append(parentId).append("' in parents and name='").append(escapedName)
                .append("' and trashed=false");
        if (folderOnly) {
            q.append(" and mimeType='").append(FOLDER_MIME).append("'");
        } else {
            q.append(" and mimeType!='").append(FOLDER_MIME).append("'");
        }
        String url = apiBaseUrl + "/files?q=" + encodeUrl(q.toString()) + "&fields=files(id,name)&pageSize=1";
        HttpResponse<String> response = sendGet(url);
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            throw ErrorCode.INTERNAL_ERROR.toException("查询 Google Drive 失败: HTTP " + response.statusCode());
        }
        JSONArray files = new JSONObject(response.body()).optJSONArray("files");
        if (files == null || files.isEmpty()) {
            return null;
        }
        return files.getJSONObject(0).getString("id");
    }

    private List<DriveNode> listChildren(String parentId, boolean foldersOnly) {
        StringBuilder q = new StringBuilder()
                .append("'").append(parentId).append("' in parents and trashed=false");
        if (foldersOnly) {
            q.append(" and mimeType='").append(FOLDER_MIME).append("'");
        } else {
            q.append(" and mimeType!='").append(FOLDER_MIME).append("'");
        }
        List<DriveNode> nodes = new ArrayList<>();
        String pageToken = null;
        do {
            StringBuilder url = new StringBuilder(apiBaseUrl)
                    .append("/files?q=").append(encodeUrl(q.toString()))
                    .append("&fields=nextPageToken,files(id,name,md5Checksum,size)&pageSize=200");
            if (pageToken != null) {
                url.append("&pageToken=").append(encodeUrl(pageToken));
            }
            HttpResponse<String> response = sendGet(url.toString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw ErrorCode.INTERNAL_ERROR.toException("列出 Google Drive 文件失败: HTTP " + response.statusCode());
            }
            JSONObject json = new JSONObject(response.body());
            JSONArray files = json.optJSONArray("files");
            if (files != null) {
                for (int i = 0; i < files.length(); i++) {
                    JSONObject item = files.getJSONObject(i);
                    nodes.add(new DriveNode(
                            item.getString("id"),
                            item.getString("name"),
                            item.optString("md5Checksum", null),
                            item.optLong("size", 0L)));
                }
            }
            pageToken = json.has("nextPageToken") ? json.optString("nextPageToken", null) : null;
        } while (pageToken != null && !pageToken.isBlank());
        return nodes;
    }

    private synchronized String getAccessToken() {
        if (cachedAccessToken != null && Instant.now().isBefore(accessTokenExpiresAt.minusSeconds(60))) {
            return cachedAccessToken;
        }
        String form = "client_id=" + encodeUrl(clientId)
                + "&client_secret=" + encodeUrl(clientSecret)
                + "&refresh_token=" + encodeUrl(refreshToken)
                + "&grant_type=refresh_token";
        HttpRequest request = HttpRequest.newBuilder(URI.create(tokenUrl))
                .timeout(Duration.ofSeconds(20))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form))
                .build();
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw ErrorCode.INTERNAL_ERROR.toException(
                        "刷新 Google Drive Access Token 失败: HTTP " + response.statusCode());
            }
            JSONObject json = new JSONObject(response.body());
            String accessToken = json.getString("access_token");
            long expiresIn = json.optLong("expires_in", 3600L);
            cachedAccessToken = accessToken;
            accessTokenExpiresAt = Instant.now().plusSeconds(expiresIn);
            return accessToken;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ErrorCode.INTERNAL_ERROR.toException("刷新 Google Drive Token 被中断");
        } catch (IOException e) {
            throw ErrorCode.INTERNAL_ERROR.toException("刷新 Google Drive Token 网络异常: " + e.getMessage());
        }
    }

    private synchronized void invalidateAccessToken() {
        cachedAccessToken = null;
        accessTokenExpiresAt = Instant.EPOCH;
    }

    private HttpResponse<String> sendGet(String url) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("Authorization", "Bearer " + getAccessToken())
                .GET()
                .build();
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 401) {
                invalidateAccessToken();
                HttpRequest retry = HttpRequest.newBuilder(URI.create(url))
                        .timeout(Duration.ofSeconds(30))
                        .header("Authorization", "Bearer " + getAccessToken())
                        .GET()
                        .build();
                response = httpClient.send(retry, HttpResponse.BodyHandlers.ofString());
            }
            return response;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 请求被中断");
        } catch (IOException e) {
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 请求失败: " + e.getMessage());
        }
    }

    private HttpResponse<String> sendJson(String url, String jsonBody) {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30))
                .header("Authorization", "Bearer " + getAccessToken())
                .header("Content-Type", "application/json; charset=UTF-8")
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 401) {
                invalidateAccessToken();
                HttpRequest retry = HttpRequest.newBuilder(URI.create(url))
                        .timeout(Duration.ofSeconds(30))
                        .header("Authorization", "Bearer " + getAccessToken())
                        .header("Content-Type", "application/json; charset=UTF-8")
                        .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                        .build();
                response = httpClient.send(retry, HttpResponse.BodyHandlers.ofString());
            }
            return response;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 请求被中断");
        } catch (IOException e) {
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 请求失败: " + e.getMessage());
        }
    }

    private HttpResponse<String> sendStringWithTokenRetry(
            HttpRequest request, String url, String method, byte[] body, String boundary) {
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 401) {
                invalidateAccessToken();
                HttpRequest retry = HttpRequest.newBuilder(URI.create(url))
                        .timeout(Duration.ofMinutes(5))
                        .header("Authorization", "Bearer " + getAccessToken())
                        .header("Content-Type", "multipart/related; boundary=" + boundary)
                        .method(method, HttpRequest.BodyPublishers.ofByteArray(body))
                        .build();
                response = httpClient.send(retry, HttpResponse.BodyHandlers.ofString());
            }
            return response;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 上传被中断");
        } catch (IOException e) {
            throw ErrorCode.INTERNAL_ERROR.toException("Google Drive 上传失败: " + e.getMessage());
        }
    }

    private byte[] buildMultipartBody(String boundary, String metadataJson, Path sourceFile, String mimeType) {
        try {
            byte[] fileBytes = Files.readAllBytes(sourceFile);
            String resolvedMime = (mimeType != null && !mimeType.isBlank()) ? mimeType : "application/epub+zip";
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            String part1 = "--" + boundary + "\r\n"
                    + "Content-Type: application/json; charset=UTF-8\r\n\r\n"
                    + metadataJson + "\r\n"
                    + "--" + boundary + "\r\n"
                    + "Content-Type: " + resolvedMime + "\r\n\r\n";
            String tail = "\r\n--" + boundary + "--\r\n";
            out.write(part1.getBytes(StandardCharsets.UTF_8));
            out.write(fileBytes);
            out.write(tail.getBytes(StandardCharsets.UTF_8));
            return out.toByteArray();
        } catch (IOException e) {
            throw ErrorCode.INTERNAL_ERROR.toException("读取待上传书籍文件失败: " + e.getMessage());
        }
    }

    private void ensureConfigured() {
        if (!isConfigured()) {
            throw ErrorCode.INTERNAL_ERROR.toException("后端 Google Drive OAuth2 凭证未配置");
        }
    }

    private static List<String> splitDrivePath(String drivePath) {
        if (drivePath == null || drivePath.isBlank()) {
            return List.of();
        }
        String[] parts = drivePath.split("/");
        List<String> segments = new ArrayList<>();
        for (String part : parts) {
            if (!part.isBlank()) {
                segments.add(part);
            }
        }
        return segments;
    }

    private static String encodeUrl(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String safeTrim(String value) {
        return value == null ? "" : value.trim();
    }

    private static String stripTrailingSlash(String url) {
        String trimmed = safeTrim(url);
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private record DriveNode(String id, String name, String md5Checksum, long size) {}

    public record DriveBookEntry(
            String fileId,
            String filename,
            String drivePath,
            String folderHash,
            String md5Checksum,
            long sizeBytes) {}
}
