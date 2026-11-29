import { useRef, useState } from 'react'
import { Sheet, Field, NumInput, Segmented, confirmDialog } from '../../components/ui.tsx'
import { Icon } from '../../components/Icon.tsx'
import { useStore } from '../../store/store.ts'
import { ui } from '../../store/ui.ts'
import { uid } from '../../lib/id.ts'
import { fmt } from '../../lib/format.ts'
import { AGENT_PORTION, MEALS, MEAL_LABEL, ZERO, macrosLookIncomplete, quickKcal, rescale } from '../../lib/nutrition.ts'
import { QUICK_PRESETS } from '../../data/foods.ts'
import type { Food, ISODate, MealId, Nutrients } from '../../lib/types.ts'

/** Création / modification d'un aliment perso (ex : produit introuvable au scan). */
export function CustomFoodForm({
  food,
  barcode,
  prefill,
  reason = 'notfound',
  onSaved,
}: {
  food?: Food
  barcode?: string
  prefill?: { name?: string; brand?: string }
  reason?: 'notfound' | 'incomplete'
  onSaved?: (f: Food) => void
}) {
  const saveFood = useStore((s) => s.saveFood)
  const deleteFood = useStore((s) => s.deleteFood)
  const [name, setName] = useState(food?.name ?? prefill?.name ?? '')
  const [brand, setBrand] = useState(food?.brand ?? prefill?.brand ?? '')
  const [unit, setUnit] = useState<'g' | 'ml'>(food?.unit ?? 'g')
  const [kcal, setKcal] = useState<number | null>(food?.per100.kcal ?? null)
  const [protein, setProtein] = useState<number | null>(food?.per100.protein ?? null)
  const [carbs, setCarbs] = useState<number | null>(food?.per100.carbs ?? null)
  const [fat, setFat] = useState<number | null>(food?.per100.fat ?? null)
  const [fiber, setFiber] = useState<number | null>(food?.per100.fiber ?? null)
  const [portionLabel, setPortionLabel] = useState(food?.portions?.[0]?.label ?? '')
  const [portionGrams, setPortionGrams] = useState<number | null>(food?.portions?.[0]?.grams ?? null)

  const computedKcal = kcal ?? Math.round((protein ?? 0) * 4 + (carbs ?? 0) * 4 + (fat ?? 0) * 9)
  const valid = name.trim() !== '' && computedKcal >= 0 && (kcal != null || protein != null || carbs != null || fat != null)

  const save = () => {
    const f: Food = {
      id: food?.id ?? `p:${uid()}`,
      name: name.trim(),
      brand: brand.trim() || undefined,
      source: 'perso',
      unit,
      per100: { kcal: computedKcal, protein: protein ?? 0, carbs: carbs ?? 0, fat: fat ?? 0, fiber: fiber ?? 0 },
      portions: portionGrams && portionGrams > 0 ? [{ label: portionLabel.trim() || '1 portion', grams: portionGrams }] : [],
      barcode: food?.barcode ?? barcode,
      category: 'Mes aliments',
    }
    saveFood(f)
    ui.pop()
    ui.toast('Aliment enregistré', 'ok')
    onSaved?.(f)
  }

  return (
    <Sheet
      title={food ? "Modifier l'aliment" : 'Nouvel aliment'}
      closeIcon="x"
      footer={
        <>
          {food && (
            <button
              className="btn danger"
              onClick={async () => {
                if (await confirmDialog({ title: 'Supprimer cet aliment ?', message: 'Ton journal garde les valeurs déjà saisies.', confirm: 'Supprimer', danger: true })) {
                  deleteFood(food.id)
                  ui.pop()
                  ui.pop()
                }
              }}
            >
              Supprimer
            </button>
          )}
          <button className="btn grow" disabled={!valid} onClick={save}>
            Enregistrer
          </button>
        </>
      }
    >
      <div className="stack">
        {barcode && (
          <div className="callout">
            {reason === 'incomplete'
              ? `Produit trouvé (code ${barcode}) mais sans valeurs nutritionnelles dans Open Food Facts.`
              : `Code-barres ${barcode} introuvable dans Open Food Facts.`}{' '}
            Recopie le tableau de l'étiquette (pour 100 g) : il sera reconnu à ton prochain scan.
          </div>
        )}
        <Field label="Nom">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex : Galette protéinée maison" autoFocus={!food} />
        </Field>
        <Field label="Marque (facultatif)">
          <input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} />
        </Field>
        <Field label="Valeurs pour 100">
          <Segmented value={unit} onChange={setUnit} options={[{ value: 'g', label: '100 g' }, { value: 'ml', label: '100 ml' }]} />
        </Field>
        <div className="grid-2">
          <Field label="Énergie (kcal)">
            <NumInput value={kcal} onChange={setKcal} placeholder={String(computedKcal || '')} />
          </Field>
          <Field label="Protéines (g)">
            <NumInput value={protein} onChange={setProtein} />
          </Field>
          <Field label="Glucides (g)">
            <NumInput value={carbs} onChange={setCarbs} />
          </Field>
          <Field label="Lipides (g)">
            <NumInput value={fat} onChange={setFat} />
          </Field>
          <Field label="Fibres (g)">
            <NumInput value={fiber} onChange={setFiber} />
          </Field>
        </div>
        <div className="section-label">Portion habituelle (facultatif)</div>
        <div className="grid-2">
          <Field label="Nom">
            <input className="input" value={portionLabel} onChange={(e) => setPortionLabel(e.target.value)} placeholder="1 barre" />
          </Field>
          <Field label={`Poids (${unit})`}>
            <NumInput value={portionGrams} onChange={setPortionGrams} />
          </Field>
        </div>
      </div>
    </Sheet>
  )
}

