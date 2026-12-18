package com.example.httpreading.modules.harness.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.modules.harness.domain.DialogueMessage;
import com.example.httpreading.modules.harness.domain.DialogueSession;
import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.Insight;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.dto.HarnessDtos.DigestCard;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SupersededInsightNote;
import com.example.httpreading.modules.harness.repository.DialogueMessageRepository;
import com.example.httpreading.modules.harness.repository.DialogueSessionRepository;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.InsightRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.service.ModelClient;

/**
 * Post-session settlement pipeline driven by the 20-minute silence valve or manual trigger.
 */
@Service
public class HarnessSettlementService {
    private static final Logger log = LoggerFactory.getLogger(HarnessSettlementService.class);

    private final DialogueSessionRepository sessionRepository;
    private final DialogueMessageRepository messageRepository;
    private final ReadingSubjectRepository subjectRepository;
    private final InquiryRepository inquiryRepository;
    private final InsightRepository insightRepository;
    private final HarnessJsonCodec jsonCodec;
    private final HarnessSessionClassifierService classifierService;
    private final HarnessSubjectEvolutionService evolutionService;
    private final ModelClient modelClient;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final long valveMinutes;

    @Autowired
    public HarnessSettlementService(
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            InsightRepository insightRepository,
            HarnessJsonCodec jsonCodec,
            HarnessSessionClassifierService classifierService,
            HarnessSubjectEvolutionService evolutionService,
            ModelClient modelClient,
            PlatformTransactionManager transactionManager,
            @Value("${app.harness.valve-minutes:20}") long valveMinutes) {
        this(
                sessionRepository,
                messageRepository,
                subjectRepository,
                inquiryRepository,
                insightRepository,
                jsonCodec,
                classifierService,
                evolutionService,
                modelClient,
                transactionManager == null ? null : new TransactionTemplate(transactionManager),
                Clock.systemDefaultZone(),
                valveMinutes);
    }

    HarnessSettlementService(
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            InsightRepository insightRepository,
            HarnessJsonCodec jsonCodec,
            HarnessSessionClassifierService classifierService,
            HarnessSubjectEvolutionService evolutionService,
            ModelClient modelClient,
            TransactionTemplate transactionTemplate,
            Clock clock,
            long valveMinutes) {
        this.sessionRepository = sessionRepository;
        this.messageRepository = messageRepository;
        this.subjectRepository = subjectRepository;
        this.inquiryRepository = inquiryRepository;
        this.insightRepository = insightRepository;
        this.jsonCodec = jsonCodec;
        this.classifierService = classifierService;
        this.evolutionService = evolutionService;
        this.modelClient = modelClient;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
        this.valveMinutes = Math.max(1L, valveMinutes);
    }

    public record SettlementOutcome(DialogueSession session, Inquiry inquiry, DigestCard digestCard) {}

    public int settleDueSessions() {
        LocalDateTime cutoff = LocalDateTime.now(clock).minusMinutes(valveMinutes);
        List<DialogueSession> due = sessionRepository
                .findByStatusAndLastMessageAtLessThanEqualOrderByLastMessageAtAsc("active", cutoff);
        int settledCount = 0;
        for (DialogueSession session : due) {
            try {
                if (settleSessionInternal(session.getId(), session.getUserId()) != null) {
                    settledCount++;
                }
            } catch (Exception ex) {
                log.warn("Failed to settle due harness sessionId={}: {}", session.getId(), ex.getMessage());
            }
        }
        return settledCount;
    }

