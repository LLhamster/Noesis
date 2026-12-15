package com.example.httpreading.modules.profile.service;

import static com.example.httpreading.prompts.PromptTemplates.param;

import com.example.httpreading.prompts.PromptTemplates;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.service.ModelClient;
import org.springframework.stereotype.Service;

@Service
public class BookCategoryService {
    public static final String OTHER = "其他";
    public static final String STYLE_NARRATIVE = "narrative";
    public static final String STYLE_THEORETICAL = "theoretical";
    public static final String STYLE_PRACTICAL = "practical";
    public static final String ABSTRACTION_LOW = "low";
    public static final String ABSTRACTION_MEDIUM = "medium";
    public static final String ABSTRACTION_HIGH = "high";

    private static final List<String> ALLOWED_LIST = List.of(
        "文学小说", "历史传记", "哲学思想", "社会纪实", "心理认知",
        "商业经管", "计算机与科技", "科学科普", "个人成长", "艺术生活", OTHER);
    private static final Set<String> ALLOWED = Set.copyOf(ALLOWED_LIST);
    private static final java.util.Map<String, String> LEGACY_ALIASES = java.util.Map.of(
        "文学", "文学小说",
        "历史", "历史传记",
        "哲学", "哲学思想",
        "社会学", "社会纪实",
        "心理学", "心理认知",
        "经济学", "商业经管",
        "技术", "计算机与科技",
        "职业成长", "个人成长",
        "英语", "个人成长"
    );
    private static final Set<String> ALLOWED_STYLES = Set.of(
        STYLE_NARRATIVE, STYLE_THEORETICAL, STYLE_PRACTICAL);
    private static final Set<String> ALLOWED_ABSTRACTIONS = Set.of(
        ABSTRACTION_LOW, ABSTRACTION_MEDIUM, ABSTRACTION_HIGH);

    public record BookMetadataProfile(
        String domain,
        String writingStyle,
        String abstractionLevel
    ) {}

    private final BooksRepository booksRepository;
    private final ModelClient modelClient;

    public BookCategoryService(BooksRepository booksRepository, ModelClient modelClient) {
        this.booksRepository = booksRepository;
        this.modelClient = modelClient;
    }

    public List<String> allowedCategories() {
        return ALLOWED_LIST;
    }

    public boolean isAllowed(String value) {
        if (value == null) {
            return false;
        }
        String trimmed = value.trim();
        return ALLOWED.contains(trimmed) || LEGACY_ALIASES.containsKey(trimmed);
    }

    public String normalize(String value) {
        if (value == null || value.isBlank()) {
            return OTHER;
        }
        String trimmed = value.trim();
        if (ALLOWED.contains(trimmed)) {
            return trimmed;
        }
        return LEGACY_ALIASES.getOrDefault(trimmed, OTHER);
    }

    public String normalizeWritingStyle(String value) {
        if (value == null || value.isBlank()) {
            return STYLE_NARRATIVE;
        }
        String lower = value.trim().toLowerCase(Locale.ROOT);
        return ALLOWED_STYLES.contains(lower) ? lower : STYLE_NARRATIVE;
    }

    public String normalizeAbstractionLevel(String value) {
        if (value == null || value.isBlank()) {
            return ABSTRACTION_MEDIUM;
        }
        String lower = value.trim().toLowerCase(Locale.ROOT);
        return ALLOWED_ABSTRACTIONS.contains(lower) ? lower : ABSTRACTION_MEDIUM;
    }

    public BookMetadataProfile resolveProfile(Books book) {
        if (book == null) {
            return new BookMetadataProfile(OTHER, STYLE_NARRATIVE, ABSTRACTION_MEDIUM);
        }
        String domain = book.getDomain() != null && !book.getDomain().isBlank()
            ? normalize(book.getDomain())
            : resolve(book.getId(), null);
        String style = book.getWritingStyle() != null && !book.getWritingStyle().isBlank()
            ? normalizeWritingStyle(book.getWritingStyle())
            : defaultStyleForDomain(domain);
        String abstraction = book.getAbstractionLevel() != null && !book.getAbstractionLevel().isBlank()
            ? normalizeAbstractionLevel(book.getAbstractionLevel())
            : defaultAbstractionForDomain(domain);
        return new BookMetadataProfile(domain, style, abstraction);
    }

