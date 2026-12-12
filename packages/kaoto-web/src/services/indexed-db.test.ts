import { randomUUID } from 'node:crypto';

import { openDB } from 'idb';

import { resetTestIndexedDB } from '../test/indexed-db';
import { IndexedDbService, observeCompletion } from './indexed-db';

describe('IndexedDbService', () => {
  let dbService: IndexedDbService;

  beforeEach(() => {
    resetTestIndexedDB();
    vi.stubGlobal('crypto', { randomUUID });
    dbService = new IndexedDbService();
  });

  afterEach(() => {
    dbService.close();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const at = (time: number) => vi.spyOn(Date, 'now').mockReturnValue(time);

  const storeNames = async () => {
    const db = await openDB('kaoto');
    const names = [...db.objectStoreNames];
    db.close();
    return names;
  };

  /** Creates the database as an earlier kaoto-web build left it, with one file */
  const createOldDatabase = async (withFolders: boolean) => {
    const db = await openDB('kaoto', withFolders ? 2 : 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('files', { keyPath: 'id' }).createIndex('byPath', 'path', { unique: true });
        if (withFolders) upgradeDb.createObjectStore('folders', { keyPath: 'path' });
      },
    });
    await db.add('files', { id: 'old', path: 'a/b.yaml', content: 'x', updatedAt: 1 });
    db.close();
  };

  it('creates the meta marker, the settings table and one default project with its content table on a new database', async () => {
    at(1000);
    const { db, projectId } = await dbService.connect();
    vi.restoreAllMocks();
    dbService.close();

    const projects = await dbService.getProjects();
    expect(projects).toEqual([{ id: expect.any(String), name: 'Default', createdAt: 1000, updatedAt: 1000 }]);
    expect(projects[0].id).toBe(projectId);
    expect((await storeNames()).sort()).toEqual(['meta', 'projects', 'settings', `content:${projects[0].id}`].sort());
    const openedDb = await openDB('kaoto');
    expect(await openedDb.get('meta', 'schema')).toEqual({ key: 'schema', version: 2 });
    openedDb.close();
    db.close();
  });

  it.each([
    ['files', false],
    ['files and folders', true],
  ])('replaces an old database with %s and drops its data', async (_, withFolders) => {
    dbService.close();
    await createOldDatabase(withFolders);

    expect(await dbService.getProjects()).toHaveLength(1);
    dbService.close();
    const names = await storeNames();
    expect(names).not.toContain('files');
    expect(names).not.toContain('folders');
  });

  it('creates one default project when two services open a new database at once', async () => {
    const otherDb = new IndexedDbService();

    await Promise.all([dbService.connect(), otherDb.connect()]);

    expect(await dbService.getProjects()).toHaveLength(1);
    expect(await otherDb.getProjects()).toEqual(await dbService.getProjects());
    otherDb.close();
  });

  it('rejects when the schema marker is newer than the code', async () => {
    await dbService.connect();
    dbService.close();
    const db = await openDB('kaoto');
    await db.put('meta', { key: 'schema', version: 4 });
    db.close();

    await expect(new IndexedDbService().connect()).rejects.toThrow(/newer/);
  });

  it('lets another connection raise the version while this service is connected', async () => {
    await dbService.connect();
    const { version } = await openDB('kaoto').then((db) => {
      db.close();
      return db;
    });

    const upgraded = openDB('kaoto', version + 1);
    const timeout = new Promise<string>((resolve) => {
      setTimeout(() => {
        resolve('blocked');
      }, 1000);
    });

    const result = await Promise.race([upgraded.then(() => 'opened'), timeout]);
    expect(result).toBe('opened');
    (await upgraded).close();
  });

  it('reconnects and keeps working after another connection raised the version', async () => {
    const { projectId } = await dbService.connect();
    const current = await openDB('kaoto');
    current.close();
    (await openDB('kaoto', current.version + 1)).close();

    const reconnected = await dbService.connect();
    expect(reconnected.projectId).toBe(projectId);
  });

  it('rejects when IndexedDB is unavailable', async () => {
    // @ts-expect-error simulating a browser without IndexedDB
    globalThis.indexedDB = undefined;
    const unavailable = new IndexedDbService();

    await expect(unavailable.connect()).rejects.toThrow();
  });

  it('opens the database again after a failed attempt', async () => {
    // @ts-expect-error simulating a browser where IndexedDB is not available yet
    globalThis.indexedDB = undefined;
    const retrying = new IndexedDbService();
    await expect(retrying.connect()).rejects.toThrow();

    resetTestIndexedDB();

    const conn = await retrying.connect();
    expect(conn.projectId).toBeDefined();
    retrying.close();
  });

  it('keeps the content store of an existing project, without a schema marker, during an upgrade', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('meta', { keyPath: 'key' });
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
        upgradeDb.createObjectStore('content:p1', { keyPath: 'id' });
      },
    });
    await db.add('projects', { id: 'p1', name: 'Project 1', createdAt: 1, updatedAt: 1 });
    db.close();

    const { projectId } = await dbService.connect();
    expect(projectId).toBe('p1');
  });

  it('adds a default project when projects table exists but has no entries during an upgrade', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
      },
    });
    db.close();

    const { projectId } = await dbService.connect();
    expect(projectId).toBeDefined();
    expect(await dbService.getProjects()).toHaveLength(1);
  });

  it('creates missing content store for existing projects during an upgrade', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('meta', { keyPath: 'key' });
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
      },
    });
    await db.put('meta', { key: 'schema', version: 1 });
    await db.add('projects', { id: 'p1', name: 'Project 1', createdAt: 1, updatedAt: 1 });
    db.close();

    const { projectId } = await dbService.connect();
    expect(projectId).toBe('p1');
    expect(await storeNames()).toContain('content:p1');
  });

  it('adds the settings table to an older layout that saved no settings', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('meta', { keyPath: 'key' });
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
        upgradeDb.createObjectStore('content:p1', { keyPath: 'id' });
      },
    });
    await db.put('meta', { key: 'schema', version: 1 });
    await db.add('projects', { id: 'p1', name: 'Project 1', createdAt: 1, updatedAt: 1 });
    db.close();

    await dbService.connect();
    dbService.close();

    expect(await storeNames()).toContain('settings');
  });

  it('keeps the settings table and its records when the layout is set up again', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('meta', { keyPath: 'key' });
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
        upgradeDb.createObjectStore('content:p1', { keyPath: 'id' });
        upgradeDb.createObjectStore('settings');
      },
    });
    // No schema marker, as a tab that was setting the layout up at the same time would leave it
    await db.put('settings', 'https://kept', 'catalogUrl');
    await db.add('projects', { id: 'p1', name: 'Project 1', createdAt: 1, updatedAt: 1 });
    db.close();

    await dbService.connect();
    dbService.close();

    const upgraded = await openDB('kaoto');
    expect(await upgraded.get('settings', 'catalogUrl')).toBe('https://kept');
    upgraded.close();
  });

  it('handles closing when connection promise was rejected', async () => {
    // @ts-expect-error simulating a browser without IndexedDB
    globalThis.indexedDB = undefined;
    const failingDb = new IndexedDbService();
    const connectPromise = failingDb.connect();
    failingDb.close();
    await expect(connectPromise).rejects.toThrow();
  });

  it('throws an error when the database cannot be set up after upgrade', async () => {
    const unreadyDb = {
      version: 1,
      objectStoreNames: { contains: () => false },
      close: vi.fn(),
    };
    // @ts-expect-error mocking private openAt
    vi.spyOn(dbService, 'openAt').mockResolvedValue(unreadyDb);

    await expect(dbService.connect()).rejects.toThrow('The browser storage could not be set up');
  });

  it('returns setup kind when there is no project in readyProject check', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('meta', { keyPath: 'key' });
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
        upgradeDb.createObjectStore('settings');
      },
    });
    await db.put('meta', { key: 'schema', version: 2 });
    db.close();

    const { projectId } = await dbService.connect();
    expect(projectId).toBeDefined();
    expect(await dbService.getProjects()).toHaveLength(1);
  });

  it('returns setup kind when the project content store is missing in readyProject check', async () => {
    const db = await openDB('kaoto', 1, {
      upgrade(upgradeDb) {
        upgradeDb.createObjectStore('meta', { keyPath: 'key' });
        upgradeDb.createObjectStore('projects', { keyPath: 'id' });
        upgradeDb.createObjectStore('settings');
      },
    });
    await db.put('meta', { key: 'schema', version: 2 });
    await db.add('projects', { id: 'p1', name: 'Project 1', createdAt: 1, updatedAt: 1 });
    db.close();

    const { projectId } = await dbService.connect();
    expect(projectId).toBe('p1');
    expect(await storeNames()).toContain('content:p1');
  });

  describe('observeCompletion', () => {
    it('catches and ignores transaction rejection to prevent unhandled rejections', async () => {
      const tx = { done: Promise.reject(new Error('fail')) };
      observeCompletion(tx);
      await expect(tx.done).rejects.toThrow('fail');
    });
  });
});
