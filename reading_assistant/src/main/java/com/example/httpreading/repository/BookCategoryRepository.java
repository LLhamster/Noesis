package com.example.httpreading.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.domain.entity.BookCategory;

public interface BookCategoryRepository extends JpaRepository<BookCategory, Long> {
    List<BookCategory> findAllByOrderBySortOrderAscIdAsc();

    Optional<BookCategory> findByName(String name);

    Optional<BookCategory> findBySystemDefaultTrue();

    boolean existsByNameIgnoreCase(String name);

    boolean existsByNameIgnoreCaseAndIdNot(String name, Long id);
}
