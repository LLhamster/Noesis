package com.example.httpreading.service.ai;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure extractor that aligns returned sources strictly to evidence items actually
 * cited by the model via {@code [S1]}, {@code [S2]} tags and strips internal markers
 * from the user-facing answer.
 */
public final class CitedSourceExtractor {
    private static final Pattern CITATION_TAG_PATTERN = Pattern.compile("\\[(?i:S)(\\d+)\\]");

    public record ExtractionResult(
        String cleanedAnswer,
        List<String> citedSources
    ) {}

    private CitedSourceExtractor() {}

    public static boolean isCitable(EvidenceItem item) {
        if (item == null || item.type() == null || item.source() == null || item.source().isBlank()) {
            return false;
        }
        String type = item.type();
        if (type.startsWith("rag") || "current_page".equals(type)) {
            return true;
        }
        if (FamiliarContentRetrievalService.TYPE_USER_FAMILIAR_NOTE.equals(type)) {
            Object scope = item.metadata() == null ? null : item.metadata().get("scope");
            return FamiliarContentRetrievalService.SCOPE_CURRENT_BOOK.equals(scope);
        }
        return false;
    }

    public static Map<String, String> buildRefMap(List<EvidenceItem> items) {
        Map<String, String> refMap = new LinkedHashMap<>();
        if (items == null) {
            return refMap;
        }
        int seq = 1;
        for (EvidenceItem item : items) {
            if (isCitable(item)) {
                refMap.put("S" + seq, item.source());
                seq++;
            }
        }
        return refMap;
    }

    public static ExtractionResult extract(
            String rawAnswer, List<EvidenceItem> items, boolean hasSelectedText) {
        if (rawAnswer == null) {
            return new ExtractionResult("", List.of());
        }
        Map<String, String> refMap = buildRefMap(items);
        Set<String> cited = new LinkedHashSet<>();

        Matcher matcher = CITATION_TAG_PATTERN.matcher(rawAnswer);
        while (matcher.find()) {
            String key = ("S" + matcher.group(1)).toUpperCase(Locale.ROOT);
            String source = refMap.get(key);
            if (source != null) {
                cited.add(source);
            }
        }

        String cleaned = stripCitationTags(rawAnswer);
        if (!cited.isEmpty()) {
            return new ExtractionResult(cleaned, List.copyOf(cited));
        }

        if (items != null) {
            for (EvidenceItem item : items) {
                if ("current_page".equals(item.type()) && item.source() != null && !item.source().isBlank()) {
                    return new ExtractionResult(cleaned, List.of(item.source()));
                }
            }
        }
        return new ExtractionResult(cleaned, List.of());
    }

    public static String stripCitationTags(String text) {
        if (text == null || text.isEmpty()) {
            return "";
        }
        String stripped = CITATION_TAG_PATTERN.matcher(text).replaceAll("");
        return stripped
            .replaceAll(" {2,}", " ")
            .replaceAll(" ([，。；：、！？,.!?;:])", "$1")
            .trim();
    }
}
