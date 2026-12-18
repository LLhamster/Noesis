package com.example.httpreading.modules.harness.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.context.SecurityContextHolder;

import com.example.httpreading.api.HarnessController;
import com.example.httpreading.common.web.BusinessException;
import com.example.httpreading.modules.harness.domain.DialogueMessage;
import com.example.httpreading.modules.harness.domain.DialogueSession;
import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.Insight;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.domain.SubjectEvolutionProposal;
import com.example.httpreading.modules.harness.dto.HarnessDtos.CognitiveSnapshot;
import com.example.httpreading.modules.harness.repository.DialogueMessageRepository;
import com.example.httpreading.modules.harness.repository.DialogueSessionRepository;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.InsightRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;
import com.example.httpreading.modules.harness.repository.SubjectEvolutionProposalRepository;
import com.example.httpreading.service.ModelClient;
import com.example.httpreading.service.UserService;
import com.fasterxml.jackson.databind.ObjectMapper;

class HarnessServiceTest {
    private static final Clock FIXED_CLOCK = Clock.fixed(Instant.parse("2026-12-17T12:00:00Z"), ZoneOffset.UTC);

    private ReadingSubjectRepository subjectRepository;
    private InquiryRepository inquiryRepository;
    private DialogueSessionRepository sessionRepository;
    private DialogueMessageRepository messageRepository;
    private InsightRepository insightRepository;
    private SubjectEvolutionProposalRepository proposalRepository;
    private ModelClient modelClient;
    private HarnessJsonCodec jsonCodec;
    private HarnessContextAssembler contextAssembler;
    private HarnessRouterService routerService;
    private HarnessSessionClassifierService classifierService;
    private HarnessSubjectEvolutionService evolutionService;
    private HarnessSettlementService settlementService;
    private HarnessDialogueService dialogueService;

