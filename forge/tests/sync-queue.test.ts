// Synchro : rien de ce qui est saisi pendant un envoi, ou juste avant de verrouiller le téléphone, ne se perd.
import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { defaultData, useStore } from '../src/store/store.ts'
import { dirtyCount, dirtyRev, friendlyError, pushOnLeave, syncNow } from '../src/lib/sync.ts'
import { todayISO } from '../src/lib/date.ts'

const URL_EXEC = 'https://script.google.com/macros/s/test/exec'
const realFetch = globalThis.fetch

interface Call {
  url: string
  method: string
  body: Record<string, unknown> | null
  keepalive?: boolean
}
let calls: Call[] = []
let holdPush: ((v: Record<string, unknown>) => void)[] = []
let holdNext = false
let inFlight = 0
let maxInFlight = 0

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  calls = []
  holdPush = []
  holdNext = false
  maxInFlight = 0
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true })
  useStore.setState({
    ...defaultData(),
    onboarded: true,
    sync: { ...defaultData().sync, url: URL_EXEC, token: 'jeton-de-test-123', enabled: true, scriptVersion: 13 },
  })
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
    calls.push({ url, method, body, keepalive: init?.keepalive })
    if (method === 'GET') {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise((r) => setTimeout(r, 3))
      inFlight--
      if (url.includes('action=steps')) return json({ ok: true, steps: [] })
      if (url.includes('action=conseils')) return json({ ok: true, conseils: null })
      return json({ ok: true, resultats: [] })
    }
    if (body?.action === 'push') {
      const n = calls.filter((c) => c.body?.action === 'push').length
      if (holdNext) {
        holdNext = false
        return json(await new Promise<Record<string, unknown>>((resolve) => holdPush.push(resolve)))
      }
      return json({ ok: true, version: 13, coach: { ok: true, info: `envoi ${n}` } })
    }
    return json({ ok: true })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const food = (name: string) =>
  useStore.getState().addEntry({ date: todayISO(), meal: 'dejeuner', foodId: null, name, grams: 100, n: { kcal: 200, protein: 10, carbs: 20, fat: 5 } })

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 500 && !cond(); i++) await new Promise((r) => setTimeout(r, 1))
  assert.ok(cond(), 'condition jamais atteinte')
}

const pushes = () => calls.filter((c) => c.body?.action === 'push')
const notesOf = (c: Call) => ((c.body?.contexte as { notes?: { texte: string }[] } | undefined)?.notes ?? []).map((n) => n.texte)

test('dirtyRev : change à chaque saisie du même jour, et reste > 0 si un jour a changé pendant l’envoi', () => {
  assert.equal(dirtyRev(useStore.getState()), 0)
  food('riz')
  const r1 = dirtyRev(useStore.getState())
  food('poulet')
  const r2 = dirtyRev(useStore.getState())
  assert.ok(r2 > r1, 'deuxième aliment du jour : la révision bouge')
  assert.equal(dirtyCount(useStore.getState()), 1, 'alors que le nombre de jours en attente ne bouge pas')
  // Envoi en cours (instantané), puis un aliment de plus avant la réponse du script.
  const snap = structuredClone(useStore.getState().dirty)
  food('brocolis')
  useStore.getState().clearDirty(snap)
  assert.ok(dirtyRev(useStore.getState()) > 0, 'le jour modifié pendant l’envoi reste à envoyer')
  assert.equal(dirtyCount(useStore.getState()), 1)
  // Rien de plus : après un nouvel envoi, plus rien en attente.
  useStore.getState().clearDirty(structuredClone(useStore.getState().dirty))
  assert.equal(dirtyRev(useStore.getState()), 0)
})

test('synchro demandée pendant un envoi : une deuxième suit, avec la note dictée entre-temps', async () => {
  food('riz')
  holdNext = true
  const first = syncNow()
  await until(() => holdPush.length === 1)
  // Compte rendu enregistré pendant que le premier envoi part (SessionRecap → NoteEditor → syncNow).
  useStore.getState().addAgentNote({ kind: 'seance', date: todayISO(), text: 'épaule qui tire sur le développé' })
  const second = syncNow()
  assert.notEqual(second, first, 'pas le même envoi')
  assert.equal(syncNow(), second, 'une seule synchro de plus, quel que soit le nombre de demandes')
  holdPush[0]({ ok: true, version: 13, coach: { ok: true, info: 'envoi 1' } })
  const r1 = await first
  const r2 = await second
  assert.equal(pushes().length, 2, 'deux envois')
  assert.ok(!notesOf(pushes()[0]).some((t) => t.includes('épaule')), 'le premier était parti sans la note')
  assert.ok(notesOf(pushes()[1]).some((t) => t.includes('épaule qui tire')), 'le deuxième contexte contient la note')
  assert.match(r1.message, /envoi 1/)
  assert.ok(r2.ok)
  assert.match(r2.message, /envoi 2/, 'celui qui attend reçoit le résultat qui inclut sa modification')
  // Une synchro « pas seulement » pendant un envoi ne demande rien de plus.
  holdNext = true
  food('pâtes')
  const third = syncNow()
  await until(() => holdPush.length === 2)
  assert.equal(syncNow({ pullOnly: true }), third)
  holdPush[1]({ ok: true, version: 13 })
  await third
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(pushes().length, 3)
})

