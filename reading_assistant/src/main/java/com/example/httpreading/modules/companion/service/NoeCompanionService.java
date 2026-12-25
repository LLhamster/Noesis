package com.example.httpreading.modules.companion.service;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.BookCategory;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Bookshelf;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.modules.companion.domain.NoeWishlistItem;
import com.example.httpreading.modules.companion.dto.CompanionDtos.LocalBookInput;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendationItem;
import com.example.httpreading.modules.companion.dto.CompanionDtos.TurnInput;
import com.example.httpreading.modules.companion.dto.CompanionDtos.WishlistCreateRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.WishlistItemView;
import com.example.httpreading.modules.companion.repository.NoeWishlistRepository;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.repository.BookCategoryRepository;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.BookshelfRepository;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.ModelClient;
import com.example.httpreading.service.UserService;

/**
 * Backend service for Noe reading companion:
 * - 3-mode book recommendation (SMART / BOOKSHELF_ONLY / DISCOVER_EXTERNAL)
 * - Lightweight external book wishlist CRUD
 * Strictly read-only with respect to Bookshelf, Reading, and UserReadingBehaviorProfile.
 */
@Service
public class NoeCompanionService {
    private static final Logger log = LoggerFactory.getLogger(NoeCompanionService.class);
    public static final String MODE_SMART = "SMART";
    public static final String MODE_BOOKSHELF_ONLY = "BOOKSHELF_ONLY";
    public static final String MODE_DISCOVER_EXTERNAL = "DISCOVER_EXTERNAL";
    private static final int MAX_CATALOG_CHARS = 24_000;
    private static final int MAX_RECOMMENDATIONS = 3;
    private static final Set<String> VALID_MOODS = Set.of("reading", "witty", "celebrate", "rest");
    private static final DateTimeFormatter ISO_FMT = DateTimeFormatter.ISO_LOCAL_DATE_TIME;

    private final BookshelfRepository bookshelfRepository;
    private final BooksRepository booksRepository;
    private final ReadingRepository readingRepository;
    private final UserReadingBehaviorProfileRepository behaviorProfileRepository;
    private final NoeWishlistRepository wishlistRepository;
    private final BookCategoryRepository bookCategoryRepository;
    private final ModelClient modelClient;
    private final UserService userService;
    private final Clock clock;

    @Autowired
    public NoeCompanionService(
            BookshelfRepository bookshelfRepository,
            BooksRepository booksRepository,
            ReadingRepository readingRepository,
            UserReadingBehaviorProfileRepository behaviorProfileRepository,
            NoeWishlistRepository wishlistRepository,
            BookCategoryRepository bookCategoryRepository,
            ModelClient modelClient,
            UserService userService) {
        this(
                bookshelfRepository,
                booksRepository,
                readingRepository,
                behaviorProfileRepository,
                wishlistRepository,
                bookCategoryRepository,
                modelClient,
                userService,
                Clock.systemDefaultZone());
    }

