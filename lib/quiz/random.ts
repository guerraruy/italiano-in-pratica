/** A source must return a finite number in [0, 1), like Math.random. */
export type RandomSource = () => number;

export function randomIndex(length: number, random: RandomSource): number {
  if (!Number.isSafeInteger(length) || length < 1) throw new Error("La raccolta da cui scegliere è vuota o non valida.");
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error("La sorgente casuale deve restituire un valore tra 0 incluso e 1 escluso.");
  return Math.floor(value * length);
}

/** Fisher–Yates: never changes the input; unbiased for a uniform random source. */
export function shuffle<T>(items: readonly T[], random: RandomSource = Math.random): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = randomIndex(index + 1, random);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}
