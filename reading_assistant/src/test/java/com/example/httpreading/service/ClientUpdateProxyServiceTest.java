package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;

import org.json.JSONObject;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.example.httpreading.common.web.BusinessException;

class ClientUpdateProxyServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void rewritesMatchingGithubReleaseUrlsToProxyEndpoints() {
        ClientUpdateProxyService service = new ClientUpdateProxyService(
                "LLhamster/Noesis",
                "https://github.com",
                300,
                tempDir,
                "",
                0);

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
        ClientUpdateProxyService service = new ClientUpdateProxyService(
                "LLhamster/Noesis",
                "https://github.com",
                300,
                tempDir,
                "",
                0);

        Path cached = tempDir.resolve("v0.6.3").resolve("Noesis_0.6.3_arm64.apk");
        Files.createDirectories(cached.getParent());
        Files.writeString(cached, "apk-bytes");

        Path result = service.getOrDownloadAsset("v0.6.3", "Noesis_0.6.3_arm64.apk");
        assertThat(result).isEqualTo(cached);
    }

    @Test
    void rejectsPathTraversalSegments() {
        ClientUpdateProxyService service = new ClientUpdateProxyService(
                "LLhamster/Noesis",
                "https://github.com",
                300,
                tempDir,
                "",
                0);

        assertThatThrownBy(() -> service.getOrDownloadAsset("../etc", "passwd"))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.getOrDownloadAsset("v0.6.3", "..\\secret.apk"))
                .isInstanceOf(BusinessException.class);
    }
}
