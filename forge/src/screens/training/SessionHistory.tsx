import { useMemo, useState } from 'react'
import { Sheet, Empty } from '../../components/ui.tsx'
import { Icon } from '../../components/Icon.tsx'
import { SessionDetail } from './SessionDetail.tsx'
import { findExercise } from '../../data/exercises.ts'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { sessionDurationMs, sessionFamily, sessionTonnage, sessionWorkSets } from '../../lib/training.ts'
import { fmtDuration, fmtTonnage } from '../../lib/format.ts'
import { cap, monthLabel, relativeDay } from '../../lib/date.ts'
import type { Exercise, Session } from '../../lib/types.ts'

/** Une séance passée : touche pour voir le détail (séries, charges, notes). */
export function SessionRow({ s, custom, showExercises = false }: { s: Session; custom: Exercise[]; showExercises?: boolean }) {
  const names = showExercises
    ? s.exercises
        .filter((e) => e.sets.some((x) => x.done))
        .map((e) => findExercise(e.exerciseId, custom).name)
    : []
  return (
    <button className="list-item" onClick={() => ui.push(<SessionDetail sessionId={s.id} />)}>
      <div className="grow">
        <div className="title">{s.name}</div>
        <div className="meta">
          {cap(relativeDay(s.date))} · {fmtDuration(sessionDurationMs(s))} · {sessionWorkSets(s)} séries
        </div>
        {names.length > 0 && (
          <div className="meta" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {names.join(' · ')}
          </div>
        )}
      </div>
      <div className="bold num small">{fmtTonnage(sessionTonnage(s, custom))}</div>
      <Icon name="chevron-right" size={18} style={{ color: 'var(--text-3)' }} />
    </button>
  )
}

/** Séances groupées par mois, les plus récentes d'abord. */
export function SessionMonths({ sessions, custom, showExercises }: { sessions: Session[]; custom: Exercise[]; showExercises?: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<string, Session[]>()
    for (const s of [...sessions].sort((a, b) => b.startedAt - a.startedAt)) {
      const k = monthLabel(s.date)
      m.set(k, [...(m.get(k) ?? []), s])
    }
    return [...m.entries()]
  }, [sessions])
  return (
    <>
      {groups.map(([month, list]) => (
        <div key={month}>
          <div className="section-label">{month}</div>
          <div className="card flush list">
            {list.map((s) => (
              <SessionRow key={s.id} s={s} custom={custom} showExercises={showExercises} />
            ))}
          </div>
        </div>
      ))}
    </>
  )
}

/** Toutes les séances passées, filtrables par séance du programme (Upper A, Lower B…). */
export function SessionHistorySheet({ initialName }: { initialName?: string }) {
  const sessions = useStore((s) => s.sessions)
  const custom = useStore((s) => s.customExercises)
  const routines = useStore((s) => s.routines)
  const family = useMemo(() => new Map(sessions.map((s) => [s.id, sessionFamily(s, routines)])), [sessions, routines])
  const names = useMemo(() => {
    const count = new Map<string, number>()
    for (const f of family.values()) count.set(f, (count.get(f) ?? 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n)
  }, [family])
  const [name, setName] = useState<string | null>(initialName && names.includes(initialName) ? initialName : null)
  const shown = name ? sessions.filter((s) => family.get(s.id) === name) : sessions
  return (
    <Sheet title="Séances passées">
      <div className="stack">
        {sessions.length === 0 ? (
          <div className="card">
            <Empty title="Aucune séance">Tes séances terminées s’afficheront ici, avec chaque série.</Empty>
          </div>
        ) : (
          <>
            {names.length > 1 && (
              <div className="chips">
                <button className={`chip ${name === null ? 'active' : ''}`} onClick={() => setName(null)}>
                  Toutes ({sessions.length})
                </button>
                {names.map((n) => (
                  <button key={n} className={`chip ${name === n ? 'active' : ''}`} onClick={() => setName(n)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            <SessionMonths sessions={shown} custom={custom} showExercises />
          </>
        )}
      </div>
    </Sheet>
  )
}
