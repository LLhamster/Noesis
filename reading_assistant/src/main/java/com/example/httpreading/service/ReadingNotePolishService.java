package com.example.httpreading.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import com.example.httpreading.prompts.PromptTemplates;

/**
 * 将 AI 对话式回答润色为精炼、无互动废话的读书笔记；模型不可用或异常时自动降级返回原文。
 */
@Service
public class ReadingNotePolishService {

    private static final Logger log = LoggerFactory.getLogger(ReadingNotePolishService.class);
    private static final int MAX_NOTE_LENGTH = 10_000;

    private final ModelClient modelClient;

    @Autowired
    public ReadingNotePolishService(ModelClient modelClient) {
        this.modelClient = modelClient;
    }

    public PolishResult polish(String question, String selectedText, String answer) {
        String fallback = answer == null ? "" : answer.trim();
        if (fallback.isEmpty() || modelClient == null) {
            return new PolishResult(truncate(fallback), false);
        }

        String prompt = PromptTemplates.render(
                "ai/note-polish",
                PromptTemplates.param("question", safeText(question, "（无）")),
                PromptTemplates.param("selectedText", safeText(selectedText, "（无）")),
                PromptTemplates.param("answer", fallback));

        try {
            String result = modelClient.chatOnce(prompt);
            String cleaned = result == null ? "" : result.trim();
            if (cleaned.isEmpty()) {
                return new PolishResult(truncate(fallback), false);
            }
            return new PolishResult(truncate(cleaned), true);
        } catch (Exception e) {
            log.warn("润色读书笔记失败，降级保存原始回答: {}", e.getMessage());
            return new PolishResult(truncate(fallback), false);
        }
    }

    private static String safeText(String value, String fallback) {
        if (value == null) {
            return fallback;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? fallback : trimmed;
    }

    private static String truncate(String text) {
        if (text.length() <= MAX_NOTE_LENGTH) {
            return text;
        }
        return text.substring(0, MAX_NOTE_LENGTH);
    }

    public record PolishResult(String noteContent, boolean polished) {}
}
