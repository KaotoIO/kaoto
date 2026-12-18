# kaoto-kompanion

The Kompanion itself. Kaoto starts the runner jar, reads `KAOTO_KOMPANION_PORT=<port>` from its
stdout and uses the REST + SSE API on `127.0.0.1:<port>`. Camel apps reach it through the
camel-cli-connector: over the WebSocket endpoint `/v1/worker/connect`, or through the connector's
files in `~/.camel`, which `FileWorkerDiscovery` watches. The [README](../README.md) describes the
API and every configuration property.

## Packages

| Package  | Purpose                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------- |
| `api`    | REST resources: `CommandResource`, `EventResource` (SSE, subscriptions), `ExecutionResource`          |
| `engine` | `ExecutionEngine` and `EngineDispatcher` behind `POST /v1/executions`; Camel and Citrus are stubs     |
| `model`  | API model: `KompanionCommand`, `KompanionEvent`, `CommandResult`, `ExecutionInfo`, `ExecutionContext` |
| `worker` | Everything between the API and the Camel apps: transports, registry, event log                        |

## How a command and its events flow

1. `CommandResource` looks up the app in `WorkerRegistry`, checks with `ConnectorActions` that its
   Camel version can run the command, and encodes it with `ConnectorProtocolCodec` as a connector
   action frame.
2. The registry sends the frame on the app's channel: the WebSocket connection
   (`WorkerWebSocketHandler`) or the app's `FileWorker`, which writes it as an action file.
3. The app's frames (`hello`, `result`, `snapshot`) come back the same way and go to
   `ConnectorFrameHandler`. A `result` completes the pending command; every frame is published to
   the execution's `ExecutionEventBus`, which the SSE clients read.

## Key classes

- [`WorkerRegistry`](src/main/java/io/kaoto/kompanion/worker/WorkerRegistry.java): the connected
  apps by execution id, their protocol and Camel version, and the pending and polled command results.
- [`WorkerWebSocketHandler`](src/main/java/io/kaoto/kompanion/worker/WorkerWebSocketHandler.java):
  the `@WebSocket` endpoint for apps on the WebSocket transport; checks the token and the `Origin`.
- [`FileWorkerDiscovery`](src/main/java/io/kaoto/kompanion/worker/FileWorkerDiscovery.java): finds
  the apps of the file transport by their lock file `~/.camel/<pid>` and registers them as `pid-<pid>`.
- [`FileWorker`](src/main/java/io/kaoto/kompanion/worker/FileWorker.java): turns the files of one
  app into connector frames (snapshot files are re-read until they parse, trace and receive are
  tailed) and runs actions as files. Works out the result where the connector writes none.
- [`ConnectorFrameHandler`](src/main/java/io/kaoto/kompanion/worker/ConnectorFrameHandler.java):
  handles the connector frames of either transport.
- [`ConnectorProtocolCodec`](src/main/java/io/kaoto/kompanion/worker/ConnectorProtocolCodec.java):
  commands to connector actions, connector frames to `camel.worker.ready` and
  `camel.telemetry.snapshot`.
- [`ConnectorActions`](src/main/java/io/kaoto/kompanion/worker/ConnectorActions.java): the
  connector actions of each Camel version, and whether the app has one or several action slots.
  Taken from the connector sources: update it when a Camel release adds actions.
- [`ExecutionEventBus`](src/main/java/io/kaoto/kompanion/worker/ExecutionEventBus.java): the event
  log of each execution: events in a bounded ring, the latest value of every state, each SSE client
  reading at its own pace.
- [`SnapshotSlicer`](src/main/java/io/kaoto/kompanion/worker/SnapshotSlicer.java): cuts connector
  snapshots per route for the filtered clients.
- [`ConnectorDemand`](src/main/java/io/kaoto/kompanion/worker/ConnectorDemand.java): keeps trace
  and debug on while filtered clients ask for them (`ensure`), and removes the breakpoints of
  clients that are gone.

## Build and test

```bash
./mvnw clean package -pl kaoto-kompanion -am             # runner jar
./mvnw quarkus:dev -pl kaoto-kompanion -Dquarkus.http.port=8000
./mvnw test -pl kaoto-kompanion                          # unit and @QuarkusTest tests
```

`FakeConnector` in the tests writes the files of the file transport the way the connector does.
