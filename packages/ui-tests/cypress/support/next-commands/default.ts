import catalogLibrary from '@kaoto/camel-catalog/index.json';
import { parse } from 'yaml';

Cypress.Commands.add('openHomePage', () => {
  const url = Cypress.config().baseUrl;

  if (!catalogLibrary.definitions || catalogLibrary.definitions.length === 0) {
    throw new Error('Catalog library definitions array is empty or missing');
  }

  const settings = {
    catalogUrl: '',
    runtimeCatalogName: catalogLibrary.definitions[0].name,
    testingCatalogName: '',
    nodeLabel: 'description',
    nodeToolbarTrigger: 'onHover',
    colorScheme: 'auto',
    rest: { apicurioRegistryUrl: '', customMediaTypes: [] },
    canvasLayoutDirection: 'SelectInCanvas',
  };

  cy.visit(url!, {
    onBeforeLoad(win) {
      win.localStorage.setItem('settings', JSON.stringify(settings));
    },
  });
  cy.waitSchemasLoading();
});

Cypress.Commands.add('openHomePageWithPreExistingRoutes', () => {
  const url = Cypress.config().baseUrl;
  const multiRoute = `
  - route:
      id: route-1234
      from:
        id: from-3362
        uri: timer:template
        parameters:
          period: "1000"
        steps:
          - log:
              id: log-6809
              message: \${body}
  - route:
      id: route-4321
      from:
        id: from-3576
        uri: timer:template
        parameters:
          period: "1000"
        steps:
          - log:
              id: log-2966
              message: \${body}
  `;

  cy.visit(url!, {
    onBeforeLoad(win) {
      win.localStorage.setItem('sourceCode', multiRoute);
    },
  });
  cy.waitSchemasLoading();
});

Cypress.Commands.add('waitSchemasLoading', () => {
  // Wait for the loading schemas to disappear
  // Use a more flexible approach that handles cases where loading is very fast
  cy.get('body').then(($body) => {
    if ($body.find('[data-testid="loading-schemas"]').length > 0) {
      cy.get('[data-testid="loading-schemas"]').should('not.exist');
    }
  });
  // Wait for the loading connectors to disappear
  cy.get('body').then(($body) => {
    if ($body.find('[data-testid="loading-catalogs"]').length > 0) {
      cy.get('[data-testid="loading-catalogs"]').should('not.exist');
    }
  });
  // Wait for the catalog library loading to disappear
  cy.get('body').then(($body) => {
    if ($body.find('[data-testid="loading-library"]').length > 0) {
      cy.get('[data-testid="loading-library"]').should('not.exist');
    }
  });
});

Cypress.Commands.add('expandVisualization', () => {
  cy.get('#Visualization').each(($element) => {
    const attributeValue = $element.attr('aria-expanded');
    if (attributeValue === 'false') {
      cy.wrap($element).click();
    }
  });
});

Cypress.Commands.add('openDesignPage', () => {
  cy.expandVisualization();
  cy.get('[data-testid="Design"]').click();
  cy.get('.pf-topology-container').should('be.visible');
});

Cypress.Commands.add('openSourceCode', () => {
  cy.expandVisualization();
  cy.get('[data-testid="Source Code"]').click();
  cy.get('.pf-v6-c-code-editor__code').should('be.visible');
});

Cypress.Commands.add('openBeans', () => {
  cy.get('[data-testid="Beans"]').click();
  cy.get('.metadata-editor-modal-details-view').should('be.visible');
});

Cypress.Commands.add('openRestEditor', () => {
  cy.get('[data-testid="Editor"]').click();
  cy.get('.resizable-split-panels').should('be.visible');
});

Cypress.Commands.add('openMetadata', () => {
  cy.get('[data-testid="Metadata"]').click();
  cy.get('[data-testid="metadata-form"]').should('be.visible');
});

