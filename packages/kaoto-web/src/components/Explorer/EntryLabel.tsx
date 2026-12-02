import { Edit, TrashCan } from '@carbon/icons-react';
import { FunctionComponent, ReactNode } from 'react';

import { EntryActionButton } from './EntryActionButton';
import { ExplorerFile } from './explorer-file';

interface EntryLabelProps {
  node: ExplorerFile;
  searchText: string;
  requestDelete: (node: ExplorerFile) => void;
  requestRename: (nodeId: string) => void;
}

/** Wrap the matching substring in a <mark> for visual highlighting. */
function highlightMatch(name: string, searchText: string): ReactNode {
  const lowercaseText = searchText.toLowerCase();
  if (!lowercaseText) return <span title={name}>{name}</span>;
  const idx = name.toLowerCase().indexOf(lowercaseText);
  if (idx === -1) return <span title={name}>{name}</span>;
  return (
    <span title={name}>
      {name.slice(0, idx)}
      <mark className="cs--explorer__highlight">{name.slice(idx, idx + lowercaseText.length)}</mark>
      {name.slice(idx + lowercaseText.length)}
    </span>
  );
}

/**
 * The label of an Explorer entry with its buttons: rename and delete.
 *
 * The name is cut off with an ellipsis when the Explorer is narrow; its `title` shows the full name.
 *
 * The buttons show on hover and are left out of the accessibility tree and the tab order: inside a tree item they would
 * add their names to the item's name and tab stops to every item. Keyboard and screen reader users press F2 or Delete
 * on the item.
 */
export const EntryLabel: FunctionComponent<EntryLabelProps> = ({ node, searchText, requestDelete, requestRename }) => (
  <>
    {highlightMatch(node.name, searchText)}
    <span className="cs--explorer__node-actions" aria-hidden="true">
      <EntryActionButton
        label={node.children ? 'Rename folder' : 'Rename file'}
        testId={`explorer-rename-${node.path}`}
        icon={Edit}
        onClick={() => {
          requestRename(node.id);
        }}
      />
      <EntryActionButton
        label={node.children ? 'Delete folder' : 'Delete file'}
        testId={`explorer-delete-${node.path}`}
        icon={TrashCan}
        onClick={() => {
          requestDelete(node);
        }}
      />
    </span>
  </>
);
