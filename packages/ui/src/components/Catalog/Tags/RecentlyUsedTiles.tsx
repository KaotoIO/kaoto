import { OperationalTag } from '@carbon/react';
import { FunctionComponent, useCallback } from 'react';

import { ITile } from '../Catalog.models';
import { CatalogTagGroup } from './CatalogTagGroup';

interface RecentlyUsedTileProps {
  tile: ITile;
  onTileClick: (tile: ITile) => void;
}

const RecentlyUsedTile: FunctionComponent<RecentlyUsedTileProps> = ({ tile, onTileClick }) => {
  /* Carbon takes the icon as a component, so it is memoised to keep the `<img>` from remounting */
  const TileIcon = useCallback(() => <img src={tile.iconUrl} alt="" width={16} height={16} />, [tile.iconUrl]);

  return (
    /* `md` rather than `sm`: Carbon drops the icon on small tags, and it is also the 24px the
       PatternFly labels were given here, so the bar keeps its height */
    <OperationalTag
      size="md"
      type="blue"
      text={tile.title}
      renderIcon={TileIcon}
      className="recently-used-bar__tag"
      data-testid={`recently-used-tile-${tile.name}`}
      onClick={() => {
        onTileClick(tile);
      }}
    />
  );
};

interface RecentlyUsedTilesProps {
  recentTiles: ITile[];
  onTileClick: (tile: ITile) => void;
}

export const RecentlyUsedTiles: FunctionComponent<RecentlyUsedTilesProps> = ({ recentTiles, onTileClick }) => {
  if (recentTiles.length === 0) {
    return null;
  }

  return (
    /* Every recent tile stays visible, as before: the list is already capped at MAX_RECENT_TILES */
    <CatalogTagGroup
      className="category-bar recently-used-bar"
      categoryName="Recently used"
      cutoff={recentTiles.length}
    >
      {recentTiles.map((tile) => (
        <RecentlyUsedTile key={`${tile.type}-${tile.name}`} tile={tile} onTileClick={onTileClick} />
      ))}
    </CatalogTagGroup>
  );
};
