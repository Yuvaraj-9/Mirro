package com.mirro.api.controller;

import com.mirro.api.domain.BoardRole;
import com.mirro.api.dto.ApiDtos.InternalAccessResponse;
import com.mirro.api.exception.ApiException;
import com.mirro.api.service.BoardPermissionService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Optional;
import java.util.UUID;

@RestController
@RequestMapping("/api/internal")
public class InternalAccessController {

    private final BoardPermissionService permissionService;
    private final byte[] expectedSecretBytes;

    public InternalAccessController(
            BoardPermissionService permissionService,
            @Value("${app.internal.secret}") String internalSecret
    ) {
        this.permissionService = permissionService;
        this.expectedSecretBytes = internalSecret.getBytes(StandardCharsets.UTF_8);
    }

    @GetMapping("/boards/{boardId}/access")
    public InternalAccessResponse checkBoardAccess(
            @PathVariable UUID boardId,
            @RequestParam("userId") UUID userId,
            @RequestHeader(value = "X-Internal-Secret", required = false) String providedSecret
    ) {
        if (providedSecret == null || !MessageDigest.isEqual(
                expectedSecretBytes,
                providedSecret.getBytes(StandardCharsets.UTF_8)
        )) {
            throw ApiException.unauthorized("Invalid or missing internal secret");
        }

        Optional<BoardRole> roleOpt = permissionService.getEffectiveRole(boardId, userId);
        return roleOpt
                .map(role -> new InternalAccessResponse(true, role))
                .orElseGet(() -> new InternalAccessResponse(false, null));
    }
}
