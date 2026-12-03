package com.example.httpreading.dto;

import java.time.LocalDate;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public final class ReadingStatsDtos {
    private ReadingStatsDtos() {}

    public record BucketInput(
        Long bookId,
        String bookHash,
        @NotNull LocalDate date,
        @NotNull @Min(0) @Max(23) Integer hour,
        @NotNull @Min(0) Integer durationSeconds,
        @Min(0) Integer pagesRead
    ) {}

    public record ChapterBehaviorInput(
        Long bookId,
        String bookHash,
        @NotNull @Min(0) Integer chapterIndex,
        @NotNull LocalDate date,
        @NotNull @Min(0) Integer effectiveDurationSeconds,
        @Min(0) Integer charactersRead,
        @Min(0) Integer backtrackCount,
        @Min(0) Integer repeatDwellCount,
        @Min(0) Integer tocJumpCount,
        @Min(0) Integer lookupCount,
        @Min(0) Integer longestFocusSeconds,
        @Size(max = 16) String viewportKind
    ) {}

    public record SyncRequest(
        @NotBlank @Size(max = 64) String deviceId,
        @NotNull @Valid List<BucketInput> buckets,
        @Valid List<ChapterBehaviorInput> chapterBehaviors
    ) {
        public SyncRequest(String deviceId, List<BucketInput> buckets) {
            this(deviceId, buckets, null);
        }
    }

    public record SyncResponse(
        int syncedBuckets,
        int resolvedBooks,
        int syncedChapterBehaviors
    ) {
        public SyncResponse(int syncedBuckets, int resolvedBooks) {
            this(syncedBuckets, resolvedBooks, 0);
        }
    }

    public record UpdateDomainRequest(
        @NotBlank @Size(max = 32) String domain
    ) {}

    public record BookDomainResponse(
        Long bookId,
        String domain,
        String domainSource
    ) {}

    public record Overview(
        long totalSeconds,
        int activeDays,
        int currentStreak,
        int longestStreak,
        int booksCount,
        int pagesRead,
        long aiQuestionsCount,
        long annotationsCount
    ) {}

    public record DomainStat(
        String domain,
        long durationSeconds,
        double percentage,
        int bookCount
    ) {}

    public record BookStat(
        Long bookId,
        String title,
        String author,
        String coverUrl,
        String domain,
        String domainSource,
        long durationSeconds,
        int pagesRead,
        LocalDate lastReadDate
    ) {}

    public record HourlyStat(
        int hour,
        long durationSeconds
    ) {}

    public record WeekdayStat(
        int weekday,
        long durationSeconds
    ) {}

    public record DailyStat(
        LocalDate date,
        long durationSeconds
    ) {}

    public record Highlights(
        BookStat topBook,
        DailyStat peakDay,
        String favoriteSlot
    ) {}

    public record ReportResponse(
        String range,
        LocalDate startDate,
        LocalDate endDate,
        Overview overview,
        List<DomainStat> domains,
        List<BookStat> books,
        List<HourlyStat> hourlyDistribution,
        List<WeekdayStat> weekdayDistribution,
        List<DailyStat> dailyTimeline,
        Highlights highlights
    ) {}

    public record BookStatsResponse(
        Long bookId,
        String title,
        String author,
        String domain,
        String domainSource,
        long totalSeconds,
        int totalPages,
        int activeDays,
        List<DailyStat> dailyTimeline
    ) {}
}
