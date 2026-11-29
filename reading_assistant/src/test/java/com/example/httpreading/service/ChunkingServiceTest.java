package com.example.httpreading.service;

import com.example.httpreading.domain.document.ChunkDoc;
import com.example.httpreading.domain.entity.Chapters;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ChunkingServiceTest {

    @Test
    void chunkChapterHandlesNullVolumeFieldsForCloudBooks() {
        ChunkingService service = new ChunkingService();
        EmbeddingService embeddingService = mock(EmbeddingService.class);
        when(embeddingService.embed(anyString())).thenReturn(List.of(0.1f, 0.2f));

        Chapters chapter = new Chapters();
        chapter.setBookId(10L);
        chapter.setChapterIndex(1);
        chapter.setTitle("Chapter 1");
        chapter.setContent("Some searchable chapter text.");
        // Cloud-indexed chapters do not populate volumeIndex or volumeTitle.

        List<ChunkDoc> chunks = service.chunkChapter(chapter, "Cloud Book", embeddingService);

        assertEquals(1, chunks.size());
        assertEquals(10L, chunks.get(0).getBookId());
        assertEquals("Chapter 1", chunks.get(0).getChapterTitle());
        assertNull(chunks.get(0).getVolumeIndex());
        assertNull(chunks.get(0).getVolumeTitle());
    }
}
