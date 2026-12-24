package com.mirro.api.controller;

import com.mirro.api.dto.ApiDtos.EvalSessionResponse;
import com.mirro.api.dto.Day4Dtos.SeedBoardRequest;
import com.mirro.api.dto.Day4Dtos.SeedBoardResponse;
import com.mirro.api.exception.ApiException;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.EvalService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/eval")
public class EvalController {

    private final EvalService evalService;
    private final boolean evalEnabled;

    public EvalController(
            EvalService evalService,
            @Value("${app.eval.enabled:false}") boolean evalEnabled
    ) {
        this.evalService = evalService;
        this.evalEnabled = evalEnabled;
    }

    @PostMapping("/session")
    public EvalSessionResponse createEvalSession() {
        if (!evalEnabled) {
            throw ApiException.notFound("Not found");
        }
        return evalService.createEvalSession();
    }

    @PostMapping("/boards/{boardId}/seed")
    @ResponseStatus(HttpStatus.CREATED)
    public SeedBoardResponse seedBoard(
            @PathVariable UUID boardId,
            @AuthenticationPrincipal AuthenticatedUser user,
            @RequestBody(required = false) SeedBoardRequest request
    ) {
        if (!evalEnabled) {
            throw ApiException.notFound("Not found");
        }
        return evalService.seedBoardObjects(
                boardId,
                user.id(),
                request != null ? request.count() : null
        );
    }
}
