package com.example.httpreading.modules.profile.domain;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

@Entity
@Table(name = "user_reading_behavior_profile")
public class UserReadingBehaviorProfile {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false, unique = true)
    private Long userId;

    @Column(name = "behavior_tracking_enabled", nullable = false)
    private boolean behaviorTrackingEnabled = true;

    @Column(name = "sample_status", nullable = false, length = 32)
    private String sampleStatus = "INSUFFICIENT_SAMPLE";

    @Column(name = "reading_sample_count", nullable = false)
    private int readingSampleCount;

    @Column(name = "qa_sample_count", nullable = false)
    private int qaSampleCount;

    @Column(name = "baseline_chars_per_minute", nullable = false)
    private double baselineCharsPerMinute;

    @Column(name = "focus_tier", length = 24)
    private String focusTier;

    @Column(name = "lookup_per_k_chars", nullable = false)
    private double lookupPerKChars;

    @Column(name = "note_engagement_ratio", nullable = false)
    private double noteEngagementRatio;

    @Column(name = "early_stop_rate", nullable = false)
    private double earlyStopRate;

    @Column(name = "quick_to_deep_rate", nullable = false)
    private double quickToDeepRate;

    @Column(name = "follow_up_rate", nullable = false)
    private double followUpRate;

    @Column(name = "strong_completion_domains", length = 256)
    private String strongCompletionDomains;

    @Column(name = "high_stall_domains", length = 256)
    private String highStallDomains;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    @PreUpdate
    void touchUpdatedAt() {
        this.updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
    public boolean isBehaviorTrackingEnabled() { return behaviorTrackingEnabled; }
    public void setBehaviorTrackingEnabled(boolean behaviorTrackingEnabled) { this.behaviorTrackingEnabled = behaviorTrackingEnabled; }
    public String getSampleStatus() { return sampleStatus; }
    public void setSampleStatus(String sampleStatus) { this.sampleStatus = sampleStatus; }
    public int getReadingSampleCount() { return readingSampleCount; }
    public void setReadingSampleCount(int readingSampleCount) { this.readingSampleCount = readingSampleCount; }
    public int getQaSampleCount() { return qaSampleCount; }
    public void setQaSampleCount(int qaSampleCount) { this.qaSampleCount = qaSampleCount; }
    public double getBaselineCharsPerMinute() { return baselineCharsPerMinute; }
    public void setBaselineCharsPerMinute(double baselineCharsPerMinute) { this.baselineCharsPerMinute = baselineCharsPerMinute; }
    public String getFocusTier() { return focusTier; }
    public void setFocusTier(String focusTier) { this.focusTier = focusTier; }
    public double getLookupPerKChars() { return lookupPerKChars; }
    public void setLookupPerKChars(double lookupPerKChars) { this.lookupPerKChars = lookupPerKChars; }
    public double getNoteEngagementRatio() { return noteEngagementRatio; }
    public void setNoteEngagementRatio(double noteEngagementRatio) { this.noteEngagementRatio = noteEngagementRatio; }
    public double getEarlyStopRate() { return earlyStopRate; }
    public void setEarlyStopRate(double earlyStopRate) { this.earlyStopRate = earlyStopRate; }
    public double getQuickToDeepRate() { return quickToDeepRate; }
    public void setQuickToDeepRate(double quickToDeepRate) { this.quickToDeepRate = quickToDeepRate; }
    public double getFollowUpRate() { return followUpRate; }
    public void setFollowUpRate(double followUpRate) { this.followUpRate = followUpRate; }
    public String getStrongCompletionDomains() { return strongCompletionDomains; }
    public void setStrongCompletionDomains(String strongCompletionDomains) { this.strongCompletionDomains = strongCompletionDomains; }
    public String getHighStallDomains() { return highStallDomains; }
    public void setHighStallDomains(String highStallDomains) { this.highStallDomains = highStallDomains; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
