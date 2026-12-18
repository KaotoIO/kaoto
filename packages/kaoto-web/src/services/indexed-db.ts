import { IDBPDatabase, IDBPTransaction, openDB } from 'idb';

import { generateId } from './generate-id';

export interface StoredProject {
  id: string;
  name: string;
  /** Milliseconds since the epoch */
  createdAt: number;
  /** Moves on a rename and on every change to the project's files and folders */
  updatedAt: number;
}

/** The version of the table layout; the database version also counts created and deleted projects */
const SCHEMA_VERSION = 2;
const META_STORE = 'meta';
export const PROJECTS_STORE = 'projects';
export const SETTINGS_STORE = 'settings';
/** The tables of the first kaoto-web builds; dropped without migration, as kaoto-web had no users yet */
const OLD_STORES = ['files', 'folders'];
export const BY_PATH_INDEX = 'byPath';
const DEFAULT_PROJECT_NAME = 'Default';

/** The table that holds the files and folders of a project */
export const getContentStoreName = (projectId: string): string => `content:${projectId}`;

interface SchemaMarker {
  key: 'schema';
  version: number;
}

export type Db = IDBPDatabase<unknown>;
export type WriteTx = IDBPTransaction<unknown, string[], 'readwrite'>;

export interface KaotoDbConnection {
  db: Db;
  /** The project the files belong to; the default project until projects can be picked */
  projectId: string;
}

/**
 * Marks the completion of a transaction as handled.
 *
 * When a request fails, the caller gets its error and never awaits `tx.done`, which rejects as well;
 * without this, that second rejection would go unhandled. Awaiting `tx.done` still rejects as before.
 */
export const observeCompletion = (tx: { done: Promise<void> }): void => {
  tx.done.catch(() => undefined);
};

/**
 * Owns the IndexedDB database of kaoto-web: its connection, its whole schema and the upgrades of it.
 *
 * Tables can only be created in a version change, so every storage that keeps its data in the database adds its table
 * in `setUpLayout`; the storages themselves only read and write through the shared connection.
 *
 * The layout is one `projects` table and one `content:<projectId>` table per project, with the files and folders of
 * the project, plus a `settings` table with one record per setting. A `meta` table holds the marker of the layout
 * version. The database version counts the layout changes and also every created or deleted project, so it is not
 * the layout version.
 */
export class IndexedDbService {
  private connection: Promise<KaotoDbConnection> | undefined;

  constructor(public readonly dbName = 'kaoto') {}

  connect(): Promise<KaotoDbConnection> {
    if (!this.connection) {
      const connection = this.open();
      this.connection = connection;
      // Forget a failed attempt, so that the next call tries again
      connection.catch(() => {
        if (this.connection === connection) this.connection = undefined;
      });
    }
    return this.connection;
  }

  close(): void {
    const connection = this.connection;
    this.connection = undefined;
    connection
      ?.then(({ db }) => {
        db.close();
      })
      .catch(() => undefined);
  }

  /** The projects in the database; until projects can be picked, there is one default project */
  async getProjects(): Promise<StoredProject[]> {
    const { db } = await this.connect();
    return db.getAll(PROJECTS_STORE);
  }

  /**
   * Opens the database at its current version. When the layout is missing or older, or there is no project yet, it
   * opens again one version up and sets the layout and the default project up there.
   */
  private async open(): Promise<KaotoDbConnection> {
    let db = await this.openAt(undefined);
    const ready = await readyProject(db);
    if (ready.kind === 'newer') {
      db.close();
      throw new Error('The browser storage was set up by a newer Kaoto. Reload this page to use it.');
    }
    if (ready.kind === 'ready') return { db, projectId: ready.projectId };

    const nextVersion = db.version + 1;
    db.close();
    db = await this.openAt(nextVersion);
    const upgraded = await readyProject(db);
    if (upgraded.kind !== 'ready') {
      db.close();
      throw new Error('The browser storage could not be set up');
    }
    return { db, projectId: upgraded.projectId };
  }

  private async openAt(version: number | undefined): Promise<Db> {
    const forget = () => {
      this.connection = undefined;
    };

    const db = await openDB(this.dbName, version, {
      upgrade(upgradeDb, _oldVersion, _newVersion, tx) {
        if (version === undefined) return;
        setUpLayout(upgradeDb, tx);
      },
      // Another tab raises the version (a new layout or a new project): step aside instead of blocking it and open
      // again on the next access. A tab whose code is older than the layout then fails there and shows an error.
      blocking() {
        db.close();
        forget();
      },
      // The browser closed the connection (e.g. the site data was cleared): reopen on the next access
      terminated: forget,
    });
    return db;
  }
}

/** The default project, or why the database is not ready to use */
async function readyProject(
  db: Db,
): Promise<{ kind: 'ready'; projectId: string } | { kind: 'setup' } | { kind: 'newer' }> {
  if (
    !db.objectStoreNames.contains(META_STORE) ||
    !db.objectStoreNames.contains(PROJECTS_STORE) ||
    !db.objectStoreNames.contains(SETTINGS_STORE)
  ) {
    return { kind: 'setup' };
  }
  const marker = (await db.get(META_STORE, 'schema')) as SchemaMarker | undefined;
  if (!marker || marker.version < SCHEMA_VERSION) return { kind: 'setup' };
  if (marker.version > SCHEMA_VERSION) return { kind: 'newer' };
  const [project] = (await db.getAll(PROJECTS_STORE)) as StoredProject[];
  if (!project || !db.objectStoreNames.contains(getContentStoreName(project.id))) return { kind: 'setup' };
  return { kind: 'ready', projectId: project.id };
}

/**
 * Sets up the layout in a version change: drops the tables of the first builds, adds `meta`, `settings` and
 * `projects`, and adds the default project with its content table when there is no project yet. Version changes run
 * one after another, so a second tab opening at the same version finds the project of the first one and does not add
 * another.
 */
function setUpLayout(db: Db, tx: IDBPTransaction<unknown, string[], 'versionchange'>): void {
  for (const name of OLD_STORES) {
    if (db.objectStoreNames.contains(name)) db.deleteObjectStore(name);
  }
  if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'key' });
  void tx.objectStore(META_STORE).put({ key: 'schema', version: SCHEMA_VERSION } satisfies SchemaMarker);

  // The key is given on every read and write, so a record is the value of one setting, without a wrapper
  if (!db.objectStoreNames.contains(SETTINGS_STORE)) db.createObjectStore(SETTINGS_STORE);

  if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
    db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
    addDefaultProject(db, tx);
    return;
  }
  // The version change stays open while its requests are answered, so tables can still be added here
  void tx
    .objectStore(PROJECTS_STORE)
    .getAll()
    .then((projects) => {
      if (projects.length === 0) {
        addDefaultProject(db, tx);
        return;
      }
      for (const { id } of projects as StoredProject[]) {
        if (!db.objectStoreNames.contains(getContentStoreName(id))) createContentStore(db, id);
      }
    });
}

function addDefaultProject(db: Db, tx: IDBPTransaction<unknown, string[], 'versionchange'>): void {
  const now = Date.now();
  const project: StoredProject = { id: generateId(), name: DEFAULT_PROJECT_NAME, createdAt: now, updatedAt: now };
  createContentStore(db, project.id);
  void tx.objectStore(PROJECTS_STORE).add(project);
}

function createContentStore(db: Db, projectId: string): void {
  db.createObjectStore(getContentStoreName(projectId), { keyPath: 'id' }).createIndex(BY_PATH_INDEX, 'path', {
    unique: true,
  });
}

/** The default IndexedDB service for kaoto-web */
export const indexedDbService = new IndexedDbService();
