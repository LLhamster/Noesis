package com.example.httpreading.modules.profile.domain;

/**
 * Immutable read-only snapshot of a user's instantaneous reading friction and viewport
 * for the current chapter. Uses {@link #empty()} as a Special Case when tracking is
 * disabled or insufficient samples exist.
 */
public record ActiveReadingState(
    boolean available,
    double relativePaceRatio,
    FrictionLevel frictionLevel,
    int recentBacktrackCount,
    double lookupPerKChars,
    String viewportKind
) {
    public enum FrictionLevel {
        LOW,
        NORMAL,
        HIGH_FRICTION
    }

    public static ActiveReadingState empty() {
        return new ActiveReadingState(false, 1.0d, FrictionLevel.NORMAL, 0, 0.0d, null);
    }
}
