import { CaretDown, Document, DocumentConfiguration, Folder, FolderOpen, TestTool } from '@carbon/icons-react';
import { CSSProperties, FunctionComponent, KeyboardEvent as ReactKeyboardEvent, memo, ReactNode } from 'react';
import { shallow } from 'zustand/shallow';

import { useExplorerUiStore } from '../../store/explorer/explorer-ui.store';
import { FileEntry } from '../../store/files/files-ui-state';
import { EntryLabel } from './EntryLabel';
import { ExplorerFile } from './explorer-file';
import { CreatedEntry, NewEntryField } from './NewEntryField';
import { RenameField } from './RenameField';
import { RenameFolderField } from './RenameFolderField';
import { ExplorerRow } from './visible-rows';

/**
 * A row changes the Explorer UI store itself and leaves to the Explorer only opening a file in the editor and where
 * the focus goes once a name field closes. The Explorer keeps these callbacks stable, so that a row renders only when
 * what it shows changes.
 */
export interface ExplorerEntryProps {
  row: ExplorerRow;
  /** Whether the row is the file open in the editor */
  isOpenFile: boolean;
  /** Whether the row is the one tree item that Tab reaches */
  isTabStop: boolean;
  /** Opens a file in the editor of its type */
  openFile: (node: Pick<ExplorerFile, 'path'>) => void;
  /** Closes the rename field of the entry with the key, unless another field has taken its place */
  finishRename: (entryKey: string, byKeyboard: boolean) => void;
  /** Closes the new entry field with the key, unless another field has taken its place */
  finishCreate: (fieldKey: number, byKeyboard: boolean, created: CreatedEntry | undefined) => void;
}

/** The id of the tree item that holds the name field of a new file or folder; the Explorer does not remember it */
export const NEW_ENTRY_ROW_ID = 'new-entry:';

/** The key labelled "delete" on a Mac keyboard sends Backspace */
const DELETE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);

const ICON_PROPS = { className: 'cs--explorer__row-icon', 'aria-hidden': true } as const;

/** The icon of a row: an open or closed folder, the type of a file, or what a new entry will be */
const EntryIcon: FunctionComponent<{ row: ExplorerRow }> = ({ row }) => {
  if (row.kind === 'new-entry')
    return row.entryKind === 'folder' ? <Folder {...ICON_PROPS} /> : <Document {...ICON_PROPS} />;
  if (row.kind === 'folder') return row.isExpanded ? <FolderOpen {...ICON_PROPS} /> : <Folder {...ICON_PROPS} />;
  if (row.node.type === 'integration') return <DocumentConfiguration {...ICON_PROPS} />;
  if (row.node.type === 'integration-test') return <TestTool {...ICON_PROPS} />;
  return <Document {...ICON_PROPS} />;
};

/** Indents the row by its depth, see `.cs--explorer__row` */
const depthStyle = (depth: number) => ({ '--cs-explorer-row-depth': depth }) as CSSProperties;

/** The search text to highlight in the name: the text as typed if the name contains it in any case, else empty */
const matchingSearchText = (name: string, searchText: string): string =>
  searchText && name.toLowerCase().includes(searchText.toLowerCase()) ? searchText : '';

type NewEntryRowProps = { row: Extract<ExplorerRow, { kind: 'new-entry' }> } & Pick<ExplorerEntryProps, 'finishCreate'>;

/** The row with the name field of a new file or folder */
const NewEntryRow: FunctionComponent<NewEntryRowProps> = ({ row, finishCreate }) => (
  <div
    role="treeitem"
    id={NEW_ENTRY_ROW_ID}
    aria-level={row.depth + 1}
    aria-posinset={row.positionInSet}
    aria-setsize={row.setSize}
    aria-selected={false}
    tabIndex={-1}
    className="cs--explorer__row cs--explorer__row--leaf"
    style={depthStyle(row.depth)}
    data-testid="explorer-new-entry"
  >
    <EntryIcon row={row} />
    <span className="cs--explorer__row-label">
      <NewEntryField
        kind={row.entryKind}
        folderPath={row.folderPath}
        onDone={(byKeyboard, created) => {
          finishCreate(row.key, byKeyboard, created);
        }}
      />
    </span>
  </div>
);

type EntryRowProps = { row: Exclude<ExplorerRow, { kind: 'new-entry' }> } & Omit<
  ExplorerEntryProps,
  'row' | 'finishCreate'
>;

/**
 * The row of a file or folder. It selects from the Explorer UI store what only it shows: whether it is being renamed,
 * and the search text in its name.
 */
