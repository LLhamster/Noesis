package com.example.httpreading.modules.profile.service;

import java.util.ArrayList;
import java.util.List;

import com.example.httpreading.modules.context.conversation.ReadingTurnFeedback;
import com.example.httpreading.modules.context.conversation.ReadingTurnFeedbackRepository;
import com.example.httpreading.modules.evolution.EvolutionFrictionCandidate;
import com.example.httpreading.modules.evolution.EvolutionFrictionCandidateRepository;
import com.example.httpreading.modules.profile.domain.ProfileGrowthEvidence;
import com.example.httpreading.modules.profile.domain.UserStyleProfile;
import com.example.httpreading.modules.profile.repository.ProfileGrowthEvidenceRepository;
import com.example.httpreading.modules.profile.repository.UserStyleProfileRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Significance-gated, damped calibrator that translates implicit QA turn feedback
 * into gradual {@link UserStyleProfile} adjustments and archives high-friction turns
 * for offline {@code modules/evolution} evaluation.
 */
@Service
public class ImplicitStyleCalibrationService {
    public static final int MIN_QA_SAMPLES = 5;
    public static final double EARLY_STOP_THRESHOLD = 0.30d;
    public static final double QUICK_TO_DEEP_THRESHOLD = 0.30d;
    public static final double FOLLOW_UP_THRESHOLD = 0.40d;
    public static final double CONFIDENCE_STEP = 0.05d;

    public record CalibrationOutcome(
        boolean calibrated,
        List<String> appliedAdjustments
    ) {}

    private final ReadingTurnFeedbackRepository feedbackRepository;
    private final UserStyleProfileRepository styleProfileRepository;
    private final ProfileGrowthEvidenceRepository evidenceRepository;
    private final EvolutionFrictionCandidateRepository frictionCandidateRepository;

    public ImplicitStyleCalibrationService(
            ReadingTurnFeedbackRepository feedbackRepository,
            UserStyleProfileRepository styleProfileRepository,
            ProfileGrowthEvidenceRepository evidenceRepository,
            EvolutionFrictionCandidateRepository frictionCandidateRepository) {
        this.feedbackRepository = feedbackRepository;
        this.styleProfileRepository = styleProfileRepository;
        this.evidenceRepository = evidenceRepository;
        this.frictionCandidateRepository = frictionCandidateRepository;
    }

