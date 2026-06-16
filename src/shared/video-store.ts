const DB_NAME = "markdown-anything-video";
const DB_VERSION = 1;
const STORE = "captures";

interface CaptureEntry {
  id: string;
  blob: Blob;
  createdAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
  });
}

/** Drop stale captures so IDB does not grow across sessions */
export async function pruneVideoCaptures(maxAgeMs = 60 * 60 * 1000): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const cutoff = Date.now() - maxAgeMs;
  await new Promise<void>((resolve, reject) => {
    const cursorReq = store.openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) {
        resolve();
        return;
      }
      const entry = cursor.value as CaptureEntry;
      if (entry.createdAt < cutoff) cursor.delete();
      cursor.continue();
    };
    cursorReq.onerror = () => reject(cursorReq.error);
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function saveVideoBlob(blob: Blob): Promise<string> {
  const id = crypto.randomUUID();
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({
      id,
      blob,
      createdAt: Date.now(),
    } satisfies CaptureEntry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return id;
}

export async function getVideoBlob(captureId: string): Promise<Blob | null> {
  const db = await openDb();
  const entry = await new Promise<CaptureEntry | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(captureId);
    req.onsuccess = () => resolve(req.result as CaptureEntry | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return entry?.blob ?? null;
}

export async function deleteVideoCapture(captureId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(captureId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
