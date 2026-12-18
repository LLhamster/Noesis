package com.example.httpreading.modules.harness.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.Insight;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.InsightRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.service.ModelClient;

/**
 * Periodic compaction service that merges and deduplicates active insights when an inquiry
 * exceeds the configured cap (default 10), preserving replaced insights as 'superseded' in the
 * thinking ring.
 */
@Service
public class HarnessInsightCompactionService {
    private static final Logger log = LoggerFactory.getLogger(HarnessInsightCompactionService.class);
    public static final int DEFAULT_MAX_ACTIVE = 10;

    private final InquiryRepository inquiryRepository;
    private final ReadingSubjectRepository subjectRepository;
    private final InsightRepository insightRepository;
    private final ModelClient modelClient;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final int maxActiveInsights;

    @Autowired
    public HarnessInsightCompactionService(
            InquiryRepository inquiryRepository,
            ReadingSubjectRepository subjectRepository,
            InsightRepository insightRepository,
            ModelClient modelClient,
            PlatformTransactionManager transactionManager,
            @Value("${app.harness.compaction-max-active:10}") int maxActiveInsights) {
        this(
                inquiryRepository,
                subjectRepository,
                insightRepository,
                modelClient,
                transactionManager == null ? null : new TransactionTemplate(transactionManager),
                Clock.systemDefaultZone(),
                maxActiveInsights);
    }

    HarnessInsightCompactionService(
            InquiryRepository inquiryRepository,
            ReadingSubjectRepository subjectRepository,
            InsightRepository insightRepository,
            ModelClient modelClient,
            TransactionTemplate transactionTemplate,
            Clock clock,
            int maxActiveInsights) {
        this.inquiryRepository = inquiryRepository;
        this.subjectRepository = subjectRepository;
        this.insightRepository = insightRepository;
        this.modelClient = modelClient;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock;
        this.maxActiveInsights = Math.max(1, maxActiveInsights);
    }

    public int compactAllExceedingInquiries() {
        List<Long> candidateIds = insightRepository.findInquiryIdsExceedingActiveLimit(maxActiveInsights);
        int compactedCount = 0;
        for (Long inquiryId : candidateIds) {
            try {
                if (compactInquiry(inquiryId)) {
                    compactedCount++;
                }
            } catch (Exception ex) {
                log.warn("Failed to compact insights for inquiryId={}: {}", inquiryId, ex.getMessage());
            }
        }
        return compactedCount;
    }

    public boolean compactInquiry(Long inquiryId) {
        List<Insight> activeInsights = insightRepository
                .findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(inquiryId, "active");
        if (activeInsights.size() <= maxActiveInsights) {
            return false;
        }

        Inquiry inquiry = inquiryRepository.findById(inquiryId).orElse(null);
        if (inquiry == null) {
            return false;
        }
        ReadingSubject subject = subjectRepository.findById(inquiry.getSubjectId()).orElse(null);

        String prompt = buildCompactionPrompt(subject, inquiry, activeInsights);
        String rawOutput = modelClient.chat(prompt, ModelClient.ChatOptions.deterministic());
        List<CompactedEntry> entries = parseCompactionJson(rawOutput);
        if (entries.isEmpty()) {
            log.warn("Compaction LLM returned empty entries for inquiryId={}, skipping", inquiryId);
            return false;
        }

        return Boolean.TRUE.equals(executeInTransaction(() -> applyCompaction(inquiry, activeInsights, entries)));
    }

    private record CompactedEntry(String content, List<Long> sourceIds, String reason) {}

