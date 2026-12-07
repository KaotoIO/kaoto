import { renderHook } from '@testing-library/react';

import { FlattenedNode } from '../models/datamapper/document-tree';
import { useDocumentTreeStore } from '../store/document-tree.store';
import { usePublishDocumentRowPaths } from './usePublishDocumentRowPaths.hook';

const rows = (...paths: string[]) => paths.map((path, index) => ({ path, index, depth: 0 }) as FlattenedNode);

describe('usePublishDocumentRowPaths', () => {
  beforeEach(() => {
    useDocumentTreeStore.setState({ documentRowPaths: {} });
  });

  it('should publish the row paths in display order', () => {
    renderHook(() => {
      usePublishDocumentRowPaths('doc', rows('a', 'a/b', 'c'));
    });

    expect(useDocumentTreeStore.getState().documentRowPaths.doc).toEqual(['a', 'a/b', 'c']);
  });

  it('should publish again when the rows change', () => {
    const { rerender } = renderHook(
      ({ nodes }) => {
        usePublishDocumentRowPaths('doc', nodes);
      },
      {
        initialProps: { nodes: rows('a') },
      },
    );

    rerender({ nodes: rows('a', 'a/b') });

    expect(useDocumentTreeStore.getState().documentRowPaths.doc).toEqual(['a', 'a/b']);
  });
});
