/**
 * Fingerprint of the schema files a document's persisted overrides were last resolved against.
 *
 * Overrides are addressed by `schemaPath`, a positional string. When the schema changes, a stored
 * path can stop resolving — or, worse, keep resolving and land on a different field. Neither is
 * detectable from the path alone. The fingerprint tells {@link DocumentUtilService.processOverrides}
 * which of the two regimes it is in: an unchanged schema means an exact path match is provably still
 * the field it was, so overrides are applied as-is; a changed schema means every match has to be
 * re-verified before it is trusted.
 *
 * The hash is deliberately coarse — reformatting a schema changes it even though no field moved.
 * That errs towards the careful path, which costs a verification pass and nothing else.
 */

/**
 * Computes a stable fingerprint over schema file names and contents.
 *
 * Key order does not affect the result, so a document whose files were attached in a different
 * order still fingerprints the same. Uses cyrb53: a 53-bit, dependency-free, non-cryptographic
 * hash. Collisions only risk missing a schema change, never a false one.
 *
 * @param definitionFiles - Map of schema file path to file content
 * @returns A short base36 fingerprint, or `undefined` when there are no files to fingerprint
 */
export function computeSchemaFingerprint(definitionFiles: Record<string, string> | undefined): string | undefined {
  if (!definitionFiles) return undefined;
  // Ordered by code point rather than `localeCompare`: a fingerprint is compared against one
  // another machine wrote, so the order has to be the same everywhere, and collation is not.
  const fileNames = Object.keys(definitionFiles).sort((left, right) => (left < right ? -1 : Number(left > right)));
  if (fileNames.length === 0) return undefined;

  // Separators keep `{ 'a': 'bc' }` and `{ 'ab': 'c' }` from hashing alike.
  const joined = fileNames.map((fileName) => `${fileName}\u0000${definitionFiles[fileName]}`).join('\u0001');
  return computeStringFingerprint(joined);
}

/**
 * Condenses a string into a short, stable token.
 *
 * cyrb53: 53-bit, dependency-free, non-cryptographic, and identical on every machine. Used
 * wherever a comparison needs a bounded stand-in for content that would be unwieldy to store in
 * full — schema files here, wrapper member signatures in {@link SchemaPathService.describeMember}.
 */
export function computeStringFingerprint(value: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i++) {
    const char = value.codePointAt(i)!;
    h1 = Math.imul(h1 ^ char, 2654435761);
    h2 = Math.imul(h2 ^ char, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Whether a stored `schemaPath` can be taken at face value: the schema is known to be the one the
 * overrides were resolved against, so a path that resolves still names the field it was saved for.
 *
 * Only a matching fingerprint earns that. A definition carrying none was saved before fingerprints
 * were recorded, which is not evidence of sameness — and treating "unknown" as "unchanged" would
 * leave exactly the hole this is here to close, because an override can land on a neighbouring
 * field without the path failing. Those documents are therefore verified like any other, and pay
 * for it only once: the next save records a fingerprint and they take the trusted path forever
 * after.
 *
 * @param definition - The definition whose overrides are about to be restored
 * @param definitionFiles - The schema files the document is being built from now
 */
export function canTrustStoredPaths(
  definition: { schemaFingerprint?: string },
  definitionFiles: Record<string, string> | undefined,
): boolean {
  if (!definition.schemaFingerprint) return false;
  return definition.schemaFingerprint === computeSchemaFingerprint(definitionFiles);
}
