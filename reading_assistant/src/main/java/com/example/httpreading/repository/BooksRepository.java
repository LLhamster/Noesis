package com.example.httpreading.repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;

import com.example.httpreading.domain.entity.Books;

public interface BooksRepository extends JpaRepository<Books, Long> {
    public Page<Books> findByTitleContainingIgnoreCaseOrAuthorContainingIgnoreCase(
        String titleKey,
        String authorKey,
        Pageable pageable
    );
    public Page<Books> findByStatus(String status, Pageable pageable);

    Optional<Books> findBySourceHash(String sourceHash);

    Optional<Books> findByCloudDrivePath(String cloudDrivePath);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select book from Books book where book.id = :id")
    Optional<Books> findBookForConversationUpdate(Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select book from Books book where book.id = :id and (book.cloudDrivePath is not null or book.sourceFilePath is not null)")
    Optional<Books> findBookForIndexUpdate(Long id);

    @Query("""
            select book from Books book
            where book.sourceFilePath is not null
              and lower(book.sourceFormat) in ('epub', 'pdf')
              and (
                :categoryId is null
                or book.categoryId = :categoryId
                or (:isOtherCategory = true and book.categoryId is null)
              )
              and (
                :keyword is null
                or lower(coalesce(book.title, '')) like lower(concat('%', :keyword, '%'))
                or lower(coalesce(book.author, '')) like lower(concat('%', :keyword, '%'))
              )
            """)
    Page<Books> findVisibleAdminBooks(
            @Param("categoryId") Long categoryId,
            @Param("isOtherCategory") boolean isOtherCategory,
            @Param("keyword") String keyword,
            Pageable pageable);

    @Query("""
            select book.categoryId, count(book) from Books book
            where book.sourceFilePath is not null
              and lower(book.sourceFormat) in ('epub', 'pdf')
            group by book.categoryId
            """)
    List<Object[]> countVisibleAdminBooksByCategory();

    @Query("""
            select book from Books book
            where (book.categoryId is null or book.categoryId = :otherCategoryId)
              and (book.categorySource is null or book.categorySource = 'DEFAULT')
            order by book.id asc
            """)
    List<Books> findPendingOtherCategoryBooks(@Param("otherCategoryId") Long otherCategoryId);

    @Query("""
            select book from Books book
            where (book.categoryId is null or book.categoryId = :otherCategoryId)
              and (book.categorySource is null or book.categorySource <> 'MANUAL')
            order by book.id asc
            """)
    List<Books> findOtherCategoryBooksForManualClassify(@Param("otherCategoryId") Long otherCategoryId);

    @Modifying
    @Query("""
            update Books book
            set book.categoryId = :targetCategoryId,
                book.categorySource = 'DEFAULT',
                book.updatedAt = :updatedAt
            where book.categoryId = :sourceCategoryId
            """)
    int reassignCategory(
            @Param("sourceCategoryId") Long sourceCategoryId,
            @Param("targetCategoryId") Long targetCategoryId,
            @Param("updatedAt") LocalDateTime updatedAt);
    
}
