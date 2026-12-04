package com.example.httpreading.service;

import java.util.List;
import java.util.Map;

import com.example.httpreading.modules.context.manager.ContextManager;
import com.example.httpreading.modules.context.model.Context;
import com.example.httpreading.dto.AiChatRequest;
import com.example.httpreading.dto.AiChatResponse;
import com.example.httpreading.modules.evolution.EvolutionExecutionOptions;
import com.example.httpreading.modules.mcp.ExternalMcpAgentService;
import com.example.httpreading.modules.cognition.messaging.LearningEventPublisher;
import com.example.httpreading.service.RagService.RagAnswer;
import com.example.httpreading.service.ai.ChatPlan;
import com.example.httpreading.service.ai.ChatStream;
import com.example.httpreading.service.ai.CitedSourceExtractor;
import com.example.httpreading.service.ai.AiChatExecutionResult;
import com.example.httpreading.service.ai.CollectedEvidence;
import com.example.httpreading.service.ai.EvidenceAggregator;
import com.example.httpreading.service.ai.FinalAnswerService;
import com.example.httpreading.service.ai.McpToolOrchestrator;
import com.example.httpreading.service.ai.MemoryWriter;
import com.example.httpreading.service.ai.PlannerService;
import com.example.httpreading.service.ai.ToolExecutionResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class AiChatService {
    private static final Logger logger = LoggerFactory.getLogger(AiChatService.class);

    private final RagService ragService;
    private final ContextManager contextManager;
    private final ExternalMcpAgentService externalMcpAgentService;
    private final PlannerService plannerService;
    private final McpToolOrchestrator mcpToolOrchestrator;
    private final EvidenceAggregator evidenceAggregator;
    private final FinalAnswerService finalAnswerService;
    private final MemoryWriter memoryWriter;
    private final LearningEventPublisher learningEventPublisher;

    public AiChatService(RagService ragService,
                         ContextManager contextManager,
                         ExternalMcpAgentService externalMcpAgentService,
                         PlannerService plannerService,
                         McpToolOrchestrator mcpToolOrchestrator,
                         EvidenceAggregator evidenceAggregator,
                         FinalAnswerService finalAnswerService,
                         MemoryWriter memoryWriter,
                         LearningEventPublisher learningEventPublisher) {
        this.ragService = ragService;
        this.contextManager = contextManager;
        this.externalMcpAgentService = externalMcpAgentService;
        this.plannerService = plannerService;
        this.mcpToolOrchestrator = mcpToolOrchestrator;
        this.evidenceAggregator = evidenceAggregator;
        this.finalAnswerService = finalAnswerService;
        this.memoryWriter = memoryWriter;
        this.learningEventPublisher = learningEventPublisher;
    }

    public AiChatResponse chat(AiChatRequest request) {
        return execute(request, EvolutionExecutionOptions.production()).response();
    }

    public AiChatResponse streamChat(AiChatRequest request, ChatStream stream) {
        return execute(request, EvolutionExecutionOptions.production(), stream).response();
    }

    public AiChatExecutionResult execute(AiChatRequest request, EvolutionExecutionOptions executionOptions) {
        return execute(request, executionOptions, null);
    }

    private AiChatExecutionResult execute(AiChatRequest request, EvolutionExecutionOptions executionOptions,
                                          ChatStream stream) {
        EvolutionExecutionOptions options = executionOptions == null
            ? EvolutionExecutionOptions.production()
            : executionOptions;
        String userId = request.resolvedUserId();
        String sessionId = request.resolvedSessionId();
        Context context = contextManager.getOrCreateContext(userId, sessionId);
        Integer contextId = context.getContextId();

        if (!options.evalMode()) {
            contextManager.putVariable(contextId, "bookId", request.getBookId(), "request", 0.9d);
            contextManager.putVariable(contextId, "chapterIndex", request.getChapterIndex(), "request", 0.8d);
            contextManager.putVariable(contextId, "lastQuestion", request.getQuestion(), "user", 1.0d);
        }

        if (stream != null) stream.stage("planning");
        ChatPlan plan;
        if (stream != null) {
            plan = plannerService.plan(request, options.promptOverride(), stream);
        } else {
            plan = options.evalMode()
                ? plannerService.plan(request, options.promptOverride())
                : plannerService.plan(request);
        }
        if (stream != null) stream.stage("gathering");
        ToolExecutionResult toolExecution = request.hasConfirmationId()
            ? mcpToolOrchestrator.resume(request, plan)
            : executeFreshPlan(request, plan, options);

        if (stream != null) stream.checkActive();
        if (toolExecution.needsConfirmation()) {
            if (!options.evalMode() && request.getConversationId() == null) {
                contextManager.appendSnapshot(contextId, userId, "user", request.getQuestion(), requestMetadata(request));
                contextManager.appendSnapshot(contextId, userId, "assistant", toolExecution.guidance(), Map.of(
                    "type", "mcp_confirmation"));
            }
            AiChatResponse response = new AiChatResponse(toolExecution.guidance(), java.util.List.of());
            response.setStatus("needs_confirmation");
            response.setInteraction(toolExecution.interaction());
            response.setContextId(contextId);
            response.setSessionId(sessionId);
            response.setMemoryRefs(java.util.List.of());
            response.setExternalMcpRefs(toolExecution.results().stream()
                .map(com.example.httpreading.modules.mcp.ExternalMcpCallResult::ref)
                .toList());
            response.setExternalMcpPlanRefs(toolExecution.planRefs());
            return new AiChatExecutionResult(response, plan);
        }

        CollectedEvidence evidence = evidenceAggregator.aggregate(request, plan, toolExecution);
        String answer;
        try {
            if (stream != null) {
                stream.stage("answering");
                answer = finalAnswerService.streamAnswer(request, plan, evidence, stream);
            } else {
                answer = options.evalMode()
                    ? finalAnswerService.answer(request, plan, evidence, options.promptOverride())
                    : finalAnswerService.answer(request, plan, evidence);
            }
        } catch (ModelClientException exception) {
            logger.warn("最终回答模型调用失败，返回 model_unavailable。statusCode={}, retryable={}, evidenceCount={}",
                exception.statusCode(), exception.retryable(), evidence.items().size());
            String unavailableAnswer = modelUnavailableAnswer(exception, evidence);
            if (!options.evalMode() && request.getConversationId() == null) {
                contextManager.appendSnapshot(contextId, userId, "user", request.getQuestion(), requestMetadata(request));
                contextManager.appendSnapshot(contextId, userId, "assistant", unavailableAnswer, Map.of(
                    "type", "model_unavailable",
                    "sourceCount", evidence.sources().size(),
                    "planMode", plan.executionMode().name()));
            }

            AiChatResponse response = new AiChatResponse(unavailableAnswer, evidence.sources());
            response.setContextId(contextId);
            response.setSessionId(sessionId);
            response.setMemoryRefs(evidence.memoryRefs());
            response.setExternalMcpRefs(evidence.externalMcpRefs());
            response.setExternalMcpPlanRefs(evidence.externalMcpPlanRefs());
            response.setStatus("model_unavailable");
            return new AiChatExecutionResult(response, plan);
        }
        if (stream != null) stream.checkActive();
        logger.info("AI Plan-and-Execute answer generated. planMode={}, evidenceCount={}",
            plan.executionMode(), evidence.items().size());

        if (!options.evalMode() && request.getConversationId() == null) {
            contextManager.appendSnapshot(contextId, userId, "user", request.getQuestion(), requestMetadata(request));
            contextManager.appendSnapshot(contextId, userId, "assistant", answer, Map.of(
                "sourceCount", evidence.sources().size(),
                "memoryCount", evidence.memoryRefs().size(),
                "planMode", plan.executionMode().name()));
        }
        if (!options.disableMemoryWrite()) {
            memoryWriter.write(request, plan, evidence, answer);
        }
        if (!options.evalMode()) {
            learningEventPublisher.publishAfterAnswer(request, contextId);
        }

        boolean hasSelection = request.getSelectedText() != null && !request.getSelectedText().isBlank();
        CitedSourceExtractor.ExtractionResult extracted =
            CitedSourceExtractor.extract(answer, evidence.items(), hasSelection);
        String finalAnswerText = extracted.cleanedAnswer();
        List<String> finalSources = !evidence.items().isEmpty()
            ? extracted.citedSources()
            : evidence.sources();

        AiChatResponse response = new AiChatResponse(finalAnswerText, finalSources);
        response.setContextId(contextId);
        response.setSessionId(sessionId);
        response.setMemoryRefs(evidence.memoryRefs());
        response.setExternalMcpRefs(evidence.externalMcpRefs());
        response.setExternalMcpPlanRefs(evidence.externalMcpPlanRefs());
        response.setStatus("completed");
        return new AiChatExecutionResult(response, plan);
    }

    public RagAnswer getAnswer(Long bookId, Integer chapterIndex, String question) {
        return ragService.answer(bookId, chapterIndex, question, 3, null);
    }

    private ToolExecutionResult executeFreshPlan(AiChatRequest request,
                                                 ChatPlan plan,
                                                 EvolutionExecutionOptions options) {
        if (!options.evalMode()) {
            externalMcpAgentService.cancelPending(request);
        }
        return mcpToolOrchestrator.execute(request, plan);
    }

    private Map<String, Object> requestMetadata(AiChatRequest request) {
        return Map.of(
            "bookId", request.getBookId(),
            "chapterIndex", request.getChapterIndex());
    }

    private String modelUnavailableAnswer(ModelClientException exception, CollectedEvidence evidence) {
        if (exception.statusCode() == 429) {
            return "模型服务当前繁忙，本轮已完成资料收集，但最终回答生成失败。请稍后重试。";
        }
        if (evidence != null && !evidence.items().isEmpty()) {
            return "模型服务暂时不可用，本轮已完成资料收集，但最终回答生成失败。请稍后重试。";
        }
        return "模型服务暂时不可用，当前无法生成回答。请稍后重试。";
    }
}