    public SettlementOutcome settleSessionManually(Long userId, Long sessionId) {
        DialogueSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("对话会话不存在"));
        if ("closed".equals(session.getStatus())) {
            Inquiry inquiry = session.getInquiryId() == null
                    ? null
                    : inquiryRepository.findByIdAndUserId(session.getInquiryId(), userId).orElse(null);
            return new SettlementOutcome(session, inquiry, jsonCodec.readDigestCard(session.getDigestCardJson()));
        }
        if ("settling".equals(session.getStatus())) {
            throw ErrorCode.BAD_REQUEST.toException("该会话正在结算中，请稍候");
        }
        SettlementOutcome outcome = settleSessionInternal(sessionId, userId);
        if (outcome == null) {
            throw ErrorCode.BAD_REQUEST.toException("该会话当前无法结算");
        }
        return outcome;
    }

    private SettlementOutcome settleSessionInternal(Long sessionId, Long userId) {
        LocalDateTime claimTime = LocalDateTime.now(clock);
        boolean claimed = executeInTransaction(() ->
                sessionRepository.compareAndUpdateStatus(sessionId, "active", "settling", claimTime) > 0);
        if (!claimed) {
            return null;
        }

        try {
            DialogueSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                    .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("对话会话不存在"));
            List<DialogueMessage> messages = messageRepository.findBySessionIdOrderByIdAsc(sessionId);
            if (messages.isEmpty()) {
                return executeInTransaction(() -> {
                    LocalDateTime now = LocalDateTime.now(clock);
                    session.setStatus("closed");
                    session.setUpdatedAt(now);
                    sessionRepository.save(session);
                    return new SettlementOutcome(session, null, null);
                });
            }

            // Deferred final classification check for unbound sessions (only if >= minTurns)
            if (session.getSubjectId() == null && classifierService != null) {
                classifierService.classifyIfEligible(session, true);
            }

            // Unbound / chitchat / short (< minTurns) sessions close lightly without polluting subjects or rings
            if (session.getSubjectId() == null) {
                return executeInTransaction(() -> {
                    LocalDateTime now = LocalDateTime.now(clock);
                    session.setBindingStatus("chitchat");
                    session.setStatus("closed");
                    session.setUpdatedAt(now);
                    sessionRepository.save(session);
                    return new SettlementOutcome(session, null, null);
                });
            }

            ReadingSubject subject = subjectRepository.findByIdAndUserId(session.getSubjectId(), userId).orElse(null);
            Inquiry inquiry = session.getInquiryId() == null
                    ? null
                    : inquiryRepository.findByIdAndUserId(session.getInquiryId(), userId).orElse(null);
            List<Insight> existingActiveInsights = inquiry == null
                    ? List.of()
                    : insightRepository.findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(inquiry.getId(), "active");

            String extractorPrompt = buildExtractorPrompt(subject, inquiry, existingActiveInsights, messages);
            String rawOutput = modelClient.chat(extractorPrompt, ModelClient.ChatOptions.deterministic());
            DigestCard card = parseExtractionJson(rawOutput, subject, inquiry, LocalDateTime.now(clock));

            SettlementOutcome outcome = executeInTransaction(() -> persistSettlement(session, inquiry, existingActiveInsights, card));
            // Best-effort silent refresh of subject macro summary after bound settlement
            if (evolutionService != null && session.getSubjectId() != null) {
                try {
                    evolutionService.refreshSubjectSummary(session.getSubjectId());
                } catch (Exception ex) {
                    log.warn("Post-settlement subject summary refresh failed for subjectId={}: {}",
                            session.getSubjectId(), ex.getMessage());
                }
            }
            return outcome;
        } catch (RuntimeException ex) {
            executeInTransaction(() -> {
                sessionRepository.compareAndUpdateStatus(sessionId, "settling", "active", LocalDateTime.now(clock));
                return null;
            });
            throw ex;
        }
    }

    private SettlementOutcome persistSettlement(
            DialogueSession session,
            Inquiry inquiry,
            List<Insight> existingActiveInsights,
            DigestCard card) {
        LocalDateTime now = card.settledAt() == null ? LocalDateTime.now(clock) : card.settledAt();
        List<Insight> createdInsights = new ArrayList<>();

        if (inquiry != null) {
            for (String content : card.newInsights()) {
                Insight insight = new Insight();
                insight.setUserId(session.getUserId());
                insight.setInquiryId(inquiry.getId());
                insight.setSourceSessionId(session.getId());
                insight.setContent(content);
                insight.setStatus("active");
                insight.setCreatedAt(now);
                createdInsights.add(insightRepository.save(insight));
            }

            Long replacementId = createdInsights.isEmpty() ? null : createdInsights.get(0).getId();
            for (SupersededInsightNote note : card.supersededInsights()) {
                Insight matched = matchExistingInsight(existingActiveInsights, note.oldConcept());
                if (matched != null) {
                    matched.setStatus("superseded");
                    matched.setSupersededBy(replacementId);
                    matched.setSupersededReason(note.reason());
                    insightRepository.save(matched);
                } else {
                    Insight archived = new Insight();
                    archived.setUserId(session.getUserId());
                    archived.setInquiryId(inquiry.getId());
                    archived.setSourceSessionId(session.getId());
                    archived.setContent(note.oldConcept());
                    archived.setStatus("superseded");
                    archived.setSupersededBy(replacementId);
                    archived.setSupersededReason(note.reason());
                    archived.setCreatedAt(now);
                    insightRepository.save(archived);
                }
            }

            if (card.updatedReaderStance() != null && !card.updatedReaderStance().isBlank()) {
                inquiry.setReaderStance(card.updatedReaderStance());
            }
            if (!card.newOpenQuestions().isEmpty()) {
                inquiry.setOpenQuestionsJson(jsonCodec.writeStringList(card.newOpenQuestions()));
            }
            inquiry.setUpdatedAt(now);
            inquiryRepository.save(inquiry);
        }

        session.setDigestCardJson(jsonCodec.writeDigestCard(card));
        session.setStatus("closed");
        session.setUpdatedAt(now);
        sessionRepository.save(session);
        return new SettlementOutcome(session, inquiry, card);
    }

    private Insight matchExistingInsight(List<Insight> existing, String oldConcept) {
        if (oldConcept == null || oldConcept.isBlank() || existing.isEmpty()) {
            return null;
        }
        String target = oldConcept.trim().toLowerCase(Locale.ROOT);
        for (Insight candidate : existing) {
            if (!"active".equals(candidate.getStatus()) || candidate.getContent() == null) {
                continue;
            }
            String text = candidate.getContent().trim().toLowerCase(Locale.ROOT);
            if (text.equals(target) || text.contains(target) || target.contains(text)) {
                return candidate;
            }
        }
        return null;
    }

    private String buildExtractorPrompt(
            ReadingSubject subject,
            Inquiry inquiry,
            List<Insight> existingActiveInsights,
            List<DialogueMessage> messages) {
        StringBuilder existingBlock = new StringBuilder();
        if (existingActiveInsights.isEmpty()) {
            existingBlock.append("（暂无既有见解）");
        } else {
            for (int i = 0; i < existingActiveInsights.size(); i++) {
                existingBlock.append(i + 1).append(". ").append(existingActiveInsights.get(i).getContent()).append('\n');
            }
        }

        StringBuilder transcript = new StringBuilder();
        for (DialogueMessage message : messages) {
            String speaker = "user".equals(message.getRole()) ? "读者" : "书友";
            transcript.append(speaker).append("：").append(message.getContent()).append("\n\n");
        }

        return PromptTemplates.render(
                "harness/settlement-extractor",
                PromptTemplates.param("subjectLabel", HarnessContextAssembler.formatSubjectLabel(subject)),
                PromptTemplates.param("inquiryTitle", inquiry == null ? "自由漫谈" : inquiry.getTitle()),
                PromptTemplates.param("readerStance", inquiry == null || inquiry.getReaderStance().isBlank() ? "暂无" : inquiry.getReaderStance()),
                PromptTemplates.param("existingInsights", existingBlock.toString().trim()),
                PromptTemplates.param("transcript", transcript.toString().trim()));
    }

    DigestCard parseExtractionJson(
            String rawOutput,
            ReadingSubject subject,
            Inquiry inquiry,
            LocalDateTime settledAt) {
        String jsonText = extractJsonObject(rawOutput);
        try {
            JSONObject obj = new JSONObject(jsonText);
            String stance = obj.optString("updated_reader_stance", "").trim();
            List<String> newInsights = readJsonStringArray(obj.optJSONArray("new_insights"));
            List<String> newOpenQuestions = readJsonStringArray(obj.optJSONArray("new_open_questions"));

            List<SupersededInsightNote> superseded = new ArrayList<>();
            JSONArray supersededArray = obj.optJSONArray("superseded_insights");
            if (supersededArray != null) {
                for (int i = 0; i < supersededArray.length(); i++) {
                    JSONObject item = supersededArray.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }
                    String oldConcept = item.optString("old_concept", "").trim();
                    String reason = item.optString("reason", "").trim();
                    if (!oldConcept.isEmpty()) {
                        superseded.add(new SupersededInsightNote(oldConcept, reason));
                    }
                }
            }

            String markdown = obj.optString("digest_card_markdown", "").trim();
            if (markdown.isEmpty()) {
                markdown = buildFallbackMarkdown(subject, inquiry, stance, newInsights, superseded, newOpenQuestions);
            }
            return new DigestCard(stance, newInsights, superseded, newOpenQuestions, markdown, settledAt);
        } catch (Exception ex) {
            log.warn("Harness extractor returned non-JSON output, using fallback digest: {}", ex.getMessage());
            String fallbackMd = buildFallbackMarkdown(
                    subject,
                    inquiry,
                    "",
                    List.of(),
                    List.of(),
                    List.of());
            return new DigestCard("", List.of(), List.of(), List.of(), fallbackMd, settledAt);
        }
    }

    private static List<String> readJsonStringArray(JSONArray array) {
        List<String> result = new ArrayList<>();
        if (array == null) {
            return result;
        }
        for (int i = 0; i < array.length(); i++) {
            String value = array.optString(i, "").trim();
            if (!value.isEmpty()) {
                result.add(value);
            }
        }
        return result;
    }

    private static String extractJsonObject(String raw) {
        if (raw == null) {
            return "{}";
        }
        String trimmed = raw.trim();
        int firstBrace = trimmed.indexOf('{');
        int lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            return trimmed.substring(firstBrace, lastBrace + 1);
        }
        return trimmed;
    }

    private static String buildFallbackMarkdown(
            ReadingSubject subject,
            Inquiry inquiry,
            String stance,
            List<String> newInsights,
            List<SupersededInsightNote> superseded,
            List<String> openQuestions) {
        StringBuilder md = new StringBuilder();
        md.append("### 思想札记 · ").append(HarnessContextAssembler.formatSubjectLabel(subject)).append("\n\n");
        if (inquiry != null) {
            md.append("**聚焦命题**：").append(inquiry.getTitle()).append("\n\n");
        }
        if (stance != null && !stance.isBlank()) {
            md.append("**更新立场**：").append(stance).append("\n\n");
        }
        if (!newInsights.isEmpty()) {
            md.append("**新沉淀见解**\n");
            for (String item : newInsights) {
                md.append("- ").append(item).append("\n");
            }
            md.append("\n");
        }
        if (!superseded.isEmpty()) {
            md.append("**认知转折**\n");
            for (SupersededInsightNote note : superseded) {
                md.append("- 放弃「").append(note.oldConcept()).append("」：").append(note.reason()).append("\n");
            }
            md.append("\n");
        }
        if (!openQuestions.isEmpty()) {
            md.append("**留白困惑**\n");
            for (String q : openQuestions) {
                md.append("- ").append(q).append("\n");
            }
        }
        return md.toString().trim();
    }

    private <T> T executeInTransaction(java.util.function.Supplier<T> action) {
        if (transactionTemplate == null) {
            return action.get();
        }
        return transactionTemplate.execute(status -> action.get());
    }
}
