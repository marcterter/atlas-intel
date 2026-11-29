import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analysedWeekStart, buildContexte, exerciseAdviceFor, parseConseils, recentNotes } from '../src/lib/agent.ts'
import { applySessionNotes } from '../src/lib/agentNotes.ts'
import { fiberReference } from '../src/lib/nutrition.ts'
import { addDays } from '../src/lib/date.ts'
import { buildSession } from '../src/lib/sync.ts'
import { defaultData, type State } from '../src/store/store.ts'
import type { AgentNote, CheckIn, DayLog, Exercise, Session, SessionExercise, SetEntry } from '../src/lib/types.ts'

test('agent IA : conseils renvoyés par le script, nettoyés', () => {
  assert.equal(parseConseils(null), null)
  assert.equal(parseConseils({ semaine: '2026-11-23', texte: '   ' }), null)
  assert.equal(parseConseils({ semaine: 'lundi', texte: 'Salut' }), null)
  // Ancien script : pas encore de conseils par exercice.
  assert.deepEqual(parseConseils({ semaine: '2026-11-23', date: '2026-11-23T07:02', texte: '## Diète\n- OK' }), {
    semaine: '2026-11-23',
    date: '2026-11-23T07:02',
    texte: '## Diète\n- OK',
    exercices: [],
  })
  const c = parseConseils({
    semaine: '2026-11-23',
    texte: 'x',
    exercices: [{ nom: ' Leg press ', conseil: ' Monte à 190 kg. ' }, { nom: '', conseil: 'ignoré' }, null, { nom: 'Squat' }],
  })
  assert.deepEqual(c?.exercices, [{ nom: 'Leg press', conseil: 'Monte à 190 kg.' }])
})

test('agent IA : conseil par exercice, retrouvé par son nom', () => {
  const c = parseConseils({
    semaine: '2026-11-23',
    texte: 'x',
    exercices: [
      { nom: 'Developpe couche smith', conseil: 'Passe à 57,5 kg sur la 1re série.' },
      { nom: 'Leg press', conseil: 'Garde 180 kg, vise 12 reps.' },
    ],
  })
  // Sans accents ni casse, et même sans « à la ».
  assert.equal(exerciseAdviceFor(c, 'Développé couché à la smith', '2026-11-24'), 'Passe à 57,5 kg sur la 1re série.')
  assert.equal(exerciseAdviceFor(c, 'LEG PRESS', '2026-11-24'), 'Garde 180 kg, vise 12 reps.')
  assert.equal(exerciseAdviceFor(c, 'Leg curl', '2026-11-24'), null)
  // Valable deux semaines après le bilan, pas au-delà.
  assert.equal(exerciseAdviceFor(c, 'Leg press', '2026-12-07'), 'Garde 180 kg, vise 12 reps.')
  assert.equal(exerciseAdviceFor(c, 'Leg press', '2026-12-08'), null)
  assert.equal(exerciseAdviceFor(null, 'Leg press', '2026-11-24'), null)
})

const custom: Exercise[] = [
  { id: 'x-dc', name: 'Développé couché à la smith', muscle: 'pectoraux', equipment: 'smith', kind: 'weight', custom: true },
  { id: 'x-marteau', name: 'Curl marteau', muscle: 'biceps', equipment: 'halteres', kind: 'weight', custom: true },
]
const set = (weight: number, reps: number, done = true): SetEntry => ({ id: `${weight}-${reps}-${done}`, type: 'normal', weight, reps, seconds: null, km: null, kcal: null, done })
const ex = (uid: string, exerciseId: string, sets: SetEntry[], extra: Partial<SessionExercise> = {}): SessionExercise => ({ uid, exerciseId, sets, restSec: 120, superset: null, ...extra })
const session = (id: string, date: string, name: string, exercises: SessionExercise[], extra: Partial<Session> = {}): Session => ({
  id,
  routineId: null,
  name,
  date,
  startedAt: new Date(`${date}T18:00:00`).getTime(),
  endedAt: null,
  exercises,
  ...extra,
})
const log = (date: string, note: string): DayLog => ({ date, sleepH: 5, sleepQ: 4, energy: 3, motivation: 5, satiety: null, digestion: null, waterL: null, note, at: 1 })

