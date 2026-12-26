package com.example.httpreading.modules.companion.service;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.domain.entity.Chapters;
import com.example.httpreading.domain.user.ReadingAnnotation;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRecapRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRecapResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRescueRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRescueResponse;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.repository.ChaptersRepository;
import com.example.httpreading.repository.ReadingAnnotationRepository;
import com.example.httpreading.service.ChaptersService;
import com.example.httpreading.service.ModelClient;

/**
 * In-reader companion service for Noe:
 * 1) Spoiler-free story/argument recap strictly scoped to chapters already read.
 * 2) Reading-friction rescue strictly scoped to the current section only.
 */
@Service
public class NoeReaderCompanionService {
    private static final Logger log = LoggerFactory.getLogger(NoeReaderCompanionService.class);
    private static final Set<String> VALID_MOODS = Set.of("reading", "witty", "celebrate", "rest");
    private static final int MAX_RECAP_CHAPTERS = 4;
    private static final int MAX_RECAP_CHARS = 5_000;
    private static final int MAX_RESCUE_CHARS = 6_000;
    private static final int MAX_ANNOTATIONS = 5;

    private final ChaptersRepository chaptersRepository;
    private final ChaptersService chaptersService;
    private final ReadingAnnotationRepository annotationRepository;
    private final ModelClient modelClient;

    public NoeReaderCompanionService(
            ChaptersRepository chaptersRepository,
            ChaptersService chaptersService,
            ReadingAnnotationRepository annotationRepository,
            ModelClient modelClient) {
        this.chaptersRepository = chaptersRepository;
        this.chaptersService = chaptersService;
        this.annotationRepository = annotationRepository;
        this.modelClient = modelClient;
    }

    @Transactional(readOnly = true)
    public ReaderRecapResponse recap(Long userId, ReaderRecapRequest request) {
        String title = safeTrim(request == null ? null : request.bookTitle());
        if (title.isEmpty()) {
            title = "这本书";
        }
        String author = safeTrim(request == null ? null : request.author());
        String sectionLabel = safeTrim(request == null ? null : request.sectionLabel());
        int progressPercent = clampPercent(request == null ? null : request.progressPercent());
        Integer chapterIndex = request == null ? null : request.chapterIndex();
        Long bookId = request == null ? null : request.bookId();
        String clientExcerpt = truncate(safeTrim(request == null ? null : request.priorExcerpt()), MAX_RECAP_CHARS);

        String priorContent = loadPriorContent(bookId, chapterIndex, clientExcerpt);
        String priorAnnotations = loadPriorAnnotations(userId, bookId, chapterIndex);

        if (priorContent.isEmpty() && priorAnnotations.isEmpty()) {
            return new ReaderRecapResponse(
                    "刚翻开开头不久，前面还没有太多需要补的剧情，顺着往下看就好。",
                    "reading",
                    "你目前刚读到《" + title + "》的前部位置，我手头还没有足够的前文记录；放心，不用特意往前翻，直接从眼前这一段接着进入状态就行。",
                    List.of(),
                    "顺着当前这一页慢慢读下去，后面隔几天再来找我接进度就行。");
        }

        String prompt = PromptTemplates.render(
                "companion/reader-recap",
                PromptTemplates.param("bookTitle", title),
                PromptTemplates.param("author", author.isEmpty() ? "未知" : author),
                PromptTemplates.param("sectionLabel", sectionLabel.isEmpty() ? "当前章节" : sectionLabel),
                PromptTemplates.param("progressPercent", progressPercent),
                PromptTemplates.param("priorContent", priorContent.isEmpty() ? "（无前文摘录，仅参考下方个人批注）" : priorContent),
                PromptTemplates.param("priorAnnotations", priorAnnotations.isEmpty() ? "（暂无划线批注）" : priorAnnotations));

        try {
            String raw = modelClient.chat(prompt, ModelClient.ChatOptions.defaults());
            ReaderRecapResponse parsed = parseRecapResponse(raw);
            if (parsed != null) {
                return parsed;
            }
        } catch (Exception ex) {
            log.warn("Noe reader recap LLM call failed for user {} book {}: {}", userId, bookId, ex.getMessage());
        }

        return new ReaderRecapResponse(
                "我暂时连不上大脑了，但你已经把前面铺垫都看完了，顺手接上就行。",
                "rest",
                "当前进度在《" + title + "》" + (sectionLabel.isEmpty() ? "" : "「" + sectionLabel + "」") + "附近（约 " + progressPercent + "%）。稍后网络稳定时再点我一次，我给你捋一版完整前情。",
                List.of(),
                "先翻两页找找手感，随时可以再喊我。");
    }

