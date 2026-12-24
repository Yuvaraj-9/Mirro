package com.mirro.api.repository;

import com.mirro.api.domain.BoardVersionEntity;
import com.mirro.api.dto.VersionSummaryProjection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BoardVersionRepository extends JpaRepository<BoardVersionEntity, UUID> {

    @Query("""
            SELECT new com.mirro.api.dto.VersionSummaryProjection(
                v.id, v.boardId, v.label, v.createdBy, v.createdAt
            )
            FROM BoardVersionEntity v
            WHERE v.boardId = :boardId
            ORDER BY v.createdAt DESC
            """)
    List<VersionSummaryProjection> findSummariesByBoardId(@Param("boardId") UUID boardId);

    Optional<BoardVersionEntity> findByIdAndBoardId(UUID id, UUID boardId);
}
