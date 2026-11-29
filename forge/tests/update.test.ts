// Mise à jour de l'app : elle ne recharge l'app que quand rien n'est en cours.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safeToApply } from '../src/lib/update.ts'

const clear = { sheets: [], dialog: null }

test('mise à jour : jamais pendant une séance, ni avec une fiche ou une fenêtre ouverte', () => {
  assert.equal(safeToApply({ active: { id: 's1' } }, clear), false, 'séance en cours')
  assert.equal(safeToApply({ active: null }, { sheets: [{ key: 'repas' }], dialog: null }), false, 'fiche ouverte')
  assert.equal(safeToApply({ active: null }, { sheets: [], dialog: 'Supprimer ?' }), false, 'fenêtre ouverte')
  assert.equal(safeToApply({ active: null }, clear), true, 'rien en cours')
  assert.equal(safeToApply({ active: undefined }, { sheets: [], dialog: undefined }), true, 'données anciennes sans ces champs')
})
