// Agent IA du lundi : jeton limité (lire la semaine, déposer des conseils) et contexte envoyé au sheet.
import { findExercise, MUSCLE_LABEL, normalize } from '../data/exercises.ts'
import { addDays, startOfWeek } from './date.ts'
import { GOALS, MEAL_LABEL, ageFrom } from './nutrition.ts'
import { latestWeight } from './body.ts'
import { isWorkSet, setLabel, setsByMuscle } from './training.ts'
import { parseMacroProposal } from './macroProposal.ts'
import { sessionForNote } from './agentNotes.ts'
import type { AiAdvice, AppData, ISODate, ProgramChange, ProgramChangeType, ReviewDecision, SetType } from './types.ts'

/** SHA-256("forge-ia:" + jeton) en base64 URL, 24 caractères : le même calcul que le script (tokenIa_). */
export async function tokenIa(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`forge-ia:${token}`)))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').slice(0, 24)
}

/** Lien à donner à l'agent : l'URL du script avec le jeton limité (jamais le jeton principal). */
export async function agentLink(url: string, token: string): Promise<string> {
  return `${url}${url.includes('?') ? '&' : '?'}token=${await tokenIa(token)}`
}

const LINK_WORDS = new Set(['a', 'au', 'aux', 'la', 'le', 'les', 'l', 'de', 'du', 'des', 'd', 'en', 'et', 'avec', 'sur'])
const words = (name: string) =>
  normalize(name)
    .split(' ')
    .filter((w) => w && !LINK_WORDS.has(w))
    .sort()
    .join(' ')

/** Même exercice ou même séance à l'écriture près : sans accents ni casse, mots dans n'importe quel ordre. */
export function sameName(a: string, b: string): boolean {
  if (normalize(a) === normalize(b)) return true
  const wa = words(a)
  return !!wa && wa === words(b)
}

/**
 * Conseil de l'agent pour cet exercice, pendant les deux semaines qui suivent son bilan : même nom
 * (sans accents ni casse), ou mêmes mots dans un autre ordre (« Développé couché smith »).
 */
export function exerciseAdviceFor(c: AiAdvice | null, exerciseName: string, today: ISODate): string | null {
  if (!c?.exercices?.length || today > addDays(c.semaine, 14)) return null
  const key = normalize(exerciseName)
  const exact = c.exercices.find((x) => normalize(x.nom) === key)
  if (exact) return exact.conseil
  const loose = words(exerciseName)
  return (loose && c.exercices.find((x) => words(x.nom) === loose)?.conseil) || null
}

/** Conseils renvoyés par le script (onglet « Conseils IA »), nettoyés ; null s'il n'y en a pas. */
export function parseConseils(raw: unknown): AiAdvice | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as { semaine?: unknown; date?: unknown; texte?: unknown; exercices?: unknown }
  const semaine = String(c.semaine ?? '')
  const texte = String(c.texte ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(semaine) || !texte) return null
  const exercices = (Array.isArray(c.exercices) ? c.exercices : [])
    .map((x: { nom?: unknown; conseil?: unknown } | null) => ({ nom: String(x?.nom ?? '').trim(), conseil: String(x?.conseil ?? '').trim() }))
    .filter((x) => x.nom && x.conseil)
  const programme = parseProgramChanges((c as { programme?: unknown }).programme)
  const macros = parseMacroProposal((c as { macros?: unknown }).macros)
  return { semaine, date: String(c.date ?? ''), texte, exercices, ...(programme.length ? { programme } : {}), ...(macros ? { macros } : {}) }
}

const CHANGE_TYPES: ProgramChangeType[] = ['series', 'reps', 'rir', 'ajouter', 'retirer', 'remplacer']

/** Changements de programme renvoyés par le script, gardés seulement s'ils sont complets. */
export function parseProgramChanges(raw: unknown): ProgramChange[] {
  if (!Array.isArray(raw)) return []
  const txt = (v: unknown) => (v == null ? '' : String(v).trim())
  const out: ProgramChange[] = []
  for (const x of raw as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object') continue
    const type = txt(x.type) as ProgramChangeType
    const c: ProgramChange = { type, seance: txt(x.seance), exercice: txt(x.exercice), pourquoi: txt(x.pourquoi) }
    const series = Math.round(Number(x.series))
    if (series >= 1 && series <= 10) c.series = series
    for (const k of ['reps', 'rir', 'par', 'apres', 'muscle'] as const) if (txt(x[k])) c[k] = txt(x[k])
    if (!CHANGE_TYPES.includes(type) || !c.seance || !c.exercice) continue
    if ((type === 'series' && !c.series) || (type === 'reps' && !c.reps) || (type === 'rir' && !c.rir) || (type === 'remplacer' && !c.par)) continue
    out.push(c)
  }
  return out.slice(0, 8)
}

