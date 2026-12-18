package com.example.httpreading.modules.harness.service;

import java.io.IOException;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.AsyncTaskExecutor;
import org.springframework.security.concurrent.DelegatingSecurityContextRunnable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import okhttp3.Call;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.modules.harness.domain.DialogueMessage;
import com.example.httpreading.modules.harness.domain.DialogueSession;
import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.Insight;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.dto.HarnessDtos.ChatResponse;
import com.example.httpreading.modules.harness.dto.HarnessDtos.CognitiveSnapshot;
import com.example.httpreading.modules.harness.dto.HarnessDtos.HarnessOverview;
import com.example.httpreading.modules.harness.dto.HarnessDtos.InquiryDetail;
import com.example.httpreading.modules.harness.dto.HarnessDtos.InsightItem;
import com.example.httpreading.modules.harness.dto.HarnessDtos.MessageItem;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SessionDetail;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SessionSummary;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SettlementResponse;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SubjectDetail;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SubjectSummary;
import com.example.httpreading.modules.harness.repository.DialogueMessageRepository;
import com.example.httpreading.modules.harness.repository.DialogueSessionRepository;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.InsightRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;
import com.example.httpreading.service.ModelClient;
import com.example.httpreading.service.ai.ChatStream;

@Service
public class HarnessDialogueService {
    private static final Logger log = LoggerFactory.getLogger(HarnessDialogueService.class);
    private static final int MAX_HISTORY_MESSAGES = 20;
    private static final long STREAM_TIMEOUT_MS = 180_000L;

    private final ReadingSubjectRepository subjectRepository;
    private final InquiryRepository inquiryRepository;
    private final DialogueSessionRepository sessionRepository;
    private final DialogueMessageRepository messageRepository;
    private final InsightRepository insightRepository;
    private final HarnessJsonCodec jsonCodec;
    private final HarnessContextAssembler contextAssembler;
    private final HarnessRouterService routerService;
    private final HarnessSessionClassifierService classifierService;
    private final HarnessSettlementService settlementService;
    private final HarnessSubjectEvolutionService evolutionService;
    private final ModelClient modelClient;
    private final AsyncTaskExecutor taskExecutor;
    private final Clock clock;

