export const DIMENSIONS = 256;
const STOP = new Set(["de", "da", "do", "das", "dos", "com", "para", "em", "um", "uma", "the", "and", "for", "with"]);

/** FNV-1a: distribui cada termo por uma posição do vetor. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Embedding local por "feature hashing" de palavras e trigramas. Compara o texto escrito, não o
 * significado ("caneca" e "xícara" não se aproximam). Para semântica, troque por um modelo.
 */
export function embed(name: string, description: string): number[] {
  const v = new Array<number>(DIMENSIONS).fill(0);
  const add = (term: string, weight: number) => { const i = hash(term) % DIMENSIONS; v[i] = v[i]! + weight; };
  for (const [text, weight] of [[name, 3], [description, 1]] as const) {
    const words = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));
    for (const w of words) {
      add(w, weight);
      for (let i = 0; i + 3 <= w.length; i++) add(`#${w.slice(i, i + 3)}`, weight * 0.3);
    }
  }
  const norm = Math.hypot(...v);
  if (!norm) { v[0] = 1; return v; } // vetor nulo não tem distância de cosseno
  return v.map((x) => x / norm);
}
