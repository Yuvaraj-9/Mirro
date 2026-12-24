package com.mirro.api.repository;

import com.mirro.api.domain.WorkspaceMemberEntity;
import com.mirro.api.domain.WorkspaceMemberId;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface WorkspaceMemberRepository extends JpaRepository<WorkspaceMemberEntity, WorkspaceMemberId> {
    List<WorkspaceMemberEntity> findByIdUserIdOrderByJoinedAtAsc(UUID userId);
    List<WorkspaceMemberEntity> findByIdWorkspaceId(UUID workspaceId);
    Optional<WorkspaceMemberEntity> findByIdWorkspaceIdAndIdUserId(UUID workspaceId, UUID userId);
}
