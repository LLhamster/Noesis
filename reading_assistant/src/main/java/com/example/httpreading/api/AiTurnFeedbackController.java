package com.example.httpreading.api;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.dto.TurnFeedbackDtos.TurnFeedbackRequest;
import com.example.httpreading.dto.TurnFeedbackDtos.TurnFeedbackResponse;
import com.example.httpreading.modules.context.conversation.ReadingTurnFeedbackService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/ai/chat/turns")
public class AiTurnFeedbackController {
    private final ReadingTurnFeedbackService feedbackService;

    public AiTurnFeedbackController(ReadingTurnFeedbackService feedbackService) {
        this.feedbackService = feedbackService;
    }

    @PostMapping("/{requestId}/feedback")
    public CommonResponse<TurnFeedbackResponse> recordFeedback(
            @PathVariable String requestId,
            @Valid @RequestBody TurnFeedbackRequest body,
            HttpServletRequest request) {
        Long userId = currentUserId(request);
        return CommonResponse.success(feedbackService.recordFeedback(userId, requestId, body));
    }

    private static Long currentUserId(HttpServletRequest request) {
        if (request.getAttribute(JwtAuthFilter.ATTR_USER_ID) instanceof Long id) {
            return id;
        }
        throw ErrorCode.UNAUTHORIZED.toException();
    }
}
