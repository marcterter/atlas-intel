// Détail d'une macro : les aliments du jour (ou d'un repas) classés par leur apport.
import { useMemo, useState } from 'react'
import { Segmented, Sheet } from '../../components/ui.tsx'
import { editFiberGoal } from './fiber.ts'
import { openEntries } from './entryActions.tsx'
import { openAddFood } from './DietScreen.tsx'
import { useStore } from '../../store/store.ts'
import { dayTargets } from '../../store/selectors.ts'
import { ui } from '../../store/ui.ts'
import { MACRO_META, MEALS, entriesOn, entryNeedsCheck, type MacroKey } from '../../lib/nutrition.ts'
import { fmtMacro, rankByMacro, roundedLeft, type RankRow, type RankScope } from '../../lib/macroRank.ts'
import { relativeDay } from '../../lib/date.ts'
import { fmt } from '../../lib/format.ts'
import type { FoodEntry, ISODate, MealId } from '../../lib/types.ts'

const KEYS: MacroKey[] = ['kcal', 'protein', 'carbs', 'fat', 'fiber']
const SHORT = Object.fromEntries(MEALS.map((m) => [m.id, m.short])) as Record<MealId, string>
const pct = (share: number) => `${fmt(share * 100)} %`

export function openMacroDetail(date: ISODate, macro: MacroKey, scope: RankScope = 'day') {
  ui.push(<MacroDetail date={date} macro={macro} scope={scope} />)
}

