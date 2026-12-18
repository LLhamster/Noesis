package com.example.httpreading.modules.harness.repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.example.httpreading.modules.harness.domain.DialogueSession;

public interface DialogueSessionRepository extends JpaRepository<DialogueSession, Long> {
    List<DialogueSession> findByUserIdOrderByLastMessageAtDesc(Long userId);

    List<DialogueSession> findBySubjectIdOrderByLastMessageAtDesc(Long subjectId);

    List<DialogueSession> findByUserIdAndStatusOrderByLastMessageAtDesc(Long userId, String status);

    Optional<DialogueSession> findByIdAndUserId(Long id, Long userId);

    Optional<DialogueSession> findFirstByUserIdAndSubjectIdAndInquiryIdAndStatusOrderByLastMessageAtDesc(
            Long userId, Long subjectId, Long inquiryId, String status);

    Optional<DialogueSession> findFirstByUserIdAndSubjectIdAndStatusOrderByLastMessageAtDesc(
            Long userId, Long subjectId, String status);

    List<DialogueSession> findByStatusAndLastMessageAtLessThanEqualOrderByLastMessageAtAsc(
            String status, LocalDateTime cutoff);

    @Modifying
    @Query("update DialogueSession s set s.status = :nextStatus, s.updatedAt = :now where s.id = :id and s.status = :expectedStatus")
    int compareAndUpdateStatus(
            @Param("id") Long id,
            @Param("expectedStatus") String expectedStatus,
            @Param("nextStatus") String nextStatus,
            @Param("now") LocalDateTime now);

    long countBySubjectId(Long subjectId);

    void deleteBySubjectId(Long subjectId);
}
