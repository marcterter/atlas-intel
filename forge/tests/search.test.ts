import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editDistance, normalize, terms } from '../src/lib/search.ts'
import { EXERCISES, searchExercises } from '../src/data/exercises.ts'
import { BASE_FOODS, searchFoods } from '../src/data/foods.ts'
import { kcalFromMacros } from '../src/lib/nutrition.ts'
import { baseSessionName, lastSessionLike, sessionFamily } from '../src/lib/training.ts'
import type { Exercise, Food, Session } from '../src/lib/types.ts'

const foods = (q: string, n = 8) => searchFoods(q, BASE_FOODS, n).map((f) => f.name)
const exos = (q: string, list: Exercise[] = EXERCISES) => searchExercises(q, list).map((e) => e.name)

test('outils : accents, pluriels, petits mots, distance de frappe', () => {
  assert.equal(normalize('Œufs brouillés'), 'oeufs brouilles')
  assert.deepEqual(terms('Pommes de terre'), ['pomme', 'terre'])
  assert.deepEqual(terms('Fentes bulgares'), ['fente', 'bulgare'])
  assert.equal(editDistance('bananne', 'banane'), 1)
  assert.equal(editDistance('tracton', 'traction'), 1)
  assert.equal(editDistance('yaourt', 'yahourt'), 1)
  assert.equal(editDistance('ab', 'ba'), 1, 'deux lettres inversées')
  assert.ok(editDistance('poulet', 'banane', 2) > 2)
})

test('aliments : les recherches qui ne trouvaient rien', () => {
  assert.ok(foods('pommes de terre')[0].startsWith('Pomme de terre'))
  assert.ok(foods('pommes de terre').includes('Pomme de terre crue'))
  assert.equal(foods('pommes')[0], 'Pomme', 'le fruit au pluriel')
  assert.equal(foods('maizena')[0], 'Maïzena (fécule de maïs)')
  assert.equal(foods('maïzena')[0], 'Maïzena (fécule de maïs)')
  assert.ok(foods('fécule').includes('Fécule de pomme de terre'))
  assert.equal(foods('pain burger')[0], 'Pain burger (bun)')
  assert.ok(foods('gaufre').includes('Gaufre de pommes de terre surgelée'))
  assert.equal(foods('gaufre de pommes de terre')[0], 'Gaufre de pommes de terre surgelée')
  assert.ok(foods('pdt').every((n) => /pomme|potatoes/i.test(n)), 'pdt = pommes de terre')
  assert.ok(foods('spaghettis').includes('Pâtes cuites'))
})

test('aliments : pas de faux positifs par le rayon, rayons cherchables', () => {
  const oeufs = foods('oeufs', 20)
  assert.equal(oeufs[0], 'Œuf entier')
  assert.ok(!oeufs.some((n) => /lait|yaourt|skyr|b(œ|oe)uf/i.test(n)), `« oeufs » ne ramène pas les laitages : ${oeufs.join(', ')}`)
  assert.ok(!foods('skyr').some((n) => /whisky/i.test(n)), 'pas de morceaux de mots collés')
  assert.ok(foods('resto', 100).length >= 25, 'le rayon resto')
  assert.ok(foods('fromage', 30).includes('Comté'), 'rayon fromages')
  assert.ok(foods('fruits', 40).includes('Banane'), 'rayon fruits')
})

test('aliments : fautes de frappe et mot en cours de frappe', () => {
  assert.equal(foods('bananne')[0], 'Banane')
  assert.ok(foods('yahourt')[0].startsWith('Yaourt'))
  assert.ok(foods('frmage').some((n) => n.startsWith('Fromage')))
  assert.ok(foods('pomes de tere')[0].startsWith('Pomme de terre'))
  assert.ok(foods('pou').some((n) => n.includes('poulet')), 'début de mot')
  assert.deepEqual(foods('zzzzqx'), [])
})

test('aliments : ceux qu’on note souvent et les perso remontent', () => {
  const used = new Map([['b:blanc-de-poulet-cru', 12]])
  assert.equal(searchFoods('poulet', BASE_FOODS, 5, used)[0].name, 'Blanc de poulet cru')
  assert.equal(foods('riz')[0], 'Riz blanc cru', 'sans historique : les aliments courants d’abord')
  const perso: Food = { id: 'p:1', name: 'Poulet curry maison', source: 'perso', unit: 'g', per100: { kcal: 150, protein: 20, carbs: 5, fat: 5 } }
  assert.equal(searchFoods('poulet curry', [...BASE_FOODS, perso], 5)[0].name, 'Poulet curry maison')
})

test('base d’aliments : identifiants uniques, kcal cohérentes avec les macros (hors alcool)', () => {
  assert.ok(BASE_FOODS.length >= 340)
  assert.equal(new Set(BASE_FOODS.map((f) => f.id)).size, BASE_FOODS.length)
  const alcool = /vin |champagne|spritz|mojito|pastis|whisky|bière blonde/i
  for (const f of BASE_FOODS) {
    if (alcool.test(`${f.name} `)) continue
    const m = kcalFromMacros(f.per100) + 2 * (f.per100.fiber ?? 0)
    assert.ok(Math.abs(m - f.per100.kcal) <= f.per100.kcal * 0.06 + 3, `${f.name} : ${f.per100.kcal} kcal pour ${m} par les macros`)
  }
})

