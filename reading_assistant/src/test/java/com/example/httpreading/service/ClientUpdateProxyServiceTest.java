package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.json.JSONObject;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.example.httpreading.common.web.BusinessException;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.service.ClientUpdateProxyService.AssetDownloadHandle;
import com.sun.net.httpserver.HttpServer;

class ClientUpdateProxyServiceTest {

    @TempDir
    Path tempDir;

    private HttpServer mockServer;
    private ClientUpdateProxyService activeService;

    @AfterEach
    void tearDown() {
        if (activeService != null) {
            activeService.shutdown();
            activeService = null;
        }
        if (mockServer != null) {
            mockServer.stop(0);
            mockServer = null;
        }
    }

    @Test
    void rewritesMatchingGithubReleaseUrlsToProxyEndpoints() {
        ClientUpdateProxyService service = createService("https://github.com", false, List.of());

        String raw = """
                {
                  "version": "0.6.3",
                  "notes": "Fix sync",
                  "pub_date": "2026-12-19T00:00:00Z",
                  "platforms": {
                    "android-arm64": {
                      "signature": "sig-android",
                      "url": "https://github.com/LLhamster/Noesis/releases/download/v0.6.3/Noesis_0.6.3_arm64.apk"
                    },
                    "darwin-aarch64": {
                      "signature": "sig-mac",
                      "url": "https://github.com/LLhamster/Noesis/releases/download/v0.6.3/Noesis_aarch64.app.tar.gz"
                    },
                    "other": {
                      "signature": "sig-other",
                      "url": "https://example.com/other.bin"
                    }
                  }
                }
                """;

        String rewritten = service.rewriteManifestUrls(raw, "http://100.92.250.35:8090");
        JSONObject parsed = new JSONObject(rewritten);
        JSONObject platforms = parsed.getJSONObject("platforms");

        assertThat(platforms.getJSONObject("android-arm64").getString("url"))
                .isEqualTo("http://100.92.250.35:8090/api/client/updates/download/v0.6.3/Noesis_0.6.3_arm64.apk");
        assertThat(platforms.getJSONObject("android-arm64").getString("signature"))
                .isEqualTo("sig-android");
        assertThat(platforms.getJSONObject("darwin-aarch64").getString("url"))
                .isEqualTo("http://100.92.250.35:8090/api/client/updates/download/v0.6.3/Noesis_aarch64.app.tar.gz");
        assertThat(platforms.getJSONObject("other").getString("url"))
                .isEqualTo("https://example.com/other.bin");
    }

    @Test
    void returnsCachedAssetWithoutHittingNetwork() throws Exception {
        ClientUpdateProxyService service = createService("https://github.com", false, List.of());

        Path cached = tempDir.resolve("v0.6.3").resolve("Noesis_0.6.3_arm64.apk");
        Files.createDirectories(cached.getParent());
        Files.writeString(cached, "apk-bytes");

        Path result = service.getOrDownloadAsset("v0.6.3", "Noesis_0.6.3_arm64.apk");
        assertThat(result).isEqualTo(cached);

        AssetDownloadHandle handle = service.openAssetDownload("v0.6.3", "Noesis_0.6.3_arm64.apk");
        assertThat(handle.isCached()).isTrue();
        assertThat(handle.contentLength()).isEqualTo("apk-bytes".length());
    }