Cypress.Commands.add('openPipeErrorHandler', () => {
  cy.get('[data-testid="Pipe ErrorHandler"]').click();
});

Cypress.Commands.add('openTopbarKebabMenu', () => {
  cy.get('div.pf-v6-c-masthead__content').within(() => {
    cy.get('button.pf-v6-c-menu-toggle').click();
  });
});

Cypress.Commands.add('openSettings', () => {
  cy.openTopbarKebabMenu();
  cy.get('[data-testid="settings-link"]').click();
  cy.get('[data-testid="settings-form"]').should('be.visible');

  cy.get('body').then(($body) => {
    if ($body.text().includes('Loading catalogs...')) {
      cy.contains('Loading catalogs...').should('not.exist', { timeout: 15000 });
    }
  });

  cy.get('[data-testid="#.runtimeCatalogName-catalog-selector-toggle"]').should('exist');
});

/**
 * The catalog selector is a Carbon Dropdown (not a native <select>): open the combobox
 * inside the wrapper and click the option matching the given matcher.
 */
const selectCatalogOption = (toggleTestId: string, optionMatcher: string | RegExp) => {
  cy.get(`[data-testid="${toggleTestId}"]`).should('be.visible').find('[role="combobox"]').click();
  cy.get(`[data-testid="${toggleTestId}"]`).contains('[role="option"]', optionMatcher).scrollIntoView().click();
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);

const exactText = (text: string) => new RegExp(String.raw`^\s*${escapeRegExp(text)}\s*$`);

Cypress.Commands.add('selectIntegrationRuntime', (catalogName: string) => {
  cy.openSettings();

  selectCatalogOption('#.runtimeCatalogName-catalog-selector-toggle', exactText(catalogName));

  cy.get('[data-testid="settings-form-save-btn"]').click();
  cy.waitSchemasLoading();
});

Cypress.Commands.add('selectTestingRuntime', (catalogName: string) => {
  cy.openSettings();

  selectCatalogOption('#.testingCatalogName-catalog-selector-toggle', exactText(catalogName));

  cy.get('[data-testid="settings-form-save-btn"]').click();
  cy.waitSchemasLoading();
});

Cypress.Commands.add('verifySelectedRuntime', (expectedName: string) => {
  cy.get('[data-testid="runtime-selector-display"]').should('contain', expectedName);
});

Cypress.Commands.add('selectRuntimeVersion', (type: string, version?: string) => {
  cy.openSettings();

  // Without a version, select the first option that contains the runtime name
  // (e.g. "Camel Quarkus" or "Camel Spring Boot")
  selectCatalogOption(
    '#.runtimeCatalogName-catalog-selector-toggle',
    version ? exactText(`Camel ${type} ${version}`) : `Camel ${type}`,
  );

  cy.get('[data-testid="settings-form-save-btn"]').click();
  cy.waitSchemasLoading();

  cy.get('[data-testid="visualization-empty-state"]').should('exist');
  cy.get('[data-testid="visualization-empty-state"]').should('be.visible');
});

Cypress.Commands.add('extractVersionFromText', (text: string) => {
  const versionMatch = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})/.exec(text);
  const version = versionMatch ? versionMatch[0] : '';
  return cy.wrap(version);
});

Cypress.Commands.add('getRuntimeVersionAndCheckCatalog', (nodeName: string, nodeIndex?: number) => {
  cy.get('[data-testid="runtime-selector-display"]')
    .invoke('text')
    .then((text) => cy.extractVersionFromText(text))
    .then((version) => {
      cy.selectAppendNode(nodeName, nodeIndex);
      cy.checkCatalogVersion(version);
    });
});

Cypress.Commands.add('checkCatalogVersion', (version: string) => {
  cy.get('.pf-v6-c-card__title-text')
    .eq(0)
    .within(() => {
      cy.get('[data-testid="catalog-tag-version"]').should('contain', version);
    });
});