    @Transactional(readOnly = true)
    public ReaderRescueResponse rescue(Long userId, ReaderRescueRequest request) {
        String title = safeTrim(request == null ? null : request.bookTitle());
        if (title.isEmpty()) {
            title = "这本书";
        }
        String author = safeTrim(request == null ? null : request.author());
        String sectionLabel = safeTrim(request == null ? null : request.sectionLabel());
        Long bookId = request == null ? null : request.bookId();
        Integer chapterIndex = request == null ? null : request.chapterIndex();
        String clientSectionText = truncate(safeTrim(request == null ? null : request.currentSectionText()), MAX_RESCUE_CHARS);

        String sectionText = !clientSectionText.isEmpty()
                ? clientSectionText
                : loadCurrentChapterOnly(bookId, chapterIndex);

        if (sectionText.isEmpty()) {
            return new ReaderRescueResponse(
                    "暂时没拿到这一小节的正文，先别硬撑着看。",
                    "rest",
                    List.of("如果眼睛发酸，可以直接切听书闭眼把这段听过去。", "也可以定个 10 分钟小目标，读完手头这两页就歇一会。"),
                    "大脑累的时候硬啃效率最低，换种方式听着过反而轻松。",
                    true,
                    "点下方切听书，闭眼听几分钟顺顺节奏。");
        }

        String prompt = PromptTemplates.render(
                "companion/reader-rescue",
                PromptTemplates.param("bookTitle", title),
                PromptTemplates.param("author", author.isEmpty() ? "未知" : author),
                PromptTemplates.param("sectionLabel", sectionLabel.isEmpty() ? "当前小节" : sectionLabel),
                PromptTemplates.param("currentSectionText", sectionText));

        try {
            String raw = modelClient.chat(prompt, ModelClient.ChatOptions.defaults());
            ReaderRescueResponse parsed = parseRescueResponse(raw);
            if (parsed != null) {
                return parsed;
            }
        } catch (Exception ex) {
            log.warn("Noe reader rescue LLM call failed for user {} book {}: {}", userId, bookId, ex.getMessage());
        }

        return new ReaderRescueResponse(
                "卡壳很正常，先别跟这一小节较劲。",
                "rest",
                List.of("先快速扫一眼本节的段首句，抓个大意就行。", "遇到大段背景铺垫不用逐字抠，顺着往下溜就行。"),
                "状态有点累时，放低精读要求或切换听书最能保住心流。",
                true,
                "不如先切听书闭眼听几分钟，把这段顺过去。");
    }

    /**
     * Strictly loads chapters with chapterIndex < currentChapterIndex (no spoilers).
     * Falls back to client-supplied priorExcerpt when cloud chapters are unavailable
     * or the reader is still in chapter 1.
     */
    private String loadPriorContent(Long bookId, Integer currentChapterIndex, String clientExcerpt) {
        if (bookId != null && currentChapterIndex != null && currentChapterIndex > 1) {
            List<Chapters> allChapters = chaptersRepository.findByBookIdOrderByChapterIndexAsc(bookId);
            List<Chapters> priorChapters = allChapters.stream()
                    .filter(c -> c.getChapterIndex() != null && c.getChapterIndex() < currentChapterIndex)
                    .toList();
            if (!priorChapters.isEmpty()) {
                int start = Math.max(0, priorChapters.size() - MAX_RECAP_CHAPTERS);
                List<Chapters> recentPrior = priorChapters.subList(start, priorChapters.size());
                int perChapterBudget = Math.max(600, MAX_RECAP_CHARS / recentPrior.size());
                StringBuilder sb = new StringBuilder();
                for (Chapters ch : recentPrior) {
                    String content = safeTrim(chaptersService.resolveContent(ch));
                    if (content.isEmpty()) {
                        continue;
                    }
                    String heading = ch.getTitle() == null || ch.getTitle().isBlank()
                            ? "第 " + ch.getChapterIndex() + " 章"
                            : ch.getTitle().trim();
                    sb.append("【").append(heading).append("】\n")
                            .append(sampleText(content, perChapterBudget))
                            .append("\n\n");
                    if (sb.length() >= MAX_RECAP_CHARS) {
                        break;
                    }
                }
                String assembled = truncate(sb.toString().trim(), MAX_RECAP_CHARS);
                if (!assembled.isEmpty()) {
                    return assembled;
                }
            }
        }
        return clientExcerpt;
    }

