package com.example.httpreading.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import com.example.httpreading.dto.ReadingCoachDtos.CoachInsightsResponse;
import com.example.httpreading.dto.ReadingCoachDtos.CoachRecommendation;
import com.example.httpreading.dto.ReadingCoachDtos.LearnedPreferenceTag;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.domain.UserStyleProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.modules.profile.repository.UserStyleProfileRepository;
import com.example.httpreading.modules.profile.service.BehaviorProfileAggregator;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Assembles deterministic, explainable reading coach insights and transparent
 * learned-preference views, plus explicit user privacy controls (toggle & reset).
 */
@Service
public class ReadingCoachService {
    private final UserReadingBehaviorProfileRepository behaviorRepository;
    private final UserStyleProfileRepository styleRepository;
    private final BehaviorProfileAggregator behaviorAggregator;

    public ReadingCoachService(
            UserReadingBehaviorProfileRepository behaviorRepository,
            UserStyleProfileRepository styleRepository,
            BehaviorProfileAggregator behaviorAggregator) {
        this.behaviorRepository = behaviorRepository;
        this.styleRepository = styleRepository;
        this.behaviorAggregator = behaviorAggregator;
    }

    @Transactional(readOnly = true)
    public CoachInsightsResponse getInsights(Long userId) {
        Optional<UserReadingBehaviorProfile> behaviorOpt = behaviorRepository.findByUserId(userId);
        Optional<UserStyleProfile> styleOpt = styleRepository.findByUserId(String.valueOf(userId));

        List<LearnedPreferenceTag> learnedTags = buildLearnedTags(styleOpt.orElse(null));
        if (behaviorOpt.isEmpty()) {
            return new CoachInsightsResponse(
                true,
                BehaviorProfileAggregator.STATUS_INSUFFICIENT_SAMPLE,
                0,
                0,
                0.0d,
                null,
                learnedTags,
                List.of(new CoachRecommendation(
                    "ACCUMULATE_SAMPLES",
                    "正在积累阅读行为样本",
                    "继续正常阅读与提问几章后，系统会为你生成配速节律与选书舒适区洞察。")));
        }

        UserReadingBehaviorProfile bp = behaviorOpt.get();
        if (!bp.isBehaviorTrackingEnabled()) {
            return new CoachInsightsResponse(
                false,
                BehaviorProfileAggregator.STATUS_TRACKING_DISABLED,
                bp.getReadingSampleCount(),
                bp.getQaSampleCount(),
                0.0d,
                null,
                learnedTags,
                List.of());
        }

        List<CoachRecommendation> recs = buildDeterministicRecommendations(bp);
        return new CoachInsightsResponse(
            true,
            bp.getSampleStatus(),
            bp.getReadingSampleCount(),
            bp.getQaSampleCount(),
            bp.getBaselineCharsPerMinute(),
            bp.getFocusTier(),
            learnedTags,
            recs);
    }

    @Transactional
    public CoachInsightsResponse setTrackingEnabled(Long userId, boolean enabled) {
        behaviorAggregator.setTrackingEnabled(userId, enabled);
        return getInsights(userId);
    }

    @Transactional
    public void resetBehaviorProfile(Long userId) {
        behaviorAggregator.resetProfile(userId);
    }

    private static List<LearnedPreferenceTag> buildLearnedTags(UserStyleProfile style) {
        if (style == null) {
            return List.of();
        }
        List<LearnedPreferenceTag> tags = new ArrayList<>();
        if (style.getPreferredDepth() != null && !style.getPreferredDepth().isBlank()) {
            tags.add(new LearnedPreferenceTag("preferredDepth", "回答深度", style.getPreferredDepth()));
        }
        if (Boolean.TRUE.equals(style.getPrefersExamples())) {
            tags.add(new LearnedPreferenceTag("prefersExamples", "偏好案例辅助", "已开启"));
        }
        if (Boolean.TRUE.equals(style.getPrefersStepByStep())) {
            tags.add(new LearnedPreferenceTag("prefersStepByStep", "偏好分步拆解", "已开启"));
        }
        if (style.getAvoidance() != null && !style.getAvoidance().isBlank()) {
            tags.add(new LearnedPreferenceTag("avoidance", "避免风格", style.getAvoidance()));
        }
        return tags;
    }

    private static List<CoachRecommendation> buildDeterministicRecommendations(
            UserReadingBehaviorProfile bp) {
        if (!BehaviorProfileAggregator.STATUS_READY.equals(bp.getSampleStatus())) {
            return List.of(new CoachRecommendation(
                "ACCUMULATE_SAMPLES",
                "样本积累中",
                "当前已记录 " + bp.getReadingSampleCount() + " 个有效章节样本，达到 "
                    + BehaviorProfileAggregator.MIN_READING_SAMPLES + " 个后将解锁完整节律建议。"));
        }
        List<CoachRecommendation> recs = new ArrayList<>();
        if (BehaviorProfileAggregator.FOCUS_FRAGMENTED.equals(bp.getFocusTier())) {
            recs.add(new CoachRecommendation(
                "FRAGMENTED_PACE_TIP",
                "碎片化阅读策略建议",
                "近期单次专注时长偏碎片化，阅读高抽象理论书时建议优先按目录分小节拆读，并用快速问答即时收束要点。"));
        }
        if (bp.getEarlyStopRate() >= 0.30d) {
            recs.add(new CoachRecommendation(
                "CONCISE_OPENING_ADAPTED",
                "已为你精简 AI 回答开头",
                "系统观察到你更倾向直奔重点，已自动减少概念式铺垫；你可随时在下方重置偏好。"));
        }
        if (bp.getHighStallDomains() != null && !bp.getHighStallDomains().isBlank()) {
            recs.add(new CoachRecommendation(
                "BRIDGE_BOOK_SUGGESTION",
                "跨领域选书过渡建议",
                "你在「" + bp.getHighStallDomains() + "」领域搁置率较高，建议先从叙事切入的入门桥梁书开始建立直觉。"));
        }
        if (recs.isEmpty()) {
            recs.add(new CoachRecommendation(
                "STEADY_RHYTHM",
                "阅读节律稳定",
                "当前基准配速约 " + Math.round(bp.getBaselineCharsPerMinute()) + " 字/分钟，整体阅读与提问节奏均衡。"));
        }
        return recs;
    }
}
