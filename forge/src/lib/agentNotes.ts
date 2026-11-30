import type { AgentFood, AgentNote, AgentNoteResult, DayLog, Exercise, ISODate, MealId, Session } from './types.ts'
import { findExercise, normalize } from '../data/exercises.ts'
import { fmt } from './format.ts'
import { addDays } from './date.ts'

/**
 * Notes pour l'agent de nuit : une photo de repas ou un compte rendu dicté part dans le sheet ; la nuit,
 * l'agent (tâche programmée sur l'abonnement Claude) y dépose sa réponse, que l'app applique d'un geste.
 */

const MEALS: MealId[] = ['petit_dej', 'dejeuner', 'collation', 'diner']

/** Empreinte de ce qui part au sheet : une note modifiée repart (et sera retraitée). */
export function noteKey(n: AgentNote): string {
  const text = JSON.stringify([n.date, n.kind, n.meal ?? null, n.sessionId ?? null, n.text.trim(), n.photo ?? null])
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return `${(h >>> 0).toString(36)}-${text.length}`
}

export function notesToSend(notes: AgentNote[]): AgentNote[] {
  return notes.filter((n) => (n.text.trim() || n.photo) && n.sent !== noteKey(n))
}

const num = (v: unknown): number => {
  if (v === '' || v == null || typeof v === 'boolean') return NaN
  return Number(typeof v === 'string' ? v.replace(',', '.').trim() : v)
}
const range = (v: unknown, lo: number, hi: number): number | null => {
  const f = num(v)
  return f >= lo && f <= hi ? f : null
}
const txt = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n)
const r1 = (f: number) => Math.round(f * 10) / 10
const isoOk = (s: unknown): s is ISODate => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** Réponse de l'agent (clés du sheet, en français) → réponse de l'app ; null si rien d'utilisable. */
export function parseNoteResult(id: string, at: string, raw: unknown): AgentNoteResult | null {
  let x = raw
  if (typeof x === 'string') {
    try {
      x = JSON.parse(x)
    } catch {
      return null
    }
  }
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const o = x as Record<string, unknown>
  const pick = (a: Record<string, unknown>, k1: string, k2: string) => (a[k1] != null ? a[k1] : a[k2])
  const foods: AgentFood[] = (Array.isArray(o.aliments) ? o.aliments : [])
    .map((v): AgentFood | null => {
      if (!v || typeof v !== 'object') return null
      const a = v as Record<string, unknown>
      const name = txt(a.nom, 80)
      const g = range(a.grammes, 1, 3000)
      const P = range(pick(a, 'proteines', 'protein'), 0, 500)
      const G = range(pick(a, 'glucides', 'carbs'), 0, 1500)
      const L = range(pick(a, 'lipides', 'fat'), 0, 500)
      if (!name || g == null || P == null || G == null || L == null) return null
      const fib = range(pick(a, 'fibres', 'fiber'), 0, 150)
      const calc = Math.round(4 * P + 4 * G + 9 * L + 2 * (fib ?? 0))
      const kcal = range(a.kcal, 0, 10000)
      const f: AgentFood = {
        name,
        grams: Math.round(g),
        n: { kcal: kcal != null && kcal >= calc * 0.85 - 20 && kcal <= g * 9.5 ? Math.round(kcal) : calc, protein: r1(P), carbs: r1(G), fat: r1(L), ...(fib != null ? { fiber: r1(fib) } : {}) },
      }
      if (MEALS.includes(a.repas as MealId)) f.meal = a.repas as MealId
      if (isoOk(a.date)) f.date = a.date
      if (a.doublon === true || a.doublon === 'true') f.duplicate = true
      return f
    })
    .filter((f): f is AgentFood => !!f)
    .slice(0, 20)
  const out: AgentNoteResult = { id, at, summary: txt(o.resume, 800), foods }
  const j = o.jour && typeof o.jour === 'object' ? (o.jour as Record<string, unknown>) : null
  if (j) {
    const day: NonNullable<AgentNoteResult['day']> = {}
    const sleep = range(j.sommeil, 0, 16)
    if (sleep != null) day.sleepH = r1(sleep)
    const int = (v: unknown, lo: number, hi: number) => {
      const f = range(v, lo, hi)
      return f == null ? undefined : Math.round(f)
    }
    const q = int(j.qualiteSommeil, 1, 10)
    if (q != null) day.sleepQ = q
    const e = int(j.energie, 1, 10)
    if (e != null) day.energy = e
    const m = int(j.motivation, 1, 10)
    if (m != null) day.motivation = m
    const sa = int(j.satiete, 1, 10)
    if (sa != null) day.satiety = sa
    const d = int(j.digestion, 0, 7)
    if (d != null) day.digestion = d
    const w = range(j.eau, 0, 8)
    if (w != null) day.waterL = Math.round(w * 4) / 4
    const note = txt(j.note, 300)
    if (note) day.note = note
    if (Object.keys(day).length) out.day = day
  }
  const se = o.seance && typeof o.seance === 'object' ? (o.seance as Record<string, unknown>) : null
  if (se) {
    const note = txt(se.note, 400)
    const exercises = (Array.isArray(se.exercices) ? se.exercices : [])
      .map((v) => (v && typeof v === 'object' ? { name: txt((v as Record<string, unknown>).nom, 80), note: txt((v as Record<string, unknown>).note, 200) } : null))
      .filter((e): e is { name: string; note: string } => !!e && !!e.name && !!e.note)
      .slice(0, 15)
    if (note || exercises.length) out.session = { ...(note ? { note } : {}), exercises }
  }
  const c = o.cardio && typeof o.cardio === 'object' ? (o.cardio as Record<string, unknown>) : null
  const minutes = c ? range(c.minutes, 1, 400) : null
  if (c && minutes != null) out.cardio = { type: txt(c.type, 40) || 'Cardio', minutes: Math.round(minutes) }
  if (!out.summary && !foods.length && !out.day && !out.session && !out.cardio) return null
  return out
}

