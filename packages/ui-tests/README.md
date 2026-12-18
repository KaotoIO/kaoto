# ui-tests

## Running the tests

Running the tests from the root folder

```bash
yarn workspace @kaoto/kaoto-tests e2e
```

Running the tests in headless mode

```bash
yarn workspace @kaoto/kaoto-tests run e2e:headless

# with a specific browser
# options: chrome, chromium, edge, electron, firefox, webkit
yarn workspace @kaoto/kaoto-tests run e2e:headless --browser firefox
```

## Running the tests with WebKit

WebKit is Safari's engine, and the engine behind every browser on iOS. Cypress drives Playwright's
WebKit build rather than Safari itself, through `experimentalWebKitSupport` in `cypress.config.ts`.

It needs two binaries that `yarn install` does not fetch, because `.yarnrc.yml` disables build
scripts repo-wide and `playwright-webkit`'s postinstall never runs. From the repository root:

```bash
node node_modules/playwright-webkit/install.js  # the WebKit browser

# the encoder Cypress records WebKit video with
node node_modules/playwright-webkit/node_modules/playwright-core/cli.js install ffmpeg

yarn workspace @kaoto/kaoto-tests run e2e:headless --browser webkit
```

Both binaries deliberately come from `playwright-webkit`'s own nested `playwright-core`, not from
the hoisted one, which tracks a newer release. Installing the encoder from the hoisted copy leaves
the ffmpeg revision WebKit looks for missing, and every spec then fails on the first page it opens.
`.github/actions/kaoto-setup-webkit/action.yml` resolves the same nested copy for CI.

### Why `playwright-webkit` is pinned exactly

`package.json` pins `"playwright-webkit": "1.61.0"` with no range, and that is load-bearing rather
than a matter of style.

Cypress only works with the `playwright-webkit` version it pins in its own `devDependencies`. With
any other version the browser never reaches Cypress's proxy and **every spec fails**, including one
that contains nothing but `expect(1 + 1).to.equal(2)`:

```
Timed out waiting for the browser to connect. Retrying...
The browser never connected. Something is wrong. The tests cannot run. Aborting...
```

Nothing in that message points at the version, which is what makes the pin worth protecting.
`renovate.json` therefore disables updates for this one package — otherwise Renovate would propose
a bump on its usual schedule and take the WebKit lane down with an error nobody would connect to it.

**When you upgrade Cypress, bump this by hand to match.** npm strips `devDependencies` from the
published `cypress` package, so the value cannot be read from `node_modules`; take it from the
`playwright-webkit` entry in `package.json` of the matching tag at
<https://github.com/cypress-io/cypress>.
