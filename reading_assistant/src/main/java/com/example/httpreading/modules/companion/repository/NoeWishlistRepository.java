package com.example.httpreading.modules.companion.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.modules.companion.domain.NoeWishlistItem;

public interface NoeWishlistRepository extends JpaRepository<NoeWishlistItem, Long> {
    List<NoeWishlistItem> findByUserIdOrderByCreatedAtDesc(Long userId);

    Optional<NoeWishlistItem> findByUserIdAndTitleIgnoreCase(Long userId, String title);

    Optional<NoeWishlistItem> findByIdAndUserId(Long id, Long userId);
}
