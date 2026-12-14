package io.kaoto.e2e;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.kaoto.e2e.support.FixtureApp;
import io.kaoto.e2e.support.KompanionProcess;
import io.kaoto.e2e.support.SseClient;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/**
 * One cell of the catalog matrix (catalog-matrix/catalog-matrix.mjs): one Camel version of the Kaoto catalog, launched
 * one way (a Maven app with java, or camel run), on one transport of the camel-cli-connector (files or WebSocket).
 *
 * <p>The test plays Kaoto and drives the app only through the Kompanion's API. Every step is checked on its own and
 * written to {@code MATRIX_RESULTS} as a row (launch, transport, entry, step, OK|FAIL|SKIP, detail), so one failing
 * step does not hide the others. The test itself does not fail on a step: the script compares the rows with the known
 * failures.
 *
 * <p>Environment: {@code MATRIX_COMMAND} (the launch command, one argument per line; {@code {HOME}} is replaced by a
 * camel home of its own, {@code {WSURL}} and {@code {TOKEN}} by the WebSocket address and token),
 * {@code MATRIX_WORKDIR}, {@code MATRIX_LAUNCH}, {@code MATRIX_TRANSPORT} ({@code file} or {@code websocket}),
 * {@code MATRIX_ENTRY}, {@code MATRIX_CAMEL_VERSION} (expected in camel.worker.ready), {@code MATRIX_START_SECONDS},
 * {@code MATRIX_RESULTS} and {@code MATRIX_LOG_DIR}.
 */
@EnabledIfEnvironmentVariable(named = "MATRIX_COMMAND", matches = "(?s).+")
class CatalogMatrixE2EIT {

    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Duration STEP_TIMEOUT = Duration.ofSeconds(20);
    private static final String WS_EXECUTION_ID = "matrix";

    private final String transport = env("MATRIX_TRANSPORT");
    private final String camelVersion = env("MATRIX_CAMEL_VERSION");
    private final Path logDir = Path.of(env("MATRIX_LOG_DIR"));

    private KompanionProcess kompanion;
    private FixtureApp app;
    private SseClient sse;
    private String executionId;
    private long camelPid;
    /** Set when a step left nothing to test: the later steps are skipped with this reason. */
    private String skipReason;

    @FunctionalInterface
    private interface Step {
        void run() throws Exception;
    }

