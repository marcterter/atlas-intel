import { useMemo, useState } from 'react'
import { Segmented, Sheet, Toggle } from '../../components/ui.tsx'
import { findExercise } from '../../data/exercises.ts'
import { shortCoachDay } from '../../lib/coachMap.ts'
import { buildPack, guessCountsFor, PACK_BASES, PROGRAM_PACK, replaceableRoutines, type PackBase } from '../../lib/programPack.ts'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'

const WEEK = ['LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI', 'DIMANCHE']

/** Installe le programme Upper / Lower en deux formats (8 séances), en gardant ton historique. */
export function ProgramPackSheet() {
  const routines = useStore((s) => s.routines)
  const sessions = useStore((s) => s.sessions)
  const customExercises = useStore((s) => s.customExercises)
  const install = useStore((s) => s.installRoutines)
  const coachRoutines = useMemo(
    () => routines.filter((r) => r.coachDay).sort((a, b) => WEEK.indexOf(a.coachDay as string) - WEEK.indexOf(b.coachDay as string)),
    [routines],
  )
  const [countsFor, setCountsFor] = useState(() => guessCountsFor(routines))
  const old = useMemo(() => replaceableRoutines(routines), [routines])
  const [removeOld, setRemoveOld] = useState(true)
  const plan = useMemo(() => buildPack({ sessions, routines, customExercises }, countsFor), [sessions, routines, customExercises, countsFor])
  const custom = useMemo(() => [...customExercises, ...plan.newExercises], [customExercises, plan])
  const kept = plan.mapping.filter((m) => m.fromHistory).length
  const fresh = plan.mapping.filter((m) => !m.fromHistory)

  return (
    <Sheet
      title="Programme Upper / Lower"
      closeIcon="x"
      footer={
        <button
          className="btn block"
          onClick={() => {
            const before = useStore.getState()
            const prev = { routines: before.routines, customExercises: before.customExercises }
            install(plan.routines, plan.newExercises, removeOld ? old.map((r) => r.id) : [])
            ui.pop()
            ui.toast(`${plan.routines.length} séances installées`, 'ok', { label: 'Annuler', run: () => useStore.setState(prev) })
          }}
        >
          Installer les {plan.routines.length} séances
        </button>
      }
    >
      <div className="stack">
        <div className="callout accent small">
          Cycle <b>Upper A → Lower A → repos → Upper B → Lower B → repos</b>. Chaque séance existe en deux formats : <b>bras en fin d’Upper</b>, ou
          <b> « bis »</b> : Upper sans bras, et les bras au début du Lower du lendemain. Une seule fois les bras par paire Upper + Lower.
        </div>

        <div className="card flush list">
          {plan.routines.map((r, i) => {
            const p = PROGRAM_PACK[i]
            const sets = r.items.reduce((n, it) => n + it.sets, 0)
            return (
              <details className="list-item" key={r.id} style={{ display: 'block' }}>
                <summary style={{ listStyle: 'none', cursor: 'pointer' }}>
                  <div className="title">
                    {r.name} <span className="faint small">· {p.hint}</span>
                  </div>
                  <div className="meta">
                    {r.items.length} exercices · {sets} séries
                  </div>
                </summary>
                <div className="small" style={{ marginTop: 8 }}>
                  {r.items.map((it, k) => {
                    // Numéro du groupe d'exercices enchaînés (1, 2, 3…) pour voir où chacun commence.
                    const groups = [...new Set(r.items.map((x) => x.superset).filter(Boolean))]
                    const g = it.superset ? groups.indexOf(it.superset) + 1 : 0
                    const newGroup = k > 0 && r.items[k - 1].superset !== it.superset
                    return (
                      <div key={it.uid} className="row-between" style={{ padding: '3px 0', marginTop: newGroup ? 6 : 0 }}>
                        <span>
                          {g > 0 && <span className="accent">↔{g} </span>}
                          {findExercise(it.exerciseId, custom).name}
                        </span>
                        <span className="faint">
                          {it.sets} × {it.reps}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </details>
            )
          })}
        </div>
        <div className="faint small">↔1, ↔2… : exercices enchaînés (superset, ou alternance poussée / tirage avec 90 s entre les deux).</div>

        {coachRoutines.length > 0 && (
          <div className="stack">
            <div className="section-label">Chez le coach, compte pour</div>
            {PACK_BASES.map((b: PackBase) => (
              <div className="field" key={b}>
                <span>
                  {b} <span className="faint small">(et {b} bis)</span>
                </span>
                <Segmented
                  value={countsFor[b] ?? 'none'}
                  onChange={(v) => setCountsFor((c) => ({ ...c, [b]: v === 'none' ? undefined : v }))}
                  options={[{ value: 'none', label: 'Aucun' }, ...coachRoutines.map((r) => ({ value: r.coachDay as string, label: shortCoachDay(r.coachDay as string) }))]}
                />
              </div>
            ))}
          </div>
        )}

        <div className="card tight small">
          <b>{kept}</b> exercice{kept > 1 ? 's' : ''} sur {plan.mapping.length} reprennent ton historique de charges.
          {fresh.length > 0 && <div className="faint" style={{ marginTop: 4 }}>Nouveaux pour toi : {fresh.map((m) => m.chosen).join(', ')}.</div>}
        </div>

        {old.length > 0 && (
          <div className="card tight">
            <div className="row-between">
              <span className="bold">Retirer mes {old.length} anciennes séances</span>
              <Toggle on={removeOld} onChange={setRemoveOld} label="Retirer mes anciennes séances" />
            </div>
            <div className="faint small" style={{ marginTop: 6 }}>
              {old.map((r) => r.name).join(', ')}. Tes séances passées et leurs charges restent dans l’historique.
              {coachRoutines.length > 0 && ' Les séances du programme du coach restent : elles servent à remplir son sheet.'}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  )
}
