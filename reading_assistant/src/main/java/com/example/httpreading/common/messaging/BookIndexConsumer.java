package com.example.httpreading.common.messaging;

import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.example.httpreading.common.config.RabbitMQConfig;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.entity.Chapters;
import com.example.httpreading.dto.BookIndexMessage;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.ChaptersRepository;
import com.example.httpreading.service.BookCacheService;
import com.example.httpreading.service.DocumentParseService;
import com.example.httpreading.service.DocumentStorageService;
import com.example.httpreading.service.RagService;
import com.example.httpreading.service.SearchService;

@Component
public class BookIndexConsumer {

    private static final Logger log = LoggerFactory.getLogger(BookIndexConsumer.class);

    private final BooksRepository booksRepository;
    private final SearchService searchService;
    private final ChaptersRepository chaptersRepository;
    private final DocumentStorageService documentStorageService;
    private final DocumentParseService documentParseService;
    private final RagService ragService;
    private final BookCacheService bookCacheService;

    public BookIndexConsumer(BooksRepository booksRepository, SearchService searchService) {
        this(booksRepository, searchService, null, null, null, null, null);
    }

    @Autowired
    public BookIndexConsumer(
            BooksRepository booksRepository,
            SearchService searchService,
            ChaptersRepository chaptersRepository,
            DocumentStorageService documentStorageService,
            DocumentParseService documentParseService,
            RagService ragService,
            BookCacheService bookCacheService) {
        this.booksRepository = booksRepository;
        this.searchService = searchService;
        this.chaptersRepository = chaptersRepository;
        this.documentStorageService = documentStorageService;
        this.documentParseService = documentParseService;
        this.ragService = ragService;
        this.bookCacheService = bookCacheService;
    }

    @RabbitListener(queues = RabbitMQConfig.QUEUE_NAME)
    public void handleBookIndexMessage(BookIndexMessage message) {
        log.info("收到书籍索引消息 - bookId:{}, action:{}", message.getBookId(), message.getAction());

        if ("delete".equals(message.getAction())) {
            searchService.deleteBook(message.getBookId());
            log.info("ES 书籍删除完成 - bookId:{}", message.getBookId());
            return;
        }

        // "index" / "rag_index" 场景：根据 bookId 查出完整信息写入 ES
        Books book = retryFindBook(message.getBookId(), 3, 100);
        if (book == null) {
            log.error("重试 3 次后书籍仍不存在，放弃索引 - bookId:{}", message.getBookId());
            return;
        }

        if ("rag_index".equals(message.getAction())) {
            handleAsyncRagIndex(book);
        }

        // 章节标题和内容也查出来
        List<String> chapterTitles = searchService.getChapterTitles(message.getBookId());

        searchService.indexBook(book, chapterTitles);
        log.info("ES 书籍索引完成 - bookId:{}, title:{}", book.getId(), book.getTitle());
    }

    private void handleAsyncRagIndex(Books book) {
        if (ragService == null || chaptersRepository == null) {
            return;
        }
        if ("READY".equals(book.getParseStatus())) {
            return;
        }
        try {
            List<Chapters> existing = chaptersRepository.findByBookIdOrderByChapterIndexAsc(book.getId());
            if (existing.isEmpty() && documentParseService != null && documentStorageService != null) {
                Path filePath = resolveLocalOrCachedFile(book);
                if (filePath == null) {
                    log.warn("异步 RAG 向量化跳过：无可用本地或云端文件 - bookId:{}", book.getId());
                    return;
                }
                var parsed = documentParseService.parse(filePath, book.getTitle(), book.getAuthor(), book.getId());
                if ((book.getTitle() == null || book.getTitle().isBlank()) && parsed.title() != null) {
                    book.setTitle(parsed.title());
                }
                if ((book.getAuthor() == null || book.getAuthor().isBlank()) && parsed.author() != null) {
                    book.setAuthor(parsed.author());
                }
                LocalDateTime now = LocalDateTime.now();
                List<Chapters> toSave = new ArrayList<>();
                int chapterIndex = 1;
                for (var ch : parsed.chapters()) {
                    Chapters entity = new Chapters();
                    entity.setBookId(book.getId());
                    entity.setChapterIndex(chapterIndex);
                    entity.setTitle(ch.title());
                    entity.setVolumeIndex(ch.volumeIndex());
                    entity.setVolumeTitle(ch.volumeTitle());
                    entity.setHierarchyLevel(ch.hierarchyLevel());
                    entity.setContent(null);
                    entity.setContentFilePath(documentStorageService.writeChapterText(
                            book.getId(), chapterIndex, ch.content()));
                    entity.setRenderContentFilePath(null);
                    entity.setCreatedAt(now);
                    entity.setUpdatedAt(now);
                    toSave.add(entity);
                    chapterIndex++;
                }
                existing = chaptersRepository.saveAll(toSave);
            }
            if (!existing.isEmpty()) {
                int chunks = ragService.rebuildIndexForBook(book.getId(), existing, book.getTitle());
                if (chunks > 0) {
                    book.setParseStatus("READY");
                    book.setUpdatedAt(LocalDateTime.now());
                    booksRepository.save(book);
                    log.info("异步 RAG 向量化完成 - bookId:{}, chunks:{}", book.getId(), chunks);
                }
            }
        } catch (Exception e) {
            log.warn("异步 RAG 向量化失败 - bookId:{}, error:{}", book.getId(), e.getMessage());
        }
    }

    private Path resolveLocalOrCachedFile(Books book) {
        if (book.getSourceFilePath() != null && !book.getSourceFilePath().isBlank()) {
            return documentStorageService.resolveRelativePath(book.getSourceFilePath());
        }
        if (book.getCloudDrivePath() != null && !book.getCloudDrivePath().isBlank() && bookCacheService != null) {
            return bookCacheService.getOrFetchCachedBook(book).path();
        }
        return null;
    }

    /**
     * 重试查找书籍（解决事务提交延迟问题）
     * @param bookId 书籍 ID
     * @param maxRetries 最大重试次数
     * @param delayMs 每次重试的延迟毫秒数
     * @return 书籍对象，如果重试失败返回 null
     */
    private Books retryFindBook(Long bookId, int maxRetries, long delayMs) {
        for (int i = 0; i < maxRetries; i++) {
            Optional<Books> optBook = booksRepository.findById(bookId);
            if (optBook.isPresent()) {
                if (i > 0) {
                    log.info("第 {} 次重试成功找到书籍 - bookId:{}", i, bookId);
                }
                return optBook.get();
            }
            
            if (i < maxRetries - 1) {
                log.warn("第 {} 次查询书籍不存在，将在 {}ms 后重试 - bookId:{}", i + 1, delayMs, bookId);
                try {
                    Thread.sleep(delayMs);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    log.error("重试线程被中断 - bookId:{}", bookId);
                    return null;
                }
            }
        }
        return null;
    }
}
