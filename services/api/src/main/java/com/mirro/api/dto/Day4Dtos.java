package com.mirro.api.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class Day4Dtos {

    private Day4Dtos() {
    }

    // --- Version History ---
    public record CreateVersionRequest(String label) {}

    public record VersionSummaryProjection(
            UUID id,
            UUID boardId,
            String label,
            UUID createdBy,
            Instant createdAt
    ) {}

    public record BoardVersionDto(
            UUID id,
            UUID boardId,
            String label,
            UUID createdBy,
            String createdByName,
            Instant createdAt
    ) {}

    public record RestoreVersionResponse(
            boolean restored,
            UUID versionId,
            String label
    ) {}

    // --- Comments & Mentions ---
    public record CreateCommentRequest(
            String objectId,
            UUID parentId,
            String content,
            List<UUID> mentionedUserIds
    ) {}

    public record ResolveCommentRequest(Boolean resolved) {}

    public record CommentDto(
            UUID id,
            UUID boardId,
            String objectId,
            UUID parentId,
            UUID authorId,
            String authorName,
            String authorEmail,
            String content,
            boolean resolved,
            Instant createdAt,
            List<UUID> mentionedUserIds
    ) {}

    // --- Notifications ---
    public record NotificationDto(
            UUID id,
            UUID boardId,
            String boardTitle,
            UUID commentId,
            String objectId,
            String message,
            @JsonProperty("isRead") boolean isRead,
            Instant createdAt
    ) {}

    public record NotificationListResponse(
            List<NotificationDto> notifications,
            long unreadCount
    ) {}

    // --- Eval Seed ---
    public record SeedBoardRequest(Integer count) {}

    public record SeedBoardResponse(int seeded, UUID boardId) {}
}
