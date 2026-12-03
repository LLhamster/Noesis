package com.example.httpreading.modules.profile.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.user.ReadingChapterBehaviorBucket;
import com.example.httpreading.modules.context.conversation.ReadingTurnFeedback;
import com.example.httpreading.modules.profile.domain.ActiveReadingState;
import com.example.httpreading.modules.profile.domain.ActiveReadingState.FrictionLevel;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.repository.ReadingChapterBehaviorBucketRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class BehaviorProfileEngineTest {
    @Mock private UserReadingBehaviorProfileRepository profileRepository;
    @Mock private ReadingChapterBehaviorBucketRepository chapterBehaviorRepository;

    @Test
    void medianBaselineResistsOutliersAndComputesQaImplicitRates() {
        ReadingChapterBehaviorBucket b1 = bucket(60, 400, 0, 1, 900, "desktop");   // 400 cpm
        ReadingChapterBehaviorBucket b2 = bucket(60, 420, 0, 0, 1200, "desktop");  // 420 cpm
        ReadingChapterBehaviorBucket b3 = bucket(60, 3000, 0, 0, 1000, "desktop"); // outlier 3000 cpm

        ReadingTurnFeedback f1 = new ReadingTurnFeedback();
        f1.setStoppedStage("answering");
        f1.setStoppedAtCharCount(40);
        f1.setSwitchedQuickToDeep(true);
        f1.setFollowUpRequestId("req-2");

        ReadingTurnFeedback f2 = new ReadingTurnFeedback();
        f2.setAnswerDwellMs(15_000L);

        UserReadingBehaviorProfile profile = new UserReadingBehaviorProfile();
        BehaviorProfileAggregator.applyDeterministicMetrics(profile, List.of(b1, b2, b3), List.of(f1, f2));

        assertEquals(BehaviorProfileAggregator.STATUS_READY, profile.getSampleStatus());
        assertEquals(420.0d, profile.getBaselineCharsPerMinute());
        assertEquals(BehaviorProfileAggregator.FOCUS_STANDARD, profile.getFocusTier());
        assertEquals(0.5d, profile.getEarlyStopRate());
        assertEquals(0.5d, profile.getQuickToDeepRate());
        assertEquals(0.5d, profile.getFollowUpRate());
    }

    @Test
    void marksInsufficientSampleWhenBelowMinimumReadingSamples() {
        UserReadingBehaviorProfile profile = new UserReadingBehaviorProfile();
        BehaviorProfileAggregator.applyDeterministicMetrics(
            profile, List.of(bucket(60, 400, 0, 0, 600, "mobile")), List.of());

        assertEquals(BehaviorProfileAggregator.STATUS_INSUFFICIENT_SAMPLE, profile.getSampleStatus());
        assertEquals(1, profile.getReadingSampleCount());
    }

    @Test
    void activeReadingStateResolverClassifiesHighFrictionAndRespectsDisabledTracking() {
        ReadingChapterBehaviorBucket slowWithBacktracks = bucket(120, 360, 3, 2, 300, "mobile"); // 180 cpm
        ActiveReadingState highFriction = ActiveReadingStateResolver.computeState(400.0d, List.of(slowWithBacktracks));
        assertTrue(highFriction.available());
        assertEquals(0.45d, highFriction.relativePaceRatio());
        assertEquals(FrictionLevel.HIGH_FRICTION, highFriction.frictionLevel());
        assertEquals("mobile", highFriction.viewportKind());

        UserReadingBehaviorProfile disabled = new UserReadingBehaviorProfile();
        disabled.setBehaviorTrackingEnabled(false);
        disabled.setSampleStatus(BehaviorProfileAggregator.STATUS_TRACKING_DISABLED);
        when(profileRepository.findByUserId(1L)).thenReturn(Optional.of(disabled));

        ActiveReadingStateResolver resolver =
            new ActiveReadingStateResolver(profileRepository, chapterBehaviorRepository);
        ActiveReadingState state = resolver.resolve(1L, 10L, 2);
        assertFalse(state.available());
        verifyNoInteractions(chapterBehaviorRepository);
    }

    private static ReadingChapterBehaviorBucket bucket(
            int durationSec, int chars, int backtracks, int lookups, int focusSec, String viewport) {
        ReadingChapterBehaviorBucket b = new ReadingChapterBehaviorBucket();
        b.setEffectiveDurationSeconds(durationSec);
        b.setCharactersRead(chars);
        b.setBacktrackCount(backtracks);
        b.setLookupCount(lookups);
        b.setLongestFocusSeconds(focusSec);
        b.setViewportKind(viewport);
        return b;
    }
}
