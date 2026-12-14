// Synchronisation avec le Google Sheet via le script Apps Script (voir apps-script/Code.gs).
import { useStore, type State } from '../store/store.ts'
import { dayTargets, isTrainingDay } from '../store/selectors.ts'
import { findExercise, MUSCLE_LABEL } from '../data/exercises.ts'
import { dayTotals, MEAL_LABEL } from './nutrition.ts'
import { sessionDurationMs, sessionTonnage, sessionWorkSets, setLabel } from './training.ts'
import { formatPerf, progressLabel, type CoachProgram } from './coach.ts'
import { cardioMinutes, cardioText, dayCardio } from './cardio.ts'
import { buildContexte, parseConseils } from './agent.ts'
import { weekAverage } from './body.ts'
import { addDays, todayISO } from './date.ts'
import { deletePhoto, getPhoto } from '../store/persist.ts'
import { compressImage } from './device.ts'
import { noteKey, notesToSend, parseNoteResult, sessionForNote } from './agentNotes.ts'
import type { AgentNoteResult, DirtyState, ISODate, PhotoSlot, Session, StepsDay } from './types.ts'

const r1 = (n: number) => Math.round(n * 10) / 10

/** Version de apps-script/Code.gs livrée avec cette version de l'app. */
export const SCRIPT_VERSION = 13

export function scriptOutdated(s: Pick<State, 'sync'>): boolean {
  return s.sync.scriptVersion != null && s.sync.scriptVersion < SCRIPT_VERSION
}

export interface SyncResult {
  ok: boolean
  pushed: number
  pulledSteps: number
  message: string
}

export function isConfigured(s: Pick<State, 'sync'>): boolean {
  return s.sync.enabled && /^https:\/\/script\.google(usercontent)?\.com\//.test(s.sync.url) && s.sync.token.length >= 12
}

export function buildDay(s: State, date: ISODate) {
  const n = dayTotals(s.entries, date)
  const hasFood = s.entries.some((e) => e.date === date)
  const t = dayTargets(s, date)
  const w = s.weighins.find((x) => x.date === date)
  const wk = weekAverage(s.weighins, date)
  const st = s.steps.find((x) => x.date === date)
  const sessions = s.sessions.filter((x) => x.date === date && !x.imported)
  const log = s.daylogs[date]
  // Séances de musculation (nom) et cardio (minutes) séparés, comme dans le sheet du coach.
  const training = sessions.filter((x) => x.exercises.some((e) => findExercise(e.exerciseId, s.customExercises).kind !== 'cardio'))
  // Cardio noté depuis Aujourd'hui + cardio des séances ; le détail (lequel) part dans la note du jour.
  const cardio = dayCardio(s, date)
  const cardioMin = cardioMinutes(cardio)
  const cardioDetail = cardioText(cardio)
  return {
    date,
    poids: w ? w.kg : null,
    poidsMoyenSemaine: wk.avg != null ? Math.round(wk.avg * 100) / 100 : null,
    sommeil: log?.sleepH ?? null,
    qualiteSommeil: log?.sleepQ ?? null,
    energie: log?.energy ?? null,
    motivation: log?.motivation ?? null,
    satiete: log?.satiety ?? null,
    digestion: log?.digestion ?? null,
    eau: log?.waterL ?? null,
    notes: [log?.note?.trim() ?? '', cardioDetail ? `Cardio : ${cardioDetail}` : ''].filter(Boolean).join(' · '),
    entrainement: training.map((x) => x.name).join(' + '),
    cardio: cardioMin || null,
    cardioDetail,
    kcal: hasFood ? Math.round(n.kcal) : null,
    proteines: hasFood ? r1(n.protein) : null,
    glucides: hasFood ? r1(n.carbs) : null,
    lipides: hasFood ? r1(n.fat) : null,
    fibres: hasFood ? r1(n.fiber ?? 0) : null,
    objectifKcal: t.kcal,
    objectifProteines: t.protein,
    objectifGlucides: t.carbs,
    objectifLipides: t.fat,
    pas: st ? st.steps : null,
    pasMaj: st ? st.at : null,
    objectifPas: s.targets.steps,
    seance: sessions.map((x) => x.name).join(' + '),
    tonnage: sessions.length ? Math.round(sessions.reduce((a, x) => a + sessionTonnage(x, s.customExercises), 0)) : null,
    dureeSeanceMin: sessions.length ? Math.round(sessions.reduce((a, x) => a + sessionDurationMs(x), 0) / 60000) : null,
    typeJour: isTrainingDay(s, date) ? 'entrainement' : 'repos',
    repas: s.entries
      .filter((e) => e.date === date)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((e) => ({
        repas: MEAL_LABEL[e.meal],
        aliment: e.name,
        marque: e.brand ?? '',
        quantite: e.grams ? Math.round(e.grams) : null,
        portion: e.portionLabel ?? '',
        kcal: Math.round(e.n.kcal),
        proteines: r1(e.n.protein),
        glucides: r1(e.n.carbs),
        lipides: r1(e.n.fat),
      })),
  }
}

