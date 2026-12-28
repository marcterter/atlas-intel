// Programme Upper / Lower en deux formats (décembre 2026), installé d'un geste dans l'onglet Séance :
// Upper A/B et Lower A/B (bras en fin d'Upper), plus leurs versions « bis » (Upper sans bras, bras
// faits au début du Lower du lendemain). Chaque exercice reprend celui que tu utilises déjà quand il
// existe, pour garder ton historique de charges et les suggestions de progression.
import { EXERCISES, findExercise, normalize } from '../data/exercises.ts'
import { guessEquipment, guessKind } from './coach.ts'
import { uid } from './id.ts'
import type { Exercise, Muscle, Routine, RoutineItem, Session } from './types.ts'

interface PackExercise {
  /** Règles dans l'ordre de préférence : tous les morceaux doivent être dans le nom (sans accents). */
  find: string[][]
  not?: string[]
  /** Exercice de l'app à prendre si tu n'en as pas déjà fait un qui correspond. */
  id?: string
  /** Sinon, exercice créé à ton nom. */
  name: string
  muscle: Muscle
}

interface PackItem {
  ex: PackExercise
  sets: number
  reps: string
  rir?: string
  rest: number
  /** Même lettre = enchaînés (superset ou alternance poussée / tirage). */
  group?: string
  note?: string
}

