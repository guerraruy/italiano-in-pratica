import { type RandomSource } from "./random";

export const ATTEMPT_SIZES = [12, 24, 48, "all"] as const;
export type AttemptSize = typeof ATTEMPT_SIZES[number];

/** A bounded search over at most target/6 + 1 count pairs, never subsets.
 * Each complete personal combination costs six; each impersonal one costs one. */
export function feasiblePersonalCounts(personal: number, impersonal: number, target: number) {
  const counts: number[] = [];
  for (let p = 0; p <= Math.min(personal, Math.floor(target / 6)); p++) {
    if (target - 6 * p <= impersonal) counts.push(p);
  }
  return counts;
}
export function availableAttemptSizes(sizes: readonly number[]) {
  const personal = sizes.filter(size => size === 6).length;
  const impersonal = sizes.filter(size => size === 1).length;
  if (sizes.includes(4)) return ATTEMPT_SIZES.filter(size => size === "all" || canSelectCombinations(sizes, size));
  if (!sizes.length || personal + impersonal !== sizes.length) return [];
  return ATTEMPT_SIZES.filter(size => size === "all" || feasiblePersonalCounts(personal, impersonal, size).length > 0);
}
export function defaultAttemptSize(available: readonly AttemptSize[]): AttemptSize {
  return available.includes(24) ? 24 : available.includes(12) ? 12 : "all";
}
export function sampleCombinationCounts(personal: number, impersonal: number, size: number, random: RandomSource) {
  const feasible = feasiblePersonalCounts(personal, impersonal, size);
  if (!feasible.length) throw new Error("Numero di domande non disponibile con i filtri selezionati.");
  // Equal expected inclusion per combination (and therefore per question slot):
  // E[p]/personal = E[i]/impersonal = size / eligible slot count.
  // Integer feasibility can force a boundary split, e.g. only one spare form.
  const ideal = size * personal / (6 * personal + impersonal);
  const lower = [...feasible].reverse().find(p => p <= ideal) ?? feasible[0];
  const upper = feasible.find(p => p >= ideal) ?? feasible[feasible.length - 1];
  if (lower === upper) return { personal: lower, impersonal: size - lower * 6 };
  const draw = random();
  if (!Number.isFinite(draw) || draw < 0 || draw >= 1) throw new Error("La sorgente casuale deve restituire un valore tra 0 incluso e 1 escluso.");
  const p = draw < (ideal - lower) / (upper - lower) ? upper : lower;
  return { personal: p, impersonal: size - p * 6 };
}

/** Bounded subset-sum table for whole 6/4/1 blocks; target never exceeds 48.
 * Shuffle blocks first, then choose a feasible include/skip branch. Blocks of
 * equal cost are exchangeable. Legacy 6/1 proportional sampling stays intact. */
function reachable(sizes: readonly number[], target: number) {
  const table = Array.from({ length: sizes.length + 1 }, () => Array<boolean>(target + 1).fill(false));
  table[sizes.length][0] = true;
  for (let i = sizes.length - 1; i >= 0; i--) for (let sum = 0; sum <= target; sum++) {
    table[i][sum] = table[i + 1][sum] || (sum >= sizes[i] && table[i + 1][sum - sizes[i]]);
  }
  return table;
}
export function canSelectCombinations(sizes: readonly number[], target: number) {
  return sizes.length > 0 && sizes.every(s => s === 1 || s === 4 || s === 6) && reachable(sizes, target)[0][target];
}
export function sampleWholeCombinations<T extends { size: number }>(blocks: readonly T[], target: number, random: RandomSource): T[] {
  const table = reachable(blocks.map(b => b.size), target);
  if (!table[0][target]) throw new Error("Numero di domande non disponibile con i filtri selezionati.");
  const selected: T[] = [];
  let remaining = target;
  blocks.forEach((block, i) => {
    const include = remaining >= block.size && table[i + 1][remaining - block.size];
    const skip = table[i + 1][remaining];
    if (include && (!skip || random() < 0.5)) { selected.push(block); remaining -= block.size; }
  });
  return selected;
}
