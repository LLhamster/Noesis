package com.example.httpreading.service;

import java.time.Duration;
import java.time.LocalDateTime;

import com.example.httpreading.domain.user.Reading;

/**
 * Pure domain evaluator for book reading funnel progression and stall detection.
 * Enforces monotonic progress ratios and funnel stages so backward page flips
 * never downgrade an already achieved stage.
 */
public final class ReadingFunnelEvaluator {
    public static final String STAGE_IMPORTED = "IMPORTED";
    public static final String STAGE_OPENED = "OPENED";
    public static final String STAGE_ENGAGED = "ENGAGED";
    public static final String STAGE_COMPLETED = "COMPLETED";

    public static final double ENGAGED_THRESHOLD = 0.20d;
    public static final double COMPLETED_THRESHOLD = 0.90d;
    public static final int DEFAULT_STALL_DAYS = 14;

    private ReadingFunnelEvaluator() {}

    public static void advance(Reading reading, double rawProgressRatio, LocalDateTime now) {
        if (reading == null) {
            return;
        }
        double clamped = Math.max(0.0d, Math.min(1.0d, rawProgressRatio));
        double currentMax = reading.getMaxProgressRatio() == null ? 0.0d : reading.getMaxProgressRatio();
        double nextMax = Math.max(currentMax, clamped);
        reading.setMaxProgressRatio(nextMax);

        String candidateStage = stageForRatio(nextMax);
        String existingStage = reading.getFunnelStage();
        if (stageRank(candidateStage) >= stageRank(existingStage)) {
            reading.setFunnelStage(candidateStage);
        }
        if (now != null) {
            reading.setUpdatedAt(now);
        }
    }

    public static boolean isStalled(
            Reading reading, LocalDateTime referenceTime, int stallThresholdDays) {
        if (reading == null || referenceTime == null || reading.getUpdatedAt() == null) {
            return false;
        }
        String stage = reading.getFunnelStage();
        if (STAGE_COMPLETED.equals(stage) || STAGE_IMPORTED.equals(stage)) {
            return false;
        }
        long elapsedDays = Duration.between(reading.getUpdatedAt(), referenceTime).toDays();
        return elapsedDays >= Math.max(1, stallThresholdDays);
    }

    public static String stageForRatio(double ratio) {
        if (ratio >= COMPLETED_THRESHOLD) {
            return STAGE_COMPLETED;
        }
        if (ratio >= ENGAGED_THRESHOLD) {
            return STAGE_ENGAGED;
        }
        if (ratio > 0.0d) {
            return STAGE_OPENED;
        }
        return STAGE_IMPORTED;
    }

    private static int stageRank(String stage) {
        if (stage == null) return 0;
        return switch (stage) {
            case STAGE_IMPORTED -> 1;
            case STAGE_OPENED -> 2;
            case STAGE_ENGAGED -> 3;
            case STAGE_COMPLETED -> 4;
            default -> 0;
        };
    }
}
