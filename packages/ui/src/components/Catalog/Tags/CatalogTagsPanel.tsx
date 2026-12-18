import { OperationalTag } from '@carbon/react';
import { FunctionComponent, MouseEvent } from 'react';

import { CatalogTagGroup } from './CatalogTagGroup';
import { getTagColor } from './tag-color-resolver';

interface ICatalogTagsPanelProps {
  tags: string[];
  onTagClick: (_event: unknown, value: string) => void;
}

/** Tags of a tile or list row. Clicking one adds it to the catalog filter. */
export const CatalogTagsPanel: FunctionComponent<ICatalogTagsPanelProps> = ({ tags, onTagClick }) => {
  return (
    <CatalogTagGroup aria-label="data-list-item-tags">
      {tags.map((tag) => (
        <OperationalTag
          key={tag}
          size="sm"
          type={getTagColor(tag)}
          text={tag}
          data-testid={'tag-' + tag}
          onMouseDown={(event: MouseEvent) => {
            event.preventDefault();
          }}
          onClick={(event: MouseEvent) => {
            event.stopPropagation(); // ignore root click, e.g. click on tile
            onTagClick(event, tag);
          }}
        />
      ))}
    </CatalogTagGroup>
  );
};
