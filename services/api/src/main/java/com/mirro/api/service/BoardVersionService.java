package com.mirro.api.service;

import com.mirro.api.domain.BoardRole;
import com.mirro.api.domain.BoardVersionEntity;
import com.mirro.api.domain.UserEntity;
import com.mirro.api.dto.Day4Dtos.BoardVersionDto;
import com.mirro.api.dto.Day4Dtos.CreateVersionRequest;
import com.mirro.api.dto.Day4Dtos.RestoreVersionResponse;
import com.mirro.api.dto.VersionSummaryProjection;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.BoardVersionRepository;
import com.mirro.api.repository.UserRepository;
import com.mirro.api.security.AuthenticatedUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class BoardVersionService {

    private static final DateTimeFormatter IST_FMT = DateTimeFormatter
            .ofPattern("yyyy-MM-dd HH:mm:ss 'IST'")
            .withZone(ZoneId.of("Asia/Kolkata"));

    private final BoardVersionRepository versionRepository;
    private final UserRepository userRepository;
    private final BoardPermissionService permissionService;
    private final SyncBridgeService syncBridgeService;

    public BoardVersionService(
            BoardVersionRepository versionRepository,
            UserRepository userRepository,
            BoardPermissionService permissionService,
            SyncBridgeService syncBridgeService
    ) {
        this.versionRepository = versionRepository;
        this.userRepository = userRepository;
        this.permissionService = permissionService;
        this.syncBridgeService = syncBridgeService;
    }

    @Transactional(readOnly = true)
    public List<BoardVersionDto> listVersions(UUID boardId, UUID userId) {
        permissionService.requireRole(boardId, userId, BoardRole.VIEWER);

        List<VersionSummaryProjection> summaries = versionRepository.findSummariesByBoardId(boardId);
        if (summaries.isEmpty()) {
            return List.of();
        }

        Set<UUID> authorIds = summaries.stream()
                .map(VersionSummaryProjection::createdBy)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());

        Map<UUID, String> userNames = userRepository.findAllById(authorIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, UserEntity::getName));

        return summaries.stream()
                .map(v -> new BoardVersionDto(
                        v.id(),
                        v.boardId(),
                        v.label(),
                        v.createdBy(),
                        v.createdBy() != null ? userNames.getOrDefault(v.createdBy(), "Collaborator") : "System",
                        v.createdAt()
                ))
                .toList();
    }

    @Transactional
    public BoardVersionDto createVersion(
            UUID boardId,
            AuthenticatedUser actor,
            CreateVersionRequest request
    ) {
        permissionService.requireRole(boardId, actor.id(), BoardRole.EDITOR);

        String label = (request != null && request.label() != null && !request.label().trim().isEmpty())
                ? request.label().trim()
                : "Checkpoint " + IST_FMT.format(Instant.now());

        if (label.length() > 255) {
            label = label.substring(0, 255);
        }

        byte[] snapshotBytes = syncBridgeService.getBoardSnapshot(boardId);
        BoardVersionEntity saved = versionRepository.save(
                new BoardVersionEntity(boardId, label, snapshotBytes, actor.id())
        );

        String actorName = userRepository.findById(actor.id())
                .map(UserEntity::getName)
                .orElse(actor.name());

        syncBridgeService.broadcastBoardEvent(boardId, Map.of(
                "type", "VERSION_CREATED",
                "boardId", boardId.toString(),
                "versionId", saved.getId().toString(),
                "label", saved.getLabel()
        ));

        return new BoardVersionDto(
                saved.getId(),
                saved.getBoardId(),
                saved.getLabel(),
                saved.getCreatedBy(),
                actorName,
                saved.getCreatedAt()
        );
    }

    @Transactional
    public RestoreVersionResponse restoreVersion(
            UUID boardId,
            UUID versionId,
            AuthenticatedUser actor
    ) {
        permissionService.requireRole(boardId, actor.id(), BoardRole.EDITOR);

        BoardVersionEntity target = versionRepository.findByIdAndBoardId(versionId, boardId)
                .orElseThrow(() -> ApiException.notFound("Version not found on this board"));

        // Auto-save safety checkpoint of the current live board before restoring
        byte[] liveSnapshot = syncBridgeService.getBoardSnapshot(boardId);
        String backupLabel = "Auto-backup before restoring: " + target.getLabel();
        if (backupLabel.length() > 255) {
            backupLabel = backupLabel.substring(0, 255);
        }
        versionRepository.save(new BoardVersionEntity(
                boardId,
                backupLabel,
                liveSnapshot,
                actor.id()
        ));

        String actorName = userRepository.findById(actor.id())
                .map(UserEntity::getName)
                .orElse(actor.name());

        syncBridgeService.restoreBoardSnapshot(
                boardId,
                target.getSnapshotData(),
                actorName,
                target.getLabel()
        );

        return new RestoreVersionResponse(true, target.getId(), target.getLabel());
    }
}
