// Stockage : la séance en cours est écrite à part du gros bloc de données.
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { isHotOnly, mergeLive } from '../src/store/persist.ts'
import { defaultData } from '../src/store/store.ts'

const blob = () => ({ ...defaultData(), onboarded: true, active: { id: 'ancienne', exercises: [] }, restTimer: { endsAt: 1 } })

test('chargement : un bloc seul (anciennes versions) revient tel quel', () => {
  const b = blob()
  assert.deepEqual(mergeLive(b, undefined), b)
  assert.deepEqual(mergeLive(b, null), b)
  assert.equal(mergeLive(null, { active: null, restTimer: null }), null, 'rien sans le bloc')
})

test('chargement : la séance en cours rangée à part l’emporte sur celle du bloc', () => {
  const b = blob()
  const live = { active: { id: 'en-cours', exercises: [{ exerciseId: 'squat' }] }, restTimer: { endsAt: 99 } }
  const out = mergeLive(b, live) as ReturnType<typeof blob>
  assert.deepEqual(out.active, live.active)
  assert.deepEqual(out.restTimer, live.restTimer)
  assert.equal(out.onboarded, true, 'le reste vient du bloc')
  assert.deepEqual(out.sessions, b.sessions)
  // Séance finie (écrite à part comme terminée) : plus de séance en cours.
  const done = mergeLive(b, { active: null, restTimer: null }) as ReturnType<typeof blob>
  assert.equal(done.active, null)
  assert.equal(done.restTimer, null)
  assert.equal(b.active.id, 'ancienne', 'le bloc chargé n’est pas modifié')
})

test('écriture légère seulement si seuls la séance en cours ou le chrono ont changé, après une écriture complète', () => {
  assert.equal(isHotOnly(['active'], true), true)
  assert.equal(isHotOnly(['restTimer'], true), true)
  assert.equal(isHotOnly(['active', 'restTimer'], true), true)
  assert.equal(isHotOnly(['active', 'sessions'], true), false, 'séance terminée : tout est réécrit')
  assert.equal(isHotOnly(['entries'], true), false)
  assert.equal(isHotOnly(['active'], false), false, 'rien d’écrit encore (ou écriture ratée) : tout est réécrit')
  assert.equal(isHotOnly([], true), false)
})

test('lancement : la copie de repli (localStorage) gagne seulement si elle est plus récente que celle d’IndexedDB', async () => {
  const { preferLocal } = await import('../src/store/persist.ts')
  assert.equal(preferLocal(2000, 1000), true, 'IndexedDB perdu un moment : les saisies d’après sont dans localStorage')
  assert.equal(preferLocal(1000, 2000), false, 'IndexedDB réécrit depuis')
  assert.equal(preferLocal(null, 2000), false)
  assert.equal(preferLocal(null, undefined), false, 'anciennes versions, sans heure : IndexedDB comme avant')
  assert.equal(preferLocal(1000, undefined), true, 'IndexedDB sans heure (avant cette version) : la copie datée est plus récente')
})

// --- Lancements successifs, avec un IndexedDB minimal (ce qu'idb-keyval utilise) et un localStorage en mémoire ---

const idbData = new Map<string, unknown>()
const lsData = new Map<string, string>()
let hang = false
let failWrites = false
type Req = { result?: unknown; error?: unknown; onsuccess?: () => void; onerror?: () => void }
type Tx = { error?: unknown; oncomplete?: () => void; onerror?: () => void }
const later = (f: () => void) => queueMicrotask(f)
const conn = {
  transaction() {
    const tx: Tx = {}
    const writes: [string, unknown][] = []
    const store = {
      transaction: tx,
      get(k: string) {
        const r: Req = {}
        later(() => {
          r.result = structuredClone(idbData.get(k))
          r.onsuccess?.()
        })
        return r
      },
      put(v: unknown, k: string) {
        writes.push([k, structuredClone(v)])
      },
    }
    later(() =>
      later(() => {
        if (failWrites && writes.length) {
          tx.error = new Error('connexion perdue')
          return tx.onerror?.()
        }
        for (const [k, v] of writes) idbData.set(k, v)
        tx.oncomplete?.()
      }),
    )
    return { objectStore: () => store }
  },
}
Object.assign(globalThis, {
  // IndexedDB muet (bug WebKit au lancement) : open ne répond jamais.
  indexedDB: {
    open() {
      const r: Req & { onupgradeneeded?: () => void } = {}
      if (!hang) later(() => ((r.result = conn), r.onsuccess?.()))
      return r
    },
  },
  localStorage: {
    getItem: (k: string) => lsData.get(k) ?? null,
    setItem: (k: string, v: string) => void lsData.set(k, String(v)),
    removeItem: (k: string) => void lsData.delete(k),
  },
})

