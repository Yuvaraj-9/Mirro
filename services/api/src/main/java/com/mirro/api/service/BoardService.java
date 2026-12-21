package com.mirro.api.service;

import com.mirro.api.domain.*;
import com.mirro.api.dto.ApiDtos.*;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.BoardMemberRepository;
import com.mirro.api.repository.BoardRepository;
import com.mirro.api.repository.BoardShareLinkRepository;
import com.mirro.api.repository.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class BoardService {

    private final BoardRepository boardRepository;
    private final BoardMemberRepository boardMemberRepository;
    private final BoardShareLinkRepository boardShareLinkRepository;
    private final UserRepository userRepository;
    private final BoardPermissionService permissionService;
    private final SecureRandom secureRandom = new SecureRandom();

    public BoardService(
            BoardRepository boardRepository,
            BoardMemberRepository boardMemberRepository,
            BoardShareLinkRepository boardShareLinkRepository,
            UserRepository userRepository,
            BoardPermissionService permissionService
    ) {
        this.boardRepository = boardRepository;
        this.boardMemberRepository = boardMemberRepository;
        this.boardShareLinkRepository = boardShareLinkRepository;
        this.userRepository = userRepository;
        this.permissionService = permissionService;
    }

    @Transactional(readOnly = true)
    public BoardDto getBoard(UUID boardId, UUID userId) {
        BoardRole myRole = permissionService.requireRole(boardId, userId, BoardRole.VIEWER);
        BoardEntity board = boardRepository.findById(boardId)
                .orElseThrow(() -> ApiException.notFound("Board not found"));
        return toBoardDto(board, myRole);
    }

    @Transactional
    public BoardDto updateBoard(UUID boardId, UUID userId, UpdateBoardRequest request) {
        BoardRole myRole = permissionService.requireRole(boardId, userId, BoardRole.EDITOR);
        BoardEntity board = boardRepository.findById(boardId)
                .orElseThrow(() -> ApiException.notFound("Board not found"));

        board.setTitle(request.title().trim());
        board.setUpdatedAt(Instant.now());
        BoardEntity saved = boardRepository.save(board);
        return toBoardDto(saved, myRole);
    }

    @Transactional
    public void deleteBoard(UUID boardId, UUID userId) {
        permissionService.requireRole(boardId, userId, BoardRole.OWNER);
        boardRepository.deleteById(boardId);
    }

    @Transactional(readOnly = true)
    public List<BoardMemberDto> listMembers(UUID boardId, UUID userId) {
        permissionService.requireRole(boardId, userId, BoardRole.VIEWER);

        List<BoardMemberEntity> members = boardMemberRepository.findByIdBoardIdOrderByAddedAtAsc(boardId);
        if (members.isEmpty()) {
            return List.of();
        }

        List<UUID> userIds = members.stream()
                .map(m -> m.getId().getUserId())
                .toList();
        Map<UUID, UserEntity> userMap = userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(UserEntity::getId, Function.identity()));

        List<BoardMemberDto> result = new ArrayList<>(members.size());
        for (BoardMemberEntity member : members) {
            UserEntity u = userMap.get(member.getId().getUserId());
            if (u != null) {
                result.add(new BoardMemberDto(
                        u.getId(),
                        u.getEmail(),
                        u.getName(),
                        member.getRole(),
                        member.getAddedAt()
                ));
            }
        }
        return result;
    }

    @Transactional
    public BoardMemberDto upsertMember(UUID boardId, UUID actorId, UpsertBoardMemberRequest request) {
        permissionService.requireRole(boardId, actorId, BoardRole.OWNER);

        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        UserEntity targetUser = userRepository.findByEmailIgnoreCase(normalizedEmail)
                .orElseThrow(() -> ApiException.notFound("No user found with email: " + normalizedEmail));

        Optional<BoardMemberEntity> existingOpt =
                boardMemberRepository.findByIdBoardIdAndIdUserId(boardId, targetUser.getId());

        BoardMemberEntity entity;
        if (existingOpt.isPresent()) {
            entity = existingOpt.get();
            if (entity.getRole() == BoardRole.OWNER && request.role() != BoardRole.OWNER) {
                long ownerCount = boardMemberRepository.countByIdBoardIdAndRole(boardId, BoardRole.OWNER);
                if (ownerCount <= 1) {
                    throw ApiException.badRequest("Cannot downgrade the last owner of the board");
                }
            }
            entity.setRole(request.role());
        } else {
            entity = new BoardMemberEntity(boardId, targetUser.getId(), request.role());
        }

        BoardMemberEntity saved = boardMemberRepository.save(entity);
        return new BoardMemberDto(
                targetUser.getId(),
                targetUser.getEmail(),
                targetUser.getName(),
                saved.getRole(),
                saved.getAddedAt()
        );
    }

    @Transactional
    public void removeMember(UUID boardId, UUID actorId, UUID targetUserId) {
        permissionService.requireRole(boardId, actorId, BoardRole.OWNER);

        BoardMemberEntity member = boardMemberRepository.findByIdBoardIdAndIdUserId(boardId, targetUserId)
                .orElseThrow(() -> ApiException.notFound("Board member not found"));

        if (member.getRole() == BoardRole.OWNER) {
            long ownerCount = boardMemberRepository.countByIdBoardIdAndRole(boardId, BoardRole.OWNER);
            if (ownerCount <= 1) {
                throw ApiException.badRequest("Cannot remove the last owner of the board");
            }
        }

        boardMemberRepository.delete(member);
    }

    @Transactional
    public ShareLinkDto createShareLink(UUID boardId, UUID actorId, CreateShareLinkRequest request) {
        permissionService.requireRole(boardId, actorId, BoardRole.OWNER);

        if (request.role() == BoardRole.OWNER) {
            throw ApiException.badRequest("Share links can only grant editor, commenter, or viewer roles");
        }

        byte[] randomBytes = new byte[32];
        secureRandom.nextBytes(randomBytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes);

        BoardShareLinkEntity link = boardShareLinkRepository.save(
                new BoardShareLinkEntity(boardId, token, request.role(), actorId, null)
        );
        return toShareLinkDto(link);
    }

    @Transactional(readOnly = true)
    public List<ShareLinkDto> listActiveShareLinks(UUID boardId, UUID actorId) {
        permissionService.requireRole(boardId, actorId, BoardRole.OWNER);
        return boardShareLinkRepository.findByBoardIdAndIsActiveTrueOrderByCreatedAtDesc(boardId)
                .stream()
                .map(this::toShareLinkDto)
                .toList();
    }

    @Transactional
    public void deactivateShareLink(UUID boardId, UUID actorId, UUID linkId) {
        permissionService.requireRole(boardId, actorId, BoardRole.OWNER);

        BoardShareLinkEntity link = boardShareLinkRepository.findByIdAndBoardId(linkId, boardId)
                .orElseThrow(() -> ApiException.notFound("Share link not found"));

        link.setActive(false);
        boardShareLinkRepository.save(link);
    }

    @Transactional
    public JoinShareLinkResponse redeemShareLink(String token, UUID userId) {
        BoardShareLinkEntity link = boardShareLinkRepository.findByTokenAndIsActiveTrue(token)
                .orElseThrow(() -> ApiException.notFound("Share link is invalid or inactive"));

        if (link.getExpiresAt() != null && link.getExpiresAt().isBefore(Instant.now())) {
            throw ApiException.badRequest("Share link has expired");
        }

        UUID boardId = link.getBoardId();
        if (!boardRepository.existsById(boardId)) {
            throw ApiException.notFound("Board not found");
        }

        Optional<BoardRole> currentEffectiveRole = permissionService.getEffectiveRole(boardId, userId);
        BoardRole targetRole = currentEffectiveRole
                .map(curr -> BoardRole.max(curr, link.getRole()))
                .orElse(link.getRole());

        Optional<BoardMemberEntity> existingBoardMember =
                boardMemberRepository.findByIdBoardIdAndIdUserId(boardId, userId);

        if (existingBoardMember.isPresent()) {
            BoardMemberEntity member = existingBoardMember.get();
            if (targetRole.getLevel() > member.getRole().getLevel()) {
                member.setRole(targetRole);
                boardMemberRepository.save(member);
            }
        } else {
            boardMemberRepository.save(new BoardMemberEntity(boardId, userId, targetRole));
        }

        return new JoinShareLinkResponse(boardId, targetRole);
    }

    private BoardDto toBoardDto(BoardEntity board, BoardRole myRole) {
        return new BoardDto(
                board.getId(),
                board.getWorkspaceId(),
                board.getTitle(),
                myRole,
                board.getCreatedAt(),
                board.getUpdatedAt()
        );
    }

    private ShareLinkDto toShareLinkDto(BoardShareLinkEntity link) {
        return new ShareLinkDto(
                link.getId(),
                link.getToken(),
                link.getRole(),
                link.isActive(),
                link.getCreatedAt()
        );
    }
}
