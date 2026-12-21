package com.mirro.api.domain;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

import java.util.Locale;

public enum BoardRole {
    OWNER(4, "owner"),
    EDITOR(3, "editor"),
    COMMENTER(2, "commenter"),
    VIEWER(1, "viewer");

    private final int level;
    private final String value;

    BoardRole(int level, String value) {
        this.level = level;
        this.value = value;
    }

    public int getLevel() {
        return level;
    }

    @JsonValue
    public String getValue() {
        return value;
    }

    public boolean isAtLeast(BoardRole minimumRole) {
        return this.level >= minimumRole.level;
    }

    public static BoardRole max(BoardRole a, BoardRole b) {
        return a.level >= b.level ? a : b;
    }

    @JsonCreator
    public static BoardRole fromValue(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("Role is required");
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        for (BoardRole role : values()) {
            if (role.value.equals(normalized)) {
                return role;
            }
        }
        throw new IllegalArgumentException("Invalid role: " + raw);
    }
}
