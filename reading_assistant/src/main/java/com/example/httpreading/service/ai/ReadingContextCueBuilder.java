package com.example.httpreading.service.ai;

import java.util.ArrayList;
import java.util.List;

import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.modules.profile.domain.ActiveReadingState;
import com.example.httpreading.modules.profile.domain.ActiveReadingState.FrictionLevel;
import com.example.httpreading.modules.profile.service.ActiveReadingStateResolver;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Read-only prompt cue builder that translates instantaneous reading friction and
 * the user's own prior book annotations into concise, non-intrusive guidance.
 */
@Service
public class ReadingContextCueBuilder {
    private static final double HIGH_LOOKUP_DENSITY = 3.0d;
    private static final List<String> SURVEILLANCE_PHRASES = List.of(
        "监测到你", "检测到你", "看你回翻", "回翻了", "因为你在用手机", "你的阅读速度", "根据你的行为数据"
    );

    private final ActiveReadingStateResolver stateResolver;
    private final ReadingAnnotationRepository annotationRepository;

    public ReadingContextCueBuilder(
            ActiveReadingStateResolver stateResolver,
            ReadingAnnotationRepository annotationRepository) {
        this.stateResolver = stateResolver;
        this.annotationRepository = annotationRepository;
    }

    @Transactional(readOnly = true)
    public String buildPromptGuidance(Long userId, Long bookId, Integer chapterIndex) {
        if (userId == null || bookId == null) {
            return "";
        }
        List<String> parts = new ArrayList<>();
        ActiveReadingState state = stateResolver.resolve(userId, bookId, chapterIndex);
        String stateCue = renderReadingStateCue(state);
        if (!stateCue.isBlank()) {
            parts.add(stateCue);
        }
        String annotationCue = renderBookAnnotationCues(userId, bookId, 2);
        if (!annotationCue.isBlank()) {
            parts.add(annotationCue);
        }
        return String.join("\n", parts);
    }

    public static String renderReadingStateCue(ActiveReadingState state) {
        if (state == null || !state.available()) {
            return "";
        }
        List<String> hints = new ArrayList<>();
        if (state.frictionLevel() == FrictionLevel.HIGH_FRICTION) {
            hints.add("请降低前置假设，分步拆解当前逻辑并补充必要背景。");
        } else if ("mobile".equals(state.viewportKind()) && state.frictionLevel() == FrictionLevel.LOW) {
            hints.add("请先用两三句给出核心结论，再按需简洁展开。");
        }
        if (state.lookupPerKChars() >= HIGH_LOOKUP_DENSITY) {
            hints.add("遇到关键专业术语时请顺带用平实语言解释。");
        }
        if (hints.isEmpty()) {
            return "";
        }
        hints.add("回答中禁止提及阅读速度、回翻次数、设备形态或后台行为统计。");
        return String.join("", hints);
    }

    @Transactional(readOnly = true)
    public String renderBookAnnotationCues(Long userId, Long bookId, int maxItems) {
        if (userId == null || bookId == null || maxItems <= 0) {
            return "";
        }
        List<ReadingAnnotation> annotations =
            annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(userId, bookId);
        if (annotations == null || annotations.isEmpty()) {
            return "";
        }
        List<String> lines = new ArrayList<>();
        lines.add("读者本书前文标记（仅作个人关注点呼应，不得当作作者新增事实）：");
        int count = 0;
        for (ReadingAnnotation item : annotations) {
            if (count >= maxItems) {
                break;
            }
            String quote = trimSnippet(item.getSelectedText(), 80);
            String note = trimSnippet(item.getNoteContent(), 80);
            if (quote.isEmpty() && note.isEmpty()) {
                continue;
            }
            StringBuilder line = new StringBuilder("- 第 ")
                .append(item.getChapterIndex())
                .append(" 章");
            if (!quote.isEmpty()) {
                line.append(" 划线「").append(quote).append("」");
            }
            if (!note.isEmpty()) {
                line.append(" 批注：").append(note);
            }
            lines.add(line.toString());
            count++;
        }
        return count == 0 ? "" : String.join("\n", lines);
    }

    public static String detectSurveillanceLeakIssue(String answer) {
        if (answer == null || answer.isBlank()) {
            return "";
        }
        for (String phrase : SURVEILLANCE_PHRASES) {
            if (answer.contains(phrase)) {
                return "回答暴露了后台阅读行为监控措辞（" + phrase + "），请改为无感自然表达。";
            }
        }
        return "";
    }

    private static String trimSnippet(String text, int maxChars) {
        if (text == null || text.isBlank()) {
            return "";
        }
        String clean = text.trim().replaceAll("\\s+", " ");
        return clean.length() <= maxChars ? clean : clean.substring(0, maxChars) + "…";
    }
}
