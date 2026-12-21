package com.mirro.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "app.eval.enabled=true",
        "app.internal.secret=test-internal-secret"
})
@AutoConfigureMockMvc
class Day1IntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void healthEndpointIsPublic() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void authRegisterLoginAndMeFlow() throws Exception {
        String email = "alice-" + UUID.randomUUID() + "@mirro.test";

        MvcResult regResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "name", "Alice Designer",
                                "password", "secret123"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.user.email").value(email))
                .andExpect(jsonPath("$.user.name").value("Alice Designer"))
                .andReturn();

        String token = objectMapper.readTree(regResult.getResponse().getContentAsString())
                .get("token").asText();

        // Duplicate registration returns 409 Conflict
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "name", "Alice Duplicate",
                                "password", "secret123"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));

        // Login succeeds
        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "secret123"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty());

        // /api/auth/me returns profile
        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.name").value("Alice Designer"));
    }

    @Test
    void evalSessionAndStrictRbacMatrixEnforcement() throws Exception {
        // 1. Call POST /api/eval/session without Authorization header
        MvcResult evalRes = mockMvc.perform(post("/api/eval/session"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.board_id").isNotEmpty())
                .andExpect(jsonPath("$.owner_token").isNotEmpty())
                .andExpect(jsonPath("$.editor_token").isNotEmpty())
                .andExpect(jsonPath("$.commenter_token").isNotEmpty())
                .andExpect(jsonPath("$.viewer_token").isNotEmpty())
                .andReturn();

        JsonNode session = objectMapper.readTree(evalRes.getResponse().getContentAsString());
        String boardId = session.get("board_id").asText();
        String ownerToken = session.get("owner_token").asText();
        String editorToken = session.get("editor_token").asText();
        String commenterToken = session.get("commenter_token").asText();
        String viewerToken = session.get("viewer_token").asText();

        // 2. All 4 tokens return 200 on GET /api/boards/{boardId} with exact myRole
        mockMvc.perform(get("/api/boards/" + boardId).header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRole").value("owner"))
                .andExpect(jsonPath("$.title").value("Eval Board"));

        mockMvc.perform(get("/api/boards/" + boardId).header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRole").value("editor"));

        mockMvc.perform(get("/api/boards/" + boardId).header("Authorization", "Bearer " + commenterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRole").value("commenter"));

        mockMvc.perform(get("/api/boards/" + boardId).header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRole").value("viewer"));

        // 3. Viewer & Commenter receive 403 on PATCH, DELETE, and POST share-links
        for (String restrictedToken : new String[]{viewerToken, commenterToken}) {
            mockMvc.perform(patch("/api/boards/" + boardId)
                            .header("Authorization", "Bearer " + restrictedToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"title\":\"Unauthorized Rename\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.status").value(403));

            mockMvc.perform(delete("/api/boards/" + boardId)
                            .header("Authorization", "Bearer " + restrictedToken))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.status").value(403));

            mockMvc.perform(post("/api/boards/" + boardId + "/share-links")
                            .header("Authorization", "Bearer " + restrictedToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"role\":\"viewer\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.status").value(403));
        }

        // 4. Editor CAN PATCH board title (200), but gets 403 on DELETE and POST share-links
        mockMvc.perform(patch("/api/boards/" + boardId)
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated by Editor\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Updated by Editor"))
                .andExpect(jsonPath("$.myRole").value("editor"));

        mockMvc.perform(delete("/api/boards/" + boardId)
                        .header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));

        mockMvc.perform(post("/api/boards/" + boardId + "/share-links")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"viewer\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));

        // 5. Owner CAN create share link (200), and share link redemption never downgrades higher role
        MvcResult linkRes = mockMvc.perform(post("/api/boards/" + boardId + "/share-links")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"viewer\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.role").value("viewer"))
                .andExpect(jsonPath("$.isActive").value(true))
                .andReturn();

        String shareToken = objectMapper.readTree(linkRes.getResponse().getContentAsString())
                .get("token").asText();

        // Editor redeeming a viewer share link retains 'editor' role (no downgrade)
        mockMvc.perform(post("/api/share/" + shareToken + "/join")
                        .header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.boardId").value(boardId))
                .andExpect(jsonPath("$.role").value("editor"));

        // Internal access endpoint check
        MvcResult editorMe = mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isOk())
                .andReturn();
        String editorUserId = objectMapper.readTree(editorMe.getResponse().getContentAsString())
                .get("id").asText();

        mockMvc.perform(get("/api/internal/boards/" + boardId + "/access")
                        .param("userId", editorUserId)
                        .header("X-Internal-Secret", "test-internal-secret"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.allowed").value(true))
                .andExpect(jsonPath("$.role").value("editor"));

        // Owner CAN delete board
        mockMvc.perform(delete("/api/boards/" + boardId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk());

        assertThat(boardId).isNotBlank();
    }
}
