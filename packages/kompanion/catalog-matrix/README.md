# Catalog matrix

Every night the Kompanion is tested against every Camel version of the Kaoto catalog
(`@kaoto/camel-catalog`): Camel Main, Spring Boot and Quarkus, Red Hat builds included. When a
catalog update, a Camel release or a JBang release breaks running an app with Kaoto, the nightly
shows it before a user runs into it.

Each catalog entry is run in these cells:

| Launch      | How the app starts                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------- |
| `maven`     | The fixture of the runtime in `kaoto-e2e-fixtures/catalog-matrix/`, built with the entry's versions, run with `java` |
| `camel-run` | `jbang camel run`, with the arguments the VS Code extension builds for the entry with its default settings           |

| Transport   | Camel versions |
| ----------- | -------------- |
| `file`      | all            |
| `websocket` | 4.23 and newer |

In every cell `CatalogMatrixE2EIT` (in `kaoto-e2e`) drives the app through the Kompanion's API and
checks each step on its own: the app is found, route commands, sending messages, trace, connector
actions, a filtered subscription, and stopping the app.

## Files

| File                                                               | Purpose                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `catalog-matrix.mjs`                                               | Lists the entries, runs the cells of one entry, writes the tables |
| `known-failures.tsv`                                               | Results that are known and are no Kompanion bug, with the reason  |
| `.github/workflows/kompanion-catalog-matrix.yml` (repository root) | The workflow: one job per catalog entry, then a summary job       |

## Known failures

A failing step listed in `known-failures.tsv` is shown as known (⚠️) and does not fail the run.
A step that fails without being listed (❌), and a listed one that passes now (🆕), fail it: fix the
cause, add the failure with its reason, or remove the row that is no longer needed.

## Run it locally

Needs Java, Maven access to Maven Central and the Red Hat GA repository, JBang with the Camel
source trusted (`jbang trust add https://github.com/apache/camel/`), and `yarn install` at the
repository root (for the catalog). From `packages/kompanion`:

```bash
./mvnw package -pl kaoto-kompanion -am -DskipTests
node catalog-matrix/catalog-matrix.mjs entries
node catalog-matrix/catalog-matrix.mjs run main-4.23.0                  # every cell of one entry
node catalog-matrix/catalog-matrix.mjs run spring-boot-4.18.5 camel-run/file
node catalog-matrix/catalog-matrix.mjs summary target/catalog-matrix    # the tables again
```

Results and logs (the app's, the Kompanion's and Maven's) are under `target/catalog-matrix/<entry>/`.
`camel run` writes to the `~/.camel` of the user, so stop other Camel apps first: the test only
takes the app it started, but they share the connector's directory.
