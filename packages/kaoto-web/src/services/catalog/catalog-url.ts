/** The catalog bundled with the app. Absolute, so that it also resolves on nested routes such as `/workspace/file/*` */
export const CATALOG_URL = `${import.meta.env.BASE_URL}camel-catalog/index.json`;

/**
 * The catalog to load for a saved catalog URL. An empty URL means the bundled catalog, as it does in the settings of
 * the editor, so that the field stays empty until someone points it somewhere else.
 * Handles security issues by restricting protocols to HTTP/HTTPS or relative URLs.
 * A relative URL is resolved against the base of the app, so that it names the same catalog on every route.
 */
export const resolveCatalogUrl = (catalogUrl: string): string => {
  const trimmedUrl = catalogUrl.trim();
  if (!trimmedUrl) {
    return CATALOG_URL;
  }
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost';
    const parsed = new URL(trimmedUrl, new URL(import.meta.env.BASE_URL, origin));
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Ignored
  }
  return CATALOG_URL;
};
