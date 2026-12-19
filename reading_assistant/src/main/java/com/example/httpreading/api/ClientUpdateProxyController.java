package com.example.httpreading.api;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.service.ClientUpdateProxyService;

import jakarta.servlet.http.HttpServletRequest;

/**
 * 免 VPN 客户端更新代理：向局域网/Tailscale 客户端提供 latest.json 与本地缓存的安装包下载。
 */
@RestController
@RequestMapping("/api/client/updates")
public class ClientUpdateProxyController {

    private final ClientUpdateProxyService updateProxyService;

    public ClientUpdateProxyController(ClientUpdateProxyService updateProxyService) {
        this.updateProxyService = updateProxyService;
    }

    @GetMapping(value = "/latest.json", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> latestManifest(
            @RequestParam(defaultValue = "false") boolean refresh,
            HttpServletRequest request) {
        String baseUrl = resolvePublicBaseUrl(request);
        String manifest = updateProxyService.fetchLatestManifest(baseUrl, refresh);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .cacheControl(CacheControl.noCache())
                .body(manifest);
    }

    @GetMapping("/download/{tag}/{filename:.+}")
    public ResponseEntity<Resource> downloadAsset(
            @PathVariable String tag,
            @PathVariable String filename) throws IOException {
        Path cachedFile = updateProxyService.getOrDownloadAsset(tag, filename);
        long size = Files.size(cachedFile);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentLength(size);
        headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
        return ResponseEntity.ok()
                .headers(headers)
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
                .body(new FileSystemResource(cachedFile));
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
