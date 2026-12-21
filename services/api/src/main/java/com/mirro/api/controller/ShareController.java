package com.mirro.api.controller;

import com.mirro.api.dto.ApiDtos.JoinShareLinkResponse;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.BoardService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/share")
public class ShareController {

    private final BoardService boardService;

    public ShareController(BoardService boardService) {
        this.boardService = boardService;
    }

    @PostMapping("/{token}/join")
    public JoinShareLinkResponse joinBoardViaShareLink(
            @PathVariable String token,
            @AuthenticationPrincipal AuthenticatedUser user
    ) {
        return boardService.redeemShareLink(token, user.id());
    }
}
