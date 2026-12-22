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
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
        "app.eval.enabled=true",
        "app.internal.secret=test-sync-bridge-secret"
})
@AutoConfigureMockMvc
class Day2BoardObjectIntegrationTest {

    private static HttpServer stubSyncServer;
    private static int stubPort;
    private static final ObjectMapper STUB_MAPPER = new ObjectMapper();
    private static final Map<String, Map<String, Map<String, Object>>> STUB_BOARDS = new ConcurrentHashMap<>();

    @BeforeAll
    static void startStubSyncServer() throws IOException {
        stubSyncServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stubSyncServer.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        stubPort = stubSyncServer.getAddress().getPort();

        stubSyncServer.createContext("/internal/boards", exchange -> {
            String secret = exchange.getRequestHeaders().getFirst("X-Internal-Secret");
            if (!"test-sync-bridge-secret".equals(secret)) {
                sendJson(exchange, 401, Map.of("error", "Unauthorized", "status", 401));
                return;
            }

            String path = exchange.getRequestURI().getPath();
            String[] parts = path.split("/");
            // /internal/boards/{boardId}/objects[/{objectId}]
            String boardId = parts[3];
            String objectId = parts.length > 5 ? parts[5] : null;
            String method = exchange.getRequestMethod();

            Map<String, Map<String, Object>> boardObjects =
                    STUB_BOARDS.computeIfAbsent(boardId, k -> new LinkedHashMap<>());

            if ("GET".equals(method) && objectId == null) {
                sendJson(exchange, 200, Map.of("objects", new ArrayList<>(boardObjects.values())));
            } else if ("POST".equals(method) && objectId == null) {
                byte[] reqBytes = exchange.getRequestBody().readAllBytes();
                @SuppressWarnings("unchecked")
                Map<String, Object> body = STUB_MAPPER.readValue(reqBytes, Map.class);
                String id = UUID.randomUUID().toString();
                Map<String, Object> obj = new LinkedHashMap<>();
                obj.put("id", id);
                obj.put("type", body.get("type"));
                obj.put("x", body.getOrDefault("x", 0));
                obj.put("y", body.getOrDefault("y", 0));
                obj.put("w", body.getOrDefault("w", 200));
                obj.put("h", body.getOrDefault("h", 150));
                obj.put("text", body.getOrDefault("text", ""));
                obj.put("createdBy", body.get("createdBy"));
                boardObjects.put(id, obj);
                sendJson(exchange, 201, Map.of("id", id, "object", obj));
            } else if ("PATCH".equals(method) && objectId != null) {
                byte[] reqBytes = exchange.getRequestBody().readAllBytes();
                Map<String, Object> existing = boardObjects.get(objectId);
                if (existing == null) {
                    sendJson(exchange, 404, Map.of("error", "Object not found", "status", 404));
                    return;
                }
                @SuppressWarnings("unchecked")
                Map<String, Object> updates = STUB_MAPPER.readValue(reqBytes, Map.class);
                for (Map.Entry<String, Object> entry : updates.entrySet()) {
                    if (!"id".equals(entry.getKey())) {
                        existing.put(entry.getKey(), entry.getValue());
                    }
                }
                sendJson(exchange, 200, Map.of("object", existing));
            } else if ("DELETE".equals(method) && objectId != null) {
                if (boardObjects.remove(objectId) == null) {
                    sendJson(exchange, 404, Map.of("error", "Object not found", "status", 404));
                    return;
                }
                sendJson(exchange, 200, Map.of("deleted", true, "id", objectId));
            } else {
                sendJson(exchange, 404, Map.of("error", "Not found", "status", 404));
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
    void objectCrudAndRbacEnforcementThroughSyncBridge() throws Exception {
        MvcResult evalRes = mockMvc.perform(post("/api/eval/session"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode session = objectMapper.readTree(evalRes.getResponse().getContentAsString());
        String boardId = session.get("board_id").asText();
        String ownerToken = session.get("owner_token").asText();
        String editorToken = session.get("editor_token").asText();
        String commenterToken = session.get("commenter_token").asText();
        String viewerToken = session.get("viewer_token").asText();

        // Viewer & Commenter get 403 on POST/PATCH/DELETE objects, 200 on GET
        for (String readOnlyToken : new String[]{viewerToken, commenterToken}) {
            mockMvc.perform(get("/api/boards/" + boardId + "/objects")
                            .header("Authorization", "Bearer " + readOnlyToken))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.objects").isArray());

            mockMvc.perform(post("/api/boards/" + boardId + "/objects")
                            .header("Authorization", "Bearer " + readOnlyToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"type\":\"sticky\",\"text\":\"Blocked\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.status").value(403));
        }

        // Invalid type rejected with 400
        mockMvc.perform(post("/api/boards/" + boardId + "/objects")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"invalid_widget\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        // Editor creates sticky object
        MvcResult createRes = mockMvc.perform(post("/api/boards/" + boardId + "/objects")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"sticky\",\"x\":120,\"y\":240,\"text\":\"Sprint Goal\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").isNotEmpty())
                .andExpect(jsonPath("$.type").value("sticky"))
                .andExpect(jsonPath("$.x").value(120))
                .andExpect(jsonPath("$.y").value(240))
                .andExpect(jsonPath("$.text").value("Sprint Goal"))
                .andExpect(jsonPath("$.createdBy").isNotEmpty())
                .andReturn();

        String objectId = objectMapper.readTree(createRes.getResponse().getContentAsString())
                .get("id").asText();

        // Viewer & Commenter get 403 on PATCH & DELETE of existing object
        for (String readOnlyToken : new String[]{viewerToken, commenterToken}) {
            mockMvc.perform(patch("/api/boards/" + boardId + "/objects/" + objectId)
                            .header("Authorization", "Bearer " + readOnlyToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"text\":\"Tamper\"}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(delete("/api/boards/" + boardId + "/objects/" + objectId)
                            .header("Authorization", "Bearer " + readOnlyToken))
                    .andExpect(status().isForbidden());
        }

        // Owner partially PATCHes object
        mockMvc.perform(patch("/api/boards/" + boardId + "/objects/" + objectId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Updated Goal\",\"x\":300}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(objectId))
                .andExpect(jsonPath("$.text").value("Updated Goal"))
                .andExpect(jsonPath("$.x").value(300))
                .andExpect(jsonPath("$.y").value(240));

        // Viewer sees updated object via GET
        mockMvc.perform(get("/api/boards/" + boardId + "/objects")
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.objects.length()").value(1))
                .andExpect(jsonPath("$.objects[0].text").value("Updated Goal"));

        // Editor deletes object
        mockMvc.perform(delete("/api/boards/" + boardId + "/objects/" + objectId)
                        .header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.deleted").value(true))
                .andExpect(jsonPath("$.id").value(objectId));

        // Patching deleted object returns 404
        mockMvc.perform(patch("/api/boards/" + boardId + "/objects/" + objectId)
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Gone\"}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404));
    }
}
