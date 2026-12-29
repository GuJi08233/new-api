/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import {
  EQUIP_SLOTS,
  GEAR_AFFIX_COUNTS,
  MAX_GEAR_ENHANCE,
  ownGearField,
} from '../cave/text';

// pkg/wendao/gear_rating.go scores the largest same-element group only.
const SET_POINTS = Object.freeze([0, 0, 5, 7, 10]);
const SLOTS = EQUIP_SLOTS.length;
const MAX_QUALITY = GEAR_AFFIX_COUNTS.length - 1;
const within = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;

// Quality also determines the denominator of affix coverage. Order doesn't
// matter, so there are at most 70 combinations of four equipped artifacts.
function* qualityProfiles(slots, first = 0, sum = 0, required = 0) {
  if (!slots) {
    yield { sum, required };
    return;
  }
  for (let q = first; q <= MAX_QUALITY; q++) {
    yield* qualityProfiles(
      slots - 1,
      q,
      sum + q,
      required + GEAR_AFFIX_COUNTS[q],
    );
  }
}

// GearRating omits the quality and infusion sums. Keep the possibilities
// consistent with both rounded coverage and the final score. Project one
// term at a time, rounding down only after summing the weighted terms.
function ratingGains(score, slots, pieces, coverage) {
  const gains = Object.create(null);
  const missing = { min: Infinity, max: 0 };
  const set = SET_POINTS[pieces];
  const affix = coverage * 20;
  const qualityCap = (slots * 100 * 45) / SLOTS;
  const enhanceCap = (slots * 100 * 25) / SLOTS;
  for (const { sum, required } of qualityProfiles(slots)) {
    // At most twelve affixes, so each possible count rounds to a distinct %.
    const have = Math.round((coverage * required) / 100);
    if (Math.round((have * 100) / required) !== coverage) continue;
    const quality = Math.floor((sum * 100) / (SLOTS * MAX_QUALITY)) * 45;
    for (let e = 0; e <= slots * MAX_GEAR_ENHANCE; e++) {
      const enhance = Math.floor((e * 100) / (SLOTS * MAX_GEAR_ENHANCE)) * 25;
      const total = quality + enhance + affix;
      if (Math.floor(total / 100) + set !== score) continue;

      missing.min = Math.min(missing.min, required - have);
      missing.max = Math.max(missing.max, required - have);
      for (const [key, delta] of [
        ['quality', qualityCap - quality],
        ['enhance', enhanceCap - enhance],
        ['affix', 2000 - affix],
      ]) {
        const gain = Math.floor((total + delta) / 100) + set - score;
        const range = (gains[key] ??= { min: gain, max: gain });
        range.min = Math.min(range.min, gain);
        range.max = Math.max(range.max, gain);
      }
    }
  }
  if (!gains.quality) return null;
  const remaining = SET_POINTS[SLOTS] - set;
  gains.set = { min: remaining, max: remaining };
  for (const range of Object.values(gains)) Object.freeze(range);
  return { gains: Object.freeze(gains), missing: Object.freeze(missing) };
}

// A compact card can still show the right grade from the score alone.
const tiers = [
  Object.freeze({ grade: 'C', nextGrade: 'B', target: 50 }),
  Object.freeze({ grade: 'B', nextGrade: 'A', target: 75 }),
  Object.freeze({ grade: 'A', nextGrade: 'S', target: 90 }),
  Object.freeze({ grade: 'S', nextGrade: null, target: 100 }),
];

export function gearRatingTier(score) {
  if (!within(score, 100)) return null;
  return tiers.find((tier) => score < tier.target || !tier.nextGrade);
}

export function gearRatingRecommendation(score, slots, pieces, coverage) {
  if (
    !within(score, 100) ||
    !within(slots, SLOTS) ||
    !within(pieces, slots) ||
    !within(coverage, 100) ||
    (!slots && (score || coverage))
  )
    return null;

  if (!slots) return 'equip_empty_slot';
  if (pieces < 2) return 'complete_2pc_set';
  if (pieces < SLOTS) return 'complete_4pc_set';
  if (score === 100 && coverage === 100) return 'all_optimal';
  return 'upgrade_lowest_slot';
}

export function deriveGearRatingAdvisor(rating) {
  const score = ownGearField(rating, 'score');
  const slots = ownGearField(rating, 'equipped_slots');
  const pieces = ownGearField(rating, 'best_set_pieces');
  const coverage = ownGearField(rating, 'affix_coverage');
  const tier = gearRatingTier(score);
  const expected = gearRatingRecommendation(score, slots, pieces, coverage);
  if (!tier || !expected) return null;
  // Compact snapshots can omit labels. Unreadable or contradictory labels
  // must not produce a goal that disagrees with the visible rating.
  const grade = ownGearField(rating, 'grade', null);
  const recommendation = ownGearField(rating, 'recommendation', null);
  if (grade !== undefined && grade !== tier.grade) return null;
  if (recommendation !== undefined && recommendation !== expected) return null;

  const estimate = slots ? ratingGains(score, slots, pieces, coverage) : null;
  if (slots && !estimate) return null;

  const nextSet = Math.min(SLOTS, Math.max(2, pieces + 1));
  const needed = nextSet - pieces;
  const priorities = [];
  if (slots < SLOTS) priorities.push('slots');
  if (estimate) {
    const { gains, missing } = estimate;
    // Start with the smaller visible gap. For the two inferred upgrades,
    // favor the larger minimum gain, then infusion on a tie.
    if (needed && needed < missing.min) priorities.push('set');
    if (missing.min) priorities.push('affix');
    if (needed && needed >= missing.min) priorities.push('set');
    const upgrades =
      gains.quality.min > gains.enhance.min
        ? ['quality', 'enhance']
        : ['enhance', 'quality'];
    for (const key of upgrades) {
      if (gains[key].max > 0) priorities.push(key);
    }
  }

  return Object.freeze({
    nextGrade: tier.nextGrade,
    gap: tier.target - score,
    empty: SLOTS - slots,
    coverage,
    nextSet,
    needed,
    setGain: SET_POINTS[nextSet] - SET_POINTS[pieces],
    gains: estimate?.gains ?? null,
    missing: estimate?.missing ?? null,
    priorities: Object.freeze(priorities.slice(0, 3)),
  });
}
