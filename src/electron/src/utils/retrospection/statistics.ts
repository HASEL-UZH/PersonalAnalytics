/**
 * Small statistics helpers for the retrospection. Self-report answers are ordinal (Likert), so
 * groups are compared with a rank-based test rather than a t-test.
 */

/** Standard normal cumulative distribution (Abramowitz–Stegun 7.1.26, error < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * Two-sided p-value of the Mann-Whitney U test (normal approximation with tie and continuity
 * correction, as in SciPy's `mannwhitneyu(method='asymptotic')`). Returns 1 when a group is empty
 * or all values are tied.
 */
export function mannWhitneyU(a: number[], b: number[]): number {
  const n1 = a.length;
  const n2 = b.length;
  if (!n1 || !n2) return 1;
  const values = [
    ...a.map((value) => ({ value, inA: true })),
    ...b.map((value) => ({ value, inA: false }))
  ].sort((x, y) => x.value - y.value);

  // Average ranks for ties; collect tie sizes for the variance correction.
  let rankSumA = 0;
  let tieCorrection = 0;
  for (let i = 0; i < values.length;) {
    let j = i;
    while (j + 1 < values.length && values[j + 1].value === values[i].value) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (values[k].inA) rankSumA += rank;
    const ties = j - i + 1;
    tieCorrection += ties ** 3 - ties;
    i = j + 1;
  }

  const n = n1 + n2;
  const u = rankSumA - (n1 * (n1 + 1)) / 2;
  const mean = (n1 * n2) / 2;
  const variance = ((n1 * n2) / 12) * (n + 1 - tieCorrection / (n * (n - 1)));
  if (variance <= 0) return 1;
  const z = Math.max(Math.abs(u - mean) - 0.5, 0) / Math.sqrt(variance);
  return Math.min(1, 2 * (1 - normalCdf(z)));
}
