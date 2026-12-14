package com.example.httpreading.domain.entity;
import java.time.LocalDateTime;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;


@Entity
@Table(name = "book")
public class Books {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String title;

    private String author;

    @Column(name = "cover_url")
    private String coverUrl;

    @Column(columnDefinition = "text")
    private String intro;

    private String status;

    @Column(name = "created_at")
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @Column(name = "source_file_path")
    private String sourceFilePath;

    @Column(name = "source_format")
    private String sourceFormat;

    @Column(name = "source_hash", length = 64, unique = true)
    private String sourceHash;

    @Column(name = "source_original_name")
    private String sourceOriginalName;

    @Column(name = "cloud_drive_path", length = 512, unique = true)
    private String cloudDrivePath;

    @Column(name = "cloud_owner_id")
    private Long cloudOwnerId;

    @JsonIgnore
    public Long getCloudOwnerId() {
        return cloudOwnerId;
    }

    public void setCloudOwnerId(Long cloudOwnerId) {
        this.cloudOwnerId = cloudOwnerId;
    }

    @JsonIgnore
    public String getCloudDrivePath() {
        return cloudDrivePath;
    }

    public void setCloudDrivePath(String cloudDrivePath) {
        this.cloudDrivePath = cloudDrivePath;
    }

    @Column(name = "parse_status")
    private String parseStatus;

    @Column(name = "parse_error", columnDefinition = "text")
    private String parseError;

    @Column(length = 32)
    private String domain;

    @Column(name = "writing_style", length = 24)
    private String writingStyle;

    @Column(name = "abstraction_level", length = 16)
    private String abstractionLevel;

    @Column(name = "domain_updated_at")
    private LocalDateTime domainUpdatedAt;

    @Column(name = "category_id")
    private Long categoryId;

    @Column(name = "category_source", length = 16)
    private String categorySource;

    public Long getId(){
        return this.id;
    }

    public void setId(Long id){
        this.id = id;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }


    public String getAuthor() {
        return author;
    }

    public void setAuthor(String author) {
        this.author = author;
    }

    public String getCoverUrl() {
        return coverUrl;
    }

    public void setCoverUrl(String coverUrl) {
        this.coverUrl = coverUrl;
    }

    public String getIntro() {
        return intro;
    }

    public void setIntro(String intro) {
        this.intro = intro;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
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

    public String getSourceFilePath() {
        return sourceFilePath;
    }

    public void setSourceFilePath(String sourceFilePath) {
        this.sourceFilePath = sourceFilePath;
    }

    public String getSourceFormat() {
        return sourceFormat;
    }

    public void setSourceFormat(String sourceFormat) {
        this.sourceFormat = sourceFormat;
    }

    public String getSourceHash() {
        return sourceHash;
    }

    public void setSourceHash(String sourceHash) {
        this.sourceHash = sourceHash;
    }

    public String getSourceOriginalName() {
        return sourceOriginalName;
    }

    public void setSourceOriginalName(String sourceOriginalName) {
        this.sourceOriginalName = sourceOriginalName;
    }

    public String getParseStatus() {
        return parseStatus;
    }

    public void setParseStatus(String parseStatus) {
        this.parseStatus = parseStatus;
    }

    public String getParseError() {
        return parseError;
    }

    public void setParseError(String parseError) {
        this.parseError = parseError;
    }

    public String getDomain() {
        return domain;
    }

    public void setDomain(String domain) {
        this.domain = domain;
    }

    public String getWritingStyle() {
        return writingStyle;
    }

    public void setWritingStyle(String writingStyle) {
        this.writingStyle = writingStyle;
    }

    public String getAbstractionLevel() {
        return abstractionLevel;
    }

    public void setAbstractionLevel(String abstractionLevel) {
        this.abstractionLevel = abstractionLevel;
    }

    public LocalDateTime getDomainUpdatedAt() {
        return domainUpdatedAt;
    }

    public void setDomainUpdatedAt(LocalDateTime domainUpdatedAt) {
        this.domainUpdatedAt = domainUpdatedAt;
    }

    public Long getCategoryId() {
        return categoryId;
    }

    public void setCategoryId(Long categoryId) {
        this.categoryId = categoryId;
    }

    public String getCategorySource() {
        return categorySource;
    }

    public void setCategorySource(String categorySource) {
        this.categorySource = categorySource;
    }
}
