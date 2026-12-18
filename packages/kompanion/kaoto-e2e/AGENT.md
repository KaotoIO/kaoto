# kaoto-e2e

Black-box tests of the Kompanion: they start the runner jar the way the VS Code extension does
and use only its HTTP and WebSocket API. No Kompanion class is imported. All tests are failsafe
ITs; `mvn test` runs none of them.

## Tests

| Test                                                                       | Needs              | Covers                                                                                 |
| -------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------- |
| [`KompanionE2EIT`](src/test/java/io/kaoto/e2e/KompanionE2EIT.java)         | nothing            | Startup (port line, `/v1/info`), `POST /v1/executions`, a raw WebSocket connect        |
| [`ConnectorE2EIT`](src/test/java/io/kaoto/e2e/ConnectorE2EIT.java)         | `-Pcamel-snapshot` | A Camel Main app on the connector's WebSocket transport (`connector-it.camel.version`) |
| [`FileTransportE2EIT`](src/test/java/io/kaoto/e2e/FileTransportE2EIT.java) | `-Pfile-transport` | A Camel Main app on the connector's file transport (`file-it.camel.version`)           |

The two connector tests are skipped without their profile: the profile builds the fixture app in
`../kaoto-e2e-fixtures` and passes its directory as a system property. App and Kompanion of the
file transport test use a camel home of their own, so apps on the machine do not interfere.

## Support classes

| Class                                                                          | Purpose                                                                    |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| [`KompanionProcess`](src/test/java/io/kaoto/e2e/support/KompanionProcess.java) | Starts the runner jar, waits for `KAOTO_KOMPANION_PORT`, gives `baseUrl()` |
| [`FixtureApp`](src/test/java/io/kaoto/e2e/support/FixtureApp.java)             | Starts a fixture Camel app in its own JVM, output in a log file            |
| [`SseClient`](src/test/java/io/kaoto/e2e/support/SseClient.java)               | Records the events of an SSE stream                                        |
| [`WorkloadFixtures`](src/test/java/io/kaoto/e2e/support/WorkloadFixtures.java) | Payloads and fixture files for `POST /v1/executions`                       |

## Run

The runner jar must exist first (`kaoto.kompanion.jar` points the tests to it):

```bash
./mvnw clean package -pl kaoto-kompanion -am -DskipTests
./mvnw verify -pl kaoto-e2e
```

With the connector tests, from `packages/kompanion`:

```bash
./mvnw verify -Pcamel-snapshot,file-transport
# the file transport on another Camel release; clean, the fixture's target/lib keeps the old jars
./mvnw clean verify -Pfile-transport -Dfile-it.camel.version=4.18.4 -pl kaoto-kompanion,kaoto-e2e-fixtures/file-main,kaoto-e2e
```
