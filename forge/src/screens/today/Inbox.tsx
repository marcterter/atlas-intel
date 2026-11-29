import type { ReactNode } from 'react'
import { Icon } from '../../components/Icon.tsx'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { conseilsInBilan, mondayRows } from '../../lib/review.ts'
import { formatShort, todayISO } from '../../lib/date.ts'
import { fmt } from '../../lib/format.ts'
import { CheckInEditor } from '../progress/Bilan.tsx'
import { BilanSheet, agentTitle, useReviewState } from './WeeklyReview.tsx'
import { ConseilsSheet, pendingShort, useConseilsState, usePhotosDue } from './Conseils.tsx'
import { NightAnswersSheet, useNightAnswers } from './AgentNotes.tsx'

function Row({ icon, tile, title, sub, onOpen, action }: { icon: string; tile?: string; title: string; sub: string; onOpen: () => void; action?: ReactNode }) {
  return (
    <div className={`inbox-row ${action ? 'has-action' : ''}`}>
      <button className="inbox-main" onClick={onOpen}>
        <span className={`icon-tile ${tile ?? ''}`}>
          <Icon name={icon} size={18} />
        </span>
        <span className="grow">
          <span className="bold">{title}</span>
          {/* À côté de « OK », la place manque : sur deux lignes plutôt que coupé. */}
          <span className={`faint small ${action ? 'ellipsis-2' : 'ellipsis'}`}>{sub}</span>
        </span>
        <Icon name="chevron-right" size={18} />
      </button>
      {action}
    </div>
  )
}

/**
 * Boîte « À valider » en haut d'Aujourd'hui : une ligne par chose qui attend une réponse (bilan du lundi,
 * conseils de l'agent, réponses de la nuit, photos de la semaine), chacune ouvre son panneau. Rien sinon.
 */
export function TodayInbox() {
  const goal = useStore((s) => s.profile.goal)
  const targets = useStore((s) => s.targets)
  const results = useStore((s) => s.agentResults ?? {})
  const decideReview = useStore((s) => s.decideReview)
  const { review, agent, due } = useReviewState()
  const cs = useConseilsState()
  const answers = useNightAnswers()
  const photos = usePhotosDue()
  const today = todayISO()
  const rows = mondayRows({ reviewDue: due, reviewFrom: review.from, conseils: cs.c, conseilsRead: cs.read, conseilsToDecide: cs.toDecide, today })

  const list: ReactNode[] = []
  if (rows.bilan) {
    // Rien à trancher (dans la cible, pas assez de pesées…) : « OK » suffit, sans ouvrir le bilan. Les conseils
    // pas encore lus reviennent alors sur leur propre ligne.
    const seenOnly = !agent && !(review.kind === 'ajuste' && review.next)
    const ok = () => {
      const { undo } = decideReview(review.monday, { decision: 'seen', deltaKcal: review.deltaKcal, avg: review.avg, deltaKg: review.deltaKg })
      ui.undo('Bilan vu', undo)
    }
    list.push(
      <Row
        key="bilan"
        icon="trend"
        title="Bilan du lundi"
        sub={`${agent?.macros ? agentTitle(agent.macros, targets, goal) : review.title}${conseilsInBilan(cs.c, review.from, today) ? ' · + conseils' : ''}`}
        onOpen={() => ui.push(<BilanSheet />)}
        action={
          seenOnly && (
            <button className="link-btn inbox-ok" onClick={ok}>
              OK
            </button>
          )
        }
      />,
    )
  }
  if (rows.conseils && cs.c) {
    list.push(
      <Row
        key="conseils"
        icon="bolt"
        tile="violet"
        title="Conseils de l’agent"
        sub={cs.read ? pendingShort(cs.macrosHere, cs.pending.length) : `À lire · semaine du ${formatShort(cs.c.semaine)}`}
        onOpen={() => ui.push(<ConseilsSheet />)}
      />,
    )
  }
  if (answers.length) {
    // Les aliments que « Appliquer » ajoute par défaut (pas ceux qui ont l'air déjà notés).
    const kcal = answers.reduce((t, n) => t + (results[n.id]?.foods ?? []).filter((f) => !f.duplicate).reduce((k, f) => k + f.n.kcal, 0), 0)
    const n = answers.length
    list.push(
      <Row
        key="nuit"
        icon="note"
        title="Agent de nuit"
        sub={`${n} réponse${n > 1 ? 's' : ''} à appliquer${Math.round(kcal) > 0 ? ` · +${fmt(kcal)} kcal` : ''}`}
        onOpen={() => ui.push(<NightAnswersSheet />)}
      />,
    )
  }
  if (photos) {
    list.push(<Row key="photos" icon="camera" tile="violet" title="Photos de la semaine" sub="Face, profil, dos + myAir, avant lundi" onOpen={() => ui.push(<CheckInEditor />)} />)
  }
  if (!list.length) return null
  return (
    <div className="card inbox">
      <div className="inbox-head">À valider · {list.length}</div>
      {list}
    </div>
  )
}
