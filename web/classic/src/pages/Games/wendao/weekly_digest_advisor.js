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

// Only the modal and its share text use display defaults. Missing fields are
// never evidence of missed activities in the advisor.
export const DIGEST_DEFAULTS = Object.freeze({
  week: '',
  realm: 0,
  layer: 0,
  title: '',
  seals: 0,
  tower_week: 0,
  tower_best: 0,
  codex_done: 0,
  codex_total: 50,
  road_points: 0,
  road_max_points: 1000,
  road_tier: 0,
  activity: 0,
  activity_max: 100,
  spirit_tree_level: 0,
  sect_name: '',
  sect_hall: 0,
  sect_disciples: 0,
  expedition_clears: 0,
  manuals: 0,
  alliance_name: '',
  alliance_level: 0,
  alliance_contribution: 0,
  alliance_week_damage: 0,
  alliance_week_attacks: 0,
  verdict: 'steady',
});

const verdicts = ['breakthrough', 'tower', 'sect', 'beast', 'steady'];
const fields = Object.keys(DIGEST_DEFAULTS);
// RoadPointsStep in pkg/wendao/road.go. Only use this milestone if the
// digest confirms both the current pass size and the tier reached.
const ROAD_STEP = 100;

// WeeklyDigest is flat. Never enumerate the input or coerce external values.
// Isolate a broken getter to its own field, including proxy descriptor traps.
export function readWeeklyDigest(source) {
  const snapshot = Object.create(null);
  if (!source || typeof source !== 'object') return snapshot;
  try {
    if (Array.isArray(source)) return snapshot;
  } catch {
    return snapshot; // Revoked proxy
  }
  for (const key of fields) {
    try {
      if (!Object.hasOwn(source, key)) continue;
      const value = source[key];
      if (typeof DIGEST_DEFAULTS[key] === 'number') {
        if (Number.isSafeInteger(value) && value >= 0) snapshot[key] = value;
      } else if (key === 'verdict') {
        if (verdicts.includes(value)) snapshot[key] = value;
      } else if (typeof value === 'string' && value.length <= 128) {
        snapshot[key] = value.trim();
      }
    } catch {
      // Keep the other independent parts of the digest usable.
    }
  }
  return snapshot;
}

export function deriveWeeklyDigestAdvisor(digest) {
  const data = readWeeklyDigest(digest);
  const highlights = [];
  const gaps = [];
  const priorities = [];
  const { tower_week: floor, tower_best: best } = data;
  const { alliance_week_attacks: attacks, alliance_week_damage: damage } = data;

  // These are the two weekly records. No floor history does not imply the
  // tower is unlocked, and an unaffiliated player has zero attacks as well.
  if (floor !== undefined && best !== undefined && floor <= best) {
    if (floor > 0) highlights.push({ kind: 'tower', floor, best });
    if (floor === 0) gaps.push({ kind: 'noFloor' });
    else if (floor < best) gaps.push({ kind: 'behind', n: best - floor });
    if (floor === 0 && best > 0) priorities.push({ kind: 'climb', best });
  }
  if (attacks > 0 && damage !== undefined) {
    highlights.push({ kind: 'alliance', attacks, damage });
  } else if (
    attacks === 0 &&
    damage === 0 &&
    (data.alliance_name || data.alliance_level > 0)
  ) {
    gaps.push({ kind: 'noAttack' });
    priorities.push({ kind: 'attack' });
  }
  if (floor > 0 && floor < best) priorities.push({ kind: 'climb', best });

  // Activity is daily, the pass is monthly and the codex is cumulative.
  // After weekly gaps, prefer the least complete track, breaking ties in
  // favour of shorter cycles. Never carry today's deficit into next week.
  const tracks = [
    { kind: 'activity', done: data.activity, total: data.activity_max },
    { kind: 'road', done: data.road_points, total: data.road_max_points },
    { kind: 'codex', done: data.codex_done, total: data.codex_total },
  ].filter(
    ({ done, total }) => done !== undefined && total > 0 && done <= total,
  );
  // Compare fractions exactly. Distinct ratios near 1 can round to the same
  // Number even when both counts are safe integers.
  tracks.sort((a, b) =>
    Number(BigInt(a.done) * BigInt(b.total) - BigInt(b.done) * BigInt(a.total)),
  );
  for (const track of tracks) {
    if (track.done === track.total) {
      highlights.push(track);
      continue;
    }
    if (
      track.kind === 'road' &&
      track.total === DIGEST_DEFAULTS.road_max_points &&
      data.road_tier === Math.floor(track.done / ROAD_STEP)
    ) {
      const tier = data.road_tier + 1;
      gaps.push({ kind: 'roadTier', tier, n: tier * ROAD_STEP - track.done });
    } else {
      gaps.push(track);
    }
    priorities.push({ kind: track.kind });
  }
  if (floor === 0 && best === 0) priorities.push({ kind: 'unlock' });
  if (!priorities.length && highlights.length)
    priorities.push({ kind: 'maintain' });
  return { highlights, gaps, priorities: priorities.slice(0, 3) };
}
