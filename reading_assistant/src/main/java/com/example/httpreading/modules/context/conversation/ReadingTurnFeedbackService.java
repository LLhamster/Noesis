package com.example.httpreading.modules.context.conversation;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.dto.TurnFeedbackDtos.TurnFeedbackRequest;
import com.example.httpreading.dto.TurnFeedbackDtos.TurnFeedbackResponse;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReadingTurnFeedbackService {
    private final ReadingConversationTurnRepository turnRepository;
    private final ReadingConversationRepository conversationRepository;
    private final ReadingTurnFeedbackRepository feedbackRepository;

    public ReadingTurnFeedbackService(
            ReadingConversationTurnRepository turnRepository,
            ReadingConversationRepository conversationRepository,
            ReadingTurnFeedbackRepository feedbackRepository) {
        this.turnRepository = turnRepository;
        this.conversationRepository = conversationRepository;
        this.feedbackRepository = feedbackRepository;
    }

    @Transactional
    public TurnFeedbackResponse recordFeedback(
            Long userId, String rawRequestId, TurnFeedbackRequest request) {
        String requestId = rawRequestId == null ? "" : rawRequestId.trim();
        if (requestId.isEmpty()) {
            throw ErrorCode.BAD_REQUEST.toException("requestId 不能为空");
        }

        ReadingConversationTurn turn = turnRepository.findByRequestId(requestId)
            .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("问答轮次不存在"));
        ReadingConversation conversation = conversationRepository.findById(turn.conversationId)
            .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("会话不存在"));
        if (!userId.equals(conversation.userId)) {
            throw ErrorCode.FORBIDDEN.toException("无权提交该问答轮次的反馈");
        }

        ReadingTurnFeedback feedback = feedbackRepository.findByRequestId(requestId)
            .orElseGet(() -> {
                ReadingTurnFeedback created = new ReadingTurnFeedback();
                created.setRequestId(requestId);
                created.setTurnId(turn.id);
                created.setUserId(userId);
                created.setBookId(conversation.bookId);
                return created;
            });

        mergeMonotonically(feedback, request);
        ReadingTurnFeedback saved = feedbackRepository.save(feedback);
        return toResponse(saved);
    }

    private static void mergeMonotonically(
            ReadingTurnFeedback target, TurnFeedbackRequest incoming) {
        if (incoming == null) {
            return;
        }
        if (Boolean.TRUE.equals(incoming.switchedQuickToDeep())) {
            target.setSwitchedQuickToDeep(true);
        }
        String normalizedStage = normalizeStoppedStage(incoming.stoppedStage());
        if (normalizedStage != null) {
            target.setStoppedStage(normalizedStage);
        }
        if (incoming.stoppedAtCharCount() != null) {
            target.setStoppedAtCharCount(Math.max(0, incoming.stoppedAtCharCount()));
        }
        if (incoming.answerDwellMs() != null) {
            target.setAnswerDwellMs(Math.max(target.getAnswerDwellMs(), Math.max(0L, incoming.answerDwellMs())));
        }
        if (Boolean.TRUE.equals(incoming.jumpedToQuote())) {
            target.setJumpedToQuote(true);
        }
        if (Boolean.TRUE.equals(incoming.copiedAnswer())) {
            target.setCopiedAnswer(true);
        }
        if (Boolean.TRUE.equals(incoming.savedToNote())) {
            target.setSavedToNote(true);
        }
        if (Boolean.TRUE.equals(incoming.resumedReadingAfterAnswer())) {
            target.setResumedReadingAfterAnswer(true);
        }
        if (incoming.followUpRequestId() != null && !incoming.followUpRequestId().isBlank()) {
            target.setFollowUpRequestId(incoming.followUpRequestId().trim());
        }
    }

    private static String normalizeStoppedStage(String rawStage) {
        if (rawStage == null || rawStage.isBlank()) {
            return null;
        }
        return switch (rawStage.trim().toLowerCase()) {
            case "planning", "gathering", "answering", "repairing" -> rawStage.trim().toLowerCase();
            default -> null;
        };
    }

    private static TurnFeedbackResponse toResponse(ReadingTurnFeedback entity) {
        return new TurnFeedbackResponse(
            entity.getRequestId(),
            entity.isSwitchedQuickToDeep(),
            entity.getStoppedStage(),
            entity.getStoppedAtCharCount(),
            entity.getAnswerDwellMs(),
            entity.isJumpedToQuote(),
            entity.isCopiedAnswer(),
            entity.isSavedToNote(),
            entity.isResumedReadingAfterAnswer(),
            entity.getFollowUpRequestId());
    }
}
