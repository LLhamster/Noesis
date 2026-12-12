package com.example.httpreading.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.repository.BooksRepository;

/**
 * 书籍封面提取、磁盘缓存与 EPUB 作者元数据回填服务。
 */
@Service
public class BookCoverService {

    private static final Logger log = LoggerFactory.getLogger(BookCoverService.class);
    private static final List<String> COVER_CANDIDATES = List.of(
            "cover.jpg", "cover.png", "cover.webp", "cover.gif");

    private final BooksRepository booksRepository;
    private final DocumentStorageService documentStorageService;

    public BookCoverService(BooksRepository booksRepository, DocumentStorageService documentStorageService) {
        this.booksRepository = booksRepository;
        this.documentStorageService = documentStorageService;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void backfillMissingMetadataOnStartup() {
        try {
            List<Books> all = booksRepository.findAll();
            int updated = 0;
            for (Books book : all) {
                if (book.getSourceFilePath() == null || !"epub".equalsIgnoreCase(book.getSourceFormat())) {
                    continue;
                }
                boolean needsAuthor = isUnknownAuthor(book.getAuthor());
                boolean needsCover = findExistingCover(book.getId()) == null;
                if (!needsAuthor && !needsCover) {
                    continue;
                }
                if (extractAndPersist(book)) {
                    updated++;
                }
            }
            if (updated > 0) {
                log.info("启动回填 EPUB 作者与封面完成 - count:{}", updated);
            }
        } catch (Exception e) {
            log.warn("启动回填 EPUB 元数据失败: {}", e.getMessage());
        }
    }

    public StoredCover getOrExtractCover(Long bookId) {
        StoredCover existing = findExistingCover(bookId);
        if (existing != null) {
            return existing;
        }
        Books book = booksRepository.findById(bookId)
                .orElseThrow(ErrorCode.BOOK_NOT_FOUND::toException);
        if (book.getSourceFilePath() != null && "epub".equalsIgnoreCase(book.getSourceFormat())) {
            extractAndPersist(book);
        }
        StoredCover extracted = findExistingCover(bookId);
        if (extracted == null) {
            throw ErrorCode.RESOURCE_NOT_FOUND.toException("该书没有封面");
        }
        return extracted;
    }

    public boolean extractAndPersist(Books book) {
        if (book == null || book.getId() == null || book.getSourceFilePath() == null) {
            return false;
        }
        try {
            Path epubPath = documentStorageService.resolveRelativePath(book.getSourceFilePath());
            if (!Files.isRegularFile(epubPath)) {
                return false;
            }
            EpubMetadataExtractor.ExtractedMetadata meta = EpubMetadataExtractor.extract(epubPath);
            boolean changed = false;

            if (isUnknownAuthor(book.getAuthor()) && meta.author() != null && !meta.author().isBlank()) {
                book.setAuthor(meta.author().trim());
                book.setUpdatedAt(LocalDateTime.now());
                booksRepository.save(book);
                changed = true;
            }
            if (meta.coverBytes() != null && meta.coverBytes().length > 0) {
                String ext = meta.coverExtension() != null ? meta.coverExtension() : ".jpg";
                Path target = documentStorageService.resolveRelativePath("books/" + book.getId() + "/cover" + ext);
                Files.createDirectories(target.getParent());
                Files.write(target, meta.coverBytes());
                changed = true;
            }
            return changed;
        } catch (Exception e) {
            log.debug("提取 EPUB 封面/作者失败 - bookId:{}, error:{}", book.getId(), e.getMessage());
            return false;
        }
    }

    private StoredCover findExistingCover(Long bookId) {
        for (String name : COVER_CANDIDATES) {
            Path path = documentStorageService.resolveRelativePath("books/" + bookId + "/" + name);
            if (Files.isRegularFile(path)) {
                return new StoredCover(path, mediaTypeFor(name));
            }
        }
        return null;
    }

    private static boolean isUnknownAuthor(String author) {
        return author == null || author.isBlank() || "未知作者".equals(author.trim());
    }

    private static String mediaTypeFor(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        return "image/jpeg";
    }

    public record StoredCover(Path path, String mediaType) {}
}