const X = {
  ecarteHalteres: { find: [['ecart', 'haltere']], not: ['poulie', 'machine'], id: 'ecarte-halteres', name: 'Écarté haltères', muscle: 'pectoraux' },
  inclineSmith: { find: [['incline', 'smith']], id: 'di-smith', name: 'Développé incliné Smith', muscle: 'pectoraux' },
  tirageVertical: { find: [['tirage', 'vertical'], ['lat pulldown']], not: ['unilat', 'serre', 'machine', 'neutre'], id: 'tirage-vertical', name: 'Tirage vertical', muscle: 'dos' },
  chestPress: { find: [['chest press'], ['presse', 'pec']], not: ['inclin'], id: 'chest-press', name: 'Chest press machine', muscle: 'pectoraux' },
  rowingSmith: {
    find: [['rowing', 'smith', 'appui'], ['rowing', 'smith', 'poitrine'], ['rowing', 'smith', 'chest'], ['rowing', 'poitrine'], ['rowing', 'appui'], ['chest supported']],
    not: ['haltere', 'unilat', 'machine uni'],
    name: 'Rowing poitrine appuyée Smith',
    muscle: 'dos',
  },
  kelso: { find: [['kelso'], ['shrug', 'penche'], ['shrug', 'milieu'], ['shrug', 'appui'], ['shrug', 'poitrine']], name: 'Kelso shrug', muscle: 'trapezes' },
  latHalteres: { find: [['elevation', 'lateral', 'haltere'], ['elevation', 'lateral']], not: ['poulie', 'cable', 'machine', 'cuff'], id: 'elev-lat-halteres', name: 'Élévations latérales haltères', muscle: 'epaules' },
  latPoulie: { find: [['elevation', 'lateral', 'poulie'], ['elevation', 'cuff'], ['elevation', 'lateral', 'cable']], id: 'elev-lat-poulie', name: 'Élévations latérales poulie', muscle: 'epaules' },
  oiseau: { find: [['oiseau'], ['reverse pec'], ['arriere', 'epaule']], not: ['poulie'], id: 'oiseau', name: 'Oiseau haltères', muscle: 'epaules' },
  curlPupitre: { find: [['curl', 'pupitre']], id: 'curl-pupitre', name: 'Curl pupitre', muscle: 'biceps' },
  extUni: { find: [['extension', 'unilat'], ['extension', 'cuff']], not: ['nuque', 'overhead'], id: 'ext-uni-poulie', name: 'Extension triceps unilatérale poulie', muscle: 'triceps' },
  marteauCorde: { find: [['marteau', 'corde'], ['marteau', 'poulie'], ['hammer', 'rope']], name: 'Curl marteau corde', muscle: 'biceps' },
  overhead: { find: [['nuque', 'poulie'], ['overhead'], ['nuque', 'corde']], not: ['haltere'], id: 'ext-nuque-poulie', name: 'Extension nuque poulie', muscle: 'triceps' },
  ecartePoulie: { find: [['ecart', 'poulie', 'assis'], ['ecart', 'poulie']], not: ['haute', 'basse', 'couche'], id: 'ecarte-poulie-banc', name: 'Écarté poulie sur banc', muscle: 'pectoraux' },
  inclineHalteres: { find: [['incline', 'haltere']], not: ['curl', 'rowing', 'smith', 'ecart'], id: 'di-halteres', name: 'Développé incliné haltères', muscle: 'pectoraux' },
  tirageUni: { find: [['tirage', 'vertical', 'unilat'], ['tirage', 'unilat'], ['tirage', 'un bras']], not: ['horizontal'], id: 'tirage-vertical-uni', name: 'Tirage vertical unilatéral', muscle: 'dos' },
  declineSmith: { find: [['decline', 'smith'], ['decline']], not: ['curl', 'crunch'], name: 'Développé décliné Smith', muscle: 'pectoraux' },
  pullover: { find: [['pull over', 'poulie'], ['pullover', 'poulie'], ['bras tendu']], not: ['haltere'], id: 'pullover-poulie', name: 'Pull-over poulie', muscle: 'dos' },
  curlIncline: { find: [['curl', 'incline']], id: 'curl-incline', name: 'Curl incliné haltères', muscle: 'biceps' },
  marteauHalteres: { find: [['curl', 'marteau']], not: ['corde', 'poulie'], id: 'curl-marteau', name: 'Curl marteau', muscle: 'biceps' },
  extCorde: { find: [['extension', 'corde'], ['extension', 'triceps', 'poulie']], not: ['nuque', 'overhead', 'unilat', 'barre'], id: 'ext-corde', name: 'Extension triceps poulie corde', muscle: 'triceps' },
  pendulum: { find: [['pendulum']], id: 'pendulum', name: 'Pendulum squat', muscle: 'quadriceps' },
  hipThrust: { find: [['hip thrust', 'machine'], ['hip thrust']], id: 'hip-thrust-machine', name: 'Hip thrust machine', muscle: 'fessiers' },
  legCurlAssis: { find: [['leg curl', 'assis']], id: 'leg-curl-assis', name: 'Leg curl assis', muscle: 'ischios' },
  legCurlAllonge: { find: [['leg curl', 'allonge'], ['leg curl', 'couche']], id: 'leg-curl-allonge', name: 'Leg curl allongé', muscle: 'ischios' },
  hyperext: { find: [['hyperext'], ['extension', 'hanche'], ['back extension'], ['extension', '45']], name: 'Hyperextension 45°', muscle: 'ischios' },
  presse: { find: [['presse', 'inclin'], ['presse', 'cuisse']], not: ['unilat', 'mollet'], id: 'presse', name: 'Presse à cuisses', muscle: 'quadriceps' },
  legExt: { find: [['leg ext']], id: 'leg-ext', name: 'Leg extension', muscle: 'quadriceps' },
  adducteurs: { find: [['adduct']], id: 'adduction', name: 'Adduction machine', muscle: 'adducteurs' },
  crunch: { find: [['crunch', 'poulie'], ['cable crunch'], ['crunch', 'corde']], id: 'crunch-poulie', name: 'Crunch poulie', muscle: 'abdos' },
} satisfies Record<string, PackExercise>

const PEC = 'Omoplates serrées et basses, coudes à 45-60°, 3 s de descente. Stoppe la descente dès que l’épaule avance.'

