// Actions sur un aliment noté, partagées par Diète, l'ajout d'aliment et le détail d'une macro.
import { menuDialog } from '../../components/ui.tsx'
import { FoodDetail } from './FoodDetail.tsx'
import { QuickAdd } from './CustomFood.tsx'
import { useStore } from '../../store/store.ts'
import { getFood } from '../../store/selectors.ts'
import { ui } from '../../store/ui.ts'
import { MEALS } from '../../lib/nutrition.ts'
import { addDays } from '../../lib/date.ts'
import { fmt } from '../../lib/format.ts'
import type { FoodEntry, ISODate, MealId } from '../../lib/types.ts'

/** Retire l'aliment, avec « Annuler » dans le toast. */
export function removeEntryWithUndo(e: FoodEntry) {
  useStore.getState().deleteEntry(e.id)
  ui.undo(`Aliment retiré · ${e.name}`, () => useStore.getState().restoreEntries([e]))
}

/**
 * Ouvre l'aliment noté, à sa date : sa fiche si l'aliment ou la recette existe encore, sinon les valeurs notées
 * à corriger (estimation de l'agent, ajout rapide, aliment supprimé depuis).
 */
export function openEntry(e: FoodEntry) {
  const food = e.foodId ? getFood(useStore.getState(), e.foodId) : undefined
  if (food) ui.push(<FoodDetail food={food} date={e.date} meal={e.meal} entryId={e.id} />)
  else ui.push(<QuickAdd date={e.date} meal={e.meal} entryId={e.id} />)
}

/** Copie d'hier (un repas ou toute la journée) sur `date`, annulable. */
export function copyFromYesterday(date: ISODate, meal: MealId | null) {
  const s = useStore.getState()
  const ids = s.copyEntries(addDays(date, -1), date, meal)
  if (!ids.length) {
    ui.toast('Rien à copier hier pour ce repas', 'info')
    return
  }
  const n = ids.length
  const where = meal ? ` · ${MEALS.find((m) => m.id === meal)?.label ?? ''}` : ''
  ui.undo(`${n} aliment${n > 1 ? 's' : ''} copié${n > 1 ? 's' : ''} depuis la veille${where}`, () => useStore.getState().deleteEntries(ids))
}

/** Une ligne qui regroupe plusieurs prises du même aliment : choisir laquelle ouvrir. */
export async function openEntries(entries: FoodEntry[]) {
  if (entries.length <= 1) {
    if (entries[0]) openEntry(entries[0])
    return
  }
  const short = (e: FoodEntry) => MEALS.find((m) => m.id === e.meal)?.short ?? ''
  const c = await menuDialog(
    entries[0].name,
    entries.map((e) => ({ id: e.id, label: `${short(e)} · ${e.grams ? `${fmt(e.grams)} g` : (e.portionLabel ?? 'ajout rapide')}` })),
  )
  const picked = entries.find((e) => e.id === c)
  if (picked) openEntry(picked)
}
