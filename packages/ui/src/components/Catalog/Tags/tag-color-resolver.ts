/**
 * Colours available to catalog tags.
 *
 * This is Carbon's `OperationalTag` colour set, which is the narrower of the two: the read-only `Tag`
 * also accepts `high-contrast` and `outline`. Resolving to the narrower union means one colour works
 * on a read-only tag and a clickable one alike.
 */
export type CatalogTagType =
  | 'red'
  | 'magenta'
  | 'purple'
  | 'blue'
  | 'cyan'
  | 'teal'
  | 'green'
  | 'gray'
  | 'cool-gray'
  | 'warm-gray';

export const getTagColor = (tag: string): CatalogTagType => {
  switch (tag.toLowerCase()) {
    case 'stable':
      return 'green';
    case 'preview':
      // Carbon has no orange, which PatternFly used here. Purple stays distinct from both `stable`
      // (green) and `deprecated` (red); see the spike of #5030.
      return 'purple';
    case 'deprecated':
      return 'red';
    case 'component':
    case 'processor':
    case 'kamelet':
      return 'blue';
    default:
      return 'gray';
  }
};
