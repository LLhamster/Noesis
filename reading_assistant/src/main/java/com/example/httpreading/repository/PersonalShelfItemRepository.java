package com.example.httpreading.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.example.httpreading.domain.entity.PersonalShelfItem;

public interface PersonalShelfItemRepository extends JpaRepository<PersonalShelfItem, Long> {
    List<PersonalShelfItem> findByUserIdOrderByUpdatedAtDescIdDesc(Long userId);

    Optional<PersonalShelfItem> findByIdAndUserId(Long id, Long userId);

    Optional<PersonalShelfItem> findByUserIdAndItemKey(Long userId, String itemKey);

    @Modifying
    @Query("update PersonalShelfItem i set i.folderId = null, i.updatedAt = :updatedAt where i.userId = :userId and i.folderId = :folderId")
    int clearFolderForUser(@Param("userId") Long userId, @Param("folderId") Long folderId, @Param("updatedAt") java.time.LocalDateTime updatedAt);
}