type DayFields = Omit<NonNullable<AgentNoteResult['day']>, 'note'>
const DAY_LABELS: { k: keyof DayFields; label: (v: number) => string }[] = [
  { k: 'sleepH', label: (v) => `Sommeil ${fmt(v, 1)} h` },
  { k: 'sleepQ', label: (v) => `Qualité du sommeil ${v}/10` },
  { k: 'energy', label: (v) => `Énergie ${v}/10` },
  { k: 'motivation', label: (v) => `Motivation ${v}/10` },
  { k: 'satiety', label: (v) => `Satiété ${v}/10` },
  { k: 'digestion', label: (v) => `Digestion ${v}` },
  { k: 'waterL', label: (v) => `Eau ${fmt(v, 2)} L` },
]

/**
 * Ce que la réponse ajoute au ressenti du jour : seulement les cases encore vides (ce que tu as noté
 * toi-même gagne), et la note à la suite de la tienne.
 */
export function dayPatch(day: AgentNoteResult['day'], cur: DayLog | undefined): { patch: Partial<Omit<DayLog, 'date' | 'at'>>; labels: string[] } {
  const patch: Partial<Omit<DayLog, 'date' | 'at'>> = {}
  const labels: string[] = []
  if (!day) return { patch, labels }
  for (const { k, label } of DAY_LABELS) {
    const v = day[k]
    if (v == null || (cur && cur[k] != null)) continue
    patch[k] = v
    labels.push(label(v))
  }
  const note = day.note?.trim()
  if (note && !(cur?.note ?? '').includes(note)) {
    patch.note = cur?.note?.trim() ? `${cur.note.trim()} · ${note}` : note
    labels.push(`Note : « ${note} »`)
  }
  return { patch, labels }
}

/** Exercice de la séance désigné par l'agent (nom exact, sinon le plus proche). */
export function matchSessionExercise(session: Session, name: string, custom: Exercise[]): string | null {
  const key = normalize(name)
  const list = session.exercises.map((e) => ({ uid: e.uid, n: normalize(findExercise(e.exerciseId, custom).name) }))
  const exact = list.find((e) => e.n === key)
  if (exact) return exact.uid
  const words = key.split(' ').filter((w) => w.length > 2)
  let best: { uid: string; score: number } | null = null
  for (const e of list) {
    const score = words.filter((w) => e.n.includes(w)).length / Math.max(1, words.length)
    if (score >= 0.6 && (!best || score > best.score)) best = { uid: e.uid, score }
  }
  return best?.uid ?? null
}

/**
 * Notes de séance de l'agent : chacune sur son exercice (nom exact ou le plus proche), le reste dans la
 * note de séance. Ce que tu avais écrit reste, la réponse vient à la suite.
 */
