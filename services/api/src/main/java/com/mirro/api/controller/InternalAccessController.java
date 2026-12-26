package com.mirro.api.controller;

import com.mirro.api.domain.BoardRole;
import com.mirro.api.domain.UserEntity;
import com.mirro.api.dto.ApiDtos.InternalAccessResponse;
import com.mirro.api.dto.Day4Dtos.CommentDto;
import com.mirro.api.dto.Day4Dtos.CreateCommentRequest;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.UserRepository;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.BoardPermissionService;
import com.mirro.api.service.CommentService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@RestController
@RequestMapping("/api/internal")
public class InternalAccessController {

    private final BoardPermissionService permissionService;
    private final CommentService commentService;
    private final UserRepository userRepository;
    private final byte[] expectedSecretBytes;

    public InternalAccessController(
            BoardPermissionService permissionService,
            CommentService commentService,
            UserRepository userRepository,
            @Value("${app.internal.secret}") String internalSecret
    ) {
        this.permissionService = permissionService;
        this.commentService = commentService;
        this.userRepository = userRepository;
        this.expectedSecretBytes = internalSecret.getBytes(StandardCharsets.UTF_8);
    }

    private void verifySecret(String providedSecret) {
        if (providedSecret == null || !MessageDigest.isEqual(
                expectedSecretBytes,
                providedSecret.getBytes(StandardCharsets.UTF_8)
        )) {
            throw ApiException.unauthorized("Invalid or missing internal secret");
        }
    }

    @GetMapping("/boards/{boardId}/access")
    public InternalAccessResponse checkBoardAccess(
            @PathVariable UUID boardId,
            @RequestParam("userId") UUID userId,
            @RequestHeader(value = "X-Internal-Secret", required = false) String providedSecret
    ) {
        verifySecret(providedSecret);

        Optional<BoardRole> roleOpt = permissionService.getEffectiveRole(boardId, userId);
        return roleOpt
                .map(role -> new InternalAccessResponse(true, role))
                .orElseGet(() -> new InternalAccessResponse(false, null));
    }

    public record InternalCreateCommentRequest(
            UUID authorId,
            String objectId,
            UUID parentId,
            String content
    ) {}

    @PostMapping("/boards/{boardId}/comments")
    @ResponseStatus(HttpStatus.CREATED)
    public CommentDto createInternalComment(
            @PathVariable UUID boardId,
            @RequestHeader(value = "X-Internal-Secret", required = false) String providedSecret,
            @RequestBody InternalCreateCommentRequest request
    ) {
        verifySecret(providedSecret);

        if (request == null || request.authorId() == null) {
            throw ApiException.badRequest("authorId is required");
        }
        UserEntity author = userRepository.findById(request.authorId())
                .orElseThrow(() -> ApiException.notFound("Author user not found"));

        AuthenticatedUser authUser = new AuthenticatedUser(
                author.getId(),
                author.getEmail(),
                author.getName()
        );
        return commentService.createComment(
                boardId,
                authUser,
                new CreateCommentRequest(
                        request.objectId(),
                        request.parentId(),
                        request.content(),
                        List.of()
                )
        );
    }
}
