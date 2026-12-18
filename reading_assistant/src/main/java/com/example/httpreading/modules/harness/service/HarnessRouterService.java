package com.example.httpreading.modules.harness.service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.modules.harness.domain.DialogueSession;
import com.example.httpreading.modules.harness.domain.Inquiry;
import com.example.httpreading.modules.harness.domain.ReadingSubject;
import com.example.httpreading.modules.harness.repository.DialogueSessionRepository;
import com.example.httpreading.modules.harness.repository.InquiryRepository;
import com.example.httpreading.modules.harness.repository.ReadingSubjectRepository;

/**
 * Resolves the target session for an incoming message:
 * - Explicit sessionId continues that session (bound or unbound).
 * - Explicit subjectId / inquiryId binds immediately.
 * - Entry B (no explicit target) starts an unbound session; subject classification/merge is
 *   deferred to {@link HarnessSessionClassifierService} once the dialogue reaches enough turns.
 */
@Service
public class HarnessRouterService {
    private final ReadingSubjectRepository subjectRepository;
    private final InquiryRepository inquiryRepository;
    private final DialogueSessionRepository sessionRepository;
    private final Clock clock;

    @Autowired
    public HarnessRouterService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository) {
        this(subjectRepository, inquiryRepository, sessionRepository, Clock.systemDefaultZone());
    }

    HarnessRouterService(
            ReadingSubjectRepository subjectRepository,
            InquiryRepository inquiryRepository,
            DialogueSessionRepository sessionRepository,
            Clock clock) {
        this.subjectRepository = subjectRepository;
        this.inquiryRepository = inquiryRepository;
        this.sessionRepository = sessionRepository;
        this.clock = clock;
    }

    public record RouteResolution(
            ReadingSubject subject,
            Inquiry inquiry,
            DialogueSession session,
            String routedReason) {}

    @Transactional
    public RouteResolution resolve(
            Long userId,
            String message,
            Long sessionId,
            Long subjectId,
            Long inquiryId) {
        LocalDateTime now = LocalDateTime.now(clock);

        // 1. Continue an explicit active session (bound or unbound)
        if (sessionId != null) {
            DialogueSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                    .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("对话会话不存在"));
            if (!"active".equals(session.getStatus())) {
                throw ErrorCode.BAD_REQUEST.toException("该会话已结算关闭，请开启新对话");
            }
            ReadingSubject subject = session.getSubjectId() == null
                    ? null
                    : subjectRepository.findByIdAndUserId(session.getSubjectId(), userId).orElse(null);
            Inquiry inquiry = session.getInquiryId() == null
                    ? null
                    : inquiryRepository.findByIdAndUserId(session.getInquiryId(), userId).orElse(null);
            String reason = subject == null
                    ? ("chitchat".equals(session.getBindingStatus()) ? "闲聊模式（每满 5 轮可重判）" : "自由漫谈（满 5 轮自动归类）")
                    : "继续当前会话";
            return new RouteResolution(subject, inquiry, session, reason);
        }

        // 2. Explicit inquiry or subject target (e.g. from Subjects & Thinking Rings)
        if (inquiryId != null) {
            Inquiry inquiry = inquiryRepository.findByIdAndUserId(inquiryId, userId)
                    .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("探究命题不存在"));
            ReadingSubject subject = subjectRepository.findByIdAndUserId(inquiry.getSubjectId(), userId)
                    .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("关联书目/主题不存在"));
            DialogueSession session = findOrCreateBoundSession(userId, subject.getId(), inquiry.getId(), now);
            return new RouteResolution(subject, inquiry, session, "定向命题：" + inquiry.getTitle());
        }

        if (subjectId != null) {
            ReadingSubject subject = subjectRepository.findByIdAndUserId(subjectId, userId)
                    .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书目/主题不存在"));
            Inquiry inquiry = matchOrDefaultInquiry(userId, subject, message, now);
            DialogueSession session = findOrCreateBoundSession(userId, subject.getId(), inquiry.getId(), now);
            return new RouteResolution(subject, inquiry, session, "定向主体：" + subject.getTitle());
        }

        // 3. Entry B: start an unbound free-dialogue session (deferred AI classification at >= 5 user turns)
        DialogueSession session = new DialogueSession();
        session.setUserId(userId);
        session.setSubjectId(null);
        session.setInquiryId(null);
        session.setStatus("active");
        session.setBindingStatus("pending");
        session.setLastClassifiedTurn(0);
        session.setLastMessageAt(now);
        session.setCreatedAt(now);
        session.setUpdatedAt(now);
        session = sessionRepository.save(session);
        return new RouteResolution(null, null, session, "自由漫谈（满 5 轮自动由 AI 归类主题）");
    }

    private Inquiry matchOrDefaultInquiry(Long userId, ReadingSubject subject, String message, LocalDateTime now) {
        List<Inquiry> inquiries = inquiryRepository.findBySubjectIdOrderByUpdatedAtDesc(subject.getId());
        if (!inquiries.isEmpty()) {
            String lowerMsg = message == null ? "" : message.toLowerCase(Locale.ROOT);
            for (Inquiry inquiry : inquiries) {
                String title = inquiry.getTitle() == null ? "" : inquiry.getTitle().toLowerCase(Locale.ROOT);
                if (title.length() >= 3 && lowerMsg.contains(title)) {
                    return inquiry;
                }
            }
            return inquiries.get(0);
        }
        Inquiry inquiry = new Inquiry();
        inquiry.setUserId(userId);
        inquiry.setSubjectId(subject.getId());
        inquiry.setTitle(subject.getTitle());
        inquiry.setAuthorThesis("");
        inquiry.setReaderStance("");
        inquiry.setOpenQuestionsJson("[]");
        inquiry.setCreatedAt(now);
        inquiry.setUpdatedAt(now);
        return inquiryRepository.save(inquiry);
    }

    private DialogueSession findOrCreateBoundSession(Long userId, Long subjectId, Long inquiryId, LocalDateTime now) {
        Optional<DialogueSession> existing = inquiryId != null
                ? sessionRepository.findFirstByUserIdAndSubjectIdAndInquiryIdAndStatusOrderByLastMessageAtDesc(
                        userId, subjectId, inquiryId, "active")
                : sessionRepository.findFirstByUserIdAndSubjectIdAndStatusOrderByLastMessageAtDesc(
                        userId, subjectId, "active");
        return existing.orElseGet(() -> {
            DialogueSession session = new DialogueSession();
            session.setUserId(userId);
            session.setSubjectId(subjectId);
            session.setInquiryId(inquiryId);
            session.setStatus("active");
            session.setBindingStatus("bound");
            session.setLastClassifiedTurn(0);
            session.setLastMessageAt(now);
            session.setCreatedAt(now);
            session.setUpdatedAt(now);
            return sessionRepository.save(session);
        });
    }
}
