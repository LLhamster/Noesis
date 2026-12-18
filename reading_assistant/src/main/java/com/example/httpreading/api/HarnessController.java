package com.example.httpreading.api;

import java.util.List;

import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.modules.harness.dto.HarnessDtos.ChatResponse;
import com.example.httpreading.modules.harness.dto.HarnessDtos.EvolutionProposalItem;
import com.example.httpreading.modules.harness.dto.HarnessDtos.HarnessOverview;
import com.example.httpreading.modules.harness.dto.HarnessDtos.InquiryDetail;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SessionDetail;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SettlementResponse;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SubjectDetail;
import com.example.httpreading.modules.harness.dto.HarnessDtos.SubjectSummary;
import com.example.httpreading.modules.harness.service.HarnessDialogueService;
import com.example.httpreading.modules.harness.service.HarnessSubjectEvolutionService;
import com.example.httpreading.service.UserService;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/client/harness")
@Validated
public class HarnessController {
    private final HarnessDialogueService dialogueService;
    private final HarnessSubjectEvolutionService evolutionService;
    private final UserService userService;

    public HarnessController(
            HarnessDialogueService dialogueService,
            HarnessSubjectEvolutionService evolutionService,
            UserService userService) {
        this.dialogueService = dialogueService;
        this.evolutionService = evolutionService;
        this.userService = userService;
    }

    @GetMapping("/overview")
    public CommonResponse<HarnessOverview> overview(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.getOverview(userId));
    }

    @PostMapping("/subjects")
    public CommonResponse<SubjectSummary> createSubject(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody CreateSubjectRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.createSubject(
                userId,
                request.type(),
                request.title(),
                request.author(),
                request.tags(),
                request.summary(),
                request.status()));
    }

    @PutMapping("/subjects/{subjectId}")
    public CommonResponse<SubjectSummary> updateSubject(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long subjectId,
            @Valid @RequestBody UpdateSubjectRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.updateSubject(
                userId,
                subjectId,
                request.type(),
                request.title(),
                request.author(),
                request.tags(),
                request.summary(),
                request.status()));
    }

    @DeleteMapping("/subjects/{subjectId}")
    public CommonResponse<Void> deleteSubject(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long subjectId) {
        requireAdmin(userId);
        dialogueService.deleteSubject(userId, subjectId);
        return CommonResponse.success(null);
    }

    @GetMapping("/subjects/{subjectId}")
    public CommonResponse<SubjectDetail> getSubjectDetail(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long subjectId) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.getSubjectDetail(userId, subjectId));
    }

    @PostMapping("/subjects/{subjectId}/inquiries")
    public CommonResponse<InquiryDetail> createInquiry(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long subjectId,
            @Valid @RequestBody CreateInquiryRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.createInquiry(
                userId,
                subjectId,
                request.title(),
                request.authorThesis(),
                request.readerStance(),
                request.openQuestions()));
    }

    @PutMapping("/inquiries/{inquiryId}")
    public CommonResponse<InquiryDetail> updateInquiry(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long inquiryId,
            @Valid @RequestBody UpdateInquiryRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.updateInquiry(
                userId,
                inquiryId,
                request.title(),
                request.authorThesis(),
                request.readerStance(),
                request.openQuestions()));
    }

    @GetMapping("/sessions/{sessionId}")
    public CommonResponse<SessionDetail> getSessionDetail(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long sessionId) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.getSessionDetail(userId, sessionId));
    }

    @PostMapping("/chat")
    public CommonResponse<ChatResponse> chat(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody ChatRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.sendMessage(
                userId,
                request.message(),
                request.sessionId(),
                request.subjectId(),
                request.inquiryId()));
    }

    @PostMapping(path = "/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamChat(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody ChatRequest request) {
        requireAdmin(userId);
        return dialogueService.streamMessage(
                userId,
                request.message(),
                request.sessionId(),
                request.subjectId(),
                request.inquiryId());
    }

    @PostMapping("/sessions/{sessionId}/settle")
    public CommonResponse<SettlementResponse> settleSession(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long sessionId) {
        requireAdmin(userId);
        return CommonResponse.success(dialogueService.settleSession(userId, sessionId));
    }

    @GetMapping("/evolution/proposals")
    public CommonResponse<List<EvolutionProposalItem>> listEvolutionProposals(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        requireAdmin(userId);
        return CommonResponse.success(evolutionService.listPendingProposals(userId));
    }

    @PostMapping("/evolution/analyze")
    public CommonResponse<List<EvolutionProposalItem>> analyzeEvolution(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        requireAdmin(userId);
        return CommonResponse.success(evolutionService.analyzeAndGenerateProposals(userId));
    }

    @PostMapping("/evolution/proposals/{proposalId}/accept")
    public CommonResponse<Void> acceptEvolutionProposal(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long proposalId) {
        requireAdmin(userId);
        evolutionService.acceptProposal(userId, proposalId);
        return CommonResponse.success(null);
    }

    @PostMapping("/evolution/proposals/{proposalId}/dismiss")
    public CommonResponse<Void> dismissEvolutionProposal(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long proposalId) {
        requireAdmin(userId);
        evolutionService.dismissProposal(userId, proposalId);
        return CommonResponse.success(null);
    }

    private void requireAdmin(Long userId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        boolean hasAdminRole = auth != null && auth.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
        if (!hasAdminRole && (userService == null || !userService.isAdmin(userId))) {
            throw ErrorCode.FORBIDDEN.toException("仅管理员可访问思辨空间");
        }
    }

    public record CreateSubjectRequest(
            @Size(max = 16) String type,
            @NotBlank @Size(max = 255) String title,
            @Size(max = 255) String author,
            List<String> tags,
            String summary,
            @Size(max = 16) String status) {}

    public record UpdateSubjectRequest(
            @Size(max = 16) String type,
            @Size(max = 255) String title,
            @Size(max = 255) String author,
            List<String> tags,
            String summary,
            @Size(max = 16) String status) {}

    public record CreateInquiryRequest(
            @NotBlank @Size(max = 255) String title,
            String authorThesis,
            String readerStance,
            List<String> openQuestions) {}

    public record UpdateInquiryRequest(
            @Size(max = 255) String title,
            String authorThesis,
            String readerStance,
            List<String> openQuestions) {}

    public record ChatRequest(
            @NotBlank @Size(max = 8000) String message,
            Long sessionId,
            Long subjectId,
            Long inquiryId) {}
}
