package com.example.httpreading.service;

import static com.example.httpreading.prompts.PromptTemplates.param;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.BookCategory;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.modules.profile.service.BookCategoryService;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.repository.BookCategoryRepository;
import com.example.httpreading.repository.BooksRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

@Service
public class BookCategoryManagementService {
    private static final Logger log = LoggerFactory.getLogger(BookCategoryManagementService.class);

    public static final String OTHER_CATEGORY_NAME = "其他";
    public static final String SOURCE_DEFAULT = "DEFAULT";
    public static final String SOURCE_AI = "AI";
    public static final String SOURCE_MANUAL = "MANUAL";
    public static final int AUTO_CLASSIFY_THRESHOLD = 10;
    private static final int AI_BATCH_SIZE = 30;

    private static final Set<String> ALLOWED_ICONS = Set.of(
        "code", "book", "history", "globe", "sparkles",
        "brain", "chart", "briefcase", "language", "folder",
        "science", "art", "music", "heart", "star"
    );

    private record DefaultCategorySeed(String name, String icon, int sortOrder, boolean systemDefault) {}

    private static final List<DefaultCategorySeed> DEFAULT_SEEDS = List.of(
        new DefaultCategorySeed("文学小说", "book", 10, false),
        new DefaultCategorySeed("科幻奇幻", "sparkles", 12, false),
        new DefaultCategorySeed("悬疑推理", "star", 14, false),
        new DefaultCategorySeed("散文随笔", "heart", 16, false),
        new DefaultCategorySeed("诗词", "music", 18, false),
        new DefaultCategorySeed("网文", "language", 20, false),
        new DefaultCategorySeed("漫画绘本", "art", 22, false),
        new DefaultCategorySeed("历史传记", "history", 30, false),
        new DefaultCategorySeed("哲学思想", "sparkles", 40, false),
        new DefaultCategorySeed("社会纪实", "globe", 50, false),
        new DefaultCategorySeed("心理认知", "brain", 60, false),
        new DefaultCategorySeed("商业经管", "chart", 70, false),
        new DefaultCategorySeed("计算机与科技", "code", 80, false),
        new DefaultCategorySeed("科学科普", "science", 90, false),
        new DefaultCategorySeed("个人成长", "briefcase", 100, false),
        new DefaultCategorySeed("艺术生活", "art", 110, false),
        new DefaultCategorySeed(OTHER_CATEGORY_NAME, "folder", 999, true)
    );

    private static final List<String> FINE_GRAINED_NEW_SEEDS = List.of(
        "科幻奇幻", "悬疑推理", "散文随笔", "诗词", "网文", "漫画绘本"
    );

    private static final Map<String, String> LEGACY_CATEGORY_RENAMES = Map.of(
        "文学", "文学小说",
        "历史", "历史传记",
        "哲学", "哲学思想",
        "社会学", "社会纪实",
        "心理学", "心理认知",
        "经济学", "商业经管",
        "技术", "计算机与科技",
        "职业成长", "个人成长"
    );
    private static final String LEGACY_ENGLISH_CATEGORY = "英语";
    private static final String PERSONAL_GROWTH_CATEGORY = "个人成长";

    private final BookCategoryRepository categoryRepository;
    private final BooksRepository booksRepository;
    private final ModelClient modelClient;
    private final ObjectMapper objectMapper;
    private final BookCategoryService bookCategoryService;
    private final AtomicBoolean autoClassifyRunning = new AtomicBoolean(false);
    private final AtomicBoolean legacyCategoriesChecked = new AtomicBoolean(false);

    public BookCategoryManagementService(
            BookCategoryRepository categoryRepository,
            BooksRepository booksRepository,
            ModelClient modelClient,
            ObjectMapper objectMapper) {
        this(categoryRepository, booksRepository, modelClient, objectMapper, null);
    }

