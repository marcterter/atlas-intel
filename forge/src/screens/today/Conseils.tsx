import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { Markdown } from '../../components/Markdown.tsx'
import { Sheet } from '../../components/ui.tsx'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { addDays, formatShort, startOfWeek, todayISO } from '../../lib/date.ts'
import { changeKey, describeChange } from '../../lib/programChanges.ts'
import { describeMacroProposal, proposalIsCurrent, proposalSummary } from '../../lib/macroProposal.ts'
import { reviewedWeek } from '../../lib/review.ts'
import type { AiAdvice } from '../../lib/types.ts'

/** Macros proposées par l'agent, encore à trancher (et qui changent vraiment quelque chose). */
export function useMacrosPending(c: AiAdvice | null): boolean {
  const vu = useStore((s) => (c ? s.macrosVu?.[c.semaine] : undefined))
  const current = useStore((s) => !!c?.macros && proposalIsCurrent(s.targets, s.profile.goal, c.macros))
  return !!c?.macros && !vu && !current
}

/**
 * Macros proposées par l'agent : phase, jour ON, jour OFF et fibres, de tes objectifs actuels aux nouveaux.
 * « Appliquer » les met dans tes objectifs (avec « Annuler »), « Garder mes macros » les écarte.
 * `compact` : dans la carte « Bilan du lundi », sans titre ni cadre.
 */
