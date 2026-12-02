import { fireEvent, render, screen } from '@testing-library/react';

import { EntryLabel } from './EntryLabel';
import { ExplorerFile } from './explorer-file';

const FILE: ExplorerFile = {
  id: 'main-flow',
  path: 'integrations/Main-Flow.camel.yaml',
  name: 'Main-Flow.camel.yaml',
  type: 'integration',
};
const FOLDER: ExplorerFile = { id: 'f1', path: 'integrations', name: 'integrations', type: 'folder', children: [] };

describe('EntryLabel', () => {
  const requestDelete = vi.fn();
  const requestRename = vi.fn();

  beforeEach(() => {
    requestDelete.mockReset();
    requestRename.mockReset();
  });

  const renderLabel = (node: ExplorerFile, searchText = '') =>
    render(
      <EntryLabel node={node} searchText={searchText} requestDelete={requestDelete} requestRename={requestRename} />,
    );

  it('shows the name with the part marked that matches the search', () => {
    renderLabel(FILE, 'FLOW');

    expect(screen.getByTitle('Main-Flow.camel.yaml')).toHaveTextContent('Main-Flow.camel.yaml');
    expect(document.querySelector('mark')?.textContent).toBe('Flow');
  });

  it('offers rename and delete for a file, outside the accessibility tree', () => {
    renderLabel(FILE);

    const rename = screen.getByTestId('explorer-rename-integrations/Main-Flow.camel.yaml');
    const remove = screen.getByTestId('explorer-delete-integrations/Main-Flow.camel.yaml');
    expect(rename).toHaveAttribute('title', 'Rename file');
    expect(remove).toHaveAttribute('title', 'Delete file');
    expect(rename.parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(remove.parentElement).toBe(rename.parentElement);
  });

  it('offers rename and delete for a folder', () => {
    renderLabel(FOLDER);

    expect(screen.getByTestId('explorer-rename-integrations')).toHaveAttribute('title', 'Rename folder');
    expect(screen.getByTestId('explorer-delete-integrations')).toHaveAttribute('title', 'Delete folder');
  });

  it('asks to rename the file and to delete the entry', () => {
    renderLabel(FILE);

    fireEvent.click(screen.getByTestId('explorer-rename-integrations/Main-Flow.camel.yaml'));
    fireEvent.click(screen.getByTestId('explorer-delete-integrations/Main-Flow.camel.yaml'));

    expect(requestRename).toHaveBeenCalledWith('main-flow');
    expect(requestDelete).toHaveBeenCalledWith(FILE);
  });
});
