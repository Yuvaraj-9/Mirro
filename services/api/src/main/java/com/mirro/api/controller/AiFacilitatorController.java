package com.mirro.api.controller;

import com.mirro.api.domain.BoardRole;
import com.mirro.api.exception.ApiException;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.AiWorkerBridgeService;
import com.mirro.api.service.BoardPermissionService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/boards/{boardId}/ai")
public class AiFacilitatorController {

    private final BoardPermissionService permissionService;
    private final AiWorkerBridgeService aiWorkerBridgeService;

    public AiFacilitatorController(
            BoardPermissionService permissionService,
            AiWorkerBridgeService aiWorkerBridgeService
    ) {
        this.permissionService = permissionService;
        this.aiWorkerBridgeService = aiWorkerBridgeService;
    }

    @PostMapping("/cluster")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> clusterStickies(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);

        Map<String, Object> payload = new LinkedHashMap<>();
        if (body != null && body.get("selectedIds") instanceof List<?> ids) {
            payload.put("selectedIds", ids);
        }
        return aiWorkerBridgeService.enqueueJob(boardId, user.id(), user.name(), "cluster", payload);
    }

    @PostMapping("/diagram")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> generateDiagram(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);

        String prompt = body != null && body.get("prompt") instanceof String s ? s.trim() : "";
        if (prompt.isEmpty()) {
            throw ApiException.badRequest("Diagram prompt is required and cannot be blank");
        }

        Map<String, Object> payload = Map.of("prompt", prompt);
        return aiWorkerBridgeService.enqueueJob(boardId, user.id(), user.name(), "diagram", payload);
    }

    @PostMapping("/summarize")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> summarizeBoard(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);

        Map<String, Object> payload = body != null ? new LinkedHashMap<>(body) : Map.of();
        return aiWorkerBridgeService.enqueueJob(boardId, user.id(), user.name(), "summarize", payload);
    }

    @PostMapping("/critique")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String, Object> critiqueDesign(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.EDITOR);

        Map<String, Object> payload = body != null ? new LinkedHashMap<>(body) : Map.of();
        return aiWorkerBridgeService.enqueueJob(boardId, user.id(), user.name(), "critique", payload);
    }

    @GetMapping("/jobs/{jobId}")
    public Map<String, Object> getJobStatus(
            @PathVariable UUID boardId,
            @PathVariable String jobId,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        permissionService.requireRole(boardId, user.id(), BoardRole.VIEWER);
        return aiWorkerBridgeService.getJobStatus(jobId);
    }
}