function volumeByMuscle(sessions: AppData['sessions'], custom: AppData['customExercises'], today: ISODate) {
  const week = setsByMuscle(sessions, today, 7, custom)
  const month = setsByMuscle(sessions, today, 28, custom)
  const out: Record<string, { semaine: number; moyenne4sem: number }> = {}
  for (const [m, n] of month) {
    if (m === 'cardio') continue
    out[MUSCLE_LABEL[m]] = { semaine: week.get(m) ?? 0, moyenne4sem: Math.round((n / 4) * 10) / 10 }
  }
  return out
}

/** Une note écrite dans l'app, telle que l'agent la reçoit. */
export interface AgentNote {
  date: ISODate
  /**
   * Où elle a été écrite : « Ressenti du jour », « Séance Lower B », « Curl marteau · Lower B », « Bilan »,
   * « Compte rendu de séance Lower B », « Compte rendu de la journée », « Repas en photo (dîner) ».
   */
  ou: string
  texte: string
  /** Note d'exercice : les séries de travail faites ce jour-là (« 14 × 10, 14 × 9 (échec) »), pour relier la note à la perf. */
  series?: string
  /** Note d'exercice : l'exercice du programme qu'il a remplacé ce jour-là (machine prise, rattrapage). */
  remplace?: string
  /** Compte rendu dicté dont il a appliqué la réponse de l'agent de nuit : l'essentiel est déjà recopié dans ses notes du jour. */
  dicte?: 'appliqué'
}

type NoteKind = 'dicte' | 'seance' | 'exercice' | 'jour' | 'bilan' | 'repas'

const NOTE_MAX = 300
/** Semaine analysée (et jours d'après) : presque en entier, selon la sorte de note. */
const FRESH_MAX: Record<NoteKind, number> = { dicte: 1500, seance: 1500, exercice: 500, jour: 400, bilan: 600, repas: 200 }
/** Semaines d'avant : le fil, en bref (assez pour voir ce qui revient). */
const OLD_MAX = 160
/**
 * Mesuré en JSON : le contexte tient dans une seule cellule du sheet (50 000 caractères au plus), environ 35 000
 * pour une semaine très remplie avec un programme de 4 séances. Avec 3 jours et 2 séances à renvoyer, l'envoi en
 * quittant l'app passe alors 60 000 (62-66 000) : il part sans le contexte (pushOnLeave), la synchro suivante l'envoie.
 */
const NOTES_BUDGET = 32000
/** Au-delà de 50 000 caractères, la cellule refuse le contexte et toute la synchro échoue : on garde de la marge. */
const CONTEXTE_MAX = 45000

const clip = (t: string, max = NOTE_MAX) => {
  const x = t.trim().replace(/\s+/g, ' ')
  return x.length > max ? `${x.slice(0, max - 1)}…` : x
}

/** Lundi de la dernière semaine complète : le même le dimanche soir et le lundi matin. */
export function analysedWeekStart(today: ISODate): ISODate {
  return addDays(startOfWeek(addDays(today, 1)), -7)
}

const SET_SUFFIX: Partial<Record<SetType, string>> = { echec: ' (échec)', degressive: ' (dégressive)' }

/**
 * Tout ce que tu as écrit ou dicté ces dernières semaines, du plus récent au plus ancien : notes de séance et
 * d'exercice, ressenti du jour, bilans, comptes rendus et légendes des photos de repas. L'agent du lundi s'appuie
 * dessus (douleur, fatigue, machine prise…). La semaine analysée arrive presque en entier, les semaines d'avant
 * en bref.
 */