    @Transactional
    public CalibrationOutcome calibrateFromRecentFeedback(Long userId) {
        List<ReadingTurnFeedback> recent = feedbackRepository.findTop50ByUserIdOrderByUpdatedAtDesc(userId);
        if (recent == null || recent.size() < MIN_QA_SAMPLES) {
            return new CalibrationOutcome(false, List.of());
        }

        int total = recent.size();
        int earlyStops = 0;
        int quickToDeep = 0;
        int followUps = 0;
        for (ReadingTurnFeedback fb : recent) {
            if (fb.getStoppedStage() != null
                    && fb.getStoppedAtCharCount() != null
                    && fb.getStoppedAtCharCount() <= BehaviorProfileAggregator.EARLY_STOP_CHAR_THRESHOLD) {
                earlyStops++;
            }
            if (fb.isSwitchedQuickToDeep()) {
                quickToDeep++;
            }
            if (fb.getFollowUpRequestId() != null && !fb.getFollowUpRequestId().isBlank()) {
                followUps++;
            }
        }

        double earlyStopRate = (double) earlyStops / total;
        double quickToDeepRate = (double) quickToDeep / total;
        double followUpRate = (double) followUps / total;

        List<String> adjustments = new ArrayList<>();
        String userKey = String.valueOf(userId);
        UserStyleProfile profile = styleProfileRepository.findByUserId(userKey)
            .orElseGet(() -> {
                UserStyleProfile created = new UserStyleProfile();
                created.setUserId(userKey);
                return created;
            });

        if (earlyStopRate >= EARLY_STOP_THRESHOLD) {
            String currentAvoidance = profile.getAvoidance() == null ? "" : profile.getAvoidance();
            if (!currentAvoidance.contains("概念式铺垫开头")) {
                profile.setAvoidance(currentAvoidance.isBlank()
                    ? "[\"概念式铺垫开头\"]"
                    : currentAvoidance.replace("]", ",\"概念式铺垫开头\"]"));
                adjustments.add("avoid_conceptual_opening");
            }
        }
        if (quickToDeepRate >= QUICK_TO_DEEP_THRESHOLD) {
            if (!"medium_to_detailed".equals(profile.getPreferredDepth())) {
                profile.setPreferredDepth("medium_to_detailed");
                adjustments.add("raise_preferred_depth");
            }
            if (!Boolean.TRUE.equals(profile.getPrefersStepByStep())) {
                profile.setPrefersStepByStep(true);
                adjustments.add("enable_step_by_step");
            }
        }
        if (followUpRate >= FOLLOW_UP_THRESHOLD && !Boolean.TRUE.equals(profile.getPrefersExamples())) {
            profile.setPrefersExamples(true);
            adjustments.add("enable_examples");
        }

        if (adjustments.isEmpty()) {
            return new CalibrationOutcome(false, List.of());
        }

        double currentConfidence = profile.getConfidence() == null ? 0.5d : profile.getConfidence();
        profile.setConfidence(Math.min(1.0d, Math.round((currentConfidence + CONFIDENCE_STEP) * 100.0d) / 100.0d));
        styleProfileRepository.save(profile);

        ProfileGrowthEvidence evidence = new ProfileGrowthEvidence();
        evidence.setUserId(userKey);
        evidence.setEvidenceDomain("style");
        evidence.setEvidenceType("implicit_qa_feedback");
        evidence.setImportance(0.75d);
        evidence.setContent("隐式反馈窗口(" + total + "轮)触发风格校准: " + String.join(", ", adjustments));
        evidenceRepository.save(evidence);

        return new CalibrationOutcome(true, List.copyOf(adjustments));
    }

    @Transactional
    public boolean archiveIfHighFriction(ReadingTurnFeedback feedback) {
        if (feedback == null || feedback.getRequestId() == null || feedback.getRequestId().isBlank()) {
            return false;
        }
        String reason = detectHighFrictionReason(feedback);
        if (reason == null) {
            return false;
        }
        if (frictionCandidateRepository.findByRequestId(feedback.getRequestId()).isPresent()) {
            return false;
        }
        EvolutionFrictionCandidate candidate = new EvolutionFrictionCandidate();
        candidate.setRequestId(feedback.getRequestId());
        candidate.setUserId(feedback.getUserId());
        candidate.setBookId(feedback.getBookId());
        candidate.setFrictionReason(reason);
        candidate.setStoppedStage(feedback.getStoppedStage());
        candidate.setStoppedAtCharCount(feedback.getStoppedAtCharCount());
        candidate.setSwitchedQuickToDeep(feedback.isSwitchedQuickToDeep());
        frictionCandidateRepository.save(candidate);
        return true;
    }

    public static String detectHighFrictionReason(ReadingTurnFeedback feedback) {
        if (feedback == null) {
            return null;
        }
        boolean earlyStopRetry = feedback.getStoppedStage() != null
            && feedback.getStoppedAtCharCount() != null
            && feedback.getStoppedAtCharCount() <= BehaviorProfileAggregator.EARLY_STOP_CHAR_THRESHOLD
            && feedback.getFollowUpRequestId() != null
            && !feedback.getFollowUpRequestId().isBlank();
        if (earlyStopRetry) {
            return "EARLY_STOP_AND_RETRY";
        }
        if (feedback.isSwitchedQuickToDeep() && !feedback.isResumedReadingAfterAnswer()) {
            return "QUICK_TO_DEEP_UNRESOLVED";
        }
        return null;
    }
}
