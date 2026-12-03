package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.ReadingChapterBehaviorBucket;
import com.example.httpreading.domain.user.ReadingTimeBucket;
import com.example.httpreading.domain.user.UserBookDomain;
import com.example.httpreading.dto.ReadingStatsDtos.BookDomainResponse;
import com.example.httpreading.dto.ReadingStatsDtos.BucketInput;
import com.example.httpreading.dto.ReadingStatsDtos.ChapterBehaviorInput;
import com.example.httpreading.dto.ReadingStatsDtos.ReportResponse;
import com.example.httpreading.dto.ReadingStatsDtos.SyncRequest;
import com.example.httpreading.dto.ReadingStatsDtos.SyncResponse;
import com.example.httpreading.modules.context.conversation.ReadingConversationTurnRepository;
import com.example.httpreading.modules.profile.service.BookCategoryService;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.repository.ReadingChapterBehaviorBucketRepository;
import com.example.httpreading.repository.ReadingTimeBucketRepository;
import com.example.httpreading.repository.UserBookDomainRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ReadingStatsServiceTest {
    @Mock private ReadingTimeBucketRepository bucketRepository;
    @Mock private ReadingChapterBehaviorBucketRepository chapterBehaviorRepository;
    @Mock private UserBookDomainRepository userBookDomainRepository;
    @Mock private BooksRepository booksRepository;
    @Mock private BookCategoryService bookCategoryService;
    @Mock private ReadingAnnotationRepository annotationRepository;
    @Mock private ReadingConversationTurnRepository conversationTurnRepository;

    private ReadingStatsService service;

    @BeforeEach
    void setUp() {
        service = new ReadingStatsService(
            bucketRepository,
            chapterBehaviorRepository,
            userBookDomainRepository,
            booksRepository,
            bookCategoryService,
            annotationRepository,
            conversationTurnRepository);
    }

    @Test
    void syncResolvesBookByHashAndUpsertsBucket() {
        Books book = new Books();
        book.setId(22L);
        book.setDomain("技术");
        when(booksRepository.findBySourceHash("abc123")).thenReturn(Optional.of(book));
        when(booksRepository.findAllById(any())).thenReturn(List.of(book));
        when(bucketRepository.findByUserIdAndBookIdAndDeviceIdAndStatDateAndStatHour(
            1L, 22L, "dev-1", LocalDate.of(2026, 12, 1), 21))
            .thenReturn(Optional.empty());

        SyncResponse result = service.syncBuckets(1L, new SyncRequest(
            "dev-1",
            List.of(new BucketInput(null, "abc123", LocalDate.of(2026, 12, 1), 21, 1200, 15))));

        assertEquals(1, result.syncedBuckets());
        assertEquals(1, result.resolvedBooks());
        verify(bucketRepository).save(any(ReadingTimeBucket.class));
    }

    @Test
    void reportAggregatesDomainsWithUserOverridePrecedence() {
        Books b1 = new Books();
        b1.setId(10L);
        b1.setTitle("Clean Architecture");
        b1.setAuthor("Robert Martin");
        b1.setDomain("技术");

        Books b2 = new Books();
        b2.setId(11L);
        b2.setTitle("Thinking, Fast and Slow");
        b2.setAuthor("Kahneman");
        b2.setDomain("经济学");

        ReadingTimeBucket t1 = new ReadingTimeBucket();
        t1.setUserId(1L);
        t1.setBookId(10L);
        t1.setDeviceId("mac");
        t1.setStatDate(LocalDate.of(2026, 12, 1));
        t1.setStatHour(23);
        t1.setDurationSeconds(1800);
        t1.setPagesRead(20);

        ReadingTimeBucket t2 = new ReadingTimeBucket();
        t2.setUserId(1L);
        t2.setBookId(11L);
        t2.setDeviceId("mac");
        t2.setStatDate(LocalDate.of(2026, 12, 1));
        t2.setStatHour(23);
        t2.setDurationSeconds(1800);
        t2.setPagesRead(25);

        UserBookDomain override = new UserBookDomain();
        override.setUserId(1L);
        override.setBookId(11L);
        override.setDomain("心理学");

        when(bucketRepository.findByUserIdAndStatDateBetween(
            1L, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 12, 31)))
            .thenReturn(List.of(t1, t2));
        when(bucketRepository.findByUserId(1L)).thenReturn(List.of(t1, t2));
        when(booksRepository.findAllById(any())).thenReturn(List.of(b1, b2));
        when(userBookDomainRepository.findByUserIdAndBookIdIn(any(), any())).thenReturn(List.of(override));
        when(conversationTurnRepository.countByUserId(1L)).thenReturn(7L);
        when(annotationRepository.countByUserIdAndUpdatedAtBetween(any(), any(), any())).thenReturn(4L);

        ReportResponse report = service.getReport(1L, "year", 2026, null, LocalDate.of(2026, 12, 1));

        assertEquals(3600L, report.overview().totalSeconds());
        assertEquals(1, report.overview().activeDays());
        assertEquals(1, report.overview().currentStreak());
        assertEquals(7L, report.overview().aiQuestionsCount());
        assertEquals(4L, report.overview().annotationsCount());
        assertEquals(2, report.domains().size());
        assertEquals("心理学", report.books().stream().filter(b -> b.bookId().equals(11L)).findFirst().orElseThrow().domain());
        assertEquals("USER", report.books().stream().filter(b -> b.bookId().equals(11L)).findFirst().orElseThrow().domainSource());
        assertEquals("late_night", report.highlights().favoriteSlot());
    }

    @Test
    void updateBookDomainRejectsInvalidCategory() {
        when(bookCategoryService.isAllowed("未知")).thenReturn(false);
        assertThrows(IllegalArgumentException.class, () -> service.updateBookDomain(1L, 10L, "未知"));
    }

    @Test
    void updateBookDomainSavesValidOverride() {
        when(bookCategoryService.isAllowed("历史")).thenReturn(true);
        when(booksRepository.existsById(10L)).thenReturn(true);
        when(userBookDomainRepository.findByUserIdAndBookId(1L, 10L)).thenReturn(Optional.empty());

        BookDomainResponse res = service.updateBookDomain(1L, 10L, "历史");
        assertEquals("历史", res.domain());
        assertEquals("USER", res.domainSource());
        verify(userBookDomainRepository).save(any(UserBookDomain.class));
    }

    @Test
    void syncUpsertsChapterBehaviorIdempotentlyAndSanitizesFields() {
        Books book = new Books();
        book.setId(22L);
        book.setDomain("技术");
        ReadingChapterBehaviorBucket existing = new ReadingChapterBehaviorBucket();
        existing.setId(99L);
        existing.setEffectiveDurationSeconds(100);

        when(booksRepository.findBySourceHash("abc123")).thenReturn(Optional.of(book));
        when(booksRepository.findAllById(any())).thenReturn(List.of(book));
        when(chapterBehaviorRepository.findByUserIdAndBookIdAndChapterIndexAndDeviceIdAndStatDate(
            1L, 22L, 3, "dev-1", LocalDate.of(2026, 12, 3)))
            .thenReturn(Optional.of(existing));

        SyncResponse result = service.syncBuckets(1L, new SyncRequest(
            "dev-1",
            List.of(),
            List.of(new ChapterBehaviorInput(
                null, "abc123", 3, LocalDate.of(2026, 12, 3),
                420, 2100, 2, 1, 1, 3, 300, "EINK"))));

        assertEquals(0, result.syncedBuckets());
        assertEquals(1, result.resolvedBooks());
        assertEquals(1, result.syncedChapterBehaviors());

        ArgumentCaptor<ReadingChapterBehaviorBucket> captor =
            ArgumentCaptor.forClass(ReadingChapterBehaviorBucket.class);
        verify(chapterBehaviorRepository).save(captor.capture());
        ReadingChapterBehaviorBucket saved = captor.getValue();
        assertEquals(99L, saved.getId());
        assertEquals(420, saved.getEffectiveDurationSeconds());
        assertEquals(2100, saved.getCharactersRead());
        assertEquals(2, saved.getBacktrackCount());
        assertEquals(1, saved.getRepeatDwellCount());
        assertEquals(1, saved.getTocJumpCount());
        assertEquals(3, saved.getLookupCount());
        assertEquals(300, saved.getLongestFocusSeconds());
        assertEquals("eink", saved.getViewportKind());
    }

    @Test
    void syncNormalizesUnknownViewportKindToNull() {
        Books book = new Books();
        book.setId(22L);
        book.setDomain("技术");
        when(booksRepository.findAllById(any())).thenReturn(List.of(book));
        when(chapterBehaviorRepository.findByUserIdAndBookIdAndChapterIndexAndDeviceIdAndStatDate(
            1L, 22L, 1, "dev-1", LocalDate.of(2026, 12, 3)))
            .thenReturn(Optional.empty());

        service.syncBuckets(1L, new SyncRequest(
            "dev-1",
            List.of(),
            List.of(new ChapterBehaviorInput(
                22L, null, 1, LocalDate.of(2026, 12, 3),
                60, null, -2, null, null, null, null, "tablet-unknown"))));

        ArgumentCaptor<ReadingChapterBehaviorBucket> captor =
            ArgumentCaptor.forClass(ReadingChapterBehaviorBucket.class);
        verify(chapterBehaviorRepository).save(captor.capture());
        assertEquals(0, captor.getValue().getBacktrackCount());
        assertEquals(0, captor.getValue().getCharactersRead());
        assertNull(captor.getValue().getViewportKind());
    }
}
