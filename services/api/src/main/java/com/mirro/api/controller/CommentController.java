package com.mirro.api.controller;

import com.mirro.api.dto.Day4Dtos.CommentDto;
import com.mirro.api.dto.Day4Dtos.CreateCommentRequest;
import com.mirro.api.dto.Day4Dtos.ResolveCommentRequest;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.CommentService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/boards/{boardId}/comments")
public class CommentController {

    private final CommentService commentService;

    public CommentController(CommentService commentService) {
        this.commentService = commentService;
    }

    @GetMapping
    public List<CommentDto> listComments(
            @PathVariable UUID boardId,
            @RequestParam(value = "objectId", required = false) String objectId,
            @RequestParam(value = "includeResolved", defaultValue = "true") boolean includeResolved,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return commentService.listComments(boardId, user.id(), objectId, includeResolved);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CommentDto createComment(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) CreateCommentRequest request
    ) {
        return commentService.createComment(boardId, user, request);
    }

    @PatchMapping("/{commentId}/resolve")
    public CommentDto resolveComment(
            @PathVariable UUID boardId,
            @PathVariable UUID commentId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) ResolveCommentRequest request
    ) {
        return commentService.resolveComment(boardId, commentId, user, request);
    }

    @DeleteMapping("/{commentId}")
    public Map<String, Object> deleteComment(
            @PathVariable UUID boardId,
            @PathVariable UUID commentId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        commentService.deleteComment(boardId, commentId, user);
        return Map.of("deleted", true, "id", commentId);
    }
}