Cypress.Commands.add('openAboutModal', () => {
  cy.openTopbarKebabMenu();
  cy.get('button#about').click();
});

Cypress.Commands.add('closeAboutModal', () => {
  cy.get('.pf-v6-c-about-modal-box').within(() => {
    cy.get('button.pf-v6-c-button.pf-m-plain').click();
  });
});

Cypress.Commands.add('openDataMapper', () => {
  cy.get('[data-testid="DataMapper"]').click();
  cy.get('[data-testid="dm-debug-main-menu-button"]').should('be.visible');
});

Cypress.Commands.add('openCatalog', () => {
  cy.get('[data-testid="Catalog"]').click();
  cy.get('[data-testid="component-catalog-tab"]').should('be.visible');
});

/**
 * Select from integration type dropdown
 * Possible values are - Integration, camelYamlDsl(Camel Route), Kamelet, KameletBinding
 */
Cypress.Commands.add('switchIntegrationType', (type: string) => {
  const dropdownSelector = '[data-testid="integration-type-list-dropdown"]';
  const listSelector = '[data-testid="integration-type-list"]';
  cy.retryClickDropdown(dropdownSelector, listSelector);

  cy.get('#integration-type-list-select')
    .should('exist')
    .find(`[data-testid="integration-type-${type}"]`)
    .should('exist')
    .click();
  cy.get('[data-testid="confirmation-modal-confirm"]').click({ force: true });
  // Changing the integration type can re-select the catalog (e.g. to/from a test runtime),
  // which briefly unmounts the toolbar behind a loading indicator. Wait it out before the
  // caller interacts with the toolbar again.
  cy.waitSchemasLoading();
});

Cypress.Commands.add('addNewRoute', () => {
  cy.get('[data-testid="new-entity-list-dropdown"]').click();
  cy.get('[data-testid="new-entity-route"]').click();
});

Cypress.Commands.add('toggleRouteVisibility', (index) => {
  cy.toggleFlowsList();
  cy.get('button[data-testid^="toggle-btn-route"]').then((buttons) => {
    cy.wrap(buttons[index]).click();
  });
  cy.closeFlowsListIfVisible();
});

Cypress.Commands.add('renameRoute', (oldName: string, newName: string) => {
  cy.toggleFlowsList();
  cy.get('button[data-testid="goto-btn-' + oldName + '--edit"]').click();
  cy.get('[data-testid="goto-btn-' + oldName + '--text-input"]')
    .clear()
    .type(newName);
  cy.get('button[data-testid="goto-btn-' + oldName + '--save"]').click();
  cy.closeFlowsListIfVisible();
});

Cypress.Commands.add('toggleFlowsList', () => {
  cy.get('[data-testid="flows-list-dropdown"]').click({ force: true });
});

Cypress.Commands.add('closeFlowsListIfVisible', () => {
  cy.get('body').then((body) => {
    if (body.find('[data-testid="flows-list-table"]').length > 0) {
      cy.toggleFlowsList();
    }
  });
});

Cypress.Commands.add('openFlowsListIfClosed', () => {
  cy.get('body').then((body) => {
    if (body.find('[data-testid="flows-list-table"]').length === 0) {
      cy.toggleFlowsList();
    }
  });
});

Cypress.Commands.add('allignAllRoutesVisibility', (switchvisibility: string) => {
  cy.toggleFlowsList();
  cy.get('[data-testid="flows-list-table"]').then((body) => {
    if (body.find(`svg[data-testid$="${switchvisibility}"]`).length > 0) {
      cy.get(`svg[data-testid$="${switchvisibility}"]`).first().click();
      cy.closeFlowsListIfVisible();
      cy.allignAllRoutesVisibility(switchvisibility);
    }
  });
  cy.closeFlowsListIfVisible();
});

Cypress.Commands.add('hideAllRoutes', () => {
  cy.allignAllRoutesVisibility('visible');
});

