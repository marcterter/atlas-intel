import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryNeedsCheck, followKcal, isAlcohol, macrosLookIncomplete, mealRecents, quickKcal, rescale, unexplainedDayKcal, unexplainedKcal } from '../src/lib/nutrition.ts'
import { defaultData, useStore } from '../src/store/store.ts'
import type { FoodEntry } from '../src/lib/types.ts'

const D = '2026-11-29'
let t = 0
const e = (date: string, meal: FoodEntry['meal'], foodId: string | null, extra: Partial<FoodEntry> = {}): FoodEntry => ({
  id: `e${++t}`, date, meal, foodId, name: foodId ?? 'Ajout rapide', grams: foodId ? 100 : 0, n: { kcal: 100, protein: 10, carbs: 10, fat: 2 }, createdAt: t, ...extra,
})

test('rescale : les cinq valeurs en proportion, sans quantité de départ inchangées', () => {
  const pizza = { kcal: 890, protein: 38, carbs: 92, fat: 40, fiber: 5 }
  const r = rescale(pizza, 330, 250)
  const k = 250 / 330
  assert.deepEqual(r, { kcal: 890 * k, protein: 38 * k, carbs: 92 * k, fat: 40 * k, fiber: 5 * k })
  assert.equal(Math.round(r.kcal), 674)
  assert.deepEqual(rescale(pizza, 330, 330), pizza)
  assert.deepEqual(rescale({ kcal: 200, protein: 10, carbs: 20, fat: 5 }, 100, 50), { kcal: 100, protein: 5, carbs: 10, fat: 2.5, fiber: 0 }, 'fibres absentes : 0')
  // Pas de division par zéro : un ajout rapide (0 g) garde ses valeurs.
  assert.deepEqual(rescale(pizza, 0, 250), pizza)
  assert.deepEqual(rescale(pizza, Number.NaN, 250), pizza)
  assert.deepEqual(rescale(pizza, 330, 0), { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })
})

test('followKcal : les kcal suivent les macros corrigées et gardent l’écart d’étiquette du ⚠', () => {
  const label = { kcal: 300, protein: 10, carbs: 20, fat: 5, fiber: 0 } // 135 kcal que les macros n'expliquent pas
  const gap = unexplainedKcal(label)
  const kcal = followKcal(label, { protein: 10, carbs: 10, fat: 5 })
  assert.equal(kcal, 260)
  assert.equal(unexplainedKcal({ ...label, carbs: 10, kcal }), gap)
  assert.equal(followKcal(label, label), 300, 'sans changement : les kcal de départ')
  assert.equal(followKcal({ kcal: 0, protein: 0, carbs: 0, fat: 0 }, { protein: 20, carbs: 30, fat: 10 }), 290, 'ajout rapide : 4/4/9')
  assert.equal(followKcal({ kcal: 50, protein: 0, carbs: 0, fat: 20 }, { protein: 0, carbs: 0, fat: 0 }), 0, 'jamais négatif')
})

