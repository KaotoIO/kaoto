import { describe, expect, it } from 'vitest';

import { CATALOG_URL, resolveCatalogUrl } from './catalog-url';

describe('catalog-url', () => {
  describe('CATALOG_URL', () => {
    it('should be absolute and point to the camel-catalog/index.json', () => {
      expect(CATALOG_URL).toContain('camel-catalog/index.json');
    });
  });

  describe('resolveCatalogUrl', () => {
    it('should return CATALOG_URL when catalogUrl is empty', () => {
      expect(resolveCatalogUrl('')).toBe(CATALOG_URL);
    });

    it('should return CATALOG_URL when catalogUrl is only whitespace', () => {
      expect(resolveCatalogUrl('   ')).toBe(CATALOG_URL);
    });

    it('should return the provided catalogUrl without the surrounding whitespace', () => {
      expect(resolveCatalogUrl('  https://example.com/catalog.json ')).toBe('https://example.com/catalog.json');
    });

    it('should return the provided catalogUrl when it is a valid HTTP/HTTPS URL', () => {
      expect(resolveCatalogUrl('https://localhost:8080/index.json')).toBe('https://localhost:8080/index.json');
      expect(resolveCatalogUrl('https://example.com/catalog.json')).toBe('https://example.com/catalog.json');
    });

    it('should resolve a relative path against the base of the app, whatever the current route is', () => {
      const { origin } = window.location;
      const base = new URL(import.meta.env.BASE_URL, origin);
      window.history.pushState({}, '', '/workspace/file/a.camel.yaml');

      try {
        expect(resolveCatalogUrl('camel-catalog/index.json')).toBe(new URL('camel-catalog/index.json', base).href);
        expect(resolveCatalogUrl('/camel-catalog/index.json')).toBe(`${origin}/camel-catalog/index.json`);
      } finally {
        window.history.pushState({}, '', '/');
      }
    });

    it('should return CATALOG_URL when the provided catalogUrl has an unsafe protocol', () => {
      expect(resolveCatalogUrl('javascript:alert(1)')).toBe(CATALOG_URL);
      expect(resolveCatalogUrl('data:text/json,{}')).toBe(CATALOG_URL);
      expect(resolveCatalogUrl('file:///etc/passwd')).toBe(CATALOG_URL);
    });

    it('should return CATALOG_URL when the provided catalogUrl is malformed and throws an error', () => {
      expect(resolveCatalogUrl('http://[')).toBe(CATALOG_URL);
    });

    it('should fall back to localhost with https when window is undefined', () => {
      const originalWindow = global.window;
      // @ts-expect-error - deleting window to test the fallback branch
      delete global.window;
      try {
        expect(resolveCatalogUrl('camel-catalog/index.json')).toBe(
          new URL('camel-catalog/index.json', new URL(import.meta.env.BASE_URL, 'https://localhost')).href,
        );
      } finally {
        global.window = originalWindow;
      }
    });
  });
});
