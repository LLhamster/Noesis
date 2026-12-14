package com.example.httpreading.repository;

import java.util.Collection;
import java.util.Optional;
import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.domain.user.Reading;

public interface ReadingRepository extends JpaRepository<Reading, Long>{

    Optional<Reading> findByBookIdAndUserId(Long bookId, Long userId);

    List<Reading> findByUserId(Long userId);

    List<Reading> findByUserIdAndBookIdIn(Long userId, Collection<Long> bookIds);

    List<Reading> findByBookId(Long bookId);

    List<Reading> findByUserIdOrderByUpdatedAtDesc(Long userId, Pageable pageable);

    void deleteByBookId(Long bookId);
}
