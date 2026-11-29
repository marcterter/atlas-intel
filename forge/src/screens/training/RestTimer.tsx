import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store/store.ts'
import { fmtTimer } from '../../lib/format.ts'
import { beep, haptic } from '../../lib/device.ts'
import { Icon } from '../../components/Icon.tsx'
import { promptText } from '../../components/ui.tsx'
import { findExercise } from '../../data/exercises.ts'
import { nextSetHint, updateExercise } from '../../lib/sessionOps.ts'

let alertedFor = 0

/** Chrono de repos : se lance à la validation d'une série, bipe et vibre à la fin. */
export function RestTimerBar({ inSheet = false }: { inSheet?: boolean }) {
  const timer = useStore((s) => s.restTimer)
  const adjust = useStore((s) => s.adjustRest)
  const clear = useStore((s) => s.clearRest)
  const sound = useStore((s) => s.settings.sound)
  const hapticsOn = useStore((s) => s.settings.haptics)
  const active = useStore((s) => s.active)
  const custom = useStore((s) => s.customExercises)
  const history = useStore((s) => s.sessions)
  const fromUid = timer?.exerciseUid ?? null
  // Ce qui vient après le repos (exercice, série, charge visée) : pas besoin de remonter la page.
  const hint = useMemo(() => (active ? nextSetHint(active, fromUid, history, custom) : null), [active, fromUid, history, custom])
  const [now, setNow] = useState(() => Date.now())
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!timer) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [timer])

  const remaining = timer ? Math.ceil((timer.endsAt - now) / 1000) : 0
  const finished = !!timer && remaining <= 0

  useEffect(() => {
    if (!timer || !finished) return
    if (alertedFor !== timer.endsAt) {
      alertedFor = timer.endsAt
      // Pas d'alerte si l'app était en arrière-plan depuis longtemps.
      if (Date.now() - timer.endsAt < 5000) {
        if (sound) beep()
        if (hapticsOn) haptic(true)
      }
    }
    clearTimer.current = setTimeout(() => clear(), 6000)
    return () => {
      if (clearTimer.current) clearTimeout(clearTimer.current)
    }
  }, [finished, timer, sound, hapticsOn, clear])

  if (!timer) return null
  const pct = Math.max(0, Math.min(1, 1 - (timer.endsAt - now) / 1000 / timer.total))
  // Note de l'exercice qui a lancé le chrono : le bon moment pour l'écrire, juste après la série.
  const noteEx = !finished && active ? active.exercises.find((e) => e.uid === timer.exerciseUid) : undefined
  const noteName = noteEx ? findExercise(noteEx.exerciseId, custom).name : ''
  const noteDone = !!noteEx && noteEx.sets.length > 0 && noteEx.sets.every((x) => x.done)
  const editNote = () => {
    if (!noteEx) return
    const uid = noteEx.uid
    // Appel direct dans le geste (pas d'await avant) : iOS ouvre le clavier tout de suite.
    void promptText({ title: `Note · ${noteName}`, initial: noteEx.note ?? '', multiline: true, placeholder: 'Sensations, réglages, douleur… Le micro du clavier marche pour dicter' }).then((v) => {
      // getState : le chrono a pu disparaître pendant la saisie.
      if (v !== undefined) useStore.getState().updateActive((s) => updateExercise(s, uid, { note: v }))
    })
  }

  return (
    <div className={`rest-bar ${finished ? 'finished' : ''}`} style={inSheet ? { bottom: 'calc(var(--safe-bottom) + 14px)' } : undefined} role="timer">
      <div className="row">
        <div className="grow">
          <div className="tiny faint bold ellipsis" style={{ letterSpacing: '.08em', maxWidth: '44vw' }}>
            {finished ? 'C’EST REPARTI !' : 'REPOS'}
          </div>
          <div className="rest-time" style={{ color: finished ? 'var(--ok)' : undefined }}>
            {finished ? '0:00' : fmtTimer(remaining)}
          </div>
        </div>
        {!finished && (
          <>
            <button className="btn soft small" onClick={() => adjust(-15)} aria-label="Moins 15 secondes">
              −15
            </button>
            <button className="btn soft small" onClick={() => adjust(15)} aria-label="Plus 15 secondes">
              +15
            </button>
          </>
        )}
        {noteEx && (
          <button className="icon-btn" onClick={editNote} aria-label={`Note sur ${noteName}`} style={noteDone ? { color: 'var(--accent)' } : undefined}>
            <Icon name="note" size={20} />
          </button>
        )}
        <button className="icon-btn filled" onClick={clear} aria-label="Arrêter le chrono">
          <Icon name={finished ? 'check' : 'x'} size={20} />
        </button>
      </div>
      <div className="bar thin" style={{ marginTop: 10 }}>
        <i style={{ width: `${pct * 100}%`, background: finished ? 'var(--ok)' : 'var(--accent)' }} />
      </div>
      {active && (
        <div className="rest-next ellipsis">
          {hint ? (
            <>
              <span className="faint">Ensuite</span> · {hint.name} · {hint.set}
              {hint.target && <b className="num"> · {hint.target}</b>}
            </>
          ) : (
            // Séance libre : elle se construit exercice après exercice.
            <span className="faint">{active.routineId ? 'Tout est fait : tu peux terminer.' : 'Exercice suivant, ou Terminer.'}</span>
          )}
        </div>
      )}
    </div>
  )
}
