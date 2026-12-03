package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;

import com.example.httpreading.dto.ReadingCoachDtos.CoachInsightsResponse;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.domain.UserStyleProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.modules.profile.repository.UserStyleProfileRepository;
import com.example.httpreading.modules.profile.service.BehaviorProfileAggregator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ReadingCoachServiceTest {
    @Mock private UserReadingBehaviorProfileRepository behaviorRepository;
    @Mock private UserStyleProfileRepository styleRepository;
    @Mock private BehaviorProfileAggregator behaviorAggregator;

    private ReadingCoachService service;

    @BeforeEach
    void setUp() {
        service = new ReadingCoachService(behaviorRepository, styleRepository, behaviorAggregator);
    }

    @Test
    void returnsSampleAccumulationPromptWhenInsufficientSamples() {
        when(behaviorRepository.findByUserId(1L)).thenReturn(Optional.empty());
        when(styleRepository.findByUserId("1")).thenReturn(Optional.empty());

        CoachInsightsResponse res = service.getInsights(1L);
        assertTrue(res.behaviorTrackingEnabled());
        assertEquals(BehaviorProfileAggregator.STATUS_INSUFFICIENT_SAMPLE, res.sampleStatus());
        assertEquals("ACCUMULATE_SAMPLES", res.recommendations().get(0).code());
    }

    @Test
    void exposesLearnedPreferencesAndDeterministicRecommendationsWhenReady() {
        UserReadingBehaviorProfile bp = new UserReadingBehaviorProfile();
        bp.setUserId(1L);
        bp.setBehaviorTrackingEnabled(true);
        bp.setSampleStatus(BehaviorProfileAggregator.STATUS_READY);
        bp.setReadingSampleCount(8);
        bp.setBaselineCharsPerMinute(420.0d);
        bp.setFocusTier(BehaviorProfileAggregator.FOCUS_FRAGMENTED);
        bp.setHighStallDomains("哲学");

        UserStyleProfile style = new UserStyleProfile();
        style.setUserId("1");
        style.setPrefersExamples(true);
        style.setPreferredDepth("medium_to_detailed");

        when(behaviorRepository.findByUserId(1L)).thenReturn(Optional.of(bp));
        when(styleRepository.findByUserId("1")).thenReturn(Optional.of(style));

        CoachInsightsResponse res = service.getInsights(1L);
        assertEquals(2, res.learnedPreferences().size());
        assertTrue(res.recommendations().stream().anyMatch(r -> "FRAGMENTED_PACE_TIP".equals(r.code())));
        assertTrue(res.recommendations().stream().anyMatch(r -> "BRIDGE_BOOK_SUGGESTION".equals(r.code())));
    }

    @Test
    void respectsTrackingToggleAndReset() {
        UserReadingBehaviorProfile disabled = new UserReadingBehaviorProfile();
        disabled.setBehaviorTrackingEnabled(false);
        disabled.setSampleStatus(BehaviorProfileAggregator.STATUS_TRACKING_DISABLED);
        when(behaviorRepository.findByUserId(1L)).thenReturn(Optional.of(disabled));
        when(styleRepository.findByUserId("1")).thenReturn(Optional.empty());

        CoachInsightsResponse res = service.setTrackingEnabled(1L, false);
        assertFalse(res.behaviorTrackingEnabled());
        assertTrue(res.recommendations().isEmpty());
        verify(behaviorAggregator).setTrackingEnabled(1L, false);

        service.resetBehaviorProfile(1L);
        verify(behaviorAggregator).resetProfile(1L);
    }
}
