package com.mirro.api.service;

import com.mirro.api.domain.*;
import com.mirro.api.dto.ApiDtos.BoardDto;
import com.mirro.api.dto.ApiDtos.CreateBoardRequest;
import com.mirro.api.dto.ApiDtos.CreateWorkspaceRequest;
import com.mirro.api.dto.ApiDtos.WorkspaceDto;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.BoardMemberRepository;
import com.mirro.api.repository.BoardRepository;
import com.mirro.api.repository.WorkspaceMemberRepository;
import com.mirro.api.repository.WorkspaceRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class WorkspaceService {

    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final BoardRepository boardRepository;
    private final BoardMemberRepository boardMemberRepository;

    public WorkspaceService(
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository workspaceMemberRepository,
            BoardRepository boardRepository,
            BoardMemberRepository boardMemberRepository
    ) {
        this.workspaceRepository = workspaceRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.boardRepository = boardRepository;
        this.boardMemberRepository = boardMemberRepository;
    }

    @Transactional(readOnly = true)
    public List<WorkspaceDto> listWorkspaces(UUID userId) {
        List<WorkspaceMemberEntity> memberships = workspaceMemberRepository.findByIdUserIdOrderByJoinedAtAsc(userId);
        if (memberships.isEmpty()) {
            return List.of();
        }

        List<UUID> workspaceIds = memberships.stream()
                .map(m -> m.getId().getWorkspaceId())
                .toList();

        Map<UUID, WorkspaceEntity> workspaceMap = workspaceRepository.findAllById(workspaceIds).stream()
                .collect(Collectors.toMap(WorkspaceEntity::getId, Function.identity()));

        List<WorkspaceDto> result = new ArrayList<>();
        for (WorkspaceMemberEntity membership : memberships) {
            WorkspaceEntity ws = workspaceMap.get(membership.getId().getWorkspaceId());
            if (ws != null) {
                result.add(new WorkspaceDto(
                        ws.getId(),
                        ws.getName(),
                        ws.getOwnerId(),
                        membership.getRole(),
                        ws.getCreatedAt()
                ));
            }
        }
        return result;
    }

    @Transactional
    public WorkspaceDto createWorkspace(UUID userId, CreateWorkspaceRequest request) {
        WorkspaceEntity workspace = workspaceRepository.save(
                new WorkspaceEntity(request.name().trim(), userId)
        );
        workspaceMemberRepository.save(
                new WorkspaceMemberEntity(workspace.getId(), userId, BoardRole.OWNER)
        );
        return new WorkspaceDto(
                workspace.getId(),
                workspace.getName(),
                workspace.getOwnerId(),
                BoardRole.OWNER,
                workspace.getCreatedAt()
        );
    }

    @Transactional(readOnly = true)
    public List<BoardDto> listWorkspaceBoards(UUID workspaceId, UUID userId) {
        if (!workspaceRepository.existsById(workspaceId)) {
            throw ApiException.notFound("Workspace not found");
        }

        WorkspaceMemberEntity workspaceMembership = workspaceMemberRepository
                .findByIdWorkspaceIdAndIdUserId(workspaceId, userId)
                .orElseThrow(() -> ApiException.forbidden("Not a member of this workspace"));

        List<BoardEntity> boards = boardRepository.findByWorkspaceIdOrderByUpdatedAtDesc(workspaceId);
        List<BoardDto> dtos = new ArrayList<>(boards.size());
        for (BoardEntity board : boards) {
            BoardRole effectiveRole = boardMemberRepository
                    .findByIdBoardIdAndIdUserId(board.getId(), userId)
                    .map(BoardMemberEntity::getRole)
                    .orElse(workspaceMembership.getRole());

            dtos.add(new BoardDto(
                    board.getId(),
                    board.getWorkspaceId(),
                    board.getTitle(),
                    effectiveRole,
                    board.getCreatedAt(),
                    board.getUpdatedAt()
            ));
        }
        return dtos;
    }

    @Transactional
    public BoardDto createBoard(UUID workspaceId, UUID userId, CreateBoardRequest request) {
        if (!workspaceRepository.existsById(workspaceId)) {
            throw ApiException.notFound("Workspace not found");
        }

        WorkspaceMemberEntity membership = workspaceMemberRepository
                .findByIdWorkspaceIdAndIdUserId(workspaceId, userId)
                .orElseThrow(() -> ApiException.forbidden("Not a member of this workspace"));

        if (!membership.getRole().isAtLeast(BoardRole.EDITOR)) {
            throw ApiException.forbidden("Workspace editor or owner role required to create boards");
        }

        BoardEntity board = boardRepository.save(
                new BoardEntity(workspaceId, request.title().trim(), userId)
        );
        boardMemberRepository.save(
                new BoardMemberEntity(board.getId(), userId, BoardRole.OWNER)
        );

        return new BoardDto(
                board.getId(),
                board.getWorkspaceId(),
                board.getTitle(),
                BoardRole.OWNER,
                board.getCreatedAt(),
                board.getUpdatedAt()
        );
    }
}
