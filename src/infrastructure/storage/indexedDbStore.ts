/**
 * @tks/infrastructure-storage — High-Capacity Async IndexedDB Store & Offline Outbox
 * Replaces 5MB synchronous localStorage bottlenecks for 338+ Applied Math exams,
 * offline user attempts, and idempotent Edge sync outbox queue.
 */

import type { OfflineOutboxItem } from "../../domain/ports";

const DB_NAME = "tks_edge_offline_v1";
const DB_VERSION = 1;

export const STORE_AZOTA_EXAMS = "azota_exams";
export const STORE_USER_ATTEMPTS = "user_attempts";
export const STORE_OFFLINE_OUTBOX = "offline_outbox";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_AZOTA_EXAMS)) {
          db.createObjectStore(STORE_AZOTA_EXAMS);
        }
        if (!db.objectStoreNames.contains(STORE_USER_ATTEMPTS)) {
          db.createObjectStore(STORE_USER_ATTEMPTS);
        }
        if (!db.objectStoreNames.contains(STORE_OFFLINE_OUTBOX)) {
          db.createObjectStore(STORE_OFFLINE_OUTBOX, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbPut<T>(storeName: string, key: string, value: T): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const req = store.keyPath ? store.put(value) : store.put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbDelete(storeName: string, key: string): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function enqueueOfflineOutboxItem(
  item: Omit<OfflineOutboxItem, "createdAt" | "retryCount">,
): Promise<void> {
  const record: OfflineOutboxItem = {
    ...item,
    createdAt: new Date().toISOString(),
    retryCount: 0,
  };
  await idbPut(STORE_OFFLINE_OUTBOX, record.id, record);
}

export async function listOfflineOutboxItems(): Promise<OfflineOutboxItem[]> {
  return idbGetAll<OfflineOutboxItem>(STORE_OFFLINE_OUTBOX);
}

export async function removeOfflineOutboxItem(id: string): Promise<void> {
  await idbDelete(STORE_OFFLINE_OUTBOX, id);
}

export async function flushOfflineOutbox(
  sender: (item: OfflineOutboxItem) => Promise<boolean>,
): Promise<{ flushed: number; remaining: number }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const items = await listOfflineOutboxItems();
    return { flushed: 0, remaining: items.length };
  }
  const items = await listOfflineOutboxItems();
  let flushed = 0;
  let remaining = 0;
  for (const item of items) {
    try {
      const ok = await sender(item);
      if (ok) {
        await removeOfflineOutboxItem(item.id);
        flushed++;
      } else {
        remaining++;
      }
    } catch {
      remaining++;
    }
  }
  return { flushed, remaining };
}
