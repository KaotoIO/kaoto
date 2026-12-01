# Contributing to kaoto-vscode

For general contribution guidelines — issues, pull requests, code style, AI-assisted contributions, and the monorepo setup — see the root [CONTRIBUTING.md](../../CONTRIBUTING.md).

This file covers extension-specific development topics.

---

## Development environment

### Launch the extension locally

#### Desktop

Open the monorepo `kaoto` folder in VS Code, then pick one of these launch configurations from the Run and Debug panel. A new VS Code window opens with `[Extension Development Host]` in its title bar.

| Launch configuration                                   | Webview source                                              | Use it to                                             |
| ------------------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------- |
| **Extension (desktop) · webview from Vite dev server** | Vite dev server on `http://127.0.0.1:5273`, with hot reload | Iterate on the Kaoto UI inside VS Code                |
| **Extension (desktop) · prebuilt webview**             | `build:webview:dev` output, built once before launch        | Debug the extension against a bundled webview         |
| **Extension (web) · prebuilt webview**                 | Same bundle, in the web extension host                      | Check the browser (github.dev) build of the extension |

The Vite dev server uses port 5273 so it does not collide with `yarn start` (5173). The port is strict: if another checkout already runs the dev server, the launch fails instead of picking another port.

#### Web (browser)

> Web mode is a future plan — not fully supported yet.

```bash
yarn workspace vscode-kaoto run run:webmode
```

### Debug the webview

Use **Developer: Toggle Developer Tools** inside the Extension Development Host window to open the browser devtools for the webview. See the [official VS Code webview debugging docs](https://code.visualstudio.com/api/extension-guides/webview#inspecting-and-debugging-webviews).

### Test against the latest unreleased Kaoto UI

The extension depends on `@kaoto/kaoto` via `workspace:*`, so within the monorepo the live source is already linked. To iterate on UI changes:

1. Build the Kaoto library:
   ```bash
   yarn workspace @kaoto/kaoto build:lib
   ```
2. Then build and launch the extension as normal (`yarn workspace vscode-kaoto run build:dev` + **Extension (desktop) · prebuilt webview**).

No manual `yarn link` is needed — the workspace resolution handles it.

### Run unit tests

```bash
yarn workspace vscode-kaoto test:unit
```

On Linux without a display, prefix the command with `xvfb-run -a`.

The unit-test build first checks types with `tsc --noEmit`, then bundles tests and Kaoto workspace sources with Vite. It does not require rebuilding the UI library. Vite emits CommonJS bundles into `out-unit-tests/test/`, preserving the existing test-cli and Mocha runner. The [Vite library-mode documentation](https://vite.dev/guide/build.html#library-mode) describes support for CommonJS output.

To debug tests, run the command in a VS Code terminal with Auto Attach enabled or in a JavaScript Debug Terminal. The test configuration preloads the terminal-provided debugger bootloader inside the extension host before loading tests. Mocha timeouts are disabled in this mode so you can pause at source-mapped TypeScript breakpoints.

---

## Minimum VS Code version

`engines.vscode` in [package.json](./package.json) is the oldest VS Code version that can install the extension. Bob IDE and Red Hat OpenShift Dev Spaces must both meet it, or their users can neither install nor update the extension. As of December 2026, Bob IDE is built on VS Code 1.126 and Dev Spaces on VS Code 1.128.1, so `engines.vscode` is `^1.126.0`. Both move to a newer VS Code only with their own releases, which come much less often than VS Code releases (weekly at the moment), so `engines.vscode` stays well behind the latest VS Code. Check the VS Code version of both before you raise it.

`@types/vscode` must not be newer than `engines.vscode`: `vsce` refuses to package the extension otherwise, and newer typings would let the extension use API that the oldest supported VS Code lacks. DefinitelyTyped does not publish typings for every VS Code release, so pin `@types/vscode` to the newest release that is not newer than `engines.vscode` (1.125.0 for `^1.126.0`, as there are no 1.126 typings).

When you raise `engines.vscode`, change these in the same pull request:

1. `engines.vscode` in [package.json](./package.json).
2. `@types/vscode` in [package.json](./package.json), then run `yarn install` to update `yarn.lock`.
3. `allowedVersions` of the `@types/vscode` rule in the root [renovate.json](../../renovate.json), so that Renovate proposes no typings newer than the new minimum.

---

## Snapshots

Snapshot VSIX binaries built from `main` are available as GitHub Actions artifacts on the [kaoto repository](https://github.com/KaotoIO/kaoto/actions).

To install a `.vsix` locally, see the [official VS Code guide](https://code.visualstudio.com/docs/editor/extension-marketplace#_install-from-a-vsix).
