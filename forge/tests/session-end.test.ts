import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lastSetAt, nextSetAfter, planDoneAfter, suggestedEnd } from '../src/lib/sessionOps.ts'
import type { Session, SetEntry } from '../src/lib/types.ts'

const t0 = new Date('2026-11-23T12:00:00').getTime()
const min = (n: number) => t0 + n * 60_000
const set = (doneAt: number | undefined, done = true): SetEntry => ({ id: String(doneAt), type: 'normal', weight: 50, reps: 8, seconds: null, km: null, kcal: null, done, doneAt })
const session: Session = {
  id: 's',
  routineId: null,
  name: 'Upper 1',
  date: '2026-11-23',
  startedAt: t0,
  endedAt: null,
  exercises: [
    { uid: 'a', exerciseId: 'x', sets: [set(min(20)), set(min(70))], restSec: 120, superset: null },
    { uid: 'b', exerciseId: 'y', sets: [set(min(60)), set(undefined, false)], restSec: 120, superset: null },
  ],
}

test('séance oubliée : fin proposée 5 min après la dernière série', () => {
  assert.equal(lastSetAt(session), min(70))
  // Terminée 30 min après la dernière série : rien à proposer.
  assert.equal(suggestedEnd(session, min(100)), null)
  // Terminée 8 h 33 après le début (lundi d'oubli) : fin à la dernière série + 5 min.
  assert.equal(suggestedEnd(session, min(513)), min(75))
  // Séance sans heure de série (reprise du sheet du coach) : rien.
  assert.equal(suggestedEnd({ ...session, exercises: [{ ...session.exercises[0], sets: [set(undefined)] }] }, min(513)), null)
})

test('dernière série validée : plus rien après, donc pas de chrono de repos', () => {
  const done = (id: string, ok = true): SetEntry => ({ ...set(min(10), ok), id })
  const s: Session = {
    ...session,
    exercises: [
      { uid: 'a', exerciseId: 'x', sets: [done('a1'), done('a2')], restSec: 120, superset: null },
      { uid: 'b', exerciseId: 'y', sets: [done('b1'), done('b2')], restSec: 120, superset: null },
    ],
  }
  assert.equal(nextSetAfter(s, 'b'), null)
  assert.equal(nextSetAfter(s, 'a'), null)
  // Une série en attente, même sur un exercice d'avant : il reste quelque chose.
  const pending: Session = { ...s, exercises: [{ ...s.exercises[0], sets: [done('a1'), done('a2', false)] }, s.exercises[1]] }
  assert.deepEqual(nextSetAfter(pending, 'b'), { ex: pending.exercises[0], index: 1 })
  // Superset A/B : la dernière série validée est celle de B.
  const ss: Session = {
    ...session,
    exercises: [
      { uid: 'c', exerciseId: 'x', sets: [done('c1'), done('c2')], restSec: 90, superset: 'g' },
      { uid: 'd', exerciseId: 'y', sets: [done('d1'), done('d2', false)], restSec: 90, superset: 'g' },
    ],
  }
  assert.deepEqual(nextSetAfter(ss, 'c'), { ex: ss.exercises[1], index: 1 })
  assert.deepEqual(nextSetAfter(ss, 'd'), { ex: ss.exercises[1], index: 1 })
  const ssDone: Session = { ...ss, exercises: [ss.exercises[0], { ...ss.exercises[1], sets: [done('d1'), done('d2')] }] }
  assert.equal(nextSetAfter(ssDone, 'd'), null)
  assert.equal(nextSetAfter(ssDone, 'c'), null)
})

test('séance libre : le repos reste après chaque exercice ; programme fini : plus de chrono', () => {
  const done = (id: string): SetEntry => ({ ...set(min(10)), id })
  const free: Session = {
    ...session,
    routineId: null,
    exercises: [{ uid: 'a', exerciseId: 'x', sets: [done('a1'), done('a2')], restSec: 120, superset: null }],
  }
  // Rien en attente : la séance libre se construit exercice après exercice, le repos part quand même.
  assert.equal(nextSetAfter(free, 'a'), null)
  assert.equal(planDoneAfter(free, 'a'), false)
  const plan: Session = { ...free, routineId: 'push' }
  assert.equal(planDoneAfter(plan, 'a'), true, 'dernière série prévue du programme : pas de repos')
  const pending: Session = { ...plan, exercises: [{ ...plan.exercises[0], sets: [done('a1'), { ...done('a2'), done: false }] }] }
  assert.equal(planDoneAfter(pending, 'a'), false)
})