type Persist = typeof import('../src/store/persist.ts')
let launches = 0
/** Nouveau lancement de l'app : le module repart de zéro. IndexedDB muet : loadData abandonne après 4 s. */
async function launch(opts: { hang?: boolean } = {}): Promise<{ m: Persist; data: { sessions?: unknown[]; entries?: unknown[] } | null }> {
  const m: Persist = await import(`${new URL('../src/store/persist.ts', import.meta.url).href}?launch=${++launches}`)
  hang = !!opts.hang
  if (!hang) return { m, data: (await m.loadData()) as never }
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const p = m.loadData()
    mock.timers.tick(4000)
    return { m, data: (await p) as never }
  } finally {
    mock.timers.reset()
    hang = false
  }
}
const appData = (sessions: number, extra: Record<string, unknown> = {}) => ({
  active: null,
  restTimer: null,
  onboarded: true,
  sessions: Array.from({ length: sessions }, (_, i) => ({ id: `s${i}` })),
  ...extra,
})
const inIdb = () => (idbData.get('forge:data:v1') as { sessions: unknown[] } | undefined)?.sessions.length
const reset = () => {
  idbData.clear()
  lsData.clear()
  failWrites = false
}

test('IndexedDB muet au lancement : la vieille copie de localStorage ne l’écrase jamais au lancement suivant', async () => {
  reset()
  let { m } = await launch()
  await m.saveData(appData(12))
  assert.equal(inIdb(), 12, 'des semaines de séances dans IndexedDB')

  // Copie laissée dans localStorage par une panne d'il y a quelques semaines (sans heure, version d'avant).
  lsData.set('forge:data:v1', JSON.stringify(appData(2)))
  const hung = await launch({ hang: true })
  assert.equal(hung.m.storageMode(), 'local')
  assert.equal(hung.data?.sessions?.length, 2, 'la session tourne sur la vieille copie')
  await hung.m.saveData(appData(2, { water: 0.25 }))
  assert.equal(lsData.get('forge:saved:v1'), undefined, 'pas d’heure : cette copie ne dérive pas des données les plus récentes')

  const next = await launch()
  assert.equal(next.data?.sessions?.length, 12, 'IndexedDB répond : ses données reviennent')
  assert.equal(inIdb(), 12, 'et ne sont pas écrasées')

  // Variante : localStorage vide, l'accueil refait pendant la panne.
  lsData.clear()
  const empty = await launch({ hang: true })
  assert.equal(empty.data, null)
  await empty.m.saveData({ active: null, restTimer: null, onboarded: true, sessions: [] } as never)
  ;({ m } = await launch())
  assert.equal(inIdb(), 12)
  assert.equal(m.storageMode(), 'idb')
})

test('IndexedDB perdu en route (après le lancement) : les saisies d’après, dans localStorage, gagnent au lancement suivant', async () => {
  reset()
  const first = await launch()
  await first.m.saveData(appData(12))
  // L'iPhone coupe IndexedDB en arrière-plan : les écritures passent dans localStorage, datées.
  failWrites = true
  await first.m.saveData(appData(13))
  assert.equal(first.m.storageMode(), 'local')
  assert.ok(lsData.get('forge:saved:v1'), 'copie datée : elle part des données d’IndexedDB')
  failWrites = false

  // Lancement suivant avec IndexedDB encore muet : la copie datée sert, ses saisies gardent son heure.
  const hung = await launch({ hang: true })
  assert.equal(hung.data?.sessions?.length, 13)
  await hung.m.saveData(appData(14))

  const next = await launch()
  assert.equal(next.data?.sessions?.length, 14, 'la copie la plus récente gagne')
  assert.equal(inIdb(), 14, 'et IndexedDB est remis à jour')
  // Ensuite IndexedDB fait de nouveau foi.
  await next.m.saveData(appData(15))
  assert.equal((await launch()).data?.sessions?.length, 15)
})
