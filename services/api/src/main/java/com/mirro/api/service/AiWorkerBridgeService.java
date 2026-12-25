package com.mirro.api.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirro.api.exception.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

@Service
public class AiWorkerBridgeService {

    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE =
            new ParameterizedTypeReference<>() {};

    private final RestClient restClient;
    private final String internalSecret;
    private final ObjectMapper objectMapper;

    public AiWorkerBridgeService(
            RestClient.Builder restClientBuilder,
            @Value("${ai.worker.url:http://localhost:4001}") String aiWorkerUrl,
            @Value("${app.internal.secret}") String internalSecret,
            ObjectMapper objectMapper
    ) {
        HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(30));

        this.restClient = restClientBuilder
                .baseUrl(aiWorkerUrl)
                .requestFactory(requestFactory)
                .build();
        this.internalSecret = internalSecret;
        this.objectMapper = objectMapper;
    }

    public Map<String, Object> enqueueJob(
            UUID boardId,
            UUID userId,
            String userName,
            String action,
            Map<String, Object> payload
    ) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("boardId", boardId.toString());
            body.put("userId", userId.toString());
            body.put("userName", userName);
            body.put("action", action);
            body.put("payload", payload != null ? payload : Map.of());

            Map<String, Object> response = restClient.post()
                    .uri("/internal/ai/jobs")
                    .header("X-Internal-Secret", internalSecret)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(MAP_TYPE);

            return response != null ? response : Map.of("status", "queued", "action", action);
        } catch (RestClientResponseException ex) {
            throw translateWorkerException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI Facilitator worker service unavailable");
        }
    }

    public Map<String, Object> getJobStatus(String jobId) {
        try {
            Map<String, Object> response = restClient.get()
                    .uri("/internal/ai/jobs/{jobId}", jobId)
                    .header("X-Internal-Secret", internalSecret)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(MAP_TYPE);

            if (response == null) {
                throw ApiException.notFound("AI job not found");
            }
            return response;
        } catch (RestClientResponseException ex) {
            throw translateWorkerException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "AI Facilitator worker service unavailable");
        }
    }

    private ApiException translateWorkerException(RestClientResponseException ex) {
        HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
        if (status == null) {
            status = HttpStatus.BAD_GATEWAY;
        }

        String message = "AI worker bridge error";
        try {
            Map<String, Object> errBody = objectMapper.readValue(
                    ex.getResponseBodyAsByteArray(),
                    new TypeReference<>() {}
            );
            if (errBody != null && errBody.get("error") instanceof String errMsg && !errMsg.isBlank()) {
                message = errMsg;
            }
        } catch (Exception ignored) {
            if (status == HttpStatus.NOT_FOUND) {
                message = "AI job not found";
            } else if (status == HttpStatus.BAD_REQUEST) {
                message = "Invalid AI request payload";
            }
        }

        return new ApiException(status, message);
    }
}
