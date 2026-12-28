import { create } from 'zustand'
import type {
  AgentNote,
  AgentNoteResult,
  AppData,
  AiAdvice,
  CardioEntry,
  CheckIn,
  DayLog,
  DirtyState,
  Exercise,
  Food,
  FoodEntry,
  ISODate,
  MacroTargets,
  MealId,
  PhotoSlot,
  Profile,
  ProgramChange,
  Recipe,
  ReviewDecision,
  Routine,
  Session,
  Settings,
  StepsDay,
  SyncConfig,
  Targets,
} from '../lib/types.ts'
import { uid } from '../lib/id.ts'
import { addDays, todayISO } from '../lib/date.ts'
import { TEMPLATE_ROUTINES } from '../data/exercises.ts'
import { mergeSteps } from '../lib/body.ts'
import { finalizeSession, sessionFromRoutine, sessionHasWork } from '../lib/sessionOps.ts'
import { freezeCoachMapping } from '../lib/coachMap.ts'
import { applyChange, changeKey } from '../lib/programChanges.ts'
import { applyMacroProposal } from '../lib/macroProposal.ts'
import { weekTrend } from '../lib/review.ts'
import { freezeMakeUps } from '../lib/makeup.ts'
import { clearData, isHotOnly, loadData, requestPersistence, saveData } from './persist.ts'
import type { ImportPlan } from '../lib/coach.ts'
import { applySessionNotes, dayPatch, debriefMirrorOp, noteKey, resultDay, sessionForNote, sessionPart, type AgentNotePick } from '../lib/agentNotes.ts'

export function defaultData(): AppData {
  return {
    version: 1,
    onboarded: false,
    profile: { name: '', sex: 'H', birthYear: 1992, heightCm: 178, activity: 'modere', goal: 'seche' },
    targets: {
      base: { kcal: 2400, protein: 170, carbs: 260, fat: 75 },
      rest: null,
      steps: 10000,
      fiber: 30,
    },
    settings: { defaultRestSec: 120, sound: true, haptics: true, keepAwake: true, autoRest: true, shortcutName: 'Forge pas' },
    routines: [],
    sessions: [],
    active: null,
    restTimer: null,
    customExercises: [],
    foods: {},
    favorites: [],
    recents: [],
    recipes: [],
    entries: [],
    weighins: [],
    steps: [],
    checkins: [],
    daylogs: {},
    reviews: {},
    cardio: [],
    conseils: null,
    conseilsVus: null,
    programmeVu: {},
    macrosVu: {},
    agentNotes: [],
    agentResults: {},
    agentNotesVu: {},
    agentNotesDel: [],
    dayType: {},
    sync: { url: '', token: '', coachUrl: '', enabled: false, lastPushAt: null, lastPullAt: null, lastError: null, scriptVersion: null },
    dirty: { days: {}, sessions: {}, checkins: {} },
  }
}

const DATA_KEYS = Object.keys(defaultData()) as (keyof AppData)[]

/** Complète des données chargées (ancienne version, import) avec les valeurs par défaut. */
export function migrate(raw: unknown): AppData {
  const d = defaultData()
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Partial<AppData>
  return {
    ...d,
    ...r,
    version: 1,
    profile: { ...d.profile, ...(r.profile ?? {}) },
    targets: { ...d.targets, ...(r.targets ?? {}), base: { ...d.targets.base, ...(r.targets?.base ?? {}) } },
    settings: { ...d.settings, ...(r.settings ?? {}) },
    sync: { ...d.sync, ...(r.sync ?? {}) },
    dirty: { ...d.dirty, ...(r.dirty ?? {}) },
    foods: r.foods ?? {},
    dayType: r.dayType ?? {},
    daylogs: r.daylogs ?? {},
    reviews: r.reviews ?? {},
    cardio: r.cardio ?? [],
    conseils: r.conseils ?? null,
    conseilsVus: r.conseilsVus ?? null,
    programmeVu: r.programmeVu ?? {},
    macrosVu: r.macrosVu ?? {},
    agentNotes: r.agentNotes ?? [],
    agentResults: r.agentResults ?? {},
    agentNotesVu: r.agentNotesVu ?? {},
    agentNotesDel: r.agentNotesDel ?? [],
  }
}

export function pickData(s: AppData): AppData {
  const out = {} as Record<string, unknown>
  for (const k of DATA_KEYS) out[k] = s[k]
  return out as unknown as AppData
}

/** Note sans son erreur d'envoi (modifiée, ou enfin partie). */
const noError = (n: AgentNote): AgentNote => {
  if (n.sendError == null) return n
  const { sendError: _, ...rest } = n
  return rest
}

const bump = (rec: Record<string, number>, key: string) => ({ ...rec, [key]: (rec[key] ?? 0) + 1 })
const touchDays = (dirty: DirtyState, ...dates: ISODate[]): DirtyState => {
  let days = dirty.days
  for (const d of dates) days = bump(days, d)
  return { ...dirty, days }
}

