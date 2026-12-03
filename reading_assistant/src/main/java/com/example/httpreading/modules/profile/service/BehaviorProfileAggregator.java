package com.example.httpreading.modules.profile.service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import com.example.httpreading.domain.user.ReadingChapterBehaviorBucket;
import com.example.httpreading.modules.context.conversation.ReadingTurnFeedback;
import com.example.httpreading.modules.context.conversation.ReadingTurnFeedbackRepository;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.repository.ReadingChapterBehaviorBucketRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Deterministic statistical aggregator for {@link UserReadingBehaviorProfile}.
 * Uses median-based pace calculation and minimum sample gates to avoid outlier
 * distortion and premature labeling with zero LLM token cost.
 */
@Service
public class BehaviorProfileAggregator {
    public static final String STATUS_READY = "READY";
    public static final String STATUS_INSUFFICIENT_SAMPLE = "INSUFFICIENT_SAMPLE";
    public static final String STATUS_TRACKING_DISABLED = "TRACKING_DISABLED";

    public static final String FOCUS_FRAGMENTED = "FRAGMENTED";
    public static final String FOCUS_STANDARD = "STANDARD";
    public static final String FOCUS_DEEP_IMMERSION = "DEEP_IMMERSION";

    public static final int MIN_READING_SAMPLES = 3;
    public static final int EARLY_STOP_CHAR_THRESHOLD = 80;
    public static final int WINDOW_DAYS = 30;

    private final UserReadingBehaviorProfileRepository profileRepository;
    private final ReadingChapterBehaviorBucketRepository chapterBehaviorRepository;
    private final ReadingTurnFeedbackRepository feedbackRepository;

    public BehaviorProfileAggregator(
            UserReadingBehaviorProfileRepository profileRepository,
            ReadingChapterBehaviorBucketRepository chapterBehaviorRepository,
            ReadingTurnFeedbackRepository feedbackRepository) {
        this.profileRepository = profileRepository;
        this.chapterBehaviorRepository = chapterBehaviorRepository;
        this.feedbackRepository = feedbackRepository;
    }

    @Transactional
    public UserReadingBehaviorProfile refresh(Long userId, LocalDate referenceDate) {
        UserReadingBehaviorProfile profile = profileRepository.findByUserId(userId)
            .orElseGet(() -> {
                UserReadingBehaviorProfile created = new UserReadingBehaviorProfile();
                created.setUserId(userId);
                return created;
            });

        if (!profile.isBehaviorTrackingEnabled()) {
            profile.setSampleStatus(STATUS_TRACKING_DISABLED);
            return profileRepository.save(profile);
        }

        LocalDate ref = referenceDate != null ? referenceDate : LocalDate.now();
        List<ReadingChapterBehaviorBucket> chapterBuckets =
            chapterBehaviorRepository.findByUserIdAndStatDateGreaterThanEqual(
                userId, ref.minusDays(WINDOW_DAYS));
        List<ReadingTurnFeedback> feedbacks =
            feedbackRepository.findByUserIdAndUpdatedAtGreaterThanEqual(
                userId, ref.minusDays(WINDOW_DAYS).atStartOfDay());

        applyDeterministicMetrics(profile, chapterBuckets, feedbacks);
        return profileRepository.save(profile);
    }

    @Transactional
    public UserReadingBehaviorProfile setTrackingEnabled(Long userId, boolean enabled) {
        UserReadingBehaviorProfile profile = profileRepository.findByUserId(userId)
            .orElseGet(() -> {
                UserReadingBehaviorProfile created = new UserReadingBehaviorProfile();
                created.setUserId(userId);
                return created;
            });
        profile.setBehaviorTrackingEnabled(enabled);
        if (!enabled) {
            profile.setSampleStatus(STATUS_TRACKING_DISABLED);
        } else if (profile.getReadingSampleCount() < MIN_READING_SAMPLES) {
            profile.setSampleStatus(STATUS_INSUFFICIENT_SAMPLE);
        }
        return profileRepository.save(profile);
    }

    @Transactional
    public void resetProfile(Long userId) {
        profileRepository.deleteByUserId(userId);
    }

