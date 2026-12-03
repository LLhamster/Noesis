package com.example.httpreading.modules.context.conversation;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import java.util.Optional;

import com.example.httpreading.common.web.BusinessException;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.dto.TurnFeedbackDtos.TurnFeedbackRequest;
import com.example.httpreading.dto.TurnFeedbackDtos.TurnFeedbackResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ReadingTurnFeedbackServiceTest {
    @Mock private ReadingConversationTurnRepository turnRepository;
    @Mock private ReadingConversationRepository conversationRepository;
    @Mock private ReadingTurnFeedbackRepository feedbackRepository;

    private ReadingTurnFeedbackService service;

    @BeforeEach
    void setUp() {
        service = new ReadingTurnFeedbackService(
            turnRepository, conversationRepository, feedbackRepository);
    }

    @Test
    void rejectsFeedbackFromDifferentUser() {
        ReadingConversationTurn turn = new ReadingConversationTurn();
        turn.id = 10L;
        turn.conversationId = "conv-1";
        turn.requestId = "req-1";

        ReadingConversation conv = new ReadingConversation();
        conv.id = "conv-1";
        conv.userId = 2L;
        conv.bookId = 5L;

        when(turnRepository.findByRequestId("req-1")).thenReturn(Optional.of(turn));
        when(conversationRepository.findById("conv-1")).thenReturn(Optional.of(conv));

        BusinessException ex = assertThrows(BusinessException.class, () ->
            service.recordFeedback(1L, "req-1", new TurnFeedbackRequest(
                null, null, null, 1200L, true, null, null, null, null)));
        assertEquals(ErrorCode.FORBIDDEN.getCode(), ex.getCode());
    }

    @Test
    void mergesDuplicateFeedbackMonotonicallyAndSanitizesStoppedStage() {
        ReadingConversationTurn turn = new ReadingConversationTurn();
        turn.id = 10L;
        turn.conversationId = "conv-1";
        turn.requestId = "req-1";

        ReadingConversation conv = new ReadingConversation();
        conv.id = "conv-1";
        conv.userId = 1L;
        conv.bookId = 5L;

        ReadingTurnFeedback existing = new ReadingTurnFeedback();
        existing.setRequestId("req-1");
        existing.setTurnId(10L);
        existing.setUserId(1L);
        existing.setBookId(5L);
        existing.setJumpedToQuote(true);
        existing.setAnswerDwellMs(5000L);

        when(turnRepository.findByRequestId("req-1")).thenReturn(Optional.of(turn));
        when(conversationRepository.findById("conv-1")).thenReturn(Optional.of(conv));
        when(feedbackRepository.findByRequestId("req-1")).thenReturn(Optional.of(existing));
        when(feedbackRepository.save(any(ReadingTurnFeedback.class)))
            .thenAnswer(inv -> inv.getArgument(0));

        TurnFeedbackResponse response = service.recordFeedback(1L, "req-1", new TurnFeedbackRequest(
            true, "UNKNOWN_STAGE", 42, 3000L, false, true, true, true, "req-2"));

        assertTrue(response.switchedQuickToDeep());
        assertNull(response.stoppedStage());
        assertEquals(42, response.stoppedAtCharCount());
        assertEquals(5000L, response.answerDwellMs());
        assertTrue(response.jumpedToQuote());
        assertTrue(response.copiedAnswer());
        assertTrue(response.savedToNote());
        assertTrue(response.resumedReadingAfterAnswer());
        assertEquals("req-2", response.followUpRequestId());
    }
}
