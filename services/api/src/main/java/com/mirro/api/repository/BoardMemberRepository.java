package com.mirro.api.repository;

import com.mirro.api.domain.BoardMemberEntity;
import com.mirro.api.domain.BoardMemberId;
import com.mirro.api.domain.BoardRole;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BoardMemberRepository extends JpaRepository<BoardMemberEntity, BoardMemberId> {
    Optional<BoardMemberEntity> findByIdBoardIdAndIdUserId(UUID boardId, UUID userId);
    List<BoardMemberEntity> findByIdBoardIdOrderByAddedAtAsc(UUID boardId);
    long countByIdBoardIdAndRole(UUID boardId, BoardRole role);
}