Cypress.Commands.add('showAllRoutes', () => {
  cy.allignAllRoutesVisibility('hidden');
});

Cypress.Commands.add('deleteRoute', (index: number) => {
  cy.openFlowsListIfClosed();
  cy.get('button[data-testid^="delete-btn-route"]').then((buttons) => {
    cy.wrap(buttons[index]).click({ force: true });
  });
  cy.get('body').then(($body) => {
    if ($body.find('.pf-m-danger').length) {
      // Delete Confirmation Modal appeared, click on the confirm button
      cy.get('.pf-m-danger').click({ force: true });
    }
  });
  cy.closeFlowsListIfVisible();
});

Cypress.Commands.add('deleteRouteInCanvas', (routeName: string) => {
  cy.openGroupConfigurationTab(routeName);
  cy.get(`button[data-testid="${routeName}|step-toolbar-button-delete-group"]`).click();
  cy.get('body').then(($body) => {
    if ($body.find('[data-testid="action-confirmation-modal-btn-confirm"]').length) {
      // Delete Confirmation Modal appeared, click on the confirm button
      cy.get('[data-testid="action-confirmation-modal-btn-confirm"]').click();
    }
  });
});

Cypress.Commands.add('cancelDeleteRoute', (index: number) => {
  cy.openFlowsListIfClosed();
  cy.get('button[data-testid^="delete-btn-route"]').then((buttons) => {
    cy.wrap(buttons[index]).click({ force: true });
  });
  cy.get('body').then(($body) => {
    if ($body.find('.pf-m-danger').length) {
      cy.get('[data-testid="action-confirmation-modal-btn-cancel"]').click({ force: true });
    }
  });
  cy.closeFlowsListIfVisible();
});

type WindowWithClipboardItem = Cypress.AUTWindow & {
  ClipboardItem: new (items: Record<string, Blob>) => ClipboardItem;
};

/** Reads one representation of a clipboard item as the `[mime type, text]` pair the store holds. */
const readClipboardItemType = async (item: ClipboardItem, type: string): Promise<[string, string]> => {
  const blob = await item.getType(type);
  return [type, await blob.text()];
};

/**
 * Replaces `navigator.clipboard` with an in-page store for the rest of the test.
 *
 * Only Chromium lets a test grant itself the clipboard, through the debugger protocol. Elsewhere
 * the API is present and refuses to work under automation: Firefox rejects a read with
 * `NotAllowedError: Clipboard read request was blocked due to lack of user activation`. A real user
 * gesture does grant it, so what automation lacks is the permission, not the feature.
 *
 * Backing the API keeps the copy specs meaningful there: the application still serialises for real
 * and the assertions still read back what it wrote — a wrong expected value still fails. The one
 * thing they stop covering is the round trip through the system clipboard. The paste specs stay
 * excluded for an unrelated reason — see the note on stepPaste.cy.ts.
 */
/**
 * Outlives the window on purpose. A reload replaces `navigator.clipboard`, so the store is
 * re-installed on every load; holding it here is what makes a copy survive the reload the way the
 * system clipboard does. {@link allowClipboardAccess} empties it at the start of each test.
 */
const storedTextByMimeType = new Map<string, string>();

const useInPageClipboard = (win: Cypress.AUTWindow) => {
  const { ClipboardItem: AutClipboardItem, Blob: AutBlob } = win as WindowWithClipboardItem;

  const clipboard: Pick<Clipboard, 'read' | 'write' | 'readText' | 'writeText'> = {
    async write(items) {
      const storedEntries = await Promise.all(
        items.flatMap((item) => item.types.map((type) => readClipboardItemType(item, type))),
      );

      storedTextByMimeType.clear();
      storedEntries.forEach(([type, text]) => storedTextByMimeType.set(type, text));
    },
    async read() {
      if (storedTextByMimeType.size === 0) return [];

      const blobs = Object.fromEntries(
        [...storedTextByMimeType].map(([type, text]) => [type, new AutBlob([text], { type })]),
      );
      return [new AutClipboardItem(blobs)];
    },
    async writeText(text) {
      storedTextByMimeType.clear();
      storedTextByMimeType.set('text/plain', text);
    },
    async readText() {
      return storedTextByMimeType.get('text/plain') ?? '';
    },
  };

  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: clipboard });
};

