import { randomUUID } from 'node:crypto';

import { openDB } from 'idb';

import { describeFilesStorage } from '../../test/files-storage-contract';
import { resetTestIndexedDB } from '../../test/indexed-db';
import { IndexedDbService } from '../indexed-db';
import { IndexedDbFilesStorage } from './indexed-db-files-storage';

describe('IndexedDbFilesStorage', () => {
  let dbService: IndexedDbService;
  let storage: IndexedDbFilesStorage;

  beforeEach(() => {
    resetTestIndexedDB();
    // jsdom does not provide crypto.randomUUID
    vi.stubGlobal('crypto', { randomUUID });
    dbService = new IndexedDbService();
    storage = new IndexedDbFilesStorage(dbService);
  });

  afterEach(() => {
    dbService.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describeFilesStorage('IndexedDbFilesStorage', () => storage);

  const at = (time: number) => vi.spyOn(Date, 'now').mockReturnValue(time);

  /** The stored records of the default project, read past the storage */
  const storedRecords = async () => {
    const { id } = (await dbService.getProjects())[0];
    dbService.close();
    const db = await openDB('kaoto');
    const records = (await db.getAll(`content:${id}`)) as {
      id: string;
      path: string;
      kind: string;
      createdAt: number;
      updatedAt: number;
    }[];
    db.close();
    return records;
  };

  it('keeps the files and folders in the browser storage for the next visit', async () => {
    await storage.createFile('routes/a.camel.yaml', 'content');
    dbService.close();

    dbService = new IndexedDbService();
    storage = new IndexedDbFilesStorage(dbService);

    expect(await storage.list()).toEqual([
      { kind: 'folder', path: 'routes' },
      { kind: 'file', path: 'routes/a.camel.yaml' },
    ]);
    expect(await storage.readFile('routes/a.camel.yaml')).toBe('content');
  });

  it('rejects writing a missing file without leaving an unhandled rejection', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      await expect(storage.writeFile('missing.yaml', 'x')).rejects.toThrow('The file missing.yaml does not exist');
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('removes nothing when there is no folder at the path', async () => {
    await storage.createFile('a.yaml', 'x');

    await storage.removeFolder('missing');

    expect(await storage.list()).toEqual([{ kind: 'file', path: 'a.yaml' }]);
  });

  describe('timestamps', () => {
    it('gives a file and a folder their creation time as both timestamps and a generated id', async () => {
      at(1000);
      await storage.createFile('a/b.yaml', '');

      expect(await storedRecords()).toEqual(
        expect.arrayContaining([
          { id: expect.any(String), path: 'a', kind: 'folder', createdAt: 1000, updatedAt: 1000 },
          expect.objectContaining({ path: 'a/b.yaml', kind: 'file', createdAt: 1000, updatedAt: 1000 }),
        ]),
      );
    });

    it('keeps the creation time and the id of a file and moves its update time when it changes or moves', async () => {
      at(1000);
      await storage.createFile('a.yaml', '');
      const [{ id }] = await storedRecords();
      dbService.close();
      dbService = new IndexedDbService();
      storage = new IndexedDbFilesStorage(dbService);

      at(2000);
      await storage.writeFile('a.yaml', 'x');
      at(3000);
      await storage.moveFile('a.yaml', 'b.yaml');

      expect(await storedRecords()).toEqual([
        expect.objectContaining({ id, path: 'b.yaml', createdAt: 1000, updatedAt: 3000 }),
      ]);
    });

    it('moves the update time of a moved folder and of every entry it holds, as their paths change', async () => {
      at(1000);
      await storage.createFolder('a/sub');
      await storage.createFile('a/b.yaml', '');
      await storage.createFolder('outside');
      at(2000);

      await storage.moveFolder('a', 'z');

      const times = Object.fromEntries(
        (await storedRecords()).map(({ path, createdAt, updatedAt }) => [path, [createdAt, updatedAt]]),
      );
      expect(times).toEqual({
        z: [1000, 2000],
        'z/sub': [1000, 2000],
        'z/b.yaml': [1000, 2000],
        outside: [1000, 1000],
      });
    });

    it('keeps the project creation time and moves its update time on every change', async () => {
      at(1000);
      await storage.list();
      const project = async () => (await dbService.getProjects())[0];
      const { createdAt } = await project();

      const changes: [number, () => Promise<unknown>][] = [
        [2000, () => storage.createFolder('f')],
        [3000, () => storage.createFile('a.yaml', '')],
        [4000, () => storage.writeFile('a.yaml', 'x')],
        [5000, () => storage.moveFile('a.yaml', 'b.yaml')],
        [6000, () => storage.removeFile('b.yaml')],
        [6500, () => storage.moveFolder('f', 'g')],
        [7000, () => storage.removeFolder('g')],
      ];
      for (const [time, change] of changes) {
        at(time);
        await change();
        expect(await project()).toMatchObject({ createdAt, updatedAt: time });
      }
      expect(createdAt).toBe(1000);
    });
  });
});
