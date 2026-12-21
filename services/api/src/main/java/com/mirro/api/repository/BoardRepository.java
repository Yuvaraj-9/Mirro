package com.mirro.api.repository;

import com.mirro.api.domain.BoardEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface BoardRepository extends JpaRepository<BoardEntity, UUID> {
    List<BoardEntity> findByWorkspaceIdOrderByUpdatedAtDesc(UUID workspaceId);
}