export function applySessionNotes(s: Session, r: NonNullable<AgentNoteResult['session']>, custom: Exercise[]): Session {
  let exercises = s.exercises
  const unmatched: string[] = []
  for (const e of r.exercises) {
    const uid = matchSessionExercise(s, e.name, custom)
    if (uid) exercises = exercises.map((x) => (x.uid === uid ? { ...x, note: appendNote(x.note, e.note) } : x))
    else unmatched.push(`${e.name} : ${e.note}`)
  }
  const note = [r.note ?? '', ...unmatched].reduce((acc, x) => appendNote(acc, x), s.note ?? '')
  return { ...s, exercises, note }
}

/** Ce qu'on garde d'une réponse au moment de l'appliquer (tout, par défaut). */
export interface AgentNotePick {
  /** Aliments cochés, dans l'ordre de la réponse (par défaut : tous sauf les doublons probables). */
  foods?: boolean[]
  day?: boolean
  session?: boolean
  cardio?: boolean
}

/** Ajoute une phrase à une note existante, sans la répéter. */
export function appendNote(cur: string | undefined, add: string): string {
  const a = add.trim()
  const c = (cur ?? '').trim()
  if (!a || c.includes(a)) return c
  return c ? `${c} · ${a}` : a
}

/**
 * Séance à laquelle rattacher un compte rendu : celle choisie si elle est bien de ce jour-là, sinon la
 * dernière du jour. La copie du compte rendu d'une séance ne va qu'à sa séance (supprimée : à aucune).
 */
export function sessionForNote(note: Pick<AgentNote, 'sessionId' | 'date' | 'fromSessionNote'>, sessions: Session[]): Session | null {
  if (note.fromSessionNote) return sessions.find((x) => x.id === note.sessionId) ?? null
  if (note.sessionId) {
    const s = sessions.find((x) => x.id === note.sessionId)
    if (s && s.date === note.date) return s
  }
  return [...sessions].filter((s) => s.date === note.date).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null
}

/** Comptes rendus (kind 'seance') rattachés à cette séance, du plus ancien au plus récent. */
export function notesForSession(notes: AgentNote[], session: Session, sessions: Session[]): AgentNote[] {
  return notes.filter((n) => n.kind === 'seance' && sessionForNote(n, sessions)?.id === session.id).sort((a, b) => a.createdAt - b.createdAt)
}

/**
 * « compte rendu à faire » : séance faite dans l'app ces 2 derniers jours (comme « Écrire le compte rendu »
 * dans Détail), sans compte rendu écrit sur la séance ni dicté depuis Noter.
 */
export function debriefMissing(s: Session, notes: AgentNote[], sessions: Session[], today: ISODate): boolean {
  if (s.imported || s.note?.trim() || s.date < addDays(today, -2)) return false
  return !notesForSession(notes, s, sessions).some((n) => !n.fromSessionNote && n.text.trim())
}

export type DebriefMirrorOp = { op: 'add'; text: string } | { op: 'update'; id: string; text: string } | { op: 'delete'; id: string } | { op: 'none' }

const squash = (t: string) => t.replace(/\s+/g, ' ').trim()

/** Séparateurs d'une note de séance : le « · » d'appendNote, un retour à la ligne (Détail, Noter → « Séance · … »). */
const NOTE_SEP = /( · |[ \t\r]*\n\s*)/

/**
 * Retire de la note de séance chaque morceau (« a · b ») ajouté par appendNote, en partant de la fin. Ce que
 * Marc a écrit à la suite, après un « · » ou un retour à la ligne, reste avec ses propres séparateurs.
 */
function stripPieces(text: string, pieces: string[]): string {
  // split avec le séparateur capturé : morceau, séparateur, morceau…
  const parts = text.split(NOTE_SEP)
  const segs = parts.filter((_, i) => i % 2 === 0)
  const seps = parts.filter((_, i) => i % 2 === 1)
  for (const p of pieces) {
    const ps = p
      .split(NOTE_SEP)
      .filter((_, i) => i % 2 === 0)
      .map((x) => x.trim())
    for (let i = segs.length - ps.length; i >= 0; i--) {
      if (ps.every((x, k) => segs[i + k].trim() === x)) {
        segs.splice(i, ps.length)
        // Le séparateur d'avant est venu avec le morceau ; en tête de note, c'est celui d'après qui part.
        seps.splice(Math.max(0, i - 1), ps.length)
        break
      }
    }
  }
  return segs
    .map((x, i) => (i ? seps[i - 1] : '') + x)
    .join('')
    .trim()
}