const UPPER_A: PackItem[] = [
  { ex: X.ecarteHalteres, sets: 2, reps: '12-20', rir: '1-2', rest: 90, note: 'Léger (14-16 kg) : pour sentir les pecs. Coudes juste sous le banc, pas plus bas. Ou pec deck.' },
  { ex: X.inclineSmith, sets: 3, reps: '6-10', rir: '1-2', rest: 90, group: 'a', note: `Banc à 30°, barre sur le haut des pecs (ou machine). ${PEC}` },
  { ex: X.tirageVertical, sets: 3, reps: '6-10', rir: '1-2', rest: 90, group: 'a', note: 'Barre droite. En alternance avec l’incliné.' },
  { ex: X.chestPress, sets: 2, reps: '8-12', rir: '1-2', rest: 90, group: 'b', note: `1 s de pause en bas. ${PEC}` },
  { ex: X.rowingSmith, sets: 3, reps: '8-12', rir: '1-2', rest: 90, group: 'b', note: 'Prise serrée, coudes près du corps, vers le bas du ventre. Bras tendus en bas.' },
  { ex: X.kelso, sets: 2, reps: '10-15', rir: '1-2', rest: 60, note: 'Même poste que le rowing, bras tendus : serre les omoplates 1 s.' },
  { ex: X.latHalteres, sets: 4, reps: '10-15', rir: '0-1', rest: 60, group: 'c' },
  { ex: X.oiseau, sets: 3, reps: '12-15', rir: '0-1', rest: 60, group: 'c' },
]
const ARMS_A: PackItem[] = [
  { ex: X.curlPupitre, sets: 3, reps: '8-12', rir: '0-1', rest: 75, group: 'd' },
  { ex: X.extUni, sets: 3, reps: '10-15', rir: '0-1', rest: 75, group: 'd', note: 'Avec le cuff de poignet.' },
  { ex: X.marteauCorde, sets: 2, reps: '10-15', rir: '0-1', rest: 75, group: 'e' },
  { ex: X.overhead, sets: 2, reps: '10-15', rir: '0-1', rest: 75, group: 'e', note: 'Overhead à la corde.' },
]
const UPPER_B: PackItem[] = [
  { ex: X.ecartePoulie, sets: 2, reps: '12-20', rir: '1-2', rest: 90, note: 'Assis dos droit, poulie cran 14. 7,5 kg avec 2 s de contraction.' },
  { ex: X.inclineHalteres, sets: 3, reps: '6-10', rir: '1-2', rest: 90, group: 'a', note: `Banc à 30° (ou machine). ${PEC}` },
  { ex: X.tirageUni, sets: 3, reps: '8-12', rir: '1-2', rest: 90, group: 'a', note: 'En alternance avec l’incliné.' },
  { ex: X.declineSmith, sets: 3, reps: '6-10', rir: '1-2', rest: 90, group: 'b', note: `Ou développé couché. ${PEC}` },
  { ex: X.rowingSmith, sets: 3, reps: '8-12', rir: '1-2', rest: 90, group: 'b', note: 'Prise large, coudes à 60°, vers le bas des pecs. Bras tendus en bas.' },
  { ex: X.pullover, sets: 2, reps: '10-15', rir: '1-2', rest: 75, note: 'Coudes légèrement fléchis. Coupe l’amplitude si l’avant d’épaule pince.' },
  { ex: X.latPoulie, sets: 4, reps: '10-15', rir: '0-1', rest: 60, group: 'c', note: 'Avec le cuff.' },
  { ex: X.oiseau, sets: 3, reps: '12-15', rir: '0-1', rest: 60, group: 'c' },
]
const ARMS_B: PackItem[] = [
  { ex: X.curlIncline, sets: 3, reps: '8-12', rir: '0-1', rest: 75, group: 'd' },
  { ex: X.overhead, sets: 3, reps: '10-15', rir: '0-1', rest: 75, group: 'd', note: 'Overhead à la corde.' },
  { ex: X.marteauHalteres, sets: 2, reps: '10-15', rir: '0-1', rest: 75, group: 'e' },
  { ex: X.extCorde, sets: 2, reps: '10-15', rir: '0-1', rest: 75, group: 'e' },
]
const HYPER_NOTE = 'Coussin sous les hanches, dos droit gainé, descends en poussant les fesses en arrière. Pas de cambrure en haut. Pas besoin d’y aller lourd.'
const LOWER_A: PackItem[] = [
  { ex: X.pendulum, sets: 3, reps: '6-10', rir: '1-2', rest: 150 },
  { ex: X.hipThrust, sets: 3, reps: '8-12', rir: '1-2', rest: 120 },
  { ex: X.legCurlAssis, sets: 3, reps: '8-12', rir: '0-1', rest: 90 },
  { ex: X.hyperext, sets: 3, reps: '8-15', rir: '1-2', rest: 90, note: HYPER_NOTE },
  { ex: X.legExt, sets: 3, reps: '10-15', rir: '0-1', rest: 90 },
  { ex: X.adducteurs, sets: 2, reps: '10-15', rir: '0-1', rest: 60 },
  { ex: X.crunch, sets: 3, reps: '10-15', rir: '0-1', rest: 60 },
]
const LOWER_B: PackItem[] = [
  { ex: X.legCurlAllonge, sets: 3, reps: '8-12', rir: '0-1', rest: 90 },
  { ex: X.presse, sets: 3, reps: '8-12', rir: '1-2', rest: 150, note: 'Presse inclinée, dossier cran 9. Bassin collé au dossier.' },
  { ex: X.hyperext, sets: 3, reps: '8-15', rir: '1-2', rest: 90, note: HYPER_NOTE },
  { ex: X.legExt, sets: 3, reps: '10-15', rir: '0-1', rest: 90 },
  { ex: X.adducteurs, sets: 3, reps: '10-15', rir: '0-1', rest: 60 },
  { ex: X.crunch, sets: 3, reps: '10-15', rir: '0-1', rest: 60 },
]

