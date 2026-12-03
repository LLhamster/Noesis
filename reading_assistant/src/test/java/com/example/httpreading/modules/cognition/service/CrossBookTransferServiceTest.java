package com.example.httpreading.modules.cognition.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import com.example.httpreading.modules.cognition.domain.ConceptEncounter;
import com.example.httpreading.modules.cognition.repository.ConceptEncounterRepository;
import com.example.httpreading.modules.cognition.service.CrossBookTransferService.AnalogyBridgeCandidate;
import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.modules.profile.service.BookCategoryService;
import com.example.httpreading.service.ai.AnswerMode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class CrossBookTransferServiceTest {
    @Mock private ConceptEncounterRepository encounterRepository;
    @Mock private UserReadingBehaviorProfileRepository behaviorProfileRepository;

    private CrossBookTransferService service;

    @BeforeEach
    void setUp() {
        service = new CrossBookTransferService(encounterRepository, behaviorProfileRepository);
    }

    @Test
    void recordsEncounterAndFindsOnlyOtherBookReencounters() {
        when(encounterRepository.findByUserIdAndNormalizedConceptAndBookId(1L, "差序格局", 20L))
            .thenReturn(Optional.empty());
        when(encounterRepository.save(any(ConceptEncounter.class))).thenAnswer(inv -> inv.getArgument(0));

        ConceptEncounter saved = service.recordEncounter(1L, " 差序格局 ", 20L, "乡土中国", 4);
        assertEquals(1, saved.getEncounterCount());
        assertEquals("差序格局", saved.getNormalizedConcept());

        ConceptEncounter otherBook = new ConceptEncounter();
        otherBook.setBookId(10L);
        otherBook.setBookTitle("中国社会结构");
        when(encounterRepository.findByUserIdAndNormalizedConceptAndBookIdNotOrderByLastSeenAtDesc(
            1L, "差序格局", 20L)).thenReturn(List.of(otherBook));

        List<ConceptEncounter> cross = service.findCrossBookEncounters(1L, "差序格局", 20L);
        assertEquals(1, cross.size());
        assertEquals(10L, cross.get(0).getBookId());
    }

    @Test
    void resolvesAnalogyBridgeOnlyForHighAbstractionContextAnchoredQuestions() {
        UserReadingBehaviorProfile profile = new UserReadingBehaviorProfile();
        profile.setBehaviorTrackingEnabled(true);
        profile.setStrongCompletionDomains("历史,技术");
        when(behaviorProfileRepository.findByUserId(1L)).thenReturn(Optional.of(profile));

        Optional<AnalogyBridgeCandidate> bridge = service.resolveAnalogyBridge(
            1L, "社会学", BookCategoryService.ABSTRACTION_HIGH, AnswerMode.CONTEXT_ANCHORED_MODEL_KNOWLEDGE);
        assertTrue(bridge.isPresent());
        assertEquals("历史", bridge.get().sourceDomain());
        assertTrue(bridge.get().guidanceHint().contains("非本书原文"));

        // Strictly disabled for TEXT_ONLY and EXTERNAL_SEARCH_REQUIRED
        assertTrue(service.resolveAnalogyBridge(
            1L, "社会学", BookCategoryService.ABSTRACTION_HIGH, AnswerMode.TEXT_ONLY).isEmpty());
        assertTrue(service.resolveAnalogyBridge(
            1L, "社会学", BookCategoryService.ABSTRACTION_HIGH, AnswerMode.EXTERNAL_SEARCH_REQUIRED).isEmpty());
    }
}