    @Test
    void catalogEntryWorksWithTheKompanion() throws Exception {
        try {
            step("ready", this::ready);
            step("route-stop", () -> {
                assertCommand(routeCommand("stop", "orders"), "acked");
                awaitRouteState("orders", "Stopped");
            });
            step("route-start", () -> {
                assertCommand(routeCommand("start", "orders"), "acked");
                awaitRouteState("orders", "Started");
            });
            step("route-suspend", () -> assertCommand(routeCommand("suspend", "orders"), "acked"));
            step("route-resume", () -> {
                assertCommand(routeCommand("resume", "orders"), "acked");
                awaitRouteState("orders", "Started");
            });
            step("route-unknown", () -> assertCommand(routeCommand("start", "does-not-exist"), "failed"));
            step("inject", () -> {
                assertCommand(inject("{\"X-Kaoto\":\"e2e\"}", "order-1", null), "acked");
                awaitLog("orders received: order-1");
            });
            step("send-inout", () -> {
                JsonNode inOut = assertCommand(
                        connectorAction("{\"action\":\"send\",\"endpoint\":\"direct:orders\",\"body\":\"order-2\","
                                + "\"exchangePattern\":\"InOut\"}"),
                        "acked");
                assertEquals("success", inOut.path("detail").asText(), inOut.toString());
            });
            step("send-failing", () -> {
                JsonNode failed = assertCommand(
                        connectorAction("{\"action\":\"send\",\"endpoint\":\"direct:orders\",\"body\":\"order-3\","
                                + "\"headers\":[{\"key\":\"fail\",\"value\":\"true\"}]}"),
                        "failed");
                assertTrue(failed.path("detail").asText().contains("boom"), failed.toString());
            });
            if (atLeast(camelVersion, 4, 23)) {
                step("inject-base64", () -> {
                    String body = Base64.getEncoder().encodeToString("binary-1".getBytes(StandardCharsets.UTF_8));
                    assertCommand(inject("{}", body, "base64"), "acked");
                    awaitLog("orders received: binary-1");
                });
            } else {
                record("inject-base64", "SKIP", "bodyEncoding needs Camel 4.23");
            }
            step("trace-on", () -> {
                assertCommand(connectorAction("{\"action\":\"trace\",\"enabled\":\"true\"}"), "acked");
                for (int i = 1; i <= 3; i++) {
                    assertCommand(inject("{}", "traced-" + i, null), "acked");
                }
                await(() -> traced(sse.events(), "traced-3"), "the trace of traced-3");
            });
            step("trace-off", () -> {
                assertCommand(connectorAction("{\"action\":\"trace\",\"enabled\":\"false\"}"), "acked");
                awaitStatus(s -> !s.path("trace").path("enabled").asBoolean(true), "trace off");
            });
            step("reset-stats", () -> {
                assertCommand(connectorAction("{\"action\":\"reset-stats\"}"), "acked");
                awaitStatus(s -> exchanges(s, "orders").path("exchangesTotal").asLong() == 0, "statistics reset");
            });
            // 4.18 needs every argument of route-dump
            step(
                    "route-dump",
                    () -> assertCommand(
                            connectorAction("{\"action\":\"route-dump\",\"filter\":\"*\",\"format\":\"yaml\","
                                    + "\"uriAsParameters\":\"false\"}"),
                            "acked"));
            step("action-422", () -> {
                var response = post(connectorAction("{\"action\":\"no-such-action\"}"));
                assertEquals(422, response.statusCode(), response.body());
            });
            step("subscription", this::filteredSubscription);
            step("worker-stop", () -> {
                assertCommand("{\"type\":\"camel.cmd.worker.stop\"}", "acked");
                await(
                        () -> kompanion.log().contains("Worker disconnected: execution=" + executionId),
                        "the Kompanion to see the app go");
            });
            step("jvm-exit", () -> {
                var camel = ProcessHandle.of(camelPid);
                if (camel.isPresent()) {
                    camel.get().onExit().get(30, java.util.concurrent.TimeUnit.SECONDS);
                }
            });
        } finally {
            saveLogs();
            if (sse != null) sse.close();
            if (app != null) app.close();
            if (kompanion != null) kompanion.close();
        }
    }

    // ---- steps ----

    private void ready() throws Exception {
        List<String> kompanionOptions = new ArrayList<>(List.of("-Dkaoto.kompanion.file-transport.exit-timeout=3s"));
        List<String> command = List.of(env("MATRIX_COMMAND").strip().split("\n"));
        String token = UUID.randomUUID().toString();
        Path home = null;
        if ("websocket".equals(transport)) {
            kompanionOptions.add("-Dkaoto.kompanion.worker-token=" + token);
            kompanionOptions.add("-Dkaoto.kompanion.file-transport.enabled=false");
        } else if (command.stream().anyMatch(a -> a.contains("{HOME}"))) {
            // a camel home of its own: no other app of the machine is found
            home = Files.createTempDirectory("matrix-camel-home");
            kompanionOptions.add("-Dkaoto.kompanion.file-transport.camel-home=" + home);
        } else {
            // camel run writes to the camel home of the user
            kompanionOptions.add("-Dkaoto.kompanion.file-transport.camel-home=" + System.getProperty("user.home"));
        }
        kompanion = KompanionProcess.start(kompanionOptions);
        String wsUrl = kompanion.baseUrl().replace("http", "ws") + "/v1/worker/connect?executionId=" + WS_EXECUTION_ID;
        List<String> resolved = new ArrayList<>();
        for (String arg : command) {
            arg = arg.strip().replace("{WSURL}", wsUrl).replace("{TOKEN}", token);
            resolved.add(home != null ? arg.replace("{HOME}", home.toString()) : arg);
        }
        app = FixtureApp.start(resolved, Path.of(env("MATRIX_WORKDIR")), logDir);

        Instant deadline = Instant.now().plusSeconds(Long.parseLong(env("MATRIX_START_SECONDS")));
        JsonNode execution = null;
        while (execution == null) {
            execution = findExecution();
            if (execution == null) {
                assertTrue(app.isAlive(), () -> "the app exited: " + cause(app.log()));
                assertTrue(Instant.now().isBefore(deadline), "the Kompanion did not find the app");
                Thread.sleep(500);
            }
        }
        executionId = execution.path("executionId").asText();
        camelPid = execution.path("pid").asLong(-1);
        sse = SseClient.subscribe(kompanion.baseUrl() + "/v1/executions/" + executionId + "/events");
        JsonNode ready =
                sse.await(e -> "camel.worker.ready".equals(e.path("type").asText()), STEP_TIMEOUT);
        assertNotNull(ready, "no camel.worker.ready");
        assertEquals(camelVersion, ready.path("camelVersion").asText(), "camelVersion of camel.worker.ready");
        assertEquals(
                "websocket".equals(transport) ? "camel-cli-connector/v1" : "camel-cli-connector/file",
                ready.path("connectorProtocol").asText());
    }

