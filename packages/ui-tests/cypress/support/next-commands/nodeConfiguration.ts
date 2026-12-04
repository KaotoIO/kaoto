import { KaotoFormPageObject } from '@kaoto/forms/testing/page-object';
import { configure, within } from '@testing-library/dom';

/** Let the page object's `findBy*` queries wait as long as a regular Cypress command */
configure({ asyncUtilTimeout: Cypress.config('defaultCommandTimeout') });

/**
 * Runs the callback with a {@link KaotoFormPageObject} bound to the application under test,
 * so the form selectors are maintained in a single place.
 */
const withKaotoForm = <T>(callback: (form: KaotoFormPageObject) => Promise<T>) => {
  const runWithDocument = (doc: Document) => callback(new KaotoFormPageObject(within(doc.body), (action) => action()));

  return cy.document().then({ timeout: Cypress.config('defaultCommandTimeout') * 2 }, runWithDocument);
};

/**
 * Scrolls a form control to the middle of the form rather than to its top.
 *
 * The configuration form keeps a sticky toolbar at the top of its scrolling area, so a control
 * scrolled to the top sits underneath it and Cypress refuses to act on it as covered. WebKit is
 * where this shows; Chromium happens to leave the control just clear of the toolbar. This stays on
 * the form's own commands rather than going into the Cypress config, because scrolling everything
 * to the middle moves canvas and menu targets that the specs reach for by position.
 */
const scrollToFormCentre = { scrollBehavior: 'center' } as const;

Cypress.Commands.add(
  'interactWithConfigInputObject',
  (inputName: string, value?: string, options?: Partial<Cypress.TypeOptions>) => {
    cy.interactWithExpressionInputObject(`#.${inputName}`, value, options);
  },
);

Cypress.Commands.add(
  'interactWithExpressionInputObject',
  (inputName: string, value?: string, options?: Partial<Cypress.TypeOptions>) => {
    if (value !== undefined && value !== null) {
      cy.get(`input[name="${inputName}"], textarea[name="${inputName}"]`).clear(scrollToFormCentre);
      cy.get(`input[name="${inputName}"], textarea[name="${inputName}"]`).type(value, {
        ...scrollToFormCentre,
        ...options,
      });
    } else {
      /** We need to use {force:true} because the `Switch` component is wrapped by a label component, blocking the click event */
      cy.get(`button[name="${inputName}"]`).click({ force: true });
    }
  },
);

Cypress.Commands.add('addExpressionResultType', (value: string) => {
  cy.get(`input.pf-v6-c-text-input-group__text-input`).clear();
  cy.get(`input.pf-v6-c-text-input-group__text-input`).type(value).type('{enter}');
});

Cypress.Commands.add('expandWrappedSection', (sectionName: string) => {
  cy.switchWrappedSection(sectionName, false);
});

Cypress.Commands.add('closeWrappedSection', (sectionName: string) => {
  cy.switchWrappedSection(sectionName, true);
});

Cypress.Commands.add('switchWrappedSection', (sectionName: string, wrapped: boolean) => {
  cy.get(`[data-testid^="${sectionName}"]`)
    .scrollIntoView()
    .within(() => {
      cy.get('button.cds--accordion__heading').each(($button) => {
        if ($button.attr('aria-expanded') === String(wrapped)) {
          cy.wrap($button).click();
          cy.wrap($button).should('have.attr', 'aria-expanded', String(!wrapped));
        }
      });
    });
});

Cypress.Commands.add('checkExpressionResultType', (value: string) => {
  cy.get('[data-fieldname="resultType"]').within(() => {
    cy.get(`input.pf-v6-c-text-input-group__text-input`).should('have.value', value);
  });
});

Cypress.Commands.add('checkConfigCheckboxObject', (inputName: string, value: boolean) => {
  const checked = value ? 'true' : 'false';
  cy.get(`button[role="switch"][name="#.${inputName}"], button[role="switch"][id="#.${inputName}"]`).should(
    'have.attr',
    'aria-checked',
    checked,
  );
});

