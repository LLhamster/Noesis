package com.example.httpreading.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

import com.example.httpreading.domain.user.UserBookDomain;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserBookDomainRepository extends JpaRepository<UserBookDomain, Long> {
    Optional<UserBookDomain> findByUserIdAndBookId(Long userId, Long bookId);

    List<UserBookDomain> findByUserIdAndBookIdIn(Long userId, Collection<Long> bookIds);

    void deleteByUserIdAndBookId(Long userId, Long bookId);
}