    @Autowired
    public BookCategoryManagementService(
            BookCategoryRepository categoryRepository,
            BooksRepository booksRepository,
            ModelClient modelClient,
            ObjectMapper objectMapper,
            BookCategoryService bookCategoryService) {
        this.categoryRepository = categoryRepository;
        this.booksRepository = booksRepository;
        this.modelClient = modelClient;
        this.objectMapper = objectMapper;
        this.bookCategoryService = bookCategoryService;
    }

    public record CategorySummary(
            Long id,
            String name,
            String icon,
            int sortOrder,
            boolean systemDefault,
            long bookCount) {}

    public record ClassificationResult(
            int totalCandidates,
            int classifiedCount,
            int movedCount,
            int failedCount) {}

    @Transactional
    public BookCategory ensureOtherCategory() {
        List<BookCategory> existing = categoryRepository.findAllByOrderBySortOrderAscIdAsc();
        if (existing.isEmpty()) {
            LocalDateTime now = LocalDateTime.now();
            List<BookCategory> seeded = new ArrayList<>();
            for (DefaultCategorySeed seed : DEFAULT_SEEDS) {
                BookCategory entity = new BookCategory();
                entity.setName(seed.name());
                entity.setIcon(seed.icon());
                entity.setSortOrder(seed.sortOrder());
                entity.setSystemDefault(seed.systemDefault());
                entity.setCreatedAt(now);
                entity.setUpdatedAt(now);
                seeded.add(entity);
            }
            categoryRepository.saveAll(seeded);
            legacyCategoriesChecked.set(true);
        } else if (legacyCategoriesChecked.compareAndSet(false, true)) {
            if (!migrateLegacyDefaultCategoriesIfNeeded(existing)) {
                ensureFineGrainedDefaultCategories(existing);
            }
        }
        return categoryRepository.findBySystemDefaultTrue()
            .or(() -> categoryRepository.findByName(OTHER_CATEGORY_NAME))
            .orElseGet(() -> {
                LocalDateTime now = LocalDateTime.now();
                BookCategory other = new BookCategory();
                other.setName(OTHER_CATEGORY_NAME);
                other.setIcon("folder");
                other.setSortOrder(999);
                other.setSystemDefault(true);
                other.setCreatedAt(now);
                other.setUpdatedAt(now);
                return categoryRepository.save(other);
            });
    }

    @Transactional
    public List<CategorySummary> listCategoriesWithCounts() {
        BookCategory other = ensureOtherCategory();
        List<BookCategory> categories = categoryRepository.findAllByOrderBySortOrderAscIdAsc();
        Map<Long, Long> counts = new HashMap<>();
        long unassignedCount = 0L;
        for (Object[] row : booksRepository.countVisibleAdminBooksByCategory()) {
            Long categoryId = (Long) row[0];
            long count = ((Number) row[1]).longValue();
            if (categoryId == null) {
                unassignedCount += count;
            } else {
                counts.merge(categoryId, count, Long::sum);
            }
        }
        if (unassignedCount > 0) {
            counts.merge(other.getId(), unassignedCount, Long::sum);
        }
        return categories.stream()
            .map(cat -> new CategorySummary(
                cat.getId(),
                cat.getName(),
                cat.getIcon(),
                cat.getSortOrder() != null ? cat.getSortOrder() : 100,
                cat.isSystemDefault(),
                counts.getOrDefault(cat.getId(), 0L)))
            .toList();
    }

    @Transactional
    public CategorySummary createCategory(String rawName, String rawIcon, Integer sortOrder) {
        ensureOtherCategory();
        String name = normalizeRequiredName(rawName);
        if (categoryRepository.existsByNameIgnoreCase(name)) {
            throw ErrorCode.BAD_REQUEST.toException("分类名称已存在: " + name);
        }
        LocalDateTime now = LocalDateTime.now();
        BookCategory category = new BookCategory();
        category.setName(name);
        category.setIcon(normalizeIcon(rawIcon));
        category.setSortOrder(sortOrder != null ? sortOrder : 100);
        category.setSystemDefault(false);
        category.setCreatedAt(now);
        category.setUpdatedAt(now);
        BookCategory saved = categoryRepository.save(category);
        return new CategorySummary(
            saved.getId(), saved.getName(), saved.getIcon(),
            saved.getSortOrder(), saved.isSystemDefault(), 0L);
    }

