package com.example.httpreading.api;

import java.time.LocalDate;
import java.util.List;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.dto.ReadingStatsDtos.BookDomainResponse;
import com.example.httpreading.dto.ReadingStatsDtos.BookStatsResponse;
import com.example.httpreading.dto.ReadingStatsDtos.ReportResponse;
import com.example.httpreading.dto.ReadingStatsDtos.SyncRequest;
import com.example.httpreading.dto.ReadingStatsDtos.SyncResponse;
import com.example.httpreading.dto.ReadingStatsDtos.UpdateDomainRequest;
import com.example.httpreading.service.ReadingStatsService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/user")
@Validated
public class ReadingStatsController {
    private final ReadingStatsService readingStatsService;

    public ReadingStatsController(ReadingStatsService readingStatsService) {
        this.readingStatsService = readingStatsService;
    }

    @PostMapping("/reading-stats/sync")
    public CommonResponse<SyncResponse> sync(
            @Valid @RequestBody SyncRequest body,
            HttpServletRequest request) {
        return CommonResponse.success(readingStatsService.syncBuckets(userId(request), body));
    }

    @GetMapping("/reading-stats/report")
    public CommonResponse<ReportResponse> report(
            @RequestParam(defaultValue = "year") String range,
            @RequestParam(required = false) Integer year,
            @RequestParam(required = false) Integer month,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            HttpServletRequest request) {
        return CommonResponse.success(
            readingStatsService.getReport(userId(request), range, year, month, date));
    }

    @GetMapping("/reading-stats/domains")
    public CommonResponse<List<String>> domains() {
        return CommonResponse.success(readingStatsService.allowedDomains());
    }

    @GetMapping("/books/{bookId}/reading-stats")
    public CommonResponse<BookStatsResponse> bookStats(
            @PathVariable @Positive Long bookId,
            HttpServletRequest request) {
        return CommonResponse.success(readingStatsService.getBookStats(userId(request), bookId));
    }

    @PutMapping("/books/{bookId}/domain")
    public CommonResponse<BookDomainResponse> updateDomain(
            @PathVariable @Positive Long bookId,
            @Valid @RequestBody UpdateDomainRequest body,
            HttpServletRequest request) {
        return CommonResponse.success(
            readingStatsService.updateBookDomain(userId(request), bookId, body.domain()));
    }

    @DeleteMapping("/books/{bookId}/domain")
    public CommonResponse<BookDomainResponse> resetDomain(
            @PathVariable @Positive Long bookId,
            HttpServletRequest request) {
        return CommonResponse.success(readingStatsService.resetBookDomain(userId(request), bookId));
    }

    private Long userId(HttpServletRequest request) {
        Object value = request.getAttribute(JwtAuthFilter.ATTR_USER_ID);
        if (!(value instanceof Long id)) {
            throw new IllegalArgumentException("未登录");
        }
        return id;
    }
}
