import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { Bar, Ring } from '../../components/ui.tsx'
import { Icon } from '../../components/Icon.tsx'
import { fmt } from '../../lib/format.ts'
import { MACRO_META, MACRO_ORDER, type MacroKey } from '../../lib/nutrition.ts'
import type { MacroTargets, Nutrients } from '../../lib/types.ts'

/** Un <span role="button"> posé dans une carte elle-même cliquable : le toucher ne remonte pas à la carte. */
const tapProps = (run: () => void) => ({
  role: 'button',
  tabIndex: 0,
  onClick: (e: MouseEvent) => {
    e.stopPropagation()
    run()
  },
  onKeyDown: (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      run()
    }
  },
})

/** Pastilles P / G / L, plus les fibres (en vert) : toujours pour un repas, sinon dès qu'il y en a. */
export function MacroDots({ n, fiber = false }: { n: Nutrients; fiber?: boolean }) {
  const showFiber = fiber || (n.fiber ?? 0) >= 0.5
  return (
    <span className="macro-dots">
      {MACRO_ORDER.filter((k) => k !== 'fiber' || showFiber).map((k) => (
        <span key={k} title={k === 'fiber' ? MACRO_META.fiber.label : undefined}>
          <i style={{ background: MACRO_META[k].color }} />
          {fmt(n[k] ?? 0)}
        </span>
      ))}
    </span>
  )
}

/**
 * `onRow` : chaque ligne se touche pour ouvrir le détail de sa macro (la ligne Fibres reste affichée sans objectif).
 * `onFiberGoal` : sans objectif fibres, « fixer un objectif » l'ouvre directement, toujours en un geste.
 */