    NoeCompanionService(
            BookshelfRepository bookshelfRepository,
            BooksRepository booksRepository,
            ReadingRepository readingRepository,
            UserReadingBehaviorProfileRepository behaviorProfileRepository,
            NoeWishlistRepository wishlistRepository,
            BookCategoryRepository bookCategoryRepository,
            ModelClient modelClient,
            UserService userService,
            Clock clock) {
        this.bookshelfRepository = bookshelfRepository;
        this.booksRepository = booksRepository;
        this.readingRepository = readingRepository;
        this.behaviorProfileRepository = behaviorProfileRepository;
        this.wishlistRepository = wishlistRepository;
        this.bookCategoryRepository = bookCategoryRepository;
        this.modelClient = modelClient;
        this.userService = userService;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public RecommendResponse recommend(Long userId, RecommendRequest request) {
        String mode = normalizeMode(request == null ? null : request.mode());
        String moodTag = request == null ? "" : safeTrim(request.moodTag());
        String query = request == null ? "" : safeTrim(request.query());
        List<TurnInput> recentTurns = request == null || request.recentTurns() == null
                ? List.of()
                : request.recentTurns();
        List<LocalBookInput> localBooks = request == null || request.localBooks() == null
                ? List.of()
                : request.localBooks();

        List<BookshelfCandidate> candidates = loadBookshelfCandidates(userId, query, moodTag, localBooks);
        if (MODE_BOOKSHELF_ONLY.equals(mode) && candidates.isEmpty()) {
            return new RecommendResponse(
                    "翻了一圈，你云端书架里暂时还没有书呢。切到「发现新书」我给你挑几本？",
                    "witty",
                    List.of());
        }

        String profileSummary = loadProfileSummary(userId);
        String prompt = PromptTemplates.render(
                "companion/book-recommend",
                PromptTemplates.param("mode", mode),
                PromptTemplates.param("profileSummary", profileSummary),
                PromptTemplates.param("bookshelfSummary", formatCandidates(candidates)),
                PromptTemplates.param("recentTurns", formatRecentTurns(recentTurns)),
                PromptTemplates.param("moodTag", moodTag.isEmpty() ? "无" : moodTag),
                PromptTemplates.param("query", query.isEmpty() ? "帮我随便挑一本合适的书" : query));

        try {
            String raw = modelClient.chat(prompt, ModelClient.ChatOptions.defaults());
            RecommendResponse parsed = parseAndSanitize(raw, mode, candidates);
            if (parsed != null) {
                return parsed;
            }
        } catch (Exception ex) {
            log.warn("Noe recommend LLM call failed for user {}: {}", userId, ex.getMessage());
        }

        return buildFallbackResponse(mode, candidates);
    }

    @Transactional(readOnly = true)
    public List<WishlistItemView> listWishlist(Long userId) {
        return wishlistRepository.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .map(NoeCompanionService::toView)
                .toList();
    }

    @Transactional
    public WishlistItemView addWishlist(Long userId, WishlistCreateRequest request) {
        if (request == null || request.title() == null || request.title().isBlank()) {
            throw ErrorCode.BAD_REQUEST.toException("书名不能为空");
        }
        String normalizedTitle = request.title().trim();
        Optional<NoeWishlistItem> existing =
                wishlistRepository.findByUserIdAndTitleIgnoreCase(userId, normalizedTitle);
        if (existing.isPresent()) {
            return toView(existing.get());
        }
        NoeWishlistItem item = new NoeWishlistItem();
        item.setUserId(userId);
        item.setTitle(normalizedTitle);
        item.setAuthor(safeTrim(request.author()));
        item.setReason(safeTrim(request.reason()));
        item.setCreatedAt(LocalDateTime.now(clock));
        return toView(wishlistRepository.save(item));
    }

    @Transactional
    public void deleteWishlist(Long userId, Long itemId) {
        NoeWishlistItem item = wishlistRepository
                .findByIdAndUserId(itemId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("想读条目不存在"));
        wishlistRepository.delete(item);
    }

    private List<BookshelfCandidate> loadBookshelfCandidates(
            Long userId, String query, String moodTag, List<LocalBookInput> localBooks) {
        Map<Long, Books> booksById = new LinkedHashMap<>();

        // 1. User's explicit bookshelf entries
        List<Bookshelf> shelfItems = bookshelfRepository.findByUserId(userId);
        List<Long> explicitIds = new ArrayList<>();
        if (shelfItems != null) {
            for (Bookshelf s : shelfItems) {
                if (s.getBookId() != null) {
                    explicitIds.add(s.getBookId());
                }
            }
        }

        // 2. User's reading history entries (recently read / in-progress)
        List<Reading> allReadings = readingRepository.findByUserId(userId);
        Map<Long, Reading> readingByBookId = new HashMap<>();
        if (allReadings != null) {
            for (Reading r : allReadings) {
                if (r.getBookId() != null) {
                    readingByBookId.put(r.getBookId(), r);
                    explicitIds.add(r.getBookId());
                }
            }
        }

        if (!explicitIds.isEmpty()) {
            List<Long> distinctIds = explicitIds.stream().distinct().toList();
            for (Books book : booksRepository.findAllById(distinctIds)) {
                if (book != null && book.getId() != null) {
                    booksById.putIfAbsent(book.getId(), book);
                }
            }
        }

        // 3. Cloud library books visible to admin (full unpaged catalog — no fixed book-count cap)
        boolean isAdmin = isCurrentUserAdmin(userId);
        Set<Long> adminVisibleIds = new HashSet<>();
        if (isAdmin) {
            Page<Books> cloudPage = booksRepository.findVisibleAdminBooks(
                    null,
                    false,
                    null,
                    Pageable.unpaged());
            if (cloudPage != null && cloudPage.getContent() != null) {
                for (Books book : cloudPage.getContent()) {
                    if (book != null && book.getId() != null) {
                        adminVisibleIds.add(book.getId());
                        booksById.putIfAbsent(book.getId(), book);
                    }
                }
            }
        }

        // Deduplicate DB books by normalized title: prefer entries with local sourceFilePath
        // (or returned by findVisibleAdminBooks), then cloudDrivePath, while inheriting reading
        // progress from duplicate history rows.
        Map<String, Books> preferredByTitle = new LinkedHashMap<>();
        Map<String, Reading> bestReadingByTitle = new HashMap<>();
        for (Books book : booksById.values()) {
            if (book.getTitle() == null || book.getTitle().isBlank()) {
                continue;
            }
            String titleKey = normalizeTitleKey(book.getTitle());
            Reading reading = readingByBookId.get(book.getId());
            if (reading != null) {
                bestReadingByTitle.merge(titleKey, reading, NoeCompanionService::pickMoreRecentReading);
            }
            int rank = readabilityRank(book, adminVisibleIds);
            if (isAdmin && rank == 0) {
                continue;
            }
            Books existing = preferredByTitle.get(titleKey);
            if (existing == null || rank > readabilityRank(existing, adminVisibleIds)) {
                preferredByTitle.put(titleKey, book);
            }
        }

        Map<Long, String> categoryNamesById = loadCategoryNames();
        List<String> queryTokens = extractSearchTokens(query + " " + moodTag);
        LocalDateTime now = LocalDateTime.now(clock);
        List<BookshelfCandidate> result = new ArrayList<>();
        Set<String> seenTitles = new HashSet<>();

        for (Map.Entry<String, Books> entry : preferredByTitle.entrySet()) {
            String titleKey = entry.getKey();
            Books book = entry.getValue();
            String title = book.getTitle().trim();
            seenTitles.add(titleKey);
            Reading reading = readingByBookId.get(book.getId());
            if (reading == null) {
                reading = bestReadingByTitle.get(titleKey);
            }
            int progressPct = 0;
            long idleDays = 0;
            if (reading != null) {
                if (reading.getMaxProgressRatio() != null) {
                    progressPct = (int) Math.round(
                            Math.max(0.0, Math.min(1.0, reading.getMaxProgressRatio())) * 100.0);
                }
                if (reading.getUpdatedAt() != null) {
                    idleDays = Math.max(0, Duration.between(reading.getUpdatedAt(), now).toDays());
                }
            }
            // Single source of truth: book_category (categoryId -> name), never stale book.domain
            String categoryName = book.getCategoryId() != null
                    ? categoryNamesById.getOrDefault(book.getCategoryId(), "")
                    : "";
            String statusBadge = deriveStatusBadge(progressPct, idleDays);
            int queryScore = scoreQueryMatch(
                    title, safeTrim(book.getAuthor()), categoryName, safeTrim(book.getIntro()), queryTokens);
            String format = (book.getSourceFormat() != null && !book.getSourceFormat().isBlank())
                    ? book.getSourceFormat().trim().toLowerCase(Locale.ROOT)
                    : "epub";
            result.add(new BookshelfCandidate(
                    book.getId(),
                    book.getSourceHash(),
                    title,
                    safeTrim(book.getAuthor()),
                    categoryName,
                    progressPct,
                    idleDays,
                    statusBadge,
                    queryScore,
                    book.getCloudDrivePath(),
                    format));
        }

        // 4. Merge device-local books sent by the client (deduplicated by title against cloud catalog)
        if (localBooks != null) {
            for (LocalBookInput local : localBooks) {
                if (local == null || local.title() == null || local.title().isBlank()) continue;
                String title = local.title().trim();
                String key = normalizeTitleKey(title);
                if (!seenTitles.add(key)) continue;
                int progressPct = local.progressPercent() == null
                        ? 0
                        : Math.max(0, Math.min(100, local.progressPercent()));
                long idleDays = local.idleDays() == null ? 0 : Math.max(0, local.idleDays());
                String author = safeTrim(local.author());
                int queryScore = scoreQueryMatch(title, author, "本地书架", "", queryTokens);
                result.add(new BookshelfCandidate(
                        null,
                        safeTrim(local.hash()),
                        title,
                        author,
                        "本地书架",
                        progressPct,
                        idleDays,
                        deriveStatusBadge(progressPct, idleDays),
                        queryScore,
                        null,
                        null));
            }
        }

        if (result.isEmpty()) {
            return List.of();
        }

        // Prioritize: higher query token match -> unfinished in-progress/stalled -> unread -> finished
        // Return full sorted list; prompt serialization enforces dynamic MAX_CATALOG_CHARS budget.
        result.sort(Comparator
                .comparingInt((BookshelfCandidate c) -> -c.queryScore())
                .thenComparingInt(c -> c.progressPercent() >= 95 ? 2 : (c.progressPercent() >= 5 ? 0 : 1))
                .thenComparingLong(c -> -c.idleDays()));
        return result;
    }

    private Map<Long, String> loadCategoryNames() {
        Map<Long, String> map = new HashMap<>();
        if (bookCategoryRepository == null) return map;
        List<BookCategory> categories = bookCategoryRepository.findAllByOrderBySortOrderAscIdAsc();
        if (categories != null) {
            for (BookCategory cat : categories) {
                if (cat != null && cat.getId() != null && cat.getName() != null) {
                    map.put(cat.getId(), cat.getName().trim());
                }
            }
        }
        return map;
    }

    private boolean isCurrentUserAdmin(Long userId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()))) {
            return true;
        }
        return userService != null && userService.isAdmin(userId);
    }

    private static List<String> extractSearchTokens(String raw) {
        String cleaned = safeTrim(raw).toLowerCase(Locale.ROOT);
        if (cleaned.isEmpty()) return List.of();
        Set<String> tokens = new HashSet<>();
        for (String part : cleaned.split("[\\s,，。！？、；：\"'《》()（）·]+")) {
            if (part.length() < 2) continue;
            tokens.add(part);
            // Also extract 2-char CJK bigrams so natural sentences match book titles & categories
            for (int i = 0; i + 2 <= part.length(); i++) {
                String bg = part.substring(i, i + 2);
                if (bg.codePoints().allMatch(cp -> cp >= 0x4E00 && cp <= 0x9FFF)) {
                    tokens.add(bg);
                }
            }
        }
        return new ArrayList<>(tokens);
    }

    private static int scoreQueryMatch(
            String title, String author, String domain, String intro, List<String> tokens) {
        if (tokens.isEmpty()) return 0;
        String t = title.toLowerCase(Locale.ROOT);
        String a = author.toLowerCase(Locale.ROOT);
        String d = domain.toLowerCase(Locale.ROOT);
        String in = intro.toLowerCase(Locale.ROOT);
        int score = 0;
        for (String tok : tokens) {
            if (t.contains(tok)) score += 6;
            if (d.contains(tok)) score += 5;
            if (a.contains(tok)) score += 4;
            if (!in.isEmpty() && in.contains(tok)) score += 2;
        }
        return score;
    }

    private String loadProfileSummary(Long userId) {
        Optional<UserReadingBehaviorProfile> opt = behaviorProfileRepository.findByUserId(userId);
        if (opt.isEmpty() || !opt.get().isBehaviorTrackingEnabled()) {
            return "暂无显著行为画像，保持轻松友好的通用推荐。";
        }
        UserReadingBehaviorProfile bp = opt.get();
        StringBuilder sb = new StringBuilder();
        if (bp.getFocusTier() != null && !bp.getFocusTier().isBlank()) {
            sb.append("专注档位: ").append(bp.getFocusTier()).append("；");
        }
        if (bp.getBaselineCharsPerMinute() > 0) {
            sb.append("日常阅读节奏约 ")
                    .append(Math.round(bp.getBaselineCharsPerMinute()))
                    .append(" 字/分钟。");
        }
        return sb.isEmpty() ? "正在积累阅读习惯。" : sb.toString();
    }

    private RecommendResponse parseAndSanitize(
            String raw, String mode, List<BookshelfCandidate> candidates) {
        String jsonText = extractJsonObject(raw);
        if (jsonText == null) {
            return null;
        }
        JSONObject root = new JSONObject(jsonText);
        String reply = safeTrim(root.optString("reply", ""));
        if (reply.isEmpty()) {
            return null;
        }
        String mood = safeTrim(root.optString("moodState", "witty")).toLowerCase(Locale.ROOT);
        if (!VALID_MOODS.contains(mood)) {
            mood = "witty";
        }

        Map<Long, BookshelfCandidate> byId = new HashMap<>();
        Map<String, BookshelfCandidate> byTitle = new HashMap<>();
        Set<String> shelfTitles = new HashSet<>();
        for (BookshelfCandidate c : candidates) {
            if (c.bookId() != null) {
                byId.put(c.bookId(), c);
            }
            String key = normalizeTitleKey(c.title());
            byTitle.putIfAbsent(key, c);
            shelfTitles.add(key);
        }

        List<RecommendationItem> sanitized = new ArrayList<>();
        Set<String> seenTitles = new HashSet<>();
        JSONArray arr = root.optJSONArray("recommendations");
        if (arr != null) {
            for (int i = 0; i < arr.length() && sanitized.size() < MAX_RECOMMENDATIONS; i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String title = safeTrim(obj.optString("title", ""));
                if (title.isEmpty()) continue;
                String titleKey = normalizeTitleKey(title);
                if (!seenTitles.add(titleKey)) continue;

                String rawSource = safeTrim(obj.optString("source", "")).toUpperCase(Locale.ROOT);
                Long rawBookId = obj.has("bookId") && !obj.isNull("bookId")
                        ? obj.optLong("bookId", -1L)
                        : null;
                if (rawBookId != null && rawBookId <= 0) {
                    rawBookId = null;
                }
                BookshelfCandidate matched = rawBookId != null ? byId.get(rawBookId) : null;
                if (matched == null) {
                    matched = byTitle.get(titleKey);
                }
                String reason = safeTrim(obj.optString("reason", ""));
                if (reason.isEmpty()) {
                    reason = "这本很贴合你现在的状态，可以先翻两页试试。";
                }

                if (MODE_BOOKSHELF_ONLY.equals(mode)) {
                    if (matched == null) continue;
                    sanitized.add(toBookshelfRecommendation(matched, reason));
                } else if (MODE_DISCOVER_EXTERNAL.equals(mode)) {
                    if (shelfTitles.contains(titleKey)) continue;
                    sanitized.add(new RecommendationItem(
                            "EXTERNAL",
                            null,
                            null,
                            title,
                            safeTrim(obj.optString("author", "")),
                            "书架外发现",
                            reason));
                } else {
                    // SMART mode
                    if (matched != null && !"EXTERNAL".equals(rawSource)) {
                        sanitized.add(toBookshelfRecommendation(matched, reason));
                    } else if (matched != null) {
                        sanitized.add(toBookshelfRecommendation(matched, reason));
                    } else {
                        sanitized.add(new RecommendationItem(
                                "EXTERNAL",
                                null,
                                null,
                                title,
                                safeTrim(obj.optString("author", "")),
                                "书架外发现",
                                reason));
                    }
                }
            }
        }
        return new RecommendResponse(reply, mood, sanitized);
    }

    private RecommendResponse buildFallbackResponse(String mode, List<BookshelfCandidate> candidates) {
        if (MODE_DISCOVER_EXTERNAL.equals(mode) || candidates.isEmpty()) {
            return new RecommendResponse(
                    "刚才连线有点打盹，没法帮你翻站外书单，稍后再喊我试试？",
                    "rest",
                    List.of());
        }
        List<RecommendationItem> picks = candidates.stream()
                .limit(2)
                .map(c -> toBookshelfRecommendation(
                        c,
                        c.idleDays() >= 7
                                ? "它在书架躺了一阵子了，顺手捡起来翻两页挺合适。"
                                : "先从书架里顺手翻这本，零门槛开读。"))
                .toList();
        return new RecommendResponse(
                "网络有点小脾气，我先直接帮你从书架里顺手捞了两本：",
                "witty",
                picks);
    }

    private static RecommendationItem toBookshelfRecommendation(BookshelfCandidate c, String reason) {
        return new RecommendationItem(
                "BOOKSHELF",
                c.bookId(),
                c.bookHash(),
                c.title(),
                c.author(),
                c.statusBadge(),
                reason,
                c.cloudDrivePath(),
                c.format());
    }

    private static int readabilityRank(Books book, Set<Long> adminVisibleIds) {
        if ((book.getSourceFilePath() != null && !book.getSourceFilePath().isBlank())
                || (book.getId() != null && adminVisibleIds.contains(book.getId()))) {
            return 2;
        }
        if (book.getCloudDrivePath() != null && !book.getCloudDrivePath().isBlank()) {
            return 1;
        }
        return 0;
    }

    private static Reading pickMoreRecentReading(Reading a, Reading b) {
        if (a == null) return b;
        if (b == null) return a;
        if (a.getUpdatedAt() == null) return b;
        if (b.getUpdatedAt() == null) return a;
        return b.getUpdatedAt().isAfter(a.getUpdatedAt()) ? b : a;
    }

    private static String normalizeTitleKey(String raw) {
        String trimmed = safeTrim(raw);
        if (trimmed.length() >= 2 && trimmed.startsWith("《") && trimmed.endsWith("》")) {
            trimmed = trimmed.substring(1, trimmed.length() - 1).trim();
        }
        return trimmed.toLowerCase(Locale.ROOT);
    }

    private static String normalizeMode(String raw) {
        if (raw == null || raw.isBlank()) return MODE_SMART;
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        if (MODE_BOOKSHELF_ONLY.equals(upper) || MODE_DISCOVER_EXTERNAL.equals(upper)) {
            return upper;
        }
        return MODE_SMART;
    }

    private static String deriveStatusBadge(int progressPercent, long idleDays) {
        if (progressPercent >= 95) return "已读完";
        if (progressPercent >= 5 && idleDays >= 7) return "搁置 " + idleDays + " 天";
        if (progressPercent >= 5) return "在读 " + progressPercent + "%";
        return "未开封";
    }

    private static String formatCandidates(List<BookshelfCandidate> candidates) {
        if (candidates.isEmpty()) return "（书架为空）";
        StringBuilder sb = new StringBuilder();
        int included = 0;
        for (BookshelfCandidate c : candidates) {
            StringBuilder line = new StringBuilder();
            line.append('[').append(c.bookId() != null ? c.bookId() : "local").append("]《")
                    .append(c.title()).append('》');
            if (!c.author().isEmpty()) {
                line.append(' ').append(c.author());
            }
            if (!c.domain().isEmpty()) {
                line.append('|').append(c.domain());
            }
            line.append('|').append(c.statusBadge()).append('\n');
            if (sb.length() + line.length() > MAX_CATALOG_CHARS && included > 0) {
                sb.append("...（其余 ")
                        .append(candidates.size() - included)
                        .append(" 本因上下文预算省略）\n");
                break;
            }
            sb.append(line);
            included++;
        }
        return sb.toString();
    }

    private static String formatRecentTurns(List<TurnInput> turns) {
        if (turns == null || turns.isEmpty()) return "（无）";
        int start = Math.max(0, turns.size() - 4);
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < turns.size(); i++) {
            TurnInput t = turns.get(i);
            if (t == null || t.content() == null || t.content().isBlank()) continue;
            sb.append(t.role() == null ? "user" : t.role())
                    .append(": ")
                    .append(t.content().trim())
                    .append('\n');
        }
        return sb.isEmpty() ? "（无）" : sb.toString();
    }

    private static String extractJsonObject(String raw) {
        if (raw == null) return null;
        int start = raw.indexOf('{');
        int end = raw.lastIndexOf('}');
        if (start < 0 || end <= start) return null;
        return raw.substring(start, end + 1);
    }

    private static String safeTrim(String value) {
        return value == null ? "" : value.trim();
    }

    private static WishlistItemView toView(NoeWishlistItem item) {
        return new WishlistItemView(
                item.getId(),
                item.getTitle(),
                item.getAuthor(),
                item.getReason(),
                item.getCreatedAt() == null ? "" : item.getCreatedAt().format(ISO_FMT));
    }

    private record BookshelfCandidate(
            Long bookId,
            String bookHash,
            String title,
            String author,
            String domain,
            int progressPercent,
            long idleDays,
            String statusBadge,
            int queryScore,
            String cloudDrivePath,
            String format) {}
}
