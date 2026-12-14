// Synchro : rien de ce qui est saisi pendant un envoi, ou juste avant de verrouiller le téléphone, ne se perd.
import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { defaultData, useStore } from '../src/store/store.ts'
import { buildPayload, dirtyCount, dirtyRev, friendlyError, pushOnLeave, syncNow } from '../src/lib/sync.ts'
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

test('pushOnLeave : semaine chargée en notes et jour à renvoyer, au-delà de 60 000 : les données partent sans le contexte', async () => {
  await syncNow()
  calls = []
  // Contexte de l'agent bien rempli (une trentaine de comptes rendus dictés de la semaine)…
  for (let i = 0; i < 30; i++) useStore.getState().addAgentNote({ kind: 'journee', date: todayISO(), text: `Note ${i} ${'genou qui tire, RIR 0, mal dormi '.repeat(50)}` })
  // … et un jour à renvoyer.
  food('z'.repeat(30_000))
  const key = useStore.getState().sync.contexteKey
  const bytes = (b: string) => new TextEncoder().encode(b).length
  const st = useStore.getState()
  assert.ok(bytes(JSON.stringify(buildPayload(st, structuredClone(st.dirty)))) > 60_000, 'avec le contexte : trop gros pour un envoi keepalive')
  const body = pushOnLeave()
  assert.ok(body, 'le jour part quand même')
  assert.ok(bytes(body) <= 60_000)
  const c = calls[0]
  assert.equal(c.keepalive, true)
  assert.ok((c.body?.days as unknown[]).length > 0, 'avec les jours')
  assert.equal(c.body?.contexte, undefined, 'sans le contexte de l’agent')
  assert.equal(c.body?.ecarts, undefined, 'ni le récap des écarts')
  assert.equal(useStore.getState().sync.contexteKey, key, 'empreinte inchangée : la prochaine synchro envoie le contexte')
  assert.ok(dirtyCount(useStore.getState()) > 0, 'le jour reste marqué')
  await syncNow()
  const full = pushes().pop()
  assert.ok(notesOf(full!).length > 10, 'la synchro complète envoie le contexte avec ses notes')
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

test('« Récupérer » (fiche Pas) pendant un envoi seul : les pas sont bien relus juste après', async () => {
  food('riz')
  holdNext = true
  const push = syncNow({ pushOnly: true })
  await until(() => holdPush.length === 1)
  const pull = syncNow({ pullOnly: true })
  assert.notEqual(pull, push, 'pas la synchro sans lecture qui tourne')
  holdPush[0]({ ok: true, version: 13 })
  await push
  const r = await pull
  assert.ok(r.ok)
  assert.equal(calls.filter((c) => c.url.includes('action=steps')).length, 1, 'les pas sont lus')
})

test('note enregistrée juste avant de verrouiller : elle part avant les lectures et l’envoi des données', async () => {
  useStore.getState().updateSettings({ nightAgent: true })
  food('riz')
  useStore.getState().addAgentNote({ kind: 'journee', date: todayISO(), text: 'mal dormi, apéro hier' })
  await syncNow({ notesFirst: true })
  const order = calls.map((c) => (c.method === 'GET' ? new URL(c.url).searchParams.get('action') : c.body?.action))
  assert.equal(order[0], 'note_put', order.join(' → '))
  assert.equal(order.filter((a) => a === 'note_put').length, 1, 'une seule fois')
  assert.ok(order.includes('push'))
})

test('notes : une refusée (photo perdue, script) ne bloque pas les suivantes ; compte rendu de séance recopié au passage', async () => {
  useStore.getState().updateSettings({ nightAgent: true })
  const today = todayISO()
  // Photo seule dont l'image n'est plus sur le téléphone, puis une note refusée par le script, puis une note normale.
  const lost = useStore.getState().addAgentNote({ kind: 'repas', date: today, meal: 'diner', text: '', photo: 'ph_disparue' })
  const refused = useStore.getState().addAgentNote({ kind: 'journee', date: today, text: 'REFUSE' })
  const ok = useStore.getState().addAgentNote({ kind: 'journee', date: today, text: 'Mal dormi, 6 h' })
  // Séance du jour : son compte rendu, jamais recopié (récap quitté téléphone verrouillé).
  useStore.setState({ sessions: [{ id: 's1', routineId: null, name: 'Upper A', date: today, startedAt: Date.now() - 3600e3, endedAt: Date.now(), exercises: [], note: 'Épaule qui tire au développé' }] })
  const stub = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (body?.action === 'note_put' && body.texte === 'REFUSE') {
      calls.push({ url: String(input), method: 'POST', body })
      return json({ ok: false, error: 'Note vide' })
    }
    return stub(input, init)
  }) as typeof fetch
  await syncNow()
  const puts = calls.filter((c) => c.body?.action === 'note_put')
  const st = useStore.getState()
  const by = (id: string) => st.agentNotes!.find((n) => n.id === id)!
  assert.ok(!puts.some((c) => c.body?.id === lost), 'photo introuvable et pas de texte : rien n’est envoyé')
  assert.match(by(lost).sendError ?? '', /Photo introuvable/)
  assert.equal(by(refused).sendError, 'Note vide')
  assert.ok(by(ok).sent, 'la note d’après part quand même')
  const mirror = st.agentNotes!.find((n) => n.fromSessionNote)
  assert.ok(mirror?.sent, 'le compte rendu de la séance est recopié et envoyé')
  assert.equal(puts.find((c) => c.body?.id === mirror!.id)?.body?.seance, 'Upper A')
  // Le compte rendu de la journée porte la séance du jour : l'agent y trouve les exercices.
  assert.equal(puts.find((c) => c.body?.id === ok)?.body?.seance, 'Upper A')
  // Une fois corrigée, la note refusée repart et perd son erreur.
  useStore.getState().updateAgentNote(refused, { text: 'Corrigée' })
  assert.equal(useStore.getState().agentNotes!.find((n) => n.id === refused)!.sendError, undefined)
})

