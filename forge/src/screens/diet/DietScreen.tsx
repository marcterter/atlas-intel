import { useMemo } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { SwipeToDelete } from '../../components/Swipe.tsx'
import { menuDialog } from '../../components/ui.tsx'
import { editFiberGoal } from './fiber.ts'
import { DayTypeSwitch, useDayLabel } from './DayType.tsx'
import { AddFood } from './AddFood.tsx'
import { MacroBars, MacroDots, MacroSummary } from './components.tsx'
import { openMacroDetail } from './MacroDetail.tsx'
import { openEntry, removeEntryWithUndo } from './entryActions.tsx'
import { RecipeEditor } from './Recipes.tsx'
import { useStore } from '../../store/store.ts'
import { dayTargets, getFood, isTrainingDay } from '../../store/selectors.ts'
import { ui, useUI } from '../../store/ui.ts'
import { MEALS, MEAL_LABEL, dayTotals, editMacro, kcalFromMacros, macrosLookIncomplete, mealForNow, sumNutrients, unexplainedKcal } from '../../lib/nutrition.ts'
import { addDays, cap, relativeDay, formatLong, todayISO } from '../../lib/date.ts'
import { fmt } from '../../lib/format.ts'
import { uid } from '../../lib/id.ts'
import type { MealId } from '../../lib/types.ts'

export function openAddFood(date: string, meal?: MealId) {
  ui.push(<AddFood date={date} meal={meal ?? mealForNow()} />)
}

