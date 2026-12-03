package com.example.httpreading.api;

import java.time.LocalDateTime;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.dto.ReadingGuidanceDtos.HighlightReviewResponse;
import com.example.httpreading.dto.ReadingGuidanceDtos.ResumeProbeResponse;
import com.example.httpreading.service.ReadingGuidanceService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/user/books/{bookId}/guidance")
public class ReadingGuidanceController {
    private final ReadingGuidanceService guidanceService;

    public ReadingGuidanceController(ReadingGuidanceService guidanceService) {
        this.guidanceService = guidanceService;
    }

    @GetMapping("/resume-probe")
    public CommonResponse<ResumeProbeResponse> probeResume(
            @PathVariable Long bookId, HttpServletRequest request) {
        return CommonResponse.success(
            guidanceService.probeResume(currentUserId(request), bookId, LocalDateTime.now()));
    }

    @GetMapping("/highlight-review")
    public CommonResponse<HighlightReviewResponse> highlightReview(
            @PathVariable Long bookId, HttpServletRequest request) {
        return CommonResponse.success(
            guidanceService.buildHighlightReview(currentUserId(request), bookId));
    }

    private static Long currentUserId(HttpServletRequest request) {
        if (request.getAttribute(JwtAuthFilter.ATTR_USER_ID) instanceof Long id) {
            return id;
        }
        throw ErrorCode.UNAUTHORIZED.toException();
    }
}
