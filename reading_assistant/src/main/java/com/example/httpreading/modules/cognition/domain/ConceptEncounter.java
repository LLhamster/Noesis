package com.example.httpreading.modules.cognition.domain;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(
    name = "cognition_concept_encounter",
    uniqueConstraints = {
        @UniqueConstraint(
            name = "uk_user_concept_book",
            columnNames = {"user_id", "normalized_concept", "book_id"}
        )
    },
    indexes = {
        @Index(name = "idx_concept_encounter_user_concept", columnList = "user_id, normalized_concept")
    }
)
public class ConceptEncounter {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "normalized_concept", nullable = false, length = 128)
    private String normalizedConcept;

    @Column(name = "book_id", nullable = false)
    private Long bookId;

    @Column(name = "book_title", length = 256)
    private String bookTitle;

    @Column(name = "chapter_index")
    private Integer chapterIndex;

    @Column(name = "encounter_count", nullable = false)
    private int encounterCount = 1;

    @Column(name = "first_seen_at", nullable = false)
    private LocalDateTime firstSeenAt;

    @Column(name = "last_seen_at", nullable = false)
    private LocalDateTime lastSeenAt;

    @PrePersist
    void prePersist() {
        LocalDateTime now = LocalDateTime.now();
        if (firstSeenAt == null) firstSeenAt = now;
        lastSeenAt = now;
        if (encounterCount < 1) encounterCount = 1;
    }

    @PreUpdate
    void preUpdate() {
        lastSeenAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public String getNormalizedConcept() { return normalizedConcept; }
    public void setNormalizedConcept(String normalizedConcept) { this.normalizedConcept = normalizedConcept; }
    public Long getBookId() { return bookId; }
    public void setBookId(Long bookId) { this.bookId = bookId; }
    public String getBookTitle() { return bookTitle; }
    public void setBookTitle(String bookTitle) { this.bookTitle = bookTitle; }
    public Integer getChapterIndex() { return chapterIndex; }
    public void setChapterIndex(Integer chapterIndex) { this.chapterIndex = chapterIndex; }
    public int getEncounterCount() { return encounterCount; }
    public void setEncounterCount(int encounterCount) { this.encounterCount = encounterCount; }
    public LocalDateTime getFirstSeenAt() { return firstSeenAt; }
    public void setFirstSeenAt(LocalDateTime firstSeenAt) { this.firstSeenAt = firstSeenAt; }
    public LocalDateTime getLastSeenAt() { return lastSeenAt; }
    public void setLastSeenAt(LocalDateTime lastSeenAt) { this.lastSeenAt = lastSeenAt; }
}
