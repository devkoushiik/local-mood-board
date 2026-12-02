import { CanvasItem, ThemeMode, ViewportState } from '../types/board';

const DB_NAME = 'tempmodeboard-db';
const DB_VERSION = 1;
const STORE_ITEMS = 'items';
const STORE_BLOBS = 'blobs';
const STORE_META = 'meta';
const THEME_STORAGE_KEY = 'tempmodeboard-theme';

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark';
}

export function getCachedTheme(): ThemeMode | null {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function cacheTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (isThemeMode(attr)) return attr;
  }
  const cached = typeof window !== 'undefined' ? getCachedTheme() : null;
  if (cached) return cached;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

interface StoredBlobRecord {
  id: string;
  blob: Blob;
}

interface StoredMetaRecord {
  key: string;
  value: unknown;
}

export interface LoadedBoardData {
  items: CanvasItem[];
  blobs: Map<string, Blob>;
  viewport: ViewportState | null;
  theme: ThemeMode | null;
  persistenceAvailable: boolean;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

export async function loadBoard(): Promise<LoadedBoardData> {
  try {
    const db = await openDB();
    const tx = db.transaction([STORE_ITEMS, STORE_BLOBS, STORE_META], 'readonly');

    const [rawItems, rawBlobs, viewportMeta, themeMeta] = await Promise.all([
      requestToPromise<CanvasItem[]>(tx.objectStore(STORE_ITEMS).getAll()),
      requestToPromise<StoredBlobRecord[]>(tx.objectStore(STORE_BLOBS).getAll()),
      requestToPromise<StoredMetaRecord | undefined>(tx.objectStore(STORE_META).get('viewport')),
      requestToPromise<StoredMetaRecord | undefined>(tx.objectStore(STORE_META).get('theme')),
    ]);

    const items = [...rawItems].sort((a, b) => a.zIndex - b.zIndex);
    const referencedBlobIds = new Set(items.map((item) => item.blobId));
    const blobs = new Map<string, Blob>();
    const orphanedBlobIds: string[] = [];

    for (const record of rawBlobs) {
      if (referencedBlobIds.has(record.id)) {
        blobs.set(record.id, record.blob);
      } else {
        orphanedBlobIds.push(record.id);
      }
    }

    // Clean up orphaned blobs from prior sessions in the background
    if (orphanedBlobIds.length > 0) {
      void deleteOrphanedBlobs(orphanedBlobIds);
    }

    const storedTheme = isThemeMode(themeMeta?.value) ? themeMeta.value : null;
    if (storedTheme) {
      cacheTheme(storedTheme);
    }

    return {
      items,
      blobs,
      viewport: (viewportMeta?.value as ViewportState | undefined) ?? null,
      theme: storedTheme,
      persistenceAvailable: true,
    };
  } catch {
    return {
      items: [],
      blobs: new Map(),
      viewport: null,
      theme: null,
      persistenceAvailable: false,
    };
  }
}

async function deleteOrphanedBlobs(ids: string[]): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_BLOBS, 'readwrite');
    const store = tx.objectStore(STORE_BLOBS);
    for (const id of ids) {
      store.delete(id);
    }
    await transactionComplete(tx);
  } catch {
    // Non-critical cleanup failure
  }
}

export async function saveItemsSnapshot(items: CanvasItem[]): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_ITEMS, 'readwrite');
    const store = tx.objectStore(STORE_ITEMS);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    await transactionComplete(tx);
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export async function saveBlob(blobId: string, blob: Blob): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_BLOBS, 'readwrite');
    tx.objectStore(STORE_BLOBS).put({ id: blobId, blob });
    await transactionComplete(tx);
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

export async function saveViewport(viewport: ViewportState): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'viewport', value: viewport });
    await transactionComplete(tx);
  } catch {
    // Ignore
  }
}

export async function saveTheme(theme: ThemeMode): Promise<void> {
  cacheTheme(theme);
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'theme', value: theme });
    await transactionComplete(tx);
  } catch {
    // Ignore
  }
}

export async function clearBoardStorage(): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction([STORE_ITEMS, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_ITEMS).clear();
    tx.objectStore(STORE_BLOBS).clear();
    await transactionComplete(tx);
  } catch {
    // Ignore
  }
}

