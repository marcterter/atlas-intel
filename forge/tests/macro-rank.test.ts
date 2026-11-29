import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fmtMacro, rankByMacro as rank0, type RankScope } from '../src/lib/macroRank.ts'
import { AGENT_PORTION, entriesOn, type MacroKey } from '../src/lib/nutrition.ts'
import type { FoodEntry } from '../src/lib/types.ts'

const D = '2026-11-29'
const rankByMacro = (list: FoodEntry[], date: string, macro: MacroKey, scope: RankScope = 'day') => rank0(entriesOn(list, date), macro, { scope })
let t = 0
const e = (meal: FoodEntry['meal'], name: string, foodId: string | null, grams: number, n: Partial<FoodEntry['n']>, extra: Partial<FoodEntry> = {}): FoodEntry => ({
  id: `e${++t}`, date: D, meal, foodId, name, grams, n: { kcal: 0, protein: 0, carbs: 0, fat: 0, ...n }, createdAt: t, ...extra,
})
const day: FoodEntry[] = [
  e('petit_dej', 'Flocons d’avoine', 'b:avoine', 70, { kcal: 260, protein: 9.4, carbs: 41.1, fat: 4.9, fiber: 7 }),
  e('petit_dej', 'Whey protéine', 'b:whey', 30, { kcal: 116, protein: 22.5, carbs: 2.4, fat: 1.8 }),
  e('petit_dej', 'Pancakes protéinés', 'r:pan', 142.5, { kcal: 280, protein: 19.6, carbs: 31.4, fat: 7.9, fiber: 3.75 }, { portionLabel: '3 pancakes' }),
  e('dejeuner', 'Riz basmati cuit', 'b:riz', 250, { kcal: 315, protein: 7.2, carbs: 68.8, fat: 1, fiber: 1 }),
  e('dejeuner', 'Huile d’olive', 'b:huile', 10, { kcal: 90, fat: 10 }),
  e('collation', 'Whey protéine', 'b:whey', 30, { kcal: 116, protein: 22.5, carbs: 2.4, fat: 1.8 }),
  e('collation', 'Barre resto', null, 0, { kcal: 190, protein: 3, carbs: 28, fat: 7, fiber: 2 }),
  e('diner', 'Pizza 4 fromages', null, 330, { kcal: 890, protein: 38, carbs: 92, fat: 40, fiber: 5 }, { portionLabel: AGENT_PORTION }),
  { ...e('diner', 'Vieux', 'b:x', 10, { carbs: 50 }), date: '2026-11-28' },
]

test('journée : classée par glucides, parts du total, ordre décroissant', () => {
  const r = rankByMacro(day, D, 'carbs')
  assert.deepEqual(r.rows.map((x) => x.name), ['Pizza 4 fromages', 'Riz basmati cuit', 'Flocons d’avoine', 'Pancakes protéinés', 'Barre resto', 'Whey protéine'])
  assert.equal(Math.round(r.total * 10) / 10, 266.1)
  assert.ok(Math.abs(r.rows.reduce((s, x) => s + x.share, 0) - 1) < 1e-9)
  assert.equal(r.zero, 1) // l'huile n'apporte pas de glucides
})

test('journée : deux prises du même aliment fusionnées, avec leurs repas', () => {
  const r = rankByMacro(day, D, 'protein')
  const whey = r.rows.find((x) => x.name === 'Whey protéine')!
  assert.equal(whey.value, 45)
  assert.equal(whey.grams, 60)
  assert.deepEqual(whey.meals, ['petit_dej', 'collation'])
  assert.equal(whey.entryIds.length, 2)
  assert.equal(r.rows[0].name, 'Whey protéine') // 45 g > pizza 38 g : la vraie première source
})

test('repas : seulement ce repas, sans fusion, et puces par repas sur la journée', () => {
  const r = rankByMacro(day, D, 'protein', 'collation')
  assert.deepEqual(r.rows.map((x) => x.name), ['Whey protéine', 'Barre resto'])
  assert.equal(r.rows[0].entryIds.length, 1)
  assert.equal(Math.round(r.byMeal.petit_dej * 10) / 10, 51.5)
  assert.equal(r.byMeal.diner, 38)
})