export function buildSession(s: State, x: Session) {
  return {
    id: x.id,
    date: x.date,
    nom: x.name,
    debut: new Date(x.startedAt).toISOString(),
    dureeMin: Math.round(sessionDurationMs(x) / 60000),
    tonnage: Math.round(sessionTonnage(x, s.customExercises)),
    series: sessionWorkSets(x),
    note: x.note ?? '',
    jourCoach: x.coachDay ?? '',
    exercices: x.exercises.map((ex) => {
      const exo = findExercise(ex.exerciseId, s.customExercises)
      const work = ex.sets.filter((st) => st.done)
      return {
        nom: exo.name,
        groupe: MUSCLE_LABEL[exo.muscle],
        // Toutes les séries faites, échauffements marqués « É », échec et dégressive notés.
        resume: work
          .map((st) => (st.type === 'echauffement' ? 'É ' : '') + setLabel(st, exo.kind) + (st.type === 'echec' ? ' (échec)' : st.type === 'degressive' ? ' (dégressive)' : ''))
          .join(', '),
        perf: formatPerf(ex.sets, exo.kind),
        // Un rattrapage se compare à la même séance (jour du coach) que celle qu'il rattrape.
        progres: progressLabel(ex, exo.kind, s.sessions.filter((y) => y.id !== x.id), x.startedAt, ex.pour?.coachDay ?? x.coachDay),
        // Exercice prévu par le coach, si celui-ci l'a remplacé (machine prise…) : le script écrit sur sa ligne.
        remplace: ex.replacedFrom ? findExercise(ex.replacedFrom, s.customExercises).name : '',
        rir: ex.rir ?? '',
        note: ex.note ?? '',
        // Rattrapage : le script écrit cet exercice sur la ligne de la séance rattrapée (script v9).
        pour: ex.pour ? { jourCoach: ex.pour.coachDay, date: ex.pour.date, exercice: ex.pour.target, seance: ex.pour.session } : null,
        series: work.map((st, i) => ({
          n: i + 1,
          type: st.type,
          charge: st.weight,
          reps: st.reps,
          duree: st.seconds,
          km: st.km,
          kcal: st.kcal,
        })),
      }
    }),
  }
}

export function buildPayload(s: State, snap: DirtyState) {
  // Le jour de chaque séance envoyée part aussi : le script y note les exercices hors programme.
  const dates = new Set(Object.keys(snap.days))
  for (const id of Object.keys(snap.sessions)) {
    const x = s.sessions.find((y) => y.id === id)
    if (x && !x.imported) dates.add(x.date)
  }
  const days = [...dates].sort().map((d) => buildDay(s, d))
  const sessions = Object.keys(snap.sessions)
    .filter((id) => !s.sessions.find((y) => y.id === id)?.imported)
    .map((id) => {
      const x = s.sessions.find((y) => y.id === id)
      return x ? buildSession(s, x) : { id, deleted: true }
    })
  const bilans = Object.keys(snap.checkins).map((id) => {
    const c = s.checkins.find((y) => y.id === id)
    if (!c) return { id, deleted: true }
    return { id: c.id, date: c.date, mensurations: c.measures, note: c.note ?? '', photos: Object.keys(c.photos).length }
  })
  // Contexte pour l'agent IA du lundi (objectif, cibles ON / OFF, programme) : petit, envoyé à chaque fois.
  // Séances récentes en bref : récap des écarts au programme pour le coach.
  return { days, sessions, bilans, contexte: buildContexte(s, todayISO()), ecarts: buildRecap(s, todayISO()) }
}

