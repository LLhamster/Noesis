package com.example.httpreading.dto;

import java.time.LocalDateTime;
import java.util.List;

public final class ReadingGuidanceDtos {
    private ReadingGuidanceDtos() {}

    public record ResumeProbeResponse(
        boolean shouldPromptResume,
        Long bookId,
        Integer stalledChapterIndex,
        String stalledCfi,
        double maxProgressRatio,
        LocalDateTime lastReadAt,
        List<HighlightAnchor> priorAnchors
    ) {}

    public record HighlightAnchor(
        Long annotationId,
        Integer chapterIndex,
        String selectedText,
        String noteContent,
        String cfi
    ) {}

    public record ThemeCluster(
        String themeKey,
        String themeLabel,
        List<HighlightAnchor> highlights
    ) {}

    public record HighlightReviewResponse(
        boolean collectorModeDetected,
        int totalHighlights,
        double noteEngagementRatio,
        List<ThemeCluster> clusters,
        String feynmanPrompt
    ) {}
}
