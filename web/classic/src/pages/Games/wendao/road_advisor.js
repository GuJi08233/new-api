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

// RoadView mirrors pkg/wendao/road.go. Keep this module independent from the
// action panel so malformed display snapshots can never trigger a write.
export const MAX_ROAD_NODES = 64;
export const DEFAULT_ROAD_MAX_POINTS = 1000;
const ROAD_FINAL_TIER = 9;
const ROAD_CLAIM_MASK = (1 << (ROAD_FINAL_TIER + 1)) - 1;

const MISSING = Symbol('missing road field');
const INVALID = Symbol('invalid road field');

const isRecord = (value) => {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
};

const safeInt = (value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= minimum && value <= maximum
    ? value
    : null;

// Every own field is read at most once. This also keeps prototype-inherited
// values and a throwing getter from changing the result on a later pass.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key, fallback = MISSING) => {
    if (
      source === null ||
      (typeof source !== 'object' && typeof source !== 'function')
    )
      return fallback;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      try {
        fields.set(key, Object.hasOwn(source, key) ? source[key] : MISSING);
      } catch {
        fields.set(key, INVALID);
      }
    }
    const value = fields.get(key);
    return value === MISSING ? fallback : value;
  };
}

function readArray(raw, read) {
  try {
    if (!Array.isArray(raw)) return null;
    const length = safeInt(read(raw, 'length'), 0, MAX_ROAD_NODES);
    if (length === null) return null;
    const values = [];
    for (let index = 0; index < length; index++) {
      values.push(read(raw, index));
    }
    return values;
  } catch {
    return null;
  }
}

// RoadPanel needs the same tier state for its cards even when the advisor is
// closed. Keep sorting, milestone selection and recommendations out of this read.
function readRoadProgress(road, rules, read, forCards = false) {
  const points = safeInt(read(road, 'points'));
  const maxValue = read(road, 'max_points');
  const maxPoints = safeInt(
    maxValue === MISSING
      ? read(rules, 'max_points', DEFAULT_ROAD_MAX_POINTS)
      : maxValue,
    1,
  );
  const mask = read(road, 'claimed');
  const claimedMask = safeInt(mask === MISSING ? 0 : mask, 0, ROAD_CLAIM_MASK);
  const byId = new Map();
  if (points === null || maxPoints === null || claimedMask === null)
    return { points, maxPoints, tiers: [] };

  const live = read(road, 'tiers', null);
  let rows = live == null ? [] : readArray(live, read);
  const fromRules = rows?.length === 0;
  if (fromRules) rows = readArray(read(rules, 'tiers'), read);
  for (const [index, raw] of (rows ?? []).entries()) {
    if (!isRecord(raw)) continue;
    const tierValue = read(raw, 'tier');
    // Do not turn a display-only id or inferred status into a claim button.
    const id = safeInt(
      !forCards && tierValue === MISSING ? read(raw, 'id') : tierValue,
      0,
      ROAD_FINAL_TIER,
    );
    if (id === null) continue;
    const thresholdValue = read(raw, 'points');
    const threshold = safeInt(thresholdValue, 1, maxPoints);
    // A live card can display explicit state without a threshold. An
    // advisor recommendation or a rules-based unlock always needs one.
    const stateOnly = forCards && !fromRules && thresholdValue === MISSING;
    if (threshold === null && !stateOnly) continue;

    // Static RoadTierSpec rows carry no per-player state.
    const received = Boolean(claimedMask & (1 << id));
    const reached = threshold !== null && points >= threshold;
    const claimed = fromRules
      ? received
      : read(raw, 'claimed', forCards ? MISSING : received);
    const unlocked = fromRules
      ? reached
      : read(raw, 'unlocked', forCards ? MISSING : reached);
    // A later copy cannot settle a disagreement about a live tier.
    if (byId.has(id)) {
      const previous = byId.get(id);
      if (
        previous &&
        (previous.points !== threshold ||
          previous.claimed !== claimed ||
          previous.unlocked !== unlocked)
      )
        byId.set(id, null);
      continue;
    }
    if (
      typeof claimed !== 'boolean' ||
      typeof unlocked !== 'boolean' ||
      (claimed && !unlocked) ||
      (mask !== MISSING && claimed !== received) ||
      (!stateOnly && unlocked !== reached)
    ) {
      byId.set(id, null);
      continue;
    }
    byId.set(id, {
      raw,
      index,
      tier: id,
      points: threshold,
      claimed,
      unlocked,
      gear_drop: read(raw, 'gear_drop') === true,
    });
  }
  return { points, maxPoints, tiers: [...byId.values()].filter(Boolean) };
}

function roadAmounts(raw, read) {
  const amounts = Object.create(null);
  if (!isRecord(raw)) return amounts;
  try {
    for (const key of Object.keys(raw)) {
      const amount = safeInt(read(raw, key), 1);
      if (amount !== null) amounts[key] = amount;
    }
  } catch {
    // A malformed optional reward must not hide the rest of the road.
  }
  return amounts;
}