    public static void applyDeterministicMetrics(
            UserReadingBehaviorProfile target,
            List<ReadingChapterBehaviorBucket> chapterBuckets,
            List<ReadingTurnFeedback> feedbacks) {
        List<Double> paceSamples = new ArrayList<>();
        List<Double> focusSamples = new ArrayList<>();
        long totalChars = 0L;
        long totalLookups = 0L;

        if (chapterBuckets != null) {
            for (ReadingChapterBehaviorBucket bucket : chapterBuckets) {
                int durationSec = bucket.getEffectiveDurationSeconds() == null ? 0 : bucket.getEffectiveDurationSeconds();
                int chars = bucket.getCharactersRead() == null ? 0 : bucket.getCharactersRead();
                int focusSec = bucket.getLongestFocusSeconds() == null ? 0 : bucket.getLongestFocusSeconds();
                int lookups = bucket.getLookupCount() == null ? 0 : bucket.getLookupCount();
                if (durationSec >= 10 && chars > 0) {
                    paceSamples.add((chars * 60.0d) / durationSec);
                }
                if (focusSec > 0) {
                    focusSamples.add((double) focusSec);
                }
                totalChars += Math.max(0, chars);
                totalLookups += Math.max(0, lookups);
            }
        }

        target.setReadingSampleCount(paceSamples.size());
        target.setBaselineCharsPerMinute(round1(median(paceSamples)));
        target.setFocusTier(classifyFocusTier(median(focusSamples)));
        target.setLookupPerKChars(totalChars > 0 ? round2((totalLookups * 1000.0d) / totalChars) : 0.0d);

        int qaCount = feedbacks == null ? 0 : feedbacks.size();
        target.setQaSampleCount(qaCount);
        if (qaCount > 0) {
            int earlyStops = 0;
            int quickToDeep = 0;
            int followUps = 0;
            for (ReadingTurnFeedback fb : feedbacks) {
                if (fb.getStoppedStage() != null
                        && fb.getStoppedAtCharCount() != null
                        && fb.getStoppedAtCharCount() <= EARLY_STOP_CHAR_THRESHOLD) {
                    earlyStops++;
                }
                if (fb.isSwitchedQuickToDeep()) {
                    quickToDeep++;
                }
                if (fb.getFollowUpRequestId() != null && !fb.getFollowUpRequestId().isBlank()) {
                    followUps++;
                }
            }
            target.setEarlyStopRate(round3((double) earlyStops / qaCount));
            target.setQuickToDeepRate(round3((double) quickToDeep / qaCount));
            target.setFollowUpRate(round3((double) followUps / qaCount));
        } else {
            target.setEarlyStopRate(0.0d);
            target.setQuickToDeepRate(0.0d);
            target.setFollowUpRate(0.0d);
        }

        target.setSampleStatus(
            paceSamples.size() >= MIN_READING_SAMPLES ? STATUS_READY : STATUS_INSUFFICIENT_SAMPLE);
    }

    public static double median(List<Double> values) {
        if (values == null || values.isEmpty()) {
            return 0.0d;
        }
        List<Double> sorted = new ArrayList<>(values);
        Collections.sort(sorted);
        int mid = sorted.size() / 2;
        if (sorted.size() % 2 == 1) {
            return sorted.get(mid);
        }
        return (sorted.get(mid - 1) + sorted.get(mid)) / 2.0d;
    }

    private static String classifyFocusTier(double medianFocusSeconds) {
        if (medianFocusSeconds <= 0.0d) {
            return null;
        }
        if (medianFocusSeconds < 480.0d) {
            return FOCUS_FRAGMENTED;
        }
        if (medianFocusSeconds < 1800.0d) {
            return FOCUS_STANDARD;
        }
        return FOCUS_DEEP_IMMERSION;
    }

    private static double round1(double value) {
        return Math.round(value * 10.0d) / 10.0d;
    }

    private static double round2(double value) {
        return Math.round(value * 100.0d) / 100.0d;
    }

    private static double round3(double value) {
        return Math.round(value * 1000.0d) / 1000.0d;
    }
}