    @BeforeEach
    void setUp() {
        subjectRepository = mock(ReadingSubjectRepository.class);
        inquiryRepository = mock(InquiryRepository.class);
        sessionRepository = mock(DialogueSessionRepository.class);
        messageRepository = mock(DialogueMessageRepository.class);
        insightRepository = mock(InsightRepository.class);
        proposalRepository = mock(SubjectEvolutionProposalRepository.class);
        modelClient = mock(ModelClient.class);

        ObjectMapper objectMapper = new ObjectMapper();
        objectMapper.findAndRegisterModules();
        jsonCodec = new HarnessJsonCodec(objectMapper);
        contextAssembler = new HarnessContextAssembler(insightRepository, jsonCodec);
        routerService = new HarnessRouterService(
                subjectRepository, inquiryRepository, sessionRepository, FIXED_CLOCK);
        classifierService = new HarnessSessionClassifierService(
                subjectRepository,
                inquiryRepository,
                sessionRepository,
                messageRepository,
                jsonCodec,
                modelClient,
                FIXED_CLOCK,
                5);
        evolutionService = new HarnessSubjectEvolutionService(
                subjectRepository,
                inquiryRepository,
                insightRepository,
                sessionRepository,
                proposalRepository,
                jsonCodec,
                modelClient,
                FIXED_CLOCK);
        settlementService = new HarnessSettlementService(
                sessionRepository,
                messageRepository,
                subjectRepository,
                inquiryRepository,
                insightRepository,
                jsonCodec,
                classifierService,
                null,
                modelClient,
                null,
                FIXED_CLOCK,
                20L);
        dialogueService = new HarnessDialogueService(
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
                FIXED_CLOCK);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void entryB_startsUnboundPendingSessionWithoutPrematureSubjectCreation() {
        when(sessionRepository.save(any(DialogueSession.class))).thenAnswer(inv -> {
            DialogueSession s = inv.getArgument(0);
            s.setId(77L);
            return s;
        });

        HarnessRouterService.RouteResolution resolution = routerService.resolve(
                1L, "刚读完《置身事内》，想随便聊聊", null, null, null);

        assertNull(resolution.subject());
        assertNull(resolution.inquiry());
        assertEquals(77L, resolution.session().getId());
        assertEquals("pending", resolution.session().getBindingStatus());
        verify(subjectRepository, never()).save(any());
    }

    @Test
    void classifier_skipsBeforeFiveUserTurns() {
        DialogueSession session = new DialogueSession();
        session.setId(10L);
        session.setUserId(1L);
        session.setBindingStatus("pending");

        when(messageRepository.countBySessionIdAndRole(10L, "user")).thenReturn(4L);

        HarnessSessionClassifierService.ClassificationResult result =
                classifierService.classifyIfEligible(session, false);

        assertFalse(result.attempted());
        assertEquals("SKIPPED", result.decision());
        verify(modelClient, never()).chat(anyString(), any());
    }

    @Test
    void classifier_mergesIntoExistingSubjectAtFiveTurns() {
        DialogueSession session = new DialogueSession();
        session.setId(10L);
        session.setUserId(1L);
        session.setBindingStatus("pending");

        ReadingSubject existingSubject = new ReadingSubject();
        existingSubject.setId(50L);
        existingSubject.setUserId(1L);
        existingSubject.setType("book");
        existingSubject.setTitle("置身事内");

        Inquiry existingInquiry = new Inquiry();
        existingInquiry.setId(60L);
        existingInquiry.setUserId(1L);
        existingInquiry.setSubjectId(50L);
        existingInquiry.setTitle("土地财政与地方债");

        DialogueMessage msg = new DialogueMessage();
        msg.setSessionId(10L);
        msg.setRole("user");
        msg.setContent("我们聊了五轮地方政府融资平台和土地财政");

        when(messageRepository.countBySessionIdAndRole(10L, "user")).thenReturn(5L);
        when(messageRepository.findBySessionIdOrderByIdAsc(10L)).thenReturn(List.of(msg));
        when(subjectRepository.findByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(List.of(existingSubject));
        when(inquiryRepository.findByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(List.of(existingInquiry));
        when(subjectRepository.findByIdAndUserId(50L, 1L)).thenReturn(Optional.of(existingSubject));
        when(inquiryRepository.findByIdAndUserId(60L, 1L)).thenReturn(Optional.of(existingInquiry));
        when(sessionRepository.save(any(DialogueSession.class))).thenAnswer(inv -> inv.getArgument(0));
        when(subjectRepository.save(any(ReadingSubject.class))).thenAnswer(inv -> inv.getArgument(0));

        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "decision": "MERGE",
                  "reason": "完整对话均围绕《置身事内》地方债展开",
                  "merge_subject_id": 50,
                  "merge_inquiry_id": 60
                }
                """);

        HarnessSessionClassifierService.ClassificationResult result =
                classifierService.classifyIfEligible(session, false);

        assertTrue(result.attempted());
        assertEquals("MERGE", result.decision());
        assertEquals(50L, session.getSubjectId());
        assertEquals(60L, session.getInquiryId());
        assertEquals("bound", session.getBindingStatus());
        assertEquals(5, session.getLastClassifiedTurn());
    }

    @Test
    void classifier_marksChitchatAndReevaluatesAtTenTurns() {
        DialogueSession session = new DialogueSession();
        session.setId(11L);
        session.setUserId(1L);
        session.setBindingStatus("pending");

        DialogueMessage msg = new DialogueMessage();
        msg.setSessionId(11L);
        msg.setRole("user");
        msg.setContent("今天天气不错，中午吃什么好呢");

        when(messageRepository.countBySessionIdAndRole(11L, "user")).thenReturn(5L);
        when(messageRepository.findBySessionIdOrderByIdAsc(11L)).thenReturn(List.of(msg));
        when(subjectRepository.findByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(List.of());
        when(inquiryRepository.findByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(List.of());
        when(sessionRepository.save(any(DialogueSession.class))).thenAnswer(inv -> inv.getArgument(0));
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "decision": "CHITCHAT",
                  "reason": "日常寒暄，无稳定阅读或思考主题"
                }
                """);

        HarnessSessionClassifierService.ClassificationResult turn5 =
                classifierService.classifyIfEligible(session, false);
        assertEquals("CHITCHAT", turn5.decision());
        assertNull(session.getSubjectId());
        assertEquals("chitchat", session.getBindingStatus());
        assertEquals(5, session.getLastClassifiedTurn());

        // Turn 7 should skip (only +2 turns since turn 5)
        when(messageRepository.countBySessionIdAndRole(11L, "user")).thenReturn(7L);
        HarnessSessionClassifierService.ClassificationResult turn7 =
                classifierService.classifyIfEligible(session, false);
        assertFalse(turn7.attempted());
        assertEquals("SKIPPED", turn7.decision());

        // Turn 10 should re-evaluate and can upgrade to NEW_SUBJECT
        when(messageRepository.countBySessionIdAndRole(11L, "user")).thenReturn(10L);
        when(subjectRepository.save(any(ReadingSubject.class))).thenAnswer(inv -> {
            ReadingSubject s = inv.getArgument(0);
            s.setId(88L);
            return s;
        });
        when(inquiryRepository.save(any(Inquiry.class))).thenAnswer(inv -> {
            Inquiry i = inv.getArgument(0);
            i.setId(89L);
            return i;
        });
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "decision": "NEW_SUBJECT",
                  "reason": "后半段聚焦到拖延症与自我控制机制",
                  "new_subject_type": "theme",
                  "new_subject_title": "拖延症与情绪调节",
                  "new_subject_tags": ["心理学", "自律"],
                  "new_inquiry_title": "拖延是时间管理问题还是情绪回避？"
                }
                """);

        HarnessSessionClassifierService.ClassificationResult turn10 =
                classifierService.classifyIfEligible(session, false);
        assertEquals("NEW_SUBJECT", turn10.decision());
        assertEquals(88L, session.getSubjectId());
        assertEquals("bound", session.getBindingStatus());
    }

    @Test
    void settlement_closesShortOrChitchatUnboundSessionLightlyWithoutDigestOrSubject() {
        DialogueSession casualSession = new DialogueSession();
        casualSession.setId(95L);
        casualSession.setUserId(1L);
        casualSession.setSubjectId(null);
        casualSession.setStatus("active");
        casualSession.setBindingStatus("pending");
        casualSession.setLastMessageAt(LocalDateTime.now(FIXED_CLOCK).minusMinutes(25));

        DialogueMessage msg = new DialogueMessage();
        msg.setId(1L);
        msg.setSessionId(95L);
        msg.setRole("user");
        msg.setContent("随便打个招呼");

        when(sessionRepository.findByStatusAndLastMessageAtLessThanEqualOrderByLastMessageAtAsc(
                eq("active"), any())).thenReturn(List.of(casualSession));
        when(sessionRepository.compareAndUpdateStatus(eq(95L), eq("active"), eq("settling"), any())).thenReturn(1);
        when(sessionRepository.findByIdAndUserId(95L, 1L)).thenReturn(Optional.of(casualSession));
        when(messageRepository.findBySessionIdOrderByIdAsc(95L)).thenReturn(List.of(msg));
        when(messageRepository.countBySessionIdAndRole(95L, "user")).thenReturn(1L);
        when(sessionRepository.save(any(DialogueSession.class))).thenAnswer(inv -> inv.getArgument(0));

        int settled = settlementService.settleDueSessions();

        assertEquals(1, settled);
        assertEquals("closed", casualSession.getStatus());
        assertEquals("chitchat", casualSession.getBindingStatus());
        assertNull(casualSession.getSubjectId());
        assertNull(casualSession.getDigestCardJson());
        verify(modelClient, never()).chat(anyString(), any());
        verify(subjectRepository, never()).save(any());
        verify(insightRepository, never()).save(any());
    }

    @Test
    void settlement_boundSessionPersistsNewInsightsSupersedesOldAndCloses() {
        DialogueSession dueSession = new DialogueSession();
        dueSession.setId(90L);
        dueSession.setUserId(1L);
        dueSession.setSubjectId(10L);
        dueSession.setInquiryId(20L);
        dueSession.setStatus("active");
        dueSession.setBindingStatus("bound");
        dueSession.setLastMessageAt(LocalDateTime.now(FIXED_CLOCK).minusMinutes(25));

        ReadingSubject subject = new ReadingSubject();
        subject.setId(10L);
        subject.setUserId(1L);
        subject.setType("book");
        subject.setTitle("置身事内");

        Inquiry inquiry = new Inquiry();
        inquiry.setId(20L);
        inquiry.setUserId(1L);
        inquiry.setSubjectId(10L);
        inquiry.setTitle("地方债与激励");
        inquiry.setReaderStance("旧立场");

        Insight existingInsight = new Insight();
        existingInsight.setId(301L);
        existingInsight.setUserId(1L);
        existingInsight.setInquiryId(20L);
        existingInsight.setContent("地方政府招商引资纯属道德失范");
        existingInsight.setStatus("active");

        DialogueMessage msg1 = new DialogueMessage();
        msg1.setId(1L);
        msg1.setSessionId(90L);
        msg1.setRole("user");
        msg1.setContent("我开始觉得要从制度激励看问题，而不是单纯道德指责。");
        DialogueMessage msg2 = new DialogueMessage();
        msg2.setId(2L);
        msg2.setSessionId(90L);
        msg2.setRole("assistant");
        msg2.setContent("那下一步你会怎么看债务风险的承担主体？");

        when(sessionRepository.findByStatusAndLastMessageAtLessThanEqualOrderByLastMessageAtAsc(
                eq("active"), any())).thenReturn(List.of(dueSession));
        when(sessionRepository.compareAndUpdateStatus(eq(90L), eq("active"), eq("settling"), any())).thenReturn(1);
        when(sessionRepository.findByIdAndUserId(90L, 1L)).thenReturn(Optional.of(dueSession));
        when(messageRepository.findBySessionIdOrderByIdAsc(90L)).thenReturn(List.of(msg1, msg2));
        when(subjectRepository.findByIdAndUserId(10L, 1L)).thenReturn(Optional.of(subject));
        when(inquiryRepository.findByIdAndUserId(20L, 1L)).thenReturn(Optional.of(inquiry));
        when(insightRepository.findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(20L, "active"))
                .thenReturn(List.of(existingInsight));

        AtomicLong insightIdSeq = new AtomicLong(400L);
        List<Insight> savedInsights = new ArrayList<>();
        when(insightRepository.save(any(Insight.class))).thenAnswer(inv -> {
            Insight ins = inv.getArgument(0);
            if (ins.getId() == null) ins.setId(insightIdSeq.incrementAndGet());
            savedInsights.add(ins);
            return ins;
        });
        when(inquiryRepository.save(any(Inquiry.class))).thenAnswer(inv -> inv.getArgument(0));
        when(sessionRepository.save(any(DialogueSession.class))).thenAnswer(inv -> inv.getArgument(0));

        String llmJson = """
                ```json
                {
                  "updated_reader_stance": "从制度激励与预算约束角度理解地方招商行为",
                  "new_insights": ["财政分权结构比个人道德更能解释地方政府投资冲动"],
                  "superseded_insights": [
                    {
                      "old_concept": "地方政府招商引资纯属道德失范",
                      "reason": "意识到制度激励与考核约束才是根源"
                    }
                  ],
                  "new_open_questions": ["债务风险最终由谁买单？"],
                  "digest_card_markdown": "### 思想札记\\n- 核心洞见：看制度而非只看道德"
                }
                ```
                """;
        when(modelClient.chat(anyString(), any())).thenReturn(llmJson);

        int settled = settlementService.settleDueSessions();

        assertEquals(1, settled);
        assertEquals("closed", dueSession.getStatus());
        assertNotNull(dueSession.getDigestCardJson());
        assertEquals("从制度激励与预算约束角度理解地方招商行为", inquiry.getReaderStance());
        assertEquals("superseded", existingInsight.getStatus());
        assertEquals(401L, existingInsight.getSupersededBy());
        assertEquals("意识到制度激励与考核约束才是根源", existingInsight.getSupersededReason());
        assertTrue(savedInsights.stream().anyMatch(i -> "active".equals(i.getStatus())
                && i.getContent().contains("财政分权结构")));
    }

    @Test
    void controller_forbidsNonAdminAccess() {
        UserService userService = mock(UserService.class);
        when(userService.isAdmin(anyLong())).thenReturn(false);
        HarnessController controller = new HarnessController(dialogueService, evolutionService, userService);

        BusinessException ex = assertThrows(BusinessException.class, () -> controller.overview(99L));
        assertTrue(ex.getMessage().contains("仅管理员"));
    }

    @Test
    void contextAssembler_handlesNullSubjectGracefully() {
        CognitiveSnapshot snapshot = contextAssembler.buildSnapshot(null, null);
        assertEquals("自由漫谈（未归类）", snapshot.subjectLabel());
        assertEquals("自由探索中", snapshot.inquiryTitle());
    }

    @Test
    void insightCompaction_mergesWhenExceedingTenAndPreservesExactMatches() {
        HarnessInsightCompactionService compactionService = new HarnessInsightCompactionService(
                inquiryRepository, subjectRepository, insightRepository, modelClient, null, FIXED_CLOCK, 10);

        ReadingSubject subject = new ReadingSubject();
        subject.setId(10L);
        subject.setUserId(1L);
        subject.setType("book");
        subject.setTitle("置身事内");

        Inquiry inquiry = new Inquiry();
        inquiry.setId(20L);
        inquiry.setUserId(1L);
        inquiry.setSubjectId(10L);
        inquiry.setTitle("地方债与财政激励");
        inquiry.setReaderStance("从制度约束看地方行为");

        List<Insight> active = new ArrayList<>();
        for (long i = 1; i <= 12; i++) {
            Insight ins = new Insight();
            ins.setId(i);
            ins.setUserId(1L);
            ins.setInquiryId(20L);
            ins.setContent("有效见解 " + i);
            ins.setStatus("active");
            active.add(ins);
        }

        when(insightRepository.findInquiryIdsExceedingActiveLimit(10L)).thenReturn(List.of(20L));
        when(insightRepository.findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(20L, "active"))
                .thenReturn(active);
        when(inquiryRepository.findById(20L)).thenReturn(Optional.of(inquiry));
        when(subjectRepository.findById(10L)).thenReturn(Optional.of(subject));

        AtomicLong newIdSeq = new AtomicLong(500L);
        when(insightRepository.save(any(Insight.class))).thenAnswer(inv -> {
            Insight ins = inv.getArgument(0);
            if (ins.getId() == null) ins.setId(newIdSeq.incrementAndGet());
            return ins;
        });
        when(inquiryRepository.save(any(Inquiry.class))).thenAnswer(inv -> inv.getArgument(0));

        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "compacted_insights": [
                    {
                      "content": "有效见解 1",
                      "merged_source_ids": [1],
                      "merge_reason": "原样保留"
                    },
                    {
                      "content": "合并精炼后的核心财政见解",
                      "merged_source_ids": [2, 3, 4],
                      "merge_reason": "去重合并相似的财政激励论述"
                    }
                  ]
                }
                """);

