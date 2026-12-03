package com.example.httpreading.service;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;

import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.ReadingChapterBehaviorBucket;
import com.example.httpreading.domain.user.ReadingTimeBucket;
import com.example.httpreading.domain.user.UserBookDomain;
import com.example.httpreading.dto.ReadingStatsDtos.BookDomainResponse;
import com.example.httpreading.dto.ReadingStatsDtos.BookStat;
import com.example.httpreading.dto.ReadingStatsDtos.BookStatsResponse;
import com.example.httpreading.dto.ReadingStatsDtos.BucketInput;
import com.example.httpreading.dto.ReadingStatsDtos.ChapterBehaviorInput;
import com.example.httpreading.dto.ReadingStatsDtos.DailyStat;
import com.example.httpreading.dto.ReadingStatsDtos.DomainStat;
import com.example.httpreading.dto.ReadingStatsDtos.Highlights;
import com.example.httpreading.dto.ReadingStatsDtos.HourlyStat;
import com.example.httpreading.dto.ReadingStatsDtos.Overview;
import com.example.httpreading.dto.ReadingStatsDtos.ReportResponse;
import com.example.httpreading.dto.ReadingStatsDtos.SyncRequest;
import com.example.httpreading.dto.ReadingStatsDtos.SyncResponse;
import com.example.httpreading.dto.ReadingStatsDtos.WeekdayStat;
import com.example.httpreading.modules.context.conversation.ReadingConversationTurnRepository;
import com.example.httpreading.modules.profile.service.BookCategoryService;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.repository.ReadingChapterBehaviorBucketRepository;
import com.example.httpreading.repository.ReadingTimeBucketRepository;
import com.example.httpreading.repository.UserBookDomainRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReadingStatsService {
    private static final Logger log = LoggerFactory.getLogger(ReadingStatsService.class);

    private final ReadingTimeBucketRepository bucketRepository;
    private final ReadingChapterBehaviorBucketRepository chapterBehaviorRepository;
    private final UserBookDomainRepository userBookDomainRepository;
    private final BooksRepository booksRepository;
    private final BookCategoryService bookCategoryService;
    private final ReadingAnnotationRepository annotationRepository;
    private final ReadingConversationTurnRepository conversationTurnRepository;

    public ReadingStatsService(
            ReadingTimeBucketRepository bucketRepository,
            ReadingChapterBehaviorBucketRepository chapterBehaviorRepository,
            UserBookDomainRepository userBookDomainRepository,
            BooksRepository booksRepository,
            BookCategoryService bookCategoryService,
            ReadingAnnotationRepository annotationRepository,
            ReadingConversationTurnRepository conversationTurnRepository) {
        this.bucketRepository = bucketRepository;
        this.chapterBehaviorRepository = chapterBehaviorRepository;
        this.userBookDomainRepository = userBookDomainRepository;
        this.booksRepository = booksRepository;
        this.bookCategoryService = bookCategoryService;
        this.annotationRepository = annotationRepository;
        this.conversationTurnRepository = conversationTurnRepository;
    }

    @Transactional
    public SyncResponse syncBuckets(Long userId, SyncRequest request) {
        String deviceId = request.deviceId().trim();
        Map<String, Long> hashCache = new HashMap<>();
        Set<Long> booksToClassify = new LinkedHashSet<>();
        int synced = 0;

        for (BucketInput input : request.buckets()) {
            Long bookId = resolveBookId(input.bookId(), input.bookHash(), hashCache);
            if (bookId == null) {
                continue;
            }
            ReadingTimeBucket bucket = bucketRepository
                .findByUserIdAndBookIdAndDeviceIdAndStatDateAndStatHour(
                    userId, bookId, deviceId, input.date(), input.hour())
                .orElseGet(ReadingTimeBucket::new);
            bucket.setUserId(userId);
            bucket.setBookId(bookId);
            bucket.setDeviceId(deviceId);
            bucket.setStatDate(input.date());
            bucket.setStatHour(input.hour());
            bucket.setDurationSeconds(Math.max(0, input.durationSeconds()));
            bucket.setPagesRead(nonNegative(input.pagesRead()));
            bucketRepository.save(bucket);
            synced++;
            booksToClassify.add(bookId);
        }

        int syncedChapterBehaviors = syncChapterBehaviors(
            userId, deviceId, request.chapterBehaviors(), hashCache, booksToClassify);

        List<Long> unclassifiedBookIds = new ArrayList<>();
        if (!booksToClassify.isEmpty()) {
            for (Books book : booksRepository.findAllById(booksToClassify)) {
                if (book.getDomain() == null || book.getDomain().isBlank()) {
                    unclassifiedBookIds.add(book.getId());
                }
            }
        }
        if (!unclassifiedBookIds.isEmpty()) {
            CompletableFuture.runAsync(() -> classifyBooksBestEffort(unclassifiedBookIds));
        }

        return new SyncResponse(synced, booksToClassify.size(), syncedChapterBehaviors);
    }

    public ReportResponse getReport(
            Long userId, String rawRange, Integer year, Integer month, LocalDate referenceDate) {
        String range = normalizeRange(rawRange);
        LocalDate ref = referenceDate != null ? referenceDate : LocalDate.now();
        DateRange dateRange = computeDateRange(range, year, month, ref);

        List<ReadingTimeBucket> buckets = "all".equals(range)
            ? bucketRepository.findByUserId(userId)
            : bucketRepository.findByUserIdAndStatDateBetween(userId, dateRange.start(), dateRange.end());

        Set<Long> bookIds = new HashSet<>();
        for (ReadingTimeBucket bucket : buckets) {
            bookIds.add(bucket.getBookId());
        }

        Map<Long, Books> booksById = new HashMap<>();
        if (!bookIds.isEmpty()) {
            for (Books book : booksRepository.findAllById(bookIds)) {
                booksById.put(book.getId(), book);
            }
        }

        Map<Long, UserBookDomain> userDomainsByBookId = new HashMap<>();
        if (!bookIds.isEmpty()) {
            for (UserBookDomain item : userBookDomainRepository.findByUserIdAndBookIdIn(userId, bookIds)) {
                userDomainsByBookId.put(item.getBookId(), item);
            }
        }

        // Best-effort classification for any book still lacking a cached domain
        for (Books book : booksById.values()) {
            if ((book.getDomain() == null || book.getDomain().isBlank())
                    && !userDomainsByBookId.containsKey(book.getId())) {
                ensureBookDomainBestEffort(book);
            }
        }

        long totalSeconds = 0;
        int totalPages = 0;
        long[] hourlySeconds = new long[24];
        long[] weekdaySeconds = new long[7];
        Map<LocalDate, Long> dailySeconds = new TreeMap<>();
        Map<Long, BookAccumulator> bookAccumulators = new HashMap<>();

        for (ReadingTimeBucket bucket : buckets) {
            long secs = bucket.getDurationSeconds() == null ? 0L : bucket.getDurationSeconds();
            int pages = bucket.getPagesRead() == null ? 0 : bucket.getPagesRead();
            totalSeconds += secs;
            totalPages += pages;

            int hour = bucket.getStatHour();
            if (hour >= 0 && hour < 24) {
                hourlySeconds[hour] += secs;
            }
            int weekdayIdx = bucket.getStatDate().getDayOfWeek().getValue() - 1;
            weekdaySeconds[weekdayIdx] += secs;

            dailySeconds.merge(bucket.getStatDate(), secs, Long::sum);
            bookAccumulators
                .computeIfAbsent(bucket.getBookId(), id -> new BookAccumulator())
                .add(secs, pages, bucket.getStatDate());
        }

        List<BookStat> bookStats = new ArrayList<>();
        Map<String, DomainAccumulator> domainAccumulators = new HashMap<>();

        for (Map.Entry<Long, BookAccumulator> entry : bookAccumulators.entrySet()) {
            Long bookId = entry.getKey();
            BookAccumulator acc = entry.getValue();
            Books book = booksById.get(bookId);
            UserBookDomain override = userDomainsByBookId.get(bookId);

            String domain;
            String domainSource;
            if (override != null && override.getDomain() != null && !override.getDomain().isBlank()) {
                domain = override.getDomain();
                domainSource = "USER";
            } else if (book != null && book.getDomain() != null && !book.getDomain().isBlank()) {
                domain = book.getDomain();
                domainSource = "AI";
            } else {
                domain = BookCategoryService.OTHER;
                domainSource = "AI";
            }

            bookStats.add(new BookStat(
                bookId,
                book != null && book.getTitle() != null ? book.getTitle() : "Book #" + bookId,
                book != null && book.getAuthor() != null ? book.getAuthor() : "",
                book != null ? book.getCoverUrl() : null,
                domain,
                domainSource,
                acc.seconds,
                acc.pages,
                acc.lastReadDate));

            domainAccumulators
                .computeIfAbsent(domain, d -> new DomainAccumulator())
                .add(acc.seconds);
        }

        bookStats.sort(Comparator.comparingLong(BookStat::durationSeconds).reversed());

        long finalTotalSeconds = totalSeconds;
        List<DomainStat> domainStats = domainAccumulators.entrySet().stream()
            .map(entry -> {
                long secs = entry.getValue().seconds;
                double pct = finalTotalSeconds > 0
                    ? Math.round((secs * 1000.0) / finalTotalSeconds) / 10.0
                    : 0.0;
                return new DomainStat(entry.getKey(), secs, pct, entry.getValue().bookCount);
            })
            .sorted(Comparator.comparingLong(DomainStat::durationSeconds).reversed())
            .toList();

        List<HourlyStat> hourlyDistribution = new ArrayList<>(24);
        for (int h = 0; h < 24; h++) {
            hourlyDistribution.add(new HourlyStat(h, hourlySeconds[h]));
        }

        List<WeekdayStat> weekdayDistribution = new ArrayList<>(7);
        for (int d = 0; d < 7; d++) {
            weekdayDistribution.add(new WeekdayStat(d + 1, weekdaySeconds[d]));
        }

        List<DailyStat> dailyTimeline = dailySeconds.entrySet().stream()
            .map(e -> new DailyStat(e.getKey(), e.getValue()))
            .toList();

        DailyStat peakDay = dailyTimeline.stream()
            .max(Comparator.comparingLong(DailyStat::durationSeconds))
            .orElse(null);

        BookStat topBook = bookStats.isEmpty() ? null : bookStats.get(0);
        String favoriteSlot = computeFavoriteSlot(hourlySeconds, totalSeconds);

        Set<LocalDate> allReadingDates = new HashSet<>();
        for (ReadingTimeBucket bucket : bucketRepository.findByUserId(userId)) {
            if (bucket.getDurationSeconds() != null && bucket.getDurationSeconds() > 0) {
                allReadingDates.add(bucket.getStatDate());
            }
        }
        int currentStreak = computeCurrentStreak(allReadingDates, ref);
        int longestStreak = computeLongestStreak(dailySeconds.keySet());

        long aiQuestionsCount = conversationTurnRepository.countByUserId(userId);
        long annotationsCount = "all".equals(range)
            ? annotationRepository.countByUserId(userId)
            : annotationRepository.countByUserIdAndUpdatedAtBetween(
                userId,
                dateRange.start().atStartOfDay(),
                dateRange.end().plusDays(1).atStartOfDay());

        Overview overview = new Overview(
            totalSeconds,
            (int) dailySeconds.values().stream().filter(v -> v > 0).count(),
            currentStreak,
            longestStreak,
            bookStats.size(),
            totalPages,
            aiQuestionsCount,
            annotationsCount);

        return new ReportResponse(
            range,
            dateRange.start(),
            dateRange.end(),
            overview,
            domainStats,
            bookStats,
            hourlyDistribution,
            weekdayDistribution,
            dailyTimeline,
            new Highlights(topBook, peakDay, favoriteSlot));
    }

    @Transactional
    public BookDomainResponse updateBookDomain(Long userId, Long bookId, String domain) {
        if (!bookCategoryService.isAllowed(domain)) {
            throw new IllegalArgumentException("不支持的领域分类");
        }
        if (!booksRepository.existsById(bookId)) {
            throw new IllegalArgumentException("书籍不存在");
        }
        String normalized = domain.trim();
        UserBookDomain entry = userBookDomainRepository.findByUserIdAndBookId(userId, bookId)
            .orElseGet(UserBookDomain::new);
        entry.setUserId(userId);
        entry.setBookId(bookId);
        entry.setDomain(normalized);
        userBookDomainRepository.save(entry);
        return new BookDomainResponse(bookId, normalized, "USER");
    }

    @Transactional
    public BookDomainResponse resetBookDomain(Long userId, Long bookId) {
        Books book = booksRepository.findById(bookId)
            .orElseThrow(() -> new IllegalArgumentException("书籍不存在"));
        userBookDomainRepository.deleteByUserIdAndBookId(userId, bookId);
        String resolved = ensureBookDomainBestEffort(book);
        return new BookDomainResponse(bookId, resolved, "AI");
    }

    public BookStatsResponse getBookStats(Long userId, Long bookId) {
        Books book = booksRepository.findById(bookId)
            .orElseThrow(() -> new IllegalArgumentException("书籍不存在"));
        List<ReadingTimeBucket> buckets = bucketRepository.findByUserIdAndBookId(userId, bookId);
        long totalSeconds = 0;
        int totalPages = 0;
        Map<LocalDate, Long> daily = new TreeMap<>();
        for (ReadingTimeBucket bucket : buckets) {
            long secs = bucket.getDurationSeconds() == null ? 0L : bucket.getDurationSeconds();
            int pages = bucket.getPagesRead() == null ? 0 : bucket.getPagesRead();
            totalSeconds += secs;
            totalPages += pages;
            daily.merge(bucket.getStatDate(), secs, Long::sum);
        }

        UserBookDomain override = userBookDomainRepository.findByUserIdAndBookId(userId, bookId).orElse(null);
        String domain;
        String source;
        if (override != null && override.getDomain() != null && !override.getDomain().isBlank()) {
            domain = override.getDomain();
            source = "USER";
        } else {
            domain = ensureBookDomainBestEffort(book);
            source = "AI";
        }

        List<DailyStat> timeline = daily.entrySet().stream()
            .map(e -> new DailyStat(e.getKey(), e.getValue()))
            .toList();

        return new BookStatsResponse(
            bookId,
            book.getTitle(),
            book.getAuthor(),
            domain,
            source,
            totalSeconds,
            totalPages,
            (int) daily.values().stream().filter(v -> v > 0).count(),
            timeline);
    }

    public List<String> allowedDomains() {
        return bookCategoryService.allowedCategories();
    }

    private int syncChapterBehaviors(
            Long userId,
            String deviceId,
            List<ChapterBehaviorInput> inputs,
            Map<String, Long> hashCache,
            Set<Long> booksToClassify) {
        if (inputs == null || inputs.isEmpty()) {
            return 0;
        }
        int synced = 0;
        for (ChapterBehaviorInput input : inputs) {
            Long bookId = resolveBookId(input.bookId(), input.bookHash(), hashCache);
            if (bookId == null) {
                continue;
            }
            int chapterIndex = nonNegative(input.chapterIndex());
            ReadingChapterBehaviorBucket bucket = chapterBehaviorRepository
                .findByUserIdAndBookIdAndChapterIndexAndDeviceIdAndStatDate(
                    userId, bookId, chapterIndex, deviceId, input.date())
                .orElseGet(ReadingChapterBehaviorBucket::new);
            bucket.setUserId(userId);
            bucket.setBookId(bookId);
            bucket.setChapterIndex(chapterIndex);
            bucket.setDeviceId(deviceId);
            bucket.setStatDate(input.date());
            bucket.setEffectiveDurationSeconds(nonNegative(input.effectiveDurationSeconds()));
            bucket.setCharactersRead(nonNegative(input.charactersRead()));
            bucket.setBacktrackCount(nonNegative(input.backtrackCount()));
            bucket.setRepeatDwellCount(nonNegative(input.repeatDwellCount()));
            bucket.setTocJumpCount(nonNegative(input.tocJumpCount()));
            bucket.setLookupCount(nonNegative(input.lookupCount()));
            bucket.setLongestFocusSeconds(nonNegative(input.longestFocusSeconds()));
            bucket.setViewportKind(normalizeViewportKind(input.viewportKind()));
            chapterBehaviorRepository.save(bucket);
            synced++;
            booksToClassify.add(bookId);
        }
        return synced;
    }

    private Long resolveBookId(Long bookId, String bookHash, Map<String, Long> hashCache) {
        if (bookId != null && bookId > 0) {
            return bookId;
        }
        if (bookHash == null || bookHash.isBlank()) {
            return null;
        }
        String hash = bookHash.trim();
        if (hashCache.containsKey(hash)) {
            return hashCache.get(hash);
        }
        Long found = booksRepository.findBySourceHash(hash).map(Books::getId).orElse(null);
        hashCache.put(hash, found);
        return found;
    }

    private static int nonNegative(Integer value) {
        return value == null ? 0 : Math.max(0, value);
    }

    private static String normalizeViewportKind(String rawViewportKind) {
        if (rawViewportKind == null || rawViewportKind.isBlank()) {
            return null;
        }
        return switch (rawViewportKind.trim().toLowerCase()) {
            case "mobile", "desktop", "eink" -> rawViewportKind.trim().toLowerCase();
            default -> null;
        };
    }

    private void classifyBooksBestEffort(List<Long> bookIds) {
        for (Long bookId : bookIds) {
            booksRepository.findById(bookId).ifPresent(this::ensureBookDomainBestEffort);
        }
    }

    private String ensureBookDomainBestEffort(Books book) {
        if (book.getDomain() != null && !book.getDomain().isBlank()) {
            return book.getDomain();
        }
        try {
            String resolved = bookCategoryService.resolve(book.getId(), null);
            book.setDomain(resolved);
            book.setDomainUpdatedAt(LocalDateTime.now());
            booksRepository.save(book);
            return resolved;
        } catch (Exception ex) {
            log.warn("自动归类书籍领域失败 - bookId:{}, message:{}", book.getId(), ex.getMessage());
            return BookCategoryService.OTHER;
        }
    }

    private static String normalizeRange(String rawRange) {
        if (rawRange == null) return "year";
        return switch (rawRange.trim().toLowerCase()) {
            case "week", "month", "year", "all" -> rawRange.trim().toLowerCase();
            default -> "year";
        };
    }

    private static DateRange computeDateRange(
            String range, Integer year, Integer month, LocalDate ref) {
        return switch (range) {
            case "week" -> {
                LocalDate start = ref.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
                yield new DateRange(start, start.plusDays(6));
            }
            case "month" -> {
                int y = year != null ? year : ref.getYear();
                int m = month != null ? Math.max(1, Math.min(12, month)) : ref.getMonthValue();
                LocalDate start = LocalDate.of(y, m, 1);
                yield new DateRange(start, start.withDayOfMonth(start.lengthOfMonth()));
            }
            case "year" -> {
                int y = year != null ? year : ref.getYear();
                yield new DateRange(LocalDate.of(y, 1, 1), LocalDate.of(y, 12, 31));
            }
            default -> new DateRange(null, null);
        };
    }

    private static String computeFavoriteSlot(long[] hourlySeconds, long totalSeconds) {
        if (totalSeconds <= 0) return null;
        long morning = 0;
        long afternoon = 0;
        long evening = 0;
        long lateNight = 0;
        for (int h = 0; h < 24; h++) {
            if (h >= 6 && h <= 11) morning += hourlySeconds[h];
            else if (h >= 12 && h <= 17) afternoon += hourlySeconds[h];
            else if (h >= 18 && h <= 21) evening += hourlySeconds[h];
            else lateNight += hourlySeconds[h];
        }
        String best = "morning";
        long max = morning;
        if (afternoon > max) { max = afternoon; best = "afternoon"; }
        if (evening > max) { max = evening; best = "evening"; }
        if (lateNight > max) { best = "late_night"; }
        return best;
    }

    private static int computeCurrentStreak(Set<LocalDate> dates, LocalDate today) {
        if (dates.isEmpty()) return 0;
        LocalDate cursor = dates.contains(today) ? today : today.minusDays(1);
        int streak = 0;
        while (dates.contains(cursor)) {
            streak++;
            cursor = cursor.minusDays(1);
        }
        return streak;
    }

    private static int computeLongestStreak(Set<LocalDate> sortedDates) {
        if (sortedDates.isEmpty()) return 0;
        int longest = 0;
        int current = 0;
        LocalDate prev = null;
        for (LocalDate date : sortedDates) {
            if (prev != null && prev.plusDays(1).equals(date)) {
                current++;
            } else {
                current = 1;
            }
            if (current > longest) longest = current;
            prev = date;
        }
        return longest;
    }

    private record DateRange(LocalDate start, LocalDate end) {}

    private static final class BookAccumulator {
        long seconds;
        int pages;
        LocalDate lastReadDate;

        void add(long secs, int pgs, LocalDate date) {
            this.seconds += secs;
            this.pages += pgs;
            if (this.lastReadDate == null || date.isAfter(this.lastReadDate)) {
                this.lastReadDate = date;
            }
        }
    }

    private static final class DomainAccumulator {
        long seconds;
        int bookCount;

        void add(long secs) {
            this.seconds += secs;
            this.bookCount++;
        }
    }
}
