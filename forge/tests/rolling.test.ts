import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rollingAverage, rollingDelta, rollingSeries, trendTone, weekAverage } from '../src/lib/body.ts'
import type { WeighIn } from '../src/lib/types.ts'

const w = (date: string, kg: number): WeighIn => ({ date, kg }) as WeighIn

// Semaine 1 (lun. 7 → dim. 13) avec deux pics, puis lundi et mardi un peu bas.
const list = [
  w('2026-12-02', 80.2), w('2026-12-03', 80.4), w('2026-12-04', 80.5), w('2026-12-05', 80.1), w('2026-12-06', 80.0),
  w('2026-12-07', 79.9), w('2026-12-09', 80.7), w('2026-12-11', 80.7), w('2026-12-12', 79.6), w('2026-12-13', 80.4),
  w('2026-12-14', 80.1), w('2026-12-15', 79.9),
]

test('la moyenne 7 jours ne repart pas à zéro le lundi', () => {
  // La semaine calendaire n'a que 2 pesées mardi : elle « baisse » à tort.
  assert.equal(weekAverage(list, '2026-12-15').count, 2)
  const r = rollingAverage(list, '2026-12-15')
  assert.equal(r.count, 6) // 9 → 15 déc.
  assert.equal(Math.round((r.avg as number) * 100) / 100, 80.23)
})

test('écart 7 jours contre la fenêtre d’avant, null sous 3 pesées', () => {
  const d = rollingDelta(list, '2026-12-15') as number
  assert.equal(Math.round(d * 100) / 100, 0.05) // 80.23 vs 80.18 (2 → 8 déc.)
  assert.equal(rollingDelta([w('2026-12-14', 80), w('2026-12-15', 80), w('2026-12-08', 80)], '2026-12-15'), null)
})

test('série glissante : un point par jour pesé, fenêtres trop maigres écartées', () => {
  const s = rollingSeries(list, '2026-12-15', 30)
  assert.equal(s[0].date, '2026-12-04') // 2 et 3 déc. ont moins de 3 pesées dans leur fenêtre
  assert.equal(s[s.length - 1].date, '2026-12-15')
  assert.ok(s.every((p) => p.count >= 3))
})

test('couleur selon la phase', () => {
  assert.equal(trendTone(0.2, 'prise'), 'ok')
  assert.equal(trendTone(-0.04, 'prise'), 'neutral')
  assert.equal(trendTone(-0.1, 'prise'), 'neutral')
  assert.equal(trendTone(-0.3, 'prise'), 'warn')
  assert.equal(trendTone(-0.3, 'seche'), 'ok')
  assert.equal(trendTone(0.3, 'seche'), 'warn')
  assert.equal(trendTone(0.2, 'maintien'), 'ok')
})
