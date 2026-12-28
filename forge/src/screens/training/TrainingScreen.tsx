import { useMemo } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { Empty, confirmDialog } from '../../components/ui.tsx'
import { ActiveSession, ActiveSessionBanner } from './ActiveSession.tsx'
import { RoutineEditor } from './RoutineEditor.tsx'
import { SessionHistorySheet, SessionRow } from './SessionHistory.tsx'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { setsByMuscle } from '../../lib/training.ts'
import { relativeDay, todayISO } from '../../lib/date.ts'
import { unlockAudio } from '../../lib/device.ts'
import { packInstalled } from '../../lib/programPack.ts'
import { ProgramPackSheet } from './ProgramPack.tsx'

export function startRoutine(routineId: string | null) {
  const s = useStore.getState()
  unlockAudio()
  const open = () => ui.push(<ActiveSession />, 'active-session')
  if (s.active) {
    void confirmDialog({
      title: 'Une séance est en cours',
      message: `« ${s.active.name} » n'est pas terminée. La reprendre ?`,
      confirm: 'Reprendre',
    }).then((ok) => ok && open())
    return
  }
  s.startSession(routineId)
  open()
}

export function TrainingScreen() {
  const routines = useStore((s) => s.routines)
  const sessions = useStore((s) => s.sessions)
  const custom = useStore((s) => s.customExercises)
  const addTemplates = useStore((s) => s.addTemplates)

  const lastDone = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of sessions) {
      if (!s.routineId) continue
      const cur = m.get(s.routineId)
      if (!cur || s.date > cur) m.set(s.routineId, s.date)
    }
    return m
  }, [sessions])

  const recent = useMemo(() => [...sessions].sort((a, b) => b.startedAt - a.startedAt).slice(0, 3), [sessions])

  // Séries effectives des 7 derniers jours (hors cardio) : le détail par muscle est dans Suivi.
  const weekSets = useMemo(() => {
    let n = 0
    for (const [k, v] of setsByMuscle(sessions, todayISO(), 7, custom)) if (k !== 'cardio') n += v
    return n
  }, [sessions, custom])

  return (
    <div className="screen">
      <div className="screen-head">
        <div>
          <h1 className="display screen-title">Séance</h1>
          <div className="subtitle">
            {routines.length} séance{routines.length > 1 ? 's' : ''} au programme
          </div>
        </div>
        {/* Les séances passées d'un geste, sans descendre sous le programme. */}
        {sessions.length > 0 && (
          <button className="icon-btn filled" onClick={() => ui.push(<SessionHistorySheet />)} aria-label="Séances passées">
            <Icon name="clock" />
          </button>
        )}
      </div>

      <div className="stack">
        <ActiveSessionBanner />

        {!packInstalled(routines) && (
          <button className="card tight row" style={{ textAlign: 'left', gap: 12 }} onClick={() => ui.push(<ProgramPackSheet />)}>
            <span className="icon-tile" style={{ width: 36, height: 36, borderRadius: 10 }}>
              <Icon name="bolt" size={20} />
            </span>
            <div className="grow">
              <div className="bold">Nouveau programme Upper / Lower</div>
              <div className="faint small">8 séances : A, B et leurs versions « bis » (bras avant les jambes). Ton historique est gardé.</div>
            </div>
            <Icon name="chevron-right" size={18} style={{ color: 'var(--text-3)' }} />
          </button>
        )}

        <div className="section-label">Mes séances</div>
        {routines.length === 0 ? (
          <div className="card">
            <Empty title="Ton programme" action={
              <div className="stack">
                <button className="btn block" onClick={() => ui.push(<RoutineEditor />)}>
                  <Icon name="plus" size={20} /> Créer ma première séance
                </button>
                <button className="btn soft block" onClick={addTemplates}>
                  Ajouter des exemples Push / Pull / Legs
                </button>
              </div>
            }>
              Recrée les séances du programme de ton coach : exercices, séries, reps visées et repos.
            </Empty>
          </div>
        ) : (
          <div className="card flush list">
            {routines.map((r) => {
              const last = lastDone.get(r.id)
              return (
                <div className="list-item" key={r.id}>
                  <button className="grow" style={{ textAlign: 'left' }} onClick={() => ui.push(<RoutineEditor routineId={r.id} />)}>
                    <div className="title">
                      {r.name} {r.coachDay && <span className="badge" style={{ marginLeft: 4 }}>{r.coachDay.toLowerCase()}</span>}
                      {!r.coachDay && r.countsFor && (
                        <span className="badge" style={{ marginLeft: 4 }} title="Compte pour ce jour du programme du coach">
                          → {r.countsFor.toLowerCase()}
                        </span>
                      )}
                    </div>
                    <div className="meta">
                      {r.items.length} exercice{r.items.length > 1 ? 's' : ''}
                      {last ? ` · ${relativeDay(last)}` : ' · jamais faite'}
                    </div>
                  </button>
                  <button className="play-btn" onClick={() => startRoutine(r.id)} aria-label={`Démarrer ${r.name}`}>
                    <Icon name="play" size={18} fill stroke={0} />
                  </button>
                </div>
              )
            })}
            <button className="list-item" onClick={() => ui.push(<RoutineEditor />)}>
              <span className="icon-tile" style={{ width: 30, height: 30, borderRadius: 9 }}>
                <Icon name="plus" size={18} />
              </span>
              <span className="title accent">Nouvelle séance</span>
            </button>
          </div>
        )}

        <button className="btn soft block" onClick={() => startRoutine(null)}>
          <Icon name="bolt" size={20} /> Séance libre
        </button>

        {recent.length > 0 && (
          <>
            <div className="section-label">Dernières séances</div>
            <div className="card flush list">
              {recent.map((s) => (
                <SessionRow key={s.id} s={s} custom={custom} showExercises />
              ))}
              <button className="list-item" onClick={() => ui.push(<SessionHistorySheet />)}>
                <span className="icon-tile" style={{ width: 30, height: 30, borderRadius: 9 }}>
                  <Icon name="list" size={18} />
                </span>
                <span className="title accent grow">Toutes mes séances ({sessions.length})</span>
                <Icon name="chevron-right" size={18} style={{ color: 'var(--text-3)' }} />
              </button>
              <button
                className="list-item"
                onClick={() => {
                  // Suivi s'ouvre en haut, sur le graphique des séries par muscle.
                  ui.setTab('progress')
                  window.scrollTo({ top: 0 })
                }}
              >
                <span className="icon-tile" style={{ width: 30, height: 30, borderRadius: 9 }}>
                  <Icon name="chart" size={18} />
                </span>
                <div className="grow">
                  <div className="title accent">Volume par muscle</div>
                  <div className="meta">{weekSets > 0 ? `${weekSets} série${weekSets > 1 ? 's' : ''} effective${weekSets > 1 ? 's' : ''} · 7 jours` : '7 derniers jours'}</div>
                </div>
                <Icon name="chevron-right" size={18} style={{ color: 'var(--text-3)' }} />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
