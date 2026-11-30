import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applySessionNotes, appendNote, dayPatch, debriefMirrorOp, matchSessionExercise, noteKey, notesForSession, noteStatus, notesToSend, parseNoteResult, resultDay, sessionForNote, sessionPart } from '../src/lib/agentNotes.ts'
import { recentNotes } from '../src/lib/agent.ts'
import { defaultData, useStore } from '../src/store/store.ts'
import { todayISO } from '../src/lib/date.ts'
import type { AgentNote, AgentNoteResult, DayLog, Exercise, Session } from '../src/lib/types.ts'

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
  // Séance d'un autre jour (jour changé dans l'éditeur) : on reprend celle du jour de la note.
  assert.equal(sessionForNote({ date: '2026-11-30', sessionId: 'c' }, sessions)?.id, 'b')
  assert.equal(sessionForNote({ date: '2026-11-28', sessionId: 'c' }, sessions), null)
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

test('compte rendu écrit sur la séance : une seule copie pour l’agent de nuit, ajoutée, mise à jour ou retirée', () => {
  const today = '2026-11-30'
  const s = { ...session('s1', today), note: 'Épaule qui tire au smith' }
  const mirror: AgentNote = { id: 'm', date: today, kind: 'seance', sessionId: 's1', text: 'Épaule qui tire au smith', createdAt: 1, fromSessionNote: true }
  const dictated: AgentNote = { id: 'd', date: today, kind: 'seance', sessionId: 's1', text: 'Autre chose', createdAt: 2 }
  assert.deepEqual(debriefMirrorOp(s, [dictated], {}, today), { op: 'add', text: 'Épaule qui tire au smith' }, 'pas de copie : on l’ajoute (une note dictée ne compte pas)')
  assert.deepEqual(debriefMirrorOp({ ...s, note: 'Épaule qui tire au smith, RIR 1' }, [mirror], {}, today), { op: 'update', id: 'm', text: 'Épaule qui tire au smith, RIR 1' })
  assert.deepEqual(debriefMirrorOp({ ...s, note: '  Épaule qui tire\n au smith ' }, [mirror], {}, today), { op: 'none' }, 'même texte, aux espaces près')
  assert.deepEqual(debriefMirrorOp({ ...s, note: '   ' }, [mirror], {}, today), { op: 'delete', id: 'm' }, 'vidé : la copie s’en va')
  assert.deepEqual(debriefMirrorOp({ ...s, note: undefined }, [], {}, today), { op: 'none' })
  assert.deepEqual(debriefMirrorOp({ ...s, note: 'Changé' }, [mirror], { m: 'applique' }, today), { op: 'none' }, 'réponse appliquée : plus rien ne repart')
  assert.deepEqual(debriefMirrorOp({ ...s, note: '' }, [mirror], { m: 'ignore' }, today), { op: 'none' })
  assert.deepEqual(debriefMirrorOp({ ...s, imported: true }, [], {}, today), { op: 'none' }, 'séance importée')
  assert.deepEqual(debriefMirrorOp({ ...s, date: '2026-11-23' }, [], {}, today), { op: 'none' }, 'plus de 6 jours : hors de portée de l’agent')
  assert.equal(debriefMirrorOp({ ...s, date: '2026-11-24' }, [], {}, today).op, 'add', '6 jours : encore dans sa fenêtre')
})

test('réponse appliquée puis compte rendu de Marc à la ligne (Noter → « Séance · … », Détail) : seul son texte part', () => {
  const today = '2026-11-30'
  const s0 = { ...session('s1', '2026-11-29'), note: '' }
  const dictated: AgentNote = { id: 'n1', date: '2026-11-29', kind: 'journee', text: 'Grosse séance, épaule qui tire', createdAt: 1 }
  const result: AgentNoteResult = { id: 'n1', at: '', summary: '', foods: [], session: { note: 'Épaule droite qui tire en fin de développé', exercises: [{ name: 'Tirage inconnu', note: 'machine prise' }] } }
  const applied = applySessionNotes(s0, result.session!, custom)
  assert.equal(applied.note, 'Épaule droite qui tire en fin de développé · Tirage inconnu : machine prise')
  const op = (note: string) => debriefMirrorOp({ ...applied, note }, [dictated], { n1: 'applique' }, today, { n1: result }, [{ ...applied, note }])
  assert.deepEqual(op(applied.note!), { op: 'none' }, 'rien de Marc : rien ne part')
  // editSessionDebrief joint l'existant et le texte dicté par une ligne vide.
  assert.deepEqual(op(`${applied.note}\n\nRIR 1 sur la dernière, bonne énergie`), { op: 'add', text: 'RIR 1 sur la dernière, bonne énergie' })
  assert.deepEqual(op(`${applied.note}\nRIR 1 sur la dernière`), { op: 'add', text: 'RIR 1 sur la dernière' }, 'retour à la ligne dans Détail')
  assert.deepEqual(op(`${applied.note} · RIR 1 sur la dernière`), { op: 'add', text: 'RIR 1 sur la dernière' })
  // Le texte de Marc garde ses propres retours à la ligne, avant comme après la réponse de l'agent.
  assert.deepEqual(op(`Genou ok\n\n${applied.note}\nRIR 1\nBonne énergie`), { op: 'add', text: 'Genou ok\nRIR 1\nBonne énergie' })
  assert.deepEqual(op(`Genou ok · ${applied.note}\n\nRIR 1`), { op: 'add', text: 'Genou ok\n\nRIR 1' })
})

