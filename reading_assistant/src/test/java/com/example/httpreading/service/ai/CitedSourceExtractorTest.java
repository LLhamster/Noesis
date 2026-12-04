package com.example.httpreading.service.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class CitedSourceExtractorTest {

    @Test
    void extractsOnlyCurrentBookCitedSourcesAndExcludesOtherBooks() {
        List<EvidenceItem> items = List.of(
            new EvidenceItem("rag:1", "rag_current_chapter", "第 2 章", "正文片段1", 20, 0.9d, Map.of()),
            new EvidenceItem("rag:2", "rag_other_chapter", "第 5 章", "无关片段2", 30, 0.6d, Map.of()),
            new EvidenceItem(
                "familiar:note:8",
                FamiliarContentRetrievalService.TYPE_USER_FAMILIAR_NOTE,
                "个人笔记 ·《当前书》第 1 章",
                "本书笔记",
                45,
                0.8d,
                Map.of("scope", FamiliarContentRetrievalService.SCOPE_CURRENT_BOOK)),
            new EvidenceItem(
                "familiar:note:7",
                FamiliarContentRetrievalService.TYPE_USER_FAMILIAR_NOTE,
                "个人笔记 ·《乡土中国》第 4 章",
                "跨书差序格局笔记",
                46,
                0.8d,
                Map.of("scope", FamiliarContentRetrievalService.SCOPE_CROSS_BOOK)),
            new EvidenceItem(
                "familiar:book:9",
                FamiliarContentRetrievalService.TYPE_PRIOR_READ_BOOK,
                "已读书籍 ·《乡土中国》第 2 章",
                "跨书片段",
                48,
                0.75d,
                Map.of())
        );

        String raw = "作者在这里强调关系网的弹性 [S1] ，结合你在本书的记录[S3]与《乡土中国》的关联理解。";
        CitedSourceExtractor.ExtractionResult result = CitedSourceExtractor.extract(raw, items, false);

        assertEquals(List.of("第 2 章", "个人笔记 ·《当前书》第 1 章"), result.citedSources());
        assertFalse(result.citedSources().contains("第 5 章"));
        assertFalse(result.citedSources().contains("个人笔记 ·《乡土中国》第 4 章"));
        assertFalse(result.citedSources().contains("已读书籍 ·《乡土中国》第 2 章"));
        assertFalse(result.cleanedAnswer().contains("[S1]"));
        assertFalse(result.cleanedAnswer().contains("[S3]"));
        assertEquals("作者在这里强调关系网的弹性，结合你在本书的记录与《乡土中国》的关联理解。", result.cleanedAnswer());
    }

    @Test
    void returnsEmptyWhenOnlyUncitedRagExistsAndFallsBackToCurrentPageWhenPresent() {
        List<EvidenceItem> ragOnly = List.of(
            new EvidenceItem("rag:2", "rag_other_chapter", "第 7 章", "未引用片段", 30, 0.6d, Map.of())
        );
        CitedSourceExtractor.ExtractionResult uncitedRag =
            CitedSourceExtractor.extract("这是一个基于常识的通俗解释。", ragOnly, false);
        assertTrue(uncitedRag.citedSources().isEmpty());

        List<EvidenceItem> withCurrentPage = List.of(
            new EvidenceItem("context:current_page", "current_page", "当前阅读页面划词：第 3 章", "划词内容", 10, 1.0d, Map.of()),
            new EvidenceItem("rag:2", "rag_other_chapter", "第 7 章", "未引用片段", 30, 0.6d, Map.of())
        );
        CitedSourceExtractor.ExtractionResult fallback =
            CitedSourceExtractor.extract("这句话表达了作者的反思。", withCurrentPage, true);
        assertEquals(List.of("当前阅读页面划词：第 3 章"), fallback.citedSources());
    }
}
