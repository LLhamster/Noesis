package com.example.httpreading.modules.harness.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.modules.harness.domain.Inquiry;

public interface InquiryRepository extends JpaRepository<Inquiry, Long> {
    List<Inquiry> findBySubjectIdOrderByUpdatedAtDesc(Long subjectId);

    List<Inquiry> findByUserIdOrderByUpdatedAtDesc(Long userId);

    Optional<Inquiry> findByIdAndUserId(Long id, Long userId);

    long countBySubjectId(Long subjectId);

    void deleteBySubjectId(Long subjectId);
}