test('jour refusé par le sheet du coach (ligne pas encore créée) : renvoyé à la synchro complète suivante', async () => {
  const today = todayISO()
  food('riz')
  let refuse = true
  const stub = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (body?.action === 'push') {
      calls.push({ url: String(input), method: 'POST', body })
      const days = (body.days as { date: string }[]).map((d) => d.date)
      return json(refuse ? { ok: true, version: 13, coach: { ok: false, message: `date(s) absente(s) du suivi journalier : ${days.join(', ')}`, missing: { days, sessions: [] } } } : { ok: true, version: 13, coach: { ok: true } })
    }
    return stub(input, init)
  }) as typeof fetch
  const r = await syncNow()
  assert.match(r.message, /coach : date\(s\) absente\(s\).*renvoyé à la prochaine synchro/)
  assert.equal(dirtyCount(useStore.getState()), 0, 'ton sheet, lui, est à jour')
  assert.deepEqual(useStore.getState().sync.coachRetry?.days, [today])
  // Envoi seul après une saisie : pas de renvoi (pas de boucle toutes les 12 s).
  calls = []
  await syncNow({ pushOnly: true })
  assert.equal(pushes().length, 0)
  // Le coach a créé la ligne : la synchro complète suivante renvoie le jour, puis plus rien.
  refuse = false
  calls = []
  await syncNow()
  assert.deepEqual((pushes()[0]?.body?.days as { date: string }[]).map((d) => d.date), [today])
  assert.equal(useStore.getState().sync.coachRetry, null)
  // Script sans détail (v13 déployé) : les dates se lisent dans son message.
  const { coachMissing } = await import('../src/lib/sync.ts')
  assert.deepEqual(coachMissing({ ok: false, message: 'date(s) absente(s) du suivi journalier : 2026-11-29, 2026-11-30' }), { days: ['2026-11-29', '2026-11-30'], sessions: [] })
  assert.deepEqual(coachMissing({ ok: true }), { days: [], sessions: [] })
})

test('changement de jeton : la synchro bascule sur le nouveau dès que le script le prend', async () => {
  useStore.getState().setSync({ nextToken: 'nouveau-jeton-456' })
  const base = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null
    const tok = body?.token ?? new URL(url).searchParams.get('token')
    if (tok === 'jeton-de-test-123') return json({ ok: false, error: 'Jeton invalide : vérifie qu’il est identique dans l’app et dans le script.' })
    if (url.includes('action=ping')) return json({ ok: true, version: 13, sheet: 'Forge' })
    return base(input, init)
  }) as typeof fetch
  food('Riz')
  const r = await syncNow()
  assert.equal(r.ok, true)
  const s = useStore.getState().sync
  assert.equal(s.token, 'nouveau-jeton-456')
  assert.equal(s.nextToken, null)
  assert.equal(dirtyCount(useStore.getState()), 0)
})

test('changement de jeton : tant que le script a l’ancien, rien ne bascule', async () => {
  useStore.getState().setSync({ nextToken: 'nouveau-jeton-456' })
  food('Pâtes')
  const r = await syncNow()
  assert.equal(r.ok, true)
  assert.equal(useStore.getState().sync.token, 'jeton-de-test-123')
  assert.equal(useStore.getState().sync.nextToken, 'nouveau-jeton-456')
})

test('agent de nuit coupé : les notes restent sur le téléphone et vont au bilan du lundi dans le contexte', async () => {
  useStore.getState().addAgentNote({ date: todayISO(), kind: 'journee', text: 'Grosse fatigue, mal dormi' })
  const r = await syncNow({ notesFirst: true })
  assert.equal(r.ok, true)
  assert.equal(calls.filter((c) => c.body?.action === 'note_put').length, 0)
  const push = calls.find((c) => c.body?.action === 'push')
  assert.ok(JSON.stringify(push?.body?.contexte ?? {}).includes('Grosse fatigue'))
})

test('photos de bilan : un script sans accès au Drive donne une consigne claire', async () => {
  const { photoErrorText } = await import('../src/lib/sync.ts')
  assert.match(photoErrorText(new Error('Exception: You do not have permission to call DriveApp.getFoldersByName')), /« setup »/)
  assert.match(photoErrorText(new Error('Délai dépassé')), /^Photos non envoyées/)
})