test('envoi après une modification : sans relire le sheet', async () => {
  food('riz')
  const r = await syncNow({ pushOnly: true })
  assert.ok(r.ok)
  assert.equal(calls.filter((c) => c.method === 'GET').length, 0, 'ni pas, ni conseils, ni réponses de l’agent')
  assert.equal(pushes().length, 1)
  assert.equal(dirtyCount(useStore.getState()), 0)
  // Synchro complète : les trois lectures en même temps (une note déjà partie : on attend la réponse de l'agent).
  const id = useStore.getState().addAgentNote({ kind: 'journee', date: todayISO(), text: 'bien dormi' })
  useStore.getState().markAgentNoteSent(id, 'v1')
  calls = []
  await syncNow()
  assert.deepEqual(
    calls
      .filter((c) => c.method === 'GET')
      .map((c) => new URL(c.url).searchParams.get('action'))
      .sort(),
    ['conseils', 'notes_resultats', 'steps'],
  )
  assert.equal(maxInFlight, 3, 'lancées ensemble, pas l’une après l’autre')
})

test('pushOnLeave : rien sans changement, pendant une séance, hors connexion ou au-delà de 60 000 caractères', async () => {
  await syncNow()
  calls = []
  assert.equal(pushOnLeave(), null, 'rien de changé depuis la dernière synchro : aucun envoi')

  food('riz')
  useStore.setState({ active: { id: 'seance', routineId: null, name: 'Haut', date: todayISO(), startedAt: Date.now(), exercises: [] } as never })
  assert.equal(pushOnLeave(), null, 'séance en cours : verrouillage entre deux séries')
  useStore.setState({ active: null })

  Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true })
  assert.equal(pushOnLeave(), null, 'hors connexion')
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true })

  const big = food('y'.repeat(61_000))
  assert.equal(pushOnLeave(), null, 'trop gros pour un envoi keepalive')
  assert.equal(calls.length, 0, 'aucun appel au script')

  useStore.getState().deleteEntry(big)
  assert.ok(pushOnLeave(), 'sinon, l’aliment en attente part')
  assert.equal(calls.length, 1)
})

test('pushOnLeave : une note juste ajoutée part tout de suite, en keepalive, sans rien effacer', async () => {
  await syncNow()
  calls = []
  // Une note ne marque aucun jour à envoyer : c'est le contexte de l'agent qui a changé.
  useStore.getState().addAgentNote({ kind: 'journee', date: todayISO(), text: 'dîner au resto, mal dormi' })
  assert.equal(dirtyCount(useStore.getState()), 0)
  const key = useStore.getState().sync.contexteKey
  const body = pushOnLeave()
  assert.ok(body)
  assert.equal(calls.length, 1)
  const c = calls[0]
  assert.equal(c.method, 'POST')
  assert.equal(c.keepalive, true)
  assert.equal(c.url, URL_EXEC)
  assert.deepEqual([c.body?.action, c.body?.token, c.body?.app], ['push', 'jeton-de-test-123', 'forge'])
  assert.ok(notesOf(c).some((t) => t.includes('mal dormi')), 'le contexte contient la note')
  assert.equal(useStore.getState().sync.contexteKey, key, 'empreinte du contexte inchangée : la prochaine synchro le renverra')
  // 'visibilitychange' puis 'pagehide' à la fermeture : un seul envoi.
  assert.equal(pushOnLeave(), null)
  assert.equal(calls.length, 1)

  food('pizza')
  assert.ok(pushOnLeave())
  assert.equal(calls.length, 2)
  assert.ok((calls[1].body?.days as { repas: { aliment: string }[] }[]).some((d) => d.repas.some((x) => x.aliment === 'pizza')))
  assert.equal(dirtyCount(useStore.getState()), 1, 'rien d’effacé : la prochaine synchro renverra le jour')
  // La synchro suivante renvoie bien tout (le script remplace les lignes).
  calls = []
  await syncNow()
  assert.equal(pushes().length, 1)
  assert.ok(notesOf(pushes()[0]).some((t) => t.includes('mal dormi')))
  assert.equal(dirtyCount(useStore.getState()), 0)
})

test('erreurs de connexion lisibles', () => {
  assert.equal(friendlyError(new TypeError('Load failed')), 'Sheet injoignable (pas de réseau ?) · nouvel essai au retour dans l’app')
  assert.equal(friendlyError(new TypeError('Failed to fetch'), true), 'Sheet injoignable (pas de réseau ? ou script pas déployé pour « Tout le monde »)')
  const abort = new Error('This operation was aborted')
  abort.name = 'AbortError'
  assert.equal(friendlyError(abort), 'Le script n’a pas répondu à temps · nouvel essai au retour dans l’app')
  assert.equal(friendlyError(new DOMException('aborted', 'AbortError')), 'Le script n’a pas répondu à temps · nouvel essai au retour dans l’app')
  assert.equal(friendlyError(new Error('Jeton invalide')), 'Jeton invalide')
})

test('synchro qui échoue faute de réseau : message lisible enregistré', async () => {
  globalThis.fetch = (async () => {
    throw new TypeError('Load failed')
  }) as typeof fetch
  const r = await syncNow()
  assert.equal(r.ok, false)
  assert.equal(useStore.getState().sync.lastError, 'Sheet injoignable (pas de réseau ?) · nouvel essai au retour dans l’app')
})

test('pas illisibles : la synchro s’arrête avant l’envoi, comme avant', async () => {
  food('riz')
  const stub = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).includes('action=steps')) return json({ ok: false, error: 'Jeton invalide' })
    return stub(input, init)
  }) as typeof fetch
  const r = await syncNow()
  assert.equal(r.ok, false)
  assert.equal(r.message, 'Jeton invalide')
  assert.equal(useStore.getState().sync.lastError, 'Jeton invalide')
  assert.equal(pushes().length, 0, 'rien d’envoyé')
  assert.equal(dirtyCount(useStore.getState()), 1)
})
