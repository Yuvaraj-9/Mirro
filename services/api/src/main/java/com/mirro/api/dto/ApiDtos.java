package com.mirro.api.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.mirro.api.domain.BoardRole;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

public final class ApiDtos {

    private ApiDtos() {
    }

    public record ErrorResponse(String error, int status) {}

    public record HealthResponse(String status) {}

    // --- Auth ---
    public record RegisterRequest(
            @NotBlank(message = "Email is required")
            @Email(message = "Valid email is required")
            @Size(max = 255)
            String email,

            @NotBlank(message = "Name is required")
            @Size(max = 150)
            String name,

            @NotBlank(message = "Password is required")
            @Size(min = 6, max = 128, message = "Password must be between 6 and 128 characters")
            String password
    ) {}

    public record LoginRequest(
            @NotBlank(message = "Email is required")
            @Email(message = "Valid email is required")
            String email,

            @NotBlank(message = "Password is required")
            String password
    ) {}

    public record UserDto(UUID id, String email, String name) {}

    public record AuthResponse(String token, UserDto user) {}

    // --- Workspaces ---
    public record CreateWorkspaceRequest(
            @NotBlank(message = "Workspace name is required")
            @Size(max = 200)
            String name
    ) {}

    public record WorkspaceDto(
            UUID id,
            String name,
            UUID ownerId,
            BoardRole myRole,
            Instant createdAt
    ) {}

    // --- Boards ---
    public record CreateBoardRequest(
            @NotBlank(message = "Board title is required")
            @Size(max = 255)
            String title
    ) {}

    public record UpdateBoardRequest(
            @NotBlank(message = "Board title is required")
            @Size(max = 255)
            String title
    ) {}

    public record BoardDto(
            UUID id,
            UUID workspaceId,
            String title,
            BoardRole myRole,
            Instant createdAt,
            Instant updatedAt
    ) {}

    // --- Board Members ---
    public record UpsertBoardMemberRequest(
            @NotBlank(message = "Member email is required")
            @Email(message = "Valid email is required")
            String email,

            @NotNull(message = "Role is required")
            BoardRole role
    ) {}

    public record BoardMemberDto(
            UUID userId,
            String email,
            String name,
            BoardRole role,
            Instant addedAt
    ) {}

    // --- Share Links ---
    public record CreateShareLinkRequest(
            @NotNull(message = "Role is required")
            BoardRole role
    ) {}

    public record ShareLinkDto(
            UUID id,
            String token,
            BoardRole role,
            @JsonProperty("isActive") boolean isActive,
            Instant createdAt
    ) {}

    public record JoinShareLinkResponse(
            UUID boardId,
            BoardRole role
    ) {}

    // --- Internal Access Check ---
    public record InternalAccessResponse(
            boolean allowed,
            BoardRole role
    ) {}

    // --- Mandatory Eval Hook ---
    public record EvalSessionResponse(
            @JsonProperty("board_id") UUID boardId,
            @JsonProperty("owner_token") String ownerToken,
            @JsonProperty("editor_token") String editorToken,
            @JsonProperty("commenter_token") String commenterToken,
            @JsonProperty("viewer_token") String viewerToken
    ) {}
}
