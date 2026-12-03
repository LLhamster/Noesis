package com.example.httpreading.modules.profile.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import com.example.httpreading.modules.context.conversation.ReadingTurnFeedback;
import com.example.httpreading.modules.context.conversation.ReadingTurnFeedbackRepository;
import com.example.httpreading.modules.evolution.EvolutionFrictionCandidate;
import com.example.httpreading.modules.evolution.EvolutionFrictionCandidateRepository;
import com.example.httpreading.modules.profile.domain.ProfileGrowthEvidence;
import com.example.httpreading.modules.profile.domain.UserStyleProfile;
import com.example.httpreading.modules.profile.repository.ProfileGrowthEvidenceRepository;
import com.example.httpreading.modules.profile.repository.UserStyleProfileRepository;
import com.example.httpreading.modules.profile.service.ImplicitStyleCalibrationService.CalibrationOutcome;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ImplicitStyleCalibrationServiceTest {
    @Mock private ReadingTurnFeedbackRepository feedbackRepository;
    @Mock private UserStyleProfileRepository styleProfileRepository;
    @Mock private ProfileGrowthEvidenceRepository evidenceRepository;
    @Mock private EvolutionFrictionCandidateRepository frictionCandidateRepository;

    private ImplicitStyleCalibrationService service;

    @BeforeEach
    void setUp() {
        service = new ImplicitStyleCalibrationService(
            feedbackRepository, styleProfileRepository, evidenceRepository, frictionCandidateRepository);
    }

    @Test
    void singleAccidentalStopDoesNotCalibrateStyleProfile() {
        ReadingTurnFeedback single = feedback("req-1", "answering", 30, true, "req-2", false);
        when(feedbackRepository.findTop50ByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(List.of(single));

        CalibrationOutcome outcome = service.calibrateFromRecentFeedback(1L);
        assertFalse(outcome.calibrated());
        verify(styleProfileRepository, never()).save(any());
        verify(evidenceRepository, never()).save(any());
    }

    @Test
    void calibratesStyleProfileAndRecordsEvidenceWhenWindowThresholdsExceeded() {
        List<ReadingTurnFeedback> window = List.of(
            feedback("r1", "answering", 40, true, "r2", false),
            feedback("r2", "answering", 50, true, "r3", false),
            feedback("r3", null, null, false, "r4", false),
            feedback("r4", null, null, false, null, true),
            feedback("r5", null, null, false, null, true)
        );
        UserStyleProfile existing = new UserStyleProfile();
        existing.setUserId("1");
        existing.setConfidence(0.6d);

        when(feedbackRepository.findTop50ByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(window);
        when(styleProfileRepository.findByUserId("1")).thenReturn(Optional.of(existing));

        CalibrationOutcome outcome = service.calibrateFromRecentFeedback(1L);

        assertTrue(outcome.calibrated());
        assertTrue(outcome.appliedAdjustments().contains("avoid_conceptual_opening"));
        assertTrue(outcome.appliedAdjustments().contains("raise_preferred_depth"));
        assertTrue(outcome.appliedAdjustments().contains("enable_examples"));
        assertEquals(0.65d, existing.getConfidence());
        verify(styleProfileRepository).save(existing);
        verify(evidenceRepository).save(any(ProfileGrowthEvidence.class));
    }

    @Test
    void archivesHighFrictionTurnIdempotentlyAndSkipsSatisfiedTurn() {
        ReadingTurnFeedback friction = feedback("req-bad", "answering", 45, false, "req-retry", false);
        when(frictionCandidateRepository.findByRequestId("req-bad")).thenReturn(Optional.empty());
        assertTrue(service.archiveIfHighFriction(friction));
        verify(frictionCandidateRepository).save(any(EvolutionFrictionCandidate.class));

        ReadingTurnFeedback satisfied = feedback("req-ok", null, null, false, null, true);
        assertFalse(service.archiveIfHighFriction(satisfied));
    }

    private static ReadingTurnFeedback feedback(
            String reqId, String stoppedStage, Integer stoppedChars,
            boolean quickToDeep, String followUpId, boolean resumedReading) {
        ReadingTurnFeedback fb = new ReadingTurnFeedback();
        fb.setRequestId(reqId);
        fb.setUserId(1L);
        fb.setBookId(10L);
        fb.setStoppedStage(stoppedStage);
        fb.setStoppedAtCharCount(stoppedChars);
        fb.setSwitchedQuickToDeep(quickToDeep);
        fb.setFollowUpRequestId(followUpId);
        fb.setResumedReadingAfterAnswer(resumedReading);
        return fb;
    }
}
