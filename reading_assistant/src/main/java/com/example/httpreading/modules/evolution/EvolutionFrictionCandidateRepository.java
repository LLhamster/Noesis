package com.example.httpreading.modules.evolution;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface EvolutionFrictionCandidateRepository
        extends JpaRepository<EvolutionFrictionCandidate, Long> {
    Optional<EvolutionFrictionCandidate> findByRequestId(String requestId);

    List<EvolutionFrictionCandidate> findTop50ByStatusOrderByCreatedAtDesc(String status);
}
