package com.example.httpreading.service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.dto.ReadingGuidanceDtos.HighlightAnchor;
import com.example.httpreading.dto.ReadingGuidanceDtos.HighlightReviewResponse;
import com.example.httpreading.dto.ReadingGuidanceDtos.ResumeProbeResponse;
import com.example.httpreading.dto.ReadingGuidanceDtos.ThemeCluster;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.AnnotationFeatureExtractor.AnnotationEngagementSummary;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Provides lightweight, non-intrusive in-book reading guidance:
 * 1) Stalled book resume probe strictly scoped to chapters already read (no spoilers).
 * 2) Collector-style highlight review clustering with a Feynman self-explanation prompt.
 */
@Service
public class ReadingGuidanceService {
    public static final int COLLECTOR_MIN_HIGHLIGHTS = 5;
    public static final double COLLECTOR_MAX_NOTE_RATIO = 0.25d;

    private final ReadingRepository readingRepository;
    private final ReadingAnnotationRepository annotationRepository;

    public ReadingGuidanceService(
            ReadingRepository readingRepository,
            ReadingAnnotationRepository annotationRepository) {
        this.readingRepository = readingRepository;
        this.annotationRepository = annotationRepository;
    }

    @Transactional(readOnly = true)
    public ResumeProbeResponse probeResume(Long userId, Long bookId, LocalDateTime referenceTime) {
        LocalDateTime ref = referenceTime != null ? referenceTime : LocalDateTime.now();
        Optional<Reading> readingOpt = readingRepository.findByBookIdAndUserId(bookId, userId);
        if (readingOpt.isEmpty()) {
            return new ResumeProbeResponse(false, bookId, null, null, 0.0d, null, List.of());
        }
        Reading reading = readingOpt.get();
        boolean stalled = ReadingFunnelEvaluator.isStalled(
            reading, ref, ReadingFunnelEvaluator.DEFAULT_STALL_DAYS);
        if (!stalled) {
            return new ResumeProbeResponse(
                false, bookId, reading.getChapterIndex(), reading.getCfi(),
                reading.getMaxProgressRatio() == null ? 0.0d : reading.getMaxProgressRatio(),
                reading.getUpdatedAt(), List.of());
        }

        Integer maxChapter = reading.getChapterIndex();
        List<ReadingAnnotation> annotations =
            annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(userId, bookId);
        // Strictly filter to <= stalled chapterIndex to prevent any spoiler leakage
        List<HighlightAnchor> priorAnchors = annotations.stream()
            .filter(a -> maxChapter == null || a.getChapterIndex() == null || a.getChapterIndex() <= maxChapter)
            .limit(5)
            .map(ReadingGuidanceService::toAnchor)
            .toList();

        return new ResumeProbeResponse(
            true,
            bookId,
            maxChapter,
            reading.getCfi(),
            reading.getMaxProgressRatio() == null ? 0.0d : reading.getMaxProgressRatio(),
            reading.getUpdatedAt(),
            priorAnchors);
    }

    @Transactional(readOnly = true)
    public HighlightReviewResponse buildHighlightReview(Long userId, Long bookId) {
        List<ReadingAnnotation> annotations =
            annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(userId, bookId);
        AnnotationEngagementSummary summary = AnnotationFeatureExtractor.summarize(annotations);
        boolean collectorMode = summary.totalHighlights() >= COLLECTOR_MIN_HIGHLIGHTS
            && summary.noteEngagementRatio() <= COLLECTOR_MAX_NOTE_RATIO;

        Map<String, List<HighlightAnchor>> grouped = new LinkedHashMap<>();
        for (ReadingAnnotation item : annotations) {
            String intent = item.getQuoteIntent() != null && !item.getQuoteIntent().isBlank()
                ? item.getQuoteIntent()
                : AnnotationFeatureExtractor.classifyQuoteIntent(item.getSelectedText());
            grouped.computeIfAbsent(intent, k -> new ArrayList<>()).add(toAnchor(item));
        }

        List<ThemeCluster> clusters = grouped.entrySet().stream()
            .map(e -> new ThemeCluster(e.getKey(), labelForIntent(e.getKey()), List.copyOf(e.getValue())))
            .toList();

        String feynmanPrompt = summary.totalHighlights() == 0
            ? ""
            : "如果要用两三句自己的话，把你在这本书里划下的这些重点串起来讲给朋友听，你会怎么概括作者的核心观点？";

        return new HighlightReviewResponse(
            collectorMode,
            summary.totalHighlights(),
            summary.noteEngagementRatio(),
            clusters,
            feynmanPrompt);
    }

    private static HighlightAnchor toAnchor(ReadingAnnotation item) {
        return new HighlightAnchor(
            item.getId(),
            item.getChapterIndex(),
            item.getSelectedText(),
            item.getNoteContent(),
            item.getCfi());
    }

    private static String labelForIntent(String intent) {
        return switch (intent) {
            case "CONCEPT_DEFINITION" -> "核心概念与定义";
            case "ARGUMENT_LOGIC" -> "论证与逻辑转折";
            case "CASE_DATA" -> "案例与实证数据";
            default -> "金句与摘录片段";
        };
    }
}
