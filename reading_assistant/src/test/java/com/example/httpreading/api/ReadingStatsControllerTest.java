package com.example.httpreading.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.List;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.GlobalExceptionHandler;
import com.example.httpreading.dto.ReadingStatsDtos.BookDomainResponse;
import com.example.httpreading.dto.ReadingStatsDtos.BookStat;
import com.example.httpreading.dto.ReadingStatsDtos.DailyStat;
import com.example.httpreading.dto.ReadingStatsDtos.DomainStat;
import com.example.httpreading.dto.ReadingStatsDtos.Highlights;
import com.example.httpreading.dto.ReadingStatsDtos.HourlyStat;
import com.example.httpreading.dto.ReadingStatsDtos.Overview;
import com.example.httpreading.dto.ReadingStatsDtos.ReportResponse;
import com.example.httpreading.dto.ReadingStatsDtos.SyncResponse;
import com.example.httpreading.dto.ReadingStatsDtos.WeekdayStat;
import com.example.httpreading.service.ReadingStatsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

@ExtendWith(MockitoExtension.class)
class ReadingStatsControllerTest {
    @Mock
    private ReadingStatsService readingStatsService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new ReadingStatsController(readingStatsService))
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();
    }

    @Test
    void syncBucketsReturnsCount() throws Exception {
        when(readingStatsService.syncBuckets(eq(8L), any())).thenReturn(new SyncResponse(2, 1));

        mockMvc.perform(post("/api/user/reading-stats/sync")
                .requestAttr(JwtAuthFilter.ATTR_USER_ID, 8L)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {
                      "deviceId": "mac-1",
                      "buckets": [
                        { "bookId": 22, "date": "2026-12-01", "hour": 22, "durationSeconds": 900, "pagesRead": 10 },
                        { "bookId": 22, "date": "2026-12-01", "hour": 23, "durationSeconds": 600, "pagesRead": 8 }
                      ]
                    }
                    """))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.code").value(0))
            .andExpect(jsonPath("$.data.syncedBuckets").value(2))
            .andExpect(jsonPath("$.data.resolvedBooks").value(1));
    }

    @Test
    void reportReturnsAggregatedData() throws Exception {
        BookStat book = new BookStat(22L, "Design", "Author", null, "技术", "AI", 3600, 40, LocalDate.of(2026, 12, 1));
        ReportResponse response = new ReportResponse(
            "year",
            LocalDate.of(2026, 1, 1),
            LocalDate.of(2026, 12, 31),
            new Overview(3600, 1, 1, 1, 1, 40, 5, 3),
            List.of(new DomainStat("技术", 3600, 100.0, 1)),
            List.of(book),
            List.of(new HourlyStat(22, 3600)),
            List.of(new WeekdayStat(2, 3600)),
            List.of(new DailyStat(LocalDate.of(2026, 12, 1), 3600)),
            new Highlights(book, new DailyStat(LocalDate.of(2026, 12, 1), 3600), "late_night"));
        when(readingStatsService.getReport(8L, "year", 2026, null, null)).thenReturn(response);

        mockMvc.perform(get("/api/user/reading-stats/report")
                .param("range", "year")
                .param("year", "2026")
                .requestAttr(JwtAuthFilter.ATTR_USER_ID, 8L))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.code").value(0))
            .andExpect(jsonPath("$.data.overview.totalSeconds").value(3600))
            .andExpect(jsonPath("$.data.domains[0].domain").value("技术"))
            .andExpect(jsonPath("$.data.highlights.favoriteSlot").value("late_night"));
    }

    @Test
    void updateAndResetDomainDelegateToService() throws Exception {
        when(readingStatsService.updateBookDomain(8L, 22L, "心理学"))
            .thenReturn(new BookDomainResponse(22L, "心理学", "USER"));
        when(readingStatsService.resetBookDomain(8L, 22L))
            .thenReturn(new BookDomainResponse(22L, "技术", "AI"));

        mockMvc.perform(put("/api/user/books/22/domain")
                .requestAttr(JwtAuthFilter.ATTR_USER_ID, 8L)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"domain\":\"心理学\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.domain").value("心理学"))
            .andExpect(jsonPath("$.data.domainSource").value("USER"));

        mockMvc.perform(delete("/api/user/books/22/domain")
                .requestAttr(JwtAuthFilter.ATTR_USER_ID, 8L))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.domain").value("技术"))
            .andExpect(jsonPath("$.data.domainSource").value("AI"));

        verify(readingStatsService).updateBookDomain(8L, 22L, "心理学");
        verify(readingStatsService).resetBookDomain(8L, 22L);
    }
}
