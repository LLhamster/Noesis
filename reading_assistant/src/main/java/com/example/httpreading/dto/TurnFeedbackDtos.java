package com.example.httpreading.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

public final class TurnFeedbackDtos {
    private TurnFeedbackDtos() {}

    public record TurnFeedbackRequest(
        Boolean switchedQuickToDeep,
        @Size(max = 32) String stoppedStage,
        @Min(0) Integer stoppedAtCharCount,
        @Min(0) Long answerDwellMs,
        Boolean jumpedToQuote,
        Boolean copiedAnswer,
        Boolean savedToNote,
        Boolean resumedReadingAfterAnswer,
        @Size(max = 36) String followUpRequestId
    ) {}

    public record TurnFeedbackResponse(
        String requestId,
        boolean switchedQuickToDeep,
        String stoppedStage,
        Integer stoppedAtCharCount,
        long answerDwellMs,
        boolean jumpedToQuote,
        boolean copiedAnswer,
        boolean savedToNote,
        boolean resumedReadingAfterAnswer,
        String followUpRequestId
    ) {}
}
