package com.example.httpreading.service.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.example.httpreading.domain.document.ChunkDoc;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.RagService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class FamiliarContentRetrievalServiceTest {
    @Mock private ReadingAnnotationRepository annotationRepository;
    @Mock private ReadingRepository readingRepository;
    @Mock private BooksRepository booksRepository;
    @Mock private RagService ragService;

    private FamiliarContentRetrievalService service;

    @BeforeEach
    void setUp() {
        service = new FamiliarContentRetrievalService(
            annotationRepository, readingRepository, booksRepository, ragService);
    }

    @Test
    void skipsFamiliarTrackUnderTextOnlyAndExternalSearchModes() {
        assertTrue(service.retrieveFamiliarAnchors(1L, 20L, 3, "差序格局", AnswerMode.TEXT_ONLY).isEmpty());
        assertTrue(service.retrieveFamiliarAnchors(1L, 20L, 3, "差序格局", AnswerMode.EXTERNAL_SEARCH_REQUIRED).isEmpty());
        verifyNoInteractions(annotationRepository, readingRepository, ragService);
    }

    @Test
    void prioritizesPersonalNotesAndCapsOtherBooksToReadChaptersOnly() {
        ReadingAnnotation matchingNote = new ReadingAnnotation();
        matchingNote.setId(7L);
        matchingNote.setBookId(10L);
        matchingNote.setChapterIndex(4);
        matchingNote.setSelectedText("差序格局以自我为中心");
        matchingNote.setNoteContent("像水波纹向外推");

        Books oldBook = new Books();
        oldBook.setId(10L);
        oldBook.setTitle("乡土中国");

        Reading oldReading = new Reading();
        oldReading.setBookId(10L);
        oldReading.setChapterIndex(4);
        oldReading.setOffset(120);

        Reading firstPageOnlyBook = new Reading();
        firstPageOnlyBook.setBookId(12L);
        firstPageOnlyBook.setChapterIndex(1);
        firstPageOnlyBook.setOffset(0);
        firstPageOnlyBook.setMaxProgressRatio(0.01d);

        Reading importedOnlyBook = new Reading();
        importedOnlyBook.setBookId(13L);
        importedOnlyBook.setChapterIndex(2);
        importedOnlyBook.setOffset(50);
        importedOnlyBook.setFunnelStage("IMPORTED");

        Reading unopenedBook = new Reading();
        unopenedBook.setBookId(11L);
        unopenedBook.setChapterIndex(0);

        ChunkDoc priorChunk = new ChunkDoc();
        priorChunk.setId("c-10-2");
        priorChunk.setBookId(10L);
        priorChunk.setBookTitle("乡土中国");
        priorChunk.setChapterIndex(2);
        priorChunk.setContent("乡土社会中的熟人关系网络");

        when(annotationRepository.findByUserIdOrderByUpdatedAtDesc(1L)).thenReturn(List.of(matchingNote));
        when(booksRepository.findById(10L)).thenReturn(Optional.of(oldBook));
        when(readingRepository.findByUserId(1L))
            .thenReturn(List.of(oldReading, firstPageOnlyBook, importedOnlyBook, unopenedBook));
        when(ragService.retrieveFromReadBooks(anyMap(), anyString(), anyInt()))
            .thenReturn(List.of(priorChunk));

        List<EvidenceItem> items = service.retrieveFamiliarAnchors(
            1L, 20L, 3, "差序格局", AnswerMode.CONTEXT_ANCHORED_MODEL_KNOWLEDGE);

        assertEquals(2, items.size());
        assertEquals(FamiliarContentRetrievalService.TYPE_USER_FAMILIAR_NOTE, items.get(0).type());
        assertEquals("个人笔记 ·《乡土中国》第 4 章", items.get(0).source());
        assertEquals(FamiliarContentRetrievalService.SCOPE_CROSS_BOOK, items.get(0).metadata().get("scope"));
        assertEquals(FamiliarContentRetrievalService.TYPE_PRIOR_READ_BOOK, items.get(1).type());
        assertEquals("已读书籍 ·《乡土中国》第 2 章", items.get(1).source());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<Long, Integer>> horizonCaptor = ArgumentCaptor.forClass(Map.class);
        verify(ragService).retrieveFromReadBooks(horizonCaptor.capture(), anyString(), anyInt());
        assertEquals(Map.of(10L, 4), horizonCaptor.getValue());
    }

    @Test
    void capsInProgressChapterToPreviousCompletedChapterWhenOffsetIsZero() {
        Reading landingAtStartOfChapter5 = new Reading();
        landingAtStartOfChapter5.setBookId(15L);
        landingAtStartOfChapter5.setChapterIndex(5);
        landingAtStartOfChapter5.setOffset(0);
        landingAtStartOfChapter5.setFunnelStage("ENGAGED");

        assertEquals(4, FamiliarContentRetrievalService.resolveReadableChapterHorizon(landingAtStartOfChapter5));

        landingAtStartOfChapter5.setFunnelStage("COMPLETED");
        assertEquals(5, FamiliarContentRetrievalService.resolveReadableChapterHorizon(landingAtStartOfChapter5));
    }
}
