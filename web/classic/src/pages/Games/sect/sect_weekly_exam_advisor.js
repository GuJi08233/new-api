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

import { isoWeekFor } from '../wendao/daily_planner';

// WeeklyExamView awards five points per settlement, up to four per subject.
const subjects = Object.freeze([
  'garden',
  'study',
  'patrol',
  'alchemy',
  'affairs',
]);
const thresholds = Object.freeze([30, 60, 100]);
const each = 5;
const cap = 20;
const day = 86400;

const record = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const frozenRecord = (fields) => Object.freeze({ __proto__: null, ...fields });

function own(source, key, fallback) {
  if (Object.hasOwn(source, key)) return source[key];
  // Only absent optional flags have a default. Never consult an inherited getter.
  return key in source ? undefined : fallback;
}

function examTiers(rows, score) {
  if (!Array.isArray(rows) || rows.length !== thresholds.length) return null;
  const tiers = [];
  const seen = new Set();
  let lowerTierFull = false;
  for (const [index, threshold] of thresholds.entries()) {
    const row = own(rows, index);
    if (!record(row) || seen.has(row)) return null;
    seen.add(row);
    const claimed = own(row, 'claimed');
    const claimable = own(row, 'claimable');
    const full = own(row, 'full', false);
    const gap = Math.max(0, threshold - score);
    // Storage may already be full below the threshold. A claim, however,
    // requires agreement between the score and all three server flags.
    const ready = gap === 0 && claimed === false && full === false;
    if (
      own(row, 'tier') !== index ||
      own(row, 'threshold') !== threshold ||
      typeof claimed !== 'boolean' ||
      typeof full !== 'boolean' ||
      (claimed && (gap > 0 || full)) ||
      // Each larger reward contains at least as much of every resource.
      // WeeklyExamView skips the capacity check for already claimed tiers.
      (lowerTierFull && !claimed && !full) ||
      claimable !== ready
    ) {
      return null;
    }
    if (full) lowerTierFull = true;
    tiers.push(frozenRecord({ threshold, gap, claimed, full, ready }));
  }
  return Object.freeze(tiers);
}

export function deriveSectWeeklyExamAdvisor(exam, weekKey) {
  try {
    if (!record(exam)) return null;
    const week = own(exam, 'week');
    const reset = own(exam, 'reset_at');
    if (
      typeof week !== 'string' ||
      !/^\d{4}-W\d{2}$/.test(week) ||
      (weekKey !== undefined && weekKey !== week) ||
      !Number.isSafeInteger(reset) ||
      reset <= 0 ||
      reset % day !== 0 ||
      own(exam, 'clock_stale', false) !== false
    ) {
      return null;
    }
    // The Sunday before the UTC Monday reset belongs to the exam's ISO year,
    // including week 53 when that Sunday falls in January.
    const sunday = new Date((reset - day) * 1000);
    if (
      sunday.getUTCDay() !== 0 ||
      isoWeekFor(sunday.toISOString().slice(0, 10)) !== week
    ) {
      return null;
    }

    const score = own(exam, 'score');
    const sources = own(exam, 'sources');
    if (!Array.isArray(sources) || sources.length !== subjects.length)
      return null;
    const missing = [];
    const seen = new Set();
    let total = 0;
    for (const [index, key] of subjects.entries()) {
      const source = own(sources, index);
      if (!record(source) || seen.has(source)) return null;
      seen.add(source);
      const points = own(source, 'points');
      if (
        own(source, 'key') !== key ||
        own(source, 'each') !== each ||
        own(source, 'max_points') !== cap ||
        !Number.isSafeInteger(points) ||
        points < 0 ||
        points > cap ||
        points % each !== 0
      ) {
        return null;
      }
      total += points;
      if (points < cap) missing.push({ key, gap: cap - points });
    }
    if (total !== score) return null;
    const tiers = examTiers(own(exam, 'tiers'), score);
    if (!tiers) return null;

    // Equal points per settlement: filling the largest gaps first uses the
    // fewest subjects. Ties keep the card order. Stop exactly at the next tier.
    const next = tiers.find((tier) => tier.gap > 0) ?? null;
    const actions = next ? next.gap / each : 0;
    let needed = actions;
    missing.sort((a, b) => b.gap - a.gap);
    const route = missing.map(({ key, gap }) => {
      const remaining = gap / each;
      const suggested = Math.min(remaining, needed);
      needed -= suggested;
      return frozenRecord({ key, gap, remaining, suggested });
    });
    return frozenRecord({
      week,
      score,
      tiers,
      next,
      actions,
      route: Object.freeze(route),
    });
  } catch {
    // An unreadable field invalidates the entire preview, including readiness.
    return null;
  }
}
