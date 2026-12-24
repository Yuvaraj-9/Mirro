package com.mirro.api.service;

import com.mirro.api.domain.BoardEntity;
import com.mirro.api.domain.CommentEntity;
import com.mirro.api.domain.NotificationEntity;
import com.mirro.api.dto.Day4Dtos.NotificationDto;
import com.mirro.api.dto.Day4Dtos.NotificationListResponse;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.BoardRepository;
import com.mirro.api.repository.CommentRepository;
import com.mirro.api.repository.NotificationRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class NotificationService {

    private final NotificationRepository notificationRepository;
    private final BoardRepository boardRepository;
    private final CommentRepository commentRepository;

    public NotificationService(
            NotificationRepository notificationRepository,
            BoardRepository boardRepository,
            CommentRepository commentRepository
    ) {
        this.notificationRepository = notificationRepository;
        this.boardRepository = boardRepository;
        this.commentRepository = commentRepository;
    }

    @Transactional(readOnly = true)
    public NotificationListResponse listNotifications(UUID userId) {
        List<NotificationEntity> items = notificationRepository
                .findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, 50));
        long unreadCount = notificationRepository.countByUserIdAndIsReadFalse(userId);

        if (items.isEmpty()) {
            return new NotificationListResponse(List.of(), unreadCount);
        }

        Set<UUID> boardIds = items.stream()
                .map(NotificationEntity::getBoardId)
                .collect(Collectors.toSet());
        Map<UUID, String> boardTitles = boardRepository.findAllById(boardIds).stream()
                .collect(Collectors.toMap(BoardEntity::getId, BoardEntity::getTitle));

        Set<UUID> commentIds = items.stream()
                .map(NotificationEntity::getCommentId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<UUID, CommentEntity> commentMap = commentIds.isEmpty()
                ? Map.of()
                : commentRepository.findAllById(commentIds).stream()
                        .collect(Collectors.toMap(CommentEntity::getId, Function.identity()));

        List<NotificationDto> dtos = items.stream()
                .map(n -> {
                    CommentEntity c = n.getCommentId() != null ? commentMap.get(n.getCommentId()) : null;
                    return new NotificationDto(
                            n.getId(),
                            n.getBoardId(),
                            boardTitles.getOrDefault(n.getBoardId(), "Board"),
                            n.getCommentId(),
                            c != null ? c.getObjectId() : null,
                            n.getMessage(),
                            n.isRead(),
                            n.getCreatedAt()
                    );
                })
                .toList();

        return new NotificationListResponse(dtos, unreadCount);
    }

    @Transactional
    public Map<String, Object> markRead(UUID notificationId, UUID userId) {
        NotificationEntity notification = notificationRepository
                .findByIdAndUserId(notificationId, userId)
                .orElseThrow(() -> ApiException.notFound("Notification not found"));

        if (!notification.isRead()) {
            notification.setRead(true);
            notificationRepository.save(notification);
        }
        return Map.of("id", notification.getId(), "isRead", true);
    }

    @Transactional
    public Map<String, Object> markAllRead(UUID userId) {
        int updated = notificationRepository.markAllReadForUser(userId);
        return Map.of("updated", updated);
    }
}