function MacroDetail({ date, macro: initialMacro, scope: initialScope }: { date: ISODate; macro: MacroKey; scope: RankScope }) {
  const [macro, setMacro] = useState(initialMacro)
  const [scope, setScope] = useState(initialScope)
  const entries = useStore((s) => s.entries)
  const t = useStore((s) => dayTargets(s, date))
  const fiberGoal = useStore((s) => s.targets.fiber)
  // Lu dans le store : la liste suit les modifications faites depuis la fiche d'un aliment.
  const day = useMemo(() => entriesOn(entries, date), [entries, date])
  const byId = useMemo(() => new Map(day.map((e) => [e.id, e])), [day])
  const r = useMemo(() => rankByMacro(day, macro, { scope }), [day, macro, scope])
  const meta = MACRO_META[macro]
  const label = meta.label.toLowerCase()
  const dayTotal = MEALS.reduce((s, m) => s + r.byMeal[m.id], 0)
  const goal = macro === 'fiber' ? fiberGoal : t[macro]
  const inScope = scope === 'day' ? day.length : day.filter((e) => e.meal === scope).length
  const v = (n: number) => fmtMacro(n, macro)

  const summary = () => {
    if (scope !== 'day') return `${v(r.total)} sur ce repas${dayTotal > 0 ? ` · ${pct(r.total / dayTotal)} de ta journée` : ''}`
    const top3 = r.rows.length >= 4 ? ` · les 3 premiers : ${pct(r.rows.slice(0, 3).reduce((s, x) => s + x.share, 0))}` : ''
    if (goal <= 0) return `${v(r.total)}${top3}`
    // À l'unité, comme la Diète et Aujourd'hui ; les lignes gardent leur décimale.
    const g = roundedLeft(r.total, goal)
    const u = (n: number) => `${fmt(n)} ${meta.unit}`
    return (
      <>
        {fmt(g.total)} / {u(g.goal)} ·{' '}
        {meta.atLeast && g.left <= 0 ? (
          <span className="ok">objectif atteint ✓</span>
        ) : g.left >= 0 ? (
          `reste ${u(g.left)}`
        ) : (
          <span style={{ color: 'var(--danger)' }}>+{u(-g.left)}</span>
        )}
        {top3}
      </>
    )
  }

  const rowMeta = (row: RankRow, list: FoodEntry[]) => {
    const parts: string[] = []
    if (scope === 'day') parts.push(row.meals.map((m) => SHORT[m]).join(' + '))
    // Comme dans la Diète : la portion (« 3 pancakes ») d'abord, sinon les grammes. L'estimation de l'agent porte
    // « estimé par l'agent » en portion : « estimé » suffit.
    if (row.portionLabel && row.kind !== 'agent') parts.push(row.portionLabel)
    else if (row.grams > 0) parts.push(`${fmt(row.grams)} g`)
    else if (row.kind !== 'agent') parts.push('ajout rapide')
    if (row.kind === 'recipe') parts.push('recette')
    if (row.entryIds.length > 1) parts.push(`${row.entryIds.length} prises`)
    return (
      <>
        {parts.join(' · ')}
        {row.kind === 'agent' && (
          <>
            {parts.length ? ' · ' : ''}
            <span style={{ color: 'var(--warn)' }}>estimé</span>
          </>
        )}
        {list.some(entryNeedsCheck) && ' · ⚠'}
      </>
    )
  }

  const cells: { id: RankScope; short: string; value: number }[] = [{ id: 'day', short: 'Journée', value: dayTotal }, ...MEALS.map((m) => ({ id: m.id, short: m.short, value: r.byMeal[m.id] }))]
  const first = r.rows[0]?.value ?? 0

  return (
    <Sheet title={`${meta.label} · ${relativeDay(date).toLowerCase()}`}>
      <div className="stack macro-detail">
        <Segmented
          value={macro}
          onChange={setMacro}
          options={KEYS.map((k) => ({
            value: k,
            label: (
              <>
                <i className="seg-dot" style={{ background: MACRO_META[k].color }} />
                {MACRO_META[k].short}
              </>
            ),
          }))}
        />

        <div className="macro-scope" role="tablist" aria-label="Journée ou repas">
          {cells.map((c) => (
            <button key={c.id} role="tab" aria-selected={scope === c.id} className={scope === c.id ? 'active' : ''} onClick={() => setScope(c.id)}>
              <span className="l">{c.short}</span>
              <b className="num">{fmtMacro(c.value, macro, false)}</b>
            </button>
          ))}
        </div>

        {(scope === 'day' || inScope > 0 || macro === 'fiber') && (
          <div className="macro-sum">
            {(scope === 'day' || inScope > 0) && <span className="num">{summary()}</span>}
            {macro === 'fiber' && (
              <button className="link-btn" onClick={() => void editFiberGoal()}>
                {fiberGoal > 0 ? `objectif ${fiberGoal} g · modifier` : 'Fixer un objectif'}
              </button>
            )}
          </div>
        )}

        {r.rows.length > 0 ? (
          <div className="card flush macro-list">
            {r.rows.map((row, i) => {
              const list = row.entryIds.map((id) => byId.get(id)).filter((e): e is FoodEntry => !!e)
              return (
                <button key={row.key} className="macro-item" onClick={() => void openEntries(list)}>
                  <span className="l1">
                    <span className="rank num">{i + 1}</span>
                    <span className="name ellipsis">{row.name}</span>
                    <b className="num">{v(row.value)}</b>
                  </span>
                  <span className="l2">
                    <span className="ellipsis">{rowMeta(row, list)}</span>
                    <span className="num">{pct(row.share)}</span>
                  </span>
                  <span className="macro-bar">
                    <i style={{ width: `${first > 0 ? (row.value / first) * 100 : 0}%`, background: meta.color }} />
                  </span>
                </button>
              )
            })}
          </div>
        ) : scope !== 'day' && inScope === 0 ? (
          <div className="card center stack" style={{ gap: 10, justifyItems: 'center' }}>
            <div className="muted small">Rien de noté pour ce repas.</div>
            <button className="btn soft small" style={{ alignSelf: 'center' }} onClick={() => openAddFood(date, scope)}>
              Ajouter
            </button>
          </div>
        ) : (
          <div className="card center muted small">
            {scope !== 'day'
              ? `Aucun aliment avec des ${label} dans ce repas.`
              : macro === 'kcal' && day.length === 0
                ? 'Rien de noté ce jour-là.'
                : `Aucun aliment avec des ${label} ce jour-là.`}
          </div>
        )}

        {r.zero > 0 && macro !== 'kcal' && (
          <div className="faint small center">
            + {r.zero} aliment{r.zero > 1 ? 's' : ''} sans {label}
            {macro === 'fiber' ? ' notées' : ''}
            {macro === 'fiber' && <div className="tiny">Les étiquettes sans fibres comptent 0 g.</div>}
          </div>
        )}
      </div>
    </Sheet>
  )
}
