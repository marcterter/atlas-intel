// Stockage local : IndexedDB (fiable sur iPhone une fois l'app ajoutée à l'écran d'accueil),
// avec repli sur localStorage puis mémoire si le navigateur refuse.
import { createStore, del, delMany, get, getMany, keys, set, setMany, type UseStore } from 'idb-keyval'

const DATA_KEY = 'forge:data:v1'
/**
 * Séance en cours et chrono de repos, rangés à part : chaque série validée n'écrit que ces quelques Ko au lieu
 * de toutes les données (plus d'un Mo après un an). Le gros bloc garde le même format (export, anciennes versions).
 */
const LIVE_KEY = 'forge:live:v1'
const LIVE_FIELDS = ['active', 'restTimer'] as const

let idb: UseStore | null = null
export type StorageMode = 'idb' | 'local' | 'memory'
let mode: StorageMode = 'memory'

function getIdb(): UseStore | null {
  if (idb) return idb
  try {
    if (typeof indexedDB === 'undefined') return null
    idb = createStore('forge', 'kv')
    return idb
  } catch {
    return null
  }
}

export function storageMode(): StorageMode {
  return mode
}

export async function loadData(): Promise<unknown | null> {
  const store = getIdb()
  if (store) {
    try {
      const [v, live] = await withTimeout(getMany([DATA_KEY, LIVE_KEY], store), 4000)
      mode = 'idb'
      if (v != null) return mergeLive(v, live)
      // Migration éventuelle depuis localStorage
      const ls = readLocal()
      return ls
    } catch {
      idb = null
    }
  }
  try {
    const ls = readLocal()
    mode = 'local'
    return ls
  } catch {
    mode = 'memory'
    return null
  }
}

function readLocal(): unknown | null {
  const raw = localStorage.getItem(DATA_KEY)
  return raw ? JSON.parse(raw) : null
}

/** Données chargées : la séance en cours rangée à part l'emporte sur celle du gros bloc (plus récente). */
export function mergeLive(blob: unknown, live: unknown): unknown {
  if (!blob || typeof blob !== 'object' || !live || typeof live !== 'object') return blob
  const l = live as Record<string, unknown>
  return { ...blob, active: l.active ?? null, restTimer: l.restTimer ?? null }
}

/** Seuls la séance en cours ou le chrono ont changé depuis une écriture complète : on n'écrit qu'eux. */
export function isHotOnly(changed: readonly string[], hadSaved: boolean): boolean {
  return hadSaved && changed.length > 0 && changed.every((k) => (LIVE_FIELDS as readonly string[]).includes(k))
}

/** `hotOnly` : n'écrit que la séance en cours et le chrono (IndexedDB) ; sinon tout, en une transaction. */
export async function saveData(data: { active: unknown; restTimer: unknown }, hotOnly = false): Promise<void> {
  if (mode === 'idb' && idb) {
    try {
      const live = { active: data.active, restTimer: data.restTimer }
      if (hotOnly) await set(LIVE_KEY, live, idb)
      else await setMany([[DATA_KEY, data], [LIVE_KEY, live]], idb)
      return
    } catch {
      mode = 'local'
    }
  }
  if (mode === 'local') {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(data))
    } catch {
      mode = 'memory'
    }
  }
}

export async function clearData(): Promise<void> {
  try {
    if (idb) {
      const all = await keys(idb)
      await delMany(all.filter((k) => String(k).startsWith('forge:')), idb)
    }
  } catch {
    /* ignore */
  }
  memoryPhotos.clear()
  try {
    localStorage.removeItem(DATA_KEY)
  } catch {
    /* ignore */
  }
}

/** Demande au navigateur de ne pas effacer les données (iOS/Android). */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist()
  } catch {
    /* ignore */
  }
  return false
}

// --- Photos de bilan (stockées à part, compressées) ---

const photoKey = (id: string) => `forge:photo:${id}`
const memoryPhotos = new Map<string, Blob>()

export async function putPhoto(id: string, blob: Blob): Promise<void> {
  const store = getIdb()
  if (store && mode === 'idb') {
    try {
      await set(photoKey(id), blob, store)
      return
    } catch {
      /* repli mémoire */
    }
  }
  memoryPhotos.set(id, blob)
}

export async function getPhoto(id: string): Promise<Blob | undefined> {
  if (memoryPhotos.has(id)) return memoryPhotos.get(id)
  const store = getIdb()
  if (!store) return undefined
  try {
    return (await get(photoKey(id), store)) as Blob | undefined
  } catch {
    return undefined
  }
}

export async function deletePhoto(id: string): Promise<void> {
  memoryPhotos.delete(id)
  const store = getIdb()
  if (!store) return
  try {
    await del(photoKey(id), store)
  } catch {
    /* ignore */
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}