/** Les jours « bis », le Lower avec les bras devant : crunch à 2 séries pour tenir le temps. */
const lighterCrunch = (items: PackItem[]) => items.map((it) => (it.ex === X.crunch ? { ...it, sets: 2 } : it))

export type PackBase = 'Upper A' | 'Upper B' | 'Lower A' | 'Lower B'

export const PROGRAM_PACK: { name: string; base: PackBase; hint: string; items: PackItem[] }[] = [
  { name: 'Upper A', base: 'Upper A', hint: 'avec les bras', items: [...UPPER_A, ...ARMS_A] },
  { name: 'Lower A', base: 'Lower A', hint: 'sans bras', items: LOWER_A },
  { name: 'Upper B', base: 'Upper B', hint: 'avec les bras', items: [...UPPER_B, ...ARMS_B] },
  { name: 'Lower B', base: 'Lower B', hint: 'sans bras', items: LOWER_B },
  { name: 'Upper A bis', base: 'Upper A', hint: 'sans bras', items: UPPER_A },
  { name: 'Lower A bis', base: 'Lower A', hint: 'bras A, puis jambes', items: [...ARMS_A, ...lighterCrunch(LOWER_A)] },
  { name: 'Upper B bis', base: 'Upper B', hint: 'sans bras', items: UPPER_B },
  { name: 'Lower B bis', base: 'Lower B', hint: 'bras B, puis jambes', items: [...ARMS_B, ...lighterCrunch(LOWER_B)] },
]
export const PACK_BASES: PackBase[] = ['Upper A', 'Lower A', 'Upper B', 'Lower B']

/** Installé si tes séances portent déjà les 8 noms. */
export function packInstalled(routines: Routine[]): boolean {
  const names = new Set(routines.map((r) => normalize(r.name)))
  return PROGRAM_PACK.every((p) => names.has(normalize(p.name)))
}

const matches = (name: string, ex: PackExercise, rule: string[]) => {
  const n = ` ${normalize(name)} `
  return rule.every((t) => n.includes(t)) && !(ex.not ?? []).some((t) => n.includes(t))
}

/** Exercices déjà utilisés, du plus récent au plus ancien (séances, puis séances au programme). */
function usedExercises(sessions: Session[], routines: Routine[], custom: Exercise[]): Exercise[] {
  const ids: string[] = []
  for (const s of [...sessions].sort((a, b) => b.startedAt - a.startedAt)) for (const e of s.exercises) ids.push(e.exerciseId)
  for (const r of routines) for (const it of r.items) ids.push(it.exerciseId)
  const out = new Map<string, Exercise>()
  for (const id of ids) {
    if (out.has(id)) continue
    const e = findExercise(id, custom)
    if (e.name !== 'Exercice supprimé') out.set(id, e)
  }
  return [...out.values()]
}

export interface PackPlan {
  routines: Routine[]
  newExercises: Exercise[]
  /** Pour chaque exercice du programme : celui de l'app retenu, et s'il vient de ton historique. */
  mapping: { wanted: string; chosen: string; fromHistory: boolean }[]
}

/**
 * Les 8 séances prêtes à enregistrer. `countsFor` : jour du programme du coach pour lequel compte
 * chaque séance de base (les « bis » comptent pour le même jour).
 */
