import { FunctionComponent } from 'react';

interface HighlightedNameProps {
  name: string;
  /** The search text as typed; the first part of the name that matches it, ignoring case, is marked */
  searchText: string;
}

/** The name of an Explorer entry, with the part that matches the search marked; its `title` shows the full name */
export const HighlightedName: FunctionComponent<HighlightedNameProps> = ({ name, searchText }) => {
  const start = searchText ? name.toLowerCase().indexOf(searchText.toLowerCase()) : -1;
  if (start === -1) return <span title={name}>{name}</span>;

  const end = start + searchText.length;
  return (
    <span title={name}>
      {name.slice(0, start)}
      <mark className="cs--explorer__highlight">{name.slice(start, end)}</mark>
      {name.slice(end)}
    </span>
  );
};
