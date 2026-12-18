Cypress.Commands.add('fitToScreen', () => {
  cy.get('.fit-to-screen').click();
});

function openConfigurationTab(selector: string, index = 0): Cypress.Chainable<JQuery<Element>> {
  return cy
    .get<Element>(selector)
    .eq(index)
    .then(($node) => {
      const nodeId = Cypress.$.escapeSelector($node.closest('[data-id]').attr('data-id')!);
      // Clicking an already selected node toggles its properties panel closed.
      if ($node.attr('data-selected') !== 'true') {
        cy.wrap($node).click({ force: true });
      }
      cy.get('.pf-topology-resizable-side-bar').should('be.visible');
      // Selection can reorder or remount nodes, so re-query the same node by its topology ID.
      return cy.get<Element>(`[data-id="${nodeId}"] > ${selector}`).should('have.attr', 'data-selected', 'true');
    });
}

Cypress.Commands.add('openStepConfigurationTab', (step: string, stepIndex = 0) => {
  return openConfigurationTab(`g[data-nodelabel^="${step}"]`, stepIndex);
});

Cypress.Commands.add('openStepConfigurationTabByPath', (path: string) => {
  return openConfigurationTab(`g[data-testid="${path}"]`);
});

Cypress.Commands.add('openGroupConfigurationTab', (group: string, groupIndex = 0) => {
  return openConfigurationTab(`g[data-grouplabel^="${group}"]`, groupIndex);
});

Cypress.Commands.add('toggleExpandGroup', (groupName: string) => {
  cy.get(`span[title="${groupName}"]`).click({ force: true });
  cy.get(`[data-testid="${groupName}|step-toolbar-button-collapse"]`).click({ force: true });
});

Cypress.Commands.add('closeStepConfigurationTab', () => {
  cy.get('[data-testid="close-side-bar"]').click({ force: true });
  cy.get('.pf-topology-resizable-side-bar').should('not.exist');
});

Cypress.Commands.add('removeNodeByName', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'delete', nodeIndex);
  cy.get('body').then(($body) => {
    if ($body.find('[data-testid="action-confirmation-modal-btn-confirm"]').length) {
      // Delete Confirmation Modal appeared, click on the confirm button
      cy.get('[data-testid="action-confirmation-modal-btn-confirm"]').click();
    }
  });
  cy.get(nodeName).should('not.exist');
  // wait for the canvas rerender
  cy.wait(1000);
});

Cypress.Commands.add('quickAppendStep', (path: string) => {
  cy.get(`[data-testid="placeholder-node__${path}"]`).click({ force: true });
});

Cypress.Commands.add('selectDuplicateNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'duplicate', nodeIndex);
});

Cypress.Commands.add('selectMoveBeforeNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'move-before', nodeIndex);
});

Cypress.Commands.add('selectMoveAfterNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'move-next', nodeIndex);
});

Cypress.Commands.add('selectReplaceNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'replace', nodeIndex);
});

Cypress.Commands.add('selectCopyNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'copy', nodeIndex);
  cy.wait(100);
});

Cypress.Commands.add('selectPasteNode', (nodeName: string, pasteType: string, nodeIndex?: number) => {
  if (pasteType === 'paste-as-child') {
    cy.performNodeAction(nodeName, `paste-as-child`, nodeIndex);
  } else if (pasteType === 'paste-as-special-child') {
    cy.performNodeAction(nodeName, `paste-as-special-child`, nodeIndex);
  } else if (pasteType === 'paste-as-next-step') {
    cy.performNodeAction(nodeName, `paste-as-next-step`, nodeIndex);
  }
});

Cypress.Commands.add('selectAppendNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'append', nodeIndex);
});

Cypress.Commands.add('selectDisableNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'disable', nodeIndex);
});

Cypress.Commands.add('selectEnableAllNodes', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'enable-all', nodeIndex);
});

Cypress.Commands.add('selectInsertNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'insert', nodeIndex);
});

Cypress.Commands.add('selectInsertSpecialNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'insert-special', nodeIndex);
});

Cypress.Commands.add('selectPrependNode', (nodeName: string, nodeIndex?: number) => {
  cy.performNodeAction(nodeName, 'prepend', nodeIndex);
});

Cypress.Commands.add('selectRemoveGroup', (groupName: string, groupIndex?: number) => {
  cy.performNodeAction(groupName, 'container-remove', groupIndex);
});