export function MacroBars({ n, t, fiberGoal, onRow, onFiberGoal }: { n: Nutrients; t: MacroTargets; fiberGoal?: number; onRow?: (k: MacroKey) => void; onFiberGoal?: () => void }) {
  const rows = MACRO_ORDER.filter((k) => k !== 'fiber' || fiberGoal || onRow).map((k) => ({
    key: k,
    ...MACRO_META[k],
    v: (k === 'fiber' ? n.fiber : n[k]) ?? 0,
    goal: (k === 'fiber' ? fiberGoal : t[k]) ?? 0,
  }))
  return (
    <div className="stack" style={{ gap: 10 }}>
      {rows.map((r) => {
        const left = r.goal - r.v
        const content = (
          <>
            <div className="top">
              <span>
                <b>{r.label}</b>{' '}
                <span className="faint num">
                  {fmt(r.v)}
                  {r.goal > 0 && r.key === 'fiber' && onFiberGoal ? (
                    // Objectif fibres déjà fixé : le changer reste à un geste (la ligne, elle, ouvre le détail).
                    <>
                      {' / '}
                      <span className="link-btn fiber-goal" aria-label="Objectif fibres" {...tapProps(onFiberGoal)}>
                        {fmt(r.goal)} g
                      </span>
                    </>
                  ) : (
                    <>{r.goal > 0 ? ` / ${fmt(r.goal)}` : ''} g</>
                  )}
                </span>
                {onRow && <Icon name="chevron-right" size={12} className="macro-edit" />}
              </span>
              {r.goal <= 0 ? (
                r.key === 'fiber' && onFiberGoal ? (
                  <span className="link-btn" aria-label="Fixer un objectif fibres" {...tapProps(onFiberGoal)}>
                    fixer un objectif
                  </span>
                ) : (
                  <span className="accent" style={{ fontWeight: 600 }}>
                    fixer un objectif
                  </span>
                )
              ) : r.atLeast && left <= 0 ? (
                <span className="num ok" style={{ fontWeight: 600 }}>
                  objectif atteint ✓
                </span>
              ) : (
                <span className="num" style={{ color: left < 0 ? 'var(--danger)' : 'var(--text-2)', fontWeight: 600 }}>
                  {left >= 0 ? `reste ${fmt(left)} g` : `+${fmt(-left)} g`}
                </span>
              )}
            </div>
            {r.goal > 0 && <Bar value={r.v / r.goal} color={r.color} overOk={r.atLeast} />}
          </>
        )
        return onRow ? (
          <div
            className="macro-row tap"
            key={r.key}
            role="button"
            tabIndex={0}
            aria-label={`Détail · ${r.label}`}
            onClick={() => onRow(r.key)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onRow(r.key)
              }
            }}
          >
            {content}
          </div>
        ) : (
          <div className="macro-row" key={r.key}>
            {content}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Carte "ce qu'il te reste" : anneau kcal + barres de macros (`macros={false}` : sans les barres).
 * `onPick` : chaque ligne de macro ouvre son détail ; `onKcal` : l'anneau ouvre le détail des calories.
 */
export function MacroSummary({
  n,
  t,
  compact,
  fiberGoal,
  macros = true,
  onPick,
  onKcal,
  children,
}: {
  n: Nutrients
  t: MacroTargets
  compact?: boolean
  fiberGoal?: number
  macros?: boolean
  onPick?: (k: MacroKey) => void
  onKcal?: () => void
  children?: ReactNode
}) {
  const left = t.kcal - n.kcal
  const over = left < 0
  const ring = (
    <Ring value={t.kcal > 0 ? n.kcal / t.kcal : 0} size={compact ? 112 : 128} stroke={compact ? 10 : 11} color={over ? 'var(--danger)' : 'var(--accent)'}>
      <div className="big-number" style={{ fontSize: compact ? 26 : 30, color: over ? 'var(--danger)' : undefined }}>
        {fmt(Math.abs(left))}
      </div>
      <div className="tiny faint bold">{over ? 'KCAL EN TROP' : 'KCAL RESTANTES'}</div>
    </Ring>
  )
  return (
    <div className="row" style={{ gap: 16, alignItems: 'center' }}>
      {onKcal ? (
        <button className="ring-btn" aria-label="Détail · calories" onClick={onKcal}>
          {ring}
        </button>
      ) : (
        ring
      )}
      <div className="grow stack" style={{ gap: 9 }}>
        <div className="row-between small">
          <span className="muted">Mangé</span>
          <b className="num">{fmt(n.kcal)} kcal</b>
        </div>
        <div className="row-between small">
          <span className="muted">Objectif</span>
          <b className="num">{fmt(t.kcal)} kcal</b>
        </div>
        {macros && (
          <>
            <div className="hr" style={{ margin: '2px 0' }} />
            {MACRO_ORDER.filter((k) => k !== 'fiber' || fiberGoal).map((k) => (
              <MiniMacro key={k} k={k} v={(k === 'fiber' ? n.fiber : n[k]) ?? 0} goal={(k === 'fiber' ? fiberGoal : t[k]) ?? 0} rest={compact} onPick={onPick} />
            ))}
          </>
        )}
        {children}
      </div>
    </div>
  )
}

/** `rest` (Aujourd'hui) : ce qu'il reste, « reste 60 g / 180 », plutôt que « 120/180 g ». */
function MiniMacro({ k, v, goal, rest, onPick }: { k: MacroKey; v: number; goal: number; rest?: boolean; onPick?: (k: MacroKey) => void }) {
  const { letter, label, color, atLeast } = MACRO_META[k]
  const left = goal - v
  const content = (
    <>
      <b className="tiny" style={{ width: 12, color }}>
        {letter}
      </b>
      <div className="grow">
        <Bar value={goal > 0 ? v / goal : 0} color={color} thin overOk={atLeast} />
      </div>
      {rest ? (
        <span className="tiny num muted" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          {goal <= 0 ? (
            `${fmt(v)} g`
          ) : atLeast && left <= 0 ? (
            <b className="ok">✓</b>
          ) : left < 0 ? (
            <b style={{ color: 'var(--danger)' }}>+{fmt(-left)} g</b>
          ) : (
            `reste ${fmt(left)} g`
          )}
          {goal > 0 && <span className="faint"> / {fmt(goal)}</span>}
        </span>
      ) : (
        <span className="tiny num muted" style={{ minWidth: 58, textAlign: 'right' }}>
          {fmt(v)}/{fmt(goal)} g
        </span>
      )}
    </>
  )
  if (onPick)
    return (
      <span className="mini-macro tap" aria-label={`Détail · ${label}`} {...tapProps(() => onPick(k))}>
        {content}
      </span>
    )
  return (
    <div className="row" style={{ gap: 8 }}>
      {content}
    </div>
  )
}
