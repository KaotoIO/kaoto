import { MaxOccursType } from '../../xml-schema-ts/constants';
import type { IField } from './document';

/**
 * A pair of occurrence bounds, `minOccurs` and `maxOccurs`. It is a plain bound pair, not an occurrence badge.
 *
 * It reads only the two plain properties, so object-literal and spread copies of an {@link IField} give the same
 * answer as the original field. No property is added to `IField`, because prototype getters do not survive such
 * copies.
 */
export class Occurrence {
  constructor(
    readonly minOccurs: number,
    readonly maxOccurs: MaxOccursType,
  ) {}

  /**
   * `true` when `maxOccurs` is `'unbounded'` or a number above 1. This covers the `Number.MAX_SAFE_INTEGER`
   * the JSON Schema model assigns to array items. A `maxOccurs` of `0` or `NaN` is not a collection.
   *
   * Applied to a field, it reads the bounds the field declares, so it answers "does this wrapper or element
   * repeat". Whether a tree row repeats is {@link FieldCardinality.isRepeating}.
   * @param value - A field, or any object carrying a `maxOccurs`
   * @returns whether that `maxOccurs` makes it a collection
   */
  static isCollection(value: Pick<IField, 'maxOccurs'>): boolean {
    return value.maxOccurs === 'unbounded' || Number(value.maxOccurs) > 1;
  }

  /**
   * Instance form of {@link Occurrence.isCollection}, applied to this pair's `maxOccurs`.
   */
  get isCollection(): boolean {
    return Occurrence.isCollection(this);
  }
}

/**
 * The occurrence category a field row's marker shows. It is a category, not a bound: the field popover shows the
 * exact bounds.
 */
export enum FieldCardinalityType {
  /** Required and single: no marker. */
  Required = 'required',
  /** Optional and single: the `Opt` marker. */
  Optional = 'optional',
  /** Optional and repeating: the `0+` marker. */
  Repeat0 = 'repeat0',
  /** Required and repeating: the `1+` marker. */
  Repeat1 = 'repeat1',
}

/**
 * The cardinality of one field as two separate occurrences and a target minimum, so every reader names which one
 * it means.
 *
 * - `own` is the field's own bounds. For a substitution group member these are the bounds of the particle that
 *   references the head, since every member is counted against that particle.
 * - `effective` is how often the field can occur in its nearest real ancestor element: the bounds multiplied
 *   along the choice, sequence and abstract wrappers in between, with a minimum of 0 through a choice or
 *   substitution group with two or more alternatives.
 * - `targetMinOccurs` is the minimum number of occurrences when the field is written, whichever document side
 *   the field is on: the product of the own `minOccurs` of the field and of its wrapper ancestors up to the
 *   nearest real element or the document. An abstract wrapper is counted once, and a choice with two or more
 *   alternatives does not force 0, because the alternative that is selected is the one the XSLT writes. Each
 *   member of a `minOccurs="0"` sequence alternative gets 0 on its own, so the members can be guarded
 *   separately.
 *
 * Keeping the values apart lets the popover show `own` and `effective`, while the collection icon and the
 * collection-gated mapping actions read only the effective one. The optional guard and the occurrence marker both
 * read the minimum of their document side through {@link FieldCardinality.getMinOccurs}. Instances are built by
 * `DocumentService.getCardinality`.
 */
export class FieldCardinality {
  constructor(
    readonly own: Occurrence,
    readonly effective: Occurrence,
    readonly targetMinOccurs: number,
  ) {}

  /**
   * `true` when the row repeats: the effective occurrence is a collection. This is the answer the collection
   * icon, the collection-gated mapping actions and the automatic `for-each` read.
   */
  get isRepeating(): boolean {
    return this.effective.isCollection;
  }

  /**
   * The minimum number of occurrences on one document side, the "may be absent" minimum. The source side reads the
   * effective minimum, which is 0 through a choice or substitution group with two or more alternatives, because
   * another alternative may be present instead. The target side reads `targetMinOccurs`, because the selected
   * alternative is the one that is written. The optional guard (`WrapperAutoDetectionService.isOptionalSourcePath`
   * and `isOptionalTarget`) and {@link FieldCardinality.getType} read this value.
   * @param isSource - `true` for a source document field, `false` for a target body field
   * @returns the minimum for that side
   */
  getMinOccurs(isSource: boolean): number {
    return isSource ? this.effective.minOccurs : this.targetMinOccurs;
  }

  /**
   * The occurrence category of the field on one document side, which the field row's marker shows. The repeat half
   * is {@link FieldCardinality.isRepeating} and the optional half is {@link FieldCardinality.getMinOccurs}, so on the
   * target a row below a choice or substitution group with two or more alternatives can read as required beside an
   * effective minimum of 0. An undefined or `NaN` minimum is never 0, so such a field is never `Optional` or `Repeat0`.
   * @param isSource - `true` for a source document field, `false` for a target body field
   * @returns the occurrence category for that side
   */
  getType(isSource: boolean): FieldCardinalityType {
    const isOptional = this.getMinOccurs(isSource) === 0;
    if (this.isRepeating) return isOptional ? FieldCardinalityType.Repeat0 : FieldCardinalityType.Repeat1;
    return isOptional ? FieldCardinalityType.Optional : FieldCardinalityType.Required;
  }
}