Cypress.Commands.add('chooseFromCatalog', (_nodeType: string, name: string) => {
  cy.get(`input[placeholder="Filter by name, description or tag"]`).click();
  cy.get(`input[placeholder="Filter by name, description or tag"]`).type(name);
  cy.get(`[data-testid="tile-${name}"]`).first().should('be.visible').click();
  // wait for the canvas rerender
  cy.wait(1000);
});

Cypress.Commands.add('checkCatalogEntryExists', (_nodeType: string, name: string) => {
  cy.get(`input[placeholder="Filter by name, description or tag"]`).clear().type(name);
  cy.get(`[data-testid="tile-${name}"]`).should('exist');
});

Cypress.Commands.add('checkCatalogEntryNotExists', (_nodeType: string, name: string) => {
  cy.get(`input[placeholder="Filter by name, description or tag"]`).clear().type(name);
  cy.get(`[data-testid="tile-${name}"]`).should('not.exist');
});

Cypress.Commands.add('closeCatalogModal', () => {
  cy.get('[data-ouia-component-id="CatalogModal-ModalBoxCloseButton"]').click();
});

Cypress.Commands.add('performNodeAction', (nodeName: string, action: ActionType, nodeIndex = 0) => {
  const nodeSelector = `foreignObject[data-nodelabel="${nodeName}"]`;
  const menuItemSelector = `[data-testid="context-menu-item-${action}"]`;

  // Get the node and ensure it's visible
  cy.get(nodeSelector).eq(nodeIndex).should('be.visible');

  // Right-click the node, querying fresh from the DOM.
  cy.get(nodeSelector).eq(nodeIndex).rightclick({ force: true });
  cy.wait(200);
  cy.get('body').then(($body) => {
    if ($body.find(menuItemSelector).length === 0) {
      cy.log('Context menu not visible, retrying right-click...');
      cy.get(nodeSelector).eq(nodeIndex).rightclick({ force: true });
      cy.wait(200);
    }
  });
  // Now the menu should be visible, click it
  cy.get(menuItemSelector).should('be.visible').click();
});

Cypress.Commands.add('checkNodeExist', (inputName, nodesCount = 1) => {
  cy.get(`foreignObject[data-nodelabel="${inputName}"]`).should('have.length', nodesCount);
});

Cypress.Commands.add('checkEdgeExists', (scope: string, sourceName: string, targetName: string) => {
  const idPattern = `${scope}|${sourceName} >>> ${targetName}`;
  // Check if an element with the matching id exists
  cy.get('g').should(($elements) => {
    // Use Cypress commands to check if any element matches the id pattern
    const matchingElementExists = $elements.toArray().some((element) => {
      const dataId = Cypress.$(element).attr('data-id');
      return dataId === idPattern;
    });
    // Assert that at least one matching element exists
    expect(matchingElementExists).to.be.true;
  });
});

Cypress.Commands.add('deleteBranch', (branchIndex = 0) => {
  cy.get('[data-testid="stepNode__deleteBranch-btn"]').eq(branchIndex).click();
  cy.get('[data-testid="confirmDeleteBranchDialog__btn"]').click();
});

Cypress.Commands.add('selectCamelRouteType', (type: string, subType?: string) => {
  const dropdownSelector = '[data-testid="new-entity-list-dropdown"]';
  const listSelector = '[data-testid="new-entity-list"]';
  cy.retryClickDropdown(dropdownSelector, listSelector);

  if (subType) {
    cy.get('ul.pf-v6-c-menu__list')
      .should('exist')
      .find(`[data-testid="new-entity-${type}"]`)
      .should('exist')
      .trigger('mouseover');
  }
  subType = subType ?? type;
  cy.get(`[data-testid="new-entity-${subType}"] button.pf-v6-c-menu__item`).click({ force: true });
});

Cypress.Commands.add('retryClickDropdown', (dropdownSelector: string, listSelector: string) => {
  cy.get(dropdownSelector).click({ force: true });
  // Wait for the toggle to report expanded (PatternFly MenuToggle sets aria-expanded) and the
  // list to render. The loading providers now engage Loading synchronously on catalog/schema
  // changes, so the toolbar is never rendered mid-reload — Cypress's built-in existence retry
  // waits for the reloaded toggle, and a single click is enough.
  cy.get(dropdownSelector).should('have.attr', 'aria-expanded', 'true');
  cy.get(listSelector).should('exist');
});

