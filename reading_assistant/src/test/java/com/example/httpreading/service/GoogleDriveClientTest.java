package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.sun.net.httpserver.HttpServer;

class GoogleDriveClientTest {

    @TempDir
    Path tempDir;

    @Test
    void refreshesOAuthTokenAndDownloadsFileByPath() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = server.getAddress().getPort();
        String baseUrl = "http://127.0.0.1:" + port;

        server.createContext("/token", exchange -> {
            byte[] body = "{\"access_token\":\"acc-123\",\"expires_in\":3600}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.createContext("/drive/v3/files", exchange -> {
            String query = exchange.getRequestURI().getRawQuery();
            String path = exchange.getRequestURI().getPath();
            if ("/drive/v3/files/file-99".equals(path) && query != null && query.contains("alt=media")) {
                byte[] epub = "EPUB-BYTES".getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, epub.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(epub);
                }
                return;
            }
            String json;
            if (query != null && query.contains("demo.epub")) {
                json = "{\"files\":[{\"id\":\"file-99\",\"name\":\"demo.epub\"}]}";
            } else if (query != null && query.contains("Readest")) {
                json = "{\"files\":[{\"id\":\"dir-readest\",\"name\":\"Readest\"}]}";
            } else {
                json = "{\"files\":[{\"id\":\"dir-books\",\"name\":\"books\"}]}";
            }
            byte[] body = json.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        server.start();
        try {
            GoogleDriveClient client = new GoogleDriveClient(
                    "cid", "csec", "rtok", "", 0,
                    baseUrl + "/token", baseUrl + "/drive/v3", baseUrl + "/upload/drive/v3");

            Path target = tempDir.resolve("downloaded.epub");
            client.downloadFileToPath("/Readest/books/demo.epub", target);

            assertThat(Files.readString(target)).isEqualTo("EPUB-BYTES");
        } finally {
            server.stop(0);
        }
    }
}
