package com.example.httpreading.modules.cognition.service;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

import com.example.httpreading.modules.cognition.domain.ConceptEncounter;
import com.example.httpreading.modules.cognition.repository.ConceptEncounterRepository;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.modules.profile.service.BookCategoryService;
import com.example.httpreading.service.ai.AnswerMode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Tracks cross-book concept re-encounters and resolves optional analogy bridge domains
 * strictly for {@link AnswerMode#CONTEXT_ANCHORED_MODEL_KNOWLEDGE} explanations.
 */
@Service
public class CrossBookTransferService {
    public record AnalogyBridgeCandidate(
        String sourceDomain,
        String targetDomain,
        String guidanceHint
    ) {}

    private final ConceptEncounterRepository encounterRepository;
    private final UserReadingBehaviorProfileRepository behaviorProfileRepository;

    public CrossBookTransferService(
            ConceptEncounterRepository encounterRepository,
            UserReadingBehaviorProfileRepository behaviorProfileRepository) {
        this.encounterRepository = encounterRepository;
        this.behaviorProfileRepository = behaviorProfileRepository;
    }

    @Transactional
    public ConceptEncounter recordEncounter(
            Long userId, String rawConcept, Long bookId, String bookTitle, Integer chapterIndex) {
        String normalized = normalizeConcept(rawConcept);
        if (userId == null || bookId == null || normalized.isEmpty()) {
            return null;
        }
        ConceptEncounter entity = encounterRepository
            .findByUserIdAndNormalizedConceptAndBookId(userId, normalized, bookId)
            .orElseGet(() -> {
                ConceptEncounter created = new ConceptEncounter();
                created.setUserId(userId);
                created.setNormalizedConcept(normalized);
                created.setBookId(bookId);
                created.setEncounterCount(0);
                return created;
            });
        entity.setEncounterCount(entity.getEncounterCount() + 1);
        if (bookTitle != null && !bookTitle.isBlank()) {
            entity.setBookTitle(bookTitle.trim());
        }
        if (chapterIndex != null) {
            entity.setChapterIndex(chapterIndex);
        }
        return encounterRepository.save(entity);
    }

    @Transactional(readOnly = true)
    public List<ConceptEncounter> findCrossBookEncounters(
            Long userId, String rawConcept, Long currentBookId) {
        String normalized = normalizeConcept(rawConcept);
        if (userId == null || currentBookId == null || normalized.isEmpty()) {
            return List.of();
        }
        return encounterRepository
            .findByUserIdAndNormalizedConceptAndBookIdNotOrderByLastSeenAtDesc(
                userId, normalized, currentBookId);
    }

    @Transactional(readOnly = true)
    public Optional<AnalogyBridgeCandidate> resolveAnalogyBridge(
            Long userId,
            String currentBookDomain,
            String abstractionLevel,
            AnswerMode answerMode) {
        if (userId == null || answerMode != AnswerMode.CONTEXT_ANCHORED_MODEL_KNOWLEDGE) {
            return Optional.empty();
        }
        if (!BookCategoryService.ABSTRACTION_HIGH.equals(abstractionLevel)) {
            return Optional.empty();
        }
        Optional<UserReadingBehaviorProfile> profileOpt = behaviorProfileRepository.findByUserId(userId);
        if (profileOpt.isEmpty() || !profileOpt.get().isBehaviorTrackingEnabled()) {
            return Optional.empty();
        }
        String rawStrongDomains = profileOpt.get().getStrongCompletionDomains();
        if (rawStrongDomains == null || rawStrongDomains.isBlank()) {
            return Optional.empty();
        }
        return Arrays.stream(rawStrongDomains.split(","))
            .map(String::trim)
            .filter(d -> !d.isEmpty() && !d.equals(currentBookDomain))
            .findFirst()
            .map(sourceDomain -> new AnalogyBridgeCandidate(
                sourceDomain,
                currentBookDomain,
                "可借用读者熟悉的「" + sourceDomain + "」领域机制做辅助类比，但必须明确说明这是辅助理解类比而非本书原文。"));
    }

    public static String normalizeConcept(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
    }
}
