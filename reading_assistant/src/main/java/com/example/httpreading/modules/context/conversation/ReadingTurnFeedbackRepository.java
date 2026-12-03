package com.example.httpreading.modules.context.conversation;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ReadingTurnFeedbackRepository extends JpaRepository<ReadingTurnFeedback, Long> {
    Optional<ReadingTurnFeedback> findByRequestId(String requestId);

    List<ReadingTurnFeedback> findTop50ByUserIdOrderByUpdatedAtDesc(Long userId);

    List<ReadingTurnFeedback> findByUserIdAndUpdatedAtGreaterThanEqual(
        Long userId, LocalDateTime since);
}