test('agent IA : tes notes (séance, exercice, ressenti, bilan), de la plus récente à la plus ancienne', () => {
  const sessions = [
    session('a', '2026-11-23', 'Upper A', [ex('u1', 'x-dc', [set(55, 10), set(52.5, 9), set(50, 8, false)], { note: '  Épaule droite   qui tire ' }), ex('u2', 'x-marteau', [set(14, 10)], { note: '' })], {
      note: 'Grosse fatigue, mal dormi',
    }),
    session('b', '2026-11-27', 'Lower B', [
      ex('u3', 'x-marteau', [set(14, 10)], { note: 'Pupitre pris', pour: { coachDay: 'JEUDI', date: '2026-11-26', session: 'Upper B', target: 'Curl pupitre', targetId: 'x' } }),
    ]),
    // Historique repris du sheet du coach : ce ne sont pas tes notes.
    session('c', '2026-11-20', 'Upper B', [ex('u4', 'x-dc', [], { note: 'Repris du sheet du coach' })], { imported: true, note: 'Repris du sheet du coach' }),
    // Plus de 4 semaines : trop ancien.
    session('d', '2026-10-01', 'Upper A', [], { note: 'vieille note' }),
  ]
  const daylogs = { '2026-11-25': log('2026-11-25', 'Resto japonais'), '2026-11-26': log('2026-11-26', '   ') }
  const checkins: CheckIn[] = [{ id: 'k', date: '2026-11-28', measures: {}, photos: {}, ratings: {}, note: 'Semaine dure au boulot', at: 1 }]
  assert.deepEqual(recentNotes({ sessions, daylogs, checkins, customExercises: custom }, '2026-11-29'), [
    { date: '2026-11-28', ou: 'Bilan', texte: 'Semaine dure au boulot' },
    { date: '2026-11-27', ou: 'Curl marteau · Lower B (rattrapage Upper B)', texte: 'Pupitre pris', series: '14 × 10', remplace: 'Curl pupitre' },
    { date: '2026-11-25', ou: 'Ressenti du jour', texte: 'Resto japonais' },
    { date: '2026-11-23', ou: 'Séance Upper A', texte: 'Grosse fatigue, mal dormi' },
    { date: '2026-11-23', ou: 'Développé couché à la smith · Upper A', texte: 'Épaule droite qui tire', series: '55 × 10, 52,5 × 9' },
  ])

  // Bornées : une note très longue est coupée (moins avant la semaine analysée), et le tout tient dans une cellule du sheet.
  const many = Object.fromEntries(Array.from({ length: 28 }, (_, i) => addDays('2026-11-29', -i)).map((d) => [d, log(d, 'a'.repeat(1000))]))
  const capped = recentNotes({ sessions: [], daylogs: many, checkins: [], customExercises: [] }, '2026-11-29')
  assert.equal(capped.length, 28)
  assert.equal(capped[0].date, '2026-11-29')
  assert.equal(capped[0].texte.length, 400)
  assert.equal(capped.find((n) => n.date === '2026-11-02')?.texte.length, 160)
  assert.ok(JSON.stringify(capped).length < 32000)
})

test('agent IA : le contexte envoyé au sheet contient tes notes et ton objectif fibres', () => {
  const base = { kcal: 2640, protein: 180, carbs: 330, fat: 66 }
  const ctx = buildContexte(
    {
      profile: { name: 'M', sex: 'H', birthYear: 1990, heightCm: 180, goal: 'maintien', activity: 'modere', projet: '  Prise de masse   propre, date à décider ' } as never,
      targets: { base, rest: null, steps: 15000, fiber: 35 },
      routines: [],
      customExercises: custom,
      weighins: [],
      sessions: [session('a', '2026-11-23', 'Upper A', [], { note: 'RAS' })],
      daylogs: {},
      checkins: [],
      reviews: {},
    },
    '2026-11-24',
  )
  assert.equal(ctx.objectifs.fibres, 35)
  assert.equal(ctx.projet, 'Prise de masse propre, date à décider')
  assert.deepEqual(ctx.notes, [{ date: '2026-11-23', ou: 'Séance Upper A', texte: 'RAS' }])
  assert.deepEqual(ctx.decisionsMacros, [])
})