/**
 * Ce que les réponses appliquées de l'agent de nuit (notes dictées, pas la copie) ont écrit dans la note de
 * cette séance : sa note de séance et les notes d'exercices qu'il n'a pas pu ranger.
 */
function agentPieces(session: Session, notes: AgentNote[], vu: Record<string, 'applique' | 'ignore'>, results: Record<string, AgentNoteResult>, sessions: Session[]): string[] {
  const out: string[] = []
  for (const n of notes) {
    const r = results[n.id]?.session
    if (n.fromSessionNote || n.kind === 'repas' || vu[n.id] !== 'applique' || !r) continue
    if (sessionForNote(n, sessions)?.id !== session.id) continue
    for (const p of [r.note ?? '', ...r.exercises.map((e) => `${e.name} : ${e.note}`)]) if (p.trim()) out.push(p.trim())
  }
  return out
}

/**
 * Le compte rendu écrit sur la séance (Session.note) recopié pour l'agent de nuit, en une seule note
 * `fromSessionNote`. Rien pour une séance importée ou hors des 7 jours que l'agent regarde ; plus rien une
 * fois sa réponse appliquée ou ignorée (la suite reste dans la séance, que le bilan du lundi lit). Ce que
 * l'agent lui-même a écrit dans la séance (réponse à une note dictée) ne lui repart pas.
 */
export function debriefMirrorOp(
  session: Session,
  notes: AgentNote[],
  vu: Record<string, 'applique' | 'ignore'>,
  today: ISODate,
  results: Record<string, AgentNoteResult> = {},
  sessions: Session[] = [session],
): DebriefMirrorOp {
  if (session.imported || session.date < addDays(today, -6)) return { op: 'none' }
  const mirror = notes.find((n) => n.fromSessionNote && n.sessionId === session.id)
  if (mirror && vu[mirror.id]) return { op: 'none' }
  const note = (session.note ?? '').trim()
  const pieces = note ? agentPieces(session, notes, vu, results, sessions) : []
  const text = pieces.length ? stripPieces(note, pieces) : note
  if (!text) return mirror ? { op: 'delete', id: mirror.id } : { op: 'none' }
  if (!mirror) return { op: 'add', text }
  return squash(mirror.text) === squash(text) ? { op: 'none' } : { op: 'update', id: mirror.id, text }
}

/**
 * Ce que la réponse ajoute au ressenti du jour. Sans séance notée ce jour-là, les notes de séance de l'agent
 * y vont aussi (sinon elles seraient perdues).
 */
export function resultDay(r: AgentNoteResult, hasSession: boolean): AgentNoteResult['day'] {
  if (!r.session || hasSession) return r.day
  const note = [r.day?.note ?? '', r.session.note ?? '', ...r.session.exercises.map((e) => `${e.name} : ${e.note}`)]
    .reduce((acc, x) => appendNote(acc, x), '')
    .slice(0, 600)
  return { ...(r.day ?? {}), note }
}

/**
 * Ce que la réponse ajoute à la séance. Pour la copie du compte rendu écrit sur la séance, seulement les
 * notes par exercice : sa note de séance redirait, avec d'autres mots, un texte déjà dans la séance.
 */
export function sessionPart(r: AgentNoteResult, note: Pick<AgentNote, 'fromSessionNote'>): AgentNoteResult['session'] {
  if (!r.session) return undefined
  if (note.fromSessionNote) return r.session.exercises.length ? { exercises: r.session.exercises } : undefined
  return r.session
}

export type NoteStatus = 'tel' | 'envoye' | 'reponse' | 'applique' | 'ignore'

/** Où en est une note : sur le téléphone, envoyée, réponse arrivée, appliquée ou ignorée. */
export function noteStatus(n: AgentNote, results: Record<string, AgentNoteResult>, vu: Record<string, 'applique' | 'ignore'>): NoteStatus {
  if (vu[n.id] === 'applique') return 'applique'
  if (vu[n.id] === 'ignore') return 'ignore'
  if (results[n.id]) return 'reponse'
  if (n.sent === noteKey(n)) return 'envoye'
  return 'tel'
}

export const NOTE_KIND_LABEL: Record<AgentNote['kind'], string> = { repas: 'Photo de repas', seance: 'Compte rendu de séance', journee: 'Compte rendu de la journée' }
