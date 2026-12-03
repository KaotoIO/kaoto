import { FilesStorage, StorageEntry } from '../../models/files/files-storage';
import { generateId } from '../generate-id';
import {
  BY_PATH_INDEX,
  getContentStoreName,
  IndexedDbService,
  indexedDbService,
  observeCompletion,
  PROJECTS_STORE,
  StoredProject,
  WriteTx,
} from '../indexed-db';
import { StoredFile } from './stored-file';

interface StoredFolder {
  id: string;
  path: string;
  kind: 'folder';
  createdAt: number;
  /** Moves on create and rename, not when its content changes */
  updatedAt: number;
}

type StoredEntry = StoredFolder | (StoredFile & { kind: 'file' });

/** The paths under a folder: `0` follows `/` in code unit order, so this range holds exactly `${folderPath}/…` */
const pathsUnder = (folderPath: string): IDBKeyRange =>
  IDBKeyRange.bound(`${folderPath}/`, `${folderPath}0`, false, true);

/** The folder paths above a path, outermost first: `a/b/c.yaml` → `a`, `a/b` */
const parentsOf = (path: string): string[] =>
  path
    .split('/')
    .slice(0, -1)
    .map((_, index, segments) => segments.slice(0, index + 1).join('/'));

/**
 * Keeps files and folders in IndexedDB through the shared database connection.
 *
 * It works on the default project until projects can be picked.
 */
export class IndexedDbFilesStorage implements FilesStorage {
  constructor(private readonly dbService: IndexedDbService = indexedDbService) {}

  /** All files and folders, sorted by path, without the content of the files */
  async list(): Promise<StorageEntry[]> {
    const entries = await this.getStoredEntries();
    return entries.map(({ kind, path }) => ({ kind, path }));
  }

  /** Creates the missing parent folders; rejects when the path is taken or a parent is a file */
  async createFile(path: string, content: string): Promise<void> {
    await this.write(async (entries, now) => {
      await ensureParents(entries, path, now);
      const created: StoredEntry = { id: generateId(), path, kind: 'file', content, createdAt: now, updatedAt: now };
      await entries.add(created);
    });
  }

  /**
   * Keeps a folder, also while it holds no file; creates the missing parent folders.
   *
   * @param folderPath `/`-separated, without a leading or trailing `/`; rejects when the path is taken
   */
  async createFolder(folderPath: string): Promise<void> {
    await this.write(async (content, now) => {
      await ensureParents(content, folderPath, now);
      await content.add(newFolder(folderPath, now));
    });
  }

  /** The content of the file at the path; rejects when there is no file at the path */
  async readFile(path: string): Promise<string> {
    const { db, projectId } = await this.dbService.connect();
    const entry = (await db.getFromIndex(getContentStoreName(projectId), BY_PATH_INDEX, path)) as
      | StoredEntry
      | undefined;
    if (entry?.kind !== 'file') throw new Error(`The file ${path} does not exist`);
    return entry.content;
  }

  /** Writes the content of the file at the path; rejects when there is no file at the path */
  async writeFile(path: string, content: string): Promise<void> {
    await this.modifyFile(path, (existing, now) => ({ ...existing, content, updatedAt: now }));
  }

  /**
   * Moves the file at the path to another path; its stored entry keeps its id.
   *
   * Rejects when there is no file at the path or the new path is taken; creates the missing parent folders. The update
   * time moves, as it tracks the stored entry and the path is part of it; the creation time stays.
   */
  async moveFile(path: string, newPath: string): Promise<void> {
    await this.modifyFile(path, (existing, now) => ({ ...existing, path: newPath, updatedAt: now }), newPath);
  }

  /** Deletes the file at the path; rejects when there is no file at the path */
  async removeFile(path: string): Promise<void> {
    await this.write(async (content) => {
      const existing = await fileAt(content, path);
      await content.delete(existing.id);
    });
  }

