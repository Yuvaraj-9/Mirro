package com.mirro.api.service;

import com.mirro.api.domain.*;
import com.mirro.api.dto.ApiDtos.EvalSessionResponse;
import com.mirro.api.dto.Day4Dtos.SeedBoardResponse;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.*;
import com.mirro.api.security.JwtService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class EvalService {

    private static final String[] SEED_COLORS = {
            "#FEF08A", "#DBEAFE", "#BBF7D0", "#FCE7F3", "#E9D5FF", "#FED7AA"
    };

    private final UserRepository userRepository;
    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final BoardRepository boardRepository;
    private final BoardMemberRepository boardMemberRepository;
    private final BoardPermissionService permissionService;
    private final SyncBridgeService syncBridgeService;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public EvalService(
            UserRepository userRepository,
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository workspaceMemberRepository,
            BoardRepository boardRepository,
            BoardMemberRepository boardMemberRepository,
            BoardPermissionService permissionService,
            SyncBridgeService syncBridgeService,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.userRepository = userRepository;
        this.workspaceRepository = workspaceRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.boardRepository = boardRepository;
        this.boardMemberRepository = boardMemberRepository;
        this.permissionService = permissionService;
        this.syncBridgeService = syncBridgeService;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public EvalSessionResponse createEvalSession() {
        String shortUuid = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String passwordHash = passwordEncoder.encode("eval-pass-" + shortUuid);

        UserEntity owner = userRepository.save(
                new UserEntity("eval-owner-" + shortUuid + "@mirro.eval", "Eval Owner", passwordHash)
        );
        UserEntity editor = userRepository.save(
                new UserEntity("eval-editor-" + shortUuid + "@mirro.eval", "Eval Editor", passwordHash)
        );
        UserEntity commenter = userRepository.save(
                new UserEntity("eval-commenter-" + shortUuid + "@mirro.eval", "Eval Commenter", passwordHash)
        );
        UserEntity viewer = userRepository.save(
                new UserEntity("eval-viewer-" + shortUuid + "@mirro.eval", "Eval Viewer", passwordHash)
        );

        WorkspaceEntity workspace = workspaceRepository.save(
                new WorkspaceEntity("Eval Workspace " + shortUuid, owner.getId())
        );
        workspaceMemberRepository.save(
                new WorkspaceMemberEntity(workspace.getId(), owner.getId(), BoardRole.OWNER)
        );

        BoardEntity board = boardRepository.save(
                new BoardEntity(workspace.getId(), "Eval Board", owner.getId())
        );

        boardMemberRepository.saveAll(List.of(
                new BoardMemberEntity(board.getId(), owner.getId(), BoardRole.OWNER),
                new BoardMemberEntity(board.getId(), editor.getId(), BoardRole.EDITOR),
                new BoardMemberEntity(board.getId(), commenter.getId(), BoardRole.COMMENTER),
                new BoardMemberEntity(board.getId(), viewer.getId(), BoardRole.VIEWER)
        ));

        return new EvalSessionResponse(
                board.getId(),
                jwtService.generateToken(owner),
                jwtService.generateToken(editor),
                jwtService.generateToken(commenter),
                jwtService.generateToken(viewer)
        );
    }

    public SeedBoardResponse seedBoardObjects(UUID boardId, UUID actorId, Integer requestedCount) {
        permissionService.requireRole(boardId, actorId, BoardRole.EDITOR);

        int count = requestedCount != null ? requestedCount : 2000;
        if (count < 1 || count > 5000) {
            throw ApiException.badRequest("Seed count must be between 1 and 5000");
        }

        int cols = 50;
        List<Map<String, Object>> generated = new ArrayList<>(count);
        List<String> shapeIds = new ArrayList<>(count);
        long baseZ = System.currentTimeMillis();

        for (int i = 0; i < count; i++) {
            String id = UUID.randomUUID().toString();
            int col = i % cols;
            int row = i / cols;
            int x = col * 260;
            int y = row * 200;

            Map<String, Object> obj = new LinkedHashMap<>();
            obj.put("id", id);

            if (i % 25 == 24 && shapeIds.size() >= 2) {
                String fromId = shapeIds.get(shapeIds.size() - 2);
                String toId = shapeIds.get(shapeIds.size() - 1);
                obj.put("type", "connector");
                obj.put("x", x);
                obj.put("y", y);
                obj.put("w", 180);
                obj.put("h", 0);
                obj.put("text", "");
                obj.put("color", "#64748B");
                obj.put("fromId", fromId);
                obj.put("toId", toId);
            } else if (i % 40 == 0) {
                obj.put("type", "frame");
                obj.put("x", x - 20);
                obj.put("y", y - 20);
                obj.put("w", 480);
                obj.put("h", 340);
                obj.put("text", "Zone Frame #" + (i / 40 + 1));
                obj.put("color", "#F8FAFC");
                shapeIds.add(id);
            } else {
                String type = switch (i % 4) {
                    case 0 -> "sticky";
                    case 1 -> "rect";
                    case 2 -> "ellipse";
                    default -> "text";
                };
                obj.put("type", type);
                obj.put("x", x);
                obj.put("y", y);
                obj.put("w", "text".equals(type) ? 220 : 200);
                obj.put("h", "text".equals(type) ? 52 : 140);
                obj.put("text", "Benchmark Node #" + (i + 1));
                obj.put("color", "text".equals(type) ? "#0F172A" : SEED_COLORS[i % SEED_COLORS.length]);
                shapeIds.add(id);
            }

            obj.put("zIndex", baseZ + i);
            obj.put("createdBy", actorId.toString());
            generated.add(obj);
        }

        syncBridgeService.bulkCreateObjects(boardId, generated, true);
        return new SeedBoardResponse(count, boardId);
    }
}
