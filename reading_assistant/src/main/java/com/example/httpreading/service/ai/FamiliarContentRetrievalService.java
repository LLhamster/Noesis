package com.example.httpreading.service.ai;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.example.httpreading.domain.document.ChunkDoc;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.RagService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Secondary-track retriever that surfaces strictly familiar anchors for the user:
 * 1) User's own personal notes/highlights (highest signal-to-noise).
 * 2) Read chapters (<= maxReadChapter) of other books the user has actually opened.
 * Never runs under TEXT_ONLY or EXTERNAL_SEARCH_REQUIRED modes and caps output to 2 items.
 */
@Service
public class FamiliarContentRetrievalService {
    public static final String TYPE_USER_FAMILIAR_NOTE = "user_familiar_note";
    public static final String TYPE_PRIOR_READ_BOOK = "prior_read_book";
    public static final String SCOPE_CURRENT_BOOK = "current_book";
    public static final String SCOPE_CROSS_BOOK = "cross_book";
    private static final int MAX_FAMILIAR_ITEMS = 2;
    private static final double MIN_READ_PROGRESS_RATIO = 0.05d;

    private final ReadingAnnotationRepository annotationRepository;
    private final ReadingRepository readingRepository;
    private final BooksRepository booksRepository;
    private final RagService ragService;

    public FamiliarContentRetrievalService(
            ReadingAnnotationRepository annotationRepository,
            ReadingRepository readingRepository,
            BooksRepository booksRepository,
            RagService ragService) {
        this.annotationRepository = annotationRepository;
        this.readingRepository = readingRepository;
        this.booksRepository = booksRepository;
        this.ragService = ragService;
    }

    @Transactional(readOnly = true)
    public List<EvidenceItem> retrieveFamiliarAnchors(
            Long userId,
            Long currentBookId,
            Integer currentChapterIndex,
            String query,
            AnswerMode answerMode) {
        if (userId == null || query == null || query.isBlank()) {
            return List.of();
        }
        if (answerMode == AnswerMode.TEXT_ONLY || answerMode == AnswerMode.EXTERNAL_SEARCH_REQUIRED) {
            return List.of();
        }

        List<EvidenceItem> results = new ArrayList<>();

        // Tier 1: User's own highlights & notes (cross-book + already-read chapters of current book)
        List<ReadingAnnotation> userNotes = annotationRepository.findByUserIdOrderByUpdatedAtDesc(userId);
        List<String> queryTerms = extractQueryTerms(query);
        Map<Long, String> titleCache = new LinkedHashMap<>();
        for (ReadingAnnotation note : userNotes) {
            if (results.size() >= MAX_FAMILIAR_ITEMS) {
                break;
            }
            if (currentBookId != null
                    && currentBookId.equals(note.getBookId())
                    && currentChapterIndex != null
                    && note.getChapterIndex() != null
                    && note.getChapterIndex() > currentChapterIndex) {
                continue;
            }
            String combined = ((note.getSelectedText() == null ? "" : note.getSelectedText())
                + " " + (note.getNoteContent() == null ? "" : note.getNoteContent())).trim();
            if (!matchesAnyTerm(combined, queryTerms)) {
                continue;
            }
            String bookTitle = resolveBookTitle(note.getBookId(), titleCache);
            boolean sameBook = currentBookId != null && currentBookId.equals(note.getBookId());
            String sourceLabel = "个人笔记 ·《" + bookTitle + "》第 " + note.getChapterIndex() + " 章";
            results.add(new EvidenceItem(
                "familiar:note:" + note.getId(),
                TYPE_USER_FAMILIAR_NOTE,
                sourceLabel,
                combined,
                45,
                0.80d,
                Map.of(
                    "usage", "familiar_bridge",
                    "scope", sameBook ? SCOPE_CURRENT_BOOK : SCOPE_CROSS_BOOK,
                    "bookId", note.getBookId())));
        }

        // Tier 2: Already-read chapters of OTHER books the user actually opened
        if (results.size() < MAX_FAMILIAR_ITEMS) {
            Map<Long, Integer> otherBookHorizons = resolveOtherBookHorizons(userId, currentBookId);
            if (!otherBookHorizons.isEmpty()) {
                int remaining = MAX_FAMILIAR_ITEMS - results.size();
                List<ChunkDoc> priorChunks =
                    ragService.retrieveFromReadBooks(otherBookHorizons, query, remaining);
                for (ChunkDoc chunk : priorChunks) {
                    if (results.size() >= MAX_FAMILIAR_ITEMS) {
                        break;
                    }
                    String bookTitle = chunk.getBookTitle() != null && !chunk.getBookTitle().isBlank()
                        ? chunk.getBookTitle()
                        : resolveBookTitle(chunk.getBookId(), titleCache);
                    String sourceLabel = "已读书籍 ·《" + bookTitle + "》第 " + chunk.getChapterIndex() + " 章";
                    results.add(new EvidenceItem(
                        "familiar:book:" + chunk.getId(),
                        TYPE_PRIOR_READ_BOOK,
                        sourceLabel,
                        chunk.getContent(),
                        48,
                        0.75d,
                        Map.of("usage", "familiar_bridge", "bookId", chunk.getBookId())));
                }
            }
        }

        return List.copyOf(results);
    }