const r1 = (x: number | undefined) => Math.round((x ?? 0) * 10) / 10

/**
 * Ajout rapide : juste des kcal / macros (restaurant, repas estimé). Avec `entryId` : corrige un aliment noté
 * sans fiche (estimation de l'agent de nuit, ajout rapide, aliment supprimé depuis).
 */
export function QuickAdd({ date, meal: initialMeal, entryId }: { date: ISODate; meal: MealId; entryId?: string }) {
  const addEntry = useStore((s) => s.addEntry)
  const updateEntry = useStore((s) => s.updateEntry)
  const entry = useStore((s) => (entryId ? s.entries.find((e) => e.id === entryId) : undefined))
  // Valeurs d'origine, figées à l'ouverture : les kcal et la quantité se mesurent depuis elles.
  const [orig] = useState(entry)
  const start = orig ? { kcal: orig.n.kcal, protein: r1(orig.n.protein), carbs: r1(orig.n.carbs), fat: r1(orig.n.fat), fiber: r1(orig.n.fiber) } : ZERO
  const hasQty = !!orig && orig.grams > 0
  const [name, setName] = useState(orig?.name ?? '')
  const [meal, setMeal] = useState<MealId>(orig?.meal ?? initialMeal)
  const [grams, setGrams] = useState<number | null>(orig && orig.grams > 0 ? orig.grams : null)
  // Kcal saisies à la main (null : elles suivent les macros).
  const [kcal, setKcal] = useState<number | null>(null)
  const [kcalOwn, setKcalOwn] = useState(false)
  const [protein, setProtein] = useState<number | null>(orig ? start.protein : null)
  const [carbs, setCarbs] = useState<number | null>(orig ? start.carbs : null)
  const [fat, setFat] = useState<number | null>(orig ? start.fat : null)
  const [fiber, setFiber] = useState<number | null>(orig && orig.n.fiber != null ? r1(orig.n.fiber) : null)
  // Les kcal suivent les macros depuis cette base (+ 4/4/9 × l'écart) : l'écart d'étiquette, que vérifie le ⚠, est gardé.
  // Ligne en kcal seules (ou macros incomplètes, le ⚠) : les macros saisies comblent ce qui manquait, sans s'ajouter.
  const [base, setBase] = useState<Nutrients>(start)
  const [consistent] = useState(() => !orig || !macrosLookIncomplete(orig.n))
  // Valeurs d'où repart un changement de quantité (jamais d'un chiffre en cours de frappe) ; null : à reprendre.
  const anchor = useRef<{ grams: number; n: Nutrients } | null>(null)
  // Dernière quantité valable : un champ vidé un instant ne casse pas la mise à l'échelle qui suit.
  const lastGrams = useRef(orig && orig.grams > 0 ? orig.grams : 0)
  const auto = Math.round(quickKcal(base, { protein: protein ?? 0, carbs: carbs ?? 0, fat: fat ?? 0 }, consistent))
  const computed = kcal ?? auto
  const valid = orig ? !hasQty || (grams ?? 0) > 0 : computed > 0
  const n: Nutrients = { kcal: computed, protein: protein ?? 0, carbs: carbs ?? 0, fat: fat ?? 0, fiber: fiber ?? 0 }

  const edited = (set: (v: number | null) => void) => (v: number | null) => {
    anchor.current = null
    set(v)
  }
  // Nouvelle quantité : les cinq valeurs suivent, en proportion.
  const changeGrams = (g: number | null) => {
    const a = anchor.current ?? (anchor.current = { grams: grams ?? lastGrams.current, n })
    setGrams(g)
    if (g == null || !(g > 0)) return
    lastGrams.current = g
    if (!(a.grams > 0)) return
    const s = rescale(a.n, a.grams, g)
    const next = { kcal: s.kcal, protein: r1(s.protein), carbs: r1(s.carbs), fat: r1(s.fat), fiber: r1(s.fiber) }
    setProtein(next.protein)
    setCarbs(next.carbs)
    setFat(next.fat)
    setFiber(fiber == null ? null : next.fiber)
    setBase(next)
    if (kcalOwn) setKcal(Math.round(s.kcal))
  }

  const save = () => {
    if (!orig) {
      addEntry({ date, meal, foodId: null, name: name.trim() || 'Ajout rapide', grams: 0, n })
      ui.pop()
      ui.toast(`Ajouté · ${MEAL_LABEL[meal]}`, 'ok')
      return
    }
    const qty = hasQty ? (grams ?? 0) : 0
    // Quantité corrigée : « 3 pancakes » ne vaut plus, la ligne montrera les grammes (l'étiquette de l'agent reste).
    const portionLabel = hasQty && qty !== orig.grams && orig.portionLabel !== AGENT_PORTION ? undefined : orig.portionLabel
    updateEntry(orig.id, { name: name.trim() || orig.name, meal, grams: qty, portionLabel, n })
    ui.pop()
    ui.toast('Modifié', 'ok')
  }

  const remove = () => {
    const e = entry ?? orig
    if (!e) return
    useStore.getState().deleteEntry(e.id)
    ui.undo(`Aliment retiré · ${e.name}`, () => useStore.getState().restoreEntries([e]))
    ui.pop()
  }

  return (
    <Sheet
      title={orig ? 'Modifier' : 'Ajout rapide'}
      closeIcon="x"
      footer={
        orig ? (
          <>
            <button className="btn danger" onClick={remove} aria-label="Supprimer">
              <Icon name="trash" size={20} />
            </button>
            <button className="btn grow" disabled={!valid} onClick={save}>
              Enregistrer
            </button>
          </>
        ) : (
          <button className="btn block" disabled={!valid} onClick={save}>
            Ajouter · {fmt(computed)} kcal
          </button>
        )
      }
    >
      <div className="stack">
        {!orig && (
          <div>
            <div className="section-label" style={{ marginTop: 0 }}>
              Repères (à ajuster)
            </div>
            <div className="chips">
              {QUICK_PRESETS.map((p) => (
                <button
                  key={p.label}
                  className={`chip ${name === p.label ? 'active' : ''}`}
                  onClick={() => {
                    setName(p.label)
                    setKcal(p.kcal)
                    setProtein(p.protein)
                    setCarbs(p.carbs)
                    setFat(p.fat)
                  }}
                >
                  {p.label} · {fmt(p.kcal)}
                </button>
              ))}
            </div>
          </div>
        )}
        {hasQty && (
          <Field label="Quantité (g)">
            <NumInput value={grams} onChange={changeGrams} />
          </Field>
        )}
        <Field label="Libellé">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex : Burger + frites au resto" />
        </Field>
        <div className="grid-2">
          <Field label="Kcal">
            <NumInput
              value={orig && !kcalOwn ? auto : kcal}
              onChange={(v) => {
                anchor.current = null
                setKcalOwn(true)
                setKcal(v)
              }}
              placeholder={auto ? String(auto) : ''}
            />
          </Field>
          <Field label="Protéines (g)">
            <NumInput value={protein} onChange={edited(setProtein)} />
          </Field>
          <Field label="Glucides (g)">
            <NumInput value={carbs} onChange={edited(setCarbs)} />
          </Field>
          <Field label="Lipides (g)">
            <NumInput value={fat} onChange={edited(setFat)} />
          </Field>
          <Field label="Fibres (g)">
            <NumInput value={fiber} onChange={edited(setFiber)} />
          </Field>
        </div>
        <div className="chips fit">
          {MEALS.map((m) => (
            <button key={m.id} className={`chip ${meal === m.id ? 'active' : ''}`} onClick={() => setMeal(m.id)}>
              {m.short}
            </button>
          ))}
        </div>
        {!orig && (
          <div className="faint small">
            Sans kcal, elles sont calculées depuis les macros (4/4/9). Au resto, une estimation vaut mieux qu’un repas vide : pour le détail, cherche « resto » dans les aliments (sushi, nem, brochette, rillettes…) et compte les pièces.
          </div>
        )}
      </div>
    </Sheet>
  )
}
