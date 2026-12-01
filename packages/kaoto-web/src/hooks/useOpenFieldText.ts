import { useExplorerUiStore } from '../store/explorer/explorer-ui.store';

/**
 * The text of the open name field of the Explorer and its setter, as `NameField` takes them. The text lives in the
 * Explorer UI store, so that a field mounted again shows what was typed.
 */
export const useOpenFieldText = (): { text: string | undefined; onTextChange: (text: string) => void } => ({
  text: useExplorerUiStore((state) => state.fieldText),
  onTextChange: useExplorerUiStore((state) => state.setFieldText),
});
