import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPack, guessCountsFor, packInstalled, replaceableRoutines } from '../src/lib/programPack.ts'
import { findExercise } from '../src/data/exercises.ts'
import type { Exercise, Routine, Session } from '../src/lib/types.ts'

const ex = (id: string, name: string, muscle: Exercise['muscle']): Exercise => ({ id, name, muscle, equipment: 'machine', kind: 'weight', custom: true })
// Exercices du coach (noms à lui), déjà faits en séance.
const custom = [
  ex('c-legcurl', 'Leg Curl Assis Technogym', 'ischios'),
  ex('c-row', 'Rowing Smith appui poitrine', 'dos'),
  ex('c-hyper', 'Hyperextension 45°', 'ischios'),
  ex('c-tvu', 'Tirage vertical unilatéral', 'dos'),
  ex('c-tv', 'Tirage vertical prise large', 'dos'),
]
const session = (id: string, at: number, ids: string[]): Session =>
  ({ id, startedAt: at, date: '2026-12-20', routineId: null, exercises: ids.map((exerciseId) => ({ exerciseId, sets: [] })) }) as unknown as Session
const routine = (name: string, extra: Partial<Routine> = {}): Routine => ({ id: `r-${name}`, name, items: [], createdAt: 0, updatedAt: 0, ...extra })

const sessions = [session('s1', 2, ['c-legcurl', 'c-row', 'c-hyper']), session('s2', 1, ['c-tvu', 'c-tv'])]
const name = (r: Routine, k: number, all: Exercise[]) => findExercise(r.items[k].exerciseId, all).name

test('8 séances : bras en fin d’Upper, ou au début du Lower « bis »', () => {
  const p = buildPack({ sessions, routines: [], customExercises: custom })
  assert.deepEqual(p.routines.map((r) => r.name), ['Upper A', 'Lower A', 'Upper B', 'Lower B', 'Upper A bis', 'Lower A bis', 'Upper B bis', 'Lower B bis'])
  const all = [...custom, ...p.newExercises]
  const [ua, la, , , uaBis, laBis] = p.routines
  assert.equal(ua.items.length, 12)
  assert.equal(uaBis.items.length, 8)
  assert.equal(laBis.items.length, 4 + la.items.length)
  assert.equal(name(laBis, 0, all), 'Curl pupitre')
  // Crunch à 2 séries les jours bis.
  assert.equal(la.items.at(-1)!.sets, 3)
  assert.equal(laBis.items.at(-1)!.sets, 2)
  // Pecs par cycle : A 2+3+2, B 2+3+3.
  const pecs = (r: Routine) => r.items.filter((it) => findExercise(it.exerciseId, all).muscle === 'pectoraux').reduce((n, it) => n + it.sets, 0)
  assert.equal(pecs(ua) + pecs(p.routines[2]), 15)
})

test('reprend tes exercices déjà faits pour garder l’historique', () => {
  const p = buildPack({ sessions, routines: [], customExercises: custom })
  const ids = new Set(p.routines.flatMap((r) => r.items.map((it) => it.exerciseId)))
  for (const id of ['c-legcurl', 'c-row', 'c-hyper', 'c-tvu', 'c-tv']) assert.ok(ids.has(id), id)
  // Le tirage unilatéral ne prend pas la place du tirage vertical (et inversement).
  const all = [...custom, ...p.newExercises]
  const ua = p.routines[0]
  assert.equal(name(ua, 2, all), 'Tirage vertical prise large')
  assert.equal(name(p.routines[2], 2, all), 'Tirage vertical unilatéral')
  // Même rowing Smith dans les deux Upper.
  assert.equal(ua.items[4].exerciseId, 'c-row')
  assert.equal(p.routines[2].items[4].exerciseId, 'c-row')
})

test('sinon l’exercice de l’app, sinon un nouvel exercice à toi (créé une seule fois)', () => {
  const p = buildPack({ sessions: [], routines: [], customExercises: [] })
  assert.equal(p.routines[1].items[0].exerciseId, 'pendulum')
  const names = p.newExercises.map((e) => e.name).sort()
  assert.deepEqual(names, ['Curl marteau corde', 'Développé décliné Smith', 'Hyperextension 45°', 'Kelso shrug', 'Rowing poitrine appuyée Smith'])
  assert.equal(p.newExercises.find((e) => e.name === 'Kelso shrug')!.muscle, 'trapezes')
  assert.equal(p.mapping.filter((m) => m.fromHistory).length, 0)
})

test('alternances et supersets : groupes propres à chaque séance', () => {
  const p = buildPack({ sessions: [], routines: [], customExercises: [] })
  const ua = p.routines[0]
  assert.ok(ua.items[1].superset && ua.items[1].superset === ua.items[2].superset)
  assert.notEqual(ua.items[2].superset, ua.items[3].superset)
  assert.equal(ua.items[0].superset, null)
  assert.notEqual(ua.items[1].superset, p.routines[4].items[1].superset)
})

test('jour du coach : repris de l’ancienne séance, et les « bis » comptent pour le même jour', () => {
  const coach = [routine('UPPER 1', { coachDay: 'LUNDI' }), routine('LOWER 1', { coachDay: 'MARDI' }), routine('UPPER 2', { coachDay: 'JEUDI' }), routine('LOWER 2', { coachDay: 'VENDREDI' })]
  const guess = guessCountsFor([...coach, routine('Lower B perso', { countsFor: 'MARDI' })])
  assert.deepEqual(guess, { 'Upper A': 'LUNDI', 'Lower A': 'MARDI', 'Upper B': 'JEUDI', 'Lower B': 'MARDI' })
  const p = buildPack({ sessions: [], routines: coach, customExercises: [] }, guessCountsFor(coach))
  assert.equal(p.routines.find((r) => r.name === 'Upper B bis')!.countsFor, 'JEUDI')
  assert.equal(p.routines.find((r) => r.name === 'Lower B')!.countsFor, 'VENDREDI')
  assert.deepEqual(guessCountsFor([routine('Upper A')]), {})
})

test('installé une fois les 8 noms présents ; on ne retire jamais les séances du coach', () => {
  const p = buildPack({ sessions: [], routines: [], customExercises: [] })
  assert.equal(packInstalled([]), false)
  assert.equal(packInstalled(p.routines), true)
  const mine = [routine('Upper A'), routine('Push'), routine('UPPER 1', { coachDay: 'LUNDI' })]
  assert.deepEqual(replaceableRoutines(mine).map((r) => r.name), ['Upper A', 'Push'])
})
