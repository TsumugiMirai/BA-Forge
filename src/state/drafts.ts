// Unsaved work kept in this browser (IndexedDB, which holds the large image
// data cards carry), so a refresh, a crash or a closed tab does not lose it:
// the card being edited ('maker') and unsaved specialization edits ('specs').
// Everything here fails quietly: without storage there is just no draft.

const DB_NAME = 'ba-forge'
const STORE = 'drafts'

let opening: Promise<IDBDatabase | null> | null = null

function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(STORE)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return db().then(
    (d) =>
      new Promise<T | null>((resolve) => {
        if (!d) return resolve(null)
        try {
          const req = work(d.transaction(STORE, mode).objectStore(STORE))
          req.onsuccess = () => resolve(req.result ?? null)
          req.onerror = () => resolve(null)
        } catch {
          resolve(null)
        }
      }),
  )
}

export type DraftKey = 'maker' | 'specs'

export function saveDraft(key: DraftKey, value: unknown): Promise<unknown> {
  return run('readwrite', (s) => s.put(value, key))
}

export function loadDraft<T>(key: DraftKey): Promise<T | null> {
  return run<T>('readonly', (s) => s.get(key) as IDBRequest<T>)
}

export function clearDraft(key: DraftKey): Promise<unknown> {
  return run('readwrite', (s) => s.delete(key))
}
