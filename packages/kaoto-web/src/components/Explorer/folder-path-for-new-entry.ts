import { parentFolderOf } from '../../services/files/file-path';

/**
 * The folder a new entry goes into: the folder of the row focused last, else the open file's, else the root.
 *
 * @param newEntryTarget the folder of the row focused last, `''` after a click on the free space of the tree
 * @param openFilePath the path of the open file
 * @returns `/`-separated, empty for the root
 */
export function getFolderPathForNewEntry(newEntryTarget: string | undefined, openFilePath: string | undefined): string {
  if (newEntryTarget !== undefined) return newEntryTarget;
  return openFilePath ? parentFolderOf(openFilePath) : '';
}
