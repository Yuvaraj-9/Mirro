package com.mirro.api.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mirro.api.exception.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class SyncBridgeService {

    private static final Logger log = LoggerFactory.getLogger(SyncBridgeService.class);

    public static final Set<String> VALID_OBJECT_TYPES = Set.of(
            "sticky", "rect", "ellipse", "text", "connector", "frame"
    );

    private static final ParameterizedTypeReference<Map<String, Object>> MAP_TYPE =
            new ParameterizedTypeReference<>() {};

    private final RestClient restClient;
    private final String internalSecret;
    private final ObjectMapper objectMapper;

    public SyncBridgeService(
            RestClient.Builder restClientBuilder,
            @Value("${sync.server.url:http://localhost:4000}") String syncServerUrl,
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
                .baseUrl(syncServerUrl)
                .requestFactory(requestFactory)
                .build();
        this.internalSecret = internalSecret;
        this.objectMapper = objectMapper;
    }

    public boolean isValidObjectType(Object rawType) {
        return rawType instanceof String s && VALID_OBJECT_TYPES.contains(s);
    }

    public Map<String, Object> listObjects(UUID boardId) {
        try {
            return restClient.get()
                    .uri("/internal/boards/{boardId}/objects", boardId)
                    .header("X-Internal-Secret", internalSecret)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(MAP_TYPE);
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> createObject(UUID boardId, Map<String, Object> payload) {
        try {
            Map<String, Object> response = restClient.post()
                    .uri("/internal/boards/{boardId}/objects", boardId)
                    .header("X-Internal-Secret", internalSecret)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(MAP_TYPE);

            if (response != null && response.get("object") instanceof Map<?, ?> objMap) {
                return (Map<String, Object>) objMap;
            }
            return response != null ? response : Map.of();
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    public Map<String, Object> bulkCreateObjects(
            UUID boardId,
            List<Map<String, Object>> objects,
            boolean compactImmediately
    ) {
        try {
            Map<String, Object> body = Map.of(
                    "objects", objects,
                    "compactImmediately", compactImmediately
            );
            Map<String, Object> response = restClient.post()
                    .uri("/internal/boards/{boardId}/objects/bulk", boardId)
                    .header("X-Internal-Secret", internalSecret)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(MAP_TYPE);
            return response != null ? response : Map.of("created", objects.size());
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> updateObject(UUID boardId, String objectId, Map<String, Object> updates) {
        try {
            Map<String, Object> response = restClient.patch()
                    .uri("/internal/boards/{boardId}/objects/{objectId}", boardId, objectId)
                    .header("X-Internal-Secret", internalSecret)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(updates)
                    .retrieve()
                    .body(MAP_TYPE);

            if (response != null && response.get("object") instanceof Map<?, ?> objMap) {
                return (Map<String, Object>) objMap;
            }
            return response != null ? response : Map.of();
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    public Map<String, Object> deleteObject(UUID boardId, String objectId) {
        try {
            Map<String, Object> response = restClient.delete()
                    .uri("/internal/boards/{boardId}/objects/{objectId}", boardId, objectId)
                    .header("X-Internal-Secret", internalSecret)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(MAP_TYPE);

            return response != null ? response : Map.of("deleted", true, "id", objectId);
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    public byte[] getBoardSnapshot(UUID boardId) {
        try {
            Map<String, Object> response = restClient.get()
                    .uri("/internal/boards/{boardId}/snapshot", boardId)
                    .header("X-Internal-Secret", internalSecret)
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(MAP_TYPE);

            if (response == null || !(response.get("snapshotBase64") instanceof String b64)) {
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Invalid snapshot response from sync server");
            }
            return Base64.getDecoder().decode(b64);
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    public Map<String, Object> restoreBoardSnapshot(
            UUID boardId,
            byte[] snapshotBytes,
            String restoredBy,
            String versionLabel
    ) {
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("snapshotBase64", Base64.getEncoder().encodeToString(snapshotBytes));
            body.put("restoredBy", restoredBy);
            body.put("versionLabel", versionLabel);

            Map<String, Object> response = restClient.post()
                    .uri("/internal/boards/{boardId}/restore", boardId)
                    .header("X-Internal-Secret", internalSecret)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(MAP_TYPE);
            return response != null ? response : Map.of("restored", true);
        } catch (RestClientResponseException ex) {
            throw translateSyncException(ex);
        } catch (RestClientException ex) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Realtime sync service unavailable");
        }
    }

    public void broadcastBoardEvent(UUID boardId, Map<String, Object> event) {
        try {
            restClient.post()
                    .uri("/internal/boards/{boardId}/events", boardId)
                    .header("X-Internal-Secret", internalSecret)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(event)
                    .retrieve()
                    .toBodilessEntity();
        } catch (Exception ex) {
            log.warn("Non-fatal: failed broadcasting live board event for board {}", boardId, ex);
        }
    }

    private ApiException translateSyncException(RestClientResponseException ex) {
        HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
        if (status == null) {
            status = HttpStatus.BAD_GATEWAY;
        }

        String message = "Sync bridge error";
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
                message = "Object not found";
            } else if (status == HttpStatus.BAD_REQUEST) {
                message = "Invalid object payload";
            }
        }

        return new ApiException(status, message);
    }
}
