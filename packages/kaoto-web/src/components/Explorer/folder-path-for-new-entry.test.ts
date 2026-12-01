import { getFolderPathForNewEntry } from './folder-path-for-new-entry';

describe('getFolderPathForNewEntry', () => {
  it.each([
    ['the root after a click on the free space, also with an open file', '', 'routes/orders/a.camel.yaml', ''],
    ['the folder of the row focused last', 'routes/orders', 'routes/b.camel.yaml', 'routes/orders'],
    ['the folder of the open file when nothing was focused', undefined, 'routes/b.camel.yaml', 'routes'],
    ['the root for an open file at the root', undefined, 'root.camel.yaml', ''],
    ['the root when nothing was focused and no file is open', undefined, undefined, ''],
  ])('takes %s', (_, newEntryTarget, openFilePath, folderPath) => {
    expect(getFolderPathForNewEntry(newEntryTarget, openFilePath)).toBe(folderPath);
  });
});
