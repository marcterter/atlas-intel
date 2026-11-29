/**
 * Recherche tolérante, partagée par les exercices et les aliments :
 * sans accents ni casse, pluriels ignorés (« pommes » trouve « pomme »), petits mots ignorés
 * (« pommes de terre »), synonymes portés par chaque élément (« tirage poitrine », noms anglais),
 * mot en cours de frappe pris comme un début de mot, et fautes de frappe tolérées en dernier recours.
 */

/** Minuscules, sans accents, « œ » → « oe », ponctuation → espaces. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const STOP = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'en', 'et', 'un', 'une', 'avec', 'pour', 'sur', 'the', 'of', 'with'])

/** Pluriel ramené au singulier (« bulgares » → « bulgare », « noix » → « noi » des deux côtés). */
export function stem(w: string): string {
  return w.length > 3 && (w.endsWith('s') || w.endsWith('x')) ? w.slice(0, -1) : w
}

/** Mots utiles d'un texte, au singulier. */
export function terms(s: string): string[] {
  return normalize(s)
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map(stem)
}

/** Distance d'édition (avec inversion de deux lettres), arrêtée dès qu'elle dépasse `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev2: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
      cur.push(v)
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    prev2 = prev
    prev = cur
  }
  return prev[b.length]
}

export interface SearchDoc {
  /** Nom affiché : les correspondances dans le nom passent devant. */
  name: string
  /** Synonymes, autres noms (anglais, abréviations), cherchés comme le nom. */
  aliases?: string[]
  /** Contexte (groupe musculaire, matériel, rayon, marque) : compte moins que le nom. */
  context?: string[]
}

interface Indexed {
  name: string
  nameTerms: string[]
  primary: string[]
  compact: string
  aliasPhrases: string[]
  secondary: string[]
}

const cache = new WeakMap<object, Indexed>()

function indexOf<T extends object>(item: T, doc: (t: T) => SearchDoc): Indexed {
  const hit = cache.get(item)
  if (hit) return hit
  const d = doc(item)
  const nameTerms = terms(d.name)
  const aliasTerms = (d.aliases ?? []).flatMap(terms)
  const primary = [...new Set([...nameTerms, ...aliasTerms])]
  const ix: Indexed = {
    name: normalize(d.name),
    nameTerms,
    primary,
    compact: [d.name, ...(d.aliases ?? [])].map((s) => normalize(s).replace(/ /g, '')).join('|'),
    aliasPhrases: (d.aliases ?? []).map((a) => terms(a).join(' ')),
    secondary: [...new Set((d.context ?? []).flatMap(terms))],
  }
  cache.set(item, ix)
  return ix
}

/** 3 mot exact, 2 début de mot, 1.2 morceau de mot ; en mode tolérant, 1 à une faute près. */
function wordScore(w: string, toks: string[], compact: string, fuzzy: boolean): number {
  let best = 0
  for (const t of toks) {
    if (t === w) return 3
    if (t.startsWith(w)) best = Math.max(best, 2)
    else if (w.length >= 5 && t.includes(w)) best = Math.max(best, 1.2)
  }
  // Mots collés (« pullover » pour « pull-over ») : assez long pour ne pas chevaucher deux mots par hasard.
  if (!best && w.length >= 6 && compact.includes(w)) best = 1.2
  if (best || !fuzzy || w.length < 4) return best
  const max = w.length >= 6 ? 2 : 1
  for (const t of toks) {
    if (editDistance(w, t, max) <= max) return 1
    // Mot en cours de frappe avec une faute : on compare au début du mot (une lettre de plus ou de moins).
    if (t.length > w.length && w.length >= 5 && editDistance(w, t.slice(0, w.length + 1), max) <= max) best = 0.6
  }
  return best
}

/** Contexte (rayon, muscle, matériel) : le mot entier seulement, pour ne pas noyer les résultats. */
function contextScore(w: string, toks: string[], fuzzy: boolean): number {
  if (toks.includes(w)) return 3
  return fuzzy && w.length >= 5 && toks.some((t) => editDistance(w, t, 1) <= 1) ? 1 : 0
}

export interface SearchOptions<T> {
  /** Bonus de classement propre à l'élément (aliments perso, recettes…). */
  boost?: (t: T) => number
  limit?: number
}

/**
 * Éléments dont chaque mot de la requête se retrouve dans le nom, un synonyme ou le contexte,
 * les meilleurs d'abord.
 */
export function search<T extends object>(query: string, items: T[], doc: (t: T) => SearchDoc, opts: SearchOptions<T> = {}): T[] {
  const words = normalize(query).split(' ').filter(Boolean)
  if (!words.length) return []
  let required = words.filter((w) => !STOP.has(w)).map(stem)
  // Requête faite seulement de petits mots (« le » en tapant « leg ») : on les cherche quand même.
  if (!required.length) required = words
  const q = required.join(' ')

  const run = (fuzzy: boolean) => {
    const out: { t: T; score: number }[] = []
    for (const t of items) {
      const ix = indexOf(t, doc)
      let score = 0
      let ok = true
      for (const w of required) {
        const p = wordScore(w, ix.primary, ix.compact, fuzzy)
        const s = Math.max(p, 0.45 * contextScore(w, ix.secondary, fuzzy))
        if (!s) {
          ok = false
          break
        }
        score += s
        // Trouvé dans le nom lui-même (pas seulement dans un synonyme) : un peu devant.
        if (p && wordScore(w, ix.nameTerms, '', fuzzy) >= p) score += 0.6
      }
      if (!ok) continue
      const nameQ = ix.nameTerms.join(' ')
      if (nameQ === q) score += 4.5
      else if (nameQ.startsWith(q)) score += 3
      else if (ix.aliasPhrases.some((a) => a.startsWith(q))) score += 2.5
      else if (ix.nameTerms[0]?.startsWith(required[0])) score += 1.5
      score -= ix.name.length / 60
      score += opts.boost?.(t) ?? 0
      out.push({ t, score })
    }
    return out
  }

  // Rien de net : on retente en tolérant une faute de frappe par mot (« bananne », « tracton »).
  let found = run(false)
  if (!found.length) found = run(true)
  found.sort((a, b) => b.score - a.score)
  return (opts.limit ? found.slice(0, opts.limit) : found).map((f) => f.t)
}
