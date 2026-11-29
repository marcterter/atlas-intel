// Mises à jour de l'app installée. iOS garde l'app en mémoire des jours entiers sans la relancer :
// on cherche une nouvelle version à chaque retour dans l'app (et toutes les heures), pas seulement au démarrage.
// Une fois téléchargée, elle s'installe (l'app se recharge) quand tu quittes l'app, jamais pendant une séance
// ni avec une fiche ouverte : rien de ce que tu es en train de saisir ne se perd.
import { flushNow, useStore } from '../store/store.ts'
import { useUI } from '../store/ui.ts'

let registration: ServiceWorkerRegistration | undefined
/** Installe la nouvelle version téléchargée (le service worker prend la main, l'app se recharge). */
let apply: (() => void) | null = null
/** Demandée depuis Profil : installée dès qu'elle est prête. */
let requested = false
let listening = false
let reloading = false

/**
 * Recharge l'app sur la nouvelle version, une seule fois. Aussi branchée sur le changement de service worker :
 * le module de vite-plugin-pwa ne recharge pas une page ouverte avant que le premier service worker la contrôle.
 */
export function reloadApp(): void {
  if (reloading) return
  reloading = true
  window.location.reload()
}

export function watchUpdates(reg: ServiceWorkerRegistration | undefined): void {
  registration = reg
  if (!reg) return
  const check = () => {
    if (document.visibilityState === 'visible') void reg.update().catch(() => {})
  }
  document.addEventListener('visibilitychange', check)
  setInterval(check, 60 * 60 * 1000)
}

/** Recharger l'app maintenant ne fait rien perdre : pas de séance en cours, aucune fiche ni fenêtre ouverte. */
export function safeToApply(store: { active: unknown }, ui: { sheets: unknown[]; dialog: unknown }): boolean {
  return store.active == null && ui.sheets.length === 0 && ui.dialog == null
}

const safeNow = () => safeToApply(useStore.getState(), useUI.getState())

async function install(): Promise<void> {
  if (!apply) return
  await flushNow()
  if (!apply || !safeNow()) return
  navigator.serviceWorker?.addEventListener('controllerchange', reloadApp)
  apply()
}

/** Appelée par le service worker quand une nouvelle version attend (onNeedRefresh). */
export function updateReady(fn: () => void): void {
  apply = fn
  if (!listening) {
    listening = true
    // En quittant l'app ; au retour, si iOS l'a gelée avant (la version attendait déjà) : avant le premier geste.
    document.addEventListener('visibilitychange', () => {
      if (apply && safeNow()) void install()
    })
  }
  if (requested && safeNow()) void install()
}

/** Profil : installer la nouvelle version tout de suite, ou dès qu'elle aura fini de se télécharger. */
export function requestUpdate(): void {
  requested = true
  if (apply && safeNow()) void install()
}

/** Bouton « Rechercher une mise à jour » : 'nouvelle' si une version se télécharge ou attend. */
export async function checkForUpdate(): Promise<'nouvelle' | 'a-jour' | 'indisponible'> {
  const reg = registration ?? (await navigator.serviceWorker?.getRegistration().catch(() => undefined))
  if (!reg) return 'indisponible'
  try {
    await reg.update()
  } catch {
    return 'indisponible'
  }
  return reg.installing || reg.waiting ? 'nouvelle' : 'a-jour'
}
