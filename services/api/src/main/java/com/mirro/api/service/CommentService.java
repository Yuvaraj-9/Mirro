package com.mirro.api.service;

import com.mirro.api.domain.*;
import com.mirro.api.dto.Day4Dtos.CommentDto;
import com.mirro.api.dto.Day4Dtos.CreateCommentRequest;
import com.mirro.api.dto.Day4Dtos.ResolveCommentRequest;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.*;
import com.mirro.api.security.AuthenticatedUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class CommentService {

    private final CommentRepository commentRepository;
    private final NotificationRepository notificationRepository;
    private final BoardRepository boardRepository;
    private final BoardMemberRepository boardMemberRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final UserRepository userRepository;
    private final BoardPermissionService permissionService;
    private final SyncBridgeService syncBridgeService;

    public CommentService(
            CommentRepository commentRepository,
            NotificationRepository notificationRepository,
            BoardRepository boardRepository,
            BoardMemberRepository boardMemberRepository,
            WorkspaceMemberRepository workspaceMemberRepository,
            UserRepository userRepository,
            BoardPermissionService permissionService,
            SyncBridgeService syncBridgeService
    ) {
        this.commentRepository = commentRepository;
        this.notificationRepository = notificationRepository;
        this.boardRepository = boardRepository;
        this.boardMemberRepository = boardMemberRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.userRepository = userRepository;
        this.permissionService = permissionService;
        this.syncBridgeService = syncBridgeService;
    }

    @Transactional(readOnly = true)
    public List<CommentDto> listComments(
            UUID boardId,
            UUID userId,
            String objectIdFilter,
            boolean includeResolved
    ) {
        permissionService.requireRole(boardId, userId, BoardRole.VIEWER);

        List<CommentEntity> allComments = commentRepository.findByBoardIdOrderByCreatedAtAsc(boardId);
        if (allComments.isEmpty()) {
            return List.of();
        }

        Map<UUID, CommentEntity> byId = allComments.stream()
                .collect(Collectors.toMap(CommentEntity::getId, Function.identity()));

        String trimmedObjFilter = (objectIdFilter != null && !objectIdFilter.isBlank())
                ? objectIdFilter.trim()
                : null;

        List<CommentEntity> filtered = allComments.stream()
                .filter(c -> {
                    CommentEntity root = c.getParentId() != null
                            ? byId.getOrDefault(c.getParentId(), c)
                            : c;
                    if (!includeResolved && root.isResolved()) {
                        return false;
                    }
                    if (trimmedObjFilter != null) {
                        String effectiveObjId = c.getObjectId() != null
                                ? c.getObjectId()
                                : root.getObjectId();
                        return trimmedObjFilter.equals(effectiveObjId);
                    }
                    return true;
                })
                .toList();

        Set<UUID> authorIds = filtered.stream()
                .map(CommentEntity::getAuthorId)
                .collect(Collectors.toSet());
        Map<UUID, UserEntity> authors = userRepository.findAllById(authorIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, Function.identity()));

        return filtered.stream()
                .map(c -> toDto(c, authors.get(c.getAuthorId()), List.of()))
                .toList();
    }

    @Transactional
    public CommentDto createComment(
            UUID boardId,
            AuthenticatedUser actor,
            CreateCommentRequest request
    ) {
        permissionService.requireRole(boardId, actor.id(), BoardRole.COMMENTER);

        if (request == null || request.content() == null || request.content().trim().isEmpty()) {
            throw ApiException.badRequest("Comment content is required");
        }

        BoardEntity board = boardRepository.findById(boardId)
                .orElseThrow(() -> ApiException.notFound("Board not found"));

        String content = request.content().trim();
        String objectId = (request.objectId() != null && !request.objectId().trim().isEmpty())
                ? request.objectId().trim()
                : null;

        CommentEntity parentComment = null;
        if (request.parentId() != null) {
            parentComment = commentRepository.findByIdAndBoardId(request.parentId(), boardId)
                    .orElseThrow(() -> ApiException.badRequest("Parent comment does not exist on this board"));
            if (objectId == null && parentComment.getObjectId() != null) {
                objectId = parentComment.getObjectId();
            }
        }

        CommentEntity saved = commentRepository.save(new CommentEntity(
                boardId,
                objectId,
                request.parentId(),
                actor.id(),
                content
        ));

        UserEntity author = userRepository.findById(actor.id())
                .orElseGet(() -> new UserEntity(actor.email(), actor.name(), ""));

        // Resolve board + workspace members eligible for @mentions
        Map<UUID, UserEntity> accessibleUsers = loadAccessibleBoardUsers(board);
        Set<UUID> mentionedIds = resolveMentionedUserIds(content, request.mentionedUserIds(), accessibleUsers);
        mentionedIds.remove(actor.id());

        String snippet = content.length() > 90 ? content.substring(0, 87) + "..." : content;
        List<NotificationEntity> toSaveNotifications = new ArrayList<>();
        Set<UUID> notifiedUserIds = new LinkedHashSet<>();

        for (UUID mentionedId : mentionedIds) {
            String msg = String.format(
                    "%s mentioned you on \"%s\": %s",
                    author.getName(),
                    board.getTitle(),
                    snippet
            );
            toSaveNotifications.add(new NotificationEntity(mentionedId, boardId, saved.getId(), msg));
            notifiedUserIds.add(mentionedId);
        }

        if (parentComment != null) {
            UUID parentAuthorId = parentComment.getAuthorId();
            if (!parentAuthorId.equals(actor.id()) && !notifiedUserIds.contains(parentAuthorId)) {
                String replyMsg = String.format(
                        "%s replied to your comment on \"%s\": %s",
                        author.getName(),
                        board.getTitle(),
                        snippet
                );
                toSaveNotifications.add(new NotificationEntity(parentAuthorId, boardId, saved.getId(), replyMsg));
                notifiedUserIds.add(parentAuthorId);
            }
        }

        if (!toSaveNotifications.isEmpty()) {
            notificationRepository.saveAll(toSaveNotifications);
        }

        CommentDto dto = toDto(saved, author, List.copyOf(mentionedIds));

        Map<String, Object> eventPayload = new LinkedHashMap<>();
        eventPayload.put("type", "COMMENT_CREATED");
        eventPayload.put("boardId", boardId.toString());
        eventPayload.put("comment", dto);
        eventPayload.put("notifiedUserIds", notifiedUserIds.stream().map(UUID::toString).toList());
        syncBridgeService.broadcastBoardEvent(boardId, eventPayload);

        return dto;
    }

    @Transactional
    public CommentDto resolveComment(
            UUID boardId,
            UUID commentId,
            AuthenticatedUser actor,
            ResolveCommentRequest request
    ) {
        permissionService.requireRole(boardId, actor.id(), BoardRole.COMMENTER);

        CommentEntity comment = commentRepository.findByIdAndBoardId(commentId, boardId)
                .orElseThrow(() -> ApiException.notFound("Comment not found"));

        boolean nextResolved = (request != null && request.resolved() != null)
                ? request.resolved()
                : !comment.isResolved();

        comment.setResolved(nextResolved);
        CommentEntity saved = commentRepository.save(comment);

        UserEntity author = userRepository.findById(saved.getAuthorId()).orElse(null);

        syncBridgeService.broadcastBoardEvent(boardId, Map.of(
                "type", "COMMENT_UPDATED",
                "boardId", boardId.toString(),
                "commentId", saved.getId().toString(),
                "resolved", saved.isResolved()
        ));

        return toDto(saved, author, List.of());
    }

    @Transactional
    public void deleteComment(UUID boardId, UUID commentId, AuthenticatedUser actor) {
        BoardRole myRole = permissionService.requireRole(boardId, actor.id(), BoardRole.COMMENTER);

        CommentEntity comment = commentRepository.findByIdAndBoardId(commentId, boardId)
                .orElseThrow(() -> ApiException.notFound("Comment not found"));

        boolean isAuthor = comment.getAuthorId().equals(actor.id());
        if (!isAuthor && !myRole.isAtLeast(BoardRole.EDITOR)) {
            throw ApiException.forbidden("Only the comment author or a board editor/owner can delete this comment");
        }

        commentRepository.delete(comment);

        syncBridgeService.broadcastBoardEvent(boardId, Map.of(
                "type", "COMMENT_DELETED",
                "boardId", boardId.toString(),
                "commentId", commentId.toString()
        ));
    }

    private Map<UUID, UserEntity> loadAccessibleBoardUsers(BoardEntity board) {
        Set<UUID> userIds = new LinkedHashSet<>();
        boardMemberRepository.findByIdBoardIdOrderByAddedAtAsc(board.getId())
                .forEach(bm -> userIds.add(bm.getId().getUserId()));
        workspaceMemberRepository.findByIdWorkspaceId(board.getWorkspaceId())
                .forEach(wm -> userIds.add(wm.getId().getUserId()));

        return userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, Function.identity()));
    }

    private Set<UUID> resolveMentionedUserIds(
            String content,
            List<UUID> explicitIds,
            Map<UUID, UserEntity> accessibleUsers
    ) {
        Set<UUID> matched = new LinkedHashSet<>();

        if (explicitIds != null) {
            for (UUID uid : explicitIds) {
                if (uid != null && accessibleUsers.containsKey(uid)) {
                    matched.add(uid);
                }
            }
        }

        String lowerContent = content.toLowerCase(Locale.ROOT);
        for (UserEntity member : accessibleUsers.values()) {
            String email = member.getEmail().toLowerCase(Locale.ROOT);
            String emailLocal = email.contains("@") ? email.substring(0, email.indexOf('@')) : email;
            String fullName = member.getName().trim().toLowerCase(Locale.ROOT);
            String hyphenatedName = fullName.replaceAll("\\s+", "-");
            String[] tokens = fullName.split("\\s+");
            String firstToken = tokens.length > 0 ? tokens[0] : "";

            boolean hit = lowerContent.contains("@" + email)
                    || (!emailLocal.isEmpty() && lowerContent.contains("@" + emailLocal))
                    || (!fullName.isEmpty() && lowerContent.contains("@" + fullName))
                    || (!hyphenatedName.isEmpty() && lowerContent.contains("@" + hyphenatedName))
                    || (firstToken.length() >= 2 && containsHandleToken(lowerContent, firstToken));

            if (!hit && tokens.length > 1) {
                for (String tok : tokens) {
                    if (tok.length() >= 3 && containsHandleToken(lowerContent, tok)) {
                        hit = true;
                        break;
                    }
                }
            }

            if (hit) {
                matched.add(member.getId());
            }
        }

        return matched;
    }

    private boolean containsHandleToken(String lowerContent, String handle) {
        String target = "@" + handle;
        int idx = lowerContent.indexOf(target);
        while (idx != -1) {
            int endIdx = idx + target.length();
            if (endIdx == lowerContent.length() || !Character.isLetterOrDigit(lowerContent.charAt(endIdx))) {
                return true;
            }
            idx = lowerContent.indexOf(target, idx + 1);
        }
        return false;
    }

    private CommentDto toDto(CommentEntity entity, UserEntity author, List<UUID> mentionedUserIds) {
        return new CommentDto(
                entity.getId(),
                entity.getBoardId(),
                entity.getObjectId(),
                entity.getParentId(),
                entity.getAuthorId(),
                author != null ? author.getName() : "Collaborator",
                author != null ? author.getEmail() : "",
                entity.getContent(),
                entity.isResolved(),
                entity.getCreatedAt(),
                mentionedUserIds
        );
    }
}
