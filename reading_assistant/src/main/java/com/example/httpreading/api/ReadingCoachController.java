package com.example.httpreading.api;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.dto.ReadingCoachDtos.CoachInsightsResponse;
import com.example.httpreading.dto.ReadingCoachDtos.TrackingToggleRequest;
import com.example.httpreading.service.ReadingCoachService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/user/reading-coach")
public class ReadingCoachController {
    private final ReadingCoachService coachService;

    public ReadingCoachController(ReadingCoachService coachService) {
        this.coachService = coachService;
    }

    @GetMapping("/insights")
    public CommonResponse<CoachInsightsResponse> getInsights(HttpServletRequest request) {
        return CommonResponse.success(coachService.getInsights(currentUserId(request)));
    }

    @PutMapping("/tracking")
    public CommonResponse<CoachInsightsResponse> setTracking(
            @RequestBody TrackingToggleRequest body, HttpServletRequest request) {
        return CommonResponse.success(
            coachService.setTrackingEnabled(currentUserId(request), body != null && body.enabled()));
    }

    @DeleteMapping("/profile")
    public CommonResponse<Void> resetProfile(HttpServletRequest request) {
        coachService.resetBehaviorProfile(currentUserId(request));
        return CommonResponse.success(null);
    }

    private static Long currentUserId(HttpServletRequest request) {
        if (request.getAttribute(JwtAuthFilter.ATTR_USER_ID) instanceof Long id) {
            return id;
        }
        throw ErrorCode.UNAUTHORIZED.toException();
    }
}
