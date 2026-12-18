package com.example.httpreading.modules.harness.service;

import java.util.List;
import java.util.Optional;

import org.springframework.stereotype.Service;

import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.Insight;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.dto.HarnessDtos.CognitiveSnapshot;
import com.example.httpreading.modules.harness.repository.InsightRepository;
import com.example.httpreading.prompts.PromptTemplates;

/**
 * Pure read-only assembler for the 4-element cognitive context injected into the system prompt.
 */
@Service
public class HarnessContextAssembler {
    private static final int MAX_FIELD_CHARS = 90;

    private final InsightRepository insightRepository;
    private final HarnessJsonCodec jsonCodec;

    public HarnessContextAssembler(InsightRepository insightRepository, HarnessJsonCodec jsonCodec) {
        this.insightRepository = insightRepository;
        this.jsonCodec = jsonCodec;
    }

    public CognitiveSnapshot buildSnapshot(ReadingSubject subject, Inquiry inquiry) {
        if (subject == null) {
            return new CognitiveSnapshot(
                    "自由漫谈（未归类）",
                    "自由探索中",
                    "尚未绑定具体书目或主题",
                    "尚未形成明确立场",
                    List.of(),
                    "暂无记录");
        }
        String subjectLabel = formatSubjectLabel(subject);
        if (inquiry == null) {
            return new CognitiveSnapshot(
                    subjectLabel,
                    "自由漫谈",
                    "尚未记录作者论点底色",
                    "尚未形成明确立场",
                    List.of(),
                    "暂无记录");
        }

        List<String> openQuestions = jsonCodec.readStringList(inquiry.getOpenQuestionsJson());
        Optional<Insight> latestSuperseded = insightRepository
                .findFirstByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(inquiry.getId(), "superseded");

        String turningPoint = latestSuperseded
                .map(insight -> {
                    String oldText = truncate(insight.getContent(), 55);
                    String reason = insight.getSupersededReason() == null || insight.getSupersededReason().isBlank()
                            ? "在对谈中产生了新的反思"
                            : truncate(insight.getSupersededReason(), 55);
                    return "读者曾放弃了「" + oldText + "」，因为「" + reason + "」。";
                })
                .orElse("暂无认知转折记录");

        String authorThesis = inquiry.getAuthorThesis() == null || inquiry.getAuthorThesis().isBlank()
                ? "尚未记录作者论点底色"
                : truncate(inquiry.getAuthorThesis(), MAX_FIELD_CHARS);

        String readerStance = inquiry.getReaderStance() == null || inquiry.getReaderStance().isBlank()
                ? "尚未形成明确立场"
                : truncate(inquiry.getReaderStance(), MAX_FIELD_CHARS);

        return new CognitiveSnapshot(
                subjectLabel,
                inquiry.getTitle(),
                authorThesis,
                readerStance,
                openQuestions,
                turningPoint);
    }

    public String renderSystemPrompt(CognitiveSnapshot snapshot) {
        String openQuestionsText = snapshot.openQuestions().isEmpty()
                ? "暂无未决困惑"
                : truncate(String.join("；", snapshot.openQuestions()), MAX_FIELD_CHARS);

        return PromptTemplates.render(
                "harness/dialogue-system",
                PromptTemplates.param("subjectLabel", snapshot.subjectLabel()),
                PromptTemplates.param("inquiryTitle", snapshot.inquiryTitle()),
                PromptTemplates.param("authorThesis", snapshot.authorThesis()),
                PromptTemplates.param("readerStance", snapshot.readerStance()),
                PromptTemplates.param("openQuestions", openQuestionsText),
                PromptTemplates.param("turningPoint", snapshot.turningPoint()));
    }

    public static String formatSubjectLabel(ReadingSubject subject) {
        if (subject == null) {
            return "未命名主题";
        }
        String title = "book".equals(subject.getType()) ? "《" + subject.getTitle() + "》" : subject.getTitle();
        if (subject.getAuthor() != null && !subject.getAuthor().isBlank()) {
            return title + "（作者：" + subject.getAuthor() + "）";
        }
        return title;
    }

    private static String truncate(String text, int maxChars) {
        if (text == null) {
            return "";
        }
        String normalized = text.replaceAll("\\s+", " ").trim();
        return normalized.length() <= maxChars ? normalized : normalized.substring(0, maxChars) + "…";
    }
}
