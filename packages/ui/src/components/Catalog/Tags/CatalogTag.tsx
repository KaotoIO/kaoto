import { Tag } from '@carbon/react';
import { FunctionComponent } from 'react';

import { getTagColor } from './tag-color-resolver';

interface ICatalogTagProps {
  tag: string;
  className?: string;
  /** `outline` renders a bordered tag with no fill, for secondary information such as a version */
  variant?: 'outline' | 'filled';
  'data-testid'?: string;
}

/** Read-only catalog tag. Use `CatalogTagsPanel` for tags that filter the catalog when clicked. */
export const CatalogTag: FunctionComponent<ICatalogTagProps> = ({
  tag,
  className,
  variant = 'filled',
  'data-testid': dataTestId,
}) => {
  return (
    <Tag
      size="sm"
      type={variant === 'outline' ? 'outline' : getTagColor(tag)}
      className={className}
      data-testid={dataTestId}
    >
      {tag}
    </Tag>
  );
};