    /**
     * Strictly loads user annotations with chapterIndex <= currentChapterIndex.
     */
    private String loadPriorAnnotations(Long userId, Long bookId, Integer currentChapterIndex) {
        if (userId == null || bookId == null) {
            return "";
        }
        List<ReadingAnnotation> annotations = annotationRepository.findByUserIdAndBookIdOrderByUpdatedAtDesc(userId, bookId);
        if (annotations == null || annotations.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        int count = 0;
        for (ReadingAnnotation a : annotations) {
            if (currentChapterIndex != null
                    && a.getChapterIndex() != null
                    && a.getChapterIndex() > currentChapterIndex) {
                continue;
            }
            String quote = safeTrim(a.getSelectedText());
            String note = safeTrim(a.getNoteContent());
            if (quote.isEmpty() && note.isEmpty()) {
                continue;
            }
            sb.append("- ");
            if (!quote.isEmpty()) {
                sb.append("「").append(truncate(quote, 120)).append("」");
            }
            if (!note.isEmpty()) {
                sb.append(" 批注：").append(truncate(note, 100));
            }
            sb.append('\n');
            count++;
            if (count >= MAX_ANNOTATIONS) {
                break;
            }
        }
        return sb.toString().trim();
    }

    /**
     * Strictly loads ONLY the single current chapter (never next chapters).
     */
    private String loadCurrentChapterOnly(Long bookId, Integer currentChapterIndex) {
        if (bookId == null || currentChapterIndex == null || currentChapterIndex < 1) {
            return "";
        }
        Optional<Chapters> chapterOpt = chaptersRepository.findByBookIdAndChapterIndex(bookId, currentChapterIndex);
        if (chapterOpt.isEmpty()) {
            return "";
        }
        String content = safeTrim(chaptersService.resolveContent(chapterOpt.get()));
        return sampleText(content, MAX_RESCUE_CHARS);
    }

    private ReaderRecapResponse parseRecapResponse(String raw) {
        String jsonStr = extractJsonObject(raw);
        if (jsonStr == null) {
            return null;
        }
        try {
            JSONObject obj = new JSONObject(jsonStr);
            String reply = safeTrim(obj.optString("reply", ""));
            String moodState = normalizeMood(obj.optString("moodState", "reading"));
            String storySoFar = safeTrim(obj.optString("storySoFar", ""));
            String resumeCue = safeTrim(obj.optString("resumeCue", ""));
            List<String> anchors = readStringList(obj.optJSONArray("keyAnchors"), 4);
            if (storySoFar.isEmpty()) {
                return null;
            }
            return new ReaderRecapResponse(
                    reply.isEmpty() ? "我帮你把前面的线头接上，放心不剧透。" : reply,
                    moodState,
                    storySoFar,
                    anchors,
                    resumeCue.isEmpty() ? "顺着眼前这一段继续往下看就好。" : resumeCue);
        } catch (Exception ex) {
            log.debug("Failed to parse Noe recap JSON: {}", ex.getMessage());
            return null;
        }
    }

    private ReaderRescueResponse parseRescueResponse(String raw) {
        String jsonStr = extractJsonObject(raw);
        if (jsonStr == null) {
            return null;
        }
        try {
            JSONObject obj = new JSONObject(jsonStr);
            String reply = safeTrim(obj.optString("reply", ""));
            String moodState = normalizeMood(obj.optString("moodState", "witty"));
            List<String> sectionMap = readStringList(obj.optJSONArray("sectionMap"), 4);
            String pacingAdvice = safeTrim(obj.optString("pacingAdvice", ""));
            boolean suggestTts = obj.optBoolean("suggestTts", true);
            String ttsReason = safeTrim(obj.optString("ttsReason", ""));
            if (sectionMap.isEmpty() && pacingAdvice.isEmpty()) {
                return null;
            }
            return new ReaderRescueResponse(
                    reply.isEmpty() ? "先别跟这段较劲，我把本节主干给你拎出来了。" : reply,
                    moodState,
                    sectionMap,
                    pacingAdvice.isEmpty() ? "先顺着主干快速扫完这一节，不必逐字纠结。" : pacingAdvice,
                    suggestTts,
                    ttsReason.isEmpty() ? "眼睛累的话，切听书闭眼顺过去也很省力。" : ttsReason);
        } catch (Exception ex) {
            log.debug("Failed to parse Noe rescue JSON: {}", ex.getMessage());
            return null;
        }
    }

    private static List<String> readStringList(JSONArray arr, int limit) {
        List<String> items = new ArrayList<>();
        if (arr == null) {
            return items;
        }
        for (int i = 0; i < arr.length() && items.size() < limit; i++) {
            String value = safeTrim(arr.optString(i, ""));
            if (!value.isEmpty()) {
                items.add(value);
            }
        }
        return items;
    }

    private static String sampleText(String text, int maxChars) {
        if (text.length() <= maxChars) {
            return text;
        }
        int head = (int) (maxChars * 0.6);
        int tail = maxChars - head - 12;
        if (tail <= 0) {
            return text.substring(0, maxChars);
        }
        return text.substring(0, head) + "\n…（中间略）…\n" + text.substring(text.length() - tail);
    }

    private static String truncate(String text, int maxChars) {
        if (text == null || text.length() <= maxChars) {
            return text == null ? "" : text;
        }
        return text.substring(0, maxChars);
    }

    private static int clampPercent(Integer raw) {
        if (raw == null) {
            return 0;
        }
        return Math.max(0, Math.min(100, raw));
    }

    private static String normalizeMood(String raw) {
        String trimmed = safeTrim(raw);
        return VALID_MOODS.contains(trimmed) ? trimmed : "reading";
    }

    private static String extractJsonObject(String raw) {
        if (raw == null) {
            return null;
        }
        int start = raw.indexOf('{');
        int end = raw.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return null;
        }
        return raw.substring(start, end + 1);
    }

    private static String safeTrim(String value) {
        return value == null ? "" : value.trim();
    }
}
