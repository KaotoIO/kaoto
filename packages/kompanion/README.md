# Kaoto Kompanion

The Kompanion is a small Quarkus server that Kaoto (for example the VS Code extension) starts next
to the Camel applications a developer runs. It finds those applications and offers one HTTP API to
control their routes, send them messages and follow what happens in them.

```
 Kaoto (VS Code extension, curl, ...)
        │  HTTP: REST commands, SSE events
        ▼
 Kaoto Kompanion  (kaoto-kompanion/)
        │  camel-cli-connector: WebSocket, or files in ~/.camel
        ▼
 Camel application  (Camel Main, Spring Boot or Quarkus)
```

The Camel application needs no Kaoto code. The Kompanion talks to the **camel-cli-connector**, the
same component the `camel` CLI uses (`camel get`, `camel trace`, ...). `camel run` adds it by
itself; a Maven project adds one dependency:

| Runtime     | Dependency                                                |
| ----------- | --------------------------------------------------------- |
| Camel Main  | `org.apache.camel:camel-cli-connector`                    |
| Spring Boot | `org.apache.camel.springboot:camel-cli-connector-starter` |
| Quarkus     | `org.apache.camel.quarkus:camel-quarkus-cli-connector`    |

The connector reaches the Kompanion in one of two ways:

| Transport | Camel versions | Setup                                                                                                       |
| --------- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| Files     | every version  | None. The connector writes its state to `~/.camel/<pid>-*.json`; the Kompanion finds the app as `pid-<pid>` |
| WebSocket | 4.23 and newer | The app dials the Kompanion: see [Connect over WebSocket](#connect-over-websocket)                          |

Both carry the same frames, so the API below works the same on either. The file transport is
slower (the connector polls its files every second) and only reaches apps of the same user on the
same machine.

## Quick start

Build the Kompanion and start it on a fixed port:

```bash
./mvnw clean package -pl kaoto-kompanion -am -DskipTests
java -Dquarkus.http.port=8000 -jar kaoto-kompanion/target/kaoto-kompanion-1.0.0-SNAPSHOT-runner.jar
```

Run any Camel route with the Camel CLI, in another terminal:

```bash
camel run hello.camel.yaml
```

Within a second or two the Kompanion lists it:

```bash
curl -s http://localhost:8000/v1/executions
```

```json
[{ "executionId": "pid-12345", "protocol": "FILE", "camelVersion": "4.22.2", "name": "hello", "pid": 12345 }]
```

Use that `executionId` in the commands and event streams below.

## Connect over WebSocket

From Camel 4.23 the connector can dial the Kompanion instead of writing files. Pick an execution id
and set these properties in the app:

```properties
camel.cli.transport=websocket
camel.cli.websocket.url=ws://127.0.0.1:8000/v1/worker/connect?executionId=run-1
# only when the Kompanion is started with kaoto.kompanion.worker-token
camel.cli.websocket.token=<token>
```

With `camel run`, pass each as `--prop camel.cli.transport=websocket` and so on. The app then shows
up as execution `run-1` with protocol `CONNECTOR`. A command sent before the app said hello waits
up to `kaoto.kompanion.worker.protocol-timeout` and then answers `503`.

## API

The build writes the OpenAPI document to `dist/openapi`; `yarn build:sdk` generates the TypeScript
client from it.

| Method and path                                                   | Purpose                                                    |
| ----------------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /v1/info`                                                    | Name and version, to check the Kompanion is up             |
| `GET /v1/executions`                                              | The Camel apps the Kompanion can drive                     |
| `POST /v1/executions`                                             | Placeholder for launching an app; it only logs the request |
| `POST /v1/executions/{executionId}/commands`                      | Send a command to an app                                   |
| `GET /v1/executions/{executionId}/commands/{correlationId}`       | Poll the result of a command that answered `202`           |
| `GET /v1/executions/{executionId}/events`                         | Server-sent events from the app                            |
| `PUT /v1/executions/{executionId}/subscriptions/{subscriptionId}` | Change what a filtered event stream receives               |
| `WS /v1/worker/connect?executionId=...`                           | Where the camel-cli-connector connects (not for clients)   |

### Commands

Every command is a JSON body with a `type`:

| `type`                       | Fields                                        | Does                               |
| ---------------------------- | --------------------------------------------- | ---------------------------------- |
| `camel.cmd.route.start`      | `routeId`                                     | Starts a route                     |
| `camel.cmd.route.stop`       | `routeId`                                     | Stops a route                      |
| `camel.cmd.route.suspend`    | `routeId`                                     | Suspends a route                   |
| `camel.cmd.route.resume`     | `routeId`                                     | Resumes a route                    |
| `camel.cmd.exchange.inject`  | `endpoint`, `headers`, `body`, `bodyEncoding` | Sends a message to an endpoint     |
| `camel.cmd.worker.stop`      | none                                          | Stops the Camel application        |
| `camel.cmd.connector.action` | `action`: a camel-cli-connector action        | Anything else the connector can do |

```bash
curl -s -X POST http://localhost:8000/v1/executions/pid-12345/commands \
  -H "Content-Type: application/json" \
  -d '{"type":"camel.cmd.route.start","routeId":"hello"}'
```

The Kompanion waits for the app's answer up to `kaoto.kompanion.command.ack-timeout` (10 s):

| Answer | Body                                                                     | Meaning                                                 |
| ------ | ------------------------------------------------------------------------ | ------------------------------------------------------- |
| `200`  | `{"correlationId":"...","status":"acked","success":true,"detail":"..."}` | The app ran it; `status` is `failed` when it could not  |
| `202`  | `{"correlationId":"...","status":"pending"}`                             | No answer yet: poll the result with the `correlationId` |
| `404`  | `{"error":"..."}`                                                        | No app with that execution id                           |
| `422`  | `{"error":"..."}`                                                        | The app's Camel version cannot run this command         |
| `503`  | `{"error":"..."}`                                                        | The app has not identified itself yet                   |

A polled result stays for `kaoto.kompanion.command.result-ttl` (10 minutes) after it arrived.
After that, and for an unknown `correlationId`, the poll answers `404`. A command answered `200` is
not kept.

#### Send a message

`body` is text. Send binary content base64 encoded with `"bodyEncoding":"base64"`; this needs
Camel 4.23 or newer, older versions answer `422`:

```bash
jq -n --arg body "$(base64 -w0 order.pdf)" \
  '{type:"camel.cmd.exchange.inject", endpoint:"direct:orders",
    headers:{"Content-Type":"application/pdf"}, body:$body, bodyEncoding:"base64"}' > inject.json
