package com.example.httpreading.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.Executors;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import com.example.httpreading.service.ClientUpdateProxyService;
import com.sun.net.httpserver.HttpServer;

class ClientUpdateProxyControllerTest {

    @TempDir
    Path tempDir;

    private HttpServer mockServer;
    private ClientUpdateProxyService service;

    @AfterEach
    void tearDown() {
        if (service != null) {
            service.shutdown();
            service = null;
        }
        if (mockServer != null) {
            mockServer.stop(0);
            mockServer = null;
        }
    }

    @Test
    void servesCachedFileWithRangeSupport() throws Exception {
        service = new ClientUpdateProxyService(
                "LLhamster/Noesis",
                "https://github.com",
                300,
                tempDir,
                "",
                0,
                false,
                List.of());
        ClientUpdateProxyController controller = new ClientUpdateProxyController(service);

        Path cached = tempDir.resolve("v0.7.0").resolve("test.apk");
        Files.createDirectories(cached.getParent());
        Files.writeString(cached, "0123456789abcdef", StandardCharsets.UTF_8);

        // Full GET
        MockHttpServletRequest fullReq = new MockHttpServletRequest("GET", "/api/client/updates/download/v0.7.0/test.apk");
        MockHttpServletResponse fullResp = new MockHttpServletResponse();
        controller.downloadAsset("v0.7.0", "test.apk", fullReq, fullResp);

        assertThat(fullResp.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(fullResp.getHeader(HttpHeaders.ACCEPT_RANGES)).isEqualTo("bytes");
        assertThat(fullResp.getContentLengthLong()).isEqualTo(16L);
        assertThat(fullResp.getContentAsString()).isEqualTo("0123456789abcdef");

        // Range GET (bytes=0-0 probe used by tauriDownload)
        MockHttpServletRequest probeReq = new MockHttpServletRequest("GET", "/api/client/updates/download/v0.7.0/test.apk");
        probeReq.addHeader(HttpHeaders.RANGE, "bytes=0-0");
        MockHttpServletResponse probeResp = new MockHttpServletResponse();
        controller.downloadAsset("v0.7.0", "test.apk", probeReq, probeResp);

        assertThat(probeResp.getStatus()).isEqualTo(HttpStatus.PARTIAL_CONTENT.value());
        assertThat(probeResp.getHeader(HttpHeaders.ACCEPT_RANGES)).isEqualTo("bytes");
        assertThat(probeResp.getHeader(HttpHeaders.CONTENT_RANGE)).isEqualTo("bytes 0-0/16");
        assertThat(probeResp.getContentLengthLong()).isEqualTo(1L);
        assertThat(probeResp.getContentAsString()).isEqualTo("0");

        // Range GET slice
        MockHttpServletRequest sliceReq = new MockHttpServletRequest("GET", "/api/client/updates/download/v0.7.0/test.apk");
        sliceReq.addHeader(HttpHeaders.RANGE, "bytes=4-9");
        MockHttpServletResponse sliceResp = new MockHttpServletResponse();
        controller.downloadAsset("v0.7.0", "test.apk", sliceReq, sliceResp);

        assertThat(sliceResp.getStatus()).isEqualTo(HttpStatus.PARTIAL_CONTENT.value());
        assertThat(sliceResp.getHeader(HttpHeaders.CONTENT_RANGE)).isEqualTo("bytes 4-9/16");
        assertThat(sliceResp.getContentAsString()).isEqualTo("456789");

        // Unsatisfiable Range
        MockHttpServletRequest badRangeReq = new MockHttpServletRequest("GET", "/api/client/updates/download/v0.7.0/test.apk");
        badRangeReq.addHeader(HttpHeaders.RANGE, "bytes=99-120");
        MockHttpServletResponse badRangeResp = new MockHttpServletResponse();
        controller.downloadAsset("v0.7.0", "test.apk", badRangeReq, badRangeResp);

        assertThat(badRangeResp.getStatus()).isEqualTo(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE.value());
        assertThat(badRangeResp.getHeader(HttpHeaders.CONTENT_RANGE)).isEqualTo("bytes */16");
    }

    @Test
    void streamsUncachedAssetWithContentLengthAndAcceptRangesNone() throws Exception {
        byte[] payload = "streaming-installer-payload".getBytes(StandardCharsets.UTF_8);

        mockServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockServer.setExecutor(Executors.newCachedThreadPool());
        mockServer.createContext("/LLhamster/Noesis/releases/download/v0.7.0/live.apk", exchange -> {
            exchange.sendResponseHeaders(200, payload.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(payload);
                os.flush();
            }
        });
        mockServer.start();

        String baseUrl = "http://127.0.0.1:" + mockServer.getAddress().getPort();
        service = new ClientUpdateProxyService(
                "LLhamster/Noesis",
                baseUrl,
                300,
                tempDir,
                "",
                0,
                false,
                List.of());
        ClientUpdateProxyController controller = new ClientUpdateProxyController(service);

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/client/updates/download/v0.7.0/live.apk");
        MockHttpServletResponse resp = new MockHttpServletResponse();
        controller.downloadAsset("v0.7.0", "live.apk", req, resp);

        assertThat(resp.getStatus()).isEqualTo(HttpStatus.OK.value());
        assertThat(resp.getContentLengthLong()).isEqualTo(payload.length);
        assertThat(resp.getContentAsByteArray()).isEqualTo(payload);
    }
}