/**
 * Séances des 14 derniers jours, en bref (séries faites hors échauffement) : le script en tire, pour
 * chaque semaine du coach, le récap des écarts au programme posé en note sur « Semaine N » (script v12).
 * `depuis` : début de la fenêtre, ou premier jour suivi dans l'app s'il est plus récent.
 */
export function buildRecap(s: Pick<State, 'sessions' | 'customExercises' | 'entries'>, today: ISODate) {
  // Avant le premier jour suivi dans l'app (séance ou repas), rien n'est connu : pas de « séance pas faite ».
  let first = today
  for (const x of s.sessions) if (!x.imported && x.date < first) first = x.date
  for (const e of s.entries) if (e.date < first) first = e.date
  const window = addDays(today, -13)
  const depuis = first > window ? first : window
  const seances = s.sessions
    .filter((x) => !x.imported && x.date >= depuis && x.date <= today && x.exercises.some((e) => e.sets.some((st) => st.done)))
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((x) => ({
      date: x.date,
      nom: x.name,
      jourCoach: x.coachDay ?? '',
      exercices: x.exercises.map((ex) => ({
        nom: findExercise(ex.exerciseId, s.customExercises).name,
        remplace: ex.replacedFrom ? findExercise(ex.replacedFrom, s.customExercises).name : '',
        pour: ex.pour ? { jourCoach: ex.pour.coachDay, date: ex.pour.date, exercice: ex.pour.target, seance: ex.pour.session } : null,
        n: ex.sets.filter((st) => st.done && st.type !== 'echauffement').length,
      })),
    }))
  return { depuis, seances }
}

async function post(url: string, body: unknown): Promise<Record<string, unknown>> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 45000)
  try {
    // text/plain : requête "simple", pas de pré-vol CORS (indispensable avec Apps Script)
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal, redirect: 'follow' })
    const text = await res.text()
    return parseResponse(text)
  } finally {
    clearTimeout(t)
  }
}

