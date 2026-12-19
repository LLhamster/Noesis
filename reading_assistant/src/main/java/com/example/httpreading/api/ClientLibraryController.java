package com.example.httpreading.api;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.common.messaging.BookIndexProducer;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.BookCategoryManagementService;
import com.example.httpreading.service.BookMetadataNormalizer;
import com.example.httpreading.service.BooksService;
import com.example.httpreading.service.CloudBookImportService;
import com.example.httpreading.service.CloudBookIndexService;
import com.example.httpreading.service.CloudBookIndexService.Section;
import com.example.httpreading.service.GoogleDriveClient;
import com.example.httpreading.service.UserService;
import com.example.httpreading.common.security.JwtAuthFilter;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/client/books")
public class ClientLibraryController {
    private final BooksService booksService;
    private final CloudBookImportService cloudImports;
    private final CloudBookIndexService cloudIndex;
    private final ReadingRepository readingRepository;
    private final UserService userService;
    private final GoogleDriveClient googleDriveClient;
    private final BooksRepository booksRepository;
    private final BookIndexProducer bookIndexProducer;
    private final BookCategoryManagementService categoryManagementService;

    public ClientLibraryController(BooksService booksService, CloudBookImportService cloudImports,
            CloudBookIndexService cloudIndex) {
        this(booksService, cloudImports, cloudIndex, null, null, null, null, null, null);
    }

    public ClientLibraryController(BooksService booksService, CloudBookImportService cloudImports,
            CloudBookIndexService cloudIndex, ReadingRepository readingRepository) {
        this(booksService, cloudImports, cloudIndex, readingRepository, null, null, null, null, null);
    }

    public ClientLibraryController(BooksService booksService, CloudBookImportService cloudImports,
            CloudBookIndexService cloudIndex, ReadingRepository readingRepository, UserService userService) {
        this(booksService, cloudImports, cloudIndex, readingRepository, userService, null, null, null, null);
    }

    public ClientLibraryController(BooksService booksService, CloudBookImportService cloudImports,
            CloudBookIndexService cloudIndex, ReadingRepository readingRepository, UserService userService,
            GoogleDriveClient googleDriveClient, BooksRepository booksRepository,
            BookIndexProducer bookIndexProducer) {
        this(booksService, cloudImports, cloudIndex, readingRepository, userService,
                googleDriveClient, booksRepository, bookIndexProducer, null);
    }

    @Autowired
    public ClientLibraryController(BooksService booksService, CloudBookImportService cloudImports,
            CloudBookIndexService cloudIndex, ReadingRepository readingRepository, UserService userService,
            GoogleDriveClient googleDriveClient, BooksRepository booksRepository,
            BookIndexProducer bookIndexProducer, BookCategoryManagementService categoryManagementService) {
        this.booksService = booksService;
        this.cloudImports = cloudImports;
        this.cloudIndex = cloudIndex;
        this.readingRepository = readingRepository;
        this.userService = userService;
        this.googleDriveClient = googleDriveClient;
        this.booksRepository = booksRepository;
        this.bookIndexProducer = bookIndexProducer;
        this.categoryManagementService = categoryManagementService;
    }

    @PostMapping("/{bookId}/index")
    public CommonResponse<IndexStatus> index(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long bookId,
            @Valid @RequestBody IndexBook input) {
        cloudIndex.prepare(bookId, userId, input.sections());
        return CommonResponse.success(new IndexStatus(true));
    }

    @PostMapping("/imports/{importId}/complete")
    public CommonResponse<CompletedImport> complete(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable UUID importId,
            @Valid @RequestBody CompleteImport input) {
        return CommonResponse.success(new CompletedImport(
                cloudImports.complete(userId, importId, input.title(), input.author(), input.cloudDrivePath())));
    }

    @PostMapping("/imports/prepare")
    public CommonResponse<CloudBookImportService.Decision> prepare(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody PrepareImport input) {
        return CommonResponse.success(cloudImports.prepare(
                userId, input.requestId(), input.title(), input.author(), input.sha256()));
    }

    @PostMapping("/metadata/normalize")
    public CommonResponse<NormalizedMetadata> normalize(@Valid @RequestBody BookMetadata input) {
        return CommonResponse.success(new NormalizedMetadata(input,
                BookMetadataNormalizer.titleKey(input.title()),
                BookMetadataNormalizer.authorKey(input.author())));
    }

