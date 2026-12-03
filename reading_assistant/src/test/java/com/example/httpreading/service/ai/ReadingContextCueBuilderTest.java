package com.example.httpreading.service.ai;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

import java.util.List;

import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.modules.profile.domain.ActiveReadingState;
import com.example.httpreading.modules.profile.domain.ActiveReadingState.FrictionLevel;
import com.example.httpreading.modules.profile.service.ActiveReadingStateResolver;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class ReadingContextCueBuilderTest {
    @Mock private ActiveReadingStateResolver stateResolver;
    @Mock private ReadingAnnotationRepository annotationRepository;

    @Test
    void rendersHighFrictionAndMobileFastCuesAndEmptyFallback() {
        String highFrictionCue = ReadingContextCueBuilder.renderReadingStateCue(
            new ActiveReadingState(true, 0.45d, FrictionLevel.HIGH_FRICTION, 3, 4.0d, "desktop"));
        assertTrue(highFrictionCue.contains("分步拆解"));
        assertTrue(highFrictionCue.contains("专业术语"));
        assertTrue(highFrictionCue.contains("禁止提及阅读速度"));

        String mobileFastCue = ReadingContextCueBuilder.renderReadingStateCue(
            new ActiveReadingState(true, 1.40d, FrictionLevel.LOW, 0, 0.0d, "mobile"));
        assertTrue(mobileFastCue.contains("核心结论"));

        assertEquals("", ReadingContextCueBuilder.renderReadingStateCue(ActiveReadingState.empty()));
    }

    @Test
    void scopesBookAnnotationsToUserAndBookAndDetectsSurveillancePhrases() {
        ReadingAnnotation a1 = new ReadingAnnotation();
        a1.setChapterIndex(2);
        a1.setSelectedText("差序格局以自我为中心");
        a1.setNoteContent("和后面团体格局对比看");

        when(stateResolver.resolve(1L, 10L, 4)).thenReturn(ActiveReadingState.empty());
        when(annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(1L, 10L))
            .thenReturn(List.of(a1));

        ReadingContextCueBuilder builder = new ReadingContextCueBuilder(stateResolver, annotationRepository);
        String guidance = builder.buildPromptGuidance(1L, 10L, 4);
        assertTrue(guidance.contains("不得当作作者新增事实"));
        assertTrue(guidance.contains("差序格局以自我为中心"));
        assertTrue(guidance.contains("和后面团体格局对比看"));

        assertTrue(!ReadingContextCueBuilder.detectSurveillanceLeakIssue("监测到你这一章读得很慢").isBlank());
        assertEquals("", ReadingContextCueBuilder.detectSurveillanceLeakIssue("这里可以先看一个具体例子。"));
    }
}