test('ajout rapide en kcal seules (« Resto midi » 900 kcal, ⚠) : les macros saisies comblent ce qui manquait, sans s’ajouter', () => {
  const resto = { kcal: 900, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  assert.equal(macrosLookIncomplete(resto), true)
  const consistent = !macrosLookIncomplete(resto)
  // P 40 · G 100 · L 30 = 830 kcal : les 900 kcal notées restent (avant : 900 → 1 730).
  const typed = [{ protein: 40, carbs: 0, fat: 0 }, { protein: 40, carbs: 100, fat: 0 }, { protein: 40, carbs: 100, fat: 30 }]
  assert.deepEqual(typed.map((m) => quickKcal(resto, m, consistent)), [900, 900, 900])
  const kcal = quickKcal(resto, typed[2], consistent)
  assert.equal(macrosLookIncomplete({ ...resto, ...typed[2], kcal }), false, 'le ⚠ s’en va')
  // Des macros qui dépassent les kcal notées : elles font foi.
  assert.equal(quickKcal(resto, { protein: 50, carbs: 120, fat: 40 }, consistent), 1040)
  // Ligne cohérente (estimation de l'agent complète) : les kcal suivent l'écart, comme avant.
  const pizza = { kcal: 882, protein: 38, carbs: 90, fat: 40, fiber: 0 }
  assert.equal(macrosLookIncomplete(pizza), false)
  assert.equal(quickKcal(pizza, { protein: 38, carbs: 80, fat: 40 }, true), followKcal(pizza, { protein: 38, carbs: 80, fat: 40 }))
})

test('bière, vin, apéro : leurs kcal d’alcool ne valent pas « ⚠ macros à vérifier »', () => {
  const beer = { name: '2 bières', n: { kcal: 300, protein: 0, carbs: 25, fat: 0, fiber: 0 } }
  assert.equal(macrosLookIncomplete(beer.n), true, 'l’alcool n’est pas dans P/G/L')
  assert.equal(entryNeedsCheck(beer), false)
  for (const n of ['Bière blonde 50 cl', 'Verre de vin rouge', 'Apéro chez Paul', 'Spritz', 'Pastis', 'Rhum coca', 'Coupe de champagne']) assert.equal(isAlcohol(n), true, n)
  for (const n of ['Vinaigrette', 'Pâtes bolo', 'Riz cantonais', 'Pain de mie']) assert.equal(isAlcohol(n), false, n)
  const resto = { name: 'Resto midi', n: { kcal: 900, protein: 0, carbs: 0, fat: 0, fiber: 0 } }
  assert.equal(entryNeedsCheck(resto), true, 'un ajout rapide en kcal seules, lui, reste à vérifier')
  // L'écart du jour ne compte plus la bière : il ne reste que celui du resto.
  assert.equal(unexplainedDayKcal([beer, resto]), 900)
})

test('mealRecents : d’abord ce qu’il prend à ce repas (nombre de prises, puis le plus récent), ensuite les autres récents', () => {
  const entries = [
    e('2026-11-27', 'petit_dej', 'b:avoine'),
    e('2026-11-28', 'petit_dej', 'b:avoine'),
    e('2026-11-28', 'petit_dej', 'b:whey'),
    e('2026-11-26', 'petit_dej', 'b:oeuf'),
    e('2026-11-28', 'petit_dej', 'b:oeuf'),
    e('2026-11-28', 'petit_dej', 'b:banane'),
    e(D, 'petit_dej', 'b:avoine'),
    e('2026-11-28', 'petit_dej', null), // ajout rapide : pas d'aliment
    e('2026-11-28', 'diner', 'b:riz'),
  ]
  const recents = ['b:riz', 'b:poulet', 'b:whey', 'b:banane', 'b:pates']
  // avoine 3 prises ; œuf 2 ; whey et banane 1 chacun, la banane plus récente ; puis le reste des récents.
  assert.deepEqual(mealRecents(entries, recents, 'petit_dej', D), ['b:avoine', 'b:oeuf', 'b:banane', 'b:whey', 'b:riz', 'b:poulet', 'b:pates'])
})

test('mealRecents : les autres repas ne passent pas devant, fenêtre de 14 jours', () => {
  const entries = [
    e('2026-11-28', 'diner', 'b:riz'),
    e('2026-11-28', 'diner', 'b:riz'),
    e('2026-11-27', 'dejeuner', 'b:poulet'),
    e('2026-11-16', 'petit_dej', 'b:vieux'), // 13 jours avant : compte
    e('2026-11-15', 'petit_dej', 'b:trop-vieux'), // 14 jours avant : hors fenêtre
    e('2026-11-30', 'petit_dej', 'b:demain'), // après la date affichée : ne compte pas
  ]
  const recents = ['b:riz', 'b:poulet', 'b:trop-vieux', 'b:demain']
  assert.deepEqual(mealRecents(entries, recents, 'petit_dej', D), ['b:vieux', 'b:riz', 'b:poulet', 'b:trop-vieux', 'b:demain'])
  assert.deepEqual(mealRecents(entries, recents, 'diner', D), ['b:riz', 'b:poulet', 'b:trop-vieux', 'b:demain'], 'riz déjà en tête, pas en double')
  assert.deepEqual(mealRecents([], recents, 'collation', D), recents, 'rien à ce repas : les récents tels quels')
})

test('mealRecents : sans doublons, 40 au plus', () => {
  const entries = Array.from({ length: 30 }, (_, i) => e(D, 'collation', `b:m${i}`))
  const recents = [...Array.from({ length: 30 }, (_, i) => `b:r${i}`), 'b:m3', 'b:m7']
  const r = mealRecents(entries, recents, 'collation', D)
  assert.equal(r.length, 40)
  assert.equal(new Set(r).size, 40)
  assert.equal(r.filter((x) => x === 'b:m3').length, 1)
  assert.ok(r.slice(0, 30).every((x) => x.startsWith('b:m')), 'ceux du repas d’abord')
  assert.deepEqual(r.slice(30), ['b:r0', 'b:r1', 'b:r2', 'b:r3', 'b:r4', 'b:r5', 'b:r6', 'b:r7', 'b:r8', 'b:r9'])
})

test('mealRecents : les aliments copiés par « Comme hier » comptent (copyEntries ne touche pas aux récents)', () => {
  useStore.setState({
    ...defaultData(),
    entries: [e('2026-11-28', 'petit_dej', 'b:skyr'), e('2026-11-28', 'petit_dej', 'b:muesli'), e('2026-11-27', 'dejeuner', 'b:riz')],
    recents: ['b:riz', 'b:pates', 'b:poulet'],
  })
  const ids = useStore.getState().copyEntries('2026-11-28', D, 'petit_dej')
  assert.equal(ids.length, 2)
  const s = useStore.getState()
  assert.deepEqual(s.recents, ['b:riz', 'b:pates', 'b:poulet'], 'les récents du store ne bougent pas')
  // Skyr et muesli : 2 prises chacun (hier + la copie) ; à égalité, le plus récent (la copie du muesli) d'abord.
  assert.deepEqual(mealRecents(s.entries, s.recents, 'petit_dej', D), ['b:muesli', 'b:skyr', 'b:riz', 'b:pates', 'b:poulet'])
})
