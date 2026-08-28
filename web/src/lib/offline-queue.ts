import { thoughtsApi } from './api'

export type QueueItemStatus = 'pending' | 'processing' | 'synced' | 'failed'

export interface QueuedThought {
  id: string          // local UUID
  text: string
  status: QueueItemStatus
  attempts: number
  createdAt: number   // epoch ms
  error?: string
}

const DB_NAME = 'thoughtflow-offline'
const DB_VERSION = 1
const STORE = 'queue'
const MAX_RETRIES = 3
const BACKOFF_MS = [2000, 4000, 8000]

// ── IndexedDB helpers ─────────────────────────────────────────────────────────

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('createdAt', 'createdAt')
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const store = tx.objectStore(STORE)
    const req = fn(store)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function enqueue(text: string): Promise<QueuedThought> {
  const item: QueuedThought = {
    id: crypto.randomUUID(),
    text,
    status: 'pending',
    attempts: 0,
    createdAt: Date.now(),
  }
  await withStore('readwrite', (s) => s.put(item))
  return item
}

export async function getAllQueued(): Promise<QueuedThought[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const store = tx.objectStore(STORE)
    const idx = store.index('createdAt')
    const req = idx.getAll()
    req.onsuccess = () => resolve(req.result as QueuedThought[])
    req.onerror = () => reject(req.error)
  })
}

export async function updateItem(item: QueuedThought): Promise<void> {
  await withStore('readwrite', (s) => s.put(item))
}

export async function removeItem(id: string): Promise<void> {
  await withStore('readwrite', (s) => s.delete(id))
}

export async function getPendingCount(): Promise<number> {
  const items = await getAllQueued()
  return items.filter((i) => i.status === 'pending' || i.status === 'processing').length
}

// ── Sync logic ────────────────────────────────────────────────────────────────

let syncing = false

async function syncItem(item: QueuedThought, onUpdate: (item: QueuedThought) => void): Promise<void> {
  const updated: QueuedThought = { ...item, status: 'processing' }
  await updateItem(updated)
  onUpdate(updated)

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 1] ?? 8000))
    }
    try {
      await thoughtsApi.capture({ text: item.text })
      const done: QueuedThought = { ...updated, status: 'synced', attempts: attempt + 1 }
      await updateItem(done)
      onUpdate(done)
      // Clean up synced items after a brief delay so UI can show success
      setTimeout(() => removeItem(item.id), 3000)
      return
    } catch {
      if (attempt === MAX_RETRIES) {
        const failed: QueuedThought = {
          ...updated,
          status: 'failed',
          attempts: attempt + 1,
          error: 'Failed after 3 attempts',
        }
        await updateItem(failed)
        onUpdate(failed)
      }
    }
  }
}

export async function syncQueue(onUpdate: (item: QueuedThought) => void): Promise<void> {
  if (syncing || !navigator.onLine) return
  syncing = true
  try {
    const items = await getAllQueued()
    const pending = items
      .filter((i) => i.status === 'pending')
      .sort((a, b) => a.createdAt - b.createdAt) // FIFO
    for (const item of pending) {
      await syncItem(item, onUpdate)
    }
  } finally {
    syncing = false
  }
}

// ── Background sync registration ──────────────────────────────────────────────

export function registerBackgroundSync(onUpdate: (item: QueuedThought) => void): () => void {
  const handleOnline = () => syncQueue(onUpdate)

  window.addEventListener('online', handleOnline)

  // Register Background Sync API if available
  if ('serviceWorker' in navigator && 'SyncManager' in window) {
    navigator.serviceWorker.ready
      .then((sw) => (sw.sync as { register: (tag: string) => Promise<void> }).register('sync-thoughts'))
      .catch(() => { /* not supported, fallback to online event is enough */ })
  }

  // Attempt sync immediately in case we're already online
  if (navigator.onLine) syncQueue(onUpdate)

  return () => window.removeEventListener('online', handleOnline)
}
