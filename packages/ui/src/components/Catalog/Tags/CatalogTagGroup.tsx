import './CatalogTagGroup.scss';

import { OperationalTag } from '@carbon/react';
import { Children, FunctionComponent, isValidElement, MouseEvent, PropsWithChildren, useId, useState } from 'react';

/**
 * Tags kept visible before the rest collapse behind the expander.
 *
 * This matches the default of the PatternFly `LabelGroup` this component replaces, which the catalog
 * relied on without ever passing it explicitly. Stated here so the threshold is visible in the code.
 */
const DEFAULT_CUTOFF = 3;

interface CatalogTagGroupProps {
  'aria-label'?: string;
  className?: string;
  /** Text rendered before the tags, labelling the group */
  categoryName?: string;
  /**
   * How many tags stay visible. The rest collapse behind a "N more" tag that expands them in place.
   * Defaults to {@link DEFAULT_CUTOFF}; pass the total to never collapse.
   */
  cutoff?: number;
}

/**
 * Groups catalog tags and collapses the overflow behind an expander.
 *
 * The cut-off is a count rather than a measurement, so the caller decides exactly which tags stay
 * visible. The catalog filter bar depends on that: `sortTags` puts the selected and prioritised tags
 * first and returns how many there are, so they are always on screen.
 */
export const CatalogTagGroup: FunctionComponent<PropsWithChildren<CatalogTagGroupProps>> = ({
  'aria-label': ariaLabel,
  className,
  categoryName,
  cutoff = DEFAULT_CUTOFF,
  children,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const categoryId = useId();

  const tags = Children.toArray(children);
  const hiddenCount = Math.max(tags.length - cutoff, 0);
  const visibleTags = isExpanded ? tags : tags.slice(0, cutoff);

  /* The group can sit inside a clickable tile, which must not react to the expander */
  const onExpanderClick = (event: MouseEvent) => {
    event.stopPropagation();
    setIsExpanded(!isExpanded);
  };

  return (
    <div className={className ? `catalog-tag-group ${className}` : 'catalog-tag-group'}>
      {categoryName && (
        <span className="catalog-tag-group__category" id={categoryId}>
          {categoryName}
        </span>
      )}

      <ul
        className="catalog-tag-group__list"
        role="list"
        {...(categoryName ? { 'aria-labelledby': categoryId } : { 'aria-label': ariaLabel })}
      >
        {visibleTags.map((tag, index) => (
          /* `Children.toArray` keeps the caller's keys, so collapsing does not remount the tags */
          <li className="catalog-tag-group__item" key={isValidElement(tag) ? tag.key : index}>
            {tag}
          </li>
        ))}

        {hiddenCount > 0 && (
          <li className="catalog-tag-group__item">
            <OperationalTag
              size="sm"
              type="gray"
              text={isExpanded ? 'Show less' : `${hiddenCount} more`}
              data-testid="catalog-tag-group-overflow"
              onClick={onExpanderClick}
              onMouseDown={(event: MouseEvent) => {
                event.preventDefault();
              }}
            />
          </li>
        )}
      </ul>
    </div>
  );
};