    @Test
    void rejectsPathTraversalSegments() {
        ClientUpdateProxyService service = createService("https://github.com", false, List.of());

        assertThatThrownBy(() -> service.getOrDownloadAsset("../etc", "passwd"))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.getOrDownloadAsset("v0.6.3", "..\\secret.apk"))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.openAssetDownload("../etc", "passwd"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void streamsBytesToClientBeforeUpstreamFinishesAndCachesResult() throws Exception {
        byte[] chunk1 = filledBytes(64 * 1024, (byte) 'A');
        byte[] chunk2 = filledBytes(64 * 1024, (byte) 'B');
        byte[] expected = concat(chunk1, chunk2);

        CountDownLatch allowChunk2 = new CountDownLatch(1);
        CountDownLatch clientReceivedChunk1 = new CountDownLatch(1);

        mockServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockServer.setExecutor(Executors.newCachedThreadPool());
        mockServer.createContext("/LLhamster/Noesis/releases/download/v0.7.0/app.apk", exchange -> {
            exchange.sendResponseHeaders(200, expected.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(chunk1);
                os.flush();
                try {
                    allowChunk2.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                os.write(chunk2);
                os.flush();
            }
        });
        mockServer.start();

        String baseUrl = "http://127.0.0.1:" + mockServer.getAddress().getPort();
        ClientUpdateProxyService service = createService(baseUrl, false, List.of());

        AssetDownloadHandle handle = service.openAssetDownload("v0.7.0", "app.apk");
        assertThat(handle.isCached()).isFalse();
        assertThat(handle.contentLength()).isEqualTo(expected.length);

        ByteArrayOutputStream received = new ByteArrayOutputStream();
        OutputStream trackingOut = new OutputStream() {
            @Override
            public void write(int b) {
                received.write(b);
                if (received.size() >= chunk1.length) {
                    clientReceivedChunk1.countDown();
                }
            }

            @Override
            public void write(byte[] b, int off, int len) {
                received.write(b, off, len);
                if (received.size() >= chunk1.length) {
                    clientReceivedChunk1.countDown();
                }
            }
        };

        ExecutorService clientPool = Executors.newSingleThreadExecutor();
        try {
            Future<?> streamFuture = clientPool.submit(() -> {
                try {
                    handle.streamTo(trackingOut);
                } catch (IOException e) {
                    throw new RuntimeException(e);
                }
            });

            // 验证在上游还没发送 chunk2 之前，客户端就已经收到了 chunk1（不再干等 0 MB）
            assertThat(clientReceivedChunk1.await(5, TimeUnit.SECONDS)).isTrue();
            assertThat(received.size()).isGreaterThanOrEqualTo(chunk1.length);
            assertThat(streamFuture.isDone()).isFalse();

            allowChunk2.countDown();
            streamFuture.get(10, TimeUnit.SECONDS);

            assertThat(received.toByteArray()).isEqualTo(expected);
            Path cached = tempDir.resolve("v0.7.0").resolve("app.apk");
            awaitCondition(() -> Files.exists(cached), 5000);
            assertThat(Files.readAllBytes(cached)).isEqualTo(expected);
            assertThat(Files.exists(cached.resolveSibling("app.apk.part"))).isFalse();
        } finally {
            allowChunk2.countDown();
            clientPool.shutdownNow();
        }
    }

    @Test
    void sharesSingleUpstreamDownloadAcrossConcurrentClientsAndSurvivesClientAbort() throws Exception {
        byte[] chunk1 = filledBytes(32 * 1024, (byte) 'X');
        byte[] chunk2 = filledBytes(32 * 1024, (byte) 'Y');
        byte[] expected = concat(chunk1, chunk2);

        AtomicInteger upstreamHits = new AtomicInteger(0);
        CountDownLatch allowChunk2 = new CountDownLatch(1);
        CountDownLatch abortClientDone = new CountDownLatch(1);

        mockServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockServer.setExecutor(Executors.newCachedThreadPool());
        mockServer.createContext("/LLhamster/Noesis/releases/download/v0.7.0/shared.apk", exchange -> {
            upstreamHits.incrementAndGet();
            exchange.sendResponseHeaders(200, expected.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(chunk1);
                os.flush();
                try {
                    allowChunk2.await(10, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
                os.write(chunk2);
                os.flush();
            }
        });
        mockServer.start();

        String baseUrl = "http://127.0.0.1:" + mockServer.getAddress().getPort();
        ClientUpdateProxyService service = createService(baseUrl, false, List.of());

        AssetDownloadHandle handle1 = service.openAssetDownload("v0.7.0", "shared.apk");
        AssetDownloadHandle handle2 = service.openAssetDownload("v0.7.0", "shared.apk");
        assertThat(upstreamHits.get()).isEqualTo(1);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            // 客户端 1 读取第一块后主动断开（模拟 Android Range 探测断开或用户取消）
            Future<?> abortedClient = pool.submit(() -> {
                assertThatThrownBy(() -> handle1.streamTo(new OutputStream() {
                    @Override
                    public void write(int b) throws IOException {
                        abortClientDone.countDown();
                        throw new IOException("client aborted");
                    }

                    @Override
                    public void write(byte[] b, int off, int len) throws IOException {
                        abortClientDone.countDown();
                        throw new IOException("client aborted");
                    }
                })).isInstanceOf(IOException.class);
            });

            ByteArrayOutputStream client2Bytes = new ByteArrayOutputStream();
            Future<?> normalClient = pool.submit(() -> {
                try {
                    handle2.streamTo(client2Bytes);
                } catch (IOException e) {
                    throw new RuntimeException(e);
                }
            });

            assertThat(abortClientDone.await(5, TimeUnit.SECONDS)).isTrue();
            abortedClient.get(5, TimeUnit.SECONDS);

            allowChunk2.countDown();
            normalClient.get(10, TimeUnit.SECONDS);

            assertThat(client2Bytes.toByteArray()).isEqualTo(expected);
            assertThat(upstreamHits.get()).isEqualTo(1);
            Path cached = tempDir.resolve("v0.7.0").resolve("shared.apk");
            awaitCondition(() -> Files.exists(cached), 5000);
            assertThat(Files.readAllBytes(cached)).isEqualTo(expected);
        } finally {
            allowChunk2.countDown();
            pool.shutdownNow();
        }
    }

    @Test
    void returnsNotFoundErrorAndCleansUpOnUpstreamFailure() throws Exception {
        mockServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockServer.setExecutor(Executors.newCachedThreadPool());
        mockServer.createContext("/LLhamster/Noesis/releases/download/v0.7.0/missing.apk", exchange -> {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        mockServer.createContext("/LLhamster/Noesis/releases/download/v0.7.0/truncated.apk", exchange -> {
            exchange.sendResponseHeaders(200, 1024);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write("short".getBytes(StandardCharsets.UTF_8));
            }
        });
        mockServer.start();

        String baseUrl = "http://127.0.0.1:" + mockServer.getAddress().getPort();
        ClientUpdateProxyService service = createService(baseUrl, false, List.of());

        assertThatThrownBy(() -> service.openAssetDownload("v0.7.0", "missing.apk"))
                .isInstanceOf(BusinessException.class)
                .satisfies(ex -> assertThat(((BusinessException) ex).getCode())
                        .isEqualTo(ErrorCode.RESOURCE_NOT_FOUND.getCode()));

        assertThatThrownBy(() -> service.getOrDownloadAsset("v0.7.0", "truncated.apk"))
                .isInstanceOf(BusinessException.class);

        Path target = tempDir.resolve("v0.7.0").resolve("truncated.apk");
        assertThat(Files.exists(target)).isFalse();
        assertThat(Files.exists(target.resolveSibling("truncated.apk.part"))).isFalse();
    }

    @Test
    void prewarmsPrioritizedAssetsSequentiallyInBackgroundWhenFetchingManifest() throws Exception {
        List<String> requestedFiles = new CopyOnWriteArrayList<>();

        mockServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockServer.setExecutor(Executors.newCachedThreadPool());
        String baseUrl = "http://127.0.0.1:" + mockServer.getAddress().getPort();

        String manifestJson = """
                {
                  "version": "0.7.0",
                  "notes": "Release 0.7.0",
                  "pub_date": "2026-12-25T00:00:00Z",
                  "platforms": {
                    "windows-x86_64": {
                      "signature": "sig-win",
                      "url": "%s/LLhamster/Noesis/releases/download/v0.7.0/Noesis_0.7.0_x64.exe"
                    },
                    "darwin-aarch64": {
                      "signature": "sig-mac",
                      "url": "%s/LLhamster/Noesis/releases/download/v0.7.0/Noesis_universal.app.tar.gz"
                    },
                    "darwin-x86_64": {
                      "signature": "sig-mac",
                      "url": "%s/LLhamster/Noesis/releases/download/v0.7.0/Noesis_universal.app.tar.gz"
                    },
                    "android-arm64": {
                      "signature": "sig-android",
                      "url": "%s/LLhamster/Noesis/releases/download/v0.7.0/Noesis_0.7.0_arm64.apk"
                    },
                    "android-legacy": {
                      "signature": "sig-legacy",
                      "url": "%s/LLhamster/Noesis/releases/download/v0.7.0/Noesis_0.7.0_legacy.apk"
                    }
                  }
                }
                """.formatted(baseUrl, baseUrl, baseUrl, baseUrl, baseUrl);

        mockServer.createContext("/LLhamster/Noesis/releases/latest/download/latest.json", exchange -> {
            byte[] body = manifestJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        mockServer.createContext("/LLhamster/Noesis/releases/download/v0.7.0/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            String filename = path.substring(path.lastIndexOf('/') + 1);
            requestedFiles.add(filename);
            byte[] body = ("payload-" + filename).getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        mockServer.start();

        ClientUpdateProxyService service = createService(
                baseUrl,
                true,
                List.of("windows-x86_64", "darwin-aarch64", "android-arm64"));

        // Android 设备请求 latest.json：应优先预热 android-arm64，随后顺序预热 windows 与 darwin（并跳过未配置的 legacy）
        String rewritten = service.fetchLatestManifest(
                "http://100.92.250.35:8090",
                true,
                "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
        assertThat(rewritten).contains("http://100.92.250.35:8090/api/client/updates/download/v0.7.0/Noesis_0.7.0_arm64.apk");

        awaitCondition(() -> requestedFiles.size() >= 3
                && Files.exists(tempDir.resolve("v0.7.0").resolve("Noesis_0.7.0_arm64.apk"))
                && Files.exists(tempDir.resolve("v0.7.0").resolve("Noesis_0.7.0_x64.exe"))
                && Files.exists(tempDir.resolve("v0.7.0").resolve("Noesis_universal.app.tar.gz")), 8000);

        assertThat(requestedFiles).containsExactly(
                "Noesis_0.7.0_arm64.apk",
                "Noesis_0.7.0_x64.exe",
                "Noesis_universal.app.tar.gz");
        assertThat(Files.exists(tempDir.resolve("v0.7.0").resolve("Noesis_0.7.0_legacy.apk"))).isFalse();
    }

    private ClientUpdateProxyService createService(
            String githubBaseUrl,
            boolean prewarmEnabled,
            List<String> prewarmPlatforms) {
        activeService = new ClientUpdateProxyService(
                "LLhamster/Noesis",
                githubBaseUrl,
                300,
                tempDir,
                "",
                0,
                prewarmEnabled,
                prewarmPlatforms);
        return activeService;
    }

    private static byte[] filledBytes(int len, byte value) {
        byte[] bytes = new byte[len];
        Arrays.fill(bytes, value);
        return bytes;
    }

    private static byte[] concat(byte[] a, byte[] b) {
        byte[] out = new byte[a.length + b.length];
        System.arraycopy(a, 0, out, 0, a.length);
        System.arraycopy(b, 0, out, a.length, b.length);
        return out;
    }

    private static void awaitCondition(Check check, long timeoutMs) throws Exception {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (System.currentTimeMillis() < deadline) {
            if (check.evaluate()) {
                return;
            }
            Thread.sleep(25);
        }
        assertThat(check.evaluate()).as("condition timed out after %d ms", timeoutMs).isTrue();
    }

    @FunctionalInterface
    private interface Check {
        boolean evaluate() throws Exception;
    }
}
