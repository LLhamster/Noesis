package com.example.httpreading.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.example.httpreading.common.messaging.BookIndexProducer;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.BookCacheEntry;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.repository.BookCacheEntryRepository;

/**
 * 云端书籍本地 10GB 缓存服务：单飞拉取、命中计数与 LRU/热度淘汰。
 */
@Service
public class BookCacheService {

    private static final Logger log = LoggerFactory.getLogger(BookCacheService.class);

    private final DocumentStorageService documentStorageService;
    private final GoogleDriveClient googleDriveClient;
    private final BookCacheEntryRepository cacheEntryRepository;
    private final BookIndexProducer bookIndexProducer;
    private final long maxCacheBytes;
    private final ConcurrentHashMap<Long, Object> bookLocks = new ConcurrentHashMap<>();

    public BookCacheService(
            DocumentStorageService documentStorageService,
            GoogleDriveClient googleDriveClient,
            BookCacheEntryRepository cacheEntryRepository,
            BookIndexProducer bookIndexProducer,
            @Value("${http-reading.cache.max-bytes:10737418240}") long maxCacheBytes) {
        this.documentStorageService = documentStorageService;
        this.googleDriveClient = googleDriveClient;
        this.cacheEntryRepository = cacheEntryRepository;
        this.bookIndexProducer = bookIndexProducer;
        this.maxCacheBytes = maxCacheBytes;
    }

    public DocumentStorageService.StoredSourceFile getOrFetchCachedBook(Books book) {
        if (book == null || book.getId() == null) {
            throw ErrorCode.BOOK_NOT_FOUND.toException();
        }
        Long bookId = book.getId();
        var hit = tryCacheHit(bookId);
        if (hit != null) {
            return hit;
        }

        Object lock = bookLocks.computeIfAbsent(bookId, id -> new Object());
        synchronized (lock) {
            var doubleCheck = tryCacheHit(bookId);
            if (doubleCheck != null) {
                return doubleCheck;
            }
            if (book.getCloudDrivePath() == null || book.getCloudDrivePath().isBlank()) {
                throw ErrorCode.RESOURCE_NOT_FOUND.toException("该书没有可用的云端路径");
            }

            String ext = resolveExtension(book);
            String targetRelativePath = "cache/books/" + bookId + "/original" + ext;
            Path targetPath = documentStorageService.resolveRelativePath(targetRelativePath);
            Path tempPath = documentStorageService.resolveRelativePath(
                    "cache/books/" + bookId + "/download-" + UUID.randomUUID() + ext);

            try {
                Files.createDirectories(targetPath.getParent());
                googleDriveClient.downloadFileToPath(book.getCloudDrivePath(), tempPath);
                long fileSize = Files.size(tempPath);
                if (fileSize <= 0) {
                    throw ErrorCode.INTERNAL_ERROR.toException("云端书籍文件为空");
                }
                if (fileSize > maxCacheBytes) {
                    throw ErrorCode.INTERNAL_ERROR.toException("单本书籍大小超过 10GB 缓存上限");
                }

                evictIfNeeded(fileSize);
                Files.move(tempPath, targetPath, StandardCopyOption.REPLACE_EXISTING);

                LocalDateTime now = LocalDateTime.now();
                BookCacheEntry entry = cacheEntryRepository.findById(bookId).orElseGet(BookCacheEntry::new);
                entry.setBookId(bookId);
                entry.setRelativePath(targetRelativePath);
                entry.setFileSizeBytes(fileSize);
                entry.setHitCount(entry.getHitCount() + 1);
                entry.setLastAccessedAt(now);
                if (entry.getCreatedAt() == null) {
                    entry.setCreatedAt(now);
                }
                cacheEntryRepository.save(entry);
                log.info("云端书籍已缓存落盘 - bookId:{}, sizeBytes:{}, drivePath:{}",
                        bookId, fileSize, book.getCloudDrivePath());

                if (bookIndexProducer != null && !"READY".equals(book.getParseStatus())) {
                    bookIndexProducer.sendRagIndexMessage(bookId);
                }
                return documentStorageService.readCachedBookSource(bookId, targetRelativePath);
            } catch (IOException e) {
                throw ErrorCode.INTERNAL_ERROR.toException("写入书籍缓存失败: " + e.getMessage());
            } finally {
                try {
                    Files.deleteIfExists(tempPath);
                } catch (IOException ignored) {
                    // ignore cleanup failure
                }
            }
        }
    }

    private DocumentStorageService.StoredSourceFile tryCacheHit(Long bookId) {
        return cacheEntryRepository.findById(bookId)
                .map(entry -> {
                    Path path = documentStorageService.resolveRelativePath(entry.getRelativePath());
                    if (!Files.isRegularFile(path)) {
                        cacheEntryRepository.deleteById(bookId);
                        return null;
                    }
                    entry.setHitCount(entry.getHitCount() + 1);
                    entry.setLastAccessedAt(LocalDateTime.now());
                    cacheEntryRepository.save(entry);
                    return documentStorageService.readCachedBookSource(bookId, entry.getRelativePath());
                })
                .orElse(null);
    }

    private void evictIfNeeded(long incomingBytes) {
        long usedBytes = cacheEntryRepository.sumTotalCachedBytes();
        if (usedBytes + incomingBytes <= maxCacheBytes) {
            return;
        }
        List<BookCacheEntry> candidates = cacheEntryRepository.findByPinnedFalseOrderByLastAccessedAtAscHitCountAsc();
        for (BookCacheEntry candidate : candidates) {
            if (usedBytes + incomingBytes <= maxCacheBytes) {
                break;
            }
            Path filePath = documentStorageService.resolveRelativePath(candidate.getRelativePath());
            try {
                Files.deleteIfExists(filePath);
                usedBytes = Math.max(0L, usedBytes - candidate.getFileSizeBytes());
                cacheEntryRepository.delete(candidate);
                log.info("淘汰冷门书籍缓存 - bookId:{}, freedBytes:{}", candidate.getBookId(), candidate.getFileSizeBytes());
            } catch (IOException e) {
                log.warn("删除缓存文件失败 - bookId:{}, path:{}", candidate.getBookId(), filePath, e);
            }
        }
    }

    private String resolveExtension(Books book) {
        String format = book.getSourceFormat();
        if (format != null && !format.isBlank()) {
            String normalized = format.trim().toLowerCase(Locale.ROOT);
            return normalized.startsWith(".") ? normalized : "." + normalized;
        }
        if (book.getCloudDrivePath() != null && book.getCloudDrivePath().toLowerCase(Locale.ROOT).endsWith(".pdf")) {
            return ".pdf";
        }
        return ".epub";
    }
}
