package com.example.httpreading.dto;

import java.util.List;

public final class ReadingCoachDtos {
    private ReadingCoachDtos() {}

    public record TrackingToggleRequest(boolean enabled) {}

    public record LearnedPreferenceTag(
        String key,
        String label,
        String value
    ) {}

    public record CoachRecommendation(
        String code,
        String title,
        String detail
    ) {}

    public record CoachInsightsResponse(
        boolean behaviorTrackingEnabled,
        String sampleStatus,
        int readingSampleCount,
        int qaSampleCount,
        double baselineCharsPerMinute,
        String focusTier,
        List<LearnedPreferenceTag> learnedPreferences,
        List<CoachRecommendation> recommendations
    ) {}
}
