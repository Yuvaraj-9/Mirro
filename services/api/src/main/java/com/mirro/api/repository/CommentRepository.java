package com.mirro.api.repository;

import com.mirro.api.domain.CommentEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CommentRepository extends JpaRepository<CommentEntity, UUID> {
    List<CommentEntity> findByBoardIdOrderByCreatedAtAsc(UUID boardId);
    Optional<CommentEntity> findByIdAndBoardId(UUID id, UUID boardId);
}
