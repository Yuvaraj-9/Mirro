package com.mirro.api.controller;

import com.mirro.api.domain.BoardRole;
import com.mirro.api.exception.ApiException;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.BoardPermissionService;
import com.mirro.api.service.SyncBridgeService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/boards/{boardId}/objects")
public class BoardObjectController {

    private final BoardPermissionService permissionService;
    private final SyncBridgeService syncBridgeService;

    public BoardObjectController(
            BoardPermissionService permissionService,
            SyncBridgeService syncBridgeService
    ) {
        this.permissionService = permissionService;
        this.syncBridgeService = syncBridgeService;
    }

    @GetMapping
    public Map<String, Object> listObjects(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.VIEWER);
        return syncBridgeService.listObjects(boardId);
    }

    @PostMapping
    public Map<String, Object> createObject(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);

        if (body == null || !syncBridgeService.isValidObjectType(body.get("type"))) {
            throw ApiException.badRequest(
                    "Invalid or missing object type. Allowed: sticky, rect, ellipse, text, connector, frame"
            );
        }

        Map<String, Object> payload = new LinkedHashMap<>(body);
        payload.put("createdBy", user.id().toString());
        return syncBridgeService.createObject(boardId, payload);
    }

    @PatchMapping("/{objectId}")
    public Map<String, Object> updateObject(
            @PathVariable UUID boardId,
            @PathVariable String objectId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);

        if (body == null) {
            throw ApiException.badRequest("Update payload is required");
        }
        if (body.containsKey("type") && !syncBridgeService.isValidObjectType(body.get("type"))) {
            throw ApiException.badRequest(
                    "Invalid object type. Allowed: sticky, rect, ellipse, text, connector, frame"
            );
        }

        return syncBridgeService.updateObject(boardId, objectId, body);
    }

    @DeleteMapping("/{objectId}")
    public Map<String, Object> deleteObject(
            @PathVariable UUID boardId,
            @PathVariable String objectId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);
        return syncBridgeService.deleteObject(boardId, objectId);
    }
}
