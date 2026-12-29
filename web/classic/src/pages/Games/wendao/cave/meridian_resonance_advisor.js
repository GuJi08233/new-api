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
  DEFAULT_RESONANCE_RULES,
  MAX_MERIDIAN_LEVEL,
  MERIDIAN_IDS,
  RESONANCE_BONUS_KEYS,
  meridianLevel,
  resonanceAt,
} from './meridian_codex';

const chartOwners = new WeakMap();
const maxLevel = MAX_MERIDIAN_LEVEL * MERIDIAN_IDS.length;

function record(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

// HeroView and its sheet can alias the same objects. Cache failures as well as
// values for this read only. Never enumerate or spread an untrusted snapshot.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (source === null || typeof source !== 'object') return;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      try {
        fields.set(
          key,
          Object.hasOwn(source, key) ? (source[key] ?? null) : undefined,
        );
      } catch {
        fields.set(key, null);
      }
    }
    return fields.get(key);
  };
}

// Copy only bounded, own array slots. A snapshot may supply a sparse array,
// a revoked proxy or a list with a hostile iterator.
function snapshotList(value, limit, read) {
  try {
    if (!Array.isArray(value)) return null;
  } catch {
    return null;
  }
  const length = read(value, 'length');
  if (!Number.isSafeInteger(length) || length < 0 || length > limit)
    return null;
  return Array.from({ length }, (_, index) => read(value, String(index)));
}

function reportedSets(current, read) {
  const supplied = read(current, 'sets');
  const byId = new Map();
  if (supplied === undefined) return byId;
  const sets = snapshotList(supplied, DEFAULT_RESONANCE_RULES.length, read);
  if (!sets) return null;
  for (const entry of sets) {
    const set = record(entry);
    const id = read(set, 'id');
    const rule = DEFAULT_RESONANCE_RULES.find((item) => item.id === id);
    if (!rule || byId.has(id)) return null;
    const { required, target } = rule;
    const members = snapshotList(read(set, 'required'), required.length, read);
    const progress = read(set, 'progress');
    if (
      !members ||
      !required.every((key) => members.includes(key)) ||
      read(set, 'target') !== target ||
      !Number.isSafeInteger(progress) ||
      progress < 0 ||
      progress > target
    )
      return null;
    const { stage, state } = resonanceAt(rule, progress);
    const active = stage > 0;
    const reportedStage = read(set, 'stage');
    const unlocked = read(set, 'unlocked');
    const master = read(set, 'master');
    if (
      read(set, 'state') !== state ||
      (reportedStage !== undefined && reportedStage !== stage) ||
      (unlocked !== undefined && unlocked !== active) ||
      (master !== undefined &&
        master !== (id === 'grand_cycle' && state === 'grand'))
    )
      return null;
    byId.set(id, set);
  }
  return byId;
}

// Without a level map, a set only establishes a lower bound for its members.
// Count shared meridians once and never infer a route from these bounds.
function reportedTotal(current, sets, read) {
  if (!sets) return null;
  const legacy = read(current, 'total_levels');
  let total = read(current, 'total_level');
  if (total === undefined) total = legacy === undefined ? 0 : legacy;
  if (
    !Number.isSafeInteger(total) ||
    (legacy !== undefined && legacy !== total)
  )
    return null;
  for (const key of ['max_level', 'max_levels']) {
    const max = read(current, key);
    if (max !== undefined && max !== maxLevel) return null;
  }

  const cycle = sets.get('grand_cycle');
  const master = read(current, 'master');
  if (master !== undefined && master !== (read(cycle, 'state') === 'grand'))
    return null;
  if (cycle && sets.size !== DEFAULT_RESONANCE_RULES.length) return null;
  const floor = read(cycle, 'progress') ?? 0;
  let minimum = floor * MERIDIAN_IDS.length;
  let maximum = maxLevel;
  let hasLowestPair = false;
  for (const { id, required, target } of DEFAULT_RESONANCE_RULES) {
    if (id === 'grand_cycle' || !sets.has(id)) continue;
    const progress = read(sets.get(id), 'progress');
    if (progress < floor) return null;
    minimum += (progress - floor) * required.length;
    maximum -= target - progress;
    if (progress === floor) hasLowestPair = true;
  }
  // If no pair contains the cycle minimum, a Wei meridian must have it.
  if (cycle && !hasLowestPair) maximum -= MAX_MERIDIAN_LEVEL - floor;
  return total >= minimum && total <= maximum ? total : null;
}

