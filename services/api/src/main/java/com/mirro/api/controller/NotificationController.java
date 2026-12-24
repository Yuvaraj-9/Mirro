package com.mirro.api.controller;

import com.mirro.api.dto.Day4Dtos.NotificationListResponse;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.NotificationService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {

    private final NotificationService notificationService;

    public NotificationController(NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    @GetMapping
    public NotificationListResponse listNotifications(@AuthenticationPrincipal AuthenticatedUser user) {
        return notificationService.listNotifications(user.id());
    }

    @PatchMapping("/{id}/read")
    public Map<String, Object> markRead(
            @PathVariable UUID id,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return notificationService.markRead(id, user.id());
    }

    @PostMapping("/read-all")
    public Map<String, Object> markAllRead(@AuthenticationPrincipal AuthenticatedUser user) {
        return notificationService.markAllRead(user.id());
    }
}
