package com.example.httpreading.modules.profile.repository;

import java.util.Optional;

import com.example.httpreading.modules.profile.domain.UserReadingBehaviorProfile;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserReadingBehaviorProfileRepository
        extends JpaRepository<UserReadingBehaviorProfile, Long> {
    Optional<UserReadingBehaviorProfile> findByUserId(Long userId);

    void deleteByUserId(Long userId);
}
