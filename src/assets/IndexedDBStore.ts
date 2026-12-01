/**
 * IndexedDB persistent asset cache ('apex-horizon-assets-v1').
 * Requests navigator.storage.persist() gracefully and handles QuotaExceededError cleanly.
 */

const META_STORE = 'meta';
const BLOB_STORE = 'assets';
const DB_VERSION = 1;

export class IndexedDBStore {
  private db: IDBDatabase | null = null;
  private quotaExceeded = false;

  constructor(private readonly dbName = 'apex-horizon-assets-v1') {}

  async open(): Promise<boolean> {
    if (this.db) return true;
    if (typeof indexedDB === 'undefined') return false;

    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        navigator.storage.persist().catch(() => {
          /* persistence is best-effort */
        });
      }

      this.db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(this.dbName, DB_VERSION);
        req.onupgradeneeded = () => {
          const database = req.result;
          if (!database.objectStoreNames.contains(META_STORE)) {
            database.createObjectStore(META_STORE);
          }
          if (!database.objectStoreNames.contains(BLOB_STORE)) {
            database.createObjectStore(BLOB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return true;
    } catch {
      return false;
    }
  }

  async getMeta<T>(key: string): Promise<T | null> {
    if (!this.db) return null;
    try {
      return await new Promise<T | null>((resolve, reject) => {
        const tx = this.db!.transaction(META_STORE, 'readonly');
        const req = tx.objectStore(META_STORE).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    if (!this.db || this.quotaExceeded) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.db!.transaction(META_STORE, 'readwrite');
        tx.objectStore(META_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'QuotaExceededError') {
        this.quotaExceeded = true;
      }
    }
  }

  async getAsset(id: string): Promise<ArrayBuffer | null> {
    if (!this.db) return null;
    try {
      return await new Promise<ArrayBuffer | null>((resolve, reject) => {
        const tx = this.db!.transaction(BLOB_STORE, 'readonly');
        const req = tx.objectStore(BLOB_STORE).get(id);
        req.onsuccess = () => resolve((req.result as ArrayBuffer | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async putAsset(id: string, buffer: ArrayBuffer): Promise<boolean> {
    if (!this.db || this.quotaExceeded) return false;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.db!.transaction(BLOB_STORE, 'readwrite');
        tx.objectStore(BLOB_STORE).put(buffer, id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'QuotaExceededError') {
        this.quotaExceeded = true;
      }
      return false;
    }
  }
}
