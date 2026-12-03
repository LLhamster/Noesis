package com.example.httpreading.modules.context.conversation;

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

@Entity
@Table(
    name = "reading_ai_turn_feedback",
    indexes = {
        @Index(name = "idx_turn_feedback_user_updated", columnList = "user_id, updated_at"),
        @Index(name = "idx_turn_feedback_user_book", columnList = "user_id, book_id")
    }
)
public class ReadingTurnFeedback {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "request_id", nullable = false, unique = true, length = 36)
    private String requestId;

    @Column(name = "turn_id")
    private Long turnId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "book_id", nullable = false)
    private Long bookId;

    @Column(name = "switched_quick_to_deep", nullable = false)
    private boolean switchedQuickToDeep;

    @Column(name = "stopped_stage", length = 32)
    private String stoppedStage;

    @Column(name = "stopped_at_char_count")
    private Integer stoppedAtCharCount;

    @Column(name = "answer_dwell_ms", nullable = false)
    private long answerDwellMs;

    @Column(name = "jumped_to_quote", nullable = false)
    private boolean jumpedToQuote;

    @Column(name = "copied_answer", nullable = false)
    private boolean copiedAnswer;

    @Column(name = "saved_to_note", nullable = false)
    private boolean savedToNote;

    @Column(name = "resumed_reading_after_answer", nullable = false)
    private boolean resumedReadingAfterAnswer;

    @Column(name = "follow_up_request_id", length = 36)
    private String followUpRequestId;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    @PreUpdate
    void touchUpdatedAt() {
        this.updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public Long getTurnId() { return turnId; }
    public void setTurnId(Long turnId) { this.turnId = turnId; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public Long getBookId() { return bookId; }
    public void setBookId(Long bookId) { this.bookId = bookId; }
    public boolean isSwitchedQuickToDeep() { return switchedQuickToDeep; }
    public void setSwitchedQuickToDeep(boolean switchedQuickToDeep) { this.switchedQuickToDeep = switchedQuickToDeep; }
    public String getStoppedStage() { return stoppedStage; }
    public void setStoppedStage(String stoppedStage) { this.stoppedStage = stoppedStage; }
    public Integer getStoppedAtCharCount() { return stoppedAtCharCount; }
    public void setStoppedAtCharCount(Integer stoppedAtCharCount) { this.stoppedAtCharCount = stoppedAtCharCount; }
    public long getAnswerDwellMs() { return answerDwellMs; }
    public void setAnswerDwellMs(long answerDwellMs) { this.answerDwellMs = answerDwellMs; }
    public boolean isJumpedToQuote() { return jumpedToQuote; }
    public void setJumpedToQuote(boolean jumpedToQuote) { this.jumpedToQuote = jumpedToQuote; }
    public boolean isCopiedAnswer() { return copiedAnswer; }
    public void setCopiedAnswer(boolean copiedAnswer) { this.copiedAnswer = copiedAnswer; }
    public boolean isSavedToNote() { return savedToNote; }
    public void setSavedToNote(boolean savedToNote) { this.savedToNote = savedToNote; }
    public boolean isResumedReadingAfterAnswer() { return resumedReadingAfterAnswer; }
    public void setResumedReadingAfterAnswer(boolean resumedReadingAfterAnswer) { this.resumedReadingAfterAnswer = resumedReadingAfterAnswer; }
    public String getFollowUpRequestId() { return followUpRequestId; }
    public void setFollowUpRequestId(String followUpRequestId) { this.followUpRequestId = followUpRequestId; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
