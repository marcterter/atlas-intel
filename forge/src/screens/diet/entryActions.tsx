// Actions sur un aliment noté, partagées par Diète et le détail d'une macro.
import { menuDialog } from '../../components/ui.tsx'
import { FoodDetail } from './FoodDetail.tsx'
import { useStore } from '../../store/store.ts'
import { getFood } from '../../store/selectors.ts'
import { ui } from '../../store/ui.ts'
import { MEALS } from '../../lib/nutrition.ts'
import { fmt } from '../../lib/format.ts'
import type { FoodEntry } from '../../lib/types.ts'

/** Retire l'aliment, avec « Annuler » dans le toast. */
export function removeEntryWithUndo(e: FoodEntry) {
  useStore.getState().deleteEntry(e.id)
  ui.undo(`Aliment retiré · ${e.name}`, () => useStore.getState().restoreEntries([e]))
}

/** Ouvre l'aliment noté (sa fiche si l'aliment ou la recette existe encore, sinon « Retirer »), à sa date. */
export function openEntry(e: FoodEntry) {
  const food = e.foodId ? getFood(useStore.getState(), e.foodId) : undefined
  if (food) ui.push(<FoodDetail food={food} date={e.date} meal={e.meal} entryId={e.id} />)
  else
    void menuDialog(e.name, [{ id: 'del', label: 'Retirer', icon: 'trash', danger: true }]).then((c) => {
      if (c === 'del') removeEntryWithUndo(e)
    })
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
