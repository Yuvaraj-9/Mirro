package com.mirro.api.service;

import com.mirro.api.domain.*;
import com.mirro.api.dto.ApiDtos.EvalSessionResponse;
import com.mirro.api.repository.*;
import com.mirro.api.security.JwtService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
public class EvalService {

    private final UserRepository userRepository;
    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final BoardRepository boardRepository;
    private final BoardMemberRepository boardMemberRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public EvalService(
            UserRepository userRepository,
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository workspaceMemberRepository,
            BoardRepository boardRepository,
            BoardMemberRepository boardMemberRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.userRepository = userRepository;
        this.workspaceRepository = workspaceRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.boardRepository = boardRepository;
        this.boardMemberRepository = boardMemberRepository;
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
}
