import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { Markdown } from '../../components/Markdown.tsx'
import { Sheet, menuDialog } from '../../components/ui.tsx'
import { useStore } from '../../store/store.ts'
import { dayTargets } from '../../store/selectors.ts'
import { ui } from '../../store/ui.ts'
import { capSection, mondayRows, weekReview } from '../../lib/review.ts'
import { GOALS } from '../../lib/nutrition.ts'
import { dayNum, formatShort, todayISO } from '../../lib/date.ts'
import { fmt } from '../../lib/format.ts'
import type { Goal, MacroProposal, Targets } from '../../lib/types.ts'
import { AgentMacros, ConseilsSheet, pendingLabel, useConseilsState, useMacrosPending } from './Conseils.tsx'

const kcalPair = (t: Targets) => (t.rest ? `ON ${fmt(t.base.kcal)} · OFF ${fmt(t.rest.kcal)} kcal` : `${fmt(t.base.kcal)} kcal`)

/**
 * Bilan du lundi : poids moyen de la semaine passée contre celle d'avant, et proposition d'ajustement
 * des macros (celle de l'agent IA quand il en a fait une pour cette semaine). `due` : à trancher, et
 * reste dans « À valider » toute la semaine tant qu'il ne l'est pas.
 */
export function useReviewState() {
  const goal = useStore((s) => s.profile.goal)
  const targets = useStore((s) => s.targets)
  const weighins = useStore((s) => s.weighins)
  const entries = useStore((s) => s.entries)
  const reviews = useStore((s) => s.reviews)
  const conseils = useStore((s) => s.conseils)
  const agentPending = useMacrosPending(conseils)
  const review = weekReview({ today: todayISO(), goal, targets, weighins, entries, targetFor: (d) => dayTargets(useStore.getState(), d) })
  // L'agent du lundi a proposé ses macros pour cette semaine : elles prennent la place de celles de l'app.
  const agent = agentPending && conseils?.semaine === review.from && conseils.macros ? conseils : null
  // Pas de bilan pour qui ne se pèse pas du tout (nouvel utilisateur…), sauf proposition de l'agent.
  const due = !reviews[review.monday] && !(!agent && review.kind === 'manque' && review.count + review.prevCount === 0)
  return { review, agent, due }
}

const DECIDED: Record<'applied' | 'kept' | 'seen', string> = { applied: 'Macros appliquées ✓', kept: 'Tu gardes tes macros', seen: 'Vu ✓' }

/** Le bilan du lundi en entier, ouvert depuis « À valider » ; avec les conseils de l'agent de la même semaine. */
export function BilanSheet() {
  const goal = useStore((s) => s.profile.goal)
  const targets = useStore((s) => s.targets)
  const decide = useStore((s) => s.decideReview)
  const updateProfile = useStore((s) => s.updateProfile)
  const { review, agent, due } = useReviewState()
  const decided = useStore((s) => s.reviews[review.monday])
  const cs = useConseilsState()
  const rows = mondayRows({ reviewDue: due, reviewFrom: review.from, conseils: cs.c, conseilsRead: cs.read, conseilsToDecide: cs.toDecide, today: todayISO() })
  // Fixé à l'ouverture : lire les conseils ici les marque vus, ils ne doivent pas disparaître pour autant.
  const [merged] = useState(rows.merged)
  useEffect(() => {
    if (merged) useStore.getState().markConseilsSeen()
  }, [merged])

  const info = { deltaKcal: review.deltaKcal, avg: review.avg, deltaKg: review.deltaKg }
  const changeGoal = async () => {
    const g = await menuDialog(
      'Ton objectif',
      (Object.keys(GOALS) as Goal[]).map((k) => ({ id: k, label: `${GOALS[k].label}${k === goal ? ' ✓' : ''}` })),
    )
    if (g && g !== goal) updateProfile({ goal: g as Goal })
  }
  const c = cs.c
  const tips = c?.exercices?.length ?? 0

  return (
    <Sheet title="Bilan du lundi">
      <div className="stack">
        <div className="faint small">
          Semaine du {dayNum(review.from)} au {formatShort(review.to)} ·{' '}
          <button className="link-btn" onClick={changeGoal} style={{ fontSize: 'inherit' }}>
            {GOALS[goal].label}
          </button>
        </div>
        <div className={`card review ${decided ? '' : agent ? 'ajuste' : review.kind}`}>
          {decided ? (
            <div className="bold ok">{DECIDED[decided.decision]}</div>
          ) : agent?.macros ? (
            <>
              <div className="agent-badge">
                <Icon name="bolt" size={12} />
                Proposé par l’agent IA
              </div>
              <div className="review-title">{agentTitle(agent.macros, targets, goal)}</div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {review.context}
              </div>
              <AgentMacros c={agent} compact />
            </>
          ) : (
            <>
              <div className="review-title">{review.title}</div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {review.detail}
              </div>
              {review.next && (
                <div className="review-next">
                  <div className="bold num">{kcalPair(review.next)}</div>
                  <div className="tiny faint">
                    au lieu de {kcalPair(targets)} · glucides {review.next.base.carbs} g{review.next.rest ? ` / ${review.next.rest.carbs} g` : ''}
                  </div>
                </div>
              )}
              <div className="row" style={{ marginTop: 12 }}>
                {review.kind === 'ajuste' && review.next ? (
                  <>
                    <button className="btn soft grow" onClick={() => decide(review.monday, { decision: 'kept', ...info })}>
                      Garder mes macros
                    </button>
                    <button
                      className="btn grow"
                      onClick={() => {
                        decide(review.monday, { decision: 'applied', ...info }, review.next)
                        ui.toast(`Objectifs mis à jour : ${kcalPair(review.next as Targets)}`, 'ok')
                      }}
                    >
                      Appliquer
                    </button>
                  </>
                ) : (
                  <button className="btn soft block" onClick={() => decide(review.monday, { decision: 'seen', ...info })}>
                    OK
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        {merged && c && (
          <div>
            <div className="section-label">Conseils de l’agent</div>
            <div className="card conseils">
              <Markdown text={capSection(c.texte)} />
              {tips > 0 && (
                <div className="faint small" style={{ marginTop: 6 }}>
                  + {tips} conseil{tips > 1 ? 's' : ''} par exercice, affiché{tips > 1 ? 's' : ''} dans tes séances
                </div>
              )}
              {cs.toDecide && (
                <button className="prog-pending" onClick={() => ui.push(<ConseilsSheet />)}>
                  <Icon name="list" size={14} />
                  <span className="grow">{pendingLabel(cs.macrosHere, cs.pending.length)}</span>
                  <Icon name="chevron-right" size={14} />
                </button>
              )}
              <button className="btn soft block" style={{ marginTop: 10 }} onClick={() => ui.push(<ConseilsSheet />)}>
                Tout lire
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** Titre de la carte quand l'agent propose : la phase qui change, sinon l'écart de kcal du jour ON. */
export function agentTitle(m: MacroProposal, t: Targets, goal: Goal): string {
  if (m.phase && m.phase !== goal) return `On passe en ${GOALS[m.phase].label.toLowerCase()}`
  const d = m.on.kcal - t.base.kcal
  return d ? `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} kcal par jour` : 'Macros ajustées'
}
