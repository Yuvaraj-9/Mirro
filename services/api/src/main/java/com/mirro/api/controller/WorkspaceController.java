package com.mirro.api.controller;

import com.mirro.api.dto.ApiDtos.BoardDto;
import com.mirro.api.dto.ApiDtos.CreateBoardRequest;
import com.mirro.api.dto.ApiDtos.CreateWorkspaceRequest;
import com.mirro.api.dto.ApiDtos.WorkspaceDto;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.WorkspaceService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces")
public class WorkspaceController {

    private final WorkspaceService workspaceService;

    public WorkspaceController(WorkspaceService workspaceService) {
        this.workspaceService = workspaceService;
    }

    @GetMapping
    public List<WorkspaceDto> listWorkspaces(@AuthenticationPrincipal AuthenticatedUser user) {
        return workspaceService.listWorkspaces(user.id());
    }

    @PostMapping
    public WorkspaceDto createWorkspace(
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody CreateWorkspaceRequest request
    ) {
        return workspaceService.createWorkspace(user.id(), request);
    }

    @GetMapping("/{workspaceId}/boards")
    public List<BoardDto> listWorkspaceBoards(
            @PathVariable UUID workspaceId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return workspaceService.listWorkspaceBoards(workspaceId, user.id());
    }

    @PostMapping("/{workspaceId}/boards")
    public BoardDto createBoard(
            @PathVariable UUID workspaceId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody CreateBoardRequest request
    ) {
        return workspaceService.createBoard(workspaceId, user.id(), request);
    }
}
