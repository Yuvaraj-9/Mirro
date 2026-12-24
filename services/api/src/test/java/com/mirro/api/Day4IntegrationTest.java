package com.mirro.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import java.util.concurrent.Executors;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "app.eval.enabled=true",
        "app.internal.secret=test-day4-sync-secret"
})
@AutoConfigureMockMvc
class Day4IntegrationTest {

    private static HttpServer stubSyncServer;
    private static int stubPort;
    private static final ObjectMapper STUB_MAPPER = new ObjectMapper();

    @BeforeAll
    static void startStubSyncServer() throws IOException {
        stubSyncServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stubSyncServer.setExecutor(Executors.newCachedThreadPool());
        stubPort = stubSyncServer.getAddress().getPort();

        stubSyncServer.createContext("/internal/boards", exchange -> {
            exchange.getRequestBody().readAllBytes();
            String secret = exchange.getRequestHeaders().getFirst("X-Internal-Secret");
            if (!"test-day4-sync-secret".equals(secret)) {
                sendJson(exchange, 401, Map.of("error", "Unauthorized", "status", 401));
                return;
            }

            String path = exchange.getRequestURI().getPath();
            if (path.endsWith("/snapshot")) {
                String b64 = Base64.getEncoder().encodeToString(new byte[]{1, 2, 3, 4});
                sendJson(exchange, 200, Map.of("snapshotBase64", b64, "objectCount", 3));
            } else if (path.endsWith("/restore")) {
                sendJson(exchange, 200, Map.of("restored", true, "objectCount", 3));
            } else if (path.endsWith("/events")) {
                sendJson(exchange, 200, Map.of("ok", true));
            } else if (path.endsWith("/objects/bulk")) {
                sendJson(exchange, 201, Map.of("created", 10, "totalObjects", 10));
            } else {
                sendJson(exchange, 200, Map.of("objects", java.util.List.of()));
            }
        });

        stubSyncServer.start();
    }

    @AfterAll
    static void stopStubSyncServer() {
        if (stubSyncServer != null) {
            stubSyncServer.stop(0);
        }
    }

    @DynamicPropertySource
    static void configureProperties(DynamicPropertyRegistry registry) {
        registry.add("sync.server.url", () -> "http://127.0.0.1:" + stubPort);
    }

    private static void sendJson(HttpExchange exchange, int status, Object payload) throws IOException {
        byte[] bytes = STUB_MAPPER.writeValueAsString(payload).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void versionHistoryCommentsMentionsAndNotificationsRbacFlow() throws Exception {
        MvcResult evalRes = mockMvc.perform(post("/api/eval/session"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode session = objectMapper.readTree(evalRes.getResponse().getContentAsString());
        String boardId = session.get("board_id").asText();
        String ownerToken = session.get("owner_token").asText();
        String editorToken = session.get("editor_token").asText();
        String commenterToken = session.get("commenter_token").asText();
        String viewerToken = session.get("viewer_token").asText();

        // --- 1. Version History RBAC ---
        // Viewer & Commenter get 403 on POST version
        for (String readOrCommentToken : new String[]{viewerToken, commenterToken}) {
            mockMvc.perform(post("/api/boards/" + boardId + "/versions")
                            .header("Authorization", "Bearer " + readOrCommentToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"label\":\"Blocked v1\"}"))
                    .andExpect(status().isForbidden());
        }

        // Editor creates version v1 -> 201
        MvcResult createVerRes = mockMvc.perform(post("/api/boards/" + boardId + "/versions")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"label\":\"v1\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.label").value("v1"))
                .andExpect(jsonPath("$.snapshotData").doesNotExist())
                .andReturn();

        String versionId = objectMapper.readTree(createVerRes.getResponse().getContentAsString())
                .get("id").asText();

        // Viewer & Commenter get 403 on restore
        for (String readOrCommentToken : new String[]{viewerToken, commenterToken}) {
            mockMvc.perform(post("/api/boards/" + boardId + "/versions/" + versionId + "/restore")
                            .header("Authorization", "Bearer " + readOrCommentToken))
                    .andExpect(status().isForbidden());
        }

        // Owner restores v1 -> 200 and creates Auto-backup checkpoint
        mockMvc.perform(post("/api/boards/" + boardId + "/versions/" + versionId + "/restore")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.restored").value(true));

        mockMvc.perform(get("/api/boards/" + boardId + "/versions")
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        // --- 2. Comments, @Mentions & Notifications RBAC ---
        // Viewer gets 403 on POST comment
        mockMvc.perform(post("/api/boards/" + boardId + "/comments")
                        .header("Authorization", "Bearer " + viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"Viewer cannot comment\"}"))
                .andExpect(status().isForbidden());

        // Commenter creates comment mentioning @eval-owner -> 201
        MvcResult commentRes = mockMvc.perform(post("/api/boards/" + boardId + "/comments")
                        .header("Authorization", "Bearer " + commenterToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"objectId\":\"obj-123\",\"content\":\"Hey @eval-owner please review this sticky!\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.objectId").value("obj-123"))
                .andExpect(jsonPath("$.resolved").value(false))
                .andReturn();

        String rootCommentId = objectMapper.readTree(commentRes.getResponse().getContentAsString())
                .get("id").asText();

        // Owner receives mention notification
        MvcResult ownerNotifRes = mockMvc.perform(get("/api/notifications")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unreadCount").value(1))
                .andExpect(jsonPath("$.notifications[0].isRead").value(false))
                .andExpect(jsonPath("$.notifications[0].objectId").value("obj-123"))
                .andReturn();

        String notifId = objectMapper.readTree(ownerNotifRes.getResponse().getContentAsString())
                .get("notifications").get(0).get("id").asText();

        mockMvc.perform(patch("/api/notifications/" + notifId + "/read")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.isRead").value(true));

        // Editor posts threaded reply -> 201 (and notifies commenter who authored parent!)
        mockMvc.perform(post("/api/boards/" + boardId + "/comments")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parentId\":\"" + rootCommentId + "\",\"content\":\"Looks great to me!\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.parentId").value(rootCommentId));

        // Commenter has 1 unread reply notification & marks all read
        mockMvc.perform(get("/api/notifications")
                        .header("Authorization", "Bearer " + commenterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unreadCount").value(1));

        mockMvc.perform(post("/api/notifications/read-all")
                        .header("Authorization", "Bearer " + commenterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.updated").value(1));

        // Commenter resolves thread
        mockMvc.perform(patch("/api/boards/" + boardId + "/comments/" + rootCommentId + "/resolve")
                        .header("Authorization", "Bearer " + commenterToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resolved\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resolved").value(true));

        // --- 3. Eval Bulk Seed RBAC ---
        mockMvc.perform(post("/api/eval/boards/" + boardId + "/seed")
                        .header("Authorization", "Bearer " + viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"count\":10}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/eval/boards/" + boardId + "/seed")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"count\":10}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.seeded").value(10));
    }
}
