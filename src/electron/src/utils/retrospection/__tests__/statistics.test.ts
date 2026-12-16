import { expect, test } from '@jest/globals';
import { mannWhitneyU, normalCdf } from '../statistics';

test('approximates the standard normal distribution', () => {
  expect(normalCdf(0)).toBeCloseTo(0.5, 6);
  expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
  expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
});

// Reference values from scipy.stats.mannwhitneyu(a, b, method='asymptotic').
test('matches SciPy for the two-sided Mann-Whitney U test', () => {
  expect(mannWhitneyU([5, 6, 6, 5, 7, 4, 6], [3, 4, 4, 5, 3, 2])).toBeCloseTo(0.0109, 4);
  expect(mannWhitneyU([4, 4, 5, 5, 5, 4, 3, 4], [4, 5, 4, 4, 5, 3, 4, 4])).toBeCloseTo(0.7234, 4);
  expect(mannWhitneyU([1, 2, 3], [4, 5, 6])).toBeCloseTo(0.0809, 4);
});

test('returns 1 without a difference to test', () => {
  expect(mannWhitneyU([3, 3, 3], [3, 3, 3])).toBe(1);
  expect(mannWhitneyU([], [1, 2])).toBe(1);
});
