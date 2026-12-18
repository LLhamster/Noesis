package com.example.httpreading.modules.harness.repository;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.httpreading.modules.harness.domain.DialogueMessage;

public interface DialogueMessageRepository extends JpaRepository<DialogueMessage, Long> {
    List<DialogueMessage> findBySessionIdOrderByIdAsc(Long sessionId);

    long countBySessionId(Long sessionId);

    long countBySessionIdAndRole(Long sessionId, String role);

    void deleteBySessionIdIn(Collection<Long> sessionIds);
}
