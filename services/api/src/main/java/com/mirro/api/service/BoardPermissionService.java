package com.mirro.api.service;

import com.mirro.api.domain.BoardEntity;
import com.mirro.api.domain.BoardMemberEntity;
import com.mirro.api.domain.BoardRole;
import com.mirro.api.domain.WorkspaceMemberEntity;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.BoardMemberRepository;
import com.mirro.api.repository.BoardRepository;
import com.mirro.api.repository.WorkspaceMemberRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;
import java.util.UUID;

@Service
public class BoardPermissionService {

    private final BoardRepository boardRepository;
    private final BoardMemberRepository boardMemberRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;

    public BoardPermissionService(
            BoardRepository boardRepository,
            BoardMemberRepository boardMemberRepository,
            WorkspaceMemberRepository workspaceMemberRepository
    ) {
        this.boardRepository = boardRepository;
        this.boardMemberRepository = boardMemberRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
    }

    @Transactional(readOnly = true)
    public Optional<BoardRole> getEffectiveRole(UUID boardId, UUID userId) {
        Optional<BoardEntity> boardOpt = boardRepository.findById(boardId);
        if (boardOpt.isEmpty()) {
            return Optional.empty();
        }

        Optional<BoardMemberEntity> directMember =
                boardMemberRepository.findByIdBoardIdAndIdUserId(boardId, userId);
        if (directMember.isPresent()) {
            return Optional.of(directMember.get().getRole());
        }

        return workspaceMemberRepository
                .findByIdWorkspaceIdAndIdUserId(boardOpt.get().getWorkspaceId(), userId)
                .map(WorkspaceMemberEntity::getRole);
    }

    @Transactional(readOnly = true)
    public BoardRole requireRole(UUID boardId, UUID userId, BoardRole minimumRole) {
        BoardEntity board = boardRepository.findById(boardId)
                .orElseThrow(() -> ApiException.notFound("Board not found"));

        Optional<BoardRole> roleOpt = boardMemberRepository
                .findByIdBoardIdAndIdUserId(boardId, userId)
                .map(BoardMemberEntity::getRole)
                .or(() -> workspaceMemberRepository
                        .findByIdWorkspaceIdAndIdUserId(board.getWorkspaceId(), userId)
                        .map(WorkspaceMemberEntity::getRole));

        if (roleOpt.isEmpty() || !roleOpt.get().isAtLeast(minimumRole)) {
            throw ApiException.forbidden("Insufficient board permissions");
        }

        return roleOpt.get();
    }
}
