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
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
        "app.eval.enabled=true",
        "app.internal.secret=test-day5-ai-secret"
})
@AutoConfigureMockMvc
class Day5AiIntegrationTest {

    private static HttpServer stubAiWorker;
    private static int stubPort;
    private static final ObjectMapper STUB_MAPPER = new ObjectMapper();

    @BeforeAll
    static void startStubAiWorker() throws IOException {
        stubAiWorker = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stubAiWorker.setExecutor(Executors.newCachedThreadPool());
        stubPort = stubAiWorker.getAddress().getPort();

        stubAiWorker.createContext("/internal/ai/jobs", exchange -> {
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            String secret = exchange.getRequestHeaders().getFirst("X-Internal-Secret");
            if (!"test-day5-ai-secret".equals(secret)) {
                sendJson(exchange, 401, Map.of("error", "Unauthorized", "status", 401));
                return;
            }

            String method = exchange.getRequestMethod();
            String path = exchange.getRequestURI().getPath();
            if ("POST".equalsIgnoreCase(method) && "/internal/ai/jobs".equals(path)) {
                JsonNode req = STUB_MAPPER.readTree(reqBytes);
                String action = req.has("action") ? req.get("action").asText() : "diagram";
                String jobId = "job-" + UUID.randomUUID();
                sendJson(exchange, 202, Map.of(
                        "jobId", jobId,
                        "status", "queued",
                        "action", action
                ));
            } else if ("GET".equalsIgnoreCase(method) && path.startsWith("/internal/ai/jobs/")) {
                String jobId = path.substring("/internal/ai/jobs/".length());
                if ("missing-job".equals(jobId)) {
                    sendJson(exchange, 404, Map.of("error", "AI job not found", "status", 404));
                } else {
                    sendJson(exchange, 200, Map.of(
                            "jobId", jobId,
                            "status", "completed",
                            "progress", 100,
                            "action", "diagram",
                            "message", "Diagram generated"
                    ));
                }
            } else {
                sendJson(exchange, 404, Map.of("error", "Not found", "status", 404));
            }
        });

        stubAiWorker.start();
    }

    @AfterAll
    static void stopStubAiWorker() {
        if (stubAiWorker != null) {
            stubAiWorker.stop(0);
        }
    }

    @DynamicPropertySource
    static void configureProperties(DynamicPropertyRegistry registry) {
        registry.add("ai.worker.url", () -> "http://127.0.0.1:" + stubPort);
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
    void aiFacilitatorEndpointsEnforceRbacAndValidatePayloads() throws Exception {
        MvcResult evalRes = mockMvc.perform(post("/api/eval/session"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode session = objectMapper.readTree(evalRes.getResponse().getContentAsString());
        String boardId = session.get("board_id").asText();
        String ownerToken = session.get("owner_token").asText();
        String editorToken = session.get("editor_token").asText();
        String commenterToken = session.get("commenter_token").asText();
        String viewerToken = session.get("viewer_token").asText();

        // 1. Viewer and Commenter MUST get 403 Forbidden on all 3 mutating AI endpoints
        for (String blockedToken : new String[]{viewerToken, commenterToken}) {
            mockMvc.perform(post("/api/boards/" + boardId + "/ai/cluster")
                            .header("Authorization", "Bearer " + blockedToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(post("/api/boards/" + boardId + "/ai/diagram")
                            .header("Authorization", "Bearer " + blockedToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"prompt\":\"URL shortener\"}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(post("/api/boards/" + boardId + "/ai/summarize")
                            .header("Authorization", "Bearer " + blockedToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(post("/api/boards/" + boardId + "/ai/critique")
                            .header("Authorization", "Bearer " + blockedToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{}"))
                    .andExpect(status().isForbidden());
        }

        // 2. Empty diagram prompt returns 400 Bad Request for Editor/Owner
        mockMvc.perform(post("/api/boards/" + boardId + "/ai/diagram")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"   \"}"))
                .andExpect(status().isBadRequest());

        // 3. Editor and Owner receive 202 Accepted on cluster, diagram, summarize
        mockMvc.perform(post("/api/boards/" + boardId + "/ai/cluster")
                        .header("Authorization", "Bearer " + editorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selectedIds\":[\"s1\",\"s2\"]}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("queued"))
                .andExpect(jsonPath("$.action").value("cluster"))
                .andExpect(jsonPath("$.jobId").isString());

        MvcResult diagramRes = mockMvc.perform(post("/api/boards/" + boardId + "/ai/diagram")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"prompt\":\"draw the architecture of a URL shortener\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("queued"))
                .andExpect(jsonPath("$.action").value("diagram"))
                .andExpect(jsonPath("$.jobId").isString())
                .andReturn();

        String jobId = objectMapper.readTree(diagramRes.getResponse().getContentAsString()).get("jobId").asText();

        mockMvc.perform(post("/api/boards/" + boardId + "/ai/summarize")
                        .header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("queued"))
                .andExpect(jsonPath("$.action").value("summarize"));

        mockMvc.perform(post("/api/boards/" + boardId + "/ai/critique")
                        .header("Authorization", "Bearer " + editorToken))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("queued"))
                .andExpect(jsonPath("$.action").value("critique"));

        // 4. Viewer+ can inspect AI job status (200), unknown job returns 404
        mockMvc.perform(get("/api/boards/" + boardId + "/ai/jobs/" + jobId)
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.jobId").value(jobId))
                .andExpect(jsonPath("$.status").value("completed"));

        mockMvc.perform(get("/api/boards/" + boardId + "/ai/jobs/missing-job")
                        .header("Authorization", "Bearer " + viewerToken))
                .andExpect(status().isNotFound());
    }
}
