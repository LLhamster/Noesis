package com.example.httpreading.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import com.example.httpreading.domain.entity.BookCacheEntry;

public interface BookCacheEntryRepository extends JpaRepository<BookCacheEntry, Long> {

    @Query("SELECT COALESCE(SUM(e.fileSizeBytes), 0) FROM BookCacheEntry e")
    long sumTotalCachedBytes();

    List<BookCacheEntry> findByPinnedFalseOrderByLastAccessedAtAscHitCountAsc();
}
