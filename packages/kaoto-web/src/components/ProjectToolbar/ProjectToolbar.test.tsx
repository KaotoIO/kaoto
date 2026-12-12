import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useMemo, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IntegrationHeaderContext, ViewMode } from '../../providers/integration-header.provider';
import { RuntimeProvider } from '../../providers/runtime.provider';
import { SettingsProvider } from '../../providers/settings.provider';
import { InMemorySettingsAdapter } from '../../stubs/in-memory-settings-adapter';
import { stubCatalogFetch } from '../../test/catalog-library';
import { ProjectToolbar } from './ProjectToolbar';

/** Waits for the settings and the catalogs, so that nothing runs on after the test */
const waitForToolbar = async () => {
  await screen.findByTestId('project-toolbar');
  await waitFor(() => expect(screen.queryByText('Loading catalogs')).not.toBeInTheDocument());
};

const renderComponent = async () => {
  render(
    <MemoryRouter>
      <SettingsProvider adapter={new InMemorySettingsAdapter()}>
        <RuntimeProvider>
          <ProjectToolbar />
        </RuntimeProvider>
      </SettingsProvider>
    </MemoryRouter>,
  );
  await waitForToolbar();
};

describe('ProjectToolbar', () => {
  beforeEach(() => {
    stubCatalogFetch();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['project-toolbar', 'renders with the correct data-testid'],
    ['app-menu-dropdown', 'renders the AppMenuDropdown'],
    ['runtime-selector-display', 'renders the SelectedRuntime'],
  ])('getByTestId("%s") — %s', async (testId) => {
    await renderComponent();
    expect(screen.getByTestId(testId)).toBeInTheDocument();
  });

  describe('with an active integration', () => {
    const ViewModeProvider = ({ current, children }: { current: string; children: React.ReactNode }) => {
      const [viewMode, setViewMode] = useState<ViewMode>('design');
      const value = useMemo(
        () => ({
          breadcrumbItems: [],
          current,
          viewMode,
          setViewMode,
          setBreadcrumbItems: () => {},
          setCurrent: () => {},
        }),
        [current, viewMode],
      );
      return (
        <IntegrationHeaderContext.Provider value={value}>
          {children}
          <output data-testid="view-mode">{viewMode}</output>
        </IntegrationHeaderContext.Provider>
      );
    };

    /** `current` is the name of the open file */
    const renderWithIntegration = async (current = 'my-flow.camel.yaml') => {
      render(
        <MemoryRouter>
          <SettingsProvider adapter={new InMemorySettingsAdapter()}>
            <RuntimeProvider>
              <ViewModeProvider current={current}>
                <ProjectToolbar />
              </ViewModeProvider>
            </RuntimeProvider>
          </SettingsProvider>
        </MemoryRouter>,
      );
      await waitForToolbar();
    };

    it('does not render the view mode switcher without an active integration', async () => {
      await renderComponent();
      expect(screen.queryByTestId('integration-shell-switcher')).not.toBeInTheDocument();
    });

    it('renders the view mode switcher and changes the view mode', async () => {
      const user = userEvent.setup();
      await renderWithIntegration();
      expect(screen.getByTestId('integration-shell-switcher')).toBeInTheDocument();
      expect(screen.getByTestId('view-mode')).toHaveTextContent('design');

      await user.click(screen.getByTestId('view-mode-code'));
      expect(screen.getByTestId('view-mode')).toHaveTextContent('code');
    });

    it.each(['main-flow.camel.yaml', 'legacy-route.camel.xml', 'order-test.citrus.yaml'])(
      'enables the views for the route file %s',
      async (current) => {
        await renderWithIntegration(current);

        for (const testId of ['view-mode-design', 'view-mode-code']) {
          expect(screen.getByTestId(testId)).toBeEnabled();
        }
        expect(screen.getByTestId('view-mode-design')).toHaveAttribute('aria-selected', 'true');
      },
    );

    it.each(['schema.xsd', 'order-template.json', 'notes.txt', 'pom.xml'])(
      'disables the views for %s and marks Code, as it opens as text',
      async (current) => {
        await renderWithIntegration(current);

        for (const testId of ['view-mode-design', 'view-mode-code']) {
          expect(screen.getByTestId(testId)).toBeDisabled();
        }
        expect(screen.getByTestId('view-mode-code')).toHaveAttribute('aria-selected', 'true');
      },
    );
  });
});