    private boolean applyCompaction(
            Inquiry inquiry,
            List<Insight> activeInsights,
            List<CompactedEntry> entries) {
        LocalDateTime now = LocalDateTime.now(clock);
        Map<Long, Insight> activeById = new HashMap<>();
        Map<String, Insight> activeByText = new HashMap<>();
        for (Insight insight : activeInsights) {
            activeById.put(insight.getId(), insight);
            if (insight.getContent() != null) {
                activeByText.putIfAbsent(insight.getContent().trim(), insight);
            }
        }

        Set<Long> keptActiveIds = new HashSet<>();
        Map<Long, Long> replacedByTargetId = new HashMap<>();
        Map<Long, String> replacedReason = new HashMap<>();
        Long fallbackTargetId = null;

        int limit = Math.min(entries.size(), maxActiveInsights);
        for (int i = 0; i < limit; i++) {
            CompactedEntry entry = entries.get(i);
            Insight exactMatch = activeByText.get(entry.content().trim());
            Long targetId;
            if (exactMatch != null && !keptActiveIds.contains(exactMatch.getId())) {
                keptActiveIds.add(exactMatch.getId());
                targetId = exactMatch.getId();
            } else {
                Insight created = new Insight();
                created.setUserId(inquiry.getUserId());
                created.setInquiryId(inquiry.getId());
                created.setSourceSessionId(null);
                created.setContent(entry.content());
                created.setStatus("active");
                created.setCreatedAt(now);
                created = insightRepository.save(created);
                keptActiveIds.add(created.getId());
                targetId = created.getId();
            }
            if (fallbackTargetId == null) {
                fallbackTargetId = targetId;
            }
            String reason = entry.reason().isBlank() ? "定期精炼去重合并" : "定期精炼合并：" + entry.reason();
            for (Long srcId : entry.sourceIds()) {
                if (activeById.containsKey(srcId) && !srcId.equals(targetId)) {
                    replacedByTargetId.putIfAbsent(srcId, targetId);
                    replacedReason.putIfAbsent(srcId, reason);
                }
            }
        }

        for (Insight oldInsight : activeInsights) {
            if (keptActiveIds.contains(oldInsight.getId())) {
                continue;
            }
            oldInsight.setStatus("superseded");
            oldInsight.setSupersededBy(replacedByTargetId.getOrDefault(oldInsight.getId(), fallbackTargetId));
            oldInsight.setSupersededReason(replacedReason.getOrDefault(oldInsight.getId(), "定期精炼去重合并"));
            insightRepository.save(oldInsight);
        }

        inquiry.setUpdatedAt(now);
        inquiryRepository.save(inquiry);
        return true;
    }

    private String buildCompactionPrompt(
            ReadingSubject subject,
            Inquiry inquiry,
            List<Insight> activeInsights) {
        StringBuilder list = new StringBuilder();
        for (int i = 0; i < activeInsights.size(); i++) {
            Insight ins = activeInsights.get(i);
            list.append(i + 1)
                    .append(". [id=")
                    .append(ins.getId())
                    .append("] ")
                    .append(ins.getContent())
                    .append('\n');
        }
        return PromptTemplates.render(
                "harness/insight-compactor",
                PromptTemplates.param("maxActive", maxActiveInsights),
                PromptTemplates.param("subjectLabel", HarnessContextAssembler.formatSubjectLabel(subject)),
                PromptTemplates.param("inquiryTitle", inquiry.getTitle()),
                PromptTemplates.param("readerStance", inquiry.getReaderStance().isBlank() ? "暂无" : inquiry.getReaderStance()),
                PromptTemplates.param("activeInsightsList", list.toString().trim()));
    }

    private List<CompactedEntry> parseCompactionJson(String rawOutput) {
        String jsonText = extractJsonObject(rawOutput);
        List<CompactedEntry> result = new ArrayList<>();
        try {
            JSONObject obj = new JSONObject(jsonText);
            JSONArray array = obj.optJSONArray("compacted_insights");
            if (array == null) {
                return result;
            }
            for (int i = 0; i < array.length() && result.size() < maxActiveInsights; i++) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) {
                    continue;
                }
                String content = item.optString("content", "").trim();
                if (content.isEmpty()) {
                    continue;
                }
                List<Long> sourceIds = new ArrayList<>();
                JSONArray srcArray = item.optJSONArray("merged_source_ids");
                if (srcArray != null) {
                    for (int j = 0; j < srcArray.length(); j++) {
                        long id = srcArray.optLong(j, -1L);
                        if (id > 0) {
                            sourceIds.add(id);
                        }
                    }
                }
                String reason = item.optString("merge_reason", "").trim();
                result.add(new CompactedEntry(content, sourceIds, reason));
            }
        } catch (Exception ex) {
            log.warn("Failed to parse compaction JSON: {}", ex.getMessage());
        }
        return result;
    }

    private static String extractJsonObject(String raw) {
        if (raw == null) {
            return "{}";
        }
        String trimmed = raw.trim();
        int firstBrace = trimmed.indexOf('{');
        int lastBrace = trimmed.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            return trimmed.substring(firstBrace, lastBrace + 1);
        }
        return trimmed;
    }

    private <T> T executeInTransaction(java.util.function.Supplier<T> action) {
        if (transactionTemplate == null) {
            return action.get();
        }
        return transactionTemplate.execute(status -> action.get());
    }
}
