# kaoto-vscode — Agent Instructions

This package is the VS Code extension for Kaoto: a visual low-code editor for Apache Camel integrations. It integrates the Kaoto UI into VS Code and provides tooling for creating, editing, and managing Camel routes, pipes, and kamelets.

**All monorepo-level rules — git workflow, PR lifecycle, guardrails, code style, and the Definition of Done — are in the root [`AGENTS.md`](../../AGENTS.md). Read it first.**

Extension-specific contribution guidance (development launch, debug, release process, conventional commits) is in [`CONTRIBUTING.md`](./CONTRIBUTING.md).

---

## Commands

All commands run from `packages/kaoto-vscode/` unless stated otherwise.

| Task                                      | Command                |
| ----------------------------------------- | ---------------------- |
| Compile TypeScript + webpack              | `yarn run compile`     |
| Watch mode (dev)                          | `yarn run watch`       |
| Build (webview + extension, as CI)        | `yarn run build`       |
| Production build                          | `yarn run build:prod`  |
| Development build                         | `yarn run build:dev`   |
| Lint                                      | `yarn run lint`        |
| Unit tests                                | `yarn run test:unit`   |
| Unit tests with coverage, as CI runs them | `yarn run test`        |
| Build VSIX package                        | `yarn run build:vsix`  |
| Web mode (browser env)                    | `yarn run run:webmode` |

### Definition of Done for this package

Before declaring a change complete:

```bash
yarn run build:dev      # compile + webpack
yarn run lint           # lint TypeScript in src/
yarn run test:unit      # unit tests via VS Code test framework
```

For significant changes, also smoke-test the VSIX with the UI tests in
[`packages/ui-tests-vscode`](../ui-tests-vscode/README.md):

```bash
# Package the built extension into a VSIX, set up VS Code, and run all UI tests
yarn workspace @kaoto/ui-tests-vscode test:ui

# Headless (CI / no display)
xvfb-run -a yarn workspace @kaoto/ui-tests-vscode test:ui
```

Running a single test group or a prebuilt VSIX is described in that package's README.

---

## Architecture

### Entry points

| File                            | Purpose                                                              |
| ------------------------------- | -------------------------------------------------------------------- |
| `src/extension/extension.ts`    | Main extension activation (desktop VS Code)                          |
| `src/extension/extensionWeb.ts` | Web extension entry point                                            |
| `assets/kaoto-host-shim.js`     | Host shim: defines `window.__kaotoHost` for the Kaoto editor webview |

### Source layout

- **`src/commands/`** — VS Code commands for creating Camel files and projects
- **`src/constants/`** — Domain-grouped constants (commands, settings, views, patterns, …)
- **`src/executors/`** — Executor implementations (JBang, Camel Launcher) and helpers
- **`src/extension/`** — Extension lifecycle: activation, output channel, What's New panel, and domain registrars:
  - `registrars/EditorRegistrar.ts` — toggle source code, open with Kaoto, undo/redo
  - `registrars/ExecutorRegistrar.ts` — executor setup, JBang/Java path checks, trusted sources
  - `registrars/LifecycleRegistrar.ts` — What's New panel, recommended extensions
  - `registrars/IntegrationsRegistrar.ts` — integrations view, run/project/Kubernetes/Maven commands
  - `registrars/DeploymentsRegistrar.ts` — deployments view, route stop/start/resume/suspend commands
  - `registrars/TestsRegistrar.ts` — tests view, run and init commands
  - `registrars/InfrastructureRegistrar.ts` — infrastructure view, start/stop/logs/copy commands
  - `registrars/OpenApiRegistrar.ts` — OpenAPI view and import command
  - `registrars/LanguageServerRegistrar.ts` — runs the Camel Language Server while a file it serves is open (starts on the first one, stops 60 seconds after the last one closes), shows its status bar item only on those files, applies the `kaoto.lsp.*` settings, and sends the server its settings again when the catalog, `kaoto.lsp.extraComponents`, `kaoto.localKameletDirectories` or the workspace folders change
  - `registrars/TrackingEvent.ts` — shared `sendCommandTrackingEvent` helper
