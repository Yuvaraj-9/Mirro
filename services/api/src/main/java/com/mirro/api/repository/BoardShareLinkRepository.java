package com.mirro.api.repository;

import com.mirro.api.domain.BoardShareLinkEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BoardShareLinkRepository extends JpaRepository<BoardShareLinkEntity, UUID> {
    Optional<BoardShareLinkEntity> findByTokenAndIsActiveTrue(String token);
    List<BoardShareLinkEntity> findByBoardIdAndIsActiveTrueOrderByCreatedAtDesc(UUID boardId);
    Optional<BoardShareLinkEntity> findByIdAndBoardId(UUID id, UUID boardId);
}