Cypress.Commands.add('checkExpressionConfigInputObject', (inputName: string, value: string) => {
  cy.get(`input[name="${inputName}"], textarea[name="${inputName}"]`).should('have.value', value);
});

Cypress.Commands.add('checkConfigInputObject', (inputName: string, value: string) => {
  cy.checkExpressionConfigInputObject(`#.${inputName}`, value);
});

Cypress.Commands.add('selectExpression', (expression: string, index = 0) => {
  cy.get('[data-testid="#__expression-list"]').eq(index).scrollIntoView().should('be.visible');
  cy.get('[data-testid="#__expression-list"]').eq(index).clear({ force: true }).type(expression);
  const regex = new RegExp(`^${expression}$`, 'i');
  cy.get('[role="listbox"]')
    .contains('.cds--list-box__menu-item__option span > span', regex)
    .should('exist')
    .scrollIntoView()
    .closest('[role="option"]')
    .click();
});

/**
 * Opens a typeahead and picks an option, through the form page object so the clicks are dispatched
 * on the elements rather than aimed at viewport coordinates.
 *
 * Coordinates are not dependable inside the configuration form. The canvas side bar can be laid
 * out past the right edge of the 1920px test viewport, leaving a field beyond it with nothing to
 * hit; and in the REST editor the form's sticky toolbar covers whatever `scrollIntoView` aligns to
 * the top of the scroll area. Neither affects a click dispatched straight at the element.
 */
Cypress.Commands.add('selectInTypeaheadField', (inputGroup: string, value: string) => {
  // Kept so the commands that follow start from the same scroll position as before.
  cy.get(`[data-testid="#.${inputGroup}"]`).scrollIntoView();
  withKaotoForm(async (form) => {
    await form.toggleTypeaheadFieldForProperty(`#.${inputGroup}`);
    await form.selectTypeaheadItem(value);
  });
});

/** Picks an existing bean from a bean-reference typeahead. A bean reference is a typeahead like any
 * other, so this is only a name the specs read better with. */
Cypress.Commands.add('configureBeanReference', (inputName: string, value: string) => {
  cy.selectInTypeaheadField(inputName, value);
});

/** Opens the "Create new bean" entry of a bean-reference typeahead. The page object recognises this
 * name and matches the "Create new …" option for it. */
Cypress.Commands.add('configureNewBeanReference', (inputName: string) => {
  cy.selectInTypeaheadField(inputName, 'create-new-with-name');
});

/** Picks a data format from the oneOf list. Goes through the page object for the reason given on
 * {@link selectInTypeaheadField}. */
Cypress.Commands.add('selectDataformat', (dataformat: string) => {
  withKaotoForm(async (form) => {
    await form.toggleOneOfFieldForProperty('#');
    await form.selectTypeaheadItem(dataformat);
  });
});

/**
 * Clicks the "set object" button of an optional object property, e.g. `redeliveryPolicy`.
 *
 * The page object looks that button up with a one-shot query and throws when it is not there yet,
 * unlike the `find*` queries behind the other commands here. Waiting for it on Cypress first keeps
 * the retry the plain `cy.get(...).click()` this replaced used to provide.
 */
Cypress.Commands.add('setObjectForProperty', (propertyName: string) => {
  cy.get(`[data-testid="#.${propertyName}__set"]`).should('exist');
  withKaotoForm((form) => form.setObjectForProperty(`#.${propertyName}`));
});

/** Clears a text field through its field-actions menu. */
Cypress.Commands.add('clearFieldValue', (propertyName: string) => {
  withKaotoForm((form) => form.clearTextFieldForProperty(`#.${propertyName}`));
});

Cypress.Commands.add('configureDropdownValue', (inputName: string, value?: string) => {
  cy.configureBeanReference(inputName, value!);
});