- **`src/lsp/`** — Camel Language Server client: `CamelLanguageServerManager` (Java check, server JAR, language client, status bar), `CamelLspServerDownloader` (downloads the release pinned in the `camelLanguageServer` group of `package.json` and checks its SHA-256), `CamelLspDocumentFilter` (the files sent to the server, and whether one is open or in the active tab), `CamelLspSettings` (the settings sent to the server: the catalog of the canvas, `kaoto.lsp.extraComponents` and `kaoto.localKameletDirectories`, expanded with `expandPath` of `utils/Path.ts` for each workspace folder like the canvas does)
- **`src/services/`** — Stateful domain services: `ApicurioRegistryService`, `CamelLauncherDownloader`, `KaotoCatalogService`, `OpenApiImportService`, `RedHatMavenNotificationService`, `ApplicationPropertiesFinder`, `KameletFileReader`, `MavenRuntimeDetector`, `PortManager`, `StepsOnSaveManager`, `SuggestionRegistry`, `TestFolderResolver`
- **`src/tasks/`** — Camel task definitions for the VS Code task system
- **`src/types/`** — Shared TypeScript types and enums
- **`src/utils/`** — Pure, stateless helpers (no domain logic): `ArgumentConflictDetector`, `ClasspathRootFinder`, `DockerErrorDetector`, `Modals`, `Path`, `Process`, `Version`, `Vscode`
- **`src/views/`** — Tree view providers by domain: `deployments/`, `help/`, `infrastructure/`, `integrations/`, `openapi/`, `shared/`, `tests/`
- **`assets/`** — Files of the extension that are not code: `icons/` (view, command and walkthrough icons, and the font of the export icon), `images/` (walkthrough and README images), `resources/` (the What's New pages, the `.vscode` files of new Maven projects, and the sample files that `run:webmode` opens), and the host-side file for the Kaoto editor webview: `kaoto-host-shim.js` (the host shim). The editor bundle itself is built by `@kaoto/kaoto` (`build:webview` for a minified production bundle, `build:webview:dev` for an unminified one with inline sourcemaps) and copied to `dist/webview/` by webpack, together with the page template: `packages/ui/webview.html` (shared with the Vite dev server) becomes `dist/webview/kaoto-editor.html`, and the extension fills its CSP, nonce and asset URLs. `build:prod` builds the production bundle first; the development launch configurations build or serve their own.

### Test layout

- **`src/test/`** — Unit tests (mirrors source structure): `commands/`, `executors/`, `extension/`, `lsp/`, `services/`, `utils/`, `views/`, `webview/`. The workspace the tests open is `fixtures/test Fixture with speci@l chars/`, which `.vscode-test.mjs` copies to a temporary folder for each run
- **[`packages/ui-tests-vscode`](../ui-tests-vscode/)** — UI/integration tests (ExTester) that run against the packaged VSIX

### Build

- Multi-target webpack: Web worker + Web UI → `dist/`
- TypeScript with SASS/CSS support for webview components
- Config: `eslint.config.mjs`, `.vscode-test.mjs`

---

## Supported file types

| Pattern                                                                                             | Type         |
| --------------------------------------------------------------------------------------------------- | ------------ |
| `*.camel.yaml`, `*.camel.yml`, `*.camel.xml`                                                        | Camel routes |
| `*.kamelet.yaml`, `*.kamelet.yml`                                                                   | Kamelets     |
| `*.pipe.yaml`, `*.pipe.yml`, `*-pipe.yaml`, `*-pipe.yml`                                            | Pipes        |
| `*.citrus.yaml`, `*.citrus.test.yaml`, `*.citrus.it.yaml`, `*.citrus-test.yaml`, `*.citrus-it.yaml` | Citrus tests |

---

## Key dependencies

| Dependency                       | Purpose                            |
| -------------------------------- | ---------------------------------- |
| `@kaoto/kaoto`                   | Main Kaoto editor library          |
| PatternFly React                 | UI components                      |
| Camel JBang / Camel Launcher CLI | Running and deploying integrations |
| `vscode-languageclient`          | Camel Language Server client       |
