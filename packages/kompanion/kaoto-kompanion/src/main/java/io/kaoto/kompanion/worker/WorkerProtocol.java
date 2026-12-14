package io.kaoto.kompanion.worker;

import com.fasterxml.jackson.databind.JsonNode;

/** Wire protocol spoken by a connected worker. Detected from the first frame the worker sends. */
public enum WorkerProtocol {
    /** Apache Camel's camel-cli-connector WebSocket transport: versioned {"v":1,"type":...} envelope. */
    CONNECTOR,
    /**
     * Apache Camel's camel-cli-connector file transport: the files {@code ~/.camel/{pid}-*.json}, turned into the
     * frames of the WebSocket transport by {@link FileWorker}. Never detected from a frame: set when the app is
     * discovered.
     */
    FILE;

    /**
     * Detects the protocol of a WebSocket worker from its first frame: {@link #CONNECTOR} for the connector's
     * {@code hello}, null for any other frame.
     */
    public static WorkerProtocol detect(JsonNode firstFrame) {
        if (firstFrame.hasNonNull("v") && "hello".equals(firstFrame.path("type").asText())) {
            return CONNECTOR;
        }
        return null;
    }
}
