import { test } from 'node:test'
import assert from 'node:assert/strict'
import { capSection, mondayRows, reviewedWeek } from '../src/lib/review.ts'
import { morningPending } from '../src/lib/body.ts'
import type { DayLog, WeighIn } from '../src/lib/types.ts'

// Lundi 30 novembre 2026 : le bilan porte sur la semaine du 23.
const TODAY = '2026-11-30'
const FROM = '2026-11-23'
const rows = (over: Partial<Parameters<typeof mondayRows>[0]>) =>
  mondayRows({ reviewDue: true, reviewFrom: FROM, conseils: null, conseilsRead: false, conseilsToDecide: false, today: TODAY, ...over })

test('semaine analysée : le lundi d’avant la semaine en cours, quel que soit le jour', () => {
  assert.equal(reviewedWeek('2026-11-30'), '2026-11-23')
  assert.equal(reviewedWeek('2026-12-06'), '2026-11-23')
  assert.equal(reviewedWeek('2026-11-29'), '2026-11-16')
})

test('à valider : sans conseils, le bilan seul', () => {
  assert.deepEqual(rows({}), { bilan: true, merged: false, conseils: false })
})

test('à valider : conseils de la semaine du bilan, pas lus → une seule ligne (fusionnée)', () => {
  assert.deepEqual(rows({ conseils: { semaine: FROM } }), { bilan: true, merged: true, conseils: false })
})

test('à valider : bilan tranché, macros de l’agent encore à trancher → la ligne conseils seule', () => {
  assert.deepEqual(rows({ reviewDue: false, conseils: { semaine: FROM }, conseilsRead: true, conseilsToDecide: true }), { bilan: false, merged: false, conseils: true })
  // Pas encore lus non plus : toujours la ligne conseils, sans bilan à fusionner.
  assert.deepEqual(rows({ reviewDue: false, conseils: { semaine: FROM } }), { bilan: false, merged: false, conseils: true })
})

test('à valider : conseils d’une semaine plus ancienne pendant que le bilan attend → deux lignes', () => {
  assert.deepEqual(rows({ conseils: { semaine: '2026-11-16' } }), { bilan: true, merged: false, conseils: true })
})

test('à valider : conseils lus sans rien à trancher → pas de ligne conseils (ni fusion)', () => {
  assert.deepEqual(rows({ conseils: { semaine: FROM }, conseilsRead: true }), { bilan: true, merged: false, conseils: false })
  assert.deepEqual(rows({ reviewDue: false, conseils: { semaine: FROM }, conseilsRead: true }), { bilan: false, merged: false, conseils: false })
})

test('à valider : conseils de plus de 14 jours → plus rien, même à trancher', () => {
  const old = { semaine: '2026-11-09' }
  assert.deepEqual(rows({ reviewDue: false, conseils: old, conseilsToDecide: true }), { bilan: false, merged: false, conseils: false })
  assert.deepEqual(rows({ conseils: old }), { bilan: true, merged: false, conseils: false })
  // Le 14e jour compte encore.
  assert.equal(rows({ reviewDue: false, conseils: { semaine: '2026-11-16' } }).conseils, true)
})

test('cap des conseils : les lignes sous « ## Cap », jusqu’au titre suivant', () => {
  const texte = ['## Cap', 'Sèche, semaine 6.', '', '- Prêt pour le maintien dans 3 semaines.', '### détail', 'ligne', '## Entraînement', '- Squat : 2 RIR.'].join('\n')
  assert.equal(capSection(texte), ['Sèche, semaine 6.', '- Prêt pour le maintien dans 3 semaines.', '### détail', 'ligne'].join('\n'))
  assert.equal(capSection('##Cap\nUne ligne'), 'Une ligne')
})

test('cap des conseils : sans section Cap (ou vide), les 3 premières lignes non vides', () => {
  const texte = ['## Ta semaine', '', '- Poids stable.', '- 4 séances.', '- Pas bas.'].join('\n')
  assert.equal(capSection(texte), ['## Ta semaine', '- Poids stable.', '- 4 séances.'].join('\n'))
  assert.equal(capSection(['## Cap', '', '## Diète', '- Fibres.'].join('\n')), ['## Cap', '## Diète', '- Fibres.'].join('\n'))
})