  /**
   * Moves the folder with every folder and file under it to another path, in one transaction; their stored entries keep
   * their ids. Creates the missing parent folders of the new path.
   *
   * Rejects when the folder does not exist, the new path is taken or lies under a file or inside the folder itself.
   * The update time of the folder and of every entry under it moves, as their paths change; creation times stay.
   */
  async moveFolder(folderPath: string, newPath: string): Promise<void> {
    await this.write(async (content, now) => {
      const index = content.index(BY_PATH_INDEX);
      const folder = (await index.get(folderPath)) as StoredEntry | undefined;
      if (folder?.kind !== 'folder') throw new Error(`The folder ${folderPath} does not exist`);
      if (newPath.startsWith(`${folderPath}/`)) throw new Error('A folder cannot move into itself');
      if (await index.getKey(newPath)) throw new Error(`${newPath} already exists`);
      await ensureParents(content, newPath, now);

      const entries = (await index.getAll(pathsUnder(folderPath))) as StoredEntry[];
      const moved = entries.map((entry) => ({
        ...entry,
        path: `${newPath}${entry.path.slice(folderPath.length)}`,
        updatedAt: now,
      }));
      await Promise.all([
        content.put({ ...folder, path: newPath, updatedAt: now }),
        ...moved.map((entry) => content.put(entry)),
      ]);
    });
  }

  /**
   * Deletes the folder with every folder and file under it, in one transaction: either all of them or none. Rejects
   * when a file is at the path, so that a file is never deleted as a folder.
   *
   * @param folderPath `/`-separated, without a leading or trailing `/`
   */
  async removeFolder(folderPath: string): Promise<void> {
    await this.write(async (content) => {
      const index = content.index(BY_PATH_INDEX);
      const folder = (await index.get(folderPath)) as StoredEntry | undefined;
      if (folder?.kind === 'file') throw new Error(`${folderPath} is a file`);
      const entries = (await index.getAll(pathsUnder(folderPath))) as StoredEntry[];
      const ids = entries.map(({ id }) => id);
      await Promise.all([...ids, ...(folder ? [folder.id] : [])].map((id) => content.delete(id)));
    });
  }

  private async getStoredEntries(): Promise<StoredEntry[]> {
    const { db, projectId } = await this.dbService.connect();
    // An index returns its records in key order
    return db.getAllFromIndex(getContentStoreName(projectId), BY_PATH_INDEX);
  }

  /**
   * Runs the change in one transaction over the project's content and the project, and moves the project's update
   * time with it.
   */
  private async write<T>(change: (content: ReturnType<WriteTx['objectStore']>, now: number) => Promise<T>): Promise<T> {
    const { db, projectId } = await this.dbService.connect();
    const contentStoreName = getContentStoreName(projectId);
    const tx = db.transaction([contentStoreName, PROJECTS_STORE], 'readwrite');
    observeCompletion(tx);
    const now = Date.now();
    const result = await change(tx.objectStore(contentStoreName), now);
    const projects = tx.objectStore(PROJECTS_STORE);
    const project = (await projects.get(projectId)) as StoredProject;
    await projects.put({ ...project, updatedAt: now });
    await tx.done;
    return result;
  }

  /** Reads the file at the path and writes its modified copy in one transaction */
  private async modifyFile(
    path: string,
    modify: (existing: StoredEntry & { kind: 'file' }, now: number) => StoredEntry & { kind: 'file' },
    newPath?: string,
  ): Promise<void> {
    await this.write(async (content, now) => {
      const existing = await fileAt(content, path);
      if (newPath) await ensureParents(content, newPath, now);
      await content.put(modify(existing, now));
    });
  }
}

function newFolder(path: string, now: number): StoredFolder {
  return { id: generateId(), path, kind: 'folder', createdAt: now, updatedAt: now };
}

/** The file at the path; rejects when there is none, also when a folder is at the path */
async function fileAt(
  content: ReturnType<WriteTx['objectStore']>,
  path: string,
): Promise<StoredEntry & { kind: 'file' }> {
  const existing = (await content.index(BY_PATH_INDEX).get(path)) as StoredEntry | undefined;
  if (existing?.kind !== 'file') throw new Error(`The file ${path} does not exist`);
  return existing;
}

/** Adds the missing parent folders of the path; rejects when a parent is a file */
async function ensureParents(content: ReturnType<WriteTx['objectStore']>, path: string, now: number): Promise<void> {
  const index = content.index(BY_PATH_INDEX);
  const parents = parentsOf(path);
  const existing = (await Promise.all(parents.map((parent) => index.get(parent)))) as (StoredEntry | undefined)[];
  const file = existing.find((entry) => entry?.kind === 'file');
  if (file) throw new Error(`${file.path} is a file`);
  await Promise.all(parents.filter((_, i) => !existing[i]).map((parent) => content.add(newFolder(parent, now))));
}

/** The browser storage kaoto-web keeps the files in */
export const indexedDbFilesStorage = new IndexedDbFilesStorage();