const EntryRow: FunctionComponent<EntryRowProps> = ({ row, isOpenFile, isTabStop, openFile, finishRename }) => {
  const { node } = row;
  const isFolder = row.kind === 'folder';
  const isExpanded = isFolder && row.isExpanded;
  const highlightedText = useExplorerUiStore((state) => matchingSearchText(node.name, state.searchText));
  const isRenaming = useExplorerUiStore((state) => state.mode.kind === 'rename' && state.mode.entryKey === node.id);
  /** The entry as the rename field takes it; the node was built from the same entry */
  const renaming: FileEntry | undefined = isRenaming
    ? { key: node.id, kind: isFolder ? 'folder' : 'file', path: node.path, name: node.name }
    : undefined;
  const setFolderExpanded = useExplorerUiStore((state) => state.setFolderExpanded);
  const startRename = useExplorerUiStore((state) => state.startRename);
  const requestRename = (entry: ExplorerFile) => {
    startRename(entry.id, entry.path);
  };
  const requestDeleteOf = useExplorerUiStore((state) => state.requestDelete);
  const requestDelete = (entry: ExplorerFile) => {
    requestDeleteOf(entry.id, entry.children ? 'folder' : 'file', entry.path);
  };

  const handleRowClick = () => {
    if (!isFolder) openFile(node);
  };

  const handleToggleClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    setFolderExpanded(node.path, !isExpanded);
  };

  /** Delete or Backspace asks to delete the entry, F2 renames it */
  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (DELETE_KEYS.has(event.key)) {
      event.stopPropagation();
      requestDelete(node);
    } else if (event.key === 'F2') {
      event.stopPropagation();
      event.preventDefault();
      requestRename(node);
    }
  };

  let label: ReactNode;
  if (renaming) {
    const finishRenaming = (byKeyboard: boolean) => {
      finishRename(renaming.key, byKeyboard);
    };
    label =
      renaming.kind === 'folder' ? (
        <RenameFolderField folder={renaming} onDone={finishRenaming} />
      ) : (
        <RenameField file={renaming} onDone={finishRenaming} />
      );
  } else {
    label = (
      <EntryLabel
        node={node}
        searchText={highlightedText}
        requestDelete={requestDelete}
        requestRename={requestRename}
      />
    );
  }

  return (
    // The tree handles the keys that move between rows; the row only adds rename and delete
    <div
      role="treeitem"
      id={node.id}
      aria-level={row.depth + 1}
      aria-posinset={row.positionInSet}
      aria-setsize={row.setSize}
      aria-expanded={isFolder ? isExpanded : undefined}
      aria-selected={isOpenFile}
      aria-keyshortcuts="F2 Delete Backspace"
      tabIndex={isTabStop ? 0 : -1}
      className={['cs--explorer__row', !isFolder && 'cs--explorer__row--leaf', isOpenFile && 'cs--explorer__row--open']
        .filter(Boolean)
        .join(' ')}
      style={depthStyle(row.depth)}
      data-testid={`explorer-${isFolder ? 'folder' : 'file'}-${node.path}`}
      onClick={handleRowClick}
      onKeyDown={handleKeyDown}
    >
      {isFolder && (
        // A pointer shortcut; keyboard users expand and collapse with the arrow keys and Enter on the row
        <span
          className={['cs--explorer__toggle', isExpanded && 'cs--explorer__toggle--expanded'].filter(Boolean).join(' ')}
          aria-hidden="true"
          data-testid={`explorer-toggle-${node.path}`}
          onClick={handleToggleClick}
        >
          <CaretDown />
        </span>
      )}
      <EntryIcon row={row} />
      <span className="cs--explorer__row-label">{label}</span>
    </div>
  );
};

/** Whether a row shows the same: the row compared field by field, as `getVisibleRows` builds new row objects */
const areEntryPropsEqual = (previous: ExplorerEntryProps, next: ExplorerEntryProps): boolean =>
  shallow(previous.row, next.row) &&
  previous.isOpenFile === next.isOpenFile &&
  previous.isTabStop === next.isTabStop &&
  previous.openFile === next.openFile &&
  previous.finishRename === next.finishRename &&
  previous.finishCreate === next.finishCreate;

/**
 * One row of the Explorer tree: a folder with its chevron, a file, or the name field of a new file or folder.
 *
 * A click on a file opens it, a click on a folder only focuses it, and the chevron expands or collapses the folder.
 * F2 renames the entry, Delete or Backspace deletes it; the tree handles the keys that move between rows.
 *
 * It renders again only when what it shows changes, not on every change of the tree.
 */
export const ExplorerEntry = memo(function ExplorerEntry({ row, finishCreate, ...props }: ExplorerEntryProps) {
  return row.kind === 'new-entry' ? (
    <NewEntryRow row={row} finishCreate={finishCreate} />
  ) : (
    <EntryRow row={row} {...props} />
  );
}, areEntryPropsEqual);
