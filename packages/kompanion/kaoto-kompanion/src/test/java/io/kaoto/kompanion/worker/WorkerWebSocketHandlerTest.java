package io.kaoto.kompanion.worker;

import static org.junit.jupiter.api.Assertions.*;

import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;
import io.smallrye.mutiny.Multi;
import jakarta.inject.Inject;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;

@QuarkusTest
class WorkerWebSocketHandlerTest {

    private static final String HELLO =
            "{\"v\":1,\"type\":\"hello\",\"camelVersion\":\"4.23.0\",\"name\":\"app\",\"runtime\":{\"pid\":1}}";

    @TestHTTPResource("/v1/worker/connect")
    URI wsUri;

    @Inject
    WorkerRegistry registry;

    @Inject
    ExecutionEventBus eventBus;

    @Test
    void connectRegistersAndDisconnectUnregisters() throws Exception {
        String executionId = "test-exec-lifecycle";

        WebSocket ws = connect(executionId);
        assertTrue(registry.isConnected(executionId));

        ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").join();
        Thread.sleep(300);
        assertFalse(registry.isConnected(executionId));
    }

    @Test
    void resultFrameCompletesThePendingCommand() throws Exception {
        String executionId = "test-exec-result-" + System.nanoTime();
        String correlationId = "corr-1";
        WebSocket ws = connect(executionId);
        ws.sendText(HELLO, true).join();
        // simulates CommandResource sending a command
        var ackFuture = registry.sendCommand(executionId, correlationId, "{}");

        ws.sendText(
                        "{\"v\":1,\"type\":\"result\",\"ok\":true,\"requestId\":\"" + correlationId
                                + "\",\"result\":{\"status\":\"success\"}}",
                        true)
                .join();

        // completed by the server-side handler, not by this test
        assertTrue(ackFuture.get(5, TimeUnit.SECONDS).success());
        ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").join();
    }

    @Test
    void helloIsPublishedAsWorkerReady() throws Exception {
        String executionId = "test-exec-hello-" + System.nanoTime();
        WebSocket ws = connect(executionId);
        var firstEvent = new CompletableFuture<String>();
        streamOf(executionId).subscribe().with(firstEvent::complete);

        ws.sendText(HELLO, true).join();

        String event = firstEvent.get(5, TimeUnit.SECONDS);
        assertTrue(event.contains("\"type\":\"camel.worker.ready\""), event);
        assertTrue(event.contains("\"connectorProtocol\":\"camel-cli-connector/v1\""), event);
        assertEquals(WorkerProtocol.CONNECTOR, registry.protocol(executionId).get(1, TimeUnit.SECONDS));
        ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").join();
    }

    @Test
    void frameBeforeTheHelloIsIgnored() throws Exception {
        String executionId = "test-exec-before-hello-" + System.nanoTime();
        WebSocket ws = connect(executionId);
        var firstEvent = new CompletableFuture<String>();
        streamOf(executionId).subscribe().with(firstEvent::complete);

        // frames of one connection are handled in order: the hello's event is the first one only when the frame
        // before it was dropped
        ws.sendText("{\"type\":\"camel.route.started\",\"executionId\":\"" + executionId + "\"}", true)
                .join();
        ws.sendText(HELLO, true).join();

        String event = firstEvent.get(5, TimeUnit.SECONDS);
        assertTrue(event.contains("\"type\":\"camel.worker.ready\""), event);
        ws.sendClose(WebSocket.NORMAL_CLOSURE, "done").join();
    }

    /** Connects a worker and waits until the server-side @OnOpen registered it: they run on different threads. */
    private WebSocket connect(String executionId) throws Exception {
        URI uri = URI.create(wsUri.toString().replace("http", "ws") + "?executionId=" + executionId);
        var opened = new CompletableFuture<Void>();
        WebSocket ws = HttpClient.newHttpClient()
                .newWebSocketBuilder()
                .buildAsync(uri, new WebSocket.Listener() {
                    @Override
                    public void onOpen(WebSocket webSocket) {
                        webSocket.request(1);
                        opened.complete(null);
                    }
                })
                .join();
        opened.get(5, TimeUnit.SECONDS);
        for (int i = 0; i < 50 && !registry.isConnected(executionId); i++) {
            Thread.sleep(100);
        }
        assertTrue(registry.isConnected(executionId), "Server-side @OnOpen did not register execution in time");
        return ws;
    }

    private Multi<String> streamOf(String executionId) {
        Multi<String> stream = eventBus.streamFor(executionId);
        assertNotNull(stream, "No event bus stream for " + executionId);
        return stream;
    }
}
