/** The part of a text that changed: `oldText.slice(start, oldEnd)` became `text` */
export interface ChangedTextRange {
  /** Offset in the old text where the change starts */
  start: number;
  /** Offset in the old text where the change ends */
  oldEnd: number;
  /** The text in place of the changed part */
  text: string;
}

/**
 * The first and the second half of a character outside the Basic Multilingual Plane, as UTF-16 code units. Checked per
 * code unit on purpose: `codePointAt` would return the whole character at its first half.
 */
const HIGH_SURROGATE = /^[\uD800-\uDBFF]$/;
const LOW_SURROGATE = /^[\uDC00-\uDFFF]$/;

const isHighSurrogateAt = (text: string, index: number): boolean => HIGH_SURROGATE.test(text.charAt(index));
const isLowSurrogateAt = (text: string, index: number): boolean => LOW_SURROGATE.test(text.charAt(index));

/**
 * The smallest part of `oldText` that has to be replaced to get `newText`: what lies between their common start and
 * their common end. `undefined` when the texts are equal.
 */
export const changedTextRange = (oldText: string, newText: string): ChangedTextRange | undefined => {
  if (oldText === newText) return undefined;

  const shorterLength = Math.min(oldText.length, newText.length);
  let prefixLength = 0;
  while (prefixLength < shorterLength && oldText[prefixLength] === newText[prefixLength]) {
    prefixLength++;
  }

  // A character outside the Basic Multilingual Plane is two code units; the change may not start between them
  if (prefixLength > 0 && isHighSurrogateAt(oldText, prefixLength - 1)) prefixLength--;

  // The common end may not reach into the common start
  const maxSuffixLength = shorterLength - prefixLength;
  let suffixLength = 0;
  while (
    suffixLength < maxSuffixLength &&
    oldText[oldText.length - 1 - suffixLength] === newText[newText.length - 1 - suffixLength]
  ) {
    suffixLength++;
  }
  // Nor end between them
  if (suffixLength > 0 && isLowSurrogateAt(oldText, oldText.length - suffixLength)) suffixLength--;

  return {
    start: prefixLength,
    oldEnd: oldText.length - suffixLength,
    text: newText.slice(prefixLength, newText.length - suffixLength),
  };
};