const log = (over: Partial<DayLog>): DayLog => ({ date: TODAY, sleepH: null, sleepQ: null, energy: null, motivation: null, satiety: null, digestion: null, waterL: null, note: '', at: 0, ...over })
const weighed: WeighIn[] = [{ date: TODAY, kg: 76.7, at: 0 }]

test('matin : avant 14 h sans pesée → la carte Ressenti monte', () => {
  assert.equal(morningPending([], {}, TODAY, 7), true)
  assert.equal(morningPending([{ date: '2026-11-29', kg: 76.9, at: 0 }], { [TODAY]: log({ sleepH: 7 }) }, TODAY, 13), true)
})

test('matin : pesée faite mais pas la durée de sommeil → toujours en haut', () => {
  assert.equal(morningPending(weighed, {}, TODAY, 8), true)
  assert.equal(morningPending(weighed, { [TODAY]: log({ sleepQ: 8, energy: 7 }) }, TODAY, 8), true)
})

test('matin : pesée et sommeil notés → à sa place habituelle', () => {
  assert.equal(morningPending(weighed, { [TODAY]: log({ sleepH: 7.5 }) }, TODAY, 8), false)
  // 0 h de sommeil est une valeur notée.
  assert.equal(morningPending(weighed, { [TODAY]: log({ sleepH: 0 }) }, TODAY, 8), false)
})

test('matin : à partir de 14 h → à sa place habituelle', () => {
  assert.equal(morningPending([], {}, TODAY, 14), false)
  assert.equal(morningPending([], {}, TODAY, 21), false)
})

test('bilan du lundi : ses conseils restent affichés une fois lus (rouvert, ou après « OK » en ligne)', async () => {
  const { conseilsInBilan } = await import('../src/lib/review.ts')
  assert.equal(conseilsInBilan({ semaine: FROM }, FROM, TODAY), true, 'lus ou non : d’après les données')
  assert.equal(conseilsInBilan({ semaine: '2026-11-16' }, FROM, TODAY), false, 'conseils d’une autre semaine')
  assert.equal(conseilsInBilan({ semaine: FROM }, FROM, '2026-12-08'), false, 'plus de deux semaines après')
  assert.equal(conseilsInBilan(null, FROM, TODAY), false)
  // « OK » en ligne ne marque plus les conseils lus : pas encore lus, ils reviennent sur leur ligne.
  assert.deepEqual(rows({ reviewDue: false, conseils: { semaine: FROM } }), { bilan: false, merged: false, conseils: true })
})

test('bilan du lundi : « OK », « Garder » et « Appliquer » s’annulent', async () => {
  const { defaultData, useStore } = await import('../src/store/store.ts')
  const base = defaultData()
  useStore.setState({ ...base, reviews: {} })
  const monday = '2026-11-30'
  const seen = useStore.getState().decideReview(monday, { decision: 'seen', deltaKcal: 0, avg: 77, deltaKg: -0.2 })
  assert.equal(useStore.getState().reviews[monday]?.decision, 'seen')
  seen.undo()
  assert.equal(useStore.getState().reviews[monday], undefined, 'de nouveau à trancher')
  const next = { ...base.targets, base: { ...base.targets.base, kcal: 2300 } }
  const applied = useStore.getState().decideReview(monday, { decision: 'applied', deltaKcal: -100, avg: 77, deltaKg: 0 }, next)
  assert.equal(useStore.getState().targets.base.kcal, 2300)
  assert.ok(Object.keys(useStore.getState().dirty.days).length > 0, 'les objectifs du jour repartent au sheet')
  applied.undo()
  assert.equal(useStore.getState().targets.base.kcal, base.targets.base.kcal)
  assert.equal(useStore.getState().reviews[monday], undefined)
})

test('ressenti du matin : le sous-titre ne redemande pas la pesée déjà faite', async () => {
  const { morningLabel } = await import('../src/lib/body.ts')
  assert.equal(morningLabel(true, false), 'Nuit à noter')
  assert.equal(morningLabel(false, true), 'Pesée à noter')
  assert.equal(morningLabel(false, false), 'Pesée et nuit à noter')
})
