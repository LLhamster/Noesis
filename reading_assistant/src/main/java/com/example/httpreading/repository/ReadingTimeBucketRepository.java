package com.example.httpreading.repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.user.ReadingTimeBucket;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReadingTimeBucketRepository extends JpaRepository<ReadingTimeBucket, Long> {
    Optional<ReadingTimeBucket> findByUserIdAndBookIdAndDeviceIdAndStatDateAndStatHour(
        Long userId, Long bookId, String deviceId, LocalDate statDate, Integer statHour);

    List<ReadingTimeBucket> findByUserIdAndStatDateBetween(
        Long userId, LocalDate startDate, LocalDate endDate);

    List<ReadingTimeBucket> findByUserId(Long userId);

    List<ReadingTimeBucket> findByUserIdAndBookId(Long userId, Long bookId);
}