    @PostMapping("/cloud/sync")
    public CommonResponse<CloudSyncResult> syncCloudCatalog(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        if (!isCurrentUserAdmin(userId)) {
            throw ErrorCode.FORBIDDEN.toException("仅管理员可同步云端书库");
        }
        if (googleDriveClient == null || !googleDriveClient.isConfigured() || booksRepository == null) {
            return CommonResponse.success(new CloudSyncResult(0, 0));
        }
        List<GoogleDriveClient.DriveBookEntry> entries = googleDriveClient.listReadestBooks();
        int discovered = 0;
        int queuedRag = 0;
        for (GoogleDriveClient.DriveBookEntry entry : entries) {
            if (booksRepository.findByCloudDrivePath(entry.drivePath()).isPresent()) {
                continue;
            }
            Books book = new Books();
            String baseName = entry.filename().replaceFirst("\\.[^.]+$", "");
            book.setTitle(baseName);
            book.setAuthor("未知作者");
            book.setSourceFormat(entry.filename().toLowerCase(Locale.ROOT).endsWith(".pdf") ? "pdf" : "epub");
            book.setSourceOriginalName(entry.filename());
            book.setCloudDrivePath(entry.drivePath());
            book.setCloudOwnerId(userId);
            LocalDateTime now = LocalDateTime.now();
            book.setCreatedAt(now);
            book.setUpdatedAt(now);
            Books saved = booksRepository.save(book);
            discovered++;
            if (categoryManagementService != null) {
                categoryManagementService.assignNewBookToOtherAndMaybeClassifyAsync(saved);
            }
            if (bookIndexProducer != null) {
                bookIndexProducer.sendRagIndexMessage(saved.getId());
                queuedRag++;
            }
        }
        return CommonResponse.success(new CloudSyncResult(discovered, queuedRag));
    }

    public CommonResponse<BookPage> list(int page, Long userId) {
        return list(page, 20, null, null, "updatedAt", "desc", userId);
    }

