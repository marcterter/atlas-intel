// Aliments classés par leur apport d'une macro (détail d'une macro dans Diète et Aujourd'hui).
import type { FoodEntry, MealId } from './types.ts'
import { AGENT_PORTION, MACRO_META, MEALS, type MacroKey } from './nutrition.ts'
import { normalize } from './search.ts'
import { fmt } from './format.ts'

/** « Journée » ou un repas. */
export type RankScope = 'day' | MealId
export type RankKind = 'food' | 'recipe' | 'quick' | 'agent'

export interface RankRow {
  /** id de l'entrée, ou clé de regroupement quand plusieurs prises du même aliment sont fusionnées. */
  key: string
  entryIds: string[]
  name: string
  brand?: string
  /** Repas d'où vient la ligne, dans l'ordre de la journée. */
  meals: MealId[]
  /** Quantité totale en g (0 = ajout rapide sans poids). */
  grams: number
  /** Libellé de portion quand il n'y a qu'une prise (« 3 pancakes »). */
  portionLabel?: string
  kind: RankKind
  /** Grammes (ou kcal) de la macro pour cette ligne. */
  value: number
  /** Part du total du périmètre, 0..1. */
  share: number
}

export interface MacroRanking {
  macro: MacroKey
  scope: RankScope
  /** Total du périmètre (toutes les entrées, y compris celles à 0). */
  total: number
  /** Lignes qui apportent la macro, de la plus grosse à la plus petite. */
  rows: RankRow[]
  /** Entrées du périmètre qui n'en apportent pas (< 0,05). */
  zero: number
  /** Total par repas pour les puces du sélecteur (toujours sur la journée). */
  byMeal: Record<MealId, number>
}

const EPS = 0.05

/** Valeur d'une macro pour une entrée : absente, NaN ou négative comptent 0. */
const val = (e: FoodEntry, m: MacroKey): number => {
  const v = m === 'fiber' ? (e.n.fiber ?? 0) : e.n[m]
  return Number.isFinite(v) && v > 0 ? v : 0
}

/** Valeur d'une macro à l'écran : « 92 g », une décimale sous 10 g (« 3,8 g »), kcal entières (« 890 kcal »). */
export function fmtMacro(v: number, macro: MacroKey, unit = true): string {
  const n = MACRO_META[macro].unit === 'g' && Math.abs(v) < 10 ? fmt(v, 1) : fmt(v)
  return unit ? `${n} ${MACRO_META[macro].unit}` : n
}

/**
 * Résumé « total / objectif · reste » de la feuille, à l'unité comme la Diète et Aujourd'hui : le reste se
 * calcule sur les chiffres affichés (« 27 / 30 g · reste 3 g », jamais « reste 3,1 g » ni « +0,4 g »).
 */
export function roundedLeft(total: number, goal: number): { total: number; goal: number; left: number } {
  const t = Math.round(total)
  const g = Math.round(goal)
  return { total: t, goal: g, left: g - t }
}

export function entryKind(e: Pick<FoodEntry, 'foodId' | 'portionLabel'>): RankKind {
  if (e.foodId?.startsWith('r:')) return 'recipe'
  if (e.foodId) return 'food'
  return e.portionLabel === AGENT_PORTION ? 'agent' : 'quick'
}

/** Même aliment noté plusieurs fois : même foodId, sinon même nom (ajouts rapides, estimations). */
function mergeKey(e: FoodEntry): string {
  return e.foodId ? `f:${e.foodId}` : `${entryKind(e)}:${normalize(e.name)}`
}

/**
 * Aliments (ceux d'une journée : `entriesOn(entries, date)`, ou d'une semaine) classés par leur apport d'une macro.
 * `merge` (défaut : sur la journée seulement) fusionne les prises du même aliment.
 */
export function rankByMacro(entries: FoodEntry[], macro: MacroKey, opts: { scope?: RankScope; merge?: boolean } = {}): MacroRanking {
  const scope = opts.scope ?? 'day'
  const day = [...entries].sort((a, b) => a.createdAt - b.createdAt)
  const byMeal = Object.fromEntries(MEALS.map((m) => [m.id, 0])) as Record<MealId, number>
  for (const e of day) if (e.meal in byMeal) byMeal[e.meal] += val(e, macro)
  const list = scope === 'day' ? day : day.filter((e) => e.meal === scope)
  const merge = opts.merge ?? scope === 'day'
  const total = list.reduce((s, e) => s + val(e, macro), 0)
  const groups = new Map<string, RankRow & { first: number }>()
  let zero = 0
  for (const e of list) {
    const v = val(e, macro)
    if (v < EPS) {
      zero++
      continue
    }
    const k = merge ? mergeKey(e) : e.id
    const g = groups.get(k)
    if (g) {
      g.entryIds.push(e.id)
      g.value += v
      g.grams += e.grams > 0 ? e.grams : 0
      if (!g.meals.includes(e.meal)) g.meals.push(e.meal)
      g.portionLabel = undefined
    } else {
      groups.set(k, { key: k, entryIds: [e.id], name: e.name, brand: e.brand, meals: [e.meal], grams: e.grams > 0 ? e.grams : 0, portionLabel: e.portionLabel, kind: entryKind(e), value: v, share: 0, first: e.createdAt })
    }
  }
  const order = (m: MealId) => MEALS.findIndex((x) => x.id === m)
  const rows = [...groups.values()]
    .map(({ first, ...r }) => ({ ...r, meals: [...r.meals].sort((a, b) => order(a) - order(b)), share: total > 0 ? r.value / total : 0, _first: first }))
    .sort((a, b) => b.value - a.value || a._first - b._first)
    .map(({ _first, ...r }) => r)
  return { macro, scope, total, rows, zero, byMeal }
}
