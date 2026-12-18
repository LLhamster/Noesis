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
        name = "inquiries",
        indexes = {
            @Index(name = "idx_inquiries_subject", columnList = "subject_id,updated_at"),
            @Index(name = "idx_inquiries_user", columnList = "user_id,updated_at")
        })
public class Inquiry {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "subject_id", nullable = false)
    private Long subjectId;

    @Column(nullable = false, length = 255)
    private String title;

    @Column(name = "author_thesis", nullable = false, columnDefinition = "TEXT")
    private String authorThesis = "";

    @Column(name = "reader_stance", nullable = false, columnDefinition = "TEXT")
    private String readerStance = "";

    @Column(name = "open_questions_json", nullable = false, columnDefinition = "TEXT")
    private String openQuestionsJson = "[]";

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

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getAuthorThesis() {
        return authorThesis;
    }

    public void setAuthorThesis(String authorThesis) {
        this.authorThesis = authorThesis;
    }

    public String getReaderStance() {
        return readerStance;
    }

    public void setReaderStance(String readerStance) {
        this.readerStance = readerStance;
    }

    public String getOpenQuestionsJson() {
        return openQuestionsJson;
    }

    public void setOpenQuestionsJson(String openQuestionsJson) {
        this.openQuestionsJson = openQuestionsJson;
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
