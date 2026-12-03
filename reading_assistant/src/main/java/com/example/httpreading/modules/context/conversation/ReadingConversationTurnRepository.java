package com.example.httpreading.modules.context.conversation;

import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ReadingConversationTurnRepository extends JpaRepository<ReadingConversationTurn, Long> {
    Optional<ReadingConversationTurn> findByRequestId(String requestId);

    List<ReadingConversationTurn> findByConversationIdAndIdLessThanOrderByIdDesc(
        String conversationId, Long before, Pageable page);

    List<ReadingConversationTurn> findTop8ByConversationIdAndStatusOrderByIdDesc(
        String conversationId, String status);

    @Query("select count(t) from ReadingConversationTurn t, ReadingConversation c where t.conversationId = c.id and c.userId = :userId")
    long countByUserId(@Param("userId") Long userId);
}