// The chart already needs the current state when the advisor is closed.
// Resolve it once for both views, leaving all planning until disclosure.
export function readMeridianResonance(hero) {
  const read = snapshotReader();
  const source = record(hero);
  const sheet = read(source, 'sheet');
  let direct = read(source, 'meridians');
  // Only an absent field permits a legacy fallback. A failed getter or a
  // malformed map must not resurrect an older, possibly pre-reset snapshot.
  if (direct === undefined) {
    let legacy = read(source, 'meridian_summary');
    if (legacy === undefined) legacy = read(record(sheet), 'meridian');
    if (legacy !== undefined) direct = read(record(legacy), 'levels') ?? null;
  }
  const raw = record(direct);
  let reliable = Boolean(source && (raw || direct === undefined));
  const levels = Object.create(null);
  const clipped = [];
  for (const id of MERIDIAN_IDS) {
    const value = read(raw, id);
    if (
      value !== undefined &&
      (!Number.isSafeInteger(value) || value < 0 || value > MAX_MERIDIAN_LEVEL)
    )
      reliable = false;
    levels[id] = Number.isSafeInteger(value) ? meridianLevel(value) : 0;
    if (levels[id] === MAX_MERIDIAN_LEVEL && value !== levels[id])
      clipped.push(id);
  }
  // Keep Go's clamping for legacy progress, but never certify a full set
  // from a clipped value. Apply this before computing totals or bonuses so
  // the chart, every overlapping set and the advisor agree.
  if (clipped.length) {
    const fullSets = DEFAULT_RESONANCE_RULES.filter(({ required, target }) =>
      required.every((key) => levels[key] === target),
    );
    for (const id of clipped) {
      if (fullSets.some(({ required }) => required.includes(id)))
        levels[id] = 0;
    }
  }

  let snapshot = read(source, 'meridian_resonance');
  if (snapshot === undefined)
    snapshot = read(record(sheet), 'meridian_resonance');
  const current = record(snapshot);
  const reported = reportedSets(current, read);
  const suppliedSummary = read(current, 'summary');
  const bonuses = record(suppliedSummary);
  const hasSummary = RESONANCE_BONUS_KEYS.some(
    (key) => read(bonuses, key) !== undefined,
  );
  const aggregate =
    !raw &&
    reliable &&
    (sheet === undefined || record(sheet)) &&
    (snapshot === undefined || current) &&
    (suppliedSummary === undefined || bonuses)
      ? reportedTotal(current, reported, read)
      : null;

  const summary = Object.create(null);
  const sets = DEFAULT_RESONANCE_RULES.map((rule) => {
    const { id, required, target } = rule;
    const set = reported?.get(id);
    const supplied = read(set, 'progress');
    const progress =
      aggregate !== null && set
        ? supplied
        : Math.min(...required.map((key) => levels[key]));
    const { stage, state, bonus: effects } = resonanceAt(rule, progress);
    const suppliedBonus =
      supplied === progress ? record(read(set, 'bonus')) : undefined;
    const bonus = Object.create(null);
    for (const [key, base] of Object.entries(effects)) {
      const value = read(suppliedBonus, key);
      const amount =
        Number.isSafeInteger(value) && value > 0 && value <= 100 ? value : base;
      bonus[key] = amount;
      // The summary is the sum of the validated active sets, never an override.
      summary[key] = (summary[key] ?? 0) + amount;
    }
    return Object.freeze({
      id,
      required,
      target,
      progress,
      stage,
      state,
      bonus,
    });
  });
  const chart = Object.freeze({
    levels: Object.freeze(levels),
    sets: Object.freeze(sets),
    summary,
    total_level:
      aggregate ?? MERIDIAN_IDS.reduce((sum, id) => sum + levels[id], 0),
    max_level: maxLevel,
    master: sets.some(
      ({ id, state }) => id === 'grand_cycle' && state === 'grand',
    ),
    canPlan: raw ? reliable : aggregate === 0 && !hasSummary,
  });
  chartOwners.set(chart, hero);
  return chart;
}

export function deriveMeridianResonanceAdvisor(hero, chart) {
  const { levels, sets, canPlan } =
    chartOwners.has(chart) &&
    (hero === undefined || chartOwners.get(chart) === hero)
      ? chart
      : readMeridianResonance(hero);
  const active = sets.filter((set) => set.stage > 0).length;
  const grand = sets.filter((set) => set.stage === 2).length;
  const nodes = MERIDIAN_IDS.map((id) => ({
    id,
    level: levels[id],
    active: 0,
    needed: 0,
  }));
  const plans = sets.map(({ id, required, progress, target, state, stage }) => {
    const goal = stage === 0 ? 1 : target;
    const next = stage === 2 ? null : stage === 0 ? 'nascent' : 'grand';
    const steps = [];
    let gap = 0;
    for (const node of nodes) {
      if (!required.includes(node.id)) continue;
      if (stage > 0) node.active++;
      if (!canPlan || !next || node.level >= goal) continue;
      node.needed++;
      gap += goal - node.level;
      steps.push({ id: node.id, from: node.level, to: goal });
    }
    steps.sort((a, b) => a.from - b.from);
    return {
      id,
      progress,
      state,
      next,
      goal,
      gap: canPlan ? gap : null,
      steps,
    };
  });
  // Each route is independent. Shared levels may advance several sets at once.
  // Stable ties follow the codex order, including the two Wei meridians.
  if (canPlan)
    plans.sort((a, b) => Number(!a.next) - Number(!b.next) || a.gap - b.gap);
  return {
    active,
    grand,
    complete: canPlan && grand === sets.length,
    canPlan,
    plans,
    next: canPlan && plans[0].next ? plans[0] : null,
    nodes: canPlan ? nodes : [],
  };
}
