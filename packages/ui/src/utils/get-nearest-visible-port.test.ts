import { getNearestVisiblePort, NearestVisiblePortOptions } from './get-nearest-visible-port';

describe('getNearestVisiblePort', () => {
  it('should return the exact port if it exists', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:customer://customer/address/zipcode': [100, 200] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://customer/address/zipcode'],
      expansionState: {},
      documentRowPaths: ['SOURCE_BODY:customer://customer/address/zipcode'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address/zipcode', options);

    expect(result).toEqual({ connectionTarget: 'node', position: [100, 200] });
  });

  it('should return parent port when child is collapsed', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:customer://customer/address': [150, 250] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://customer/address'],
      expansionState: {
        'SOURCE_BODY:customer://customer/address': false,
      },
      documentRowPaths: ['SOURCE_BODY:customer://customer/address', 'SOURCE_BODY:customer://customer/address/zipcode'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address/zipcode', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [150, 250] });
  });

  it('should walk up multiple levels to find visible ancestor', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:customer://customer': [80, 180] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://customer'],
      expansionState: {
        'SOURCE_BODY:customer://customer': false,
      },
      documentRowPaths: ['SOURCE_BODY:customer://customer', 'SOURCE_BODY:customer://customer/address/zipcode'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address/zipcode', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [80, 180] });
  });

  it('should return document root port when all ancestors are collapsed', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:customer://': [50, 150] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://'],
      expansionState: {
        'SOURCE_BODY:customer://': false,
      },
      documentRowPaths: ['SOURCE_BODY:customer://', 'SOURCE_BODY:customer://customer/address/zipcode'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address/zipcode', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [50, 150] });
  });

  it('should return edge bottom when no visible ancestor exists', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:other://other/field': [100, 200] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:other://other/field'],
      expansionState: {},
      documentRowPaths: ['SOURCE_BODY:customer://customer/address/zipcode'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address/zipcode', options);

    expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
  });

  it('should work with target nodes', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'TARGET:shipment://shipment/address': [200, 300] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['TARGET:shipment://shipment/address'],
      expansionState: {
        'TARGET:shipment://shipment/address': false,
      },
      documentRowPaths: ['TARGET:shipment://shipment/address', 'TARGET:shipment://shipment/address/zipcode'],
    };

    const result = getNearestVisiblePort('TARGET:shipment://shipment/address/zipcode', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [200, 300] });
  });

  it('should work with parameter nodes', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_PARAM:param1://data': [120, 220] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_PARAM:param1://data'],
      expansionState: {
        'SOURCE_PARAM:param1://data': false,
      },
      documentRowPaths: ['SOURCE_PARAM:param1://data', 'SOURCE_PARAM:param1://data/nested/field'],
    };

    const result = getNearestVisiblePort('SOURCE_PARAM:param1://data/nested/field', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [120, 220] });
  });

  it('should return edge when a primitive parameter port is scrolled out of view', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: {},
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: [],
      expansionState: {},
      documentRowPaths: [],
    };

    const result = getNearestVisiblePort('param:p://', options);

    expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
  });

  it('should return node when a primitive parameter port is visible', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'param:p://': [120, 220] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['param:p://'],
      expansionState: {},
      documentRowPaths: [],
    };

    const result = getNearestVisiblePort('param:p://', options);

    expect(result).toEqual({ connectionTarget: 'node', position: [120, 220] });
  });

  it('should prefer closer ancestors over distant ones', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: {
          'SOURCE_BODY:customer://customer': [80, 180],
          'SOURCE_BODY:customer://customer/address': [150, 250],
        },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://customer', 'SOURCE_BODY:customer://customer/address'],
      expansionState: {
        'SOURCE_BODY:customer://customer/address': false,
      },
      documentRowPaths: [
        'SOURCE_BODY:customer://customer',
        'SOURCE_BODY:customer://customer/address',
        'SOURCE_BODY:customer://customer/address/zipcode',
      ],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address/zipcode', options);

    // Should return the closer parent (address), not the more distant one (customer)
    expect(result).toEqual({ connectionTarget: 'parent', position: [150, 250] });
  });

  it('should handle empty path segments', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:doc://': [50, 150] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:doc://'],
      expansionState: {},
      documentRowPaths: ['SOURCE_BODY:doc://'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:doc://', options);

    expect(result).toEqual({ connectionTarget: 'node', position: [50, 150] });
  });

  it('should handle single-level paths', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:customer://': [50, 150] },
        edges: { top: [0, 0], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://'],
      expansionState: {
        'SOURCE_BODY:customer://': false,
      },
      documentRowPaths: ['SOURCE_BODY:customer://', 'SOURCE_BODY:customer://customer'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [50, 150] });
  });

  it('should return [0, 0] when edge ports are not registered', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: { nodes: {}, edges: {} },
      nodesConnectionPortsArray: [],
      expansionState: {},
      documentRowPaths: [],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/field', options);

    expect(result).toEqual({ connectionTarget: 'edge', position: [0, 0] });
  });

  it('should return edge top when node is scrolled above the visible area', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: {
        nodes: { 'SOURCE_BODY:customer://customer/phone': [100, 300] },
        edges: { top: [0, 50], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: ['SOURCE_BODY:customer://customer/phone'],
      expansionState: {},
      documentRowPaths: ['SOURCE_BODY:customer://customer/address', 'SOURCE_BODY:customer://customer/phone'],
    };

    const result = getNearestVisiblePort('SOURCE_BODY:customer://customer/address', options);

    expect(result).toEqual({ connectionTarget: 'edge', position: [0, 50] });
  });

  describe('path that is not a rendered row', () => {
    const prefix = 'SOURCE_BODY:customer://customer';
    const buildOptions = (documentRowPaths: string[]): NearestVisiblePortOptions => ({
      nodesConnectionPorts: {
        nodes: { [`${prefix}/phone`]: [100, 300] },
        edges: { top: [0, 50], bottom: [0, 500] },
      },
      nodesConnectionPortsArray: [`${prefix}/phone`],
      expansionState: {},
      documentRowPaths,
    });

    it('should return edge top when the closest rendered ancestor is above the visible area', () => {
      const options = buildOptions([`${prefix}/header`, `${prefix}/phone`]);

      const result = getNearestVisiblePort(`${prefix}/header/orderId`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 50] });
    });

    it('should return edge top for a deeply nested path below an ancestor above the visible area', () => {
      const options = buildOptions([`${prefix}/header`, `${prefix}/phone`]);

      const result = getNearestVisiblePort(`${prefix}/header/details/deep/leaf`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 50] });
    });

    it('should return edge bottom when the closest rendered ancestor is below the visible area', () => {
      const options = buildOptions([`${prefix}/phone`, `${prefix}/footer`]);

      const result = getNearestVisiblePort(`${prefix}/footer/note`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
    });

    it('should return edge bottom for a descendant of the first visible path', () => {
      const options = {
        ...buildOptions([`${prefix}/header`, `${prefix}/phone`]),
        expansionState: { [`${prefix}/phone`]: true },
      };

      const result = getNearestVisiblePort(`${prefix}/phone/extension`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
    });

    it('should return edge top for a rendered ancestor of a first visible path below it', () => {
      const options: NearestVisiblePortOptions = {
        nodesConnectionPorts: {
          nodes: { [`${prefix}/body/deep/leaf`]: [100, 300] },
          edges: { top: [0, 50], bottom: [0, 500] },
        },
        nodesConnectionPortsArray: [`${prefix}/body/deep/leaf`],
        expansionState: {},
        documentRowPaths: [`${prefix}/body`, `${prefix}/body/deep`, `${prefix}/body/deep/leaf`],
      };

      const result = getNearestVisiblePort(`${prefix}/body/deep`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 50] });
    });

    it('should tell rendered siblings apart by their row order', () => {
      const options: NearestVisiblePortOptions = {
        nodesConnectionPorts: {
          nodes: { [`${prefix}/x/b`]: [100, 300] },
          edges: { top: [0, 50], bottom: [0, 500] },
        },
        nodesConnectionPortsArray: [`${prefix}/x/b`],
        expansionState: {},
        documentRowPaths: [`${prefix}/x`, `${prefix}/x/a`, `${prefix}/x/b`, `${prefix}/x/c`],
      };

      expect(getNearestVisiblePort(`${prefix}/x/a`, options)).toEqual({ connectionTarget: 'edge', position: [0, 50] });
      expect(getNearestVisiblePort(`${prefix}/x/c`, options)).toEqual({ connectionTarget: 'edge', position: [0, 500] });
    });

    it('should return edge top when the first visible path is not a rendered row itself', () => {
      const options: NearestVisiblePortOptions = {
        nodesConnectionPorts: {
          nodes: { [`${prefix}/body/deep/leaf`]: [100, 300] },
          edges: { top: [0, 50], bottom: [0, 500] },
        },
        nodesConnectionPortsArray: [`${prefix}/body/deep/leaf`],
        expansionState: {},
        documentRowPaths: [`${prefix}/header`, `${prefix}/body`],
      };

      const result = getNearestVisiblePort(`${prefix}/header/orderId`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 50] });
    });

    it('should return edge top for the ancestor row of a first visible path that has no row', () => {
      const options: NearestVisiblePortOptions = {
        nodesConnectionPorts: {
          nodes: { [`${prefix}/body/deep/leaf`]: [100, 300] },
          edges: { top: [0, 50], bottom: [0, 500] },
        },
        nodesConnectionPortsArray: [`${prefix}/body/deep/leaf`],
        expansionState: { [`${prefix}/body`]: true },
        documentRowPaths: [`${prefix}/header`, `${prefix}/body`],
      };

      const result = getNearestVisiblePort(`${prefix}/body`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 50] });
    });

    it('should return edge bottom for a header-only document whose rows are not published yet', () => {
      const options: NearestVisiblePortOptions = {
        nodesConnectionPorts: { nodes: {}, edges: { top: [0, 50], bottom: [0, 500] } },
        nodesConnectionPortsArray: [],
        expansionState: {},
        documentRowPaths: [],
      };

      const result = getNearestVisiblePort(`${prefix}/header`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
    });

    it('should return edge bottom for a path with no rendered ancestor while rows are in view', () => {
      const options = buildOptions([`${prefix}/phone`]);

      const result = getNearestVisiblePort('SOURCE_BODY:other://other/field', options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
    });

    it('should return edge bottom when no ancestor is a rendered row', () => {
      const options = buildOptions([`${prefix}/header`, `${prefix}/phone`]);

      const result = getNearestVisiblePort(`${prefix}/unknown/leaf`, options);

      expect(result).toEqual({ connectionTarget: 'edge', position: [0, 500] });
    });
  });

  it('should fall back to sectionAnchorPort for variable when section is hidden (edge markers absent)', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: { nodes: {}, edges: {} },
      nodesConnectionPortsArray: [],
      expansionState: {},
      documentRowPaths: [],
      sectionAnchorPort: [120, 50],
    };

    const result = getNearestVisiblePort('Var:_variables://var1', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [120, 50] });
  });

  it('should fall back to sectionAnchorPort when document connection ports / edge markers are missing', () => {
    const options: NearestVisiblePortOptions = {
      nodesConnectionPorts: { nodes: {}, edges: {} },
      nodesConnectionPortsArray: [],
      expansionState: {},
      documentRowPaths: [],
      sectionAnchorPort: [130, 80],
    };

    const result = getNearestVisiblePort('SOURCE_PARAM:param1://data/nested/field', options);

    expect(result).toEqual({ connectionTarget: 'parent', position: [130, 80] });
  });
});
