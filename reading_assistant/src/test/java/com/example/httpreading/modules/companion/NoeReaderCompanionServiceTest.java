package com.example.httpreading.modules.companion;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.example.httpreading.domain.entity.Chapters;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRecapRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRecapResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRescueRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRescueResponse;
import com.example.httpreading.modules.companion.service.NoeReaderCompanionService;
import com.example.httpreading.repository.ChaptersRepository;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.service.ChaptersService;
import com.example.httpreading.service.ModelClient;

class NoeReaderCompanionServiceTest {

    private ChaptersRepository chaptersRepository;
    private ChaptersService chaptersService;
    private ReadingAnnotationRepository annotationRepository;
    private ModelClient modelClient;
    private NoeReaderCompanionService service;

    @BeforeEach
    void setUp() {
        chaptersRepository = mock(ChaptersRepository.class);
        chaptersService = mock(ChaptersService.class);
        annotationRepository = mock(ReadingAnnotationRepository.class);
        modelClient = mock(ModelClient.class);
        service = new NoeReaderCompanionService(
                chaptersRepository,
                chaptersService,
                annotationRepository,
                modelClient);
    }

    @Test
    void recapStrictlyExcludesCurrentAndFutureChaptersToPreventSpoilers() {
        Chapters ch1 = chapter(1, "第一章 启程", "主角阿明从北方小镇出发。");
        Chapters ch2 = chapter(2, "第二章 进城", "阿明在城门遇到向导老陈。");
        Chapters ch3 = chapter(3, "第三章 真相", "SECRET_SPOILER_CURRENT_CHAPTER");
        Chapters ch4 = chapter(4, "第四章 结局", "SECRET_SPOILER_FUTURE_ENDING");

        when(chaptersRepository.findByBookIdOrderByChapterIndexAsc(42L))
                .thenReturn(List.of(ch1, ch2, ch3, ch4));
        when(chaptersService.resolveContent(any(Chapters.class)))
                .thenAnswer(inv -> ((Chapters) inv.getArgument(0)).getContent());

        ReadingAnnotation priorNote = new ReadingAnnotation();
        priorNote.setChapterIndex(2);
        priorNote.setSelectedText("老陈递给他一张泛黄地图");
        priorNote.setNoteContent("伏笔");

        ReadingAnnotation futureNote = new ReadingAnnotation();
        futureNote.setChapterIndex(4);
        futureNote.setSelectedText("FUTURE_NOTE_SPOILER");

        when(annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(7L, 42L))
                .thenReturn(List.of(priorNote, futureNote));

        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "我帮你把前面的线头接上，放心不剧透。",
                  "moodState": "reading",
                  "storySoFar": "阿明已经离开北方小镇，刚到城门并遇上了向导老陈。",
                  "keyAnchors": ["阿明：主角，刚离开小镇", "老陈：城门向导，手握泛黄地图"],
                  "resumeCue": "接下来直接从第三章顺着看就好。"
                }
                """);

        ReaderRecapResponse res = service.recap(
                7L,
                new ReaderRecapRequest(42L, "雾城纪事", "林远", 3, "第三章 真相", 45, ""));

        ArgumentCaptor<String> promptCaptor = ArgumentCaptor.forClass(String.class);
        verify(modelClient).chat(promptCaptor.capture(), any());
        String sentPrompt = promptCaptor.getValue();

        assertTrue(sentPrompt.contains("主角阿明从北方小镇出发"));
        assertTrue(sentPrompt.contains("老陈递给他一张泛黄地图"));
        assertFalse(sentPrompt.contains("SECRET_SPOILER_CURRENT_CHAPTER"));
        assertFalse(sentPrompt.contains("SECRET_SPOILER_FUTURE_ENDING"));
        assertFalse(sentPrompt.contains("FUTURE_NOTE_SPOILER"));

        assertEquals("reading", res.moodState());
        assertEquals(2, res.keyAnchors().size());
        assertTrue(res.storySoFar().contains("阿明"));
    }

    @Test
    void recapReturnsFriendlyFallbackWithoutCallingModelWhenNoPriorMaterialExists() {
        when(chaptersRepository.findByBookIdOrderByChapterIndexAsc(42L)).thenReturn(List.of());
        when(annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(7L, 42L)).thenReturn(List.of());

        ReaderRecapResponse res = service.recap(
                7L,
                new ReaderRecapRequest(42L, "新书", "", 1, "第一章", 2, ""));

        verify(modelClient, never()).chat(anyString(), any());
        assertEquals("reading", res.moodState());
        assertTrue(res.keyAnchors().isEmpty());
    }

    @Test
    void rescueUsesOnlyCurrentSectionTextAndParsesStructuredMap() {
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "这段概念有点密，我先把主干拆给你。",
                  "moodState": "witty",
                  "sectionMap": [
                    "开头先定义什么是边际效用",
                    "中间举了喝三杯水的日常例子",
                    "最后落到价格为什么由边际决定"
                  ],
                  "pacingAdvice": "前面例子可以快扫，抓住最后一句结论就行。",
                  "suggestTts": true,
                  "ttsReason": "例子偏长，闭眼听完这段很省力。"
                }
                """);

        ReaderRescueResponse res = service.rescue(
                7L,
                new ReaderRescueRequest(
                        42L,
                        "经济学通识",
                        "张三",
                        3,
                        "第三节 边际效用",
                        "这是一小节专门讲边际效用的正文，举了喝水的例子……"));

        verify(chaptersRepository, never()).findByBookIdOrderByChapterIndexAsc(any());
        verify(chaptersRepository, never()).findByBookIdAndChapterIndex(any(), any());
        assertEquals("witty", res.moodState());
        assertEquals(3, res.sectionMap().size());
        assertTrue(res.suggestTts());
    }

    @Test
    void rescueFallsBackToSingleCurrentChapterAndHandlesModelFailureGracefully() {
        Chapters ch3 = chapter(3, "第三节", "当前这一节的正文内容。");
        when(chaptersRepository.findByBookIdAndChapterIndex(42L, 3)).thenReturn(Optional.of(ch3));
        when(chaptersService.resolveContent(ch3)).thenReturn(ch3.getContent());
        when(modelClient.chat(anyString(), any())).thenThrow(new RuntimeException("timeout"));

        ReaderRescueResponse res = service.rescue(
                7L,
                new ReaderRescueRequest(42L, "经济学通识", "张三", 3, "第三节", ""));

        verify(chaptersRepository).findByBookIdAndChapterIndex(42L, 3);
        verify(chaptersRepository, never()).findByBookIdOrderByChapterIndexAsc(any());
        assertEquals("rest", res.moodState());
        assertTrue(res.suggestTts());
        assertFalse(res.sectionMap().isEmpty());
    }

    private static Chapters chapter(int idx, String title, String content) {
        Chapters ch = new Chapters();
        ch.setChapterIndex(idx);
        ch.setTitle(title);
        ch.setContent(content);
        return ch;
    }
}