export interface Actions {
  completeOnboarding: (profile: Profile, targets: Targets, weightKg: number | null, withTemplates: boolean) => void
  updateProfile: (patch: Partial<Profile>) => void
  setTargets: (t: Targets) => void
  setBaseTargets: (t: MacroTargets) => void
  updateSettings: (patch: Partial<Settings>) => void
  setDayType: (date: ISODate, training: boolean | null) => void

  saveRoutine: (r: Routine) => void
  deleteRoutine: (id: string) => void
  duplicateRoutine: (id: string) => void
  addTemplates: () => void
  /** Ajoute des séances toutes prêtes (et leurs nouveaux exercices), en retirant celles qu'elles remplacent. */
  installRoutines: (routines: Routine[], newExercises: Exercise[], removeIds: string[]) => void
  addCustomExercise: (ex: Omit<Exercise, 'id' | 'custom'>) => string

  startSession: (routineId: string | null, name?: string) => void
  updateActive: (fn: (s: Session) => Session | null) => boolean
  /** `endedAt` : fin à une autre heure que maintenant (séance oubliée). */
  finishSession: (endedAt?: number) => string | null
  discardSession: () => void
  startRest: (sec: number, exerciseUid: string | null) => void
  adjustRest: (deltaSec: number) => void
  clearRest: () => void
  updateSession: (id: string, fn: (s: Session) => Session) => void
  deleteSession: (id: string) => void

  addEntry: (e: Omit<FoodEntry, 'id' | 'createdAt'>, food?: Food) => string
  updateEntry: (id: string, patch: Partial<FoodEntry>) => void
  deleteEntry: (id: string) => void
  /** Remet des aliments supprimés (bouton « Annuler »). */
  restoreEntries: (entries: FoodEntry[]) => void
  deleteEntries: (ids: string[]) => void
  /** Copie un repas (ou toute la journée) : renvoie les nouveaux identifiants. */
  copyEntries: (from: ISODate, to: ISODate, meal: MealId | null, toMeal?: MealId) => string[]
  saveFood: (f: Food) => void
  deleteFood: (id: string) => void
  toggleFavorite: (foodId: string, food?: Food) => void
  saveRecipe: (r: Recipe) => void
  deleteRecipe: (id: string) => void

  setWeighIn: (date: ISODate, kg: number | null) => void
  setSteps: (date: ISODate, steps: number | null, source?: StepsDay['source']) => void
  mergeRemoteSteps: (list: StepsDay[]) => void
  applyImport: (plan: ImportPlan, removeRoutineIds?: string[]) => void
  setDayLog: (date: ISODate, patch: Partial<Omit<DayLog, 'date' | 'at'>>) => void
  addWater: (date: ISODate, liters: number) => void
  /** Ajoute ou modifie un cardio noté depuis Aujourd'hui. */
  saveCardio: (c: Omit<CardioEntry, 'id' | 'at'> & { id?: string }) => void
  deleteCardio: (id: string) => void
  setConseils: (c: AiAdvice) => void
  markConseilsSeen: () => void
  /** Applique des changements de programme de l'agent (ceux qui échouent sont listés) ; `undo` remet tout comme avant. */
  applyProgramChanges: (semaine: ISODate, changes: ProgramChange[]) => { applied: string[]; errors: string[]; undo: () => void }
  /** Retient un changement comme ignoré (ou l'oublie : null). */
  setProgramChange: (semaine: ISODate, c: ProgramChange, state: 'applique' | 'ignore' | null) => void
  /**
   * Macros proposées par l'agent pour la semaine `semaine` : appliquées (objectifs, phase, fibres), gardées,
   * ou de nouveau en attente (null). Tranche aussi le bilan du lundi de l'app s'il ne l'est pas. `undo` remet tout.
   */
  decideAgentMacros: (semaine: ISODate, state: 'applique' | 'garde' | null) => { undo: () => void }
  /** Notes pour l'agent de nuit : photo de repas, compte rendu dicté. */
  addAgentNote: (n: Omit<AgentNote, 'id' | 'createdAt' | 'sent'>) => string
  updateAgentNote: (id: string, patch: Partial<Omit<AgentNote, 'id' | 'createdAt' | 'sent'>>) => void
  deleteAgentNote: (id: string) => void
  /**
   * Recopie le compte rendu écrit sur la séance (Session.note) pour l'agent de nuit : ajoute, met à jour ou
   * retire sa note `fromSessionNote`. Renvoie true si quelque chose a changé (à l'appelant de synchroniser).
   */
  mirrorSessionDebrief: (sessionId: string) => boolean
  /**
   * Rattrapage : recopie le compte rendu de chaque séance des 7 derniers jours (rien si c'est déjà fait), sauf
   * celles dont le récap est ouvert (`skip`).
   */
  mirrorRecentDebriefs: (skip?: (sessionId: string) => boolean) => boolean
  markAgentNoteSent: (id: string, key: string) => void
  /** Envoi refusé pour cette note (null : plus d'erreur) ; les autres notes partent quand même. */
  markAgentNoteError: (id: string, error: string | null) => void
  clearAgentNotesDel: (ids: string[]) => void
  /** Notes tranchées depuis plus de 5 semaines : retirées (et du sheet). Renvoie leurs photos à effacer. */
  pruneAgentNotes: (today: ISODate) => string[]
  setAgentResults: (list: AgentNoteResult[]) => void
  /** Applique (ce qui est coché) ou ignore la réponse de l'agent de nuit. */
  decideAgentNote: (id: string, state: 'applique' | 'ignore', pick?: AgentNotePick) => { undo: () => void; foods: number }
  /** Bilan du lundi : appliquer les objectifs proposés, garder les siens, ou simplement « vu ». `undo` remet tout. */
  decideReview: (monday: ISODate, decision: Omit<ReviewDecision, 'at'>, next?: Targets | null) => { undo: () => void }
  saveCheckIn: (c: CheckIn) => void
  deleteCheckIn: (id: string) => void
  /** Photo de bilan envoyée à l'agent : retenue pour ne pas la renvoyer (sans relancer de synchro). */
  markPhotoSent: (checkinId: string, slot: PhotoSlot, photoId: string) => void