test('agent IA : il sait ce que tu as fait de ses macros et de celles du bilan de l’app', () => {
  const ctx = buildContexte(
    {
      profile: { name: 'M', sex: 'H', birthYear: 1990, heightCm: 180, goal: 'maintien', activity: 'modere' } as never,
      targets: { base: { kcal: 2640, protein: 180, carbs: 330, fat: 66 }, rest: null, steps: 15000, fiber: 35 },
      routines: [],
      customExercises: custom,
      weighins: [],
      sessions: [],
      daylogs: {},
      checkins: [],
      reviews: {
        '2026-11-30': { decision: 'applied', deltaKcal: 150, avg: 78, deltaKg: 0.1, at: 1, source: 'agent' }, // tranché via l'agent : déjà compté
        '2026-11-23': { decision: 'applied', deltaKcal: -100, avg: 78, deltaKg: 0.4, at: 1 },
        '2026-11-16': { decision: 'seen', deltaKcal: 0, avg: 78, deltaKg: 0, at: 1 },
        '2026-09-07': { decision: 'kept', deltaKcal: 100, avg: 80, deltaKg: -1, at: 1 }, // trop vieux
      },
      macrosVu: { '2026-11-23': 'applique', '2026-11-16': 'garde' },
    },
    '2026-12-01',
  )
  assert.deepEqual(ctx.decisionsMacros, [
    { semaine: '2026-11-23', par: 'agent', etat: 'appliquées' },
    { semaine: '2026-11-16', par: 'agent', etat: 'gardé les siennes' },
    { semaine: '2026-11-16', par: 'bilan de l’app', etat: 'appliquées', ecartKcal: -100 },
    { semaine: '2026-11-09', par: 'bilan de l’app', etat: 'vu (rien à changer)', ecartKcal: 0 },
  ])
})

const lorem = (n: number, tag: string) =>
  `${tag} ${'je sens que la charge monte bien mais la dernière série était dure, RIR zéro, et le coude gauche tire un peu en fin de mouvement '.repeat(20)}`.slice(0, n).trim()

/** Quatre semaines bien remplies : 4 séances par semaine, comptes rendus dictés appliqués, ressentis, photos de repas. */
function heavyMonth(today: string) {
  const exos: Exercise[] = ['Développé couché à la smith', 'Rowing barre', 'Curl marteau', 'Élévations latérales', 'Leg press', 'Leg curl assis', 'Squat hack', 'Mollets debout'].map(
    (name, i): Exercise => ({ id: `h${i}`, name, muscle: 'pectoraux', equipment: 'machine', kind: 'weight', custom: true }),
  )
  const names = ['Upper A', 'Lower A', 'Upper B', 'Lower B']
  const sessions: Session[] = []
  const agentNotes: AgentNote[] = []
  const agentNotesVu: Record<string, 'applique'> = {}
  const daylogs: Record<string, DayLog> = {}
  for (let w = 4; w >= 1; w--) {
    const monday = addDays(today, -7 * w)
    for (const [k, off] of [0, 1, 3, 5].entries()) {
      const date = addDays(monday, off)
      const id = `s-${date}`
      const warm: SetEntry = { ...set(20, 15), type: 'echauffement' }
      const exercises = [0, 1, 2, 3].map((j) => ex(`${id}-${j}`, `h${(k % 2) * 4 + j}`, [warm, set(55, 10), set(52.5, 9), set(50, 8)], { note: j < 2 ? lorem(90, `[EX ${date} ${j}]`) : '' }))
      const s = session(id, date, names[k], exercises, { note: lorem(140, `[SN ${date}]`) })
      // Compte rendu dicté après la séance, puis la réponse de l'agent de nuit appliquée.
      agentNotes.push({ id: `n-${date}`, date, kind: 'seance', sessionId: id, text: lorem(1100, `[DICT ${date}]`), createdAt: 1 })
      agentNotesVu[`n-${date}`] = 'applique'
      const night = { note: lorem(380, `[AG ${date}]`), exercises: [{ name: exos[(k % 2) * 4].name, note: lorem(180, `[AGX ${date}]`) }, { name: exos[(k % 2) * 4 + 2].name, note: lorem(160, `[AGX2 ${date}]`) }] }
      sessions.push(applySessionNotes(s, night, exos))
    }
    for (let d = 0; d < 7; d++) {
      const date = addDays(monday, d)
      daylogs[date] = log(date, lorem(110, `[DAY ${date}]`))
      if (d % 2 === 0) agentNotes.push({ id: `j-${date}`, date, kind: 'journee', text: lorem(700, `[JDICT ${date}]`), createdAt: 1 })
      agentNotes.push({ id: `r-${date}`, date, kind: 'repas', meal: 'diner', text: lorem(70, `[MEAL ${date}]`), photo: 'p', createdAt: 1 })
    }
  }
  return { sessions, agentNotes, agentNotesVu, daylogs, checkins: [] as CheckIn[], customExercises: exos }
}

