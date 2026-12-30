package com.example.httpreading.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.domain.entity.PersonalShelfFolder;

public interface PersonalShelfFolderRepository extends JpaRepository<PersonalShelfFolder, Long> {
    List<PersonalShelfFolder> findByUserIdOrderBySortOrderAscIdAsc(Long userId);

    Optional<PersonalShelfFolder> findByIdAndUserId(Long id, Long userId);

    boolean existsByUserIdAndNameIgnoreCase(Long userId, String name);

    boolean existsByUserIdAndNameIgnoreCaseAndIdNot(Long userId, String name, Long id);
}
