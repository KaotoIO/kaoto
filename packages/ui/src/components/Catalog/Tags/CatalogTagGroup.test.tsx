import { fireEvent, render, screen } from '@testing-library/react';

import { CatalogTagGroup } from './CatalogTagGroup';

const tags = (count: number) => Array.from({ length: count }, (_, index) => <span key={index}>{`tag-${index}`}</span>);

describe('CatalogTagGroup', () => {
  it('should render every tag when they fit within the cut-off', () => {
    render(<CatalogTagGroup aria-label="tags">{tags(3)}</CatalogTagGroup>);

    expect(screen.getByText('tag-0')).toBeInTheDocument();
    expect(screen.getByText('tag-2')).toBeInTheDocument();
    expect(screen.queryByTestId('catalog-tag-group-overflow')).not.toBeInTheDocument();
  });

  it('should collapse past the default cut-off of three', () => {
    render(<CatalogTagGroup aria-label="tags">{tags(5)}</CatalogTagGroup>);

    expect(screen.getByText('tag-2')).toBeInTheDocument();
    expect(screen.queryByText('tag-3')).not.toBeInTheDocument();
    expect(screen.getByTestId('catalog-tag-group-overflow')).toHaveTextContent('2 more');
  });

  it('should reveal the hidden tags in place and collapse them again', () => {
    render(<CatalogTagGroup aria-label="tags">{tags(5)}</CatalogTagGroup>);

    fireEvent.click(screen.getByTestId('catalog-tag-group-overflow'));

    expect(screen.getByText('tag-4')).toBeInTheDocument();
    expect(screen.getByTestId('catalog-tag-group-overflow')).toHaveTextContent('Show less');

    fireEvent.click(screen.getByTestId('catalog-tag-group-overflow'));

    expect(screen.queryByText('tag-4')).not.toBeInTheDocument();
  });

  it('should honour an explicit cut-off', () => {
    render(
      <CatalogTagGroup aria-label="tags" cutoff={5}>
        {tags(5)}
      </CatalogTagGroup>,
    );

    expect(screen.getByText('tag-4')).toBeInTheDocument();
    expect(screen.queryByTestId('catalog-tag-group-overflow')).not.toBeInTheDocument();
  });

  it('should not let the expander reach a clickable ancestor', () => {
    const parentClickHandler = vi.fn();
    render(
      <div onClick={parentClickHandler}>
        <CatalogTagGroup aria-label="tags">{tags(5)}</CatalogTagGroup>
      </div>,
    );

    fireEvent.click(screen.getByTestId('catalog-tag-group-overflow'));

    expect(parentClickHandler).not.toHaveBeenCalled();
  });

  it('should label the list with its category name when one is given', () => {
    render(
      <CatalogTagGroup categoryName="Recently used" cutoff={1}>
        {tags(1)}
      </CatalogTagGroup>,
    );

    expect(screen.getByRole('list', { name: 'Recently used' })).toBeInTheDocument();
  });

  it('should label the list with aria-label when there is no category name', () => {
    render(<CatalogTagGroup aria-label="data-list-item-tags">{tags(1)}</CatalogTagGroup>);

    expect(screen.getByRole('list', { name: 'data-list-item-tags' })).toBeInTheDocument();
  });

  it('should set an explicit list role so Safari keeps the list semantics', () => {
    render(<CatalogTagGroup aria-label="data-list-item-tags">{tags(1)}</CatalogTagGroup>);

    expect(screen.getByRole('list', { name: 'data-list-item-tags' })).toHaveAttribute('role', 'list');
  });
});
