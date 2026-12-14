package io.kaoto.kompanion.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import java.util.List;

@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
    @JsonSubTypes.Type(value = KompanionEvent.WorkerReady.class, name = "camel.worker.ready"),
    @JsonSubTypes.Type(value = KompanionEvent.TelemetrySnapshot.class, name = "camel.telemetry.snapshot"),
})
public sealed interface KompanionEvent permits KompanionEvent.WorkerReady, KompanionEvent.TelemetrySnapshot {

    /**
     * @param connectorProtocol how the camel-cli-connector talks to the Kompanion: {@code camel-cli-connector/file} or
     *     {@code camel-cli-connector/v<n>} (WebSocket)
     */
    record WorkerReady(String executionId, String camelVersion, String connectorProtocol) implements KompanionEvent {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record RouteStats(
            String routeId,
            String status,
            long exchangesTotal,
            long exchangesFailed,
            long meanProcessingTimeMs,
            long uptimeMs) {}

    record TelemetrySnapshot(String executionId, List<RouteStats> routes) implements KompanionEvent {}
}
