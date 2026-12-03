package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDateTime;
import java.util.List;

import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.modules.profile.service.BookCategoryService;
import com.example.httpreading.modules.profile.service.BookCategoryService.BookMetadataProfile;
import com.example.httpreading.service.AnnotationFeatureExtractor.AnnotationEngagementSummary;
import org.junit.jupiter.api.Test;

class ReadingFunnelAndFeatureTest {

    @Test
    void funnelAdvancesMonotonicallyAndNeverDowngradesOnBackwardFlip() {
        Reading reading = new Reading();
        LocalDateTime day1 = LocalDateTime.of(2026, 11, 1, 20, 0);
        ReadingFunnelEvaluator.advance(reading, 0.35d, day1);
        assertEquals(0.35d, reading.getMaxProgressRatio());
        assertEquals(ReadingFunnelEvaluator.STAGE_ENGAGED, reading.getFunnelStage());

        // Backward flip to 0.10 must keep maxProgressRatio and ENGAGED stage
        LocalDateTime day2 = LocalDateTime.of(2026, 11, 2, 20, 0);
        ReadingFunnelEvaluator.advance(reading, 0.10d, day2);
        assertEquals(0.35d, reading.getMaxProgressRatio());
        assertEquals(ReadingFunnelEvaluator.STAGE_ENGAGED, reading.getFunnelStage());

        // Stalled after 15 days
        assertTrue(ReadingFunnelEvaluator.isStalled(reading, day2.plusDays(15), 14));
        assertFalse(ReadingFunnelEvaluator.isStalled(reading, day2.plusDays(10), 14));

        // Completed books are never considered stalled
        ReadingFunnelEvaluator.advance(reading, 0.95d, day2.plusDays(16));
        assertEquals(ReadingFunnelEvaluator.STAGE_COMPLETED, reading.getFunnelStage());
        assertFalse(ReadingFunnelEvaluator.isStalled(reading, day2.plusDays(40), 14));
    }

    @Test
    void extractsQuoteIntentsAndNoteEngagementSummary() {
        ReadingAnnotation a1 = new ReadingAnnotation();
        a1.setSelectedText("所谓差序格局，是指以自我为中心向外推的社会关系网。");
        a1.setNoteContent("核心概念定义");

        ReadingAnnotation a2 = new ReadingAnnotation();
        a2.setSelectedText("例如1998年的田野调查数据显示超过60%的受访者认同这一机制。");
        a2.setNoteContent("");

        ReadingAnnotation a3 = new ReadingAnnotation();
        a3.setSelectedText("因此我们可以推论，制度变迁并非孤立事件。");
        a3.setNoteContent("作者在这里完成了关键转折论证");

        assertEquals("CONCEPT_DEFINITION", AnnotationFeatureExtractor.classifyQuoteIntent(a1.getSelectedText()));
        assertEquals("CASE_DATA", AnnotationFeatureExtractor.classifyQuoteIntent(a2.getSelectedText()));
        assertEquals("ARGUMENT_LOGIC", AnnotationFeatureExtractor.classifyQuoteIntent(a3.getSelectedText()));

        AnnotationEngagementSummary summary = AnnotationFeatureExtractor.summarize(List.of(a1, a2, a3));
        assertEquals(3, summary.totalHighlights());
        assertEquals(2, summary.thoughtfulNoteCount());
        assertEquals(0.667d, summary.noteEngagementRatio());
        assertTrue(summary.averageNoteChars() > 0);
    }

    @Test
    void resolvesDefaultBookWritingStyleAndAbstractionLevelByDomain() {
        BookCategoryService categoryService = new BookCategoryService(null, null);
        Books sociologyBook = new Books();
        sociologyBook.setDomain("社会学");
        BookMetadataProfile profile = categoryService.resolveProfile(sociologyBook);
        assertEquals("社会学", profile.domain());
        assertEquals(BookCategoryService.STYLE_THEORETICAL, profile.writingStyle());
        assertEquals(BookCategoryService.ABSTRACTION_HIGH, profile.abstractionLevel());
    }
}