test('exercices : les noms du programme du coach (anglais, variantes) trouvent le bon exercice', () => {
  const cases: [string, string][] = [
    ['Tirage vertical unilatéral', 'Tirage vertical unilatéral'],
    ['Développé couché à la smith', 'Développé couché Smith'],
    ['Développé incliné à la smith', 'Développé incliné Smith'],
    ['Tirage horizontal machine', 'Rowing machine'],
    ['Écarté à la poulie sur banc', 'Écarté poulie sur banc'],
    ['Élévation latérale unilatéral cuff de poignet', 'Élévations latérales poulie'],
    ['Curl pupitre unilatéral avec haltères', 'Curl pupitre unilatéral haltère'],
    ['Overhead triceps extension cable', 'Extension nuque poulie'],
    ['Adductor machine', 'Adduction machine'],
    ['Seated leg curl', 'Leg curl assis'],
    ['Pendulum', 'Pendulum squat'],
    ['Leg press', 'Presse à cuisses'],
    ['Stiff leg deadlift', 'Soulevé de terre jambes tendues'],
    ['Crunch poulie abdos', 'Crunch poulie'],
    ['tirage poitrine', 'Tirage vertical'],
    ['squat bulgare', 'Fentes bulgares'],
    ['lat pulldown', 'Tirage vertical'],
    ['rdl', 'Soulevé de terre roumain'],
    ['hip thrust', 'Hip thrust barre'],
  ]
  for (const [q, want] of cases) assert.equal(exos(q)[0], want, q)
  assert.ok(exos('Extension mollet').every((n) => n.startsWith('Mollets')))
  assert.ok(exos('Rotation latérale abdos').includes('Rotation du buste à la poulie'))
})

test('exercices : muscle, matériel, fautes, mot en cours de frappe', () => {
  assert.ok(exos('mollets').length >= 5)
  assert.ok(exos('pecs').length >= 15, 'groupe musculaire')
  assert.ok(exos('ischios').includes('Leg curl assis'))
  assert.ok(exos('smith').includes('Développé incliné Smith') && exos('smith').length <= 10, 'matériel')
  assert.equal(exos('tracton')[0], 'Tractions pronation')
  assert.ok(exos('devlopé incliné').every((n) => n.startsWith('Développé')))
  assert.ok(exos('le').includes('Leg extension'), '« le » en tapant « leg »')
  assert.equal(searchExercises('', EXERCISES), EXERCISES, 'sans recherche : la liste entière')
  assert.equal(new Set(EXERCISES.map((e) => e.id)).size, EXERCISES.length)
  assert.ok(EXERCISES.length >= 160)
})

test('exercices : à nom égal, ceux déjà faits et les perso passent devant', () => {
  const coach: Exercise = { id: 'c1', name: 'Tirage vertical unilatéral', muscle: 'dos', equipment: 'poulie', kind: 'weight', custom: true }
  const list = [...EXERCISES, coach]
  assert.equal(searchExercises('tirage vertical', list, new Map([['c1', 4]]))[0].id, 'c1')
  assert.equal(searchExercises('tirage vertical', list)[0].id, 'tirage-vertical')
})

test('séances : la dernière fois de la même séance, sinon du même jour du coach, sinon du même nom', () => {
  const at = (d: string) => new Date(`${d}T18:00:00`).getTime()
  const mk = (id: string, date: string, extra: Partial<Session>): Session => ({
    id,
    routineId: null,
    name: 'Séance',
    date,
    startedAt: at(date),
    endedAt: at(date) + 3600e3,
    exercises: [{ uid: `${id}-e`, exerciseId: 'dc-barre', restSec: 90, superset: null, sets: [{ id: `${id}-s`, type: 'normal', weight: 80, reps: 8, seconds: null, km: null, kcal: null, done: true }] }],
    ...extra,
  })
  const sessions = [
    mk('a', '2026-11-16', { routineId: 'r1', name: 'Upper A', coachDay: 'LUNDI' }),
    mk('b', '2026-11-23', { routineId: 'r9', name: 'Upper 1', coachDay: 'LUNDI' }),
    mk('c', '2026-11-24', { routineId: 'r2', name: 'Lower B' }),
    { ...mk('vide', '2026-11-25', { routineId: 'r1', name: 'Upper A' }), exercises: [] },
  ]
  const cur = { id: 'now', routineId: 'r1', coachDay: 'LUNDI', name: 'Upper A', startedAt: at('2026-11-30') }
  assert.equal(lastSessionLike(sessions, cur)?.id, 'a', 'même séance, la vide ne compte pas')
  assert.equal(lastSessionLike(sessions, { ...cur, routineId: 'r5' })?.id, 'b', 'même jour du coach')
  assert.equal(lastSessionLike(sessions, { ...cur, routineId: null, coachDay: null, name: 'lower b' })?.id, 'c', 'même nom')
  assert.equal(lastSessionLike(sessions, { ...cur, startedAt: at('2026-11-10') }), null, 'rien avant')
})

test('historique : séances reprises du coach rangées avec leur séance du programme', () => {
  assert.equal(baseSessionName('Upper A · semaine 7'), 'Upper A')
  assert.equal(baseSessionName('Upper 1'), 'Upper 1')
  const routines = [{ id: 'r1', name: 'Upper A', coachDay: 'LUNDI' }, { id: 'r9', name: 'Upper 1' }]
  assert.equal(sessionFamily({ routineId: 'r1', coachDay: 'LUNDI', name: 'Upper A · semaine 7' }, routines), 'Upper A')
  assert.equal(sessionFamily({ routineId: null, coachDay: 'LUNDI', name: 'Lundi · semaine 1' }, routines), 'Upper A', 'par le jour du coach')
  assert.equal(sessionFamily({ routineId: 'r9', coachDay: 'LUNDI', name: 'Upper 1' }, routines), 'Upper 1', 'ta séance reste la tienne')
  assert.equal(sessionFamily({ routineId: null, coachDay: null, name: 'Séance libre' }, routines), 'Séance libre')
})