    private static String defaultStyleForDomain(String domain) {
        return switch (domain) {
            case "历史传记", "文学小说", "艺术生活" -> STYLE_NARRATIVE;
            case "计算机与科技", "个人成长" -> STYLE_PRACTICAL;
            case "哲学思想", "社会纪实", "商业经管", "心理认知", "科学科普" -> STYLE_THEORETICAL;
            default -> STYLE_NARRATIVE;
        };
    }

    private static String defaultAbstractionForDomain(String domain) {
        return switch (domain) {
            case "哲学思想", "社会纪实", "商业经管", "科学科普" -> ABSTRACTION_HIGH;
            case "文学小说", "个人成长", "艺术生活" -> ABSTRACTION_LOW;
            default -> ABSTRACTION_MEDIUM;
        };
    }

    public String resolve(Long bookId, String explicitCategory) {
        if (isAllowed(explicitCategory)) {
            return explicitCategory.trim();
        }
        Optional<Books> book = bookId == null ? Optional.empty() : booksRepository.findById(bookId);
        if (book.isEmpty()) {
            return OTHER;
        }
        String inferredByRule = inferByKeywords(book.get());
        if (!OTHER.equals(inferredByRule)) {
            return inferredByRule;
        }
        return inferByModel(book.get());
    }

    private String inferByKeywords(Books book) {
        String text = ((book.getTitle() == null ? "" : book.getTitle()) + " "
            + (book.getIntro() == null ? "" : book.getIntro()) + " "
            + (book.getAuthor() == null ? "" : book.getAuthor())).toLowerCase(Locale.ROOT);
        if (matches(text, "java", "spring", "python", "redis", "mysql", "docker", "kubernetes", "算法", "计算机", "编程", "架构", "代码")) {
            return "计算机与科技";
        }
        if (matches(text, "社会", "乡土中国", "差序格局", "社会学", "人类学", "纪实")) {
            return "社会纪实";
        }
        if (matches(text, "历史", "中国史", "世界史", "民国", "近代", "传记")) {
            return "历史传记";
        }
        if (matches(text, "文学", "小说", "诗", "散文", "科幻", "推理")) {
            return "文学小说";
        }
        if (matches(text, "哲学", "伦理", "存在", "形而上", "思想史")) {
            return "哲学思想";
        }
        if (matches(text, "心理", "认知", "情绪", "行为科学")) {
            return "心理认知";
        }
        if (matches(text, "物理", "数学", "天文", "生物", "宇宙", "科普", "进化")) {
            return "科学科普";
        }
        if (matches(text, "english", "英语", "词汇", "语法", "职业", "成长", "沟通", "写作", "学习方法")) {
            return "个人成长";
        }
        if (matches(text, "经济", "金融", "货币", "市场", "商业", "管理", "领导力", "投资")) {
            return "商业经管";
        }
        if (matches(text, "艺术", "设计", "建筑", "音乐", "电影", "摄影", "美食", "健康", "旅行")) {
            return "艺术生活";
        }
        return OTHER;
    }

    private boolean matches(String text, String... keywords) {
        for (String keyword : keywords) {
            if (text.contains(keyword.toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        return false;
    }

    private String inferByModel(Books book) {
        try {
            String raw = modelClient.chat(PromptTemplates.render("profile/book-category",
                param("title", book.getTitle()),
                param("author", book.getAuthor()),
                param("intro", book.getIntro())));
            return normalize(raw == null ? "" : raw.replace("。", "").replace(".", "").trim());
        } catch (Exception ignored) {
            return OTHER;
        }
    }
}
