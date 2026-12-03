package com.example.httpreading.repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.user.ReadingChapterBehaviorBucket;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReadingChapterBehaviorBucketRepository
        extends JpaRepository<ReadingChapterBehaviorBucket, Long> {
    Optional<ReadingChapterBehaviorBucket> findByUserIdAndBookIdAndChapterIndexAndDeviceIdAndStatDate(
        Long userId, Long bookId, Integer chapterIndex, String deviceId, LocalDate statDate);

    List<ReadingChapterBehaviorBucket> findByUserIdAndStatDateGreaterThanEqual(
        Long userId, LocalDate since);

    List<ReadingChapterBehaviorBucket> findByUserIdAndBookIdAndChapterIndex(
        Long userId, Long bookId, Integer chapterIndex);
}
