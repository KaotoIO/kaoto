import { describe, expect, it } from 'vitest';

import { ChangedTextRange, changedTextRange } from './changed-text-range';

describe('changedTextRange', () => {
  it.each<[string, string, ChangedTextRange | undefined]>([
    ['abc', 'abc', undefined],
    ['abc', 'abXc', { start: 2, oldEnd: 2, text: 'X' }],
    ['abXc', 'abc', { start: 2, oldEnd: 3, text: '' }],
    ['abc', 'aXc', { start: 1, oldEnd: 2, text: 'X' }],
    ['', 'a', { start: 0, oldEnd: 0, text: 'a' }],
    ['a', '', { start: 0, oldEnd: 1, text: '' }],
    // The common prefix and suffix must not overlap
    ['aa', 'aaa', { start: 2, oldEnd: 2, text: 'a' }],
  ])('finds the change from %j to %j', (oldText, newText, expected) => {
    expect(changedTextRange(oldText, newText)).toEqual(expected);
  });

  /** Whether an offset falls between the two halves of a character outside the Basic Multilingual Plane */
  const splitsSurrogatePair = (text: string, offset: number) =>
    /[\uD800-\uDBFF]/.test(text.charAt(offset - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(offset));

  it.each([
    ['log: "😀"', 'log: "😃"'],
    ['log: "😀"', 'log: "🈀"'],
    ['log: "😀"', 'log: "😃😀"'],
    ['log: "😃😀"', 'log: "😀"'],
  ])('never splits a character made of two code units, from %j to %j', (oldText, newText) => {
    const { start, oldEnd, text } = changedTextRange(oldText, newText)!;

    expect(oldText.slice(0, start) + text + oldText.slice(oldEnd)).toBe(newText);
    expect(splitsSurrogatePair(oldText, start)).toBe(false);
    expect(splitsSurrogatePair(oldText, oldEnd)).toBe(false);
  });

  it('gives a range that turns the old text into the new one', () => {
    const oldText = '- route:\n    id: a\n';
    const newText = '- route:\n    id: b\n    from: {}\n';

    const { start, oldEnd, text } = changedTextRange(oldText, newText)!;

    expect(oldText.slice(0, start) + text + oldText.slice(oldEnd)).toBe(newText);
  });
});