curl -s -X POST http://localhost:8000/v1/executions/run-1/commands \
  -H "Content-Type: application/json" -d @inject.json
```

On macOS use `base64 -i order.pdf`.

#### Run a connector action

`camel.cmd.connector.action` passes the `action` object to the camel-cli-connector unchanged, so
whatever the `camel` CLI can do is available. An action the app's Camel version does not have is
answered `422` without being sent:

```bash
curl -s -X POST http://localhost:8000/v1/executions/pid-12345/commands \
  -H "Content-Type: application/json" \
  -d '{"type":"camel.cmd.connector.action","action":{"action":"route-dump","filter":"*","format":"yaml"}}'
```

### Events

```bash
curl -N http://localhost:8000/v1/executions/pid-12345/events
```

The stream answers `404` until the app is connected. It carries:

| `type`                     | When                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------- |
| `camel.worker.ready`       | The app connected; carries `camelVersion` and `connectorProtocol` (`camel-cli-connector/file` or `/v1`) |
| `camel.telemetry.snapshot` | About once a second: per route its state, exchange counts and mean processing time                      |
| `camel.connector.<type>`   | Every connector frame as it came: `snapshot` (with its `kind`: status, trace, debug, ...), `result`     |
| `kompanion.gap`            | The client fell behind and missed events                                                                |

```
data: {"type":"camel.worker.ready","executionId":"run-1","camelVersion":"4.23.0","connectorProtocol":"camel-cli-connector/v1"}
data: {"type":"camel.connector.snapshot","executionId":"run-1","v":1,"kind":"status","data":{...}}
```

A client that subscribes late still gets `camel.worker.ready` and the latest value of every state
(status, debug, ...). Every event has an `id`: a client that reconnects with `Last-Event-ID`
(browsers do) continues after it.

#### Filtered subscriptions

With `kinds` or `routes`, a client gets only those kinds of snapshots for only those routes, cut
per route, and each state only when it changed:

```bash
curl -N 'http://localhost:8000/v1/executions/pid-12345/events?kinds=status,trace&routes=orders'
```

Its first event, `kompanion.subscribed`, carries a `subscriptionId`. Change the filter without
reconnecting:

```bash
curl -s -X PUT http://localhost:8000/v1/executions/pid-12345/subscriptions/<subscriptionId> \
  -H "Content-Type: application/json" -d '{"kinds":["status"],"routes":["control"]}'
