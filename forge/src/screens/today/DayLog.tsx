import { useState } from 'react'
import { Sheet, NumInput, Stepper } from '../../components/ui.tsx'
import { Icon } from '../../components/Icon.tsx'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { relativeDay } from '../../lib/date.ts'
import { morningLabel } from '../../lib/body.ts'
import { fmt, fmtKg } from '../../lib/format.ts'
import type { DayLog, ISODate } from '../../lib/types.ts'

type ScaleKey = 'sleepQ' | 'energy' | 'motivation' | 'satiety' | 'digestion'

/** Échelles reprises telles quelles du sheet du coach. */
export const SCALES: Record<ScaleKey, { label: string; min: number; max: number; hi: string; lo: string }> = {
  sleepQ: { label: 'Qualité du sommeil', min: 1, max: 10, hi: '10 = dormi comme un bébé', lo: '1 = pas fermé l’œil' },
  energy: { label: 'Énergie', min: 1, max: 10, hi: '10 = au top de ma forme', lo: '1 = complètement KO' },
  motivation: { label: 'Motivation', min: 1, max: 10, hi: '10 = incroyable', lo: '1 = zéro envie' },
  satiety: { label: 'Satiété', min: 1, max: 10, hi: '10 = plein à craquer', lo: '1 = affamé' },
  digestion: { label: 'Digestion', min: 0, max: 7, hi: '1 à 7 = échelle de Bristol', lo: '0 = pas été aux toilettes' },
}

/** Durées de sommeil les plus courantes, d'un geste. */
const SLEEP_CHIPS = [6, 6.5, 7, 7.5, 8]

const EMPTY = (date: ISODate): DayLog => ({ date, sleepH: null, sleepQ: null, energy: null, motivation: null, satiety: null, digestion: null, waterL: null, note: '', at: 0 })

export function dayLogFilled(log: DayLog | undefined): number {
  if (!log) return 0
  return [log.sleepH, log.sleepQ, log.energy, log.motivation, log.satiety, log.digestion].filter((v) => v != null).length
}

function ScaleRow({ k, value, onChange }: { k: ScaleKey; value: number | null; onChange: (v: number | null) => void }) {
  const sc = SCALES[k]
  const values = Array.from({ length: sc.max - sc.min + 1 }, (_, i) => sc.min + i)
  return (
    <div>
      <div className="row-between" style={{ marginBottom: 6 }}>
        <span className="small bold">{sc.label}</span>
        <span className="tiny faint">{value != null ? `${value}` : '—'}</span>
      </div>
      <div className="rating" style={{ gap: 4 }}>
        {values.map((n) => (
          <button key={n} className={value === n ? 'on' : ''} style={{ height: 34, fontSize: 14 }} onClick={() => onChange(value === n ? null : n)} aria-label={`${sc.label} ${n}`}>
            {n}
          </button>
        ))}
      </div>
      <div className="row-between tiny faint" style={{ marginTop: 4 }}>
        <span>{sc.lo}</span>
        <span>{sc.hi}</span>
      </div>
    </div>
  )
}

