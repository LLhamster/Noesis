package com.example.httpreading.modules.cognition.repository;

import java.util.List;
import java.util.Optional;

import com.example.httpreading.modules.cognition.domain.ConceptEncounter;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ConceptEncounterRepository extends JpaRepository<ConceptEncounter, Long> {
    Optional<ConceptEncounter> findByUserIdAndNormalizedConceptAndBookId(
        Long userId, String normalizedConcept, Long bookId);

    List<ConceptEncounter> findByUserIdAndNormalizedConceptAndBookIdNotOrderByLastSeenAtDesc(
        Long userId, String normalizedConcept, Long currentBookId);
}
