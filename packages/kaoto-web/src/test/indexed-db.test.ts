import { indexedDbFilesStorage } from '../services/files/indexed-db-files-storage';
import { resetTestIndexedDB } from './indexed-db';

describe('resetTestIndexedDB', () => {
  it('gives the shared storage an empty database', async () => {
    resetTestIndexedDB();
    await indexedDbFilesStorage.createFile('a.yaml', '');

    resetTestIndexedDB();

    expect(await indexedDbFilesStorage.list()).toEqual([]);
  });
});