test('types de ligne : recette, ajout rapide, estimation de l’agent', () => {
  const r = rankByMacro(day, D, 'kcal')
  const kind = (n: string) => r.rows.find((x) => x.name === n)!.kind
  assert.equal(kind('Pancakes protéinés'), 'recipe')
  assert.equal(kind('Barre resto'), 'quick')
  assert.equal(kind('Pizza 4 fromages'), 'agent')
  assert.equal(kind('Riz basmati cuit'), 'food')
  assert.equal(r.rows.find((x) => x.name === 'Pancakes protéinés')!.portionLabel, '3 pancakes')
})

test('fibres absentes (anciennes entrées) = 0, total nul sans division par zéro', () => {
  const r = rankByMacro([e('diner', 'Steak', 'b:s', 150, { kcal: 250, protein: 40, fat: 10 })], D, 'fiber')
  assert.equal(r.total, 0)
  assert.deepEqual(r.rows, [])
  assert.equal(r.zero, 1)
  const empty = rankByMacro([], D, 'carbs', 'diner')
  assert.equal(empty.total, 0)
  assert.equal(empty.zero, 0)
})

test('valeurs aberrantes (NaN, négatives) ignorées', () => {
  const r = rankByMacro([e('diner', 'Bug', null, 0, { kcal: 100, carbs: Number.NaN }), e('diner', 'Neg', null, 0, { kcal: 50, carbs: -3 }), e('diner', 'Pain', 'b:p', 50, { kcal: 130, carbs: 25 })], D, 'carbs')
  assert.deepEqual(r.rows.map((x) => x.name), ['Pain'])
  assert.equal(r.total, 25)
  assert.equal(r.rows[0].share, 1)
})

test('égalité : l’entrée notée la première passe devant', () => {
  const r = rankByMacro([e('diner', 'B', 'b:b', 10, { carbs: 10 }), e('diner', 'A', 'b:a', 10, { carbs: 10 })], D, 'carbs')
  assert.deepEqual(r.rows.map((x) => x.name), ['B', 'A'])
})

test('AGENT_PORTION : le libellé que le store pose sur les aliments de l’agent de nuit', () => {
  assert.equal(AGENT_PORTION, 'estimé par l’agent')
})

test('sans foodId : fusion par type et nom normalisé, jamais un ajout rapide avec une estimation', () => {
  const list = [
    e('dejeuner', 'Barre resto', null, 0, { kcal: 190, carbs: 28 }),
    e('collation', 'barre  Résto', null, 0, { kcal: 190, carbs: 28 }),
    e('diner', 'Barre resto', null, 40, { kcal: 180, carbs: 26 }, { portionLabel: AGENT_PORTION }),
  ]
  const day = rankByMacro(list, D, 'carbs')
  assert.equal(day.rows.length, 2)
  assert.equal(day.rows[0].kind, 'quick')
  assert.equal(day.rows[0].value, 56)
  assert.deepEqual(day.rows[0].meals, ['dejeuner', 'collation'])
  assert.equal(day.rows[1].kind, 'agent')
  // Sur un repas, chaque prise reste une ligne (un toucher ouvre exactement cette entrée).
  assert.equal(rank0(list, 'carbs', { scope: 'day', merge: false }).rows.length, 3)
})

test('valeur affichée : une décimale sous 10 g, kcal entières', () => {
  assert.equal(fmtMacro(92.4, 'carbs'), '92 g')
  assert.equal(fmtMacro(3.84, 'fiber'), '3,8 g')
  assert.equal(fmtMacro(4, 'fat'), '4 g')
  assert.equal(fmtMacro(889.6, 'kcal'), '890 kcal')
  assert.equal(fmtMacro(7.4, 'kcal'), '7 kcal')
})

test('résumé de la feuille : à l’unité, comme la Diète (« 27 / 30 g · reste 3 g »)', async () => {
  const { roundedLeft } = await import('../src/lib/macroRank.ts')
  assert.deepEqual(roundedLeft(26.9, 30), { total: 27, goal: 30, left: 3 })
  assert.deepEqual(roundedLeft(26.2, 30), { total: 26, goal: 30, left: 4 })
  assert.deepEqual(roundedLeft(147.6, 150), { total: 148, goal: 150, left: 2 })
  assert.deepEqual(roundedLeft(180.4, 180), { total: 180, goal: 180, left: 0 }, 'pas de « +0,4 g » en rouge')
  assert.deepEqual(roundedLeft(0.4, 30), { total: 0, goal: 30, left: 30 })
  assert.deepEqual(roundedLeft(2412, 2400), { total: 2412, goal: 2400, left: -12 })
})