    private Map<Long, Integer> resolveOtherBookHorizons(Long userId, Long currentBookId) {
        List<Reading> readings = readingRepository.findByUserId(userId);
        Map<Long, Integer> horizons = new LinkedHashMap<>();
        if (readings == null) {
            return horizons;
        }
        for (Reading r : readings) {
            if (r.getBookId() == null || r.getBookId().equals(currentBookId)) {
                continue;
            }
            Integer horizon = resolveReadableChapterHorizon(r);
            if (horizon == null || horizon <= 0) {
                continue;
            }
            horizons.merge(r.getBookId(), horizon, Math::max);
        }
        return horizons;
    }

    static Integer resolveReadableChapterHorizon(Reading reading) {
        if (reading == null || reading.getChapterIndex() == null || reading.getChapterIndex() <= 0) {
            return null;
        }
        String stage = reading.getFunnelStage();
        if (com.example.httpreading.service.ReadingFunnelEvaluator.STAGE_IMPORTED.equals(stage)) {
            return null;
        }
        int chapterIndex = reading.getChapterIndex();
        int offset = reading.getOffset() == null ? 0 : reading.getOffset();
        Double maxRatio = reading.getMaxProgressRatio();
        boolean hasMeaningfulProgress = chapterIndex > 1 || offset > 0
            || (maxRatio != null && maxRatio >= MIN_READ_PROGRESS_RATIO);
        if (!hasMeaningfulProgress) {
            return null;
        }
        if (com.example.httpreading.service.ReadingFunnelEvaluator.STAGE_COMPLETED.equals(stage)) {
            return chapterIndex;
        }
        if (chapterIndex > 1 && offset <= 0) {
            return chapterIndex - 1;
        }
        return chapterIndex;
    }

    private String resolveBookTitle(Long bookId, Map<Long, String> cache) {
        if (bookId == null) return "未知书籍";
        return cache.computeIfAbsent(bookId, id ->
            booksRepository.findById(id)
                .map(Books::getTitle)
                .filter(t -> t != null && !t.isBlank())
                .orElse("书籍 #" + id));
    }

    private static List<String> extractQueryTerms(String query) {
        String cleaned = query.replaceAll("[？?！!。，,、；;：:\"'（）()《》]", " ").trim();
        List<String> terms = new ArrayList<>();
        for (String token : cleaned.split("\\s+")) {
            if (token.length() >= 2) {
                terms.add(token.toLowerCase(Locale.ROOT));
            }
        }
        if (terms.isEmpty() && cleaned.length() >= 2) {
            terms.add(cleaned.toLowerCase(Locale.ROOT));
        }
        return terms;
    }

    private static boolean matchesAnyTerm(String text, List<String> terms) {
        if (text.isBlank() || terms.isEmpty()) {
            return false;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        for (String term : terms) {
            if (lower.contains(term)) {
                return true;
            }
        }
        return false;
    }
}