export function buildPack(
  data: { sessions: Session[]; routines: Routine[]; customExercises: Exercise[] },
  countsFor: Partial<Record<PackBase, string>> = {},
  now = Date.now(),
): PackPlan {
  const used = usedExercises(data.sessions, data.routines, data.customExercises)
  const chosen = new Map<PackExercise, { exercise: Exercise; fromHistory: boolean }>()
  const newExercises: Exercise[] = []
  const pick = (ex: PackExercise): Exercise => {
    const known = chosen.get(ex)
    if (known) return known.exercise
    let found: Exercise | undefined
    for (const rule of ex.find) {
      found = used.find((e) => matches(e.name, ex, rule))
      if (found) break
    }
    let fromHistory = !!found
    if (!found && ex.id) found = EXERCISES.find((e) => e.id === ex.id)
    if (!found) found = [...data.customExercises, ...newExercises].find((e) => normalize(e.name) === normalize(ex.name))
    if (!found) {
      found = { id: uid('x'), name: ex.name, muscle: ex.muscle, equipment: guessEquipment(ex.name), kind: guessKind(ex.name, ex.muscle), custom: true }
      newExercises.push(found)
      fromHistory = false
    }
    chosen.set(ex, { exercise: found, fromHistory })
    return found
  }
  const routines = PROGRAM_PACK.map((p, i): Routine => {
    const groups = new Map<string, string>()
    const items = p.items.map((it): RoutineItem => {
      const group = it.group ? (groups.get(it.group) ?? groups.set(it.group, uid('s')).get(it.group)!) : null
      return {
        uid: uid('i'),
        exerciseId: pick(it.ex).id,
        sets: it.sets,
        reps: it.reps,
        restSec: it.rest,
        superset: group,
        ...(it.rir ? { rir: it.rir } : {}),
        ...(it.note ? { note: it.note } : {}),
      }
    })
    const day = countsFor[p.base]
    return { id: uid('r'), name: p.name, items, createdAt: now + i, updatedAt: now + i, ...(day ? { countsFor: day } : {}) }
  })
  const mapping = [...chosen.entries()].map(([ex, c]) => ({ wanted: ex.name, chosen: c.exercise.name, fromHistory: c.fromHistory }))
  return { routines, newExercises, mapping }
}

const WEEK = ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE']
const family = (name: string): 'upper' | 'lower' | null => {
  const n = ` ${normalize(name)} `
  if (/ (upper|haut)/.test(n)) return 'upper'
  if (/ (lower|bas|jambe|leg)/.test(n)) return 'lower'
  return null
}
const letter = (name: string): 'A' | 'B' | null => {
  const n = ` ${normalize(name)} `
  if (/ (a|1) /.test(n)) return 'A'
  if (/ (b|2) /.test(n)) return 'B'
  return null
}

/**
 * Jour du coach proposé pour chaque séance de base : celui de ton ancienne séance du même nom, sinon
 * la séance du coach du même type (Upper / Lower) et de la même lettre, sinon la 1re ou la 2e de la semaine.
 */
export function guessCountsFor(routines: Routine[]): Partial<Record<PackBase, string>> {
  const coach = routines.filter((r) => r.coachDay).sort((a, b) => WEEK.indexOf(a.coachDay as string) - WEEK.indexOf(b.coachDay as string))
  const out: Partial<Record<PackBase, string>> = {}
  if (!coach.length) return out
  for (const base of PACK_BASES) {
    const fam = base.startsWith('Upper') ? 'upper' : 'lower'
    const let_ = base.endsWith('A') ? 'A' : 'B'
    const own = routines.find((r) => !r.coachDay && r.countsFor && family(r.name) === fam && letter(r.name) === let_)
    const same = coach.find((r) => family(r.name) === fam && letter(r.name) === let_)
    const nth = coach.filter((r) => family(r.name) === fam)[let_ === 'A' ? 0 : 1]
    const day = own?.countsFor ?? same?.coachDay ?? nth?.coachDay
    if (day) out[base] = day
  }
  return out
}

/** Tes séances à toi, remplacées par le programme (pas celles du coach, qui servent à remplir son sheet). */
export function replaceableRoutines(routines: Routine[]): Routine[] {
  return routines.filter((r) => !r.coachDay)
}
