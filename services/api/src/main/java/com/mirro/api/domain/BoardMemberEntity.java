package com.mirro.api.domain;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "board_members")
public class BoardMemberEntity {

    @EmbeddedId
    private BoardMemberId id;

    @Column(nullable = false, length = 20)
    private BoardRole role;

    @Column(name = "added_at")
    private Instant addedAt;

    public BoardMemberEntity() {
    }

    public BoardMemberEntity(UUID boardId, UUID userId, BoardRole role) {
        this.id = new BoardMemberId(boardId, userId);
        this.role = role;
        this.addedAt = Instant.now();
    }

    @PrePersist
    public void prePersist() {
        if (this.addedAt == null) {
            this.addedAt = Instant.now();
        }
    }

    public BoardMemberId getId() {
        return id;
    }

    public void setId(BoardMemberId id) {
        this.id = id;
    }

    public BoardRole getRole() {
        return role;
    }

    public void setRole(BoardRole role) {
        this.role = role;
    }

    public Instant getAddedAt() {
        return addedAt;
    }

    public void setAddedAt(Instant addedAt) {
        this.addedAt = addedAt;
    }
}