export function DietScreen() {
  const date = useUI((s) => s.date)
  const setDate = useUI((s) => s.setDate)
  const entries = useStore((s) => s.entries)
  const targets = useStore((s) => s.targets)
  const foods = useStore((s) => s.foods)
  const recipes = useStore((s) => s.recipes)
  const copyEntries = useStore((s) => s.copyEntries)
  const deleteEntries = useStore((s) => s.deleteEntries)
  const restoreEntries = useStore((s) => s.restoreEntries)
  const hapticsOn = useStore((s) => s.settings.haptics)
  const t = useStore((s) => dayTargets(s, date))
  const onDay = useStore((s) => isTrainingDay(s, date))
  // Objectif du jour dont les kcal et les macros ne collent pas (saisi avant que les deux soient liés).
  const targetGap = t.kcal - kcalFromMacros(t)
  const targetName = targets.rest ? (onDay ? 'Jour ON' : 'Jour OFF') : 'Ton objectif'
  const fixTargets = (mode: 'kcal' | 'macros') => {
    const s = useStore.getState()
    const key = s.targets.rest && !isTrainingDay(s, date) ? 'rest' : 'base'
    const cur = s.targets[key]
    if (!cur) return
    const next = mode === 'kcal' ? editMacro(cur, 'kcal', cur.kcal) : { ...cur, kcal: kcalFromMacros(cur) }
    s.setTargets({ ...s.targets, [key]: next })
    ui.toast(`${targetName} : ${fmt(next.kcal)} kcal · P ${next.protein} · G ${next.carbs} · L ${next.fat}`, 'ok')
  }
  const dayLabelShort = useDayLabel(date, true)
  const dayEntries = useMemo(() => entries.filter((e) => e.date === date).sort((a, b) => a.createdAt - b.createdAt), [entries, date])
  const totals = useMemo(() => dayTotals(entries, date), [entries, date])
  // Kcal que ni les macros ni les fibres (~2 kcal/g sur les étiquettes) n'expliquent : des valeurs incomplètes.
  const gap = unexplainedKcal(totals)
  const flagged = dayEntries.filter((e) => macrosLookIncomplete(e.n)).length
  const yesterday = useMemo(() => entries.filter((e) => e.date === addDays(date, -1)), [entries, date])
  const yesterdayCount = yesterday.length

  // Copie d'hier (un repas ou toute la journée), annulable.
  const copyFromYesterday = (meal: MealId | null) => {
    const ids = copyEntries(addDays(date, -1), date, meal)
    if (!ids.length) {
      ui.toast('Rien à copier hier pour ce repas', 'info')
      return
    }
    const n = ids.length
    const where = meal ? ` · ${MEALS.find((m) => m.id === meal)?.label ?? ''}` : ''
    ui.undo(`${n} aliment${n > 1 ? 's' : ''} copié${n > 1 ? 's' : ''} depuis la veille${where}`, () => deleteEntries(ids))
  }

  const mealMenu = async (meal: MealId) => {
    const removed = dayEntries.filter((e) => e.meal === meal)
    const c = await menuDialog(MEALS.find((m) => m.id === meal)?.label ?? '', [
      { id: 'copy', label: 'Copier le même repas d’hier', icon: 'copy' },
      { id: 'recipe', label: 'Enregistrer comme recette', icon: 'book' },
      ...(removed.length ? [{ id: 'clear', label: 'Vider ce repas', icon: 'trash', danger: true }] : []),
    ])
    if (c === 'copy') copyFromYesterday(meal)
    if (c === 'recipe') {
      const ingredients = dayEntries
        .filter((e) => e.meal === meal && e.foodId && e.grams > 0)
        .map((e) => {
          const f = getFood({ foods, recipes }, e.foodId as string)
          return f ? { foodId: f.id, name: f.name, grams: e.grams, per100: f.per100 } : null
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
      if (!ingredients.length) return ui.toast('Ajoute d’abord des aliments pesés', 'info')
      const id = uid()
      useStore.getState().saveRecipe({ id, name: `${MEALS.find((x) => x.id === meal)?.label ?? 'Repas'} maison`, portions: 1, ingredients, createdAt: Date.now(), updatedAt: Date.now() })
      ui.push(<RecipeEditor recipeId={id} />)
      ui.toast('Recette créée : renomme-la si besoin', 'ok')
    }
    if (c === 'clear' && removed.length) {
      // Un seul geste, sans confirmation : « Annuler » dans le toast remet tout le repas.
      deleteEntries(removed.map((e) => e.id))
      const n = removed.length
      ui.undo(`${n} aliment${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''} · ${MEAL_LABEL[meal]}`, () => restoreEntries(removed))
    }
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h1 className="display screen-title">Diète</h1>
          <div className="subtitle">
            {cap(date === todayISO() ? formatLong(date) : relativeDay(date))}
          </div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button className="icon-btn filled" onClick={() => setDate(addDays(date, -1))} aria-label="Jour précédent">
            <Icon name="chevron-left" />
          </button>
          <button className="icon-btn filled" onClick={() => setDate(addDays(date, 1))} aria-label="Jour suivant">
            <Icon name="chevron-right" />
          </button>
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <MacroSummary n={totals} t={t} fiberGoal={targets.fiber} macros={false} onKcal={() => openMacroDetail(date, 'kcal')}>
            <div className="row-between" style={{ gap: 8 }}>
              <span className="tiny faint">{dayLabelShort}</span>
              <DayTypeSwitch date={date} />
            </div>
          </MacroSummary>
          <div className="hr" />
          <MacroBars n={totals} t={t} fiberGoal={targets.fiber} onRow={(k) => openMacroDetail(date, k)} onFiberGoal={editFiberGoal} />
          {gap > 60 && (
            // Les kcal des étiquettes comptent aussi les fibres (~2 kcal/g) : seul l'écart restant signale des macros manquantes.
            <div className="faint tiny" style={{ marginTop: 12 }}>
              {flagged > 0
                ? `⚠ ${fmt(gap)} kcal ne viennent pas des macros : ${flagged} aliment${flagged > 1 ? 's' : ''} à vérifier (marqué${flagged > 1 ? 's' : ''} ⚠ plus bas).`
                : `⚠ ${fmt(gap)} kcal ne viennent pas des macros (valeurs d’étiquette incomplètes).`}
            </div>
          )}
          {Math.abs(targetGap) > 30 && (
            <div className="callout small targets-gap" style={{ marginTop: 12 }}>
              <div>
                {targetName} : objectif {fmt(t.kcal)} kcal, mais tes macros en font {fmt(kcalFromMacros(t))}. Choisis :
              </div>
              <div className="row" style={{ gap: 16, marginTop: 6, flexWrap: 'wrap' }}>
                {t.kcal - t.protein * 4 - t.fat * 9 >= 0 && (
                  <button className="link-btn" onClick={() => fixTargets('kcal')}>
                    {fmt(t.kcal)} kcal (glucides {editMacro(t, 'kcal', t.kcal).carbs} g)
                  </button>
                )}
                <button className="link-btn" onClick={() => fixTargets('macros')}>
                  {fmt(kcalFromMacros(t))} kcal (macros gardées)
                </button>
              </div>
            </div>
          )}
        </div>

        {dayEntries.length === 0 && yesterdayCount > 0 && (
          <button
            className="btn soft block"
            onClick={() => copyFromYesterday(null)}
          >
            <Icon name="copy" size={18} /> Reprendre la journée de la veille
          </button>
        )}

        {MEALS.map((m) => {
          const items = dayEntries.filter((e) => e.meal === m.id)
          const sub = sumNutrients(items.map((e) => e.n))
          // Repas vide aujourd'hui mais pris hier : le reprendre en un geste.
          const again = items.length === 0 ? yesterday.filter((e) => e.meal === m.id) : []
          return (
            <div className="card flush meal-card" key={m.id}>
              <div className="meal-head">
                {items.length > 0 ? (
                  // Tout le résumé du repas ouvre son détail (les pastilles, trop petites, ne se touchent pas une à une).
                  <button className="grow meal-head-btn" onClick={() => openMacroDetail(date, 'kcal', m.id)} aria-label={`Détail · ${m.label}`}>
                    <div className="card-title">{m.label}</div>
                    <div className="row small" style={{ gap: 10, marginTop: 2 }}>
                      <b className="num">{fmt(sub.kcal)} kcal</b>
                      <MacroDots n={sub} fiber />
                    </div>
                  </button>
                ) : (
                  <div className="grow">
                    <div className="card-title">{m.label}</div>
                    <div className="faint small">Rien pour l’instant</div>
                  </div>
                )}
                <button className="icon-btn" onClick={() => mealMenu(m.id)} aria-label={`Options ${m.label}`}>
                  <Icon name="more" />
                </button>
                <button className="icon-btn accent" onClick={() => openAddFood(date, m.id)} aria-label={`Ajouter au ${m.label}`}>
                  <Icon name="plus" />
                </button>
              </div>
              {again.length > 0 && (
                <button className="meal-again" onClick={() => copyFromYesterday(m.id)}>
                  <Icon name="copy" size={16} />
                  <span className="grow ellipsis">
                    Comme hier · {again.length} aliment{again.length > 1 ? 's' : ''}
                  </span>
                  <b className="num">{fmt(sumNutrients(again.map((e) => e.n)).kcal)} kcal</b>
                </button>
              )}
              {items.map((e) => (
                <SwipeToDelete key={e.id} onDelete={() => removeEntryWithUndo(e)} label="Retirer" vibrate={hapticsOn}>
                <button className="food-row" onClick={() => openEntry(e)}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="ellipsis" style={{ fontWeight: 600 }}>
                      {e.name}
                    </div>
                    <div className="faint small ellipsis">
                      {[e.brand, e.portionLabel ?? (e.grams ? `${fmt(e.grams)} g` : 'ajout rapide')].filter(Boolean).join(' · ')}
                      {macrosLookIncomplete(e.n) && <span style={{ color: 'var(--warn)' }}> · ⚠ macros à vérifier</span>}
                    </div>
                  </div>
                  <div className="kcal">{fmt(e.n.kcal)}</div>
                </button>
                </SwipeToDelete>
              ))}
            </div>
          )
        })}

        <button className="btn block" onClick={() => openAddFood(date)}>
          <Icon name="plus" size={20} /> Ajouter un aliment
        </button>
      </div>
    </div>
  )
}