Cypress.Commands.add('deselectNodeBean', (inputName: string) => {
  withKaotoForm((form) => form.clearForProperty(`#.${inputName}`));
});

Cypress.Commands.add('addProperty', (propertyName: string) => {
  cy.get(`[data-testid="#.${propertyName}"]`).click(scrollToFormCentre);
});

Cypress.Commands.add('addSingleKVProperty', (propertyName: string, key: string, value: string) => {
  cy.get(`[data-testid="#.${propertyName}__add"]`).click(scrollToFormCentre);
  cy.get(`input[name="#.${propertyName}.0.key"]`).type(key, scrollToFormCentre);
  cy.get(`input[name="#.${propertyName}.0.value"]`).type(value, scrollToFormCentre);
});

Cypress.Commands.add('filterFields', (filter: string) => {
  withKaotoForm((form) => form.filterFields(filter));
});

const showFieldsForTab: Record<Cypress.FormTab, (form: KaotoFormPageObject) => Promise<void>> = {
  Required: (form) => form.showRequiredFields(),
  All: (form) => form.showAllFields(),
  Modified: (form) => form.showModifiedFields(),
};

/**
 * Switches the form tab through the form page object, which dispatches the click on the tab itself
 * instead of aiming at a viewport coordinate.
 *
 * A positional `cy.click()` is not reliable here. The side bar can extend past the right edge of
 * the viewport, so the browser scrolls the tab into view when it takes focus. If that scroll lands
 * between mousedown and mouseup it moves the button out from under the pointer: the two events
 * reach different buttons and the resulting click targets their common ancestor rather than the
 * tab, leaving the tab unswitched. Clicking the tab directly cannot be thrown off by the scroll.
 */
Cypress.Commands.add('selectFormTab', (tab: Cypress.FormTab) => {
  withKaotoForm(showFieldsForTab[tab]);
  cy.get(`[data-testid="tab-${tab}"]`).should('have.attr', 'aria-selected', 'true');
});

Cypress.Commands.add('specifiedFormTab', (tab: Cypress.FormTab) => {
  withKaotoForm((form) => form.findTab(tab)).then((tabElement) => {
    cy.wrap(tabElement).should('have.attr', 'aria-selected', 'true');
  });
});

Cypress.Commands.add('addStringProperty', (selector: string, key: string, value: string) => {
  cy.get(`[data-testid="#.${selector}__add"]`).click();

  cy.get(`[data-testid="#.${selector}__key"]`).first().clear().type(key);
  cy.get(`[data-testid="#.${selector}__value"]`).first().clear().type(value);
});

Cypress.Commands.add('generateDocumentationPreview', () => {
  cy.get('[data-testid="documentationPreviewButton"]').click();
});

Cypress.Commands.add('documentationTableCompare', (routeName: string, expectedTableData: string[][]) => {
  // Wait until the loading distractor is no longer in the document
  cy.get('[data-testid="Loading markdown preview"]', { timeout: 120_000 }).should('not.exist');

  cy.contains('h1', routeName)
    .next('table')
    .find('.pf-v6-c-table__tbody')
    .find('tr')
    .each(($row, rowIndex) => {
      cy.wrap($row)
        .find('td')
        .each(($cell, colIndex) => {
          cy.wrap($cell).should('have.text', expectedTableData[rowIndex][colIndex]);
        });
    });
});

Cypress.Commands.add('toggleMediaTypeField', (nodeName: string) => {
  cy.get(`[data-testid="#.${nodeName}__field-wrapper"]`).within(() => {
    cy.get('[data-testid="media-type-field-toggle"] button.cds--list-box__field').click();
  });
});

Cypress.Commands.add('selectMediaTypes', (nodeName: string, mediaType: string[]) => {
  cy.toggleMediaTypeField(nodeName);
  mediaType.forEach((type) => {
    cy.contains('.cds--list-box__menu-item__option', type).click();
  });
  cy.toggleMediaTypeField(nodeName);
});
