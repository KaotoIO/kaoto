import { describe, expect, it } from 'vitest';

import { DocumentService } from '../../services/document/document.service';
import { TestUtil } from '../../stubs/datamapper/data-mapper';
import { MaxOccursType } from '../../xml-schema-ts/constants';
import { IField } from './document';
import { FieldCardinality, FieldCardinalityType, Occurrence } from './field-cardinality';

describe('Occurrence', () => {
  it('should keep the minOccurs and maxOccurs it is given', () => {
    const occurrence = new Occurrence(0, 'unbounded');

    expect(occurrence.minOccurs).toBe(0);
    expect(occurrence.maxOccurs).toBe('unbounded');
  });

  describe('isCollection', () => {
    it.each<[MaxOccursType, boolean]>([
      [1, false],
      [0, false],
      [Number.NaN, false],
      [2, true],
      ['unbounded', true],
      [5, true],
      [Number.MAX_SAFE_INTEGER, true],
    ])('should return for maxOccurs %s: %s', (maxOccurs, expected) => {
      expect(Occurrence.isCollection({ maxOccurs })).toBe(expected);
      expect(new Occurrence(1, maxOccurs).isCollection).toBe(expected);
    });

    it('should not treat a field with minOccurs 0 and maxOccurs 0 as a collection', () => {
      expect(Occurrence.isCollection({ maxOccurs: 0 })).toBe(false);
      expect(new Occurrence(0, 0).isCollection).toBe(false);
    });

    it('should give the same answer for a spread copy of a parsed field as for the field itself', () => {
      const shipOrder = TestUtil.createSourceOrderDoc().fields[0];
      const found = shipOrder.fields.find((field) => field.name === 'Item');
      expect(found).toBeDefined();
      const item = found as IField;
      const copy = { ...item } as IField;

      expect(Object.getPrototypeOf(copy)).not.toBe(Object.getPrototypeOf(item));
      expect(Occurrence.isCollection(item)).toBe(true);
      expect(Occurrence.isCollection(copy)).toBe(true);
      expect(DocumentService.getCardinality(copy)).toEqual(DocumentService.getCardinality(item));
    });
  });
});

describe('FieldCardinality', () => {
  it('should keep the own and effective occurrence it is given', () => {
    const own = new Occurrence(1, 5);
    const effective = new Occurrence(0, 15);
    const cardinality = new FieldCardinality(own, effective, 1);

    expect(cardinality.own).toBe(own);
    expect(cardinality.effective).toBe(effective);
  });

  it('should keep the target minimum independently of the own and effective occurrence', () => {
    const own = new Occurrence(1, 5);
    const effective = new Occurrence(0, 15);

    expect(new FieldCardinality(own, effective, 1).targetMinOccurs).toBe(1);
    expect(new FieldCardinality(own, effective, 0).targetMinOccurs).toBe(0);
    expect(new FieldCardinality(own, effective, 4).targetMinOccurs).toBe(4);
  });

  describe('isRepeating', () => {
    it('should read the effective occurrence, not the own one', () => {
      expect(new FieldCardinality(new Occurrence(1, 1), new Occurrence(0, 'unbounded'), 1).isRepeating).toBe(true);
      expect(new FieldCardinality(new Occurrence(2, 2), new Occurrence(4, 12), 4).isRepeating).toBe(true);
    });

    it('should be false for a single field', () => {
      const single = new Occurrence(1, 1);
      expect(new FieldCardinality(single, single, 1).isRepeating).toBe(false);
    });
  });

  describe('getMinOccurs', () => {
    const cardinality = new FieldCardinality(new Occurrence(1, 1), new Occurrence(0, 1), 1);

    it.each([
      [true, 0],
      [false, 1],
    ])('should return for isSource %s the minimum %s', (isSource, expected) => {
      expect(cardinality.getMinOccurs(isSource)).toBe(expected);
    });
  });

  describe('getType', () => {
    it.each<[string, FieldCardinalityType, FieldCardinalityType, Occurrence, number]>([
      ['required single', FieldCardinalityType.Required, FieldCardinalityType.Required, new Occurrence(1, 1), 1],
      ['optional single', FieldCardinalityType.Optional, FieldCardinalityType.Optional, new Occurrence(0, 1), 0],
      [
        'optional unbounded',
        FieldCardinalityType.Repeat0,
        FieldCardinalityType.Repeat0,
        new Occurrence(0, 'unbounded'),
        0,
      ],
      [
        'required unbounded',
        FieldCardinalityType.Repeat1,
        FieldCardinalityType.Repeat1,
        new Occurrence(1, 'unbounded'),
        1,
      ],
      ['optional numeric bound', FieldCardinalityType.Repeat0, FieldCardinalityType.Repeat0, new Occurrence(0, 2), 0],
      ['required numeric bound', FieldCardinalityType.Repeat1, FieldCardinalityType.Repeat1, new Occurrence(1, 3), 1],
      [
        'JSON array item',
        FieldCardinalityType.Repeat0,
        FieldCardinalityType.Repeat0,
        new Occurrence(0, Number.MAX_SAFE_INTEGER),
        0,
      ],
      [
        'repeating member of a choice with alternatives',
        FieldCardinalityType.Repeat0,
        FieldCardinalityType.Repeat1,
        new Occurrence(0, 'unbounded'),
        1,
      ],
      [
        'single member of a choice with alternatives',
        FieldCardinalityType.Optional,
        FieldCardinalityType.Required,
        new Occurrence(0, 1),
        1,
      ],
    ])(
      'should return for a %s the source type %s and the target type %s',
      (_label, source, target, effective, targetMin) => {
        const cardinality = new FieldCardinality(new Occurrence(1, effective.maxOccurs), effective, targetMin);

        expect(cardinality.getType(true)).toBe(source);
        expect(cardinality.getType(false)).toBe(target);
      },
    );

    it('should never return an optional type for a NaN minimum', () => {
      const cardinality = new FieldCardinality(
        new Occurrence(Number.NaN, 'unbounded'),
        new Occurrence(Number.NaN, 'unbounded'),
        Number.NaN,
      );

      expect(cardinality.getType(true)).toBe(FieldCardinalityType.Repeat1);
      expect(cardinality.getType(false)).toBe(FieldCardinalityType.Repeat1);
    });
  });
});