test('comptes rendus d’une séance et où ils en sont', () => {
  const sessions = [session('a', '2026-11-30', 9), session('b', '2026-11-30', 18), session('c', '2026-11-29')]
  const notes: AgentNote[] = [
    { id: 'n2', date: '2026-11-30', kind: 'seance', sessionId: 'a', text: 'Deuxième', createdAt: 5 },
    { id: 'n1', date: '2026-11-30', kind: 'seance', sessionId: 'a', text: 'Première', createdAt: 2 },
    { id: 'n3', date: '2026-11-30', kind: 'seance', text: 'Sans séance choisie', createdAt: 3 },
    { id: 'n4', date: '2026-11-30', kind: 'journee', text: 'Ma journée', createdAt: 4 },
    { id: 'n5', date: '2026-11-30', kind: 'seance', sessionId: 'c', text: 'Séance d’un autre jour', createdAt: 6 },
  ]
  assert.deepEqual(notesForSession(notes, sessions[0], sessions).map((n) => n.id), ['n1', 'n2'])
  assert.deepEqual(notesForSession(notes, sessions[1], sessions).map((n) => n.id), ['n3', 'n5'], 'sans séance (ou une d’un autre jour) : la dernière du jour')
  assert.deepEqual(notesForSession(notes, sessions[2], sessions), [])

  const n: AgentNote = { id: 'x', date: '2026-11-30', kind: 'seance', text: 'Épaule', createdAt: 1 }
  const r = parseNoteResult('x', '', { resume: 'Lu.' })!
  assert.equal(noteStatus(n, {}, {}), 'tel')
  assert.equal(noteStatus({ ...n, sent: noteKey(n) }, {}, {}), 'envoye')
  assert.equal(noteStatus({ ...n, sent: noteKey({ ...n, text: 'Avant' }) }, {}, {}), 'tel', 'modifiée depuis l’envoi')
  assert.equal(noteStatus(n, { x: r }, {}), 'reponse')
  assert.equal(noteStatus(n, { x: r }, { x: 'applique' }), 'applique')
  assert.equal(noteStatus(n, { x: r }, { x: 'ignore' }), 'ignore')
})

test('réponse : notes de séance dans le ressenti s’il n’y a pas de séance ; copie du compte rendu : seulement les exercices', () => {
  const r = parseNoteResult('x', '', { jour: { note: 'Crevé' }, seance: { note: 'Épaule qui tire', exercices: [{ nom: 'Développé couché', note: 'Douleur à 55 kg' }] } })!
  assert.deepEqual(resultDay(r, true), { note: 'Crevé' }, 'avec une séance : le ressenti tel quel')
  assert.deepEqual(resultDay(r, false), { note: 'Crevé · Épaule qui tire · Développé couché : Douleur à 55 kg' })
  const long = parseNoteResult('x', '', { seance: { note: 'a'.repeat(400), exercices: [{ nom: 'Curl', note: 'b'.repeat(200) }, { nom: 'Dips', note: 'c'.repeat(200) }] } })!
  assert.equal(resultDay(long, false)?.note?.length, 600)
  const dayOnly = parseNoteResult('x', '', { jour: { energie: 4 } })!
  assert.equal(resultDay(dayOnly, false), dayOnly.day, 'pas de notes de séance : rien à ranger')

  assert.equal(sessionPart(r, {}), r.session)
  assert.deepEqual(sessionPart(r, { fromSessionNote: true }), { exercises: [{ name: 'Développé couché', note: 'Douleur à 55 kg' }] })
  assert.equal(sessionPart(parseNoteResult('x', '', { seance: { note: 'Juste le ressenti' } })!, { fromSessionNote: true }), undefined)
  assert.equal(sessionPart(dayOnly, {}), undefined)
})