    @GetMapping
    public CommonResponse<BookPage> list(
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "200") @Min(1) @Max(200) int pageSize,
            @RequestParam(required = false) @Positive Long categoryId,
            @RequestParam(required = false) String query,
            @RequestParam(defaultValue = "updatedAt") String sortBy,
            @RequestParam(defaultValue = "desc") String order,
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        boolean isAdmin = isCurrentUserAdmin(userId);
        if (!isAdmin) {
            return CommonResponse.success(new BookPage(List.of(), false));
        }
        String normalizedQuery = (query == null || query.isBlank()) ? null : query.trim();
        Page<Books> result;
        List<Books> visibleBooks;
        if (booksRepository != null) {
            String sortField = "title".equalsIgnoreCase(sortBy) ? "title" : "updatedAt";
            Sort.Direction direction = "asc".equalsIgnoreCase(order) ? Sort.Direction.ASC : Sort.Direction.DESC;
            Pageable pageable = PageRequest.of(page, pageSize, Sort.by(direction, sortField));
            boolean isOtherCategory = categoryId != null
                    && categoryManagementService != null
                    && categoryManagementService.isOtherCategory(categoryId);
            result = booksRepository.findVisibleAdminBooks(categoryId, isOtherCategory, normalizedQuery, pageable);
            visibleBooks = result.getContent();
        } else {
            result = booksService.requestBooks(normalizedQuery, null, page, pageSize, sortBy, order);
            visibleBooks = result.getContent().stream()
                .filter(book -> isVisibleForRole(book, true))
                .toList();
        }
        List<BookSummary> books = toBookSummaries(visibleBooks, userId);
        return CommonResponse.success(new BookPage(books, result.hasNext()));
    }

    @GetMapping("/recent")
    public CommonResponse<RecentBooksResponse> recent(
            @RequestParam(defaultValue = "10") @Min(1) @Max(30) int limit,
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        if (!isCurrentUserAdmin(userId) || readingRepository == null || booksRepository == null) {
            return CommonResponse.success(new RecentBooksResponse(List.of()));
        }
        List<Reading> records = readingRepository.findByUserIdOrderByUpdatedAtDesc(
            userId, PageRequest.of(0, limit * 2));
        if (records.isEmpty()) {
            return CommonResponse.success(new RecentBooksResponse(List.of()));
        }
        List<Long> orderedIds = records.stream()
            .filter(r -> r.getBookId() != null)
            .map(Reading::getBookId)
            .distinct()
            .toList();
        Map<Long, Books> booksById = booksRepository.findAllById(orderedIds).stream()
            .filter(book -> isVisibleForRole(book, true))
            .collect(Collectors.toMap(Books::getId, Function.identity(), (a, b) -> a));
        List<Books> orderedBooks = new ArrayList<>();
        for (Long id : orderedIds) {
            Books book = booksById.get(id);
            if (book != null) {
                orderedBooks.add(book);
                if (orderedBooks.size() >= limit) {
                    break;
                }
            }
        }
        List<BookSummary> summaries = orderedBooks.stream()
            .map(book -> new BookSummary(
                book.getId(), book.getTitle(), book.getAuthor(),
                book.getSourceFormat() != null
                    ? book.getSourceFormat().toLowerCase(Locale.ROOT)
                    : "epub",
                book.getCloudDrivePath(),
                "READY".equals(book.getParseStatus()),
                true,
                book.getCategoryId()))
            .toList();
        return CommonResponse.success(new RecentBooksResponse(summaries));
    }

    @PatchMapping("/{bookId}/category")
    public CommonResponse<BookCategoryUpdateResponse> updateBookCategory(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long bookId,
            @Valid @RequestBody UpdateBookCategoryRequest input) {
        if (!isCurrentUserAdmin(userId)) {
            throw ErrorCode.FORBIDDEN.toException("仅管理员可修改书籍分类");
        }
        if (categoryManagementService == null) {
            throw ErrorCode.RESOURCE_NOT_FOUND.toException("分类服务不可用");
        }
        Books updated = categoryManagementService.assignBookCategory(bookId, input.categoryId());
        return CommonResponse.success(new BookCategoryUpdateResponse(updated.getId(), updated.getCategoryId()));
    }

    private List<BookSummary> toBookSummaries(List<Books> visibleBooks, Long userId) {
        List<Long> bookIds = visibleBooks.stream().map(Books::getId).toList();
        Set<Long> readingBookIds = (readingRepository == null || bookIds.isEmpty())
            ? Set.of()
            : readingRepository.findByUserIdAndBookIdIn(userId, bookIds).stream()
                .filter(ClientLibraryController::hasMeaningfulProgress)
                .map(Reading::getBookId)
                .collect(Collectors.toSet());
        return visibleBooks.stream()
            .map(book -> new BookSummary(book.getId(), book.getTitle(), book.getAuthor(),
                book.getSourceFormat() != null
                    ? book.getSourceFormat().toLowerCase(Locale.ROOT)
                    : "epub",
                book.getCloudDrivePath(),
                "READY".equals(book.getParseStatus()),
                readingBookIds.contains(book.getId()),
                book.getCategoryId()))
            .toList();
    }

    private boolean isVisibleForRole(Books book, boolean isAdmin) {
        if (!isAdmin) {
            return false;
        }
        boolean hasLocalReadable = book.getSourceFilePath() != null
                && ("epub".equalsIgnoreCase(book.getSourceFormat())
                    || "pdf".equalsIgnoreCase(book.getSourceFormat()));
        return hasLocalReadable;
    }

    private boolean isCurrentUserAdmin(Long userId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()))) {
            return true;
        }
        return userService != null && userService.isAdmin(userId);
    }

    private static boolean hasMeaningfulProgress(Reading reading) {
        if (reading == null) {
            return false;
        }
        return (reading.getChapterIndex() != null && reading.getChapterIndex() > 1)
                || (reading.getOffset() != null && reading.getOffset() > 0);
    }

    public record BookSummary(Long id, String title, String author, String format, String cloudDrivePath,
                              boolean indexReady, boolean hasProgress, Long categoryId) {}
    public record BookPage(List<BookSummary> books, boolean hasNext) {}
    public record RecentBooksResponse(List<BookSummary> books) {}
    public record UpdateBookCategoryRequest(@NotNull @Positive Long categoryId) {}
    public record BookCategoryUpdateResponse(Long bookId, Long categoryId) {}
    public record BookMetadata(
            @Size(max = 255) String title,
            @Size(max = 255) String author,
            @Size(max = 32) String isbn,
            @Size(max = 32) String language,
            @Size(max = 255) String publisher,
            @Size(max = 64) String edition) {}
    public record NormalizedMetadata(BookMetadata original, String titleKey, String authorKey) {}
    public record PrepareImport(
            @NotNull UUID requestId,
            @Size(max = 255) String title,
            @Size(max = 255) String author,
            @NotNull @Pattern(regexp = "[0-9a-fA-F]{64}") String sha256) {}
    public record CompleteImport(@NotBlank @Size(max = 255) String title,
                                 @NotBlank @Size(max = 255) String author,
                                 @Size(max = 512) String cloudDrivePath) {}
    public record CompletedImport(Long bookId) {}
    public record IndexBook(@NotNull @Size(min = 1, max = 5000)
                            List<@NotNull @Valid Section> sections) {}
    public record IndexStatus(boolean indexReady) {}
    public record CloudSyncResult(int discoveredCount, int queuedRagCount) {}
}
