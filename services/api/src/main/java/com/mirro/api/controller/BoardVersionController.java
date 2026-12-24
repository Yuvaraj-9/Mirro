package com.mirro.api.controller;

import com.mirro.api.dto.Day4Dtos.BoardVersionDto;
import com.mirro.api.dto.Day4Dtos.CreateVersionRequest;
import com.mirro.api.dto.Day4Dtos.RestoreVersionResponse;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.BoardVersionService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/boards/{boardId}/versions")
public class BoardVersionController {

    private final BoardVersionService versionService;

    public BoardVersionController(BoardVersionService versionService) {
        this.versionService = versionService;
    }

    @GetMapping
    public List<BoardVersionDto> listVersions(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return versionService.listVersions(boardId, user.id());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public BoardVersionDto createVersion(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) CreateVersionRequest request
    ) {
        return versionService.createVersion(boardId, user, request);
    }

    @PostMapping("/{versionId}/restore")
    public RestoreVersionResponse restoreVersion(
            @PathVariable UUID boardId,
            @PathVariable UUID versionId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return versionService.restoreVersion(boardId, versionId, user);
    }
}
