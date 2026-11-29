import { useStore } from '../../store/store.ts'
import { isConfigured, syncNow } from '../../lib/sync.ts'

/**
 * Compte rendu de la séance (Session.note) validé : recopié pour l'agent de nuit et envoyé tout de suite
 * si Google Sheets est relié. À appeler quand on quitte le champ, jamais à chaque touche.
 */
export function commitDebrief(id: string) {
  const s = useStore.getState()
  if (isConfigured(s) && s.mirrorSessionDebrief(id)) void syncNow()
}