  setSync: (patch: Partial<SyncConfig>) => void
  clearDirty: (snapshot: DirtyState) => void

  importData: (raw: unknown) => void
  resetAll: () => Promise<void>
}

export type State = AppData & Actions & { hydrated: boolean }

export const useStore = create<State>()((set, get) => ({
  ...defaultData(),
  hydrated: false,

  completeOnboarding: (profile, targets, weightKg, withTemplates) => {
    set((s) => {
      const today = todayISO()
      const weighins = weightKg ? [...s.weighins.filter((w) => w.date !== today), { date: today, kg: weightKg, at: Date.now() }] : s.weighins
      return {
        onboarded: true,
        profile,
        targets,
        weighins,
        routines: withTemplates && s.routines.length === 0 ? templates() : s.routines,
        dirty: weightKg ? touchDays(s.dirty, today) : s.dirty,
      }
    })
  },
  updateProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
  // Le jour même repart vers le sheet : objectifs de la journée et contexte de l'agent à jour.
  setTargets: (t) => set((s) => ({ targets: t, dirty: touchDays(s.dirty, todayISO()) })),
  setBaseTargets: (t) => set((s) => ({ targets: { ...s.targets, base: t }, dirty: touchDays(s.dirty, todayISO()) })),
  updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  setDayType: (date, training) =>
    set((s) => {
      const dayType = { ...s.dayType }
      if (training == null) delete dayType[date]
      else dayType[date] = training
      return { dayType, dirty: touchDays(s.dirty, date) }
    }),

  saveRoutine: (r) =>
    set((s) => {
      const exists = s.routines.some((x) => x.id === r.id)
      const routine = { ...r, updatedAt: Date.now() }
      return { routines: exists ? s.routines.map((x) => (x.id === r.id ? routine : x)) : [...s.routines, routine] }
    }),
  deleteRoutine: (id) => set((s) => ({ routines: s.routines.filter((r) => r.id !== id) })),
  duplicateRoutine: (id) =>
    set((s) => {
      const r = s.routines.find((x) => x.id === id)
      if (!r) return {}
      const now = Date.now()
      const copy: Routine = {
        ...r,
        // La copie d'une séance du coach n'est plus « la » séance du coach : elle compte pour son jour.
        coachDay: undefined,
        countsFor: r.coachDay ?? r.countsFor,
        id: uid('r'),
        name: `${r.name} (copie)`,
        items: r.items.map((it) => ({ ...it, uid: uid('i') })),
        createdAt: now,
        updatedAt: now,
      }
      return { routines: [...s.routines, copy] }
    }),
  addTemplates: () => set((s) => ({ routines: [...s.routines, ...templates()] })),
  installRoutines: (routines, newExercises, removeIds) =>
    set((s) => ({
      // Les nouvelles en haut de la liste, dans l'ordre du cycle.
      routines: [...routines, ...s.routines.filter((r) => !removeIds.includes(r.id))],
      customExercises: [...s.customExercises, ...newExercises.filter((e) => !s.customExercises.some((x) => x.id === e.id))],
    })),
  addCustomExercise: (ex) => {
    const id = uid('x')
    set((s) => ({ customExercises: [...s.customExercises, { ...ex, id, custom: true }] }))
    return id
  },

  startSession: (routineId, name) => {
    const s = get()
    if (s.active) return
    const routine = routineId ? (s.routines.find((r) => r.id === routineId) ?? null) : null
    set({ active: sessionFromRoutine(routine, name ?? 'Séance libre'), restTimer: null })
  },
  updateActive: (fn) => {
    const cur = get().active
    if (!cur) return false
    const next = fn(cur)
    if (!next) return false
    set({ active: next })
    return true
  },
  finishSession: (endedAt) => {
    const s = get()
    if (!s.active) return null
    if (!sessionHasWork(s.active)) {
      set({ active: null, restTimer: null })
      return null
    }
    // Rattrapages (bras de l'Upper faits un autre jour…) figés avec la séance.
    // Séance à toi comptée pour un jour du programme : ses lignes chez le coach, figées aussi.
    const done = freezeCoachMapping(freezeMakeUps(finalizeSession(s.active, endedAt ?? Date.now()), s.sessions, s.routines, s.customExercises), s.routines, s.customExercises)
    const dayType = { ...s.dayType }
    if (dayType[done.date] === false) delete dayType[done.date]
    set({
      dayType,
      sessions: [...s.sessions, done],
      active: null,
      restTimer: null,
      dirty: { ...touchDays(s.dirty, done.date), sessions: bump(s.dirty.sessions, done.id) },
    })
    return done.id
  },
  discardSession: () => set({ active: null, restTimer: null }),
  startRest: (sec, exerciseUid) => set({ restTimer: { endsAt: Date.now() + sec * 1000, total: sec, exerciseUid } }),
  adjustRest: (delta) =>
    set((s) => {
      if (!s.restTimer) return {}
      const endsAt = Math.max(Date.now() + 1000, s.restTimer.endsAt + delta * 1000)
      return { restTimer: { ...s.restTimer, endsAt, total: Math.max(1, s.restTimer.total + delta) } }
    }),
  clearRest: () => set({ restTimer: null }),
  updateSession: (id, fn) =>
    set((s) => {
      const old = s.sessions.find((x) => x.id === id)
      if (!old) return {}
      const next = fn(old)
      return {
        sessions: s.sessions.map((x) => (x.id === id ? next : x)),
        dirty: { ...touchDays(s.dirty, old.date, next.date), sessions: bump(s.dirty.sessions, id) },
      }
    }),
  deleteSession: (id) => {
    const old = get().sessions.find((x) => x.id === id)
    if (!old) return
    set((s) => ({
      sessions: s.sessions.filter((x) => x.id !== id),
      dirty: { ...touchDays(s.dirty, old.date), sessions: bump(s.dirty.sessions, id) },
    }))
    // Sa copie du compte rendu pour l'agent de nuit part avec elle (et du sheet). Les notes dictées restent.
    const mirror = (get().agentNotes ?? []).find((n) => n.fromSessionNote && n.sessionId === id)
    if (mirror) get().deleteAgentNote(mirror.id)
  },

  addEntry: (e, food) => {
    const id = uid('f')
    set((s) => {
      const entry: FoodEntry = { ...e, id, createdAt: Date.now() }
      const foods = food && food.source !== 'base' ? { ...s.foods, [food.id]: food } : s.foods
      const recents = e.foodId ? [e.foodId, ...s.recents.filter((r) => r !== e.foodId)].slice(0, 60) : s.recents
      return { entries: [...s.entries, entry], foods, recents, dirty: touchDays(s.dirty, e.date) }
    })
    return id
  },
  updateEntry: (id, patch) =>
    set((s) => {
      const old = s.entries.find((x) => x.id === id)
      if (!old) return {}
      const next = { ...old, ...patch }
      return { entries: s.entries.map((x) => (x.id === id ? next : x)), dirty: touchDays(s.dirty, old.date, next.date) }
    }),
  deleteEntry: (id) =>
    set((s) => {
      const old = s.entries.find((x) => x.id === id)
      if (!old) return {}
      return { entries: s.entries.filter((x) => x.id !== id), dirty: touchDays(s.dirty, old.date) }
    }),
  restoreEntries: (list) =>
    set((s) => {
      const fresh = list.filter((e) => !s.entries.some((x) => x.id === e.id))
      if (!fresh.length) return {}
      return { entries: [...s.entries, ...fresh], dirty: touchDays(s.dirty, ...fresh.map((e) => e.date)) }
    }),
  deleteEntries: (ids) =>
    set((s) => {
      const gone = s.entries.filter((x) => ids.includes(x.id))
      if (!gone.length) return {}
      return { entries: s.entries.filter((x) => !ids.includes(x.id)), dirty: touchDays(s.dirty, ...gone.map((e) => e.date)) }
    }),
  copyEntries: (from, to, meal, toMeal) => {
    const src = get()
      .entries.filter((e) => e.date === from && (meal == null || e.meal === meal))
      .sort((a, b) => a.createdAt - b.createdAt)
    if (!src.length) return []
    const now = Date.now()
    const copies = src.map((e, i) => ({ ...e, id: uid('f'), date: to, meal: toMeal ?? e.meal, createdAt: now + i }))
    set((s) => ({ entries: [...s.entries, ...copies], dirty: touchDays(s.dirty, to) }))
    return copies.map((e) => e.id)
  },
  saveFood: (f) => set((s) => ({ foods: { ...s.foods, [f.id]: f } })),
  deleteFood: (id) =>
    set((s) => {
      const foods = { ...s.foods }
      delete foods[id]
      return { foods, favorites: s.favorites.filter((x) => x !== id), recents: s.recents.filter((x) => x !== id) }
    }),
  toggleFavorite: (foodId, food) =>
    set((s) => {
      const isFav = s.favorites.includes(foodId)
      const foods = food && food.source !== 'base' && !s.foods[foodId] ? { ...s.foods, [foodId]: food } : s.foods
      return { favorites: isFav ? s.favorites.filter((x) => x !== foodId) : [foodId, ...s.favorites], foods }
    }),
  saveRecipe: (r) =>
    set((s) => {
      const exists = s.recipes.some((x) => x.id === r.id)
      const recipe = { ...r, updatedAt: Date.now() }
      return { recipes: exists ? s.recipes.map((x) => (x.id === r.id ? recipe : x)) : [...s.recipes, recipe] }
    }),
  deleteRecipe: (id) =>
    set((s) => ({
      recipes: s.recipes.filter((r) => r.id !== id),
      favorites: s.favorites.filter((x) => x !== `r:${id}`),
      recents: s.recents.filter((x) => x !== `r:${id}`),
    })),

  setWeighIn: (date, kg) =>
    set((s) => {
      const rest = s.weighins.filter((w) => w.date !== date)
      const weighins = kg == null ? rest : [...rest, { date, kg, at: Date.now() }].sort((a, b) => a.date.localeCompare(b.date))
      return { weighins, dirty: touchDays(s.dirty, date) }
    }),
  setSteps: (date, steps, source = 'manuel') =>
    set((s) => {
      const rest = s.steps.filter((x) => x.date !== date)
      const list = steps == null ? rest : [...rest, { date, steps, source, at: Date.now() }].sort((a, b) => a.date.localeCompare(b.date))
      return { steps: list, dirty: touchDays(s.dirty, date) }
    }),
  mergeRemoteSteps: (list) =>
    set((s) => {
      const merged = mergeSteps(s.steps, list)
      return { steps: merged }
    }),
  applyImport: (plan, removeRoutineIds = []) =>
    set((s) => {
      const incoming = new Map(plan.routines.map((r) => [r.id, r]))
      const routines = s.routines.filter((r) => !removeRoutineIds.includes(r.id)).map((r) => incoming.get(r.id) ?? r)
      for (const r of plan.routines) if (!s.routines.some((x) => x.id === r.id)) routines.push(r)
      return {
        customExercises: [...s.customExercises, ...plan.newExercises],
        routines,
        sessions: [...s.sessions, ...plan.history].sort((a, b) => a.startedAt - b.startedAt),
      }
    }),
  setDayLog: (date, patch) =>
    set((s) => {
      const cur: DayLog = s.daylogs[date] ?? { date, sleepH: null, sleepQ: null, energy: null, motivation: null, satiety: null, digestion: null, waterL: null, note: '', at: 0 }
      return { daylogs: { ...s.daylogs, [date]: { ...cur, ...patch, date, at: Date.now() } }, dirty: touchDays(s.dirty, date) }
    }),
  addWater: (date, liters) => {
    const cur = get().daylogs[date]?.waterL ?? 0
    get().setDayLog(date, { waterL: Math.max(0, Math.round((cur + liters) * 100) / 100) })
  },
  saveCardio: (c) =>
    set((s) => {
      const old = c.id ? s.cardio.find((x) => x.id === c.id) : undefined
      // `at` = moment de la saisie : une modification ne change pas l'ordre de la journée.
      const entry: CardioEntry = { ...c, id: old?.id ?? uid('k'), at: old?.at ?? Date.now() }
      const cardio = old ? s.cardio.map((x) => (x.id === old.id ? entry : x)) : [...s.cardio, entry]
      return { cardio, dirty: touchDays(s.dirty, ...(old && old.date !== entry.date ? [old.date, entry.date] : [entry.date])) }
    }),
  setConseils: (c) =>
    set((s) =>
      s.conseils?.semaine === c.semaine &&
      s.conseils.texte === c.texte &&
      JSON.stringify(s.conseils.exercices ?? []) === JSON.stringify(c.exercices ?? []) &&
      JSON.stringify(s.conseils.programme ?? []) === JSON.stringify(c.programme ?? []) &&
      JSON.stringify(s.conseils.macros ?? null) === JSON.stringify(c.macros ?? null)
        ? {}
        : { conseils: c },
    ),
  markConseilsSeen: () => set((s) => ({ conseilsVus: s.conseils?.semaine ?? null })),
  applyProgramChanges: (semaine, changes) => {
    const s = get()
    const prev = { routines: s.routines, customExercises: s.customExercises, programmeVu: s.programmeVu ?? {} }
    let routines = s.routines
    let custom = s.customExercises
    const vu = { ...(s.programmeVu ?? {}) }
    const applied: string[] = []
    const errors: string[] = []
    for (const c of changes) {
      const r = applyChange(c, routines, custom)
      if (!r.ok) {
        errors.push(r.error)
        continue
      }
      routines = r.routines
      custom = r.custom
      vu[`${semaine}#${changeKey(c)}`] = 'applique'
      applied.push(r.label)
    }
    if (applied.length) set({ routines, customExercises: custom, programmeVu: vu })
    return { applied, errors, undo: () => set(prev) }
  },
  setProgramChange: (semaine, c, state) =>
    set((s) => {
      const vu = { ...(s.programmeVu ?? {}) }
      const k = `${semaine}#${changeKey(c)}`
      if (state) vu[k] = state
      else delete vu[k]
      return { programmeVu: vu }
    }),
  deleteCardio: (id) =>
    set((s) => {
      const old = s.cardio.find((x) => x.id === id)
      if (!old) return {}
      return { cardio: s.cardio.filter((x) => x.id !== id), dirty: touchDays(s.dirty, old.date) }
    }),
  addAgentNote: (n) => {
    const id = uid('n')
    set((s) => ({ agentNotes: [...(s.agentNotes ?? []), { ...n, id, createdAt: Date.now() }] }))
    return id
  },
  updateAgentNote: (id, patch) =>
    set((s) => {
      // Note modifiée : elle repart à l'agent, l'ancienne réponse ne vaut plus.
      const agentResults = { ...(s.agentResults ?? {}) }
      const agentNotesVu = { ...(s.agentNotesVu ?? {}) }
      delete agentResults[id]
      delete agentNotesVu[id]
      return { agentNotes: (s.agentNotes ?? []).map((n) => (n.id === id ? { ...noError(n), ...patch } : n)), agentResults, agentNotesVu }
    }),
  deleteAgentNote: (id) =>
    set((s) => {
      const n = (s.agentNotes ?? []).find((x) => x.id === id)
      if (!n) return {}
      const agentResults = { ...(s.agentResults ?? {}) }
      const agentNotesVu = { ...(s.agentNotesVu ?? {}) }
      delete agentResults[id]
      delete agentNotesVu[id]
      return {
        agentNotes: (s.agentNotes ?? []).filter((x) => x.id !== id),
        agentResults,
        agentNotesVu,
        // Script v13 : retirée du sheet même si son envoi était en cours (le script ignore un id inconnu).
        agentNotesDel: n.sent || (s.sync.scriptVersion ?? 0) >= 13 ? [...(s.agentNotesDel ?? []), id] : s.agentNotesDel,
      }
    }),
  mirrorSessionDebrief: (sessionId) => {
    const s = get()
    const session = s.sessions.find((x) => x.id === sessionId)
    if (!session) return false
    const m = debriefMirrorOp(session, s.agentNotes ?? [], s.agentNotesVu ?? {}, todayISO(), s.agentResults ?? {}, s.sessions)
    if (m.op === 'add') get().addAgentNote({ date: session.date, kind: 'seance', sessionId, text: m.text, fromSessionNote: true })
    else if (m.op === 'update') get().updateAgentNote(m.id, { text: m.text })
    else if (m.op === 'delete') get().deleteAgentNote(m.id)
    return m.op !== 'none'
  },
  mirrorRecentDebriefs: (skip) => {
    const since = addDays(todayISO(), -6)
    let changed = false
    for (const x of get().sessions) if (!x.imported && x.date >= since && !skip?.(x.id) && get().mirrorSessionDebrief(x.id)) changed = true
    return changed
  },
  markAgentNoteSent: (id, key) => set((s) => ({ agentNotes: (s.agentNotes ?? []).map((n) => (n.id === id ? { ...noError(n), sent: key } : n)) })),
  markAgentNoteError: (id, error) =>
    set((s) => {
      const n = (s.agentNotes ?? []).find((x) => x.id === id)
      if (!n || (n.sendError ?? null) === error) return {}
      return { agentNotes: (s.agentNotes ?? []).map((x) => (x.id !== id ? x : error ? { ...x, sendError: error } : noError(x))) }
    }),
  clearAgentNotesDel: (ids) => set((s) => ({ agentNotesDel: (s.agentNotesDel ?? []).filter((x) => !ids.includes(x)) })),
  pruneAgentNotes: (today) => {
    const s = get()
    const since = addDays(today, -35)
    const old = (s.agentNotes ?? []).filter((n) => n.date < since && s.agentNotesVu?.[n.id])
    for (const n of old) get().deleteAgentNote(n.id)
    return old.map((n) => n.photo).filter((p): p is string => !!p)
  },
  setAgentResults: (list) =>
    set((s) => {
      const notes = new Map((s.agentNotes ?? []).map((n) => [n.id, n]))
      const next = { ...(s.agentResults ?? {}) }
      let changed = false
      for (const r of list) {
        // Seulement pour la version envoyée de la note (pas une note modifiée depuis, en attente).
        const n = notes.get(r.id)
        if (!n || n.sent !== noteKey(n) || JSON.stringify(next[r.id]) === JSON.stringify(r)) continue
        next[r.id] = r
        changed = true
      }
      return changed ? { agentResults: next } : {}
    }),
  decideAgentNote: (id, state, pick = {}) => {
    const s = get()
    const r = s.agentResults?.[id]
    const note = (s.agentNotes ?? []).find((n) => n.id === id)
    const undos: (() => void)[] = []
    let foods = 0
    if (state === 'applique' && r) {
      const date = note?.date ?? todayISO()
      const ids: string[] = []
      r.foods.forEach((f, i) => {
        if (!(pick.foods ? pick.foods[i] : !f.duplicate)) return
        ids.push(get().addEntry({ date: f.date ?? date, meal: f.meal ?? note?.meal ?? 'collation', foodId: null, name: f.name, grams: f.grams, portionLabel: 'estimé par l’agent', n: f.n }))
      })
      foods = ids.length
      if (ids.length) undos.push(() => ids.forEach((x) => get().deleteEntry(x)))
      // Séance du compte rendu (que la case « séance » soit cochée ou non) : sans séance ce jour-là, ses notes vont dans le ressenti.
      const found = r.session && note ? sessionForNote(note, get().sessions) : null
      const day = resultDay(r, !!found)
      if (day && pick.day !== false) {
        const prev = get().daylogs[date]
        const { patch } = dayPatch(day, prev)
        if (Object.keys(patch).length) {
          get().setDayLog(date, patch)
          undos.push(() =>
            set((cur) => {
              const daylogs = { ...cur.daylogs }
              if (prev) daylogs[date] = prev
              else delete daylogs[date]
              return { daylogs, dirty: touchDays(cur.dirty, date) }
            }),
          )
        }
      }
      const part = note ? sessionPart(r, note) : r.session
      const target = part && pick.session !== false ? found : null
      if (target && part) {
        get().updateSession(target.id, (x) => applySessionNotes(x, part, get().customExercises))
        undos.push(() => get().updateSession(target.id, () => target))
      }
      if (r.cardio && pick.cardio !== false) {
        const before = new Set(get().cardio.map((c) => c.id))
        get().saveCardio({ date, type: r.cardio.type, minutes: r.cardio.minutes, intensity: null, km: null, kcal: null })
        const added = get().cardio.find((c) => !before.has(c.id))
        if (added) undos.push(() => get().deleteCardio(added.id))
      }
    }
    set((cur) => ({ agentNotesVu: { ...(cur.agentNotesVu ?? {}), [id]: state } }))
    const undo = () => {
      undos.reverse().forEach((u) => u())
      set((cur) => {
        const agentNotesVu = { ...(cur.agentNotesVu ?? {}) }
        delete agentNotesVu[id]
        return { agentNotesVu }
      })
    }
    return { undo, foods }
  },
  decideAgentMacros: (semaine, state) => {
    const s = get()
    const m = s.conseils?.semaine === semaine ? s.conseils.macros : undefined
    const prev = { targets: s.targets, profile: s.profile, reviews: s.reviews, macrosVu: s.macrosVu ?? {} }
    const undo = () => set((cur) => ({ ...prev, dirty: cur.targets === prev.targets ? cur.dirty : touchDays(cur.dirty, todayISO()) }))
    const macrosVu = { ...(s.macrosVu ?? {}) }
    // Bilan du lundi de l'app : la semaine d'après celle que l'agent a analysée.
    const monday = addDays(semaine, 7)
    const reviews = { ...s.reviews }
    if (!state) {
      delete macrosVu[semaine]
      if (reviews[monday]?.source === 'agent') delete reviews[monday]
      set({ macrosVu, reviews })
      return { undo }
    }
    if (state === 'applique' && !m) return { undo: () => {} }
    macrosVu[semaine] = state
    const targets = state === 'applique' && m ? applyMacroProposal(s.targets, m) : s.targets
    if (!reviews[monday]) {
      const trend = weekTrend(s.weighins, semaine)
      reviews[monday] = { decision: state === 'applique' ? 'applied' : 'kept', deltaKcal: targets.base.kcal - s.targets.base.kcal, ...trend, at: Date.now(), source: 'agent' }
    }
    set({
      macrosVu,
      reviews,
      ...(targets !== s.targets ? { targets, dirty: touchDays(s.dirty, todayISO()) } : {}),
      ...(state === 'applique' && m?.phase && m.phase !== s.profile.goal ? { profile: { ...s.profile, goal: m.phase } } : {}),
    })
    return { undo }
  },
  decideReview: (monday, decision, next) => {
    const s = get()
    const prev = { review: s.reviews[monday], targets: s.targets }
    const apply = decision.decision === 'applied' && !!next
    set({
      reviews: { ...s.reviews, [monday]: { ...decision, at: Date.now() } },
      // Le jour même repart vers le sheet avec ses nouveaux objectifs.
      ...(apply && next ? { targets: next, dirty: touchDays(s.dirty, todayISO()) } : {}),
    })
    const undo = () =>
      set((cur) => {
        const reviews = { ...cur.reviews }
        if (prev.review) reviews[monday] = prev.review
        else delete reviews[monday]
        return apply ? { reviews, targets: prev.targets, dirty: touchDays(cur.dirty, todayISO()) } : { reviews }
      })
    return { undo }
  },
  saveCheckIn: (c) =>
    set((s) => {
      const exists = s.checkins.some((x) => x.id === c.id)
      const checkins = (exists ? s.checkins.map((x) => (x.id === c.id ? c : x)) : [...s.checkins, c]).sort((a, b) =>
        a.date.localeCompare(b.date),
      )
      return { checkins, dirty: { ...s.dirty, checkins: bump(s.dirty.checkins, c.id) } }
    }),
  markPhotoSent: (checkinId, slot, photoId) =>
    set((s) => ({ checkins: s.checkins.map((c) => (c.id === checkinId ? { ...c, envoye: { ...(c.envoye ?? {}), [slot]: photoId } } : c)) })),
  deleteCheckIn: (id) =>
    set((s) => ({ checkins: s.checkins.filter((c) => c.id !== id), dirty: { ...s.dirty, checkins: bump(s.dirty.checkins, id) } })),

  setSync: (patch) => set((s) => ({ sync: { ...s.sync, ...patch } })),
  clearDirty: (snap) =>
    set((s) => {
      const strip = (cur: Record<string, number>, sent: Record<string, number>) => {
        const out: Record<string, number> = {}
        for (const [k, v] of Object.entries(cur)) if (sent[k] !== v) out[k] = v
        return out
      }
      return {
        dirty: {
          days: strip(s.dirty.days, snap.days),
          sessions: strip(s.dirty.sessions, snap.sessions),
          checkins: strip(s.dirty.checkins, snap.checkins),
        },
      }
    }),

  importData: (raw) => set(() => ({ ...migrate(raw) })),
  resetAll: async () => {
    await clearData()
    set(() => ({ ...defaultData() }))
  },
}))