Cypress.Commands.add('allowClipboardAccess', () => {
  // The debugger protocol only exists in Chromium, so everywhere else the clipboard is backed by an
  // in-page store instead of being granted.
  if (Cypress.browser.family !== 'chromium') {
    storedTextByMimeType.clear();
    // Re-install on every load, so a reload inside the test does not drop the clipboard.
    cy.on('window:before:load', useInPageClipboard);
    cy.window().then(useInPageClipboard);
    return;
  }

  // use the Chrome debugger protocol to grant the current browser window
  // access to the clipboard from the current origin
  // https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-grantPermissions
  // We are using cy.wrap to wait for the promise returned
  // from the Cypress.automation call, so the test continues
  // after the clipboard permission has been granted
  cy.wrap(
    Cypress.automation('remote:debugger:protocol', {
      command: 'Browser.grantPermissions',
      params: {
        permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
        // make the permission tighter by allowing the current origin only
        // like "http://localhost:56978"
        origin: globalThis.location.origin,
      },
    }),
  );
});

async function assertClipboardContent(clipboard: Clipboard, value: object) {
  const items = await clipboard.read();
  const blobs = await Promise.all(
    items.flatMap((item) =>
      ['web text/kaoto', 'text/plain'].filter((type) => item.types.includes(type)).map((type) => item.getType(type)),
    ),
  );
  const contents = await Promise.all(blobs.map((blob) => blob.text()));

  for (const content of contents) {
    expect(normalizeClipboardContent(parse(content))).to.deep.equal(value);
  }
}

Cypress.Commands.add('assertValueCopiedToClipboard', (value) => {
  cy.window().then((win) => {
    if (win.navigator?.clipboard?.read) {
      // Return the promise so Cypress waits for every format before the next copy can run.
      return assertClipboardContent(win.navigator.clipboard, value);
    } else {
      // For browsers without clipboard API support, skip the assertion
      cy.log('Clipboard API not available - skipping clipboard assertion');
    }
  });
});

// Helper to normalize YAML clipboard content to IClipboardContent format
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeClipboardContent(parsed: any): { name: string; definition: object } | null {
  if (!parsed || typeof parsed !== 'object') return null;

  // Handle array format: [{ stepName: { ... } }]
  if (Array.isArray(parsed)) {
    if (parsed.length !== 1 || typeof parsed[0] !== 'object' || parsed[0] === null || Array.isArray(parsed[0])) {
      return null;
    }
    const keys = Object.keys(parsed[0]);
    if (keys.length !== 1) return null;
    const name = keys[0];
    const definition = parsed[0][name];
    return { name, definition: definition ?? {} };
  }

  // Handle object format: { stepName: { ... } }
  const keys = Object.keys(parsed);
  if (keys.length !== 1) return null;

  const name = keys[0];
  const definition = parsed[name];
  return { name, definition: definition ?? {} };
}

Cypress.Commands.add('addValueToClipboard', (value) => {
  cy.window().then(async (win) => {
    if (win.navigator?.clipboard?.writeText) {
      await win.navigator?.clipboard?.writeText(JSON.stringify(value));
      const text = await win.navigator?.clipboard?.readText();
      const parsedContent = JSON.parse(text);
      expect(parsedContent).to.deep.equal(value);
    } else {
      // For browsers without clipboard API support, skip this
      cy.log('Clipboard API not available - skipping clipboard addition');
    }
  });
});

Cypress.Commands.add('resetViewInCanvas', () => {
  cy.get('button[id="reset-view"]').click();
});
