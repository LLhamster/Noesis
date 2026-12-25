package com.example.httpreading.api;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.service.ClientUpdateProxyService;
import com.example.httpreading.service.ClientUpdateProxyService.AssetDownloadHandle;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * 免 VPN 客户端更新代理：向局域网/Tailscale 客户端提供 latest.json 与边下边传 + 本地缓存的安装包下载。
 */
@RestController
@RequestMapping("/api/client/updates")
public class ClientUpdateProxyController {

    private static final Logger log = LoggerFactory.getLogger(ClientUpdateProxyController.class);
    private static final int FILE_COPY_BUFFER_BYTES = 128 * 1024;
    private static final String ASSET_CACHE_CONTROL = CacheControl.maxAge(Duration.ofDays(30))
            .cachePublic()
            .getHeaderValue();

    private final ClientUpdateProxyService updateProxyService;

    public ClientUpdateProxyController(ClientUpdateProxyService updateProxyService) {
        this.updateProxyService = updateProxyService;
    }

    @GetMapping(value = "/latest.json", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> latestManifest(
            @RequestParam(defaultValue = "false") boolean refresh,
            @RequestParam(required = false) String platform,
            HttpServletRequest request) {
        String baseUrl = resolvePublicBaseUrl(request);
        String platformHint = (platform != null && !platform.isBlank())
                ? platform.trim()
                : request.getHeader(HttpHeaders.USER_AGENT);
        String manifest = updateProxyService.fetchLatestManifest(baseUrl, refresh, platformHint);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .cacheControl(CacheControl.noCache())
                .body(manifest);
    }

    @GetMapping("/download/{tag}/{filename:.+}")
    public void downloadAsset(
            @PathVariable String tag,
            @PathVariable String filename,
            HttpServletRequest request,
            HttpServletResponse response) throws IOException {
        AssetDownloadHandle handle = updateProxyService.openAssetDownload(tag, filename);

        response.setContentType(MediaType.APPLICATION_OCTET_STREAM_VALUE);
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename(filename).build().toString());
        if (ASSET_CACHE_CONTROL != null) {
            response.setHeader(HttpHeaders.CACHE_CONTROL, ASSET_CACHE_CONTROL);
        }

        if (handle.isCached()) {
            serveCachedFile(handle.cachedFile(), handle.contentLength(), request, response);
            return;
        }

        response.setStatus(HttpStatus.OK.value());
        response.setHeader(HttpHeaders.ACCEPT_RANGES, "none");
        if (handle.contentLength() > 0) {
            response.setContentLengthLong(handle.contentLength());
        }
        response.flushBuffer();

        try {
            handle.streamTo(response.getOutputStream());
        } catch (IOException e) {
            if (e.getCause() instanceof com.example.httpreading.common.web.BusinessException) {
                log.warn("流式转发安装包时上游下载失败 {}/{}: {}", tag, filename, e.getMessage());
            } else {
                // 客户端主动断开（例如 Android/Portable 的 Range 探测连接断开或用户关闭弹窗）时静默结束，
                // 后台 Producer 会继续下载完成本地缓存。
                log.debug("流式转发安装包中断 {}/{}: {}", tag, filename, e.getMessage());
            }
        }
    }

    private void serveCachedFile(
            Path file,
            long fileSize,
            HttpServletRequest request,
            HttpServletResponse response) throws IOException {
        response.setHeader(HttpHeaders.ACCEPT_RANGES, "bytes");

        String rangeHeader = request.getHeader(HttpHeaders.RANGE);
        long start = 0L;
        long end = fileSize - 1;
        boolean partial = false;

        if (rangeHeader != null && !rangeHeader.isBlank() && fileSize > 0) {
            try {
                List<HttpRange> ranges = HttpRange.parseRanges(rangeHeader);
                if (ranges.size() == 1) {
                    HttpRange range = ranges.get(0);
                    start = range.getRangeStart(fileSize);
                    end = range.getRangeEnd(fileSize);
                    if (start >= fileSize || start > end) {
                        response.setStatus(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE.value());
                        response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes */" + fileSize);
                        return;
                    }
                    partial = true;
                }
            } catch (IllegalArgumentException e) {
                response.setStatus(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE.value());
                response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes */" + fileSize);
                return;
            }
        }

        long contentLength = fileSize > 0 ? (end - start + 1) : 0L;
        if (partial) {
            response.setStatus(HttpStatus.PARTIAL_CONTENT.value());
            response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + fileSize);
        } else {
            response.setStatus(HttpStatus.OK.value());
        }
        response.setContentLengthLong(contentLength);
        response.flushBuffer();

        if (contentLength <= 0) {
            return;
        }

        try {
            copyFileRange(file, start, contentLength, response.getOutputStream());
        } catch (IOException e) {
            log.debug("回传缓存安装包中断 {}: {}", file.getFileName(), e.getMessage());
        }
    }

    private static void copyFileRange(Path file, long start, long length, OutputStream out) throws IOException {
        byte[] buffer = new byte[FILE_COPY_BUFFER_BYTES];
        long remaining = length;
        long position = start;
        try (FileChannel channel = FileChannel.open(file, StandardOpenOption.READ)) {
            while (remaining > 0) {
                int toRead = (int) Math.min(buffer.length, remaining);
                ByteBuffer bb = ByteBuffer.wrap(buffer, 0, toRead);
                int read = channel.read(bb, position);
                if (read <= 0) {
                    break;
                }
                out.write(buffer, 0, read);
                position += read;
                remaining -= read;
            }
            out.flush();
        }
    }

    private String resolvePublicBaseUrl(HttpServletRequest request) {
        String forwardedProto = firstHeaderValue(request.getHeader("X-Forwarded-Proto"));
        String forwardedHost = firstHeaderValue(request.getHeader("X-Forwarded-Host"));
        String scheme = (forwardedProto != null && !forwardedProto.isBlank())
                ? forwardedProto
                : request.getScheme();
        if (forwardedHost != null && !forwardedHost.isBlank()) {
            return scheme + "://" + forwardedHost;
        }
        String hostHeader = request.getHeader(HttpHeaders.HOST);
        if (hostHeader != null && !hostHeader.isBlank()) {
            return scheme + "://" + hostHeader.trim();
        }
        int port = request.getServerPort();
        boolean isDefaultPort = ("http".equalsIgnoreCase(scheme) && port == 80)
                || ("https".equalsIgnoreCase(scheme) && port == 443);
        return scheme + "://" + request.getServerName() + (isDefaultPort ? "" : ":" + port);
    }

    private static String firstHeaderValue(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        int comma = raw.indexOf(',');
        return (comma >= 0 ? raw.substring(0, comma) : raw).trim();
    }
}