    @Transactional
    public CategorySummary updateCategory(Long categoryId, String rawName, String rawIcon, Integer sortOrder) {
        BookCategory category = categoryRepository.findById(categoryId)
            .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("分类不存在"));
        if (rawName != null && !rawName.isBlank()) {
            String name = normalizeRequiredName(rawName);
            if (category.isSystemDefault() && !category.getName().equals(name)) {
                throw ErrorCode.BAD_REQUEST.toException("默认分类「其他」不支持重命名");
            }
            if (categoryRepository.existsByNameIgnoreCaseAndIdNot(name, categoryId)) {
                throw ErrorCode.BAD_REQUEST.toException("分类名称已存在: " + name);
            }
            category.setName(name);
        }
        if (rawIcon != null && !rawIcon.isBlank()) {
            category.setIcon(normalizeIcon(rawIcon));
        }
        if (sortOrder != null) {
            category.setSortOrder(sortOrder);
        }
        category.setUpdatedAt(LocalDateTime.now());
        BookCategory saved = categoryRepository.save(category);
        long count = countBooksInCategory(saved);
        return new CategorySummary(
            saved.getId(), saved.getName(), saved.getIcon(),
            saved.getSortOrder(), saved.isSystemDefault(), count);
    }

    @Transactional
    public void deleteCategory(Long categoryId) {
        BookCategory other = ensureOtherCategory();
        BookCategory category = categoryRepository.findById(categoryId)
            .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("分类不存在"));
        if (category.isSystemDefault() || category.getId().equals(other.getId())) {
            throw ErrorCode.BAD_REQUEST.toException("默认分类「其他」不可删除");
        }
        booksRepository.reassignCategory(category.getId(), other.getId(), LocalDateTime.now());
        categoryRepository.delete(category);
    }

    @Transactional
    public Books assignBookCategory(Long bookId, Long categoryId) {
        Books book = booksRepository.findById(bookId)
            .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书籍不存在"));
        BookCategory category = categoryRepository.findById(categoryId)
            .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("分类不存在"));
        LocalDateTime now = LocalDateTime.now();
        book.setCategoryId(category.getId());
        book.setCategorySource(SOURCE_MANUAL);
        syncProfileDomainIfAllowed(book, category.getName(), now);
        book.setUpdatedAt(now);
        return booksRepository.save(book);
    }

    /**
     * Places a newly imported book into the default "其他" category and asynchronously triggers
     * AI batch classification once pending books in "其他" exceed {@link #AUTO_CLASSIFY_THRESHOLD}.
     */
    @Transactional
    public void assignNewBookToOtherAndMaybeClassifyAsync(Books book) {
        if (book == null) {
            return;
        }
        BookCategory other = ensureOtherCategory();
        if (book.getCategoryId() == null) {
            book.setCategoryId(other.getId());
            book.setCategorySource(SOURCE_DEFAULT);
            booksRepository.save(book);
        }
        List<Books> pending = booksRepository.findPendingOtherCategoryBooks(other.getId());
        if (pending.size() > AUTO_CLASSIFY_THRESHOLD) {
            triggerAutoClassifyAsync();
        }
    }

    public void triggerAutoClassifyAsync() {
        if (!autoClassifyRunning.compareAndSet(false, true)) {
            return;
        }
        CompletableFuture.runAsync(() -> {
            try {
                classifyPendingOtherBooks();
            } catch (Exception e) {
                log.warn("异步批量 AI 分类失败: {}", e.getMessage());
            } finally {
                autoClassifyRunning.set(false);
            }
        });
    }

    @Transactional
    public ClassificationResult classifyPendingOtherBooks() {
        BookCategory other = ensureOtherCategory();
        List<Books> candidates = booksRepository.findPendingOtherCategoryBooks(other.getId());
        return classifyBooksWithAi(candidates, other);
    }

    @Transactional
    public ClassificationResult classifyOtherCategoryBooksManually() {
        BookCategory other = ensureOtherCategory();
        List<Books> candidates = booksRepository.findOtherCategoryBooksForManualClassify(other.getId());
        return classifyBooksWithAi(candidates, other);
    }

    @Transactional
    public ClassificationResult reclassifyAllVisibleBooksManually() {
        BookCategory other = ensureOtherCategory();
        List<Books> candidates = booksRepository
            .findVisibleAdminBooks(null, false, null, org.springframework.data.domain.Pageable.unpaged())
            .getContent();
        return classifyBooksWithAi(candidates, other);
    }

    public boolean isOtherCategory(Long categoryId) {
        if (categoryId == null) {
            return false;
        }
        BookCategory other = ensureOtherCategory();
        return other.getId().equals(categoryId);
    }

    private ClassificationResult classifyBooksWithAi(List<Books> candidates, BookCategory other) {
        if (candidates == null || candidates.isEmpty()) {
            return new ClassificationResult(0, 0, 0, 0);
        }
        List<BookCategory> categories = categoryRepository.findAllByOrderBySortOrderAscIdAsc();
        Map<String, BookCategory> byNormalizedName = new LinkedHashMap<>();
        for (BookCategory cat : categories) {
            byNormalizedName.put(cat.getName().trim().toLowerCase(Locale.ROOT), cat);
        }
        String categoryNames = categories.stream()
            .map(BookCategory::getName)
            .collect(Collectors.joining("、"));

        int classified = 0;
        int moved = 0;
        int failed = 0;

        for (int start = 0; start < candidates.size(); start += AI_BATCH_SIZE) {
            int end = Math.min(start + AI_BATCH_SIZE, candidates.size());
            List<Books> batch = candidates.subList(start, end);
            String booksText = batch.stream()
                .map(book -> {
                    String t = book.getTitle() == null ? "未命名书籍" : book.getTitle().trim();
                    String a = book.getAuthor() == null ? "" : book.getAuthor().trim();
                    return a.isEmpty() || "未知作者".equals(a)
                        ? book.getId() + ": " + t
                        : book.getId() + ": " + t + "（" + a + "）";
                })
                .collect(Collectors.joining("\n"));
            try {
                String prompt = PromptTemplates.render(
                    "profile/book-batch-category",
                    param("categories", categoryNames),
                    param("books", booksText));
                String raw = modelClient.chat(prompt);
                Map<String, String> parsed = parseClassificationJson(raw);
                LocalDateTime now = LocalDateTime.now();
                List<Books> toSave = new ArrayList<>();
                for (Books book : batch) {
                    String predictedName = parsed.get(String.valueOf(book.getId()));
                    BookCategory target = resolvePredictedCategory(predictedName, byNormalizedName, other);
                    book.setCategoryId(target.getId());
                    book.setCategorySource(SOURCE_AI);
                    syncProfileDomainIfAllowed(book, target.getName(), now);
                    book.setUpdatedAt(now);
                    toSave.add(book);
                    classified++;
                    if (!target.getId().equals(other.getId())) {
                        moved++;
                    }
                }
                booksRepository.saveAll(toSave);
            } catch (Exception e) {
                log.warn("AI 批量分类批次失败 (batchSize={}): {}", batch.size(), e.getMessage());
                failed += batch.size();
            }
        }
        return new ClassificationResult(candidates.size(), classified, moved, failed);
    }

    private BookCategory resolvePredictedCategory(
            String predictedName,
            Map<String, BookCategory> byNormalizedName,
            BookCategory other) {
        if (predictedName == null || predictedName.isBlank()) {
            return other;
        }
        String cleaned = predictedName.trim().replace("。", "").replace(".", "");
        BookCategory exact = byNormalizedName.get(cleaned.toLowerCase(Locale.ROOT));
        if (exact != null) {
            return exact;
        }
        for (Map.Entry<String, BookCategory> entry : byNormalizedName.entrySet()) {
            if (cleaned.toLowerCase(Locale.ROOT).contains(entry.getKey())) {
                return entry.getValue();
            }
        }
        return other;
    }

    Map<String, String> parseClassificationJson(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        String trimmed = raw.trim();
        int firstBrace = trimmed.indexOf('{');
        int lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace < 0 || lastBrace <= firstBrace) {
            return Map.of();
        }
        String jsonSlice = trimmed.substring(firstBrace, lastBrace + 1);
        try {
            return objectMapper.readValue(jsonSlice, new TypeReference<Map<String, String>>() {});
        } catch (Exception e) {
            log.warn("解析 AI 分类 JSON 失败: {}", e.getMessage());
            return Map.of();
        }
    }

    private boolean migrateLegacyDefaultCategoriesIfNeeded(List<BookCategory> existing) {
        boolean hasLegacyEnglish = existing.stream()
            .anyMatch(cat -> LEGACY_ENGLISH_CATEGORY.equals(cat.getName()));
        long legacyRenameHits = existing.stream()
            .filter(cat -> LEGACY_CATEGORY_RENAMES.containsKey(cat.getName()))
            .count();
        if (!hasLegacyEnglish && legacyRenameHits < 3) {
            return false;
        }
        LocalDateTime now = LocalDateTime.now();
        Map<String, BookCategory> byName = new LinkedHashMap<>();
        for (BookCategory cat : existing) {
            byName.put(cat.getName(), cat);
        }
        Map<String, DefaultCategorySeed> seedByName = new LinkedHashMap<>();
        for (DefaultCategorySeed seed : DEFAULT_SEEDS) {
            seedByName.put(seed.name(), seed);
        }

        for (Map.Entry<String, String> entry : LEGACY_CATEGORY_RENAMES.entrySet()) {
            BookCategory legacy = byName.get(entry.getKey());
            if (legacy == null) {
                continue;
            }
            String targetName = entry.getValue();
            BookCategory target = byName.get(targetName);
            if (target == null) {
                DefaultCategorySeed seed = seedByName.get(targetName);
                legacy.setName(targetName);
                if (seed != null) {
                    legacy.setIcon(seed.icon());
                    legacy.setSortOrder(seed.sortOrder());
                }
                legacy.setUpdatedAt(now);
                BookCategory saved = categoryRepository.save(legacy);
                byName.remove(entry.getKey());
                byName.put(targetName, saved);
            } else {
                booksRepository.reassignCategory(legacy.getId(), target.getId(), now);
                categoryRepository.delete(legacy);
                byName.remove(entry.getKey());
            }
        }

        BookCategory legacyEnglish = byName.get(LEGACY_ENGLISH_CATEGORY);
        if (legacyEnglish != null) {
            BookCategory growth = byName.get(PERSONAL_GROWTH_CATEGORY);
            if (growth == null) {
                DefaultCategorySeed seed = seedByName.get(PERSONAL_GROWTH_CATEGORY);
                legacyEnglish.setName(PERSONAL_GROWTH_CATEGORY);
                legacyEnglish.setIcon(seed != null ? seed.icon() : "briefcase");
                legacyEnglish.setSortOrder(seed != null ? seed.sortOrder() : 90);
                legacyEnglish.setUpdatedAt(now);
                BookCategory saved = categoryRepository.save(legacyEnglish);
                byName.remove(LEGACY_ENGLISH_CATEGORY);
                byName.put(PERSONAL_GROWTH_CATEGORY, saved);
            } else {
                booksRepository.reassignCategory(legacyEnglish.getId(), growth.getId(), now);
                categoryRepository.delete(legacyEnglish);
                byName.remove(LEGACY_ENGLISH_CATEGORY);
            }
        }

        List<BookCategory> missingSeeds = new ArrayList<>();
        for (DefaultCategorySeed seed : DEFAULT_SEEDS) {
            if (!seed.systemDefault() && !byName.containsKey(seed.name())) {
                BookCategory created = new BookCategory();
                created.setName(seed.name());
                created.setIcon(seed.icon());
                created.setSortOrder(seed.sortOrder());
                created.setSystemDefault(false);
                created.setCreatedAt(now);
                created.setUpdatedAt(now);
                missingSeeds.add(created);
            }
        }
        if (!missingSeeds.isEmpty()) {
            categoryRepository.saveAll(missingSeeds);
        }
        return true;
    }

    private void ensureFineGrainedDefaultCategories(List<BookCategory> current) {
        Map<String, BookCategory> byName = new LinkedHashMap<>();
        for (BookCategory cat : current) {
            byName.put(cat.getName(), cat);
        }
        Map<String, DefaultCategorySeed> seedByName = new LinkedHashMap<>();
        for (DefaultCategorySeed seed : DEFAULT_SEEDS) {
            seedByName.put(seed.name(), seed);
        }
        LocalDateTime now = LocalDateTime.now();
        List<BookCategory> toSave = new ArrayList<>();
        for (String name : FINE_GRAINED_NEW_SEEDS) {
            if (!byName.containsKey(name)) {
                DefaultCategorySeed seed = seedByName.get(name);
                if (seed != null) {
                    BookCategory created = new BookCategory();
                    created.setName(seed.name());
                    created.setIcon(seed.icon());
                    created.setSortOrder(seed.sortOrder());
                    created.setSystemDefault(false);
                    created.setCreatedAt(now);
                    created.setUpdatedAt(now);
                    toSave.add(created);
                }
            }
        }
        // Keep default categories cleanly ordered so literary genres stay grouped together
        for (BookCategory cat : current) {
            DefaultCategorySeed seed = seedByName.get(cat.getName());
            if (seed != null && (cat.getSortOrder() == null || cat.getSortOrder() != seed.sortOrder())) {
                cat.setSortOrder(seed.sortOrder());
                cat.setUpdatedAt(now);
                toSave.add(cat);
            }
        }
        if (!toSave.isEmpty()) {
            categoryRepository.saveAll(toSave);
        }
    }

    private void syncProfileDomainIfAllowed(Books book, String categoryName, LocalDateTime now) {
        if (categoryName != null && !categoryName.isBlank()) {
            book.setDomain(categoryName.trim());
            book.setDomainUpdatedAt(now);
        }
    }

    private long countBooksInCategory(BookCategory category) {
        long total = 0L;
        for (Object[] row : booksRepository.countVisibleAdminBooksByCategory()) {
            Long rowCatId = (Long) row[0];
            long count = ((Number) row[1]).longValue();
            if (category.getId().equals(rowCatId) || (category.isSystemDefault() && rowCatId == null)) {
                total += count;
            }
        }
        return total;
    }

    private static String normalizeRequiredName(String rawName) {
        if (rawName == null || rawName.isBlank()) {
            throw ErrorCode.BAD_REQUEST.toException("分类名称不能为空");
        }
        String trimmed = rawName.trim();
        if (trimmed.length() > 64) {
            throw ErrorCode.BAD_REQUEST.toException("分类名称长度不能超过 64 个字符");
        }
        return trimmed;
    }

    private static String normalizeIcon(String rawIcon) {
        if (rawIcon == null || rawIcon.isBlank()) {
            return "folder";
        }
        String normalized = rawIcon.trim().toLowerCase(Locale.ROOT);
        return ALLOWED_ICONS.contains(normalized) ? normalized : "folder";
    }
}
