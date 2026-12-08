import { XPathService } from './xpath.service';

describe('XPathService / JSON', () => {
  describe('parse()', () => {
    it('should parse JSON representation', () => {
      let result = XPathService.parse("$Account-x/fn:map/fn:string[@key='AccountId']");
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();

      result = XPathService.parse(
        "upper-case(concat('ORD-', $Account-x/fn:map/fn:string[@key='AccountId'], '-', $OrderSequence))",
      );
      expect(result.lexErrors).toHaveLength(0);
      expect(result.parseErrors).toHaveLength(0);
      expect(result.cst).toBeDefined();
      expect(result.exprNode).toBeDefined();
    });
  });

  describe('validate()', () => {
    it('should validate JSON representation', () => {
      let result = XPathService.validate("$Account-x/fn:map/fn:string[@key='AccountId']");
      expect(result.hasErrors()).toBeFalsy();
      expect(result.hasWarnings()).toBeFalsy();

      result = XPathService.validate(
        "upper-case(concat('ORD-', $Account-x/fn:map/fn:string[@key='AccountId'], '-', $OrderSequence))",
      );
      expect(result.hasErrors()).toBeFalsy();
      expect(result.hasWarnings()).toBeFalsy();
    });
  });
});
