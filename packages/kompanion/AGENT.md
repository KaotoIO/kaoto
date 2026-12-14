# Kaoto Kompanion: agent notes

The Kompanion is a Quarkus server that Kaoto starts next to the Camel apps a developer runs. It
drives them through the camel-cli-connector, over WebSocket (Camel 4.23 and newer) or the
connector's files in `~/.camel` (every Camel version), and offers one REST + SSE API for both.
The [README](README.md) describes the API and the configuration; read it first.

## Modules

| Directory                                      | Purpose                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| [`kaoto-kompanion/`](kaoto-kompanion/AGENT.md) | The Kompanion (Quarkus, uber-jar `kaoto-kompanion-<version>-runner.jar`)      |
| [`kaoto-e2e/`](kaoto-e2e/AGENT.md)             | Black-box tests that start the runner jar and use only its HTTP/WebSocket API |
| `kaoto-e2e-fixtures/connector-main`            | Camel Main app for the WebSocket e2e (`-Pcamel-snapshot`)                     |
| `kaoto-e2e-fixtures/file-main`                 | Camel Main app for the file transport e2e (`-Pfile-transport`)                |

## Commands

Run them in `packages/kompanion`. `yarn <script>` runs the same through `scripts/mvnw.mjs`.

```bash
./mvnw clean install                                       # build + unit tests (yarn test)
./mvnw clean package -pl kaoto-kompanion -am -DskipTests   # runner jar only
./mvnw verify -Pcamel-snapshot,file-transport              # + e2e against real Camel apps
./mvnw spotless:apply                                      # format (yarn lint:fix); CI runs spotless:check
yarn build:sdk                                             # regenerate the TypeScript client
```

## Rules

- Java is formatted by Spotless with Palantir Java Format. Run `spotless:apply` before committing.
- A change to a REST resource or to a model in `model/` changes the OpenAPI document: run
  `yarn build:sdk` and check the generated client still builds.
- New connector actions of a Camel release go into `ConnectorActions`; it decides which commands
  a Camel version can run (`422` otherwise).
- The e2e tests never import Kompanion classes: they test the jar from the outside.
