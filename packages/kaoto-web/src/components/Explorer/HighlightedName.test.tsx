import { render, screen } from '@testing-library/react';

import { HighlightedName } from './HighlightedName';

const NAME = 'Main-Flow.camel.yaml';

describe('HighlightedName', () => {
  it('shows the name with its full text as the tooltip', () => {
    render(<HighlightedName name={NAME} searchText="" />);

    expect(screen.getByTitle(NAME)).toHaveTextContent(NAME);
    expect(document.querySelector('mark')).not.toBeInTheDocument();
  });

  it.each([
    { searchText: 'Flow', marked: 'Flow' },
    { searchText: 'FLOW', marked: 'Flow' },
    { searchText: 'main', marked: 'Main' },
    { searchText: '.yaml', marked: '.yaml' },
  ])('marks the part of the name that matches "$searchText", ignoring case', ({ searchText, marked }) => {
    render(<HighlightedName name={NAME} searchText={searchText} />);

    expect(screen.getByTitle(NAME)).toHaveTextContent(NAME);
    expect(document.querySelector('mark')?.textContent).toBe(marked);
  });

  it('marks nothing when the search does not match', () => {
    render(<HighlightedName name={NAME} searchText="kafka" />);

    expect(screen.getByTitle(NAME)).toHaveTextContent(NAME);
    expect(document.querySelector('mark')).not.toBeInTheDocument();
  });
});