```

`ensure=trace` or `ensure=debug` keeps that feature on in the app while the client is subscribed,
and turns it off when the last such client is gone. The app must start with
`camel.trace.standby=true` or `camel.debug.standby=true`; otherwise the client gets a
`kompanion.unavailable` event. A breakpoint added by a command sent with the header
`X-Kompanion-Subscription: <subscriptionId>` is removed once its subscription is gone.

Tracing reaches about 50 events a second: Camel's trace console keeps the last 100 messages, and
the connector collects them every other second.

## How Kaoto starts the Kompanion

1. Kaoto runs `java -jar kaoto-kompanion-<version>-runner.jar`.
2. The Kompanion binds a free port on `127.0.0.1` and prints one line to stdout:
   `KAOTO_KOMPANION_PORT=<port>`.
3. Kaoto reads the port and calls the API on `http://127.0.0.1:<port>`.
4. When Kaoto exits, it ends the process.

## Configuration

| Property                                                         | Default          | Description                                                                                   |
| ---------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `quarkus.http.port`                                              | `0` (free port)  | Port of the API; printed as `KAOTO_KOMPANION_PORT=<port>`                                     |
| `kaoto.kompanion.command.ack-timeout`                            | `10s`            | How long a command waits for the app's answer before answering `202`                          |
| `kaoto.kompanion.command.result-ttl`                             | `10m`            | How long the result of a `202` command can be polled after it arrived                         |
| `kaoto.kompanion.command.pending-timeout`                        | `10m`            | A command the app does not answer for this long fails                                         |
| `kaoto.kompanion.command.max-results`                            | `10000`          | Results kept for polling per execution; the oldest go first                                   |
| `kaoto.kompanion.worker.protocol-timeout`                        | `5s`             | How long a command waits for a new WebSocket app to identify itself before answering `503`    |
| `kaoto.kompanion.worker-token`                                   | none             | When set, WebSocket apps must send it as bearer token or are refused with `401`               |
| `kaoto.kompanion.events.buffer` / `events.buffer-bytes`          | `4096` / `32 MB` | Events (results, trace, ...) kept per execution; a client further behind gets `kompanion.gap` |
| `kaoto.kompanion.events.slice-ignore-fields`                     | none             | Fields that do not count as a change of a filtered state, for example `uptime`                |
| `kaoto.kompanion.demand.release-delay`                           | `0s`             | How long trace or debug stays on after the last `ensure` client is gone                       |
| `kaoto.kompanion.file-transport.enabled`                         | `true`           | Find the apps of the file transport                                                           |
| `kaoto.kompanion.file-transport.camel-home`                      | `user.home`      | Directory that holds the `.camel` directory                                                   |
| `kaoto.kompanion.file-transport.scan-interval` / `poll-interval` | `1s` / `100ms`   | How often the Kompanion looks for new apps, and reads the files of each app                   |
| `kaoto.kompanion.file-transport.stale-after`                     | `30s`            | An app whose status file is not updated for this long is dropped                              |
| `kaoto.kompanion.file-transport.action-timeout`                  | `60s`            | An action the connector has not picked up by then is taken back and fails                     |
| `kaoto.kompanion.file-transport.exit-timeout`                    | `30s`            | After `camel.cmd.worker.stop`, warn when the process still runs this long                     |
| `quarkus.websockets-next.server.max-message-size`                | `16 MB`          | Largest WebSocket frame; the status snapshot is about 3 MB for 300 routes                     |

The WebSocket endpoint refuses a handshake with a non-loopback `Origin` header (`403`), so a web
page in the developer's browser cannot reach it.

## Limits of the file transport

- Before Camel 4.21 an app has a single action slot, shared with the `camel` CLI. The Kompanion
  sends one action at a time, and answers `Busy` while a CLI command holds the slot.
- The connector only logs failures, so the Kompanion works out the result: from the action output,
  and for route commands from the route state in the next status. An unknown route is refused
  before anything is written. Actions without output (`reset-stats`, `logger`, ...) count as done
  once the connector picked them up.
- `camel.cmd.worker.stop` deletes the app's lock file, which stops Camel. The JVM keeps running
  afterwards for Spring Boot apps, and for Camel Main up to 4.18 started with plain `java`
  (CAMEL-23230).
- Files left behind by a killed app are skipped, never deleted.

## Development

| Directory                                      | What it is                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| [`kaoto-kompanion/`](kaoto-kompanion/AGENT.md) | The Kompanion (Quarkus)                                                        |
| [`kaoto-e2e/`](kaoto-e2e/AGENT.md)             | Tests that start the runner jar and use only its HTTP and WebSocket API        |
| `kaoto-e2e-fixtures/`                          | Camel Main apps the e2e tests drive: `connector-main` (WebSocket), `file-main` |

```bash
./mvnw clean install                                             # build and unit tests
./mvnw quarkus:dev -pl kaoto-kompanion -Dquarkus.http.port=8000  # dev mode
./mvnw verify -Pcamel-snapshot,file-transport                    # with the e2e tests against real Camel apps
./mvnw spotless:apply                                            # format (Palantir Java Format)
yarn build:sdk                                                   # TypeScript client from the OpenAPI document
```
