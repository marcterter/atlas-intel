// Stockage : la séance en cours est écrite à part du gros bloc de données.
import { test } from 'node:test'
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