export function recentNotes(
  s: Pick<AppData, 'sessions' | 'daylogs' | 'checkins' | 'customExercises'> & Partial<Pick<AppData, 'agentNotes' | 'agentNotesVu'>>,
  today: ISODate,
  days = 28,
): AgentNote[] {
  const since = addDays(today, -days)
  const fresh = analysedWeekStart(today)
  const inRange = (d: ISODate) => d >= since && d <= today
  const all: { kind: NoteKind; note: AgentNote }[] = []
  const sessions = s.sessions.filter((x) => !x.imported && inRange(x.date)).sort((a, b) => a.startedAt - b.startedAt)
  for (const x of sessions) {
    if (x.note?.trim()) all.push({ kind: 'seance', note: { date: x.date, ou: `Séance ${x.name}`, texte: x.note } })
    for (const ex of x.exercises) {
      if (!ex.note?.trim()) continue
      const exo = findExercise(ex.exerciseId, s.customExercises)
      // Séries de travail seulement : un échauffement se lirait comme une baisse de perf.
      const series = ex.sets
        .filter(isWorkSet)
        .map((st) => setLabel(st, exo.kind) + (SET_SUFFIX[st.type] ?? ''))
        .join(', ')
      const remplace = ex.replacedFrom
        ? findExercise(ex.replacedFrom, s.customExercises).name
        : ex.pour && !sameName(ex.pour.target, exo.name)
          ? ex.pour.target
          : ''
      all.push({
        kind: 'exercice',
        note: {
          date: x.date,
          ou: `${exo.name} · ${x.name}${ex.pour ? ` (rattrapage ${ex.pour.session})` : ''}`,
          texte: ex.note,
          ...(series ? { series } : {}),
          ...(remplace ? { remplace } : {}),
        },
      })
    }
  }
  for (const log of Object.values(s.daylogs)) {
    if (inRange(log.date) && log.note?.trim()) all.push({ kind: 'jour', note: { date: log.date, ou: 'Ressenti du jour', texte: log.note } })
  }
  for (const c of s.checkins) {
    if (inRange(c.date) && c.note?.trim()) all.push({ kind: 'bilan', note: { date: c.date, ou: 'Bilan', texte: c.note } })
  }
  // Comptes rendus dictés et légendes des photos de repas (pour l'agent de nuit) : l'agent du lundi les lit aussi.
  for (const n of s.agentNotes ?? []) {
    // Copie du compte rendu écrit sur la séance : la note de séance l'apporte déjà.
    if (n.fromSessionNote || !inRange(n.date) || !n.text.trim()) continue
    if (n.kind === 'repas') {
      all.push({ kind: 'repas', note: { date: n.date, ou: `Repas en photo (${MEAL_LABEL[n.meal ?? 'diner'].toLowerCase()})`, texte: n.text } })
      continue
    }
    const session = n.kind === 'seance' ? sessionForNote(n, s.sessions) : null
    const ou = n.kind === 'seance' ? `Compte rendu de séance${session ? ` ${session.name}` : ''}` : 'Compte rendu de la journée'
    const dicte = s.agentNotesVu?.[n.id] === 'applique' ? { dicte: 'appliqué' as const } : {}
    all.push({ kind: 'dicte', note: { date: n.date, ou, texte: n.text, ...dicte } })
  }
  // Du plus récent au plus ancien (tri stable : dans une journée, les séances gardent leur ordre).
  all.sort((a, b) => b.note.date.localeCompare(a.note.date))
  const picked = new Map<number, AgentNote>()
  let size = 0
  // Une note qui ne tient plus est sautée : les suivantes, plus courtes, passent encore.
  const take = (i: number, n: AgentNote) => {
    const cost = JSON.stringify(n).length + 1
    if (size + cost > NOTES_BUDGET) return
    size += cost
    picked.set(i, n)
  }
  // 1. La semaine analysée (et les jours d'après), presque en entier.
  all.forEach(({ kind, note }, i) => {
    if (note.date >= fresh) take(i, { ...note, texte: clip(note.texte, FRESH_MAX[kind]) })
  })
  // 2. Ce qui n'a pas tenu de cette semaine-là, en bref (le compte rendu du lundi d'une semaine chargée…).
  all.forEach(({ note }, i) => {
    if (note.date >= fresh && !picked.has(i)) take(i, { ...note, texte: clip(note.texte, OLD_MAX) })
  })
  // 3. Les semaines d'avant, en bref et sans les légendes de repas.
  all.forEach(({ kind, note }, i) => {
    if (note.date < fresh && kind !== 'repas') take(i, { ...note, texte: clip(note.texte, OLD_MAX) })
  })
  // Toujours du plus récent au plus ancien : la semaine analysée d'abord.
  return all.flatMap((_, i) => picked.get(i) ?? [])
}

const REVIEW_STATE: Record<ReviewDecision['decision'], string> = { applied: 'appliquées', kept: 'gardé les siennes', seen: 'vu (rien à changer)' }