// Project only card fields. Never spread a server object into a React prop.
export function roadPanelSnapshot(road, rules) {
  const read = snapshotReader();
  const { points, maxPoints, tiers } = readRoadProgress(
    road,
    rules,
    read,
    true,
  );
  const pending = tiers.filter((tier) => tier.unlocked && !tier.claimed);
  const month = read(road, 'month');
  return {
    month: typeof month === 'string' ? month : '',
    gear_ids_exhausted: read(road, 'gear_ids_exhausted') === true,
    points,
    max_points: maxPoints,
    tier: safeInt(read(road, 'tier'), 0, ROAD_FINAL_TIER + 1) ?? 0,
    claimable: read(road, 'claimable') === pending.length ? pending.length : 0,
    sources: roadAmounts(read(rules, 'sources'), read),
    tiers: tiers.map(({ raw, ...tier }) => ({
      ...tier,
      reward: roadAmounts(read(raw, 'reward'), read),
      essence: safeInt(read(raw, 'essence')),
      pills: roadAmounts(read(raw, 'pills'), read),
      rare: roadAmounts(read(raw, 'rare'), read),
    })),
  };
}

// The panel and advisor consume the same stable fields as RoadPanel. Raw
// objects are not spread into the React tree, so a prototype pollution payload
// cannot become a display property or cause an extra getter read.
export function roadAdvisorView(input = {}) {
  const read = snapshotReader();
  const source = isRecord(input) ? input : {};
  const rawHero = read(source, 'hero');
  const rawInfo = read(source, 'info');
  const hero = isRecord(rawHero) ? rawHero : null;
  const info = isRecord(rawInfo) ? rawInfo : null;
  const rawRoad = hero ? read(hero, 'road') : MISSING;
  const rawJourney = info ? read(info, 'journey') : MISSING;
  const road = isRecord(rawRoad) ? rawRoad : null;
  const journey = isRecord(rawJourney) ? rawJourney : null;
  const rawRules = journey ? read(journey, 'road') : MISSING;
  const rules = isRecord(rawRules) ? rawRules : null;
  return {
    road,
    rules,
    journey,
    invalid:
      rawHero === INVALID ||
      rawInfo === INVALID ||
      rawRoad === INVALID ||
      rawJourney === INVALID ||
      rawRules === INVALID,
  };
}

export function deriveRoadAdvisor(input = {}) {
  const read = snapshotReader();
  let view = isRecord(input) ? input : null;
  try {
    if (view && (Object.hasOwn(view, 'hero') || Object.hasOwn(view, 'info'))) {
      view = roadAdvisorView(view);
    }
  } catch {
    view = null;
  }
  if (read(view, 'invalid', false) !== false) view = null;
  const rawRoad = read(view, 'road');
  const rawRules = read(view, 'rules');
  const road = isRecord(rawRoad) ? rawRoad : null;
  const rules = isRecord(rawRules) ? rawRules : null;
  const { points, maxPoints, tiers } = readRoadProgress(road, rules, read);
  const nodes = [];
  for (const tier of tiers) {
    const id = tier.tier;
    nodes.push({
      id,
      tier: id,
      number: id + 1,
      points: tier.points,
      claimed: tier.claimed,
      unlocked: tier.unlocked,
      milestone:
        id === ROAD_FINAL_TIER ||
        tier.gear_drop ||
        read(tier.raw, 'milestone') === true,
      index: tier.index,
    });
  }
  if (!nodes.length) {
    return {
      status: 'unavailable',
      complete: false,
      points: points ?? 0,
      maxPoints: maxPoints ?? DEFAULT_ROAD_MAX_POINTS,
      claimed: 0,
      pending: 0,
      claimable: 0,
      locked: 0,
      unlocked: 0,
      claimedCount: 0,
      pendingCount: 0,
      claimableNodes: [],
      lockedCount: 0,
      counts: { claimed: 0, pending: 0, claimable: 0, locked: 0, unlocked: 0 },
      nodes: [],
      claimedNodes: [],
      pendingNodes: [],
      lockedNodes: [],
      next: null,
      nextMilestone: null,
      distanceToNext: null,
      order: [],
      progression: [],
      recommended: [],
    };
  }

  nodes.sort((a, b) => a.points - b.points || a.id - b.id);
  const claimedNodes = [];
  const pendingNodes = [];
  const lockedNodes = [];
  for (const node of nodes) {
    if (node.claimed) claimedNodes.push(node);
    else if (node.unlocked) pendingNodes.push(node);
    else lockedNodes.push(node);
  }
  const next = pendingNodes[0] ?? lockedNodes[0] ?? null;
  const nextMilestone =
    nodes.find((node) => node.milestone && !node.claimed) ?? null;
  const distanceToNext = nextMilestone
    ? Math.max(0, nextMilestone.points - points)
    : 0;
  const order = [...pendingNodes, ...lockedNodes];
  return {
    status: 'ready',
    complete: claimedNodes.length === ROAD_FINAL_TIER + 1,
    points,
    maxPoints,
    claimed: claimedNodes.length,
    pending: pendingNodes.length,
    claimable: pendingNodes.length,
    locked: lockedNodes.length,
    unlocked: claimedNodes.length + pendingNodes.length,
    claimedCount: claimedNodes.length,
    pendingCount: pendingNodes.length,
    claimableNodes: pendingNodes,
    lockedCount: lockedNodes.length,
    counts: {
      claimed: claimedNodes.length,
      pending: pendingNodes.length,
      claimable: pendingNodes.length,
      locked: lockedNodes.length,
      unlocked: claimedNodes.length + pendingNodes.length,
    },
    nodes,
    claimedNodes,
    pendingNodes,
    lockedNodes,
    next,
    nextMilestone,
    distanceToNext,
    nextGap: distanceToNext,
    nextMilestoneGap: distanceToNext,
    order,
    progression: order,
    recommended: order,
  };
}
