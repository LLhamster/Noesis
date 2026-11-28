package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class BatchImportScriptTest {

    @TempDir
    Path tempDir;

    @Test
    void parsesFilenameMetadataAndSkipsUnchangedFileOnSecondRun() throws Exception {
        Path books = Files.createDirectories(tempDir.resolve("books"));
        Files.writeString(
            books.resolve("乡土中国__费孝通__完结.epub"),
            "epub-content",
            StandardCharsets.UTF_8);

        Path fakeBin = Files.createDirectories(tempDir.resolve("bin"));
        Path callLog = tempDir.resolve("curl-calls.log");
        Path fakeCurl = fakeBin.resolve("curl");
        Files.writeString(fakeCurl, """
            #!/usr/bin/env bash
            printf '%s\n' "$*" >> "$CALL_LOG"
            if [[ "$*" == *"/api/admin/books/import-index/refresh"* ]]; then
              if grep -q 'file=@' "$CALL_LOG"; then
                printf '{"hashes":{"%s":101},"indexedCount":0,"missingSourceCount":0,"duplicateContentCount":0,"missingSourceBookIds":[]}\n' "$BOOK_HASH"
              else
                printf '%s\n' '{"hashes":{},"indexedCount":0,"missingSourceCount":0,"duplicateContentCount":0,"missingSourceBookIds":[]}'
              fi
            else
              printf '%s\n' '{"id":101,"title":"乡土中国","author":"费孝通","status":"完结","parseStatus":"SUCCESS","importDisposition":"IMPORTED"}'
            fi
            """, StandardCharsets.UTF_8);
        fakeCurl.toFile().setExecutable(true);

        ProcessResult first = runScript(books, fakeBin, callLog);
        ProcessResult second = runScript(books, fakeBin, callLog);

        assertThat(first.exitCode()).withFailMessage("%s", first.output()).isZero();
        assertThat(first.output())
            .contains("title: 乡土中国")
            .contains("author: 费孝通")
            .contains("status: 完结")
            .contains("imported bookId: 101");
        assertThat(second.exitCode()).withFailMessage("%s", second.output()).isZero();
        assertThat(second.output()).contains("UNCHANGED: 乡土中国__费孝通__完结.epub (bookId=101)");
        assertThat(Files.readString(books.resolve(".http-reading-import-state.tsv")))
            .contains("乡土中国__费孝通__完结.epub")
            .contains("\t101");

        long uploadCalls = Files.readAllLines(callLog).stream()
            .filter(line -> line.contains("/api/admin/books/import"))
            .filter(line -> !line.contains("/api/admin/books/import-index/refresh"))
            .count();
        assertThat(uploadCalls).isEqualTo(1);
    }

    @Test
    void resumesMultipleFilesFromStateRegardlessOfRowOrder() throws Exception {
        Path books = Files.createDirectories(tempDir.resolve("books"));
        Path first = books.resolve("甲 书__作者甲__完结.epub");
        Path second = books.resolve("乙书__作者乙__完结.epub");
        Files.writeString(first, "first-content");
        Files.writeString(second, "second-content-longer");
        String firstHash = contentHash("first-content");
        String secondHash = contentHash("second-content-longer");
        String state = "filename\tsize\tmtime\tsha256\tbookId\n";
        for (Path file : new Path[] {second, first}) {
            boolean isFirst = file.equals(first);
            state += "%s\t%d\t%d\t%s\t%d\n".formatted(file.getFileName(), Files.size(file),
                Files.getLastModifiedTime(file).toMillis() / 1000,
                isFirst ? firstHash : secondHash, isFirst ? 101 : 102);
        }
        Files.writeString(books.resolve(".http-reading-import-state.tsv"), state);
        Path fakeBin = Files.createDirectories(tempDir.resolve("bin"));
        Path callLog = tempDir.resolve("curl-calls.log");
        Path fakeCurl = fakeBin.resolve("curl");
        Files.writeString(fakeCurl, """
            #!/usr/bin/env bash
            printf '%%s\n' "$*" >> "$CALL_LOG"
            printf '%%s\n' '{"hashes":{"%s":101,"%s":102}}'
            """.formatted(firstHash, secondHash));
        fakeCurl.toFile().setExecutable(true);

        ProcessResult result = runScript(books, fakeBin, callLog);

        assertThat(result.exitCode()).withFailMessage("%s", result.output()).isZero();
        assertThat(result.output()).contains(
            "UNCHANGED: 甲 书__作者甲__完结.epub (bookId=101)",
            "UNCHANGED: 乙书__作者乙__完结.epub (bookId=102)");
        assertThat(Files.readAllLines(callLog)).hasSize(1);
    }

    private static String contentHash(String content) throws Exception {
        return HexFormat.of().formatHex(
            MessageDigest.getInstance("SHA-256").digest(content.getBytes(StandardCharsets.UTF_8)));
    }

    private ProcessResult runScript(Path books, Path fakeBin, Path callLog) throws Exception {
        Path script = Path.of("scripts/import-books-batch.sh").toAbsolutePath();
        ProcessBuilder builder = new ProcessBuilder(
            "bash",
            script.toString(),
            "--dir",
            books.toString(),
            "--filename-metadata");
        builder.redirectErrorStream(true);
        builder.environment().put("CALL_LOG", callLog.toString());
        builder.environment().put("BOOK_HASH", contentHash("epub-content"));
        builder.environment().put(
            "PATH",
            fakeBin + System.getProperty("path.separator") + System.getenv("PATH"));
        Process process = builder.start();
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        return new ProcessResult(process.waitFor(), output);
    }

    private record ProcessResult(int exitCode, String output) {
    }
}
