import type { DefaultGroup as TopologyDefaultGroup, ElementModel, GraphElement } from '@patternfly/react-topology';

import { CanvasNode } from '../../Canvas';
import type { WithNodeContextMenuProps } from '../ContextMenu/withNodeContextMenu';

type DefaultGroupProps = Parameters<typeof TopologyDefaultGroup>[0];
export interface CustomGroupProps extends DefaultGroupProps, Pick<WithNodeContextMenuProps, 'openContextMenuAt'> {
  element: GraphElement<ElementModel, CanvasNode['data']>;
  /** Toggle node collapse / expand */
  onCollapseToggle?: () => void;
}
