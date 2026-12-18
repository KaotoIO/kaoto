import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';

import { resetTestIndexedDB } from '../test/indexed-db';
import { Router } from './index';

// The router loads each page when it is first shown, and a page loads its modules then: the first load of a large
// page takes longer than the default 1 s wait on a slow machine. These tests are about which page a route shows.
const PAGE_LOAD = { timeout: 5000 };

const CurrentLocation = () => <span data-testid="location">{useLocation().pathname}</span>;

const renderRouter = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Router />
      <CurrentLocation />
    </MemoryRouter>,
  );

describe('Router', () => {
  beforeEach(() => {
    resetTestIndexedDB();
  });

  it('starts in the workspace', async () => {
    renderRouter('/');

    expect(await screen.findByTestId('explorer-empty', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByTestId('project-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/workspace');
  });

  it('renders the dashboard', async () => {
    renderRouter('/dashboard');

    expect(await screen.findByText('Copyright IBM', { exact: false }, PAGE_LOAD)).toBeInTheDocument();
  });

  it('renders the config page', async () => {
    renderRouter('/config');

    expect(await screen.findByTestId('config-page', {}, PAGE_LOAD)).toBeInTheDocument();
  });

  it('renders the workspace', async () => {
    renderRouter('/workspace');

    expect(await screen.findByTestId('explorer-empty', {}, PAGE_LOAD)).toBeInTheDocument();
    expect(screen.getByTestId('project-toolbar')).toBeInTheDocument();
  });

  it.each(['/projects/my-project', '/workspace/config'])('renders the not found page for %s', async (path) => {
    renderRouter(path);

    expect(await screen.findByText('Page not found', {}, PAGE_LOAD)).toBeInTheDocument();
  });

  it('renders the not found page for unknown routes', async () => {
    renderRouter('/does-not-exist');

    expect(await screen.findByText('Page not found', {}, PAGE_LOAD)).toBeInTheDocument();
  });
});
