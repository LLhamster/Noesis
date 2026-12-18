package com.example.httpreading.modules.harness.dto;

import java.time.LocalDateTime;
import java.util.List;

public final class HarnessDtos {
    private HarnessDtos() {}

    public record CognitiveSnapshot(
            String subjectLabel,
            String inquiryTitle,
            String authorThesis,
            String readerStance,
            List<String> openQuestions,
            String turningPoint) {}

    public record SubjectSummary(
            Long id,
            String type,
            String title,
            String author,
            List<String> tags,
            String summary,
            String status,
            long inquiryCount,
            long activeInsightCount,
            long sessionCount,
            LocalDateTime updatedAt) {}

    public record InsightItem(
            Long id,
            Long inquiryId,
            Long sourceSessionId,
            String content,
            String status,
            Long supersededBy,
            String supersededReason,
            LocalDateTime createdAt) {}

    public record InquiryDetail(
            Long id,
            Long subjectId,
            String title,
            String authorThesis,
            String readerStance,
            List<String> openQuestions,
            List<InsightItem> insights,
            LocalDateTime updatedAt) {}

    public record SupersededInsightNote(String oldConcept, String reason) {}

    public record DigestCard(
            String updatedReaderStance,
            List<String> newInsights,
            List<SupersededInsightNote> supersededInsights,
            List<String> newOpenQuestions,
            String digestCardMarkdown,
            LocalDateTime settledAt) {}

    public record SessionSummary(
            Long id,
            Long subjectId,
            String subjectTitle,
            Long inquiryId,
            String inquiryTitle,
            String status,
            String bindingStatus,
            long userTurnCount,
            long messageCount,
            LocalDateTime lastMessageAt,
            DigestCard digestCard) {}

    public record MessageItem(
            Long id,
            Long sessionId,
            String role,
            String content,
            LocalDateTime createdAt) {}

    public record SessionDetail(
            SessionSummary session,
            SubjectSummary subject,
            InquiryDetail inquiry,
            CognitiveSnapshot cognitiveSnapshot,
            List<MessageItem> messages) {}

    public record SubjectDetail(
            SubjectSummary subject,
            List<InquiryDetail> inquiries,
            List<SessionSummary> sessions) {}

    public record SplitClusterPreview(
            String title,
            List<String> tags,
            List<Long> inquiryIds,
            List<String> inquiryTitles) {}

    public record EvolutionProposalItem(
            Long id,
            String type,
            String status,
            Long sourceSubjectId,
            String sourceSubjectTitle,
            Long targetSubjectId,
            String targetSubjectTitle,
            String proposedTitle,
            List<SplitClusterPreview> splitClusters,
            String reason,
            LocalDateTime createdAt) {}

    public record HarnessOverview(
            List<SubjectSummary> subjects,
            List<SessionSummary> activeSessions,
            List<SessionSummary> recentDigests,
            List<SessionSummary> casualHistory,
            List<EvolutionProposalItem> evolutionProposals) {}

    public record ChatResponse(
            SessionSummary session,
            SubjectSummary subject,
            InquiryDetail inquiry,
            CognitiveSnapshot cognitiveSnapshot,
            MessageItem userMessage,
            MessageItem assistantMessage,
            String routedReason) {}

    public record SettlementResponse(
            SessionSummary session,
            InquiryDetail inquiry,
            DigestCard digestCard) {}
}
