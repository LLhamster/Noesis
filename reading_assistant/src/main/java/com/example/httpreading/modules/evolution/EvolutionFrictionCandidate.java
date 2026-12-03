package com.example.httpreading.modules.evolution;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

@Entity
@Table(
    name = "evolution_friction_candidate",
    indexes = {
        @Index(name = "idx_friction_candidate_status_created", columnList = "status, created_at")
    }
)
public class EvolutionFrictionCandidate {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "request_id", nullable = false, unique = true, length = 36)
    private String requestId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "book_id", nullable = false)
    private Long bookId;

    @Column(name = "friction_reason", nullable = false, length = 64)
    private String frictionReason;

    @Column(name = "stopped_stage", length = 32)
    private String stoppedStage;

    @Column(name = "stopped_at_char_count")
    private Integer stoppedAtCharCount;

    @Column(name = "switched_quick_to_deep", nullable = false)
    private boolean switchedQuickToDeep;

    @Column(name = "status", nullable = false, length = 24)
    private String status = "PENDING";

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @PrePersist
    void prePersist() {
        this.createdAt = LocalDateTime.now();
        if (this.status == null || this.status.isBlank()) {
            this.status = "PENDING";
        }
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getRequestId() { return requestId; }
    public void setRequestId(String requestId) { this.requestId = requestId; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public Long getBookId() { return bookId; }
    public void setBookId(Long bookId) { this.bookId = bookId; }
    public String getFrictionReason() { return frictionReason; }
    public void setFrictionReason(String frictionReason) { this.frictionReason = frictionReason; }
    public String getStoppedStage() { return stoppedStage; }
    public void setStoppedStage(String stoppedStage) { this.stoppedStage = stoppedStage; }
    public Integer getStoppedAtCharCount() { return stoppedAtCharCount; }
    public void setStoppedAtCharCount(Integer stoppedAtCharCount) { this.stoppedAtCharCount = stoppedAtCharCount; }
    public boolean isSwitchedQuickToDeep() { return switchedQuickToDeep; }
    public void setSwitchedQuickToDeep(boolean switchedQuickToDeep) { this.switchedQuickToDeep = switchedQuickToDeep; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
}
