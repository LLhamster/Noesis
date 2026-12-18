package com.example.httpreading.modules.harness.domain;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

@Entity
@Table(
        name = "dialogue_sessions",
        indexes = {
            @Index(name = "idx_sessions_valve", columnList = "status,last_message_at"),
            @Index(name = "idx_sessions_user_status", columnList = "user_id,status,last_message_at")
        })
public class DialogueSession {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "subject_id")
    private Long subjectId;

    @Column(name = "inquiry_id")
    private Long inquiryId;

    @Column(name = "binding_status", nullable = false, length = 16)
    private String bindingStatus = "pending"; // 'pending' | 'bound' | 'chitchat'

    @Column(name = "last_classified_turn", nullable = false)
    private int lastClassifiedTurn = 0;

    @Column(nullable = false, length = 16)
    private String status = "active"; // 'active' | 'settling' | 'closed'

    @Column(name = "last_message_at", nullable = false)
    private LocalDateTime lastMessageAt;

    @Column(name = "digest_card_json", columnDefinition = "LONGTEXT")
    private String digestCardJson;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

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

    public Long getSubjectId() {
        return subjectId;
    }

    public void setSubjectId(Long subjectId) {
        this.subjectId = subjectId;
    }

    public Long getInquiryId() {
        return inquiryId;
    }

    public void setInquiryId(Long inquiryId) {
        this.inquiryId = inquiryId;
    }

    public String getBindingStatus() {
        return bindingStatus;
    }

    public void setBindingStatus(String bindingStatus) {
        this.bindingStatus = bindingStatus;
    }

    public int getLastClassifiedTurn() {
        return lastClassifiedTurn;
    }

    public void setLastClassifiedTurn(int lastClassifiedTurn) {
        this.lastClassifiedTurn = lastClassifiedTurn;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public LocalDateTime getLastMessageAt() {
        return lastMessageAt;
    }

    public void setLastMessageAt(LocalDateTime lastMessageAt) {
        this.lastMessageAt = lastMessageAt;
    }

    public String getDigestCardJson() {
        return digestCardJson;
    }

    public void setDigestCardJson(String digestCardJson) {
        this.digestCardJson = digestCardJson;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}
