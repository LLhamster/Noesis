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

    private static final Set<String> ALLOWED = Set.of(
        "社会学", "技术", "历史", "文学", "哲学", "心理学", "英语", "职业成长", "经济学", OTHER);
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
        return List.of("社会学", "技术", "历史", "文学", "哲学", "心理学", "英语", "职业成长", "经济学", OTHER);
    }

    public boolean isAllowed(String value) {
        return value != null && ALLOWED.contains(value.trim());
    }

    public String normalize(String value) {
        if (value == null || value.isBlank()) {
            return OTHER;
        }
        String trimmed = value.trim();
        return ALLOWED.contains(trimmed) ? trimmed : OTHER;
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
            case "历史", "文学" -> STYLE_NARRATIVE;
            case "技术", "职业成长", "英语" -> STYLE_PRACTICAL;
            case "哲学", "社会学", "经济学", "心理学" -> STYLE_THEORETICAL;
            default -> STYLE_NARRATIVE;
        };
    }

    private static String defaultAbstractionForDomain(String domain) {
        return switch (domain) {
            case "哲学", "社会学", "经济学" -> ABSTRACTION_HIGH;
            case "文学", "英语", "职业成长" -> ABSTRACTION_LOW;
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
            return "技术";
        }
        if (matches(text, "社会", "乡土中国", "差序格局", "社会学")) {
            return "社会学";
        }
        if (matches(text, "历史", "中国史", "世界史", "民国", "近代")) {
            return "历史";
        }
        if (matches(text, "文学", "小说", "诗", "散文")) {
            return "文学";
        }
        if (matches(text, "哲学", "伦理", "存在", "形而上")) {
            return "哲学";
        }
        if (matches(text, "心理", "认知", "情绪")) {
            return "心理学";
        }
        if (matches(text, "english", "英语", "词汇", "语法")) {
            return "英语";
        }
        if (matches(text, "职业", "成长", "管理", "沟通", "领导力")) {
            return "职业成长";
        }
        if (matches(text, "经济", "金融", "货币", "市场")) {
            return "经济学";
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
