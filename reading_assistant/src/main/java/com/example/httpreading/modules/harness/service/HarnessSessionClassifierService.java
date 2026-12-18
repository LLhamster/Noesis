package com.example.httpreading.modules.harness.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.modules.harness.domain.DialogueMessage;
import com.example.httpreading.modules.harness.domain.DialogueSession;
import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.repository.DialogueMessageRepository;
import com.example.httpreading.modules.harness.repository.DialogueSessionRepository;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.service.ModelClient;

/**
 * Deferred LLM-based session classifier: once an unbound session reaches the minimum user-turn
 * threshold (default 5 turns), classifies the full dialogue as MERGE, NEW_SUBJECT, or CHITCHAT.
 * If CHITCHAT, re-checks every +minTurns or on final settlement.
 */
@Service
public class HarnessSessionClassifierService {
    private static final Logger log = LoggerFactory.getLogger(HarnessSessionClassifierService.class);
    public static final int DEFAULT_MIN_TURNS = 5;

    private final ReadingSubjectRepository subjectRepository;
    private final InquiryRepository inquiryRepository;
    private final DialogueSessionRepository sessionRepository;
    private final DialogueMessageRepository messageRepository;
    private final HarnessJsonCodec jsonCodec;
    private final ModelClient modelClient;
    private final Clock clock;
    private final int minTurns;

