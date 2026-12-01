import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { isConfigured, syncNow } from '../../lib/sync.ts'
import { promptText } from '../../components/ui.tsx'

/**
 * Compte rendu de la séance (Session.note) validé : recopié pour l'agent de nuit et envoyé tout de suite
 * si Google Sheets est relié, avant le reste de la synchro (l'iPhone peut suspendre l'app peu après le
 * verrouillage). À appeler quand on quitte le champ, jamais à chaque touche.
 */
export function commitDebrief(id: string) {
  const s = useStore.getState()
  // Sans agent de nuit, le compte rendu part avec la séance (Session.note) : rien à recopier.
  if (!s.settings.nightAgent) return
  if (isConfigured(s) && s.mirrorSessionDebrief(id)) void syncNow({ notesFirst: true })
}

/**
 * Enregistre le compte rendu de la séance. Vidé alors qu'il y en avait un : « Compte rendu retiré · Annuler »
 * (il est lu par les deux agents et part au sheet). Renvoie true dans ce cas, l'appelant n'a rien à dire de plus.
 */
export function saveSessionDebrief(id: string, text: string): boolean {
  const st = useStore.getState()
  const prev = st.sessions.find((x) => x.id === id)?.note ?? ''
  st.updateSession(id, (s) => ({ ...s, note: text }))
  commitDebrief(id)
  if (text.trim() || !prev.trim()) return false
  ui.undo('Compte rendu retiré', () => {
    useStore.getState().updateSession(id, (s) => ({ ...s, note: prev }))
    commitDebrief(id)
  })
  return true
}

/**
 * Le compte rendu de la séance dans une fenêtre (Détail, Noter → « Séance · … ») : le même champ que sur le
 * récap. `extra` : ce qui était déjà dicté ailleurs, ajouté à la suite pour ne rien perdre.
 */
export async function editSessionDebrief(id: string, extra = ''): Promise<'saved' | 'removed' | 'cancelled'> {
  const session = useStore.getState().sessions.find((x) => x.id === id)
  if (!session) return 'cancelled'
  const note = await promptText({
    title: 'Compte rendu de la séance',
    initial: [(session.note ?? '').trim(), extra.trim()].filter(Boolean).join('\n\n'),
    multiline: true,
    placeholder: 'Sensations, douleurs, machine prise, RIR réel… Le micro du clavier marche pour dicter.',
  })
  if (note === undefined) return 'cancelled'
  return saveSessionDebrief(id, note) ? 'removed' : 'saved'
}
