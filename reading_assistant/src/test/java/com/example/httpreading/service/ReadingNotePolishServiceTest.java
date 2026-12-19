package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;

class ReadingNotePolishServiceTest {

    @Test
    void returnsPolishedNoteWhenModelSucceeds() {
        ModelClient modelClient = mock(ModelClient.class);
        when(modelClient.chatOnce(anyString()))
                .thenReturn("  - **核心观点**：压抑情绪会引发反扑。\n- 对应原文中主人与奴隶的比喻。  ");

        ReadingNotePolishService service = new ReadingNotePolishService(modelClient);
        var result = service.polish("这段话什么意思？", "主人提前捆绑奴隶", "好问题！你可以这样理解……你觉得呢？");

        assertThat(result.polished()).isTrue();
        assertThat(result.noteContent())
                .isEqualTo("- **核心观点**：压抑情绪会引发反扑。\n- 对应原文中主人与奴隶的比喻。");
    }

    @Test
    void fallsBackToOriginalAnswerWhenModelThrows() {
        ModelClient modelClient = mock(ModelClient.class);
        when(modelClient.chatOnce(anyString())).thenThrow(new RuntimeException("timeout"));

        ReadingNotePolishService service = new ReadingNotePolishService(modelClient);
        var result = service.polish("问题", "原文", "  原始回答内容  ");

        assertThat(result.polished()).isFalse();
        assertThat(result.noteContent()).isEqualTo("原始回答内容");
    }
}
