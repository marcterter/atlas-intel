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
/**
 * Heure de la dernière écriture complète, dans IndexedDB et dans localStorage (repli) : au lancement, la copie
 * la plus récente gagne (IndexedDB perdu un moment en arrière-plan sur iPhone, puis revenu).
 */
const SAVED_KEY = 'forge:saved:v1'

let idb: UseStore | null = null
export type StorageMode = 'idb' | 'local' | 'memory'
let mode: StorageMode = 'memory'
/** Le gros bloc est bien dans IndexedDB (lu de là, ou écrit en entier depuis) : l'écriture légère suffit alors. */
let blobInIdb = false
/**
 * IndexedDB a répondu au lancement : les données de la session partent de la copie la plus récente, et celle
 * qu'elle écrit ensuite dans localStorage (IndexedDB perdu en route) peut l'emporter au lancement suivant.
 * IndexedDB muet au lancement : la session part de localStorage (vieille copie, ou vide après l'accueil refait),
 * qui ne doit jamais écraser IndexedDB ; son heure ne bouge pas (celle d'une copie qui était la plus récente).
 */
let loadedFromIdb = false
let lastStamp = 0
/** Toujours croissante, même pour deux écritures dans la même milliseconde. */
const stamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 1))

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
      const [v, live, savedAt] = await withTimeout(getMany([DATA_KEY, LIVE_KEY, SAVED_KEY], store), 4000)
      mode = 'idb'
      loadedFromIdb = true
      const localSaved = readLocalSaved()
      lastStamp = Math.max(lastStamp, Number(savedAt) || 0, localSaved ?? 0)
      if (v != null && !preferLocal(localSaved, savedAt)) {
        blobInIdb = true
        return mergeLive(v, live)
      }
      // Migration depuis localStorage, ou copie plus récente écrite là pendant une panne d'IndexedDB.
      const ls = readLocal()
      if (ls == null) return v != null ? mergeLive(v, live) : null
      if (v != null) await writeBack(store, ls)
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

function readLocalSaved(): number | null {
  try {
    const raw = localStorage.getItem(SAVED_KEY)
    return raw ? Number(raw) || null : null
  } catch {
    return null
  }
}

/** La copie de localStorage (repli) est plus récente que celle d'IndexedDB. Sans heure des deux côtés : IndexedDB. */
export function preferLocal(localSaved: number | null, idbSaved: unknown): boolean {
  return localSaved != null && localSaved > (Number(idbSaved) || 0)
}

/** IndexedDB remis à jour avec la copie de localStorage ; raté, la prochaine écriture le refera en entier. */
async function writeBack(store: UseStore, data: unknown): Promise<void> {
  try {
    const d = (data ?? {}) as Record<string, unknown>
    await setMany([[DATA_KEY, data], [LIVE_KEY, { active: d.active ?? null, restTimer: d.restTimer ?? null }], [SAVED_KEY, stamp()]], store)
    blobInIdb = true
  } catch {
    /* rien de perdu : localStorage reste la copie la plus récente */
  }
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

/**
 * `hotOnly` : n'écrit que la séance en cours et le chrono (IndexedDB), si le gros bloc y est déjà ; sinon tout,
 * en une transaction. Une écriture ratée réessaie une fois avec une nouvelle connexion avant le repli.
 */
export async function saveData(data: { active: unknown; restTimer: unknown }, hotOnly = false): Promise<void> {
  if (mode === 'idb' && idb) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) idb = null
      const store = getIdb()
      if (!store) break
      try {
        const live = { active: data.active, restTimer: data.restTimer }
        if (hotOnly && blobInIdb) await set(LIVE_KEY, live, store)
        else {
          await setMany([[DATA_KEY, data], [LIVE_KEY, live], [SAVED_KEY, stamp()]], store)
          blobInIdb = true
        }
        return
      } catch {
        /* connexion perdue (iPhone, après l'arrière-plan) : une nouvelle, puis le repli */
      }
    }
    mode = 'local'
  }
  if (mode === 'local') {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(data))
      if (loadedFromIdb) localStorage.setItem(SAVED_KEY, String(stamp()))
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
  blobInIdb = false
  try {
    localStorage.removeItem(DATA_KEY)
    localStorage.removeItem(SAVED_KEY)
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