Cypress.Commands.add('switchCodeToXml', () => {
  cy.get('[data-testid="serializer-list-dropdown"]').click();
  cy.get('[data-testid="serializer-xml"]').contains('XML').click();
});

Cypress.Commands.add('switchCodeToYaml', () => {
  cy.get('[data-testid="serializer-list-dropdown"]').click();
  cy.get('[data-testid="serializer-yaml"]').contains('YAML').click();
});

Cypress.Commands.add('checkDarkMode', () => {
  cy.get('html').should('have.class', 'pf-v6-theme-dark');
});

Cypress.Commands.add('checkLightMode', () => {
  cy.get('html').should('not.have.class', 'pf-v6-theme-dark');
});

/**
 * Drags from one element to another with mouse events dispatched at the elements themselves.
 *
 * `cypress-real-events` synthesises trusted pointer events through the Chrome debugger protocol,
 * which only Chromium speaks — Firefox and WebKit both fail the call outright with
 * `No automation handler registered for: 'remote:debugger:protocol'`:
 * https://github.com/dmtrKovalenko/cypress-real-events?tab=readme-ov-file#requirements
 * The canvas drag is d3-drag, which filters a gesture on `event.button` and never looks at
 * `isTrusted`, so ordinary `MouseEvent`s drive it just as well. They do have to carry `view`: when a
 * gesture starts, d3 registers that gesture's `mousemove` and `mouseup` listeners on `event.view`,
 * and a `MouseEvent` without one leaves them nowhere to go.
 */
const dragWithDispatchedMouseEvents = (sourceSelector: string, targetSelector: string) => {
  cy.get(sourceSelector).should('exist');
  cy.get(targetSelector).should('exist');

  cy.window().then((win) => {
    const source = win.document.querySelector(sourceSelector);
    const target = win.document.querySelector(targetSelector);
    if (!source || !target) {
      throw new Error(`Drag needs both "${sourceSelector}" and "${targetSelector}" to be present.`);
    }

    const centreOf = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };
    const from = centreOf(source);
    const to = centreOf(target);

    const fire = (type: string, onto: EventTarget, x: number, y: number) =>
      onto.dispatchEvent(
        new win.MouseEvent(type, {
          view: win,
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: x,
          clientY: y,
        }),
      );

    fire('mousedown', source, from.x, from.y);

    // Step across rather than jump, so the drop target sees the pointer arrive as it would from a
    // real pointer.
    const steps = 12;
    for (let step = 1; step <= steps; step++) {
      fire('mousemove', win, from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
    }

    fire('mouseup', win, to.x, to.y);
  });
};

Cypress.Commands.add('DnDOnNode', (sourceNodeName: string, targetNodeName: string) => {
  cy.wait(1000); // Wait for graph to load and stabilize before performing DnD
  const sourceSelector = `[data-testid="${sourceNodeName}"]`;
  const targetSelector = `[data-testid="${targetNodeName}"]`;

  if (Cypress.browser.family !== 'chromium') {
    dragWithDispatchedMouseEvents(sourceSelector, targetSelector);
    return;
  }

  const sourceNode = cy.get(sourceSelector);
  const targetNode = cy.get(targetSelector);

  // Rounded group-header corners can hit the parent route instead of the drag handle.
  sourceNode.realMouseDown({ button: 'left', position: 'center' }).realMouseMove(10, 0, { position: 'center' });
  targetNode.realMouseMove(0, 0, { position: 'center' }).realMouseUp();
});

Cypress.Commands.add('DnDOnEdge', (sourceNodeName: string, targetEdgeName: string) => {
  cy.wait(1000); // Wait for graph to load and stabilize before performing DnD
  const sourceSelector = `[data-testid="${sourceNodeName}"]`;
  const targetSelector = `[data-id="${targetEdgeName}"]`;

  if (Cypress.browser.family !== 'chromium') {
    dragWithDispatchedMouseEvents(sourceSelector, targetSelector);
    return;
  }

  const sourceNode = cy.get(sourceSelector);
  const targetEdge = cy.get(targetSelector);

  // Rounded group-header corners can hit the parent route instead of the drag handle.
  sourceNode.realMouseDown({ button: 'left', position: 'center' }).realMouseMove(10, 0, { position: 'center' });
  targetEdge.realMouseMove(0, 0, { position: 'center' }).realMouseUp({ position: 'center' });
  targetEdge.realMouseMove(0, 0, { position: 'center' }).realMouseUp({ position: 'center' });
});
