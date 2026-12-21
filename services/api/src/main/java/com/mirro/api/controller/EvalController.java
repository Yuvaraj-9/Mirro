package com.mirro.api.controller;

import com.mirro.api.dto.ApiDtos.EvalSessionResponse;
import com.mirro.api.exception.ApiException;
import com.mirro.api.service.EvalService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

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
}