test('store : le compte rendu de la séance part une fois à l’agent de nuit ; appliqué, seules les notes par exercice s’ajoutent', () => {
  const today = todayISO()
  const s1 = { ...session('s1', today), note: 'Épaule qui tire au smith, curl ok' }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [s1] })
  assert.equal(useStore.getState().mirrorSessionDebrief('s1'), true)
  assert.equal(useStore.getState().mirrorSessionDebrief('s1'), false, 'déjà recopié')
  assert.equal(useStore.getState().mirrorSessionDebrief('inconnue'), false)
  let st = useStore.getState()
  assert.equal(st.agentNotes!.length, 1)
  const m = st.agentNotes![0]
  assert.deepEqual([m.kind, m.date, m.sessionId, m.text, m.fromSessionNote], ['seance', today, 's1', 'Épaule qui tire au smith, curl ok', true])

  // Modifié avant l'envoi : la copie suit ; la réponse arrive pour cette version.
  useStore.getState().updateSession('s1', (x) => ({ ...x, note: 'Épaule qui tire au smith' }))
  assert.equal(useStore.getState().mirrorSessionDebrief('s1'), true)
  assert.equal(useStore.getState().agentNotes!.length, 1)
  assert.equal(useStore.getState().agentNotes![0].text, 'Épaule qui tire au smith')
  const mid = useStore.getState().agentNotes![0].id
  useStore.getState().markAgentNoteSent(mid, noteKey(useStore.getState().agentNotes![0]))
  const result = parseNoteResult(mid, '2026-12-01T03:00:00Z', {
    resume: 'Épaule notée.',
    seance: { note: 'Séance correcte malgré une épaule qui tire.', exercices: [{ nom: 'Développé couché smith', note: 'Épaule qui tire' }] },
  })!
  useStore.getState().setAgentResults([result])
  const { undo } = useStore.getState().decideAgentNote(mid, 'applique')
  st = useStore.getState()
  assert.equal(st.sessions[0].exercises[0].note, 'Épaule qui tire', 'la note par exercice s’ajoute')
  assert.equal(st.sessions[0].note, 'Épaule qui tire au smith', 'le compte rendu reste le sien, sans la reformulation de l’agent')

  // Tranchée : les changements suivants restent dans la séance (lue par le bilan du lundi).
  useStore.getState().updateSession('s1', (x) => ({ ...x, note: 'Épaule qui tire au smith, RIR 1' }))
  assert.equal(useStore.getState().mirrorSessionDebrief('s1'), false)
  assert.equal(useStore.getState().agentNotes![0].text, 'Épaule qui tire au smith')
  undo()
  assert.equal(useStore.getState().sessions[0].exercises[0].note, undefined)

  // Vidé avant toute réponse : la copie s'en va (et du sheet si elle était partie).
  const s2 = { ...session('s2', today), note: 'Rien de spécial' }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [s2] })
  useStore.getState().mirrorSessionDebrief('s2')
  const id2 = useStore.getState().agentNotes![0].id
  useStore.getState().markAgentNoteSent(id2, noteKey(useStore.getState().agentNotes![0]))
  useStore.getState().updateSession('s2', (x) => ({ ...x, note: '' }))
  assert.equal(useStore.getState().mirrorSessionDebrief('s2'), true)
  assert.deepEqual(useStore.getState().agentNotes, [])
  assert.deepEqual(useStore.getState().agentNotesDel, [id2])
})

test('store : compte rendu de la journée un jour sans séance, réponse avec notes de séance : elles vont dans la note du jour ; Annuler remet la note d’avant', () => {
  const day = '2026-11-30'
  const prev: DayLog = { date: day, sleepH: 7, sleepQ: null, energy: null, motivation: null, satiety: null, digestion: null, waterL: null, note: 'Resto le soir', at: 1 }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [session('autre', '2026-11-29')], daylogs: { [day]: prev } })
  const id = useStore.getState().addAgentNote({ date: day, kind: 'journee', text: 'Salle de l’hôtel, épaule qui tire au développé' })
  useStore.getState().markAgentNoteSent(id, noteKey(useStore.getState().agentNotes![0]))
  const r = parseNoteResult(id, '2026-12-01T03:00:00Z', { jour: { energie: 6 }, seance: { note: 'Épaule qui tire', exercices: [{ nom: 'Développé couché', note: 'Douleur à 55 kg' }] } })!
  useStore.getState().setAgentResults([r])
  const { undo } = useStore.getState().decideAgentNote(id, 'applique')
  let s = useStore.getState()
  assert.equal(s.daylogs[day].note, 'Resto le soir · Épaule qui tire · Développé couché : Douleur à 55 kg')
  assert.equal(s.daylogs[day].energy, 6)
  assert.equal(s.sessions[0].note, 'Bonne séance', 'la séance d’un autre jour ne bouge pas')
  undo()
  s = useStore.getState()
  assert.deepEqual(s.daylogs[day], prev)
  assert.equal(s.agentNotesVu![id], undefined)

  // Pas encore de ressenti ce jour-là : Annuler le retire.
  useStore.setState({ daylogs: {} })
  const again = useStore.getState().decideAgentNote(id, 'applique')
  assert.equal(useStore.getState().daylogs[day].note, 'Épaule qui tire · Développé couché : Douleur à 55 kg')
  again.undo()
  assert.equal(useStore.getState().daylogs[day], undefined)
})