    @Autowired
    public HarnessDialogueService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            InsightRepository insightRepository,
            HarnessJsonCodec jsonCodec,
            HarnessContextAssembler contextAssembler,
            HarnessRouterService routerService,
            HarnessSessionClassifierService classifierService,
            HarnessSettlementService settlementService,
            HarnessSubjectEvolutionService evolutionService,
            ModelClient modelClient,
            @Qualifier("applicationTaskExecutor") AsyncTaskExecutor taskExecutor) {
        this(
                subjectRepository,
                inquiryRepository,
                sessionRepository,
                messageRepository,
                insightRepository,
                jsonCodec,
                contextAssembler,
                routerService,
                classifierService,
                settlementService,
                evolutionService,
                modelClient,
                taskExecutor,
                Clock.systemDefaultZone());
    }

    HarnessDialogueService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            InsightRepository insightRepository,
            HarnessJsonCodec jsonCodec,
            HarnessContextAssembler contextAssembler,
            HarnessRouterService routerService,
            HarnessSessionClassifierService classifierService,
            HarnessSettlementService settlementService,
            HarnessSubjectEvolutionService evolutionService,
            ModelClient modelClient,
            Clock clock) {
        this(
                subjectRepository,
                inquiryRepository,
                sessionRepository,
                messageRepository,
                insightRepository,
                jsonCodec,
                contextAssembler,
                routerService,
                classifierService,
                settlementService,
                evolutionService,
                modelClient,
                null,
                clock);
    }

    private HarnessDialogueService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository,
            DialogueMessageRepository messageRepository,
            InsightRepository insightRepository,
            HarnessJsonCodec jsonCodec,
            HarnessContextAssembler contextAssembler,
            HarnessRouterService routerService,
            HarnessSessionClassifierService classifierService,
            HarnessSettlementService settlementService,
            HarnessSubjectEvolutionService evolutionService,
            ModelClient modelClient,
            AsyncTaskExecutor taskExecutor,
            Clock clock) {
        this.subjectRepository = subjectRepository;
        this.inquiryRepository = inquiryRepository;
        this.sessionRepository = sessionRepository;
        this.messageRepository = messageRepository;
        this.insightRepository = insightRepository;
        this.jsonCodec = jsonCodec;
        this.contextAssembler = contextAssembler;
        this.routerService = routerService;
        this.classifierService = classifierService;
        this.settlementService = settlementService;
        this.evolutionService = evolutionService;
        this.modelClient = modelClient;
        this.taskExecutor = taskExecutor;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public HarnessOverview getOverview(Long userId) {
        List<ReadingSubject> subjects = subjectRepository.findByUserIdOrderByUpdatedAtDesc(userId);
        Map<Long, ReadingSubject> subjectMap = new HashMap<>();
        List<SubjectSummary> subjectSummaries = new ArrayList<>();
        for (ReadingSubject subject : subjects) {
            subjectMap.put(subject.getId(), subject);
            subjectSummaries.add(toSubjectSummary(subject));
        }

        Map<Long, Inquiry> inquiryMap = new HashMap<>();
        for (Inquiry inquiry : inquiryRepository.findByUserIdOrderByUpdatedAtDesc(userId)) {
            inquiryMap.put(inquiry.getId(), inquiry);
        }

        List<DialogueSession> sessions = sessionRepository.findByUserIdOrderByLastMessageAtDesc(userId);
        List<SessionSummary> activeSessions = new ArrayList<>();
        List<SessionSummary> recentDigests = new ArrayList<>();
        List<SessionSummary> casualHistory = new ArrayList<>();
        for (DialogueSession session : sessions) {
            ReadingSubject subj = session.getSubjectId() == null ? null : subjectMap.get(session.getSubjectId());
            Inquiry inq = session.getInquiryId() == null ? null : inquiryMap.get(session.getInquiryId());
            SessionSummary summary = toSessionSummary(session, subj, inq);
            if ("active".equals(session.getStatus()) || "settling".equals(session.getStatus())) {
                activeSessions.add(summary);
            } else if ("closed".equals(session.getStatus())) {
                if (summary.digestCard() != null) {
                    recentDigests.add(summary);
                } else if (session.getSubjectId() == null) {
                    casualHistory.add(summary);
                }
            }
        }
        return new HarnessOverview(
                subjectSummaries,
                activeSessions,
                recentDigests,
                casualHistory,
                evolutionService == null ? List.of() : evolutionService.listPendingProposals(userId));
    }

    @Transactional
    public SubjectSummary createSubject(
            Long userId,
            String type,
            String title,
            String author,
            List<String> tags,
            String summary,
            String status) {
        LocalDateTime now = LocalDateTime.now(clock);
        ReadingSubject subject = new ReadingSubject();
        subject.setUserId(userId);
        subject.setType(normalizeSubjectType(type));
        subject.setTitle(title.trim());
        subject.setAuthor(author == null || author.isBlank() ? null : author.trim());
        subject.setTagsJson(jsonCodec.writeStringList(tags));
        subject.setSummary(summary == null ? "" : summary.trim());
        subject.setStatus(normalizeSubjectStatus(status));
        subject.setCreatedAt(now);
        subject.setUpdatedAt(now);
        return toSubjectSummary(subjectRepository.save(subject));
    }

    @Transactional
    public SubjectSummary updateSubject(
            Long userId,
            Long subjectId,
            String type,
            String title,
            String author,
            List<String> tags,
            String summary,
            String status) {
        ReadingSubject subject = subjectRepository.findByIdAndUserId(subjectId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书目/主题不存在"));
        if (type != null && !type.isBlank()) {
            subject.setType(normalizeSubjectType(type));
        }
        if (title != null && !title.isBlank()) {
            subject.setTitle(title.trim());
        }
        if (author != null) {
            subject.setAuthor(author.isBlank() ? null : author.trim());
        }
        if (tags != null) {
            subject.setTagsJson(jsonCodec.writeStringList(tags));
        }
        if (summary != null) {
            subject.setSummary(summary.trim());
        }
        if (status != null && !status.isBlank()) {
            subject.setStatus(normalizeSubjectStatus(status));
        }
        subject.setUpdatedAt(LocalDateTime.now(clock));
        return toSubjectSummary(subjectRepository.save(subject));
    }

    @Transactional
    public void deleteSubject(Long userId, Long subjectId) {
        ReadingSubject subject = subjectRepository.findByIdAndUserId(subjectId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书目/主题不存在"));
        List<DialogueSession> sessions = sessionRepository.findBySubjectIdOrderByLastMessageAtDesc(subjectId);
        if (!sessions.isEmpty()) {
            List<Long> sessionIds = sessions.stream().map(DialogueSession::getId).toList();
            messageRepository.deleteBySessionIdIn(sessionIds);
            sessionRepository.deleteBySubjectId(subjectId);
        }
        List<Inquiry> inquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(subjectId);
        if (!inquiries.isEmpty()) {
            List<Long> inquiryIds = inquiries.stream().map(Inquiry::getId).toList();
            insightRepository.deleteByInquiryIdIn(inquiryIds);
            inquiryRepository.deleteBySubjectId(subjectId);
        }
        subjectRepository.delete(subject);
    }

    @Transactional(readOnly = true)
    public SubjectDetail getSubjectDetail(Long userId, Long subjectId) {
        ReadingSubject subject = subjectRepository.findByIdAndUserId(subjectId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书目/主题不存在"));
        List<Inquiry> inquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(subjectId);
        Map<Long, Inquiry> inquiryMap = new HashMap<>();
        List<InquiryDetail> inquiryDetails = new ArrayList<>();
        for (Inquiry inquiry : inquiries) {
            inquiryMap.put(inquiry.getId(), inquiry);
            inquiryDetails.add(toInquiryDetail(inquiry));
        }
        List<SessionSummary> sessions = sessionRepository.findBySubjectIdOrderByLastMessageAtDesc(subjectId)
                .stream()
                .map(session -> toSessionSummary(session, subject, inquiryMap.get(session.getInquiryId())))
                .toList();
        return new SubjectDetail(toSubjectSummary(subject), inquiryDetails, sessions);
    }

    @Transactional
    public InquiryDetail createInquiry(
            Long userId,
            Long subjectId,
            String title,
            String authorThesis,
            String readerStance,
            List<String> openQuestions) {
        ReadingSubject subject = subjectRepository.findByIdAndUserId(subjectId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书目/主题不存在"));
        LocalDateTime now = LocalDateTime.now(clock);
        Inquiry inquiry = new Inquiry();
        inquiry.setUserId(userId);
        inquiry.setSubjectId(subject.getId());
        inquiry.setTitle(title.trim());
        inquiry.setAuthorThesis(authorThesis == null ? "" : authorThesis.trim());
        inquiry.setReaderStance(readerStance == null ? "" : readerStance.trim());
        inquiry.setOpenQuestionsJson(jsonCodec.writeStringList(openQuestions));
        inquiry.setCreatedAt(now);
        inquiry.setUpdatedAt(now);
        subject.setUpdatedAt(now);
        subjectRepository.save(subject);
        return toInquiryDetail(inquiryRepository.save(inquiry));
    }

    @Transactional
    public InquiryDetail updateInquiry(
            Long userId,
            Long inquiryId,
            String title,
            String authorThesis,
            String readerStance,
            List<String> openQuestions) {
        Inquiry inquiry = inquiryRepository.findByIdAndUserId(inquiryId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("探究命题不存在"));
        if (title != null && !title.isBlank()) {
            inquiry.setTitle(title.trim());
        }
        if (authorThesis != null) {
            inquiry.setAuthorThesis(authorThesis.trim());
        }
        if (readerStance != null) {
            inquiry.setReaderStance(readerStance.trim());
        }
        if (openQuestions != null) {
            inquiry.setOpenQuestionsJson(jsonCodec.writeStringList(openQuestions));
        }
        inquiry.setUpdatedAt(LocalDateTime.now(clock));
        return toInquiryDetail(inquiryRepository.save(inquiry));
    }

    @Transactional(readOnly = true)
    public SessionDetail getSessionDetail(Long userId, Long sessionId) {
        DialogueSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("对话会话不存在"));
        ReadingSubject subject = session.getSubjectId() == null
                ? null
                : subjectRepository.findByIdAndUserId(session.getSubjectId(), userId).orElse(null);
        Inquiry inquiry = session.getInquiryId() == null
                ? null
                : inquiryRepository.findByIdAndUserId(session.getInquiryId(), userId).orElse(null);
        CognitiveSnapshot snapshot = contextAssembler.buildSnapshot(subject, inquiry);
        List<MessageItem> messages = messageRepository.findBySessionIdOrderByIdAsc(sessionId)
                .stream()
                .map(HarnessDialogueService::toMessageItem)
                .toList();
        return new SessionDetail(
                toSessionSummary(session, subject, inquiry),
                subject == null ? null : toSubjectSummary(subject),
                inquiry == null ? null : toInquiryDetail(inquiry),
                snapshot,
                messages);
    }

    public ChatResponse sendMessage(
            Long userId,
            String message,
            Long sessionId,
            Long subjectId,
            Long inquiryId) {
        PreparedTurn prepared = prepareTurn(userId, message, sessionId, subjectId, inquiryId);
        String assistantReply = modelClient.chatMessages(prepared.llmMessages(), ModelClient.ChatOptions.defaults());
        return finalizeTurn(prepared, assistantReply);
    }

    public record HarnessStreamEvent(
            String type,
            String delta,
            String error,
            ChatResponse payload) {}

    public SseEmitter streamMessage(
            Long userId,
            String message,
            Long sessionId,
            Long subjectId,
            Long inquiryId) {
        PreparedTurn prepared = prepareTurn(userId, message, sessionId, subjectId, inquiryId);
        SseEmitter emitter = new SseEmitter(STREAM_TIMEOUT_MS);
        AtomicBoolean cancelled = new AtomicBoolean(false);
        AtomicReference<Call> activeCall = new AtomicReference<>();

        Runnable cancel = () -> {
            cancelled.set(true);
            Call call = activeCall.getAndSet(null);
            if (call != null) {
                call.cancel();
            }
        };
        emitter.onCompletion(cancel);
        emitter.onTimeout(() -> {
            cancel.run();
            emitter.complete();
        });
        emitter.onError(err -> cancel.run());

        Runnable task = () -> {
            try {
                ChatResponse metaPayload = new ChatResponse(
                        toSessionSummary(prepared.session(), prepared.subject(), prepared.inquiry()),
                        prepared.subject() == null ? null : toSubjectSummary(prepared.subject()),
                        prepared.inquiry() == null ? null : toInquiryDetail(prepared.inquiry()),
                        prepared.snapshot(),
                        toMessageItem(prepared.userMessage()),
                        null,
                        prepared.routedReason());
                sendSseEvent(emitter, cancelled, new HarnessStreamEvent("meta", null, null, metaPayload));

                ChatStream stream = new ChatStream() {
                    @Override
                    public void stage(String stage) {}

                    @Override
                    public void delta(String text) {
                        checkActive();
                        sendSseEvent(emitter, cancelled, new HarnessStreamEvent("delta", text, null, null));
                    }

                    @Override
                    public void reset() {}

                    @Override
                    public void attach(Call call) {
                        activeCall.set(call);
                        if (cancelled.get()) {
                            call.cancel();
                        }
                    }

                    @Override
                    public void detach(Call call) {
                        activeCall.compareAndSet(call, null);
                    }

                    @Override
                    public void checkActive() {
                        if (cancelled.get()) {
                            throw new CancellationException("Harness stream cancelled");
                        }
                    }
                };

                String assistantReply = modelClient.streamChatMessages(prepared.llmMessages(), stream);
                ChatResponse donePayload = finalizeTurn(prepared, assistantReply);
                sendSseEvent(emitter, cancelled, new HarnessStreamEvent("done", null, null, donePayload));
                if (!cancelled.get()) {
                    emitter.complete();
                }
            } catch (CancellationException ignored) {
                // Client disconnected or timed out.
            } catch (Exception ex) {
                log.warn("Harness stream failed: {}", ex.getMessage());
                if (!cancelled.get()) {
                    sendSseEvent(
                            emitter,
                            cancelled,
                            new HarnessStreamEvent(
                                    "error",
                                    null,
                                    ex.getMessage() == null ? "模型回复失败" : ex.getMessage(),
                                    null));
                    emitter.complete();
                }
            }
        };

        if (taskExecutor != null) {
            taskExecutor.execute(new DelegatingSecurityContextRunnable(task));
        } else {
            task.run();
        }
        return emitter;
    }

    private record PreparedTurn(
            ReadingSubject subject,
            Inquiry inquiry,
            DialogueSession session,
            DialogueMessage userMessage,
            CognitiveSnapshot snapshot,
            List<ModelClient.ChatMessage> llmMessages,
            String routedReason) {}

    private PreparedTurn prepareTurn(
            Long userId,
            String message,
            Long sessionId,
            Long subjectId,
            Long inquiryId) {
        String trimmed = message == null ? "" : message.trim();
        if (trimmed.isEmpty()) {
            throw ErrorCode.BAD_REQUEST.toException("消息内容不能为空");
        }

        HarnessRouterService.RouteResolution route = routerService.resolve(userId, trimmed, sessionId, subjectId, inquiryId);
        ReadingSubject subject = route.subject();
        Inquiry inquiry = route.inquiry();
        DialogueSession session = route.session();

        LocalDateTime now = LocalDateTime.now(clock);
        DialogueMessage userMsg = new DialogueMessage();
        userMsg.setSessionId(session.getId());
        userMsg.setRole("user");
        userMsg.setContent(trimmed);
        userMsg.setCreatedAt(now);
        userMsg = messageRepository.save(userMsg);

        CognitiveSnapshot snapshot = contextAssembler.buildSnapshot(subject, inquiry);
        String systemPrompt = contextAssembler.renderSystemPrompt(snapshot);

        List<DialogueMessage> history = messageRepository.findBySessionIdOrderByIdAsc(session.getId());
        int start = Math.max(0, history.size() - MAX_HISTORY_MESSAGES);
        List<ModelClient.ChatMessage> llmMessages = new ArrayList<>();
        llmMessages.add(new ModelClient.ChatMessage("system", systemPrompt));
        for (int i = start; i < history.size(); i++) {
            DialogueMessage item = history.get(i);
            llmMessages.add(new ModelClient.ChatMessage(item.getRole(), item.getContent()));
        }
        return new PreparedTurn(subject, inquiry, session, userMsg, snapshot, llmMessages, route.routedReason());
    }

    private ChatResponse finalizeTurn(PreparedTurn prepared, String assistantReply) {
        LocalDateTime replyTime = LocalDateTime.now(clock);
        DialogueMessage assistantMsg = new DialogueMessage();
        assistantMsg.setSessionId(prepared.session().getId());
        assistantMsg.setRole("assistant");
        assistantMsg.setContent(assistantReply == null ? "" : assistantReply.trim());
        assistantMsg.setCreatedAt(replyTime);
        assistantMsg = messageRepository.save(assistantMsg);

        DialogueSession session = prepared.session();
        session.setLastMessageAt(replyTime);
        session.setUpdatedAt(replyTime);
        session = sessionRepository.save(session);

        ReadingSubject subject = prepared.subject();
        Inquiry inquiry = prepared.inquiry();
        CognitiveSnapshot snapshot = prepared.snapshot();
        String routedReason = prepared.routedReason();

        if (subject != null) {
            subject.setUpdatedAt(replyTime);
            subject = subjectRepository.save(subject);
        } else if (classifierService != null) {
            HarnessSessionClassifierService.ClassificationResult result =
                    classifierService.classifyIfEligible(session, false);
            if (result.attempted()) {
                if (result.subject() != null) {
                    subject = result.subject();
                    inquiry = result.inquiry();
                    snapshot = contextAssembler.buildSnapshot(subject, inquiry);
                }
                if (result.reason() != null && !result.reason().isBlank()) {
                    routedReason = result.reason();
                }
            }
        }

        return new ChatResponse(
                toSessionSummary(session, subject, inquiry),
                subject == null ? null : toSubjectSummary(subject),
                inquiry == null ? null : toInquiryDetail(inquiry),
                snapshot,
                toMessageItem(prepared.userMessage()),
                toMessageItem(assistantMsg),
                routedReason);
    }

    private static void sendSseEvent(SseEmitter emitter, AtomicBoolean cancelled, HarnessStreamEvent event) {
        if (cancelled.get()) {
            return;
        }
        try {
            emitter.send(SseEmitter.event().data(event));
        } catch (IOException | IllegalStateException ignored) {
            cancelled.set(true);
        }
    }

    public SettlementResponse settleSession(Long userId, Long sessionId) {
        HarnessSettlementService.SettlementOutcome outcome = settlementService.settleSessionManually(userId, sessionId);
        DialogueSession session = outcome.session();
        ReadingSubject subject = session.getSubjectId() == null
                ? null
                : subjectRepository.findByIdAndUserId(session.getSubjectId(), userId).orElse(null);
        Inquiry inquiry = outcome.inquiry();
        return new SettlementResponse(
                toSessionSummary(session, subject, inquiry),
                inquiry == null ? null : toInquiryDetail(inquiry),
                outcome.digestCard());
    }

    private SubjectSummary toSubjectSummary(ReadingSubject subject) {
        List<Inquiry> inquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(subject.getId());
        long activeInsights = inquiries.isEmpty()
                ? 0L
                : insightRepository.countByInquiryIdInAndStatus(
                        inquiries.stream().map(Inquiry::getId).toList(), "active");
        long sessionCount = sessionRepository.countBySubjectId(subject.getId());
        return new SubjectSummary(
                subject.getId(),
                subject.getType(),
                subject.getTitle(),
                subject.getAuthor(),
                jsonCodec.readStringList(subject.getTagsJson()),
                subject.getSummary(),
                subject.getStatus(),
                inquiries.size(),
                activeInsights,
                sessionCount,
                subject.getUpdatedAt());
    }

    private InquiryDetail toInquiryDetail(Inquiry inquiry) {
        List<InsightItem> insights = insightRepository
                .findByInquiryIdOrderByCreatedAtDescIdDesc(inquiry.getId())
                .stream()
                .map(insight -> new InsightItem(
                        insight.getId(),
                        insight.getInquiryId(),
                        insight.getSourceSessionId(),
                        insight.getContent(),
                        insight.getStatus(),
                        insight.getSupersededBy(),
                        insight.getSupersededReason(),
                        insight.getCreatedAt()))
                .toList();
        return new InquiryDetail(
                inquiry.getId(),
                inquiry.getSubjectId(),
                inquiry.getTitle(),
                inquiry.getAuthorThesis(),
                inquiry.getReaderStance(),
                jsonCodec.readStringList(inquiry.getOpenQuestionsJson()),
                insights,
                inquiry.getUpdatedAt());
    }

    private SessionSummary toSessionSummary(DialogueSession session, ReadingSubject subject, Inquiry inquiry) {
        String bindingStatus = session.getBindingStatus() == null || session.getBindingStatus().isBlank()
                ? (session.getSubjectId() != null ? "bound" : "pending")
                : session.getBindingStatus();
        String subjectTitle = subject != null
                ? subject.getTitle()
                : ("chitchat".equals(bindingStatus) ? "闲聊记录" : "自由漫谈");
        return new SessionSummary(
                session.getId(),
                session.getSubjectId(),
                subjectTitle,
                session.getInquiryId(),
                inquiry == null ? null : inquiry.getTitle(),
                session.getStatus(),
                bindingStatus,
                messageRepository.countBySessionIdAndRole(session.getId(), "user"),
                messageRepository.countBySessionId(session.getId()),
                session.getLastMessageAt(),
                jsonCodec.readDigestCard(session.getDigestCardJson()));
    }

    private static MessageItem toMessageItem(DialogueMessage message) {
        return new MessageItem(
                message.getId(),
                message.getSessionId(),
                message.getRole(),
                message.getContent(),
                message.getCreatedAt());
    }

    private static String normalizeSubjectType(String type) {
        return "theme".equalsIgnoreCase(type) ? "theme" : "book";
    }

    private static String normalizeSubjectStatus(String status) {
        if ("finished".equalsIgnoreCase(status)) {
            return "finished";
        }
        if ("archived".equalsIgnoreCase(status)) {
            return "archived";
        }
        return "reading";
    }
}
