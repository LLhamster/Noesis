package com.example.httpreading.modules.harness.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.example.httpreading.modules.harness.domain.Insight;

public interface InsightRepository extends JpaRepository<Insight, Long> {
    List<Insight> findByInquiryIdOrderByCreatedAtDescIdDesc(Long inquiryId);

    List<Insight> findByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(Long inquiryId, String status);

    Optional<Insight> findFirstByInquiryIdAndStatusOrderByCreatedAtDescIdDesc(Long inquiryId, String status);

    long countByInquiryIdInAndStatus(Collection<Long> inquiryIds, String status);

    @Query("select i.inquiryId from Insight i where i.status = 'active' group by i.inquiryId having count(i.id) > :maxActive")
    List<Long> findInquiryIdsExceedingActiveLimit(@Param("maxActive") long maxActive);

    void deleteByInquiryIdIn(Collection<Long> inquiryIds);
}