    /** The execution of the launched app: over WebSocket by its id, over files by the pid of the app's JVM. */
    private JsonNode findExecution() throws Exception {
        var response = HTTP.send(
                HttpRequest.newBuilder(URI.create(kompanion.baseUrl() + "/v1/executions"))
                        .build(),
                HttpResponse.BodyHandlers.ofString());
        List<Long> pids = app.processes().stream().map(ProcessHandle::pid).toList();
        for (JsonNode e : MAPPER.readTree(response.body())) {
            boolean ours = "websocket".equals(transport)
                    ? WS_EXECUTION_ID.equals(e.path("executionId").asText())
                    : pids.contains(e.path("pid").asLong(-1));
            // the hello carries the Camel version: wait for it
            if (ours && e.hasNonNull("camelVersion")) {
                return e;
            }
        }
        return null;
    }

    private void filteredSubscription() throws Exception {
        try (SseClient filtered = SseClient.subscribe(kompanion.baseUrl() + "/v1/executions/" + executionId
                + "/events?kinds=status,trace&routes=orders&ensure=trace")) {
            assertNotNull(
                    filtered.await(
                            e -> "kompanion.subscribed".equals(e.path("type").asText()), STEP_TIMEOUT),
                    "no kompanion.subscribed");
            awaitStatus(s -> s.path("trace").path("enabled").asBoolean(false), "trace turned on for the client");
            assertCommand(inject("{}", "subscribed-1", null), "acked");
            await(() -> traced(filtered.events(), "subscribed-1"), "the trace of subscribed-1 for the client");
            assertTrue(
                    filtered.events().stream()
                            .noneMatch(e -> "control".equals(e.path("routeId").asText())),
                    "a route the client does not want");
        }
        awaitStatus(s -> !s.path("trace").path("enabled").asBoolean(true), "trace turned off after the client");
    }

    // ---- recording ----

    private void step(String name, Step step) {
        if (skipReason != null) {
            record(name, "SKIP", skipReason);
            return;
        }
        try {
            step.run();
            record(name, "OK", "");
        } catch (Throwable t) {
            String detail = t.getMessage() != null ? t.getMessage() : t.toString();
            record(name, "FAIL", detail);
            if ("ready".equals(name)) {
                skipReason = "not ready";
            }
        }
    }