test('agent IA : lundi de la semaine analysée, le même le dimanche soir et le lundi matin', () => {
  assert.equal(analysedWeekStart('2026-11-29'), '2026-11-23')
  assert.equal(analysedWeekStart('2026-11-30'), '2026-11-23')
  assert.equal(analysedWeekStart('2026-12-02'), '2026-11-23')
  assert.equal(analysedWeekStart('2026-11-28'), '2026-11-16')
})

test('agent IA : semaine analysée en entier, les semaines d’avant en bref', () => {
  const today = '2026-11-30'
  const m = heavyMonth(today)
  const notes = recentNotes(m, today)
  const inWeek = (d: string) => d >= '2026-11-23' && d <= '2026-11-29'
  // Les 4 comptes rendus dictés de la semaine, en entier.
  const debriefs = m.agentNotes.filter((n) => n.kind === 'seance' && inWeek(n.date))
  assert.equal(debriefs.length, 4)
  for (const d of debriefs) {
    assert.ok(d.text.length > 1000)
    assert.ok(notes.some((n) => n.date === d.date && n.ou.startsWith('Compte rendu de séance ') && n.texte === d.text), d.date)
  }
  // Toutes les notes d'exercice de la semaine, en entier, avec les séries de travail.
  const exNotes = m.sessions
    .filter((s) => inWeek(s.date))
    .flatMap((s) => s.exercises.filter((e) => e.note).map((e) => ({ date: s.date, ou: `${m.customExercises.find((x) => x.id === e.exerciseId)!.name} · ${s.name}`, texte: e.note! })))
  assert.equal(exNotes.length, 12)
  for (const e of exNotes) assert.ok(notes.some((n) => n.date === e.date && n.ou === e.ou && n.texte === e.texte && n.series === '55 × 10, 52,5 × 9, 50 × 8'), e.ou)
  // Chaque jour de la semaine a au moins une note, et le fil des semaines d'avant arrive encore.
  for (let i = 0; i < 7; i++) assert.ok(notes.some((n) => n.date === addDays('2026-11-23', i)), addDays('2026-11-23', i))
  const older = notes.filter((n) => n.date < '2026-11-23')
  assert.ok(older.length > 0)
  assert.ok(older.every((n) => n.texte.length <= 160 && !n.ou.startsWith('Repas en photo')))
  // La semaine analysée d'abord, puis les semaines d'avant : toujours du plus récent au plus ancien.
  assert.deepEqual(
    notes.map((n) => n.date),
    [...notes.map((n) => n.date)].sort().reverse(),
  )
  assert.ok(JSON.stringify(notes).length < 32000)
})