async function getAction(url: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 30000)
  try {
    const qs = new URLSearchParams(params).toString()
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}${qs}`, { signal: ctrl.signal, redirect: 'follow' })
    return parseResponse(await res.text())
  } finally {
    clearTimeout(t)
  }
}

function parseResponse(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text)
  } catch {
    if (/accounts\.google\.com|ServiceLogin|Sign in/i.test(text)) {
      throw new Error('Le script demande une connexion Google : redéploie-le avec l’accès « Tout le monde ».')
    }
    throw new Error('Réponse inattendue du script (vérifie l’URL /exec).')
  }
}

export interface CoachInfo {
  ok: boolean
  nom?: string
  suivi?: boolean
  semaines?: number[]
  message?: string
  entrainementErreur?: string
}

export function describeCoach(c: CoachInfo | null | undefined): string {
  if (!c) return 'sheet du coach non renseigné dans le script'
  if (!c.ok) return c.message ?? 'sheet du coach inaccessible'
  const parts = [`coach : « ${c.nom ?? ''} »`]
  parts.push(c.suivi ? 'Suivi journalier ✓' : 'onglet Suivi journalier introuvable')
  if (c.entrainementErreur) parts.push(c.entrainementErreur)
  else parts.push(c.semaines?.length ? `Entraînement : semaine${c.semaines.length > 1 ? 's' : ''} ${c.semaines.join(', ')}` : 'aucun bloc « Semaine N » dans Entraînement')
  return parts.join(' · ')
}

export async function ping(url: string, token: string): Promise<{ ok: boolean; message: string; coach?: CoachInfo | null; version?: number }> {
  try {
    const r = await getAction(url, { action: 'ping', token })
    if (r.ok) {
      const coach = (r.coach as CoachInfo | null | undefined) ?? null
      const version = Number(r.version) || 0
      const old = version < SCRIPT_VERSION ? ' · script à mettre à jour (voir le guide)' : ''
      return { ok: true, coach, version, message: `Connecté à « ${String(r.sheet ?? '')} » · ${describeCoach(coach)}${old}` }
    }
    return { ok: false, message: String(r.error ?? 'Erreur inconnue') }
  } catch (e) {
    return { ok: false, message: friendlyError(e, true) }
  }
}

/** Lit le programme (onglet Entraînement) du sheet du coach. */
export async function fetchProgram(): Promise<CoachProgram> {
  const { url, token } = useStore.getState().sync
  const r = await getAction(url, { action: 'programme', token })
  if (!r.ok) throw new Error(String(r.error ?? 'Lecture du programme impossible'))
  return {
    semaine: Number(r.semaine) || 0,
    semaineActuelle: (r.semaineActuelle as number | null | undefined) ?? null,
    seances: (r.seances as CoachProgram['seances']) ?? [],
    historique: (r.historique as CoachProgram['historique']) ?? [],
    objectifs: (r.objectifs as CoachProgram['objectifs']) ?? null,
    phase: typeof r.phase === 'string' ? r.phase : null,
  }
}

/** Conseils de l'agent IA du lundi, déposés dans le sheet (scripts version 7 et plus ; sinon rien). */
async function pullConseils(url: string, token: string): Promise<void> {
  try {
    const r = await getAction(url, { action: 'conseils', token })
    const c = r.ok ? parseConseils(r.conseils) : null
    if (c) useStore.getState().setConseils(c)
  } catch {
    /* script ancien ou hors connexion : on réessaiera à la prochaine synchro */
  }
}

/** Réponses de l'agent de nuit aux photos de repas et comptes rendus (script v13). */
async function pullNoteResults(url: string, token: string): Promise<void> {
  const st = useStore.getState()
  if ((st.sync.scriptVersion ?? 0) < 13 || !(st.agentNotes ?? []).some((n) => n.sent)) return
  try {
    const r = await getAction(url, { action: 'notes_resultats', token })
    if (!r.ok) return
    const list = ((r.resultats as { id: string; traiteLe: string; resultat: unknown }[] | undefined) ?? [])
      .map((x) => parseNoteResult(String(x.id), String(x.traiteLe ?? ''), x.resultat))
      .filter((x): x is AgentNoteResult => !!x)
    if (list.length) useStore.getState().setAgentResults(list)
    for (const photo of useStore.getState().pruneAgentNotes(todayISO())) void deletePhoto(photo)
  } catch {
    /* hors connexion : à la prochaine synchro */
  }
}

/** Comptes rendus de séance en cours de saisie (récap ouvert) : le rattrapage les laisse, ils partent à la fermeture. */
const editingDebriefs = new Set<string>()

export function setEditingDebrief(sessionId: string, on: boolean) {
  if (on) editingDebriefs.add(sessionId)
  else editingDebriefs.delete(sessionId)
}

/**
 * Photos de repas et comptes rendus pour l'agent de nuit : envoyés au sheet (script v13), quelques-uns par
 * synchro ; les notes supprimées dans l'app en sont retirées.
 */
async function uploadNotes(url: string, token: string): Promise<number> {
  if ((useStore.getState().sync.scriptVersion ?? 0) < 13) return 0
  // Rattrapage : compte rendu écrit sur un récap quitté sans sortir du champ (téléphone verrouillé, app fermée).
  useStore.getState().mirrorRecentDebriefs((id) => editingDebriefs.has(id))
  const st = useStore.getState()
  const removed: string[] = []
  for (const id of (st.agentNotesDel ?? []).slice(0, 10)) {
    const r = await post(url, { action: 'note_del', token, id })
    if (r.ok) removed.push(id)
  }
  if (removed.length) useStore.getState().clearAgentNotesDel(removed)
  let sent = 0
  // Une note refusée (photo perdue…) ne bloque pas les suivantes : elle passe après elles.
  const list = notesToSend(st.agentNotes ?? []).sort((a, b) => Number(!!a.sendError) - Number(!!b.sendError))
  for (const n of list.slice(0, 5)) {
    const key = noteKey(n)
    const blob = n.photo ? await getPhoto(n.photo) : undefined
    if (n.photo && !blob && !n.text.trim()) {
      useStore.getState().markAgentNoteError(n.id, 'Photo introuvable sur ce téléphone : reprends-la ou supprime la note')
      continue
    }
    const photo = blob ? await blobToBase64(await compressImage(blob, 1280, 0.75)) : null
    // Séance du jour aussi pour le compte rendu de la journée : l'agent y retrouve les noms des exercices.
    const session = n.kind !== 'repas' ? sessionForNote(n, st.sessions) : null
    const r = await post(url, {
      action: 'note_put',
      token,
      id: n.id,
      date: n.date,
      type: n.kind,
      repas: n.meal ?? '',
      seance: session ? session.name : '',
      texte: n.text.trim(),
      ...(photo ? { photo } : { sansPhoto: true }),
    })
    // Refusée par le script : notée sur la note, les suivantes partent quand même.
    if (!r.ok) {
      useStore.getState().markAgentNoteError(n.id, String(r.error ?? 'Envoi refusé par le script'))
      continue
    }
    useStore.getState().markAgentNoteSent(n.id, key)
    sent++
  }
  return sent
}

async function uploadNotesSafe(url: string, token: string): Promise<number> {
  try {
    return await uploadNotes(url, token)
  } catch {
    // Hors connexion : on réessaiera à la prochaine synchro.
    return 0
  }
}

/** Photos de bilan puis notes pour l'agent de nuit ; une erreur n'arrête pas la synchro. */
async function uploadExtras(url: string, token: string, early = 0): Promise<string> {
  const parts: string[] = []
  const photos = await uploadPhotosSafe(url, token)
  if (photos) parts.push(photosText(photos))
  // Agent de nuit coupé : les notes restent sur le téléphone, le bilan du lundi les reçoit dans le contexte.
  const n = early + (useStore.getState().settings.nightAgent ? await uploadNotesSafe(url, token) : 0)
  if (n) parts.push(`${n} note${n > 1 ? 's' : ''} pour l’agent de nuit`)
  return parts.join(' · ')
}

export interface SyncOptions {
  /** Pas seulement (fiche Pas) : rien n'est envoyé. */
  pullOnly?: boolean
  /** Après une modification : on envoie sans relire les pas, conseils et réponses de l'agent. */
  pushOnly?: boolean
  /** Note ou compte rendu tout juste enregistré (téléphone bientôt verrouillé) : il part avant tout le reste. */
  notesFirst?: boolean
}

let running: Promise<SyncResult> | null = null
/** La synchro en cours relit les pas (pas l'envoi seul qui suit une modification). */
let runningPulls = false
let queued: Promise<SyncResult> | null = null
let queuedNotesFirst = false

/**
 * Récupère les pas envoyés par le Raccourci iOS puis envoie les modifications locales. Demandée pendant une
 * synchro, elle en relance une juste après, avec ce qui a changé entre-temps (une note dictée pendant l'envoi…).
 */
export function syncNow(opts: SyncOptions = {}): Promise<SyncResult> {
  if (!running) {
    runningPulls = !opts.pushOnly
    running = doSyncOrSwap(opts).finally(() => {
      running = null
    })
    return running
  }
  // « Récupérer » (fiche Pas) pendant une synchro qui relit déjà les pas : la même suffit.
  if (opts.pullOnly && runningPulls) return running
  if (opts.notesFirst) queuedNotesFirst = true
  const next = () => {
    queued = null
    const notesFirst = queuedNotesFirst
    queuedNotesFirst = false
    return syncNow(notesFirst ? { notesFirst } : {})
  }
  queued ??= running.then(next, next)
  return queued
}

/** Passe au nouveau jeton (changement de jeton validé par le script). */
export function adoptNextToken(): void {
  const { nextToken } = useStore.getState().sync
  if (nextToken) useStore.getState().setSync({ token: nextToken, nextToken: null, lastError: null })
}

/**
 * Pendant un changement de jeton : dès que le script redéployé refuse l'ancien jeton et accepte le
 * nouveau, l'app bascule toute seule et relance la synchro.
 */
async function doSyncOrSwap(opts: SyncOptions): Promise<SyncResult> {
  const r = await doSync(opts)
  const { url, nextToken } = useStore.getState().sync
  if (r.ok || !nextToken || !/jeton invalide/i.test(r.message)) return r
  const p = await ping(url, nextToken)
  if (!p.ok) return r
  adoptNextToken()
  return doSync(opts)
}

type CoachRetry = { days: ISODate[]; sessions: string[] }
const isoDate = (d: unknown): d is ISODate => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)

/** Jours et séances que le sheet du coach n'a pas pris, encore à renvoyer (14 derniers jours). */
export function coachRetryOf(s: Pick<State, 'sync' | 'sessions'>, today: ISODate): CoachRetry {
  const since = addDays(today, -13)
  const r = s.sync.coachRetry
  return {
    days: (r?.days ?? []).filter((d) => d >= since && d <= today),
    sessions: (r?.sessions ?? []).filter((id) => {
      const x = s.sessions.find((y) => y.id === id)
      return !!x && !x.imported && x.date >= since
    }),
  }
}

/**
 * Ce que le sheet du coach a refusé à un envoi (ligne du jour ou semaine pas encore créée). Avec un script
 * qui ne le détaille pas, les dates se lisent dans son message.
 */
export function coachMissing(coach: { ok?: boolean; message?: string; missing?: { days?: unknown; sessions?: unknown } } | null | undefined): CoachRetry {
  if (!coach || coach.ok !== false) return { days: [], sessions: [] }
  const m = coach.missing
  if (m && typeof m === 'object') {
    return {
      days: (Array.isArray(m.days) ? m.days : []).filter(isoDate),
      sessions: (Array.isArray(m.sessions) ? m.sessions : []).filter((x): x is string => typeof x === 'string' && !!x),
    }
  }
  const dates = /absente\(s\) du suivi journalier : ([\d, -]+)/.exec(coach.message ?? '')
  return { days: dates ? dates[1].split(',').map((d) => d.trim()).filter(isoDate) : [], sessions: [] }
}

/** Pas du Raccourci iOS (30 derniers jours) ; renvoie le nombre de jours mis à jour. */
async function pullSteps(url: string, token: string): Promise<number> {
  const r = await getAction(url, { action: 'steps', token, since: addDays(todayISO(), -30) })
  if (!r.ok) throw new Error(String(r.error ?? 'Erreur'))
  const list = (r.steps as { date: string; steps: number; at: number }[] | undefined) ?? []
  const incoming: StepsDay[] = list
    .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number.isFinite(Number(x.steps)))
    .map((x) => ({ date: x.date, steps: Math.round(Number(x.steps)), source: 'sante', at: Number(x.at) || 0 }))
  const before = useStore.getState().steps
  useStore.getState().mergeRemoteSteps(incoming)
  useStore.getState().setSync({ lastPullAt: Date.now(), lastError: null })
  return incoming.filter((x) => {
    const old = before.find((b) => b.date === x.date)
    return !old || x.at > old.at
  }).length
}

/**
 * Empreinte du contexte de l'agent et du récap des écarts : sans autre donnée à envoyer, ils partent quand même
 * s'ils ont changé, et au moins une fois par jour (séance de la veille pas faite…).
 */
function contexteKeyOf(payload: { contexte: unknown; ecarts: unknown }): string {
  return hashText(`${todayISO()}|${JSON.stringify(payload.contexte)}|${JSON.stringify(payload.ecarts)}`)
}

async function doSync({ pullOnly, pushOnly, notesFirst }: SyncOptions): Promise<SyncResult> {
  const st = useStore.getState()
  if (!isConfigured(st)) return { ok: false, pushed: 0, pulledSteps: 0, message: 'Synchronisation non configurée' }
  const { url, token } = st.sync
  let pulledSteps = 0
  // Note tout juste enregistrée : elle part avant les lectures et l'envoi des données, au cas où l'iPhone
  // suspendrait l'app peu après le verrouillage.
  const early = notesFirst && !pullOnly && useStore.getState().settings.nightAgent ? await uploadNotesSafe(url, token) : 0
  if (!pushOnly) {
    // Les trois lectures en même temps ; conseils et réponses de l'agent gèrent leurs propres erreurs.
    const [steps] = await Promise.allSettled([pullSteps(url, token), pullConseils(url, token), pullNoteResults(url, token)])
    if (steps.status === 'rejected') {
      const message = friendlyError(steps.reason)
      useStore.getState().setSync({ lastError: message })
      return { ok: false, pushed: 0, pulledSteps, message }
    }
    pulledSteps = steps.value
  }
  if (pullOnly) return { ok: true, pushed: 0, pulledSteps, message: 'Pas à jour' }

  const state = useStore.getState()
  const today = todayISO()
  // Ce que le sheet du coach avait refusé repart avec une synchro complète (pas avec l'envoi seul d'après une saisie).
  const retry = pushOnly ? { days: [], sessions: [] } : coachRetryOf(state, today)
  const zeros = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, 0]))
  const snap: DirtyState = structuredClone(state.dirty)
  const sending: DirtyState = { days: { ...zeros(retry.days), ...snap.days }, sessions: { ...zeros(retry.sessions), ...snap.sessions }, checkins: snap.checkins }
  const count = Object.keys(sending.days).length + Object.keys(sending.sessions).length + Object.keys(sending.checkins).length
  const payload = buildPayload(state, sending)
  const contexteKey = contexteKeyOf(payload)
  if (count === 0 && contexteKey === state.sync.contexteKey) {
    const sent = await uploadExtras(url, token, early)
    return { ok: true, pushed: 0, pulledSteps, message: sent || 'Tout est à jour' }
  }
  try {
    const r = await post(url, { action: 'push', token, app: 'forge', version: 1, ...payload })
    if (!r.ok) throw new Error(String(r.error ?? 'Erreur'))
    useStore.getState().clearDirty(sending)
    const coach = r.coach as { ok?: boolean; message?: string; info?: string; missing?: { days?: unknown; sessions?: unknown } } | undefined
    // Refusé par le sheet du coach : renvoyé à une prochaine synchro, avec ce qui attendait déjà.
    const missing = coachMissing(coach)
    const before = coachRetryOf(useStore.getState(), today)
    const coachRetry: CoachRetry = {
      days: [...new Set([...before.days.filter((d) => !(d in sending.days)), ...missing.days])],
      sessions: [...new Set([...before.sessions.filter((id) => !(id in sending.sessions)), ...missing.sessions])],
    }
    const later = missing.days.length + missing.sessions.length ? ' · renvoyé à la prochaine synchro' : ''
    const warn = coach && coach.ok === false ? ` (coach : ${coach.message ?? 'erreur'}${later})` : ''
    const info = coach?.info ? ` · ${coach.info}` : ''
    // Les scripts d'avant la version 4 ne renvoient pas leur version à l'envoi.
    const scriptVersion = Number(r.version) || 0
    useStore.getState().setSync({
      lastPushAt: Date.now(),
      lastError: warn ? warn.trim() : null,
      scriptVersion,
      contexteKey,
      coachRetry: coachRetry.days.length + coachRetry.sessions.length ? coachRetry : null,
    })
    const old = scriptVersion < SCRIPT_VERSION ? ' · script à mettre à jour' : ''
    const sent = await uploadExtras(url, token, early)
    return { ok: true, pushed: count, pulledSteps, message: `Synchronisé${warn}${info}${old}${sent ? ` · ${sent}` : ''}` }
  } catch (e) {
    const message = friendlyError(e)
    useStore.getState().setSync({ lastError: message })
    return { ok: false, pushed: 0, pulledSteps, message }
  }
}

/** Au-delà, le navigateur refuse un envoi `keepalive` (64 Ko pour tous les envois en cours). */
const LEAVE_MAX = 60_000
let lastLeave = { body: '', at: 0 }

/**
 * L'app passe en arrière-plan (téléphone verrouillé juste après une saisie) : ce qui attend part tout de suite,
 * en un seul envoi qui survit à la mise en veille, sans relire le sheet. Les modifications restent marquées :
 * la prochaine synchro les renvoie, le script remplace simplement les lignes. Pas pendant une séance (verrouillage
 * entre deux séries). Renvoie le corps envoyé, ou null.
 */
export function pushOnLeave(): string | null {
  const state = useStore.getState()
  if (!isConfigured(state) || !navigator.onLine || state.active) return null
  const payload = buildPayload(state, structuredClone(state.dirty))
  if (dirtyCount(state) === 0 && contexteKeyOf(payload) === state.sync.contexteKey) return null
  const head = { action: 'push', token: state.sync.token, app: 'forge', version: 1 }
  const tooBig = (b: string) => new TextEncoder().encode(b).length > LEAVE_MAX
  let body = JSON.stringify({ ...head, ...payload })
  // Semaine chargée en notes, quelques jours à renvoyer : les données partent sans le contexte de l'agent ni le
  // récap des écarts (le script garde les siens) ; contexteKey n'a pas bougé, la prochaine synchro les renvoie.
  if (tooBig(body)) {
    if (dirtyCount(state) === 0) return null
    body = JSON.stringify({ ...head, ...payload, contexte: undefined, ecarts: undefined })
    if (tooBig(body)) return null
  }
  // 'visibilitychange' puis 'pagehide' à la fermeture : un seul envoi.
  if (body === lastLeave.body && Date.now() - lastLeave.at < 10_000) return null
  lastLeave = { body, at: Date.now() }
  void fetch(state.sync.url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body }).catch(() => {})
  return body
}

/**
 * Message lisible pour une erreur d'envoi : le navigateur ne dit que « Failed to fetch » (« Load failed » sur
 * iPhone). Ailleurs, les messages du script ou de parseResponse, déjà en français.
 */
export function friendlyError(e: unknown, ping = false): string {
  const retry = ping ? '' : ' · nouvel essai au retour dans l’app'
  if ((e as { name?: unknown } | null)?.name === 'AbortError') return `Le script n’a pas répondu à temps${retry}`
  if (e instanceof TypeError) return `Sheet injoignable (pas de réseau ?${ping ? ' ou script pas déployé pour « Tout le monde »' : ''})${retry}`
  return e instanceof Error ? e.message : 'Connexion impossible'
}

const photosText = (n: number) => `${n} photo${n > 1 ? 's' : ''} envoyée${n > 1 ? 's' : ''} à l’agent`

async function blobToBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Photos à envoyer : bilans des 5 dernières semaines, chaque emplacement dont la photo a changé depuis l'envoi. */
export function photosToSend(checkins: State['checkins'], today: ISODate): { checkin: string; date: ISODate; slot: PhotoSlot; photo: string }[] {
  const since = addDays(today, -35)
  const out: { checkin: string; date: ISODate; slot: PhotoSlot; photo: string }[] = []
  for (const c of checkins) {
    if (c.date < since) continue
    const slots: [PhotoSlot, string | undefined][] = [
      ['face', c.photos.face],
      ['profil', c.photos.profil],
      ['dos', c.photos.dos],
      ['myair', c.myair],
    ]
    for (const [slot, photo] of slots) if (photo && c.envoye?.[slot] !== photo) out.push({ checkin: c.id, date: c.date, slot, photo })
  }
  return out
}

/**
 * Photos de bilan pour l'agent du lundi (si tu l'as accepté, script v10) : réduites puis rangées par le script
 * dans un dossier privé de ton Google Drive. Quelques-unes par synchro, pour qu'elle reste rapide.
 */
async function uploadPhotos(url: string, token: string): Promise<number> {
  const st = useStore.getState()
  if (!st.settings.photosAgent || (st.sync.scriptVersion ?? 0) < 10) return 0
  let sent = 0
  for (const p of photosToSend(st.checkins, todayISO()).slice(0, 4)) {
    const blob = await getPhoto(p.photo)
    if (!blob) continue
    const small = p.slot === 'myair' ? await compressImage(blob, 1600, 0.85) : await compressImage(blob, 1024, 0.72)
    const r = await post(url, { action: 'photo_put', token, bilan: p.checkin, date: p.date, pose: p.slot, data: await blobToBase64(small) })
    if (!r.ok) throw new Error(String(r.error ?? 'Envoi de photo impossible'))
    useStore.getState().markPhotoSent(p.checkin, p.slot, p.photo)
    sent++
  }
  return sent
}

async function uploadPhotosSafe(url: string, token: string): Promise<number> {
  try {
    const n = await uploadPhotos(url, token)
    if (useStore.getState().sync.photoError) useStore.getState().setSync({ photoError: null })
    return n
  } catch (e) {
    // On réessaiera à la prochaine synchro, mais l'erreur reste visible (Profil → Google Sheets, bilan).
    useStore.getState().setSync({ photoError: photoErrorText(e) })
    return 0
  }
}

/** Erreur d'envoi de photo en clair : le cas le plus courant est un script sans accès au Drive. */
export function photoErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/drive|autoris|permission|authoriz/i.test(msg))
    return 'Ton script n’a pas accès à ton Google Drive : dans Apps Script, choisis la fonction « setup », touche Exécuter et accepte les autorisations, puis Synchroniser.'
  return `Photos non envoyées : ${friendlyError(e)}`
}

/** Empreinte courte d'un texte (djb2), pour savoir si le contexte a changé depuis le dernier envoi. */
export function hashText(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return `${(h >>> 0).toString(36)}-${text.length}`
}

export function dirtyCount(s: Pick<State, 'dirty'>): number {
  return Object.keys(s.dirty.days).length + Object.keys(s.dirty.sessions).length + Object.keys(s.dirty.checkins).length
}

/** Change à chaque modification, même d'un jour déjà en attente (dirtyCount, lui, compte les jours). */
export function dirtyRev(s: Pick<State, 'dirty'>): number {
  let n = 0
  for (const rec of [s.dirty.days, s.dirty.sessions, s.dirty.checkins]) for (const v of Object.values(rec)) n += v
  return n
}
