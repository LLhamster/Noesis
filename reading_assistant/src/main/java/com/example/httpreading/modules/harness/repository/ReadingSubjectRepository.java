package com.example.httpreading.modules.harness.repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import com.example.httpreading.modules.harness.domain.ReadingSubject;

public interface ReadingSubjectRepository extends JpaRepository<ReadingSubject, Long> {
    List<ReadingSubject> findByUserIdOrderByUpdatedAtDesc(Long userId);

    List<ReadingSubject> findByUserIdAndTypeOrderByUpdatedAtDesc(Long userId, String type);

    Optional<ReadingSubject> findByIdAndUserId(Long id, Long userId);

    Optional<ReadingSubject> findFirstByUserIdAndStatusAndUpdatedAtGreaterThanEqualOrderByUpdatedAtDesc(
            Long userId, String status, LocalDateTime since);

    @Query("select distinct s.userId from ReadingSubject s where s.type = 'theme'")
    List<Long> findDistinctUserIdsWithThemes();
}
