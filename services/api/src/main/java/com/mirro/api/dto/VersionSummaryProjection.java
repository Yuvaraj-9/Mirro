package com.mirro.api.dto;

import java.time.Instant;
import java.util.UUID;

public record VersionSummaryProjection(
        UUID id,
        UUID boardId,
        String label,
        UUID createdBy,
        Instant createdAt
) {
}
