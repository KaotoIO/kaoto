import { beforeEach } from 'vitest';

import { useExplorerUiStore } from './src/store/explorer/explorer-ui.store';

// The Explorer UI store is global, and with `isolate: false` the test files of a worker share it. Every test starts
// from its initial state, whatever an earlier test left in it.
beforeEach(() => {
  useExplorerUiStore.setState(useExplorerUiStore.getInitialState(), true);
});
