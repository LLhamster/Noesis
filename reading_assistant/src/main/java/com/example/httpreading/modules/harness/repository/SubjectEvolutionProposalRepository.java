package com.example.httpreading.modules.harness.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.modules.harness.domain.SubjectEvolutionProposal;

public interface SubjectEvolutionProposalRepository extends JpaRepository<SubjectEvolutionProposal, Long> {
    List<SubjectEvolutionProposal> findByUserIdAndStatusOrderByCreatedAtDesc(Long userId, String status);

    Optional<SubjectEvolutionProposal> findByIdAndUserId(Long id, Long userId);

    List<SubjectEvolutionProposal> findByUserIdAndStatusAndSourceSubjectId(
            Long userId, String status, Long sourceSubjectId);

    List<SubjectEvolutionProposal> findByUserIdAndStatusAndTargetSubjectId(
            Long userId, String status, Long targetSubjectId);
}