test('store : jour avec séance, case « séance » décochée : la note du jour ne bouge pas', () => {
  const day = '2026-11-30'
  const prev: DayLog = { date: day, sleepH: 7, sleepQ: null, energy: null, motivation: null, satiety: null, digestion: null, waterL: null, note: 'Resto le soir', at: 1 }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [session('s1', day)], daylogs: { [day]: prev } })
  const id = useStore.getState().addAgentNote({ date: day, kind: 'journee', text: 'Épaule qui tire au développé' })
  useStore.getState().markAgentNoteSent(id, noteKey(useStore.getState().agentNotes![0]))
  useStore.getState().setAgentResults([parseNoteResult(id, '', { seance: { note: 'Épaule qui tire', exercices: [{ nom: 'Développé couché smith', note: 'Douleur à 55 kg' }] } })!])
  useStore.getState().decideAgentNote(id, 'applique', { session: false })
  const s = useStore.getState()
  assert.equal(s.daylogs[day].note, 'Resto le soir')
  assert.equal(s.sessions[0].note, 'Bonne séance')
  assert.equal(s.sessions[0].exercises[0].note, undefined)
  assert.equal(s.agentNotesVu![id], 'applique')
})

test('séance supprimée : sa copie du compte rendu part avec elle (et du sheet) ; la réponse ne va jamais à une autre séance', async () => {
  const { debriefMissing } = await import('../src/lib/agentNotes.ts')
  const today = todayISO()
  const dup = { ...session('dup', today, 9), name: 'Upper A (doublon)', note: 'Épaule qui tire' }
  const real = { ...session('real', today, 18), note: '' }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [dup, real], sync: { ...defaultData().sync, scriptVersion: 13 } })
  const dictated = useStore.getState().addAgentNote({ date: today, kind: 'seance', sessionId: 'dup', text: 'Dicté sur le doublon' })
  assert.equal(useStore.getState().mirrorSessionDebrief('dup'), true)
  const mirror = useStore.getState().agentNotes!.find((n) => n.fromSessionNote)!
  useStore.getState().markAgentNoteSent(mirror.id, noteKey(mirror))
  useStore.getState().deleteSession('dup')
  const st = useStore.getState()
  assert.ok(!st.agentNotes!.some((n) => n.fromSessionNote), 'la copie est retirée')
  assert.ok(st.agentNotesDel!.includes(mirror.id), 'et du sheet')
  assert.ok(st.agentNotes!.some((n) => n.id === dictated), 'la note dictée reste')
  // La copie ne se rattache qu'à sa séance : supprimée, à aucune (pas de repli sur une autre séance du jour).
  assert.equal(sessionForNote({ ...mirror }, st.sessions), null)
  assert.equal(sessionForNote({ ...mirror, sessionId: 'real' }, st.sessions)?.id, 'real')

  // « compte rendu à faire » : ni compte rendu écrit, ni dicté depuis Noter ; seulement les 2 derniers jours.
  const sessions = [real]
  assert.equal(debriefMissing(real, [], sessions, today), true)
  assert.equal(debriefMissing(real, [{ id: 'd', date: today, kind: 'seance', sessionId: 'real', text: 'Dicté', createdAt: 1 }], sessions, today), false)
  assert.equal(debriefMissing({ ...real, note: 'Écrit' }, [], sessions, today), false)
  assert.equal(debriefMissing({ ...real, date: '2020-01-01' }, [], sessions, today), false, 'séance trop ancienne')
  assert.equal(debriefMissing({ ...real, imported: true }, [], sessions, today), false)
})

