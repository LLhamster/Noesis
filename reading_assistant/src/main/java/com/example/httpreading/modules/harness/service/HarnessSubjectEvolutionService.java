package com.example.httpreading.modules.harness.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.modules.harness.domain.DialogueSession;
import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.Insight;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.domain.SubjectEvolutionProposal;
import com.example.httpreading.modules.harness.dto.HarnessDtos.EvolutionProposalItem;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SplitClusterPreview;
import com.example.httpreading.modules.harness.repository.DialogueSessionRepository;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.InsightRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;
import com.example.httpreading.modules.harness.repository.SubjectEvolutionProposalRepository;
import com.example.httpreading.prompts.PromptTemplates;
import com.example.httpreading.service.ModelClient;

/**
 * Handles automatic macro summary synthesis for subjects and generates/applies user-confirmed
 * evolution proposals (MERGE, SPLIT, UPGRADE_TITLE) for cross-book themes.
 */
@Service
public class HarnessSubjectEvolutionService {
    private static final Logger log = LoggerFactory.getLogger(HarnessSubjectEvolutionService.class);
    private static final int MAX_PROPOSALS_PER_RUN = 3;

    private final ReadingSubjectRepository subjectRepository;
    private final InquiryRepository inquiryRepository;
    private final InsightRepository insightRepository;
    private final DialogueSessionRepository sessionRepository;
    private final SubjectEvolutionProposalRepository proposalRepository;
    private final HarnessJsonCodec jsonCodec;
    private final ModelClient modelClient;
    private final Clock clock;

