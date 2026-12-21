package com.mirro.api.controller;

import com.mirro.api.dto.ApiDtos.AuthResponse;
import com.mirro.api.dto.ApiDtos.LoginRequest;
import com.mirro.api.dto.ApiDtos.RegisterRequest;
import com.mirro.api.dto.ApiDtos.UserDto;
import com.mirro.api.security.AuthenticatedUser;
import com.mirro.api.service.AuthService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    public AuthResponse register(@Valid @RequestBody RegisterRequest request) {
        return authService.register(request);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    @GetMapping("/me")
    public UserDto me(@AuthenticationPrincipal AuthenticatedUser user) {
        return authService.getCurrentUser(user.id());
    }
}
