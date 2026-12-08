import { XPathOutputKind } from '../../models/datamapper/xpath';
import { XPathOutputKindService } from './xpath-output-kind.service';

describe('XPathOutputKindService', () => {
  describe('getOutputKind()', () => {
    it.each([
      ['@*'],
      ['attribute::*'],
      ['@node()'],
      ['@OrderId'],
      ['/ns0:ShipOrder/@*[. != ""]'],
      ['/ns0:ShipOrder/(@a | @b)'],
      ['if (c) then @OrderId else ()'],
      ['@a intersect b'],
      ['/ns0:ShipOrder/@*/.'],
      ['@a treat as attribute()'],
      ['namespace::*'],
      ['/ns0:ShipOrder/namespace::p'],
      ['@_id'],
      ['@a/(.)'],
    ])('should classify %s as writing attributes only', (expression) => {
      expect(XPathOutputKindService.getOutputKind(expression)).toBe(XPathOutputKind.ATTRIBUTES);
    });

    it.each([
      ['src/@* | src/node()'],
      ['@OrderId | ns0:OrderPerson'],
      ['/ns0:ShipOrder/(@OrderId | ns0:OrderPerson)'],
      ['(@a, b)'],
      ['if (c) then @a else b'],
      ['@OrderId | $v'],
      ["@*, 'text'"],
      ['if (c) then some $x in X satisfies $x else @a'],
      ['@a, for $x in X return $x'],
      ['namespace::* | node()'],
    ])('should classify %s as writing attributes and children', (expression) => {
      expect(XPathOutputKindService.getOutputKind(expression)).toBe(XPathOutputKind.ATTRIBUTES_AND_CHILDREN);
    });

    it.each([
      ['@OrderId/..'],
      ["Item[@type = 'a']"],
      ['string(@OrderId)'],
      ['node()'],
      ['$v'],
      ['current-group()'],
      ['/'],
      ['/ns0:ShipOrder/ns0:OrderPerson'],
      ['-@a'],
      ['+@a'],
      ['@a cast as xs:string'],
      ['@a castable as xs:string'],
      ['@a instance of attribute()'],
      ['@a to 7'],
      ['@a castable as xs:integer and @b'],
      ['@b or @a castable as xs:integer'],
      ['@a idiv 2 | @b'],
      ['@a << @b'],
      ['@a >> @b | @c'],
      ['@a is @b'],
      ['some $x in @* satisfies $x'],
      ['every $x in @* satisfies $x'],
      ['.'],
      ['/ns0:ShipOrder/('],
    ])('should classify %s as writing children', (expression) => {
      expect(XPathOutputKindService.getOutputKind(expression)).toBe(XPathOutputKind.CHILDREN);
    });

    it.each([['()'], ['if (c) then () else ()'], ['/ns0:ShipOrder/()']])(
      'should classify %s as writing nothing',
      (expression) => {
        expect(XPathOutputKindService.getOutputKind(expression)).toBe(XPathOutputKind.EMPTY);
      },
    );

    it('should read a for expression as children even when it returns attributes, a known gap', () => {
      expect(XPathOutputKindService.getOutputKind('for $a in @* return $a')).toBe(XPathOutputKind.CHILDREN);
    });

    it.each<[string, XPathOutputKind, XPathOutputKind]>([
      ['.', XPathOutputKind.ATTRIBUTES, XPathOutputKind.ATTRIBUTES],
      ['self::node()', XPathOutputKind.ATTRIBUTES, XPathOutputKind.ATTRIBUTES],
      ['.', XPathOutputKind.CHILDREN, XPathOutputKind.CHILDREN],
    ])('should resolve the context item of %s through a callback giving %s', (expression, contextKind, expected) => {
      expect(XPathOutputKindService.getOutputKind(expression, () => contextKind)).toBe(expected);
    });
  });

  describe('combineOutputKinds()', () => {
    const { EMPTY, CHILDREN, ATTRIBUTES, ATTRIBUTES_AND_CHILDREN } = XPathOutputKind;

    it.each<[XPathOutputKind, XPathOutputKind, XPathOutputKind]>([
      [EMPTY, EMPTY, EMPTY],
      [EMPTY, CHILDREN, CHILDREN],
      [EMPTY, ATTRIBUTES, ATTRIBUTES],
      [EMPTY, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
      [CHILDREN, CHILDREN, CHILDREN],
      [CHILDREN, ATTRIBUTES, ATTRIBUTES_AND_CHILDREN],
      [CHILDREN, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
      [ATTRIBUTES, ATTRIBUTES, ATTRIBUTES],
      [ATTRIBUTES, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
      [ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN, ATTRIBUTES_AND_CHILDREN],
    ])('should combine %s and %s into %s, in either order', (left, right, expected) => {
      expect(XPathOutputKindService.combineOutputKinds([left, right])).toBe(expected);
      expect(XPathOutputKindService.combineOutputKinds([right, left])).toBe(expected);
    });

    it.each<XPathOutputKind>([EMPTY, CHILDREN, ATTRIBUTES, ATTRIBUTES_AND_CHILDREN])(
      'should keep a lone %s',
      (kind) => {
        expect(XPathOutputKindService.combineOutputKinds([kind])).toBe(kind);
      },
    );

    it('should give EMPTY for no parts', () => {
      expect(XPathOutputKindService.combineOutputKinds([])).toBe(EMPTY);
    });
  });
});
