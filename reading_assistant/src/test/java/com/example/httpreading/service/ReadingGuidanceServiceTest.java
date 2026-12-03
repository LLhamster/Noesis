package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.dto.ReadingGuidanceDtos.HighlightReviewResponse;
import com.example.httpreading.dto.ReadingGuidanceDtos.ResumeProbeResponse;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.repository.ReadingRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ReadingGuidanceServiceTest {
    @Mock private ReadingRepository readingRepository;
    @Mock private ReadingAnnotationRepository annotationRepository;

    private ReadingGuidanceService service;

    @BeforeEach
    void setUp() {
        service = new ReadingGuidanceService(readingRepository, annotationRepository);
    }

    @Test
    void resumeProbeFiltersOutFutureChapterHighlightsToPreventSpoilers() {
        LocalDateTime lastRead = LocalDateTime.of(2026, 11, 1, 20, 0);
        Reading reading = new Reading();
        reading.setUserId(1L);
        reading.setBookId(10L);
        reading.setChapterIndex(4);
        reading.setMaxProgressRatio(0.35d);
        reading.setFunnelStage(ReadingFunnelEvaluator.STAGE_ENGAGED);
        reading.setUpdatedAt(lastRead);

        ReadingAnnotation past = annotation(1L, 3, "所谓差序格局", "");
        ReadingAnnotation future = annotation(2L, 8, "后文未读剧透内容", "");

        when(readingRepository.findByBookIdAndUserId(10L, 1L)).thenReturn(Optional.of(reading));
        when(annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(1L, 10L))
            .thenReturn(List.of(past, future));

        ResumeProbeResponse res = service.probeResume(1L, 10L, lastRead.plusDays(20));
        assertTrue(res.shouldPromptResume());
        assertEquals(1, res.priorAnchors().size());
        assertEquals(3, res.priorAnchors().get(0).chapterIndex());

        // Not stalled within 5 days
        assertFalse(service.probeResume(1L, 10L, lastRead.plusDays(5)).shouldPromptResume());
    }

    @Test
    void detectsCollectorStyleReadingAndClustersHighlightsByTheme() {
        List<ReadingAnnotation> highlights = List.of(
            annotation(1L, 1, "所谓差序格局，是指以自我为中心", ""),
            annotation(2L, 2, "例如1998年的调查数据显示", ""),
            annotation(3L, 2, "因此制度变迁有路径依赖", ""),
            annotation(4L, 3, "风吹麦浪的田野景象", ""),
            annotation(5L, 4, "本质上这是一种社会关系网络", "")
        );
        when(annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(1L, 10L))
            .thenReturn(highlights);

        HighlightReviewResponse review = service.buildHighlightReview(1L, 10L);
        assertTrue(review.collectorModeDetected());
        assertEquals(5, review.totalHighlights());
        assertEquals(0.0d, review.noteEngagementRatio());
        assertTrue(review.clusters().size() >= 3);
        assertFalse(review.feynmanPrompt().isBlank());
    }

    private static ReadingAnnotation annotation(Long id, int chapter, String text, String note) {
        ReadingAnnotation a = new ReadingAnnotation();
        a.setId(id);
        a.setChapterIndex(chapter);
        a.setSelectedText(text);
        a.setNoteContent(note);
        a.setCfi("epubcfi(/6/2!/4/" + id + ")");
        return a;
    }
}