        int compacted = compactionService.compactAllExceedingInquiries();

        assertEquals(1, compacted);
        assertEquals("active", active.get(0).getStatus());
        assertEquals("superseded", active.get(1).getStatus());
        assertEquals(501L, active.get(1).getSupersededBy());
        assertTrue(active.get(1).getSupersededReason().contains("去重合并相似的财政激励论述"));
        assertEquals("superseded", active.get(11).getStatus());
    }

    @Test
    void insightCompaction_skipsWhenAtOrBelowLimitAndSafeOnBadJson() {
        HarnessInsightCompactionService compactionService = new HarnessInsightCompactionService(
                inquiryRepository, subjectRepository, insightRepository, modelClient, null, FIXED_CLOCK, 10);

        List<Insight> ten = new ArrayList<>();
        for (long i = 1; i <= 10; i++) {
            Insight ins = new Insight();
            ins.setId(i);
            ins.setStatus("active");
            ten.add(ins);
        }
        when(insightRepository.findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(20L, "active")).thenReturn(ten);

        assertFalse(compactionService.compactInquiry(20L));
        verify(modelClient, never()).chat(anyString(), any());
    }

    @Test
    void evolution_refreshesSummaryAndAppliesMergeAndUpgradeTitleProposals() {
        ReadingSubject source = new ReadingSubject();
        source.setId(10L);
        source.setUserId(1L);
        source.setType("theme");
        source.setTitle("为什么总想刷手机");
        source.setTagsJson("[\"手机\"]");
        source.setSummary("");

        ReadingSubject target = new ReadingSubject();
        target.setId(20L);
        target.setUserId(1L);
        target.setType("theme");
        target.setTitle("拖延与情绪调节");
        target.setTagsJson("[\"拖延\"]");

        Inquiry inq = new Inquiry();
        inq.setId(100L);
        inq.setUserId(1L);
        inq.setSubjectId(10L);
        inq.setTitle("多巴胺回路与注意力分散");
        inq.setReaderStance("刷手机本质是逃避高认知阻力");

        DialogueSession sess = new DialogueSession();
        sess.setId(200L);
        sess.setUserId(1L);
        sess.setSubjectId(10L);
        sess.setInquiryId(100L);

        when(subjectRepository.findById(10L)).thenReturn(Optional.of(source));
        when(inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(10L)).thenReturn(List.of(inq));
        when(insightRepository.findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(100L, "active"))
                .thenReturn(List.of());
        when(subjectRepository.save(any(ReadingSubject.class))).thenAnswer(inv -> inv.getArgument(0));
        when(modelClient.chat(anyString(), any())).thenReturn("读者正从情绪逃避与多巴胺回路切入理解刷手机习惯。");

        String summary = evolutionService.refreshSubjectSummary(10L);
        assertEquals("读者正从情绪逃避与多巴胺回路切入理解刷手机习惯。", summary);
        assertEquals(summary, source.getSummary());

        // Accept MERGE proposal
        SubjectEvolutionProposal mergeProposal = new SubjectEvolutionProposal();
        mergeProposal.setId(300L);
        mergeProposal.setUserId(1L);
        mergeProposal.setType("MERGE");
        mergeProposal.setStatus("pending");
        mergeProposal.setSourceSubjectId(10L);
        mergeProposal.setTargetSubjectId(20L);
        mergeProposal.setProposedTitle("注意力机制与情绪调节");
        mergeProposal.setReason("两个主题高度重叠");

        when(proposalRepository.findByIdAndUserId(300L, 1L)).thenReturn(Optional.of(mergeProposal));
        when(subjectRepository.findByIdAndUserId(10L, 1L)).thenReturn(Optional.of(source));
        when(subjectRepository.findByIdAndUserId(20L, 1L)).thenReturn(Optional.of(target));
        when(sessionRepository.findBySubjectIdOrderByLastMessageAtDesc(10L)).thenReturn(List.of(sess));
        when(proposalRepository.findByUserIdAndStatusAndSourceSubjectId(1L, "pending", 10L)).thenReturn(List.of());
        when(proposalRepository.findByUserIdAndStatusAndTargetSubjectId(1L, "pending", 10L)).thenReturn(List.of());
        when(inquiryRepository.save(any(Inquiry.class))).thenAnswer(inv -> inv.getArgument(0));
        when(sessionRepository.save(any(DialogueSession.class))).thenAnswer(inv -> inv.getArgument(0));
        when(proposalRepository.save(any(SubjectEvolutionProposal.class))).thenAnswer(inv -> inv.getArgument(0));

        evolutionService.acceptProposal(1L, 300L);

        assertEquals(20L, inq.getSubjectId());
        assertEquals(20L, sess.getSubjectId());
        assertEquals("注意力机制与情绪调节", target.getTitle());
        assertEquals("accepted", mergeProposal.getStatus());
        verify(subjectRepository).delete(source);
    }
}
