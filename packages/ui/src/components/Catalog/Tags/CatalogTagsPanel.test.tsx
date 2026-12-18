import { fireEvent, render, screen } from '@testing-library/react';

import { CatalogTagsPanel } from './CatalogTagsPanel';

describe('CatalogTagsPanel', () => {
  it('should render all tags', () => {
    render(<CatalogTagsPanel tags={['http', 'rest']} onTagClick={vi.fn()} />);

    expect(screen.getByTestId('tag-http')).toBeInTheDocument();
    expect(screen.getByTestId('tag-rest')).toBeInTheDocument();
  });

  it('should call onTagClick with the tag value when clicked', () => {
    const onTagClick = vi.fn();
    render(<CatalogTagsPanel tags={['http']} onTagClick={onTagClick} />);

    fireEvent.click(screen.getByTestId('tag-http'));

    expect(onTagClick).toHaveBeenCalledWith(expect.anything(), 'http');
  });

  it('should stop click event propagation', () => {
    const parentClickHandler = vi.fn();
    render(
      <div onClick={parentClickHandler}>
        <CatalogTagsPanel tags={['http']} onTagClick={vi.fn()} />
      </div>,
    );

    fireEvent.click(screen.getByTestId('tag-http'));

    expect(parentClickHandler).not.toHaveBeenCalled();
  });

  it('should call preventDefault on mousedown to suppress focus-on-click', () => {
    render(<CatalogTagsPanel tags={['http']} onTagClick={vi.fn()} />);

    const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    const preventDefaultSpy = vi.spyOn(mouseDownEvent, 'preventDefault');

    fireEvent(screen.getByTestId('tag-http'), mouseDownEvent);

    expect(preventDefaultSpy).toHaveBeenCalled();
  });

  it('should expose each tag as a focusable button for keyboard users', () => {
    render(<CatalogTagsPanel tags={['http']} onTagClick={vi.fn()} />);

    const button = screen.getByRole('button', { name: 'http' });
    button.focus();

    expect(button).toHaveFocus();
  });

  it('should collapse the tags past the third one, as before', () => {
    render(<CatalogTagsPanel tags={['a', 'b', 'c', 'd', 'e']} onTagClick={vi.fn()} />);

    expect(screen.getByTestId('tag-c')).toBeInTheDocument();
    expect(screen.queryByTestId('tag-d')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('catalog-tag-group-overflow'));

    expect(screen.getByTestId('tag-e')).toBeInTheDocument();
  });
});