export function AgentMacros({ c, compact = false }: { c: AiAdvice; compact?: boolean }) {
  const targets = useStore((s) => s.targets)
  const goal = useStore((s) => s.profile.goal)
  const state = useStore((s) => s.macrosVu?.[c.semaine])
  const decide = useStore((s) => s.decideAgentMacros)
  const m = c.macros
  if (!m) return null
  const current = proposalIsCurrent(targets, goal, m)
  // Le détail « avant → après » n'a de sens que tant que la proposition n'est pas dans tes objectifs.
  const lines = describeMacroProposal(targets, goal, m)
  const apply = () => {
    const { undo } = decide(c.semaine, 'applique')
    ui.undo(`Objectifs mis à jour · ${proposalSummary(m)}`, undo)
  }
  const keep = () => ui.undo('Tu gardes tes macros', decide(c.semaine, 'garde').undo)
  const done = state === 'applique' || state === 'garde' || current
  return (
    <div className={`agent-macros ${state ?? ''}`}>
      {!compact && <div className="section-label">{done ? 'Macros proposées' : 'Macros à valider'}</div>}
      <div className={compact ? '' : 'card tight'}>
        {!(state === 'applique' || current) && (
          <div className={`stack ${compact ? 'review-next' : ''}`} style={{ gap: 6 }}>
            {lines.map((l) => (
              <div key={l.label}>
                <div className="row-between small">
                  <span className="faint">{l.label}</span>
                  <span className="num">
                    <span className="faint">{l.from} → </span>
                    <b>{l.to}</b>
                  </span>
                </div>
                {l.detail && <div className="tiny faint num" style={{ textAlign: 'right' }}>{l.detail}</div>}
              </div>
            ))}
          </div>
        )}
        {m.pourquoi && <div className="faint small" style={{ marginTop: 6 }}>{m.pourquoi}</div>}
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          {state === 'applique' || current ? (
            <span className="small ok bold">{state === 'applique' ? `Appliqué ✓ · ${proposalSummary(m)}` : 'Ce sont déjà tes objectifs ✓'}</span>
          ) : state === 'garde' ? (
            <>
              <span className="small faint">Tu as gardé tes macros</span>
              <button className="link-btn small" onClick={() => decide(c.semaine, null)}>
                Revoir
              </button>
            </>
          ) : (
            <>
              <button className="btn soft grow" onClick={keep}>
                Garder mes macros
              </button>
              <button className="btn grow" onClick={apply}>
                Appliquer
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** Changements de programme pas encore appliqués ni ignorés. */
function usePendingChanges(c: AiAdvice | null) {
  const vu = useStore((s) => s.programmeVu)
  return (c?.programme ?? []).filter((ch) => !vu?.[`${c?.semaine}#${changeKey(ch)}`])
}

/** Programme proposé par l'agent : chaque changement s'applique (ou s'ignore) d'un geste, avec « Annuler ». */
function ProgramProposals({ c }: { c: AiAdvice }) {
  const routines = useStore((s) => s.routines)
  const custom = useStore((s) => s.customExercises)
  const vu = useStore((s) => s.programmeVu)
  const apply = useStore((s) => s.applyProgramChanges)
  const setChange = useStore((s) => s.setProgramChange)
  const pending = usePendingChanges(c)
  if (!c.programme?.length) return null
  const run = (list: NonNullable<AiAdvice['programme']>) => {
    const r = apply(c.semaine, list)
    if (r.errors.length) ui.toast(r.errors.join(' · '), 'err')
    if (r.applied.length) ui.undo(r.applied.length > 1 ? `${r.applied.length} changements appliqués à tes séances` : `Appliqué · ${r.applied[0]}`, r.undo)
  }
  return (
    <div>
      <div className="section-label">{pending.length ? 'Programme à valider' : 'Programme proposé'}</div>
      <div className="stack" style={{ gap: 8 }}>
        {c.programme.map((ch) => {
          const state = vu?.[`${c.semaine}#${changeKey(ch)}`]
          return (
            <div key={changeKey(ch)} className={`card tight prog-change ${state ?? ''}`}>
              <div className="bold small">{describeChange(ch, routines, custom)}</div>
              {ch.pourquoi && <div className="faint small" style={{ marginTop: 2 }}>{ch.pourquoi}</div>}
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                {state === 'applique' ? (
                  <span className="small ok bold">Appliqué ✓</span>
                ) : state === 'ignore' ? (
                  <>
                    <span className="small faint">Ignoré</span>
                    <button className="link-btn small" onClick={() => setChange(c.semaine, ch, null)}>
                      Revoir
                    </button>
                  </>
                ) : (
                  <>
                    <button className="btn small" onClick={() => run([ch])}>
                      Appliquer
                    </button>
                    <button className="btn soft small" onClick={() => setChange(c.semaine, ch, 'ignore')}>
                      Ignorer
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {pending.length > 1 && (
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => run(pending)}>
          Tout appliquer ({pending.length})
        </button>
      )}
      <div className="faint tiny" style={{ marginTop: 6 }}>
        Change tes séances dans l’app, pas chez ton coach · « Annuler » juste après
      </div>
    </div>
  )
}

/**
 * Conseils complets de l'agent IA du lundi. Les ouvrir vaut lecture ; ce qui attend une réponse
 * (macros, programme) passe avant le texte.
 */
export function ConseilsSheet() {
  const c = useStore((s) => s.conseils)
  const macrosPending = useMacrosPending(c)
  const pending = usePendingChanges(c)
  // Ordre fixé à l'ouverture : ce qu'on vient de trancher ne saute pas sous le texte.
  const [decideFirst] = useState(() => macrosPending || pending.length > 0)
  useEffect(() => {
    if (c && useStore.getState().conseilsVus !== c.semaine) useStore.getState().markConseilsSeen()
  }, [c?.semaine])
  return (
    <Sheet title="Conseils de la semaine">
      {c ? (
        <div className="stack">
          <div className="faint small">
            Semaine du {formatShort(c.semaine)} au {formatShort(addDays(c.semaine, 6))}
            {c.date ? ` · rédigés le ${new Date(c.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : ''}
          </div>
          {decideFirst ? (
            <>
              <AgentMacros c={c} />
              <ProgramProposals c={c} />
              <Markdown text={c.texte} />
            </>
          ) : (
            <>
              <Markdown text={c.texte} />
              <AgentMacros c={c} />
              <ProgramProposals c={c} />
            </>
          )}
          {!!c.exercices?.length && (
            <div>
              <div className="section-label">Dans tes séances</div>
              <div className="stack" style={{ gap: 8 }}>
                {c.exercices.map((x) => (
                  <div key={x.nom} className="ai-tip" style={{ marginTop: 0 }}>
                    <Icon name="bolt" size={14} />
                    <span>
                      <b>{x.nom}</b> · {x.conseil}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="callout small">Rédigés par Claude à partir de tes données · pas un avis médical</div>
        </div>
      ) : (
        <div className="faint">Pas encore de conseils : l’agent passe chaque lundi matin.</div>
      )}
    </Sheet>
  )
}

/**
 * Du vendredi au dimanche : les photos de la semaine pour l'agent du lundi (face, profil, dos et capture
 * myAir), tant qu'aucun bilan avec photos n'a moins de 4 jours.
 */
export function usePhotosDue(): boolean {
  const want = useStore((s) => s.settings.photosAgent !== false && s.sync.enabled)
  const recent = useStore((s) => s.checkins.some((c) => c.date >= addDays(todayISO(), -3) && (Object.keys(c.photos).length > 0 || !!c.myair)))
  const day = new Date().getDay()
  return want && !recent && [5, 6, 0].includes(day)
}

/** Pour la ligne de « À valider » (390 px) : court, ce qui attend et l'appel à agir restent visibles. */
export function pendingShort(macros: boolean, changes: number): string {
  const prog = `${changes} changement${changes > 1 ? 's' : ''}`
  if (macros && changes) return `Macros + ${prog} à valider`
  return macros ? 'Macros à valider' : `${prog} de programme à valider`
}

export function pendingLabel(macros: boolean, changes: number): string {
  const prog = `${changes} changement${changes > 1 ? 's' : ''} de programme`
  if (macros && changes) return `Nouvelles macros et ${prog} à valider`
  return macros ? 'Nouvelles macros à valider' : `${prog} à valider`
}

/**
 * Où en sont les conseils de la semaine : lus ou non, et ce qui attend encore une réponse. Tant que le
 * bilan du lundi de l'app n'est pas tranché, c'est lui qui montre les macros de l'agent de sa semaine.
 */
export function useConseilsState() {
  const c = useStore((s) => s.conseils)
  const read = useStore((s) => !!c && s.conseilsVus === c.semaine)
  const pending = usePendingChanges(c)
  const macrosPending = useMacrosPending(c)
  const inReview = useStore((s) => !!c && c.semaine === reviewedWeek(todayISO()) && !s.reviews[startOfWeek(todayISO())])
  const macrosHere = macrosPending && !inReview
  return { c, read, macrosHere, pending, toDecide: pending.length > 0 || macrosHere }
}
