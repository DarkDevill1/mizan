// IndexedDB persistence layer for Mizan.
// Offline-first, zero external dependencies, atomic multi-store writes, auto-recovery on close.

export const DB_NAME = 'mizan_money_manager';
export const DB_VERSION = 1;

export const STORES = [
  'settings',
  'accounts',
  'categories',
  'transactions',
  'budgets',
  'goals',
  'recurring',
  'debts',
];

let dbPromise = null;

function formatDbError(err, fallbackMsg) {
  if (!err) return new Error(fallbackMsg);
  if (err.name === 'QuotaExceededError') {
    return new Error('Device storage is full. Free up space or export a backup before saving.');
  }
  return err;
}

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('accounts')) {
        db.createObjectStore('accounts', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('categories')) {
        const s = db.createObjectStore('categories', { keyPath: 'id' });
        s.createIndex('by_type', 'type', { unique: false });
      }
      if (!db.objectStoreNames.contains('transactions')) {
        const s = db.createObjectStore('transactions', { keyPath: 'id' });
        s.createIndex('by_date', 'date', { unique: false });
        s.createIndex('by_account', 'accountId', { unique: false });
        s.createIndex('by_category', 'categoryId', { unique: false });
        s.createIndex('by_type', 'type', { unique: false });
        s.createIndex('by_timestamp', 'timestamp', { unique: false });
      }
      if (!db.objectStoreNames.contains('budgets')) {
        db.createObjectStore('budgets', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('goals')) {
        db.createObjectStore('goals', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('recurring')) {
        db.createObjectStore('recurring', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('debts')) {
        db.createObjectStore('debts', { keyPath: 'id' });
      }
    };

    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('Database upgrade is blocked by another open Mizan tab. Close other tabs and reload.'));
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      // Automatically recover if mobile browser/OS closes the DB connection in background
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(formatDbError(request.error, 'Failed to open IndexedDB storage.'));
    };
  });

  return dbPromise;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(formatDbError(req.error, 'IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(formatDbError(tx.error, 'IndexedDB transaction failed'));
    tx.onabort = () => reject(formatDbError(tx.error, 'IndexedDB transaction aborted'));
  });
}

export async function requestPersistentStorage() {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore on browsers that don't support persistence requests
  }
  return false;
}

export async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqToPromise(tx.objectStore(storeName).getAll());
}

export async function getByKey(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqToPromise(tx.objectStore(storeName).get(key));
}

export async function putOne(storeName, record) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(record);
  await txDone(tx);
  return record;
}

export async function putMany(storeName, records) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  for (const r of records) {
    store.put(r);
  }
  await txDone(tx);
}

export async function deleteOne(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await txDone(tx);
}

/**
 * Execute multiple puts/deletes across one or more stores in a single atomic IndexedDB transaction.
 */
export async function runAtomic(ops) {
  const storeNames = Array.from(new Set(ops.map((o) => o.store)));
  if (storeNames.length === 0) return;
  const db = await openDB();
  const tx = db.transaction(storeNames, 'readwrite');
  for (const op of ops) {
    const store = tx.objectStore(op.store);
    if (op.action === 'put') store.put(op.value);
    else if (op.action === 'delete') store.delete(op.key);
    else if (op.action === 'clear') store.clear();
  }
  await txDone(tx);
}

export async function loadEntireDatabase() {
  const db = await openDB();
  const tx = db.transaction(STORES, 'readonly');
  const entries = await Promise.all(
    STORES.map(async (name) => [name, await reqToPromise(tx.objectStore(name).getAll())])
  );
  return Object.fromEntries(entries);
}

/**
 * Atomically replace all stores with validated data (used by Backup Restore and Reset).
 */
export async function replaceEntireDatabase(dataByStore) {
  const db = await openDB();
  const tx = db.transaction(STORES, 'readwrite');
  for (const storeName of STORES) {
    const store = tx.objectStore(storeName);
    store.clear();
    const list = dataByStore[storeName];
    if (Array.isArray(list)) {
      for (const item of list) {
        store.put(item);
      }
    }
  }
  await txDone(tx);
}