    @Autowired
    public HarnessSessionClassifierService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            HarnessJsonCodec jsonCodec,
            ModelClient modelClient,
            @Value("${app.harness.classify-min-turns:5}") int minTurns) {
        this(
                subjectRepository,
                inquiryRepository,
                sessionRepository,
                messageRepository,
                jsonCodec,
                modelClient,
                Clock.systemDefaultZone(),
                minTurns);
    }

    HarnessSessionClassifierService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            HarnessJsonCodec jsonCodec,
            ModelClient modelClient,
            Clock clock,
            int minTurns) {
        this.subjectRepository = subjectRepository;
        this.inquiryRepository = inquiryRepository;
        this.sessionRepository = sessionRepository;
        this.messageRepository = messageRepository;
        this.jsonCodec = jsonCodec;
        this.modelClient = modelClient;
        this.clock = clock;
        this.minTurns = Math.max(1, minTurns);
    }

    public int getMinTurns() {
        return minTurns;
    }

    public record ClassificationResult(
            boolean attempted,
            String decision, // "SKIPPED" | "MERGE" | "NEW_SUBJECT" | "CHITCHAT"
            ReadingSubject subject,
            Inquiry inquiry,
            String reason) {}

    @Transactional
    public ClassificationResult classifyIfEligible(DialogueSession session, boolean forceFinalCheck) {
        if (session == null || session.getSubjectId() != null) {
            return new ClassificationResult(false, "SKIPPED", null, null, null);
        }

        long userTurns = messageRepository.countBySessionIdAndRole(session.getId(), "user");
        if (userTurns < minTurns) {
            return new ClassificationResult(false, "SKIPPED", null, null, null);
        }

        int lastTurn = session.getLastClassifiedTurn();
        if (forceFinalCheck) {
            if (lastTurn >= userTurns) {
                return new ClassificationResult(false, "SKIPPED", null, null, null);
            }
        } else {
            if (lastTurn > 0 && (userTurns - lastTurn) < minTurns) {
                return new ClassificationResult(false, "SKIPPED", null, null, null);
            }
        }

        List<DialogueMessage> messages = messageRepository.findBySessionIdOrderByIdAsc(session.getId());
        if (messages.isEmpty()) {
            return new ClassificationResult(false, "SKIPPED", null, null, null);
        }

        List<ReadingSubject> subjects = subjectRepository.findByUserIdOrderByUpdatedAtDesc(session.getUserId());
        List<Inquiry> inquiries = inquiryRepository.findByUserIdOrderByUpdatedAtDesc(session.getUserId());

        String prompt = buildClassifierPrompt(subjects, inquiries, messages);
        String rawOutput;
        try {
            rawOutput = modelClient.chat(prompt, ModelClient.ChatOptions.deterministic());
        } catch (Exception ex) {
            log.warn("Harness session classification failed for sessionId={}: {}", session.getId(), ex.getMessage());
            return new ClassificationResult(true, "CHITCHAT", null, null, "归类调用暂不可用，先保留为自由漫谈");
        }

        return applyDecision(session, userTurns, rawOutput);
    }

    private ClassificationResult applyDecision(DialogueSession session, long userTurns, String rawOutput) {
        LocalDateTime now = LocalDateTime.now(clock);
        String jsonText = extractJsonObject(rawOutput);
        try {
            JSONObject obj = new JSONObject(jsonText);
            String decision = obj.optString("decision", "CHITCHAT").trim().toUpperCase(Locale.ROOT);
            String reason = obj.optString("reason", "").trim();

            if ("MERGE".equals(decision) && !obj.isNull("merge_subject_id")) {
                long mergeSubjectId = obj.optLong("merge_subject_id", -1L);
                Optional<ReadingSubject> targetOpt = mergeSubjectId > 0
                        ? subjectRepository.findByIdAndUserId(mergeSubjectId, session.getUserId())
                        : Optional.empty();
                if (targetOpt.isPresent()) {
                    ReadingSubject targetSubject = targetOpt.get();
                    Inquiry targetInquiry = resolveMergedInquiry(
                            session.getUserId(),
                            targetSubject,
                            obj.isNull("merge_inquiry_id") ? null : obj.optLong("merge_inquiry_id", -1L),
                            obj.optString("new_inquiry_title", "").trim(),
                            now);
                    session.setSubjectId(targetSubject.getId());
                    session.setInquiryId(targetInquiry.getId());
                    session.setBindingStatus("bound");
                    session.setLastClassifiedTurn((int) userTurns);
                    session.setUpdatedAt(now);
                    sessionRepository.save(session);

                    targetSubject.setUpdatedAt(now);
                    subjectRepository.save(targetSubject);

                    String label = reason.isEmpty()
                            ? "AI 归类合并：" + targetSubject.getTitle()
                            : "AI 归类合并：" + reason;
                    return new ClassificationResult(true, "MERGE", targetSubject, targetInquiry, label);
                }
            }

            if ("NEW_SUBJECT".equals(decision)) {
                String title = stripBookBrackets(obj.optString("new_subject_title", "").trim());
                if (!title.isEmpty()) {
                    String type = "book".equalsIgnoreCase(obj.optString("new_subject_type", "theme"))
                            ? "book"
                            : "theme";
                    String author = obj.optString("new_subject_author", "").trim();
                    List<String> tags = readJsonStringArray(obj.optJSONArray("new_subject_tags"));
                    String inquiryTitle = obj.optString("new_inquiry_title", "").trim();
                    if (inquiryTitle.isEmpty()) {
                        inquiryTitle = title;
                    }

                    ReadingSubject subject = new ReadingSubject();
                    subject.setUserId(session.getUserId());
                    subject.setType(type);
                    subject.setTitle(title);
                    subject.setAuthor(author.isEmpty() ? null : author);
                    subject.setTagsJson(jsonCodec.writeStringList(tags));
                    subject.setSummary("");
                    subject.setStatus("reading");
                    subject.setCreatedAt(now);
                    subject.setUpdatedAt(now);
                    subject = subjectRepository.save(subject);

                    Inquiry inquiry = new Inquiry();
                    inquiry.setUserId(session.getUserId());
                    inquiry.setSubjectId(subject.getId());
                    inquiry.setTitle(inquiryTitle);
                    inquiry.setAuthorThesis("");
                    inquiry.setReaderStance("");
                    inquiry.setOpenQuestionsJson("[]");
                    inquiry.setCreatedAt(now);
                    inquiry.setUpdatedAt(now);
                    inquiry = inquiryRepository.save(inquiry);

                    session.setSubjectId(subject.getId());
                    session.setInquiryId(inquiry.getId());
                    session.setBindingStatus("bound");
                    session.setLastClassifiedTurn((int) userTurns);
                    session.setUpdatedAt(now);
                    sessionRepository.save(session);

                    String label = reason.isEmpty()
                            ? "AI 新建主题：" + title
                            : "AI 新建主题：" + reason;
                    return new ClassificationResult(true, "NEW_SUBJECT", subject, inquiry, label);
                }
            }

            session.setBindingStatus("chitchat");
            session.setLastClassifiedTurn((int) userTurns);
            session.setUpdatedAt(now);
            sessionRepository.save(session);
            String label = reason.isEmpty()
                    ? "AI 判定为闲聊（满下个 " + minTurns + " 轮可重判）"
                    : "闲聊：" + reason;
            return new ClassificationResult(true, "CHITCHAT", null, null, label);
        } catch (Exception ex) {
            log.warn("Harness classifier returned invalid JSON for sessionId={}: {}", session.getId(), ex.getMessage());
            session.setBindingStatus("chitchat");
            session.setLastClassifiedTurn((int) userTurns);
            session.setUpdatedAt(now);
            sessionRepository.save(session);
            return new ClassificationResult(true, "CHITCHAT", null, null, "暂保持为闲聊记录");
        }
    }

    private Inquiry resolveMergedInquiry(
            Long userId,
            ReadingSubject subject,
            Long mergeInquiryId,
            String newInquiryTitle,
            LocalDateTime now) {
        if (mergeInquiryId != null && mergeInquiryId > 0) {
            Optional<Inquiry> existing = inquiryRepository.findByIdAndUserId(mergeInquiryId, userId);
            if (existing.isPresent() && subject.getId().equals(existing.get().getSubjectId())) {
                return existing.get();
            }
        }
        if (newInquiryTitle != null && !newInquiryTitle.isBlank()) {
            Inquiry created = new Inquiry();
            created.setUserId(userId);
            created.setSubjectId(subject.getId());
            created.setTitle(newInquiryTitle);
            created.setAuthorThesis("");
            created.setReaderStance("");
            created.setOpenQuestionsJson("[]");
            created.setCreatedAt(now);
            created.setUpdatedAt(now);
            return inquiryRepository.save(created);
        }
        List<Inquiry> existingList = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(subject.getId());
        if (!existingList.isEmpty()) {
            return existingList.get(0);
        }
        Inquiry fallback = new Inquiry();
        fallback.setUserId(userId);
        fallback.setSubjectId(subject.getId());
        fallback.setTitle(subject.getTitle());
        fallback.setAuthorThesis("");
        fallback.setReaderStance("");
        fallback.setOpenQuestionsJson("[]");
        fallback.setCreatedAt(now);
        fallback.setUpdatedAt(now);
        return inquiryRepository.save(fallback);
    }

    private String buildClassifierPrompt(
            List<ReadingSubject> subjects,
            List<Inquiry> inquiries,
            List<DialogueMessage> messages) {
        StringBuilder catalog = new StringBuilder();
        if (subjects.isEmpty()) {
            catalog.append("（暂无已有书目或主题）");
        } else {
            for (ReadingSubject subject : subjects) {
                catalog.append("- subject_id=").append(subject.getId())
                        .append(" | 类型=").append(subject.getType())
                        .append(" | 标题=").append(subject.getTitle());
                if (subject.getAuthor() != null && !subject.getAuthor().isBlank()) {
                    catalog.append(" | 作者=").append(subject.getAuthor());
                }
                List<String> tags = jsonCodec.readStringList(subject.getTagsJson());
                if (!tags.isEmpty()) {
                    catalog.append(" | 标签=").append(String.join(",", tags));
                }
                catalog.append('\n');
                for (Inquiry inquiry : inquiries) {
                    if (subject.getId().equals(inquiry.getSubjectId())) {
                        catalog.append("    · inquiry_id=").append(inquiry.getId())
                                .append(" | 命题=").append(inquiry.getTitle()).append('\n');
                    }
                }
            }
        }

        StringBuilder transcript = new StringBuilder();
        for (DialogueMessage message : messages) {
            String speaker = "user".equals(message.getRole()) ? "读者" : "书友";
            transcript.append(speaker).append("：").append(message.getContent()).append("\n\n");
        }

        return PromptTemplates.render(
                "harness/session-classifier",
                PromptTemplates.param("existingSubjectsCatalog", catalog.toString().trim()),
                PromptTemplates.param("transcript", transcript.toString().trim()));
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

    private static String stripBookBrackets(String title) {
        if (title.startsWith("《") && title.endsWith("》") && title.length() > 2) {
            return title.substring(1, title.length() - 1).trim();
        }
        return title;
    }
}
