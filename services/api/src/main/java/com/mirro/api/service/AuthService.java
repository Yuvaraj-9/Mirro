package com.mirro.api.service;

import com.mirro.api.domain.UserEntity;
import com.mirro.api.dto.ApiDtos.AuthResponse;
import com.mirro.api.dto.ApiDtos.LoginRequest;
import com.mirro.api.dto.ApiDtos.RegisterRequest;
import com.mirro.api.dto.ApiDtos.UserDto;
import com.mirro.api.exception.ApiException;
import com.mirro.api.repository.UserRepository;
import com.mirro.api.security.JwtService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Locale;
import java.util.UUID;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public AuthService(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw ApiException.conflict("Email is already registered");
        }

        String trimmedName = request.name().trim();
        String passwordHash = passwordEncoder.encode(request.password());
        UserEntity user = userRepository.save(new UserEntity(normalizedEmail, trimmedName, passwordHash));

        String token = jwtService.generateToken(user);
        return new AuthResponse(token, toDto(user));
    }

    @Transactional(readOnly = true)
    public AuthResponse login(LoginRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        UserEntity user = userRepository.findByEmailIgnoreCase(normalizedEmail)
                .orElseThrow(() -> ApiException.unauthorized("Invalid email or password"));

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw ApiException.unauthorized("Invalid email or password");
        }

        String token = jwtService.generateToken(user);
        return new AuthResponse(token, toDto(user));
    }

    @Transactional(readOnly = true)
    public UserDto getCurrentUser(UUID userId) {
        UserEntity user = userRepository.findById(userId)
                .orElseThrow(() -> ApiException.unauthorized("User not found"));
        return toDto(user);
    }

    private UserDto toDto(UserEntity user) {
        return new UserDto(user.getId(), user.getEmail(), user.getName());
    }
}