/** Formulaire "Ressenti du jour" : sommeil le matin, ressenti et eau dans la journée. */
export function DayLogSheet({ date }: { date: ISODate }) {
  const saved = useStore((s) => s.daylogs[date])
  const setDayLog = useStore((s) => s.setDayLog)
  const setWeighIn = useStore((s) => s.setWeighIn)
  // La pesée de ce jour-là si elle existe ; sinon un champ vide, avec la dernière pesée en repère.
  const weighed = useStore((s) => s.weighins.find((w) => w.date === date)?.kg ?? null)
  const lastKg = useStore((s) => s.weighins.filter((w) => w.date < date).pop()?.kg ?? null)
  const [d, setD] = useState<DayLog>(() => saved ?? EMPTY(date))
  const [kg, setKg] = useState<number | null>(weighed)
  const set = <K extends keyof DayLog>(k: K, v: DayLog[K]) => setD((x) => ({ ...x, [k]: v }))

  return (
    <Sheet
      title={`Ressenti · ${relativeDay(date)}`}
      closeIcon="x"
      footer={
        <button
          className="btn block"
          onClick={() => {
            const weight = kg !== weighed
            if (weight && kg != null && (kg < 30 || kg > 300)) return ui.toast('Poids invalide', 'err')
            if (weight) setWeighIn(date, kg == null ? null : Math.round(kg * 10) / 10)
            const { date: _d, at: _a, ...patch } = d
            void _d
            void _a
            setDayLog(date, patch)
            ui.pop()
            ui.toast(weight && kg != null ? 'Pesée et ressenti enregistrés' : 'Ressenti enregistré', 'ok')
          }}
        >
          Enregistrer
        </button>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <div className="section-label" style={{ margin: '0 4px -6px' }}>
          Le matin
        </div>
        <div className="row-between">
          <div>
            <div className="small bold">Poids</div>
            <div className="tiny faint">à jeun, après les toilettes</div>
          </div>
          <div style={{ width: 120 }}>
            <NumInput value={kg} onChange={setKg} placeholder={lastKg != null ? fmtKg(lastKg) : undefined} suffix="kg" style={{ height: 44 }} />
          </div>
        </div>
        <div>
          <div className="row-between">
            <div>
              <div className="small bold">Durée de sommeil</div>
              <div className="tiny faint">en heures (ex : 7,5)</div>
            </div>
            <div style={{ width: 120 }}>
              <NumInput value={d.sleepH} onChange={(v) => set('sleepH', v == null ? null : Math.max(0, Math.min(16, Math.round(v * 2) / 2)))} suffix="h" style={{ height: 44 }} />
            </div>
          </div>
          <div className="chips" style={{ marginTop: 8 }}>
            {SLEEP_CHIPS.map((h, i) => (
              <button key={h} className={`chip ${d.sleepH === h ? 'active' : ''}`} onClick={() => set('sleepH', d.sleepH === h ? null : h)}>
                {i === 0 ? `${fmt(h, 1)} h` : fmt(h, 1)}
              </button>
            ))}
          </div>
        </div>
        <ScaleRow k="sleepQ" value={d.sleepQ} onChange={(v) => set('sleepQ', v)} />

        <div className="section-label" style={{ margin: '4px 4px -6px' }}>
          Dans la journée
        </div>
        <ScaleRow k="energy" value={d.energy} onChange={(v) => set('energy', v)} />
        <ScaleRow k="motivation" value={d.motivation} onChange={(v) => set('motivation', v)} />
        <ScaleRow k="satiety" value={d.satiety} onChange={(v) => set('satiety', v)} />
        <ScaleRow k="digestion" value={d.digestion} onChange={(v) => set('digestion', v)} />

        <div className="row-between">
          <div>
            <div className="small bold">Eau bue</div>
            <div className="tiny faint">par pas de 25 cl</div>
          </div>
          <Stepper value={d.waterL ?? 0} min={0} max={8} step={0.25} onChange={(v) => set('waterL', v)} format={(v) => `${fmt(v, 2)} L`} />
        </div>

        <label className="field">
          <span>Note du jour</span>
          <textarea className="input" value={d.note} onChange={(e) => set('note', e.target.value)} placeholder="Ex : trop de caféine, resto japonais, soirée pro…" />
        </label>
      </div>
    </Sheet>
  )
}

/**
 * Carte de l'écran Aujourd'hui : seulement ce qui est rempli. `morning` : en haut de l'écran le matin,
 * tant que la pesée ou la nuit manque.
 */
export function DayLogCard({ date, morning = false }: { date: ISODate; morning?: boolean }) {
  const log = useStore((s) => s.daylogs[date])
  const weighed = useStore((s) => s.weighins.some((w) => w.date === date))
  const addWater = useStore((s) => s.addWater)
  const filled = dayLogFilled(log)
  const v = (n: number | null) => fmt(n, 1)
  const sleep = [log?.sleepH != null ? `${v(log.sleepH)} h` : '', log?.sleepQ != null ? `${v(log.sleepQ)}/10` : ''].filter(Boolean).join(' · ')
  const chips = [
    sleep ? `Sommeil ${sleep}` : '',
    log?.energy != null ? `Énergie ${v(log.energy)}` : '',
    log?.motivation != null ? `Motivation ${v(log.motivation)}` : '',
    log?.satiety != null ? `Satiété ${v(log.satiety)}` : '',
    log?.digestion != null ? `Digestion ${v(log.digestion)}` : '',
  ].filter(Boolean)
  return (
    <div className="card">
      <button className="card-head" style={{ width: '100%', textAlign: 'left', marginBottom: chips.length ? 12 : 0 }} onClick={() => ui.push(<DayLogSheet date={date} />)}>
        <div className="icon-tile blue">
          <Icon name="heart" size={20} />
        </div>
        <div className="grow">
          <div className="card-title">Ressenti du jour</div>
          <div className="faint small">{morning ? morningLabel(weighed, log?.sleepH != null) : filled === 6 ? 'Complet ✓' : `${filled}/6 rempli · pour ton coach`}</div>
        </div>
        <span className={`btn small ${filled === 6 && !morning ? 'soft' : ''}`}>{filled && !morning ? 'Modifier' : 'Remplir'}</span>
      </button>
      {chips.length > 0 && (
        <div className="chips wrap">
          {chips.map((c) => (
            <span key={c} className="chip small">
              {c}
            </span>
          ))}
        </div>
      )}
      {log?.note ? (
        <div className="small muted" style={{ marginTop: 10, fontStyle: 'italic' }}>
          {log.note}
        </div>
      ) : null}
      <div className="row-between" style={{ marginTop: 12 }}>
        <span className="small">
          Eau <b className="num">{fmt(log?.waterL ?? 0, 2)} L</b>
        </span>
        <div className="row" style={{ gap: 6 }}>
          <button className="chip small" onClick={() => addWater(date, 0.25)}>
            +25 cl
          </button>
          <button className="chip small" onClick={() => addWater(date, 0.5)}>
            +50 cl
          </button>
        </div>
      </div>
    </div>
  )
}
