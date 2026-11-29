import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applySessionNotes, appendNote, dayPatch, matchSessionExercise, noteKey, notesToSend, parseNoteResult, sessionForNote } from '../src/lib/agentNotes.ts'
import { recentNotes } from '../src/lib/agent.ts'
import { defaultData, useStore } from '../src/store/store.ts'
import type { AgentNote, DayLog, Exercise, Session } from '../src/lib/types.ts'

const at = (d: string, h = 18) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`).getTime()
const custom: Exercise[] = [
  { id: 'c1', name: 'Développé couché à la smith', muscle: 'pectoraux', equipment: 'smith', kind: 'weight', custom: true },
  { id: 'c2', name: 'Curl pupitre unilatéral avec haltères', muscle: 'biceps', equipment: 'halteres', kind: 'weight', custom: true },
]
const set = (id: string) => ({ id, type: 'normal' as const, weight: 50, reps: 8, seconds: null, km: null, kcal: null, done: true })
const session = (id: string, date: string, h = 18): Session => ({
  id,
  routineId: 'r1',
  name: 'Upper A',
  date,
  startedAt: at(date, h),
  endedAt: at(date, h) + 3600e3,
  note: 'Bonne séance',
  exercises: [
    { uid: `${id}-a`, exerciseId: 'c1', restSec: 120, superset: null, sets: [set(`${id}-1`)] },
    { uid: `${id}-b`, exerciseId: 'c2', restSec: 90, superset: null, sets: [set(`${id}-2`)], note: 'Coude ok' },
  ],
})

test('réponse de l’agent : clés du sheet → app, bornes, kcal recalculées, alcool gardé, doublons', () => {
  const r = parseNoteResult('n1', '2026-11-30T03:20:00Z', {
    resume: '  Environ 1 000 kcal.  ',
    aliments: [
      { nom: 'Pâtes cuites', grammes: '350', kcal: 525, proteines: 18, glucides: '105,0', lipides: 3, fibres: 6, repas: 'diner' },
      { nom: 'Bolognaise', grammes: 200, kcal: 9000, proteines: 16, glucides: 12, lipides: 14 },
      { nom: 'Vin rouge', grammes: 250, kcal: 215, proteines: 0, glucides: 2, lipides: 0, doublon: true, date: '2026-11-29' },
      { nom: 'Sans grammes', proteines: 1, glucides: 1, lipides: 1 },
      { nom: 'Repas inconnu', grammes: 10, proteines: 1, glucides: 1, lipides: 1, repas: 'gouter' },
    ],
    jour: { sommeil: '6,5', qualiteSommeil: 12, energie: 3.6, eau: 1.3, note: 'Crevé' },
    seance: { note: 'Épaule qui tire', exercices: [{ nom: 'Développé couché', note: 'Douleur épaule à 55 kg' }, { nom: '', note: 'x' }] },
    cardio: { type: '', minutes: 32.4 },
  })
  assert.ok(r)
  assert.equal(r.summary, 'Environ 1 000 kcal.')
  assert.deepEqual(
    r.foods.map((f) => [f.name, f.grams, f.n.kcal, f.meal ?? null, f.date ?? null, !!f.duplicate]),
    [
      ['Pâtes cuites', 350, 525, 'diner', null, false],
      ['Bolognaise', 200, 238, null, null, false],
      ['Vin rouge', 250, 215, null, '2026-11-29', true],
      ['Repas inconnu', 10, 17, null, null, false],
    ],
  )
  assert.deepEqual(r.day, { sleepH: 6.5, energy: 4, waterL: 1.25, note: 'Crevé' })
  assert.deepEqual(r.session, { note: 'Épaule qui tire', exercises: [{ name: 'Développé couché', note: 'Douleur épaule à 55 kg' }] })
  assert.deepEqual(r.cardio, { type: 'Cardio', minutes: 32 })
  assert.equal(parseNoteResult('x', '', 'pas du json'), null)
  assert.equal(parseNoteResult('x', '', { resume: '' }), null, 'rien d’utilisable')
  assert.equal(parseNoteResult('x', '', JSON.stringify({ resume: 'Lu.' }))?.summary, 'Lu.', 'texte JSON relu du sheet')
})

test('ressenti : seulement les cases vides ; la note vient à la suite de la tienne', () => {
  const cur: DayLog = { date: '2026-11-29', sleepH: 7, sleepQ: null, energy: null, motivation: 8, satiety: null, digestion: null, waterL: null, note: 'Resto le soir', at: 1 }
  const { patch, labels } = dayPatch({ sleepH: 6, energy: 4, motivation: 3, waterL: 1.5, note: 'Crevé' }, cur)
  assert.deepEqual(patch, { energy: 4, waterL: 1.5, note: 'Resto le soir · Crevé' })
  assert.deepEqual(labels, ['Énergie 4/10', 'Eau 1,5 L', 'Note : « Crevé »'])
  assert.deepEqual(dayPatch({ note: 'Resto' }, { ...cur, note: 'Resto le soir' }).patch, {}, 'déjà écrit : rien')
  assert.equal(dayPatch(undefined, cur).labels.length, 0)
})

test('notes de séance : sur l’exercice nommé (ou le plus proche), le reste dans la note de séance', () => {
  const s = session('s1', '2026-11-30')
  assert.equal(matchSessionExercise(s, 'Développé couché à la smith', custom), 's1-a')
  assert.equal(matchSessionExercise(s, 'développé couché smith', custom), 's1-a')
  assert.equal(matchSessionExercise(s, 'Curl pupitre', custom), 's1-b')
  assert.equal(matchSessionExercise(s, 'Leg press', custom), null)
  const out = applySessionNotes(s, { note: 'Épaule qui tire', exercises: [{ name: 'Curl pupitre', note: 'Coude ok' }, { name: 'Développé couché smith', note: 'Douleur à 55 kg' }, { name: 'Leg press', note: 'Machine prise' }] }, custom)
  assert.equal(out.exercises[0].note, 'Douleur à 55 kg')
  assert.equal(out.exercises[1].note, 'Coude ok', 'pas de doublon')
  assert.equal(out.note, 'Bonne séance · Épaule qui tire · Leg press : Machine prise')
  assert.equal(appendNote('', '  '), '')
})

test('note à envoyer : jamais envoyée ou modifiée depuis ; séance choisie sinon la dernière du jour', () => {
  const n: AgentNote = { id: 'n1', date: '2026-11-30', kind: 'journee', text: 'Dormi 6 h', createdAt: 1 }
  assert.equal(notesToSend([n]).length, 1)
  const sent = { ...n, sent: noteKey(n) }
  assert.equal(notesToSend([sent]).length, 0)
  assert.equal(notesToSend([{ ...sent, text: 'Dormi 7 h' }]).length, 1, 'modifiée : repart')
  assert.equal(notesToSend([{ ...n, text: '  ' }]).length, 0, 'vide : rien à envoyer')
  const sessions = [session('a', '2026-11-30', 9), session('b', '2026-11-30', 18), session('c', '2026-11-29')]
  assert.equal(sessionForNote({ date: '2026-11-30' }, sessions)?.id, 'b')
  assert.equal(sessionForNote({ date: '2026-11-30', sessionId: 'a' }, sessions)?.id, 'a')
  assert.equal(sessionForNote({ date: '2026-11-28' }, sessions), null)
})

test('appliquer une réponse : aliments cochés, ressenti, notes de séance, cardio ; « Annuler » remet tout', () => {
  const s1 = session('s1', '2026-11-30')
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [s1], daylogs: { '2026-11-30': { date: '2026-11-30', sleepH: 7, sleepQ: null, energy: null, motivation: null, satiety: null, digestion: null, waterL: null, note: '', at: 1 } } })
  const st = useStore.getState()
  const id = st.addAgentNote({ date: '2026-11-30', kind: 'journee', text: 'Crevé, 2 bières au bar, 30 min de marche' })
  const note = useStore.getState().agentNotes!.find((n) => n.id === id)!
  useStore.getState().markAgentNoteSent(id, noteKey(note))
  const result = parseNoteResult(id, '2026-12-01T03:00:00Z', {
    resume: 'Fatigue notée.',
    aliments: [
      { nom: 'Bière blonde', grammes: 500, kcal: 215, proteines: 2, glucides: 18, lipides: 0, repas: 'collation' },
      { nom: 'Chips', grammes: 50, kcal: 270, proteines: 3, glucides: 25, lipides: 17, doublon: true },
    ],
    jour: { sommeil: 5, energie: 3 },
    seance: { exercices: [{ nom: 'Curl pupitre', note: 'Coude qui grince' }] },
    cardio: { type: 'Marche', minutes: 30 },
  })!
  useStore.getState().setAgentResults([result, { ...result, id: 'inconnue' }])
  assert.deepEqual(Object.keys(useStore.getState().agentResults!), [id], 'seulement pour une note connue')

  const { undo, foods } = useStore.getState().decideAgentNote(id, 'applique')
  let s = useStore.getState()
  assert.equal(foods, 1, 'le doublon probable reste décoché')
  assert.deepEqual(s.entries.map((e) => [e.name, e.meal, e.grams, e.n.kcal, e.foodId]), [['Bière blonde', 'collation', 500, 215, null]])
  assert.equal(s.daylogs['2026-11-30'].sleepH, 7, 'ton sommeil noté gagne')
  assert.equal(s.daylogs['2026-11-30'].energy, 3)
  assert.equal(s.sessions[0].exercises[1].note, 'Coude ok · Coude qui grince')
  assert.deepEqual(s.cardio.map((c) => [c.type, c.minutes, c.date]), [['Marche', 30, '2026-11-30']])
  assert.equal(s.agentNotesVu![id], 'applique')
  assert.ok(s.dirty.days['2026-11-30'], 'repart vers le sheet')

  undo()
  s = useStore.getState()
  assert.equal(s.entries.length, 0)
  assert.equal(s.daylogs['2026-11-30'].energy, null)
  assert.equal(s.sessions[0].exercises[1].note, 'Coude ok')
  assert.equal(s.cardio.length, 0)
  assert.equal(s.agentNotesVu![id], undefined)

  // Choix à la main : seulement les chips (le doublon), sans le reste.
  useStore.getState().decideAgentNote(id, 'applique', { foods: [false, true], day: false, session: false, cardio: false })
  s = useStore.getState()
  assert.deepEqual(s.entries.map((e) => e.name), ['Chips'])
  assert.equal(s.cardio.length, 0)

  // Note modifiée : l'ancienne réponse disparaît, la note repart. Supprimée : à retirer aussi du sheet.
  useStore.getState().updateAgentNote(id, { text: 'Crevé, 3 bières en fait' })
  s = useStore.getState()
  assert.equal(s.agentResults![id], undefined)
  assert.equal(notesToSend(s.agentNotes!).length, 1)
  useStore.getState().setAgentResults([result])
  assert.equal(useStore.getState().agentResults![id], undefined, 'pas la réponse de l’ancienne version')
  useStore.getState().deleteAgentNote(id)
  assert.deepEqual(useStore.getState().agentNotesDel, [id])

  // Ménage : les notes tranchées depuis plus de 5 semaines s'en vont, avec leur photo ; pas celles en attente.
  const st2 = useStore.getState()
  const a = st2.addAgentNote({ date: '2026-10-01', kind: 'repas', meal: 'diner', text: '', photo: 'ph-a' })
  const b = st2.addAgentNote({ date: '2026-10-01', kind: 'journee', text: 'Jamais analysée' })
  useStore.setState({ agentNotesVu: { [a]: 'ignore' } })
  assert.deepEqual(useStore.getState().pruneAgentNotes('2026-11-30'), ['ph-a'])
  assert.deepEqual(useStore.getState().agentNotes!.map((n) => n.id), [b])
})

test('agent du lundi : il lit aussi les comptes rendus et les légendes des photos de repas', () => {
  const base = defaultData()
  const notes = recentNotes(
    {
      ...base,
      sessions: [session('s1', '2026-11-30')],
      customExercises: custom,
      agentNotes: [
        { id: 'a', date: '2026-11-30', kind: 'seance', sessionId: 's1', text: 'Épaule qui tire au smith', createdAt: 1 },
        { id: 'b', date: '2026-11-29', kind: 'repas', meal: 'diner', text: 'Buffet asiatique', photo: 'ph1', createdAt: 2 },
        { id: 'c', date: '2026-11-29', kind: 'repas', meal: 'diner', text: '', photo: 'ph2', createdAt: 3 },
      ],
    },
    '2026-11-30',
  )
  assert.deepEqual(
    notes.filter((n) => !n.ou.startsWith('Séance') && !n.ou.includes('·')).map((n) => [n.ou, n.texte]),
    [
      ['Compte rendu de séance Upper A', 'Épaule qui tire au smith'],
      ['Repas en photo (dîner)', 'Buffet asiatique'],
    ],
  )
})