/**
 * Ce que tu as fait des macros proposées ces 5 dernières semaines, par l'agent ou par le bilan du lundi de
 * l'app (clé : la semaine analysée, comme les conseils de l'agent).
 */
function macroDecisions(s: Pick<AppData, 'reviews' | 'macrosVu'>, today: ISODate) {
  const since = addDays(today, -35)
  const agent = Object.entries(s.macrosVu ?? {})
    .filter(([semaine]) => semaine >= since)
    .map(([semaine, etat]) => ({ semaine, par: 'agent', etat: etat === 'applique' ? 'appliquées' : 'gardé les siennes' }))
  const app = Object.entries(s.reviews ?? {})
    .filter(([lundi, r]) => lundi >= since && r.source !== 'agent')
    .map(([lundi, r]) => ({ semaine: addDays(lundi, -7), par: 'bilan de l’app', etat: REVIEW_STATE[r.decision], ecartKcal: r.deltaKcal }))
  return [...agent, ...app].sort((a, b) => b.semaine.localeCompare(a.semaine))
}

/** Ce que l'agent doit savoir en plus des chiffres du jour : objectif, cibles, programme, tes notes. */
export function buildContexte(
  s: Pick<
    AppData,
    'profile' | 'targets' | 'routines' | 'customExercises' | 'weighins' | 'sessions' | 'daylogs' | 'checkins' | 'programmeVu' | 'reviews' | 'macrosVu'
  > &
    Partial<Pick<AppData, 'agentNotes' | 'agentNotesVu'>>,
  today: ISODate,
) {
  const w = latestWeight(s.weighins)
  const ctx = {
    objectif: GOALS[s.profile.goal].label,
    // Ce que tu vises, en tes mots (Profil → Mon profil → Mon projet).
    projet: s.profile.projet?.trim() ? clip(s.profile.projet).slice(0, NOTE_MAX) : null,
    sexe: s.profile.sex === 'H' ? 'homme' : 'femme',
    age: ageFrom(s.profile.birthYear, new Date(`${today}T12:00:00`)),
    tailleCm: s.profile.heightCm,
    poids: w ? { kg: w.kg, date: w.date } : null,
    pasParJourDeclares: s.profile.stepsPerDay ?? null,
    seancesParSemaine: s.profile.sessionsPerWeek ?? null,
    objectifs: {
      jourOn: s.targets.base,
      jourOff: s.targets.rest,
      pas: s.targets.steps,
      fibres: s.targets.fiber,
      cardioCoach: s.targets.cardioNote ?? null,
    },
    // Tes séances dans l'app, avec les noms exacts que l'agent reprend pour proposer des changements.
    programme: s.routines.map((r) => ({
      seance: r.name,
      jourCoach: r.coachDay ?? null,
      comptePour: r.countsFor ?? null,
      exercices: r.items.map((it) => {
        const exo = findExercise(it.exerciseId, s.customExercises)
        return { nom: exo.name, muscle: MUSCLE_LABEL[exo.muscle], series: it.sets, reps: it.reps || null, rir: it.rir || null, ...(it.superset ? { superset: it.superset } : {}) }
      }),
    })),
    // Séries effectives par muscle : les 7 derniers jours et la moyenne des 4 dernières semaines.
    volumeParMuscle: volumeByMuscle(s.sessions, s.customExercises, today),
    // Ce que tu as fait de ses changements de programme ces 5 dernières semaines (appliqués ou ignorés).
    decisionsProgramme: Object.entries(s.programmeVu ?? {})
      .filter(([k]) => k.slice(0, 10) >= addDays(today, -35))
      .map(([k, etat]) => {
        const [type, seance, exercice, series, reps, rir, par] = JSON.parse(k.slice(11)) as (string | number | null)[]
        return { semaine: k.slice(0, 10), etat: etat === 'applique' ? 'appliqué' : 'ignoré', type, seance, exercice, series, reps, rir, par }
      }),
    // Ce que tu as fait des macros proposées (par l'agent ou par le bilan du lundi de l'app).
    decisionsMacros: macroDecisions(s, today),
    notes: recentNotes(s, today),
  }
  // Une seule cellule du sheet : au-delà de 50 000 caractères, l'envoi échoue et bloque toute la synchro.
  while (JSON.stringify(ctx).length > CONTEXTE_MAX && ctx.notes.length) ctx.notes.pop()
  return ctx
}