test('agent IA : séries de travail seulement, échec et dégressive notés ; l’exercice du programme remplacé', () => {
  const more: Exercise[] = [...custom, { id: 'x-pupitre', name: 'Curl pupitre', muscle: 'biceps', equipment: 'machine', kind: 'weight', custom: true }]
  const sessions = [
    session('a', '2026-11-24', 'Upper A', [
      ex('u1', 'x-dc', [{ ...set(20, 15), type: 'echauffement' }, { ...set(55, 10), type: 'echec' }], { note: 'Dernière à l’échec' }),
      ex('u2', 'x-marteau', [set(14, 10), { ...set(10, 12), type: 'degressive' }], { note: 'Pupitre pris', replacedFrom: 'x-pupitre' }),
      // Rattrapage du même exercice : rien à remplacer.
      ex('u3', 'x-marteau', [set(14, 10)], { note: 'Pour jeudi', pour: { coachDay: 'JEUDI', date: '2026-11-26', session: 'Upper B', target: 'curl  Marteau', targetId: 'x' } }),
    ]),
  ]
  assert.deepEqual(recentNotes({ sessions, daylogs: {}, checkins: [], customExercises: more }, '2026-11-29'), [
    { date: '2026-11-24', ou: 'Développé couché à la smith · Upper A', texte: 'Dernière à l’échec', series: '55 × 10 (échec)' },
    { date: '2026-11-24', ou: 'Curl marteau · Upper A', texte: 'Pupitre pris', series: '14 × 10, 10 × 12 (dégressive)', remplace: 'Curl pupitre' },
    { date: '2026-11-24', ou: 'Curl marteau · Upper A (rattrapage Upper B)', texte: 'Pour jeudi', series: '14 × 10' },
  ])
  // Le sheet garde toutes les séries faites, échauffement marqué.
  const sent = buildSession({ ...defaultData(), customExercises: more, sessions } as unknown as State, sessions[0])
  assert.deepEqual(
    sent.exercices.map((e) => e.resume),
    ['É 20 × 15, 55 × 10 (échec)', '14 × 10, 10 × 12 (dégressive)', '14 × 10'],
  )
  assert.equal(sent.exercices[0].perf, '55kg x 10')
})

test('agent IA : comptes rendus dictés — appliqués marqués, copie de la note de séance écartée, séance retrouvée', () => {
  const sessions = [session('s1', '2026-11-24', 'Upper A', []), session('s2', '2026-11-26', 'Lower B', [])]
  const agentNotes: AgentNote[] = [
    { id: 'n1', date: '2026-11-24', kind: 'seance', sessionId: 's1', text: 'Épaule qui tire', createdAt: 1 },
    { id: 'n2', date: '2026-11-24', kind: 'seance', sessionId: 's1', text: 'Copie de la note de séance', fromSessionNote: true, createdAt: 2 },
    { id: 'n3', date: '2026-11-25', kind: 'journee', text: 'En attente', createdAt: 3 },
    { id: 'n4', date: '2026-11-25', kind: 'journee', text: 'Ignoré', createdAt: 4 },
    { id: 'n5', date: '2026-11-25', kind: 'journee', text: 'Journée appliquée', createdAt: 5 },
    { id: 'n6', date: '2026-11-26', kind: 'seance', text: 'Sans séance choisie', createdAt: 6 },
    { id: 'n7', date: '2026-11-26', kind: 'repas', meal: 'diner', text: 'Pizza', photo: 'p', createdAt: 7 },
  ]
  const agentNotesVu = { n1: 'applique', n2: 'applique', n4: 'ignore', n5: 'applique', n7: 'applique' } as const
  assert.deepEqual(recentNotes({ sessions, daylogs: {}, checkins: [], customExercises: custom, agentNotes, agentNotesVu }, '2026-11-29'), [
    { date: '2026-11-26', ou: 'Compte rendu de séance Lower B', texte: 'Sans séance choisie' },
    { date: '2026-11-26', ou: 'Repas en photo (dîner)', texte: 'Pizza' },
    { date: '2026-11-25', ou: 'Compte rendu de la journée', texte: 'En attente' },
    { date: '2026-11-25', ou: 'Compte rendu de la journée', texte: 'Ignoré' },
    { date: '2026-11-25', ou: 'Compte rendu de la journée', texte: 'Journée appliquée', dicte: 'appliqué' },
    { date: '2026-11-24', ou: 'Compte rendu de séance Upper A', texte: 'Épaule qui tire', dicte: 'appliqué' },
  ])
})