function templates(): Routine[] {
  const now = Date.now()
  return TEMPLATE_ROUTINES.map((t, i) => ({
    id: uid('r'),
    name: t.name,
    createdAt: now + i,
    updatedAt: now + i,
    items: t.items.map(([exerciseId, sets, reps, restSec]) => ({ uid: uid('i'), exerciseId, sets, reps, restSec, superset: null })),
  }))
}

// --- Chargement / sauvegarde automatique ---

let saveTimer: ReturnType<typeof setTimeout> | null = null
let lastSaved: AppData | null = null
let saving: Promise<void> = Promise.resolve()

function flush(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const data = pickData(useStore.getState())
  const changed = DATA_KEYS.filter((k) => lastSaved?.[k] !== data[k])
  if (!changed.length) return saving
  // Pendant une séance, une série validée ne touche que `active` et `restTimer` : on n'écrit qu'eux.
  const hotOnly = isHotOnly(changed, lastSaved != null)
  lastSaved = data
  saving = saveData(data, hotOnly).catch(() => {
    // Écriture ratée : la prochaine réécrit tout.
    lastSaved = null
  })
  return saving
}

/** Écrit tout de suite ce qui a changé et attend la fin de l'écriture (avant que l'app se recharge). */
export async function flushNow(): Promise<void> {
  await flush()
}

export async function hydrate(): Promise<void> {
  const raw = await loadData()
  if (raw) useStore.setState({ ...migrate(raw) })
  lastSaved = pickData(useStore.getState())
  useStore.setState({ hydrated: true })
  useStore.subscribe(() => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, 250)
  })
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush()
  }
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', flush)
  void requestPersistence()
}

export function exportJSON(): string {
  return JSON.stringify({ app: 'forge', exportedAt: new Date().toISOString(), data: pickData(useStore.getState()) }, null, 1)
}

export function parseImport(text: string): AppData {
  const parsed = JSON.parse(text)
  const data = parsed?.app === 'forge' ? parsed.data : parsed
  if (!data || typeof data !== 'object' || !('sessions' in data || 'entries' in data)) {
    throw new Error('Fichier non reconnu')
  }
  return migrate(data)
}
