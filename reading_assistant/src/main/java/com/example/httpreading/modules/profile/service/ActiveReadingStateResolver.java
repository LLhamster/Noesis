package com.example.httpreading.modules.profile.service;

import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.user.ReadingChapterBehaviorBucket;
import com.example.httpreading.modules.profile.domain.ActiveReadingState;
import com.example.httpreading.modules.profile.domain.ActiveReadingState.FrictionLevel;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.repository.ReadingChapterBehaviorBucketRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Strictly read-only resolver for the user's instantaneous reading state in a chapter.
 * Performs zero database mutations (CQS) and returns {@link ActiveReadingState#empty()}
 * when tracking is disabled or sample gates are not met.
 */
@Service
public class ActiveReadingStateResolver {
    public static final double HIGH_FRICTION_PACE_RATIO = 0.55d;
    public static final double LOW_FRICTION_PACE_RATIO = 1.25d;

    private final UserReadingBehaviorProfileRepository profileRepository;
    private final ReadingChapterBehaviorBucketRepository chapterBehaviorRepository;

    public ActiveReadingStateResolver(
            UserReadingBehaviorProfileRepository profileRepository,
            ReadingChapterBehaviorBucketRepository chapterBehaviorRepository) {
        this.profileRepository = profileRepository;
        this.chapterBehaviorRepository = chapterBehaviorRepository;
    }

    @Transactional(readOnly = true)
    public ActiveReadingState resolve(Long userId, Long bookId, Integer chapterIndex) {
        if (userId == null || bookId == null || chapterIndex == null) {
            return ActiveReadingState.empty();
        }
        Optional<UserReadingBehaviorProfile> profileOpt = profileRepository.findByUserId(userId);
        if (profileOpt.isEmpty()) {
            return ActiveReadingState.empty();
        }
        UserReadingBehaviorProfile profile = profileOpt.get();
        if (!profile.isBehaviorTrackingEnabled()
                || !BehaviorProfileAggregator.STATUS_READY.equals(profile.getSampleStatus())
                || profile.getBaselineCharsPerMinute() <= 0.0d) {
            return ActiveReadingState.empty();
        }

        List<ReadingChapterBehaviorBucket> buckets =
            chapterBehaviorRepository.findByUserIdAndBookIdAndChapterIndex(userId, bookId, chapterIndex);
        if (buckets.isEmpty()) {
            return ActiveReadingState.empty();
        }
        return computeState(profile.getBaselineCharsPerMinute(), buckets);
    }

    public static ActiveReadingState computeState(
            double baselineCharsPerMinute, List<ReadingChapterBehaviorBucket> chapterBuckets) {
        if (baselineCharsPerMinute <= 0.0d || chapterBuckets == null || chapterBuckets.isEmpty()) {
            return ActiveReadingState.empty();
        }
        long totalDurationSec = 0L;
        long totalChars = 0L;
        int totalBacktracks = 0;
        int totalLookups = 0;
        String latestViewport = null;

        for (ReadingChapterBehaviorBucket bucket : chapterBuckets) {
            totalDurationSec += bucket.getEffectiveDurationSeconds() == null ? 0 : bucket.getEffectiveDurationSeconds();
            totalChars += bucket.getCharactersRead() == null ? 0 : bucket.getCharactersRead();
            totalBacktracks += bucket.getBacktrackCount() == null ? 0 : bucket.getBacktrackCount();
            totalLookups += bucket.getLookupCount() == null ? 0 : bucket.getLookupCount();
            if (bucket.getViewportKind() != null && !bucket.getViewportKind().isBlank()) {
                latestViewport = bucket.getViewportKind();
            }
        }
        if (totalDurationSec < 10 || totalChars <= 0) {
            return ActiveReadingState.empty();
        }

        double currentCpm = (totalChars * 60.0d) / totalDurationSec;
        double relativePaceRatio = Math.round((currentCpm / baselineCharsPerMinute) * 100.0d) / 100.0d;
        double lookupPerKChars = Math.round(((totalLookups * 1000.0d) / totalChars) * 100.0d) / 100.0d;

        FrictionLevel friction;
        if (relativePaceRatio <= HIGH_FRICTION_PACE_RATIO && totalBacktracks >= 1) {
            friction = FrictionLevel.HIGH_FRICTION;
        } else if (relativePaceRatio >= LOW_FRICTION_PACE_RATIO && totalBacktracks == 0) {
            friction = FrictionLevel.LOW;
        } else {
            friction = FrictionLevel.NORMAL;
        }

        return new ActiveReadingState(
            true, relativePaceRatio, friction, totalBacktracks, lookupPerKChars, latestViewport);
    }
}
