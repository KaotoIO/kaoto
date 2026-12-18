import { getTagColor } from './tag-color-resolver';

describe('getTagColor', () => {
  it.each([
    ['stable', 'green'],
    // Carbon has no orange, which PatternFly used for `preview`
    ['preview', 'purple'],
    ['deprecated', 'red'],
    ['component', 'blue'],
    ['processor', 'blue'],
    ['kamelet', 'blue'],
    // Carbon spells the neutral colour `gray`, PatternFly spelled it `grey`
    ['messaging', 'gray'],
  ])('returns the color for the "%s" tag', (tag, color) => {
    expect(getTagColor(tag)).toBe(color);
  });

  it.each(['Stable', 'STABLE'])('ignores the case of the "%s" tag', (tag) => {
    expect(getTagColor(tag)).toBe('green');
  });
});