test('agent IA : plafonds par sorte de note, selon la semaine', () => {
  const sessions = [
    session('a', '2026-11-24', 'Upper A', [ex('u1', 'x-dc', [set(55, 10)], { note: 'e'.repeat(800) })], { note: 's'.repeat(1200) }),
    session('b', '2026-11-10', 'Upper A', [], { note: 'v'.repeat(1200) }),
  ]
  const checkins: CheckIn[] = [{ id: 'k', date: '2026-11-28', measures: {}, photos: {}, ratings: {}, note: 'b'.repeat(900), at: 1 }]
  const daylogs = { '2026-11-25': log('2026-11-25', 'j'.repeat(900)) }
  const agentNotes: AgentNote[] = [
    { id: 'd', date: '2026-11-26', kind: 'journee', text: 'd'.repeat(2000), createdAt: 1 },
    { id: 'r', date: '2026-11-26', kind: 'repas', meal: 'diner', text: 'r'.repeat(500), createdAt: 2 },
    { id: 'r-old', date: '2026-11-12', kind: 'repas', meal: 'diner', text: 'Ancienne photo', createdAt: 3 },
  ]
  const notes = recentNotes({ sessions, daylogs, checkins, customExercises: custom, agentNotes }, '2026-11-30')
  const len = (ou: string, date: string) => notes.find((n) => n.ou === ou && n.date === date)?.texte.length
  // La note de séance de la semaine analysée (son compte rendu écrit) arrive en entier.
  assert.equal(len('Séance Upper A', '2026-11-24'), 1200)
  assert.equal(len('Développé couché à la smith · Upper A', '2026-11-24'), 500)
  assert.equal(len('Ressenti du jour', '2026-11-25'), 400)
  assert.equal(len('Bilan', '2026-11-28'), 600)
  assert.equal(len('Compte rendu de la journée', '2026-11-26'), 1500)
  assert.equal(len('Repas en photo (dîner)', '2026-11-26'), 200)
  // Avant la semaine analysée : 160 caractères, et plus de légendes de repas.
  assert.equal(len('Séance Upper A', '2026-11-10'), 160)
  assert.ok(notes.find((n) => n.date === '2026-11-10')!.texte.endsWith('…'))
  assert.equal(len('Repas en photo (dîner)', '2026-11-12'), undefined)
})

test('agent IA : le contexte tient toujours dans une cellule du sheet', () => {
  const today = '2026-11-30'
  const agentNotes: AgentNote[] = Array.from({ length: 200 }, (_, i) => ({ id: `n${i}`, date: addDays(today, -(i % 28)), kind: i % 2 ? 'journee' : 'seance', text: lorem(4000, `[${i}]`).padEnd(4000, ' x'), createdAt: i }))
  const ctx = buildContexte({ ...defaultData(), customExercises: custom, agentNotes }, today)
  assert.ok(ctx.notes.length > 10)
  assert.ok(JSON.stringify(ctx).length < 45000)
  // Un programme énorme : les notes les plus anciennes s'en vont jusqu'à ce que le contexte tienne.
  const item = (i: number) => ({ uid: `i${i}`, exerciseId: 'x-dc', sets: 4, reps: '8-10', restSec: 120, superset: null, rir: '1' })
  const routines = Array.from({ length: 20 }, (_, r) => ({ id: `r${r}`, name: `Séance ${r}`, items: Array.from({ length: 15 }, (_, i) => item(i)), createdAt: 1, updatedAt: 1 }))
  const big = buildContexte({ ...defaultData(), customExercises: custom, agentNotes, routines }, today)
  const full = recentNotes({ ...defaultData(), customExercises: custom, agentNotes }, today)
  assert.ok(JSON.stringify({ ...big, notes: full }).length > 45000)
  assert.ok(JSON.stringify(big).length <= 45000)
  assert.ok(big.notes.length > 0 && big.notes.length < full.length)
  assert.deepEqual(big.notes, full.slice(0, big.notes.length))
})

