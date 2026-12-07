import { describe, expect, it } from 'vitest';

import { canTrustStoredPaths, computeSchemaFingerprint } from './schema-fingerprint';

describe('computeSchemaFingerprint()', () => {
  it('is stable for the same files', () => {
    const files = { 'a.xsd': '<a/>', 'b.xsd': '<b/>' };

    expect(computeSchemaFingerprint(files)).toBe(computeSchemaFingerprint({ ...files }));
  });

  it('ignores the order the files were attached in', () => {
    expect(computeSchemaFingerprint({ 'a.xsd': '<a/>', 'b.xsd': '<b/>' })).toBe(
      computeSchemaFingerprint({ 'b.xsd': '<b/>', 'a.xsd': '<a/>' }),
    );
  });

  it('changes when content changes', () => {
    expect(computeSchemaFingerprint({ 'a.xsd': '<a/>' })).not.toBe(computeSchemaFingerprint({ 'a.xsd': '<a />' }));
  });

  it('changes when a file is renamed', () => {
    expect(computeSchemaFingerprint({ 'a.xsd': '<a/>' })).not.toBe(computeSchemaFingerprint({ 'b.xsd': '<a/>' }));
  });

  it('separates names from content, so a shifted boundary is not the same schema', () => {
    expect(computeSchemaFingerprint({ ab: 'c' })).not.toBe(computeSchemaFingerprint({ a: 'bc' }));
  });

  it('has no fingerprint for a document without schema files', () => {
    expect(computeSchemaFingerprint({})).toBeUndefined();
    expect(computeSchemaFingerprint(undefined)).toBeUndefined();
  });
});

describe('canTrustStoredPaths()', () => {
  const files = { 'a.xsd': '<a/>' };

  it('trusts stored paths when the fingerprint matches the files', () => {
    expect(canTrustStoredPaths({ schemaFingerprint: computeSchemaFingerprint(files) }, files)).toBe(true);
  });

  it('does not trust stored paths when the fingerprint does not match', () => {
    expect(canTrustStoredPaths({ schemaFingerprint: computeSchemaFingerprint(files) }, { 'a.xsd': '<b/>' })).toBe(
      false,
    );
  });

  it('does not trust stored paths saved before fingerprints were recorded', () => {
    // "Unknown" is not "unchanged": an override can land on a neighbouring field without its path
    // failing, so a document that cannot prove its schema is the one it was saved against gets
    // verified like any other.
    expect(canTrustStoredPaths({}, files)).toBe(false);
  });
});
