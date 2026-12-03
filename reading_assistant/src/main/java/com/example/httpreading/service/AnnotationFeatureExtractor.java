package com.example.httpreading.service;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import com.example.httpreading.domain.user.ReadingAnnotation;

/**
 * Deterministic rule-based extractor for highlight quote intent and user note engagement.
 * Avoids LLM calls on every highlight write while providing structured signals for
 * behavior profiling and review guidance.
 */
public final class AnnotationFeatureExtractor {
    public enum QuoteIntent {
        CONCEPT_DEFINITION,
        ARGUMENT_LOGIC,
        CASE_DATA,
        RHETORIC_QUOTE
    }

    public record AnnotationEngagementSummary(
        int totalHighlights,
        int thoughtfulNoteCount,
        double noteEngagementRatio,
        int averageNoteChars,
        String dominantQuoteIntent
    ) {}

    private static final Pattern YEAR_PATTERN = Pattern.compile("\\d{4}\\s*年");

    private AnnotationFeatureExtractor() {}

    public static String classifyQuoteIntent(String selectedText) {
        if (selectedText == null || selectedText.isBlank()) {
            return QuoteIntent.RHETORIC_QUOTE.name();
        }
        String text = selectedText.trim();
        if (containsAny(text, "是指", "定义", "所谓", "概念", "本质上", "指的是", "意味着")) {
            return QuoteIntent.CONCEPT_DEFINITION.name();
        }
        if (containsAny(text, "例如", "比如", "案例", "实验", "调查", "统计", "数据", "%", "％")
                || YEAR_PATTERN.matcher(text).find()) {
            return QuoteIntent.CASE_DATA.name();
        }
        if (containsAny(text, "因此", "所以", "然而", "但是", "如果", "证明", "推论", "前提", "结论")) {
            return QuoteIntent.ARGUMENT_LOGIC.name();
        }
        return QuoteIntent.RHETORIC_QUOTE.name();
    }

    public static AnnotationEngagementSummary summarize(List<ReadingAnnotation> annotations) {
        if (annotations == null || annotations.isEmpty()) {
            return new AnnotationEngagementSummary(0, 0, 0.0d, 0, null);
        }
        int total = annotations.size();
        int noteCount = 0;
        int totalNoteChars = 0;
        Map<QuoteIntent, Integer> intentCounts = new EnumMap<>(QuoteIntent.class);

        for (ReadingAnnotation item : annotations) {
            String note = item.getNoteContent();
            if (note != null && !note.isBlank()) {
                noteCount++;
                totalNoteChars += note.trim().length();
            }
            String intentName = item.getQuoteIntent() != null && !item.getQuoteIntent().isBlank()
                ? item.getQuoteIntent()
                : classifyQuoteIntent(item.getSelectedText());
            QuoteIntent intent = parseIntent(intentName);
            intentCounts.merge(intent, 1, Integer::sum);
        }

        double ratio = Math.round((noteCount * 1000.0d) / total) / 1000.0d;
        int avgNoteChars = noteCount == 0 ? 0 : Math.round((float) totalNoteChars / noteCount);
        String dominant = intentCounts.entrySet().stream()
            .max(Map.Entry.comparingByValue())
            .map(e -> e.getKey().name())
            .orElse(null);

        return new AnnotationEngagementSummary(total, noteCount, ratio, avgNoteChars, dominant);
    }

    private static QuoteIntent parseIntent(String raw) {
        try {
            return QuoteIntent.valueOf(raw);
        } catch (Exception ignored) {
            return QuoteIntent.RHETORIC_QUOTE;
        }
    }

    private static boolean containsAny(String text, String... markers) {
        for (String marker : markers) {
            if (text.contains(marker)) {
                return true;
            }
        }
        return false;
    }
}
