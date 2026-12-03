package com.example.httpreading.domain.user;

import java.time.LocalDate;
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
    name = "reading_chapter_behavior_bucket",
    uniqueConstraints = {
        @UniqueConstraint(
            name = "uk_user_book_chapter_device_date",
            columnNames = {"user_id", "book_id", "chapter_index", "device_id", "stat_date"}
        )
    },
    indexes = {
        @Index(name = "idx_chapter_behavior_user_date", columnList = "user_id, stat_date"),
        @Index(name = "idx_chapter_behavior_user_book_chapter", columnList = "user_id, book_id, chapter_index")
    }
)
public class ReadingChapterBehaviorBucket {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "book_id", nullable = false)
    private Long bookId;

    @Column(name = "chapter_index", nullable = false)
    private Integer chapterIndex;

    @Column(name = "device_id", nullable = false, length = 64)
    private String deviceId;

    @Column(name = "stat_date", nullable = false)
    private LocalDate statDate;

    @Column(name = "effective_duration_seconds", nullable = false)
    private Integer effectiveDurationSeconds = 0;

    @Column(name = "characters_read", nullable = false)
    private Integer charactersRead = 0;

    @Column(name = "backtrack_count", nullable = false)
    private Integer backtrackCount = 0;

    @Column(name = "repeat_dwell_count", nullable = false)
    private Integer repeatDwellCount = 0;

    @Column(name = "toc_jump_count", nullable = false)
    private Integer tocJumpCount = 0;

    @Column(name = "lookup_count", nullable = false)
    private Integer lookupCount = 0;

    @Column(name = "longest_focus_seconds", nullable = false)
    private Integer longestFocusSeconds = 0;

    @Column(name = "viewport_kind", length = 16)
    private String viewportKind;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    @PreUpdate
    void touchUpdatedAt() {
        this.updatedAt = LocalDateTime.now();
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Long getUserId() {
        return userId;
    }

    public void setUserId(Long userId) {
        this.userId = userId;
    }

    public Long getBookId() {
        return bookId;
    }

    public void setBookId(Long bookId) {
        this.bookId = bookId;
    }

    public Integer getChapterIndex() {
        return chapterIndex;
    }

    public void setChapterIndex(Integer chapterIndex) {
        this.chapterIndex = chapterIndex;
    }

    public String getDeviceId() {
        return deviceId;
    }

    public void setDeviceId(String deviceId) {
        this.deviceId = deviceId;
    }

    public LocalDate getStatDate() {
        return statDate;
    }

    public void setStatDate(LocalDate statDate) {
        this.statDate = statDate;
    }

    public Integer getEffectiveDurationSeconds() {
        return effectiveDurationSeconds;
    }

    public void setEffectiveDurationSeconds(Integer effectiveDurationSeconds) {
        this.effectiveDurationSeconds = effectiveDurationSeconds;
    }

    public Integer getCharactersRead() {
        return charactersRead;
    }

    public void setCharactersRead(Integer charactersRead) {
        this.charactersRead = charactersRead;
    }

    public Integer getBacktrackCount() {
        return backtrackCount;
    }

    public void setBacktrackCount(Integer backtrackCount) {
        this.backtrackCount = backtrackCount;
    }

    public Integer getRepeatDwellCount() {
        return repeatDwellCount;
    }

    public void setRepeatDwellCount(Integer repeatDwellCount) {
        this.repeatDwellCount = repeatDwellCount;
    }

    public Integer getTocJumpCount() {
        return tocJumpCount;
    }

    public void setTocJumpCount(Integer tocJumpCount) {
        this.tocJumpCount = tocJumpCount;
    }

    public Integer getLookupCount() {
        return lookupCount;
    }

    public void setLookupCount(Integer lookupCount) {
        this.lookupCount = lookupCount;
    }

    public Integer getLongestFocusSeconds() {
        return longestFocusSeconds;
    }

    public void setLongestFocusSeconds(Integer longestFocusSeconds) {
        this.longestFocusSeconds = longestFocusSeconds;
    }

    public String getViewportKind() {
        return viewportKind;
    }

    public void setViewportKind(String viewportKind) {
        this.viewportKind = viewportKind;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}
