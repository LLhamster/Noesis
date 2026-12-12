package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.example.httpreading.common.messaging.BookIndexProducer;
import com.example.httpreading.domain.entity.BookCacheEntry;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.repository.BookCacheEntryRepository;

class BookCacheServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void fetchesFromDriveOnceThenServesFromLocalCacheAndTriggersAsyncRag() throws Exception {
        DocumentStorageService storage = new DocumentStorageService(tempDir.toString());
        GoogleDriveClient driveClient = mock(GoogleDriveClient.class);
        BookCacheEntryRepository repo = mock(BookCacheEntryRepository.class);
        BookIndexProducer producer = mock(BookIndexProducer.class);

        Map<Long, BookCacheEntry> store = new HashMap<>();
        when(repo.findById(any())).thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));
        when(repo.save(any())).thenAnswer(inv -> {
            BookCacheEntry entry = inv.getArgument(0);
            store.put(entry.getBookId(), entry);
            return entry;
        });
        when(repo.sumTotalCachedBytes()).thenReturn(0L);

        org.mockito.Mockito.doAnswer(inv -> {
            Path target = inv.getArgument(1);
            Files.writeString(target, "epub-binary-content");
            return null;
        }).when(driveClient).downloadFileToPath(eq("/Readest/books/abc/demo.epub"), any(Path.class));

        BookCacheService cacheService = new BookCacheService(storage, driveClient, repo, producer, 1024L * 1024L);
        Books book = new Books();
        book.setId(42L);
        book.setSourceFormat("epub");
        book.setCloudDrivePath("/Readest/books/abc/demo.epub");
        book.setParseStatus("PENDING");

        var first = cacheService.getOrFetchCachedBook(book);
        var second = cacheService.getOrFetchCachedBook(book);

        assertThat(Files.readString(first.path())).isEqualTo("epub-binary-content");
        assertThat(second.path()).isEqualTo(first.path());
        assertThat(store.get(42L).getHitCount()).isEqualTo(2L);
        verify(driveClient, times(1)).downloadFileToPath(eq("/Readest/books/abc/demo.epub"), any(Path.class));
        verify(producer, times(1)).sendRagIndexMessage(42L);
    }

    @Test
    void evictsOldestUnpinnedEntryWhenExceedingQuota() throws Exception {
        DocumentStorageService storage = new DocumentStorageService(tempDir.toString());
        GoogleDriveClient driveClient = mock(GoogleDriveClient.class);
        BookCacheEntryRepository repo = mock(BookCacheEntryRepository.class);
        BookIndexProducer producer = mock(BookIndexProducer.class);

        Path coldPath = storage.resolveRelativePath("cache/books/1/original.epub");
        Files.createDirectories(coldPath.getParent());
        Files.write(coldPath, new byte[12]);

        BookCacheEntry coldEntry = new BookCacheEntry();
        coldEntry.setBookId(1L);
        coldEntry.setRelativePath("cache/books/1/original.epub");
        coldEntry.setFileSizeBytes(12L);
        coldEntry.setHitCount(1L);
        coldEntry.setCreatedAt(LocalDateTime.now().minusHours(2));
        coldEntry.setLastAccessedAt(LocalDateTime.now().minusHours(2));
        coldEntry.setPinned(false);

        when(repo.findById(2L)).thenReturn(Optional.empty());
        when(repo.sumTotalCachedBytes()).thenReturn(12L);
        when(repo.findByPinnedFalseOrderByLastAccessedAtAscHitCountAsc()).thenReturn(List.of(coldEntry));
        when(repo.save(any())).thenAnswer(inv -> inv.getArgument(0));

        org.mockito.Mockito.doAnswer(inv -> {
            Path target = inv.getArgument(1);
            Files.write(target, new byte[10]);
            return null;
        }).when(driveClient).downloadFileToPath(eq("/Readest/books/new/hot.epub"), any(Path.class));

        BookCacheService cacheService = new BookCacheService(storage, driveClient, repo, producer, 15L);
        Books hotBook = new Books();
        hotBook.setId(2L);
        hotBook.setSourceFormat("epub");
        hotBook.setCloudDrivePath("/Readest/books/new/hot.epub");
        hotBook.setParseStatus("READY");

        var fetched = cacheService.getOrFetchCachedBook(hotBook);

        assertThat(fetched.contentLength()).isEqualTo(10L);
        assertThat(Files.exists(coldPath)).isFalse();
        verify(repo, times(1)).delete(coldEntry);
    }
}
