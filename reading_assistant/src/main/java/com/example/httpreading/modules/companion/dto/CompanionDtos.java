package com.example.httpreading.modules.companion.dto;

import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class CompanionDtos {
    private CompanionDtos() {}

    public record TurnInput(
            @Size(max = 16) String role,
            @Size(max = 600) String content) {}

    public record LocalBookInput(
            @Size(max = 128) String hash,
            @Size(max = 255) String title,
            @Size(max = 255) String author,
            Integer progressPercent,
            Long idleDays) {}

    public record RecommendRequest(
            @Size(max = 32) String mode,
            @Size(max = 64) String moodTag,
            @Size(max = 600) String query,
            List<TurnInput> recentTurns,
            List<LocalBookInput> localBooks) {}

    public record RecommendationItem(
            String source, // "BOOKSHELF" | "EXTERNAL"
            Long bookId,
            String bookHash,
            String title,
            String author,
            String statusBadge,
            String reason,
            String cloudDrivePath,
            String format) {
        public RecommendationItem(
                String source,
                Long bookId,
                String bookHash,
                String title,
                String author,
                String statusBadge,
                String reason) {
            this(source, bookId, bookHash, title, author, statusBadge, reason, null, null);
        }
    }

    public record RecommendResponse(
            String reply,
            String moodState, // "reading" | "witty" | "celebrate" | "rest"
            List<RecommendationItem> recommendations) {}

    public record WishlistCreateRequest(
            @NotBlank @Size(max = 255) String title,
            @Size(max = 255) String author,
            @Size(max = 600) String reason) {}

    public record WishlistItemView(
            Long id,
            String title,
            String author,
            String reason,
            String createdAt) {}

    public record ReaderRecapRequest(
            Long bookId,
            @Size(max = 255) String bookTitle,
            @Size(max = 255) String author,
            Integer chapterIndex,
            @Size(max = 255) String sectionLabel,
            Integer progressPercent,
            @Size(max = 6000) String priorExcerpt) {}

    public record ReaderRecapResponse(
            String reply,
            String moodState,
            String storySoFar,
            List<String> keyAnchors,
            String resumeCue) {}

    public record ReaderRescueRequest(
            Long bookId,
            @Size(max = 255) String bookTitle,
            @Size(max = 255) String author,
            Integer chapterIndex,
            @Size(max = 255) String sectionLabel,
            @Size(max = 8000) String currentSectionText) {}

    public record ReaderRescueResponse(
            String reply,
            String moodState,
            List<String> sectionMap,
            String pacingAdvice,
            boolean suggestTts,
            String ttsReason) {}
}