test('note supprimée pendant son envoi (script v13) : retirée du sheet quand même', () => {
  useStore.setState({ ...defaultData(), sync: { ...defaultData().sync, scriptVersion: 13 } })
  const id = useStore.getState().addAgentNote({ date: todayISO(), kind: 'journee', text: 'Mal au dos, à revoir avec le coach' })
  useStore.getState().deleteAgentNote(id)
  assert.deepEqual(useStore.getState().agentNotesDel, [id], 'note_put en vol : note_del suit')
  // Script plus ancien : rien n'est parti au sheet.
  useStore.setState({ ...defaultData(), sync: { ...defaultData().sync, scriptVersion: 12 } })
  const id2 = useStore.getState().addAgentNote({ date: todayISO(), kind: 'journee', text: 'x' })
  useStore.getState().deleteAgentNote(id2)
  assert.deepEqual(useStore.getState().agentNotesDel, [])
})

test('réponse de l’agent écrite dans la séance : elle ne repart pas à l’agent comme un nouveau compte rendu', () => {
  const today = todayISO()
  const s0 = { ...session('s1', today), note: '' }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [s0] })
  // Compte rendu dicté depuis Noter, réponse appliquée : la séance reçoit la note de l'agent.
  const id = useStore.getState().addAgentNote({ date: today, kind: 'seance', sessionId: 's1', text: 'Genou sans douleur, charge à monter au leg' })
  useStore.getState().markAgentNoteSent(id, noteKey(useStore.getState().agentNotes![0]))
  const r = parseNoteResult(id, '2026-12-01T03:00:00Z', { seance: { note: 'Séance solide · genou sans douleur', exercices: [{ nom: 'Inconnu', note: 'charge à monter' }] } })!
  useStore.getState().setAgentResults([r])
  useStore.getState().decideAgentNote(id, 'applique')
  assert.equal(useStore.getState().sessions[0].note, 'Séance solide · genou sans douleur · Inconnu : charge à monter')
  assert.equal(useStore.getState().mirrorSessionDebrief('s1'), false, 'le texte de l’agent ne lui repart pas')
  assert.equal(useStore.getState().mirrorRecentDebriefs(), false)
  assert.ok(!useStore.getState().agentNotes!.some((n) => n.fromSessionNote))
  // Marc écrit ensuite son propre compte rendu : seul son texte part.
  useStore.getState().updateSession('s1', (x) => ({ ...x, note: `${x.note} · Coude qui tire au curl` }))
  assert.equal(useStore.getState().mirrorSessionDebrief('s1'), true)
  assert.equal(useStore.getState().agentNotes!.find((n) => n.fromSessionNote)?.text, 'Coude qui tire au curl')
  // Avec une copie déjà partie : la réponse d'un compte rendu de la journée ajoutée à la séance ne la fait pas repartir.
  const s2 = { ...session('s2', today), note: 'Bonne séance' }
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: [s2] })
  useStore.getState().mirrorSessionDebrief('s2')
  const m = useStore.getState().agentNotes![0]
  useStore.getState().markAgentNoteSent(m.id, noteKey(m))
  const j = useStore.getState().addAgentNote({ date: today, kind: 'journee', text: 'Épaule au rowing' })
  useStore.getState().markAgentNoteSent(j, noteKey(useStore.getState().agentNotes!.find((n) => n.id === j)!))
  useStore.getState().setAgentResults([parseNoteResult(j, '', { seance: { note: 'Épaule qui tire au rowing' } })!])
  useStore.getState().decideAgentNote(j, 'applique')
  assert.equal(useStore.getState().sessions[0].note, 'Bonne séance · Épaule qui tire au rowing')
  assert.equal(useStore.getState().mirrorSessionDebrief('s2'), false, 'la copie reste celle déjà envoyée')
})

test('rattrapage : un compte rendu de la semaine sans copie (récap quitté app fermée) est recopié ; la suite ne bouge plus', () => {
  const today = todayISO()
  const s = [{ ...session('a', today), note: 'Écrit puis téléphone verrouillé' }, { ...session('b', today, 9), note: '' }, { ...session('old', '2020-01-01'), note: 'Trop vieux' }]
  useStore.setState({ ...defaultData(), customExercises: custom, sessions: s })
  assert.equal(useStore.getState().mirrorRecentDebriefs(), true)
  assert.deepEqual(useStore.getState().agentNotes!.map((n) => [n.sessionId, n.text]), [['a', 'Écrit puis téléphone verrouillé']])
  assert.equal(useStore.getState().mirrorRecentDebriefs(), false, 'déjà fait')
})
