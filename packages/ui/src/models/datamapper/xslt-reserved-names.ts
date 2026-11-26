/**
 * Names the Camel XSLT component always sets as stylesheet parameters itself
 * (`XsltBuilder.configureTransformer`), after the exchange properties, message headers and variables,
 * so a DataMapper parameter with one of these names never receives its own value.
 */
export const XSLT_COMPONENT_RESERVED_PARAMETERS: ReadonlySet<string> = new Set(['exchange', 'in', 'out']);

/**
 * Suffix of the global variable the stylesheet declares for each JSON parameter `<p>`: `<p>-x` holds the
 * parameter converted with `json-to-xml()`. A parameter or variable with this suffix would declare the name twice.
 */
export const FROM_JSON_SOURCE_SUFFIX = '-x';

/**
 * Name of the global variable that holds the XML built for a JSON target before `xml-to-json()` serializes it.
 * A parameter or variable with this name would declare the name twice.
 */
export const TO_JSON_TARGET_VARIABLE = 'mapped-xml';