test('objectif fibres : repère 14 g pour 1 000 kcal, jamais sous 30 g', () => {
  assert.equal(fiberReference(2640), 37)
  assert.equal(fiberReference(2100), 30)
  assert.equal(fiberReference(1500), 30)
})

test('agent IA : semaine très remplie, aucune note de la semaine analysée ne disparaît, et le fil d’avant reste', () => {
  // 5 séances (compte rendu de ~1 000 caractères, 4 notes d'exercice de ~330), un compte rendu dicté de
  // ~1 000 caractères chaque jour, le ressenti et 2 photos de repas par jour ; plus 3 semaines d'avant.
  const today = '2026-11-30'
  const sessions: Session[] = []
  const agentNotes: AgentNote[] = []
  const daylogs: Record<string, DayLog> = {}
  for (let i = 0; i < 28; i++) {
    const date = addDays('2026-11-29', -i)
    const week = date >= '2026-11-23'
    if (!week || i % 7 < 5) {
      const exos = [0, 1, 2, 3].map((j) => ex(`${date}-${j}`, j % 2 ? 'x-marteau' : 'x-dc', [set(55, 10), set(52.5, 9)], { note: lorem(330, `[EX ${date} ${j}]`) }))
      sessions.push(session(`s-${date}`, date, 'Upper A', exos, { note: lorem(1000, `[SN ${date}]`) }))
    }
    agentNotes.push({ id: `j-${date}`, date, kind: 'journee', text: lorem(1000, `[JDICT ${date}]`), createdAt: 1 })
    for (const meal of ['dejeuner', 'diner'] as const) agentNotes.push({ id: `r-${date}-${meal}`, date, kind: 'repas', meal, text: lorem(150, `[MEAL ${date}]`), photo: 'p', createdAt: 1 })
    daylogs[date] = log(date, lorem(300, `[DAY ${date}]`))
  }
  const m = { sessions, agentNotes, daylogs, checkins: [] as CheckIn[], customExercises: custom }
  const notes = recentNotes(m, today)
  const tag = (t: string) => t.split(' ')[0] + ' ' + t.split(' ')[1]
  // Chaque note de la semaine analysée est là, en entier ou en bref (« … ») ; le compte rendu du lundi 23 aussi.
  const weekTags = [
    ...sessions.filter((s) => s.date >= '2026-11-23').flatMap((s) => [s.note!, ...s.exercises.map((e) => e.note!)]),
    ...agentNotes.filter((n) => n.date >= '2026-11-23').map((n) => n.text),
    ...Object.values(daylogs).filter((d) => d.date >= '2026-11-23').map((d) => d.note),
  ].map(tag)
  for (const t of weekTags) assert.ok(notes.some((n) => n.texte.startsWith(t)), t)
  assert.ok(notes.some((n) => n.date === '2026-11-23' && n.ou === 'Compte rendu de la journée'))
  // Le fil des semaines d'avant arrive encore (une note qui revient d'une semaine à l'autre).
  assert.ok(notes.filter((n) => n.date < '2026-11-23').length > 0)
  assert.deepEqual(notes.map((n) => n.date), [...notes.map((n) => n.date)].sort().reverse())
  assert.ok(JSON.stringify(notes).length < 32000)
  // Et le contexte complet tient toujours dans la cellule du sheet.
  const ctx = buildContexte({ ...defaultData(), ...m }, today)
  assert.ok(JSON.stringify(ctx).length <= 45000, String(JSON.stringify(ctx).length))
})
