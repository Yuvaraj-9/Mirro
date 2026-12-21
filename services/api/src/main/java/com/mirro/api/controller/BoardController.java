package com.mirro.api.controller;

import com.mirro.api.dto.ApiDtos.*;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.BoardService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/boards")
public class BoardController {

    private final BoardService boardService;

    public BoardController(BoardService boardService) {
        this.boardService = boardService;
    }

    @GetMapping("/{boardId}")
    public BoardDto getBoard(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return boardService.getBoard(boardId, user.id());
    }

    @PatchMapping("/{boardId}")
    public BoardDto updateBoard(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody UpdateBoardRequest request
    ) {
        return boardService.updateBoard(boardId, user.id(), request);
    }

    @DeleteMapping("/{boardId}")
    public Map<String, String> deleteBoard(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        boardService.deleteBoard(boardId, user.id());
        return Map.of("status", "deleted");
    }

    @GetMapping("/{boardId}/members")
    public List<BoardMemberDto> listMembers(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return boardService.listMembers(boardId, user.id());
    }

    @PostMapping("/{boardId}/members")
    public BoardMemberDto upsertMember(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody UpsertBoardMemberRequest request
    ) {
        return boardService.upsertMember(boardId, user.id(), request);
    }

    @DeleteMapping("/{boardId}/members/{userId}")
    public Map<String, String> removeMember(
            @PathVariable UUID boardId,
            @PathVariable UUID userId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        boardService.removeMember(boardId, user.id(), userId);
        return Map.of("status", "removed");
    }

    @PostMapping("/{boardId}/share-links")
    public ShareLinkDto createShareLink(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @Valid @RequestBody CreateShareLinkRequest request
    ) {
        return boardService.createShareLink(boardId, user.id(), request);
    }

    @GetMapping("/{boardId}/share-links")
    public List<ShareLinkDto> listShareLinks(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return boardService.listActiveShareLinks(boardId, user.id());
    }

    @DeleteMapping("/{boardId}/share-links/{linkId}")
    public Map<String, String> deactivateShareLink(
            @PathVariable UUID boardId,
            @PathVariable UUID linkId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        boardService.deactivateShareLink(boardId, user.id(), linkId);
        return Map.of("status", "deactivated");
    }
}