    private void record(String step, String result, String detail) {
        String row =
                String.join("\t", env("MATRIX_LAUNCH"), transport, env("MATRIX_ENTRY"), step, result, oneLine(detail))
                        + "\n";
        try {
            Files.writeString(
                    Path.of(env("MATRIX_RESULTS")), row, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
        } catch (Exception e) {
            throw new IllegalStateException("cannot write the results", e);
        }
    }

    private void saveLogs() throws Exception {
        if (kompanion != null) {
            Files.writeString(logDir.resolve("kompanion.log"), kompanion.log());
        }
    }

    // ---- helpers ----

    private static String env(String name) {
        String value = System.getenv(name);
        if (value == null) {
            throw new IllegalStateException(name + " is not set");
        }
        return value;
    }

    /** Whether a version such as 4.23.0 or 4.18.3.redhat-00005 is at least major.minor. */
    static boolean atLeast(String version, int major, int minor) {
        String[] parts = version.split("[.-]");
        int ma = Integer.parseInt(parts[0]);
        int mi = Integer.parseInt(parts[1]);
        return ma > major || (ma == major && mi >= minor);
    }

    private static String oneLine(String text) {
        String line = text.replaceAll("\\s+", " ").strip();
        return line.length() > 200 ? line.substring(0, 200) + "..." : line;
    }

    /** The first exception in the log, or its last line. */
    private static String cause(String log) {
        String[] lines = log.strip().split("\n");
        for (String line : lines) {
            if (line.contains("Exception:")) {
                return line.strip();
            }
        }
        return lines[lines.length - 1];
    }

    private static String routeCommand(String command, String routeId) {
        return "{\"type\":\"camel.cmd.route." + command + "\",\"routeId\":\"" + routeId + "\"}";
    }

    private static String inject(String headers, String body, String bodyEncoding) {
        return "{\"type\":\"camel.cmd.exchange.inject\",\"endpoint\":\"direct:orders\",\"headers\":" + headers
                + ",\"body\":\"" + body + "\""
                + (bodyEncoding != null ? ",\"bodyEncoding\":\"" + bodyEncoding + "\"" : "") + "}";
    }

    private static String connectorAction(String action) {
        return "{\"type\":\"camel.cmd.connector.action\",\"action\":" + action + "}";
    }

    private static boolean traced(List<JsonNode> events, String body) {
        return events.stream()
                .filter(e -> isSnapshot(e, "trace"))
                .anyMatch(e -> e.path("data").toString().contains(body));
    }

    private JsonNode assertCommand(String command, String expectedStatus) throws Exception {
        var response = post(command);
        assertEquals(200, response.statusCode(), () -> "HTTP " + response.statusCode() + " " + response.body());
        JsonNode json = MAPPER.readTree(response.body());
        assertEquals(expectedStatus, json.path("status").asText(), response::body);
        return json;
    }

    private HttpResponse<String> post(String body) throws Exception {
        var request = HttpRequest.newBuilder()
                .uri(URI.create(kompanion.baseUrl() + "/v1/executions/" + executionId + "/commands"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
        return HTTP.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private static boolean isSnapshot(JsonNode e, String kind) {
        return "camel.connector.snapshot".equals(e.path("type").asText())
                && kind.equals(e.path("kind").asText());
    }

    private static JsonNode exchanges(JsonNode status, String routeId) {
        for (JsonNode r : status.path("routes")) {
            if (routeId.equals(r.path("routeId").asText())) {
                return r.path("statistics");
            }
        }
        return MAPPER.createObjectNode();
    }

    /** Waits for a status snapshot, received from now on, that matches. */
    private void awaitStatus(Predicate<JsonNode> predicate, String what) throws Exception {
        int from = sse.events().size();
        await(
                () -> {
                    var events = sse.events();
                    for (int i = from; i < events.size(); i++) {
                        if (isSnapshot(events.get(i), "status")
                                && predicate.test(events.get(i).path("data"))) {
                            return true;
                        }
                    }
                    return false;
                },
                what);
    }

    private void awaitRouteState(String routeId, String state) throws Exception {
        awaitStatus(
                s -> {
                    for (JsonNode r : s.path("routes")) {
                        if (routeId.equals(r.path("routeId").asText())
                                && state.equals(r.path("state").asText())) {
                            return true;
                        }
                    }
                    return false;
                },
                routeId + " " + state);
    }

    private void awaitLog(String text) throws Exception {
        await(() -> app.log().contains(text), "'" + text + "' in the app log");
    }

    private static void await(BooleanSupplier condition, String what) throws Exception {
        Instant deadline = Instant.now().plus(STEP_TIMEOUT);
        while (!condition.getAsBoolean()) {
            if (Instant.now().isAfter(deadline)) {
                fail("timed out waiting for " + what);
            }
            Thread.sleep(100);
        }
    }
}