    @Autowired
    public HarnessSubjectEvolutionService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            InsightRepository insightRepository,
            DialogueSessionRepository sessionRepository,
            SubjectEvolutionProposalRepository proposalRepository,
            HarnessJsonCodec jsonCodec,
            ModelClient modelClient) {
        this(
                subjectRepository,
                inquiryRepository,
                insightRepository,
                sessionRepository,
                proposalRepository,
                jsonCodec,
                modelClient,
                Clock.systemDefaultZone());
    }

    HarnessSubjectEvolutionService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            InsightRepository insightRepository,
            DialogueSessionRepository sessionRepository,
            SubjectEvolutionProposalRepository proposalRepository,
            HarnessJsonCodec jsonCodec,
            ModelClient modelClient,
            Clock clock) {
        this.subjectRepository = subjectRepository;
        this.inquiryRepository = inquiryRepository;
        this.insightRepository = insightRepository;
        this.sessionRepository = sessionRepository;
        this.proposalRepository = proposalRepository;
        this.jsonCodec = jsonCodec;
        this.modelClient = modelClient;
        this.clock = clock;
    }

    /**
     * Silently refreshes a subject's macro summary from its current inquiries and active insights.
     */
    @Transactional
    public String refreshSubjectSummary(Long subjectId) {
        if (subjectId == null) {
            return null;
        }
        ReadingSubject subject = subjectRepository.findById(subjectId).orElse(null);
        if (subject == null) {
            return null;
        }
        List<Inquiry> inquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(subjectId);
        if (inquiries.isEmpty()) {
            return subject.getSummary();
        }

        StringBuilder digest = new StringBuilder();
        for (Inquiry inquiry : inquiries) {
            digest.append("- 命题：").append(inquiry.getTitle()).append('\n');
            if (inquiry.getReaderStance() != null && !inquiry.getReaderStance().isBlank()) {
                digest.append("  读者立场：").append(inquiry.getReaderStance()).append('\n');
            }
            List<Insight> activeInsights = insightRepository
                    .findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(inquiry.getId(), "active");
            for (int i = 0; i < Math.min(activeInsights.size(), 5); i++) {
                digest.append("  有效见解：").append(activeInsights.get(i).getContent()).append('\n');
            }
        }

        String prompt = PromptTemplates.render(
                "harness/subject-summary",
                PromptTemplates.param("subjectLabel", HarnessContextAssembler.formatSubjectLabel(subject)),
                PromptTemplates.param(
                        "previousSummary",
                        subject.getSummary() == null || subject.getSummary().isBlank() ? "暂无" : subject.getSummary()),
                PromptTemplates.param("inquiriesDigest", digest.toString().trim()));

        try {
            String summary = modelClient.chat(prompt, ModelClient.ChatOptions.deterministic());
            if (summary != null && !summary.isBlank()) {
                String cleaned = summary.replaceAll("\\s+", " ").trim();
                if (cleaned.length() > 300) {
                    cleaned = cleaned.substring(0, 300);
                }
                subject.setSummary(cleaned);
                subject.setUpdatedAt(LocalDateTime.now(clock));
                subjectRepository.save(subject);
                return cleaned;
            }
        } catch (Exception ex) {
            log.warn("Failed to refresh subject summary for subjectId={}: {}", subjectId, ex.getMessage());
        }
        return subject.getSummary();
    }

    @Transactional(readOnly = true)
    public List<EvolutionProposalItem> listPendingProposals(Long userId) {
        List<SubjectEvolutionProposal> proposals = proposalRepository
                .findByUserIdAndStatusOrderByCreatedAtDesc(userId, "pending");
        if (proposals.isEmpty()) {
            return List.of();
        }
        Map<Long, ReadingSubject> subjectMap = new HashMap<>();
        for (ReadingSubject subject : subjectRepository.findByUserIdOrderByUpdatedAtDesc(userId)) {
            subjectMap.put(subject.getId(), subject);
        }
        Map<Long, Inquiry> inquiryMap = new HashMap<>();
        for (Inquiry inquiry : inquiryRepository.findByUserIdOrderByUpdatedAtDesc(userId)) {
            inquiryMap.put(inquiry.getId(), inquiry);
        }

        List<EvolutionProposalItem> items = new ArrayList<>();
        for (SubjectEvolutionProposal proposal : proposals) {
            ReadingSubject source = subjectMap.get(proposal.getSourceSubjectId());
            if (source == null) {
                continue;
            }
            ReadingSubject target = proposal.getTargetSubjectId() == null
                    ? null
                    : subjectMap.get(proposal.getTargetSubjectId());
            if ("MERGE".equals(proposal.getType()) && target == null) {
                continue;
            }
            items.add(toProposalItem(proposal, source, target, inquiryMap));
        }
        return items;
    }

    public int analyzeAllUsers() {
        List<Long> userIds = subjectRepository.findDistinctUserIdsWithThemes();
        int createdTotal = 0;
        for (Long userId : userIds) {
            try {
                createdTotal += analyzeAndGenerateProposals(userId).size();
            } catch (Exception ex) {
                log.warn("Failed to analyze theme evolution for userId={}: {}", userId, ex.getMessage());
            }
        }
        return createdTotal;
    }

    @Transactional
    public List<EvolutionProposalItem> analyzeAndGenerateProposals(Long userId) {
        List<ReadingSubject> themes = subjectRepository.findByUserIdAndTypeOrderByUpdatedAtDesc(userId, "theme");
        if (themes.isEmpty()) {
            return listPendingProposals(userId);
        }

        Map<Long, ReadingSubject> themeMap = new HashMap<>();
        Map<Long, List<Inquiry>> inquiriesBySubject = new HashMap<>();
        for (ReadingSubject theme : themes) {
            themeMap.put(theme.getId(), theme);
            inquiriesBySubject.put(theme.getId(), inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(theme.getId()));
        }

        String catalog = buildThemesCatalog(themes, inquiriesBySubject);
        String prompt = PromptTemplates.render(
                "harness/subject-evolution-advisor",
                PromptTemplates.param("themesCatalog", catalog));

        String rawOutput;
        try {
            rawOutput = modelClient.chat(prompt, ModelClient.ChatOptions.deterministic());
        } catch (Exception ex) {
            log.warn("Theme evolution advisor failed for userId={}: {}", userId, ex.getMessage());
            return listPendingProposals(userId);
        }

        List<SubjectEvolutionProposal> existingPending = proposalRepository
                .findByUserIdAndStatusOrderByCreatedAtDesc(userId, "pending");
        Set<String> dedupKeys = new HashSet<>();
        for (SubjectEvolutionProposal p : existingPending) {
            dedupKeys.add(dedupKey(p.getType(), p.getSourceSubjectId(), p.getTargetSubjectId()));
        }

        LocalDateTime now = LocalDateTime.now(clock);
        String jsonText = extractJsonObject(rawOutput);
        try {
            JSONObject root = new JSONObject(jsonText);
            JSONArray array = root.optJSONArray("proposals");
            if (array != null) {
                int created = 0;
                for (int i = 0; i < array.length() && created < MAX_PROPOSALS_PER_RUN; i++) {
                    JSONObject item = array.optJSONObject(i);
                    if (item == null) continue;
                    SubjectEvolutionProposal proposal = parseValidatedProposal(
                            userId, item, themeMap, inquiriesBySubject, dedupKeys, now);
                    if (proposal != null) {
                        proposalRepository.save(proposal);
                        dedupKeys.add(dedupKey(
                                proposal.getType(), proposal.getSourceSubjectId(), proposal.getTargetSubjectId()));
                        created++;
                    }
                }
            }
        } catch (Exception ex) {
            log.warn("Failed to parse theme evolution advisor JSON for userId={}: {}", userId, ex.getMessage());
        }

        return listPendingProposals(userId);
    }

    @Transactional
    public void acceptProposal(Long userId, Long proposalId) {
        SubjectEvolutionProposal proposal = proposalRepository.findByIdAndUserId(proposalId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("演进建议不存在"));
        if (!"pending".equals(proposal.getStatus())) {
            throw ErrorCode.BAD_REQUEST.toException("该建议已处理");
        }

        LocalDateTime now = LocalDateTime.now(clock);
        ReadingSubject source = subjectRepository.findByIdAndUserId(proposal.getSourceSubjectId(), userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("源主题不存在"));

        switch (proposal.getType()) {
            case "UPGRADE_TITLE" -> {
                if (proposal.getProposedTitle() == null || proposal.getProposedTitle().isBlank()) {
                    throw ErrorCode.BAD_REQUEST.toException("升格标题为空");
                }
                source.setTitle(proposal.getProposedTitle().trim());
                source.setUpdatedAt(now);
                subjectRepository.save(source);
            }
            case "MERGE" -> {
                if (proposal.getTargetSubjectId() == null) {
                    throw ErrorCode.BAD_REQUEST.toException("缺少合并目标主题");
                }
                ReadingSubject target = subjectRepository.findByIdAndUserId(proposal.getTargetSubjectId(), userId)
                        .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("目标主题不存在"));

                List<Inquiry> sourceInquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(source.getId());
                for (Inquiry inquiry : sourceInquiries) {
                    inquiry.setSubjectId(target.getId());
                    inquiry.setUpdatedAt(now);
                    inquiryRepository.save(inquiry);
                }

                List<DialogueSession> sourceSessions = sessionRepository
                        .findBySubjectIdOrderByLastMessageAtDesc(source.getId());
                for (DialogueSession session : sourceSessions) {
                    session.setSubjectId(target.getId());
                    session.setUpdatedAt(now);
                    sessionRepository.save(session);
                }

                LinkedHashSet<String> mergedTags = new LinkedHashSet<>(jsonCodec.readStringList(target.getTagsJson()));
                mergedTags.addAll(jsonCodec.readStringList(source.getTagsJson()));
                target.setTagsJson(jsonCodec.writeStringList(new ArrayList<>(mergedTags)));
                if (proposal.getProposedTitle() != null && !proposal.getProposedTitle().isBlank()) {
                    target.setTitle(proposal.getProposedTitle().trim());
                }
                target.setUpdatedAt(now);
                subjectRepository.save(target);

                dismissStaleProposalsForSubject(userId, source.getId(), proposal.getId(), now);
                subjectRepository.delete(source);
            }
            case "SPLIT" -> {
                List<SplitClusterSpec> clusters = parseSplitClustersJson(proposal.getPayloadJson());
                if (clusters.size() < 2) {
                    throw ErrorCode.BAD_REQUEST.toException("拆分方案无效");
                }
                List<Inquiry> sourceInquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(source.getId());
                Map<Long, Inquiry> inquiryById = new HashMap<>();
                for (Inquiry inquiry : sourceInquiries) {
                    inquiryById.put(inquiry.getId(), inquiry);
                }
                List<DialogueSession> sourceSessions = sessionRepository
                        .findBySubjectIdOrderByLastMessageAtDesc(source.getId());

                // Cluster 0 stays on source subject
                SplitClusterSpec first = clusters.get(0);
                if (!first.title().isBlank()) {
                    source.setTitle(first.title());
                }
                if (!first.tags().isEmpty()) {
                    source.setTagsJson(jsonCodec.writeStringList(first.tags()));
                }
                source.setUpdatedAt(now);
                subjectRepository.save(source);

                // Clusters 1..N become new themes and receive their inquiries + linked sessions
                for (int i = 1; i < clusters.size(); i++) {
                    SplitClusterSpec cluster = clusters.get(i);
                    ReadingSubject created = new ReadingSubject();
                    created.setUserId(userId);
                    created.setType("theme");
                    created.setTitle(cluster.title());
                    created.setTagsJson(jsonCodec.writeStringList(cluster.tags()));
                    created.setSummary("");
                    created.setStatus(source.getStatus());
                    created.setCreatedAt(now);
                    created.setUpdatedAt(now);
                    created = subjectRepository.save(created);

                    Set<Long> movedInquiryIds = new HashSet<>();
                    for (Long inqId : cluster.inquiryIds()) {
                        Inquiry inq = inquiryById.get(inqId);
                        if (inq != null) {
                            inq.setSubjectId(created.getId());
                            inq.setUpdatedAt(now);
                            inquiryRepository.save(inq);
                            movedInquiryIds.add(inq.getId());
                        }
                    }

                    for (DialogueSession session : sourceSessions) {
                        if (session.getInquiryId() != null && movedInquiryIds.contains(session.getInquiryId())) {
                            session.setSubjectId(created.getId());
                            session.setUpdatedAt(now);
                            sessionRepository.save(session);
                        }
                    }
                }
            }
            default -> throw ErrorCode.BAD_REQUEST.toException("不支持的演进类型");
        }

        proposal.setStatus("accepted");
        proposal.setUpdatedAt(now);
        proposalRepository.save(proposal);
    }

    @Transactional
    public void dismissProposal(Long userId, Long proposalId) {
        SubjectEvolutionProposal proposal = proposalRepository.findByIdAndUserId(proposalId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("演进建议不存在"));
        proposal.setStatus("dismissed");
        proposal.setUpdatedAt(LocalDateTime.now(clock));
        proposalRepository.save(proposal);
    }

    private void dismissStaleProposalsForSubject(Long userId, Long deletedSubjectId, Long excludeId, LocalDateTime now) {
        for (SubjectEvolutionProposal p : proposalRepository
                .findByUserIdAndStatusAndSourceSubjectId(userId, "pending", deletedSubjectId)) {
            if (!p.getId().equals(excludeId)) {
                p.setStatus("dismissed");
                p.setUpdatedAt(now);
                proposalRepository.save(p);
            }
        }
        for (SubjectEvolutionProposal p : proposalRepository
                .findByUserIdAndStatusAndTargetSubjectId(userId, "pending", deletedSubjectId)) {
            if (!p.getId().equals(excludeId)) {
                p.setStatus("dismissed");
                p.setUpdatedAt(now);
                proposalRepository.save(p);
            }
        }
    }

    private record SplitClusterSpec(String title, List<String> tags, List<Long> inquiryIds) {}

    private SubjectEvolutionProposal parseValidatedProposal(
            Long userId,
            JSONObject item,
            Map<Long, ReadingSubject> themeMap,
            Map<Long, List<Inquiry>> inquiriesBySubject,
            Set<String> dedupKeys,
            LocalDateTime now) {
        String type = item.optString("type", "").trim().toUpperCase(Locale.ROOT);
        long sourceId = item.optLong("source_subject_id", -1L);
        String reason = item.optString("reason", "").trim();
        ReadingSubject source = themeMap.get(sourceId);
        if (source == null || reason.isEmpty()) {
            return null;
        }

        if ("MERGE".equals(type)) {
            long targetId = item.optLong("target_subject_id", -1L);
            ReadingSubject target = themeMap.get(targetId);
            if (target == null || targetId == sourceId) {
                return null;
            }
            if (dedupKeys.contains(dedupKey("MERGE", sourceId, targetId))
                    || dedupKeys.contains(dedupKey("MERGE", targetId, sourceId))) {
                return null;
            }
            String proposedTitle = item.optString("proposed_title", "").trim();
            SubjectEvolutionProposal p = new SubjectEvolutionProposal();
            p.setUserId(userId);
            p.setType("MERGE");
            p.setStatus("pending");
            p.setSourceSubjectId(sourceId);
            p.setTargetSubjectId(targetId);
            p.setProposedTitle(proposedTitle.isEmpty() ? null : proposedTitle);
            p.setReason(reason);
            p.setCreatedAt(now);
            p.setUpdatedAt(now);
            return p;
        }

        if ("UPGRADE_TITLE".equals(type)) {
            String proposedTitle = item.optString("proposed_title", "").trim();
            if (proposedTitle.isEmpty() || proposedTitle.equals(source.getTitle())) {
                return null;
            }
            if (dedupKeys.contains(dedupKey("UPGRADE_TITLE", sourceId, null))) {
                return null;
            }
            SubjectEvolutionProposal p = new SubjectEvolutionProposal();
            p.setUserId(userId);
            p.setType("UPGRADE_TITLE");
            p.setStatus("pending");
            p.setSourceSubjectId(sourceId);
            p.setProposedTitle(proposedTitle);
            p.setReason(reason);
            p.setCreatedAt(now);
            p.setUpdatedAt(now);
            return p;
        }

        if ("SPLIT".equals(type)) {
            List<Inquiry> sourceInquiries = inquiriesBySubject.getOrDefault(sourceId, List.of());
            if (sourceInquiries.size() < 2 || dedupKeys.contains(dedupKey("SPLIT", sourceId, null))) {
                return null;
            }
            Set<Long> validInquiryIds = new HashSet<>();
            for (Inquiry inq : sourceInquiries) {
                validInquiryIds.add(inq.getId());
            }
            JSONArray rawClusters = item.optJSONArray("split_clusters");
            if (rawClusters == null || rawClusters.length() < 2) {
                return null;
            }
            JSONArray normalizedClusters = new JSONArray();
            for (int i = 0; i < rawClusters.length(); i++) {
                JSONObject c = rawClusters.optJSONObject(i);
                if (c == null) continue;
                String title = c.optString("title", "").trim();
                JSONArray rawIds = c.optJSONArray("inquiry_ids");
                JSONArray validIds = new JSONArray();
                if (rawIds != null) {
                    for (int j = 0; j < rawIds.length(); j++) {
                        long id = rawIds.optLong(j, -1L);
                        if (validInquiryIds.contains(id)) {
                            validIds.put(id);
                        }
                    }
                }
                if (!title.isEmpty() && validIds.length() > 0) {
                    JSONObject norm = new JSONObject();
                    norm.put("title", title);
                    norm.put("tags", c.optJSONArray("tags") == null ? new JSONArray() : c.optJSONArray("tags"));
                    norm.put("inquiry_ids", validIds);
                    normalizedClusters.put(norm);
                }
            }
            if (normalizedClusters.length() < 2) {
                return null;
            }
            SubjectEvolutionProposal p = new SubjectEvolutionProposal();
            p.setUserId(userId);
            p.setType("SPLIT");
            p.setStatus("pending");
            p.setSourceSubjectId(sourceId);
            p.setPayloadJson(normalizedClusters.toString());
            p.setReason(reason);
            p.setCreatedAt(now);
            p.setUpdatedAt(now);
            return p;
        }

        return null;
    }

    private EvolutionProposalItem toProposalItem(
            SubjectEvolutionProposal proposal,
            ReadingSubject source,
            ReadingSubject target,
            Map<Long, Inquiry> inquiryMap) {
        List<SplitClusterPreview> previews = new ArrayList<>();
        if ("SPLIT".equals(proposal.getType())) {
            for (SplitClusterSpec cluster : parseSplitClustersJson(proposal.getPayloadJson())) {
                List<String> titles = new ArrayList<>();
                for (Long inqId : cluster.inquiryIds()) {
                    Inquiry inq = inquiryMap.get(inqId);
                    if (inq != null) {
                        titles.add(inq.getTitle());
                    }
                }
                previews.add(new SplitClusterPreview(cluster.title(), cluster.tags(), cluster.inquiryIds(), titles));
            }
        }
        return new EvolutionProposalItem(
                proposal.getId(),
                proposal.getType(),
                proposal.getStatus(),
                proposal.getSourceSubjectId(),
                source.getTitle(),
                proposal.getTargetSubjectId(),
                target == null ? null : target.getTitle(),
                proposal.getProposedTitle(),
                previews,
                proposal.getReason(),
                proposal.getCreatedAt());
    }

    private List<SplitClusterSpec> parseSplitClustersJson(String json) {
        List<SplitClusterSpec> result = new ArrayList<>();
        if (json == null || json.isBlank()) {
            return result;
        }
        try {
            JSONArray array = new JSONArray(json);
            for (int i = 0; i < array.length(); i++) {
                JSONObject obj = array.optJSONObject(i);
                if (obj == null) continue;
                String title = obj.optString("title", "").trim();
                List<String> tags = new ArrayList<>();
                JSONArray tagArr = obj.optJSONArray("tags");
                if (tagArr != null) {
                    for (int j = 0; j < tagArr.length(); j++) {
                        String t = tagArr.optString(j, "").trim();
                        if (!t.isEmpty()) tags.add(t);
                    }
                }
                List<Long> ids = new ArrayList<>();
                JSONArray idArr = obj.optJSONArray("inquiry_ids");
                if (idArr != null) {
                    for (int j = 0; j < idArr.length(); j++) {
                        long id = idArr.optLong(j, -1L);
                        if (id > 0) ids.add(id);
                    }
                }
                if (!title.isEmpty() && !ids.isEmpty()) {
                    result.add(new SplitClusterSpec(title, tags, ids));
                }
            }
        } catch (Exception ignored) {
            return List.of();
        }
        return result;
    }

    private String buildThemesCatalog(List<ReadingSubject> themes, Map<Long, List<Inquiry>> inquiriesBySubject) {
        StringBuilder sb = new StringBuilder();
        for (ReadingSubject theme : themes) {
            sb.append("- subject_id=").append(theme.getId())
                    .append(" | 标题=").append(theme.getTitle());
            List<String> tags = jsonCodec.readStringList(theme.getTagsJson());
            if (!tags.isEmpty()) {
                sb.append(" | 标签=").append(String.join(",", tags));
            }
            if (theme.getSummary() != null && !theme.getSummary().isBlank()) {
                sb.append(" | 综述=").append(theme.getSummary());
            }
            sb.append('\n');
            for (Inquiry inq : inquiriesBySubject.getOrDefault(theme.getId(), List.of())) {
                sb.append("    · inquiry_id=").append(inq.getId())
                        .append(" | 命题=").append(inq.getTitle()).append('\n');
            }
        }
        return sb.toString().trim();
    }

    private static String dedupKey(String type, Long sourceId, Long targetId) {
        return type + ":" + sourceId + ":" + (targetId == null ? "" : targetId);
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
}
