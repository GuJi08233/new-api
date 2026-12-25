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

import { content } from './engine';

// Categories and affinity weights are advice. Stats and effects come from
// the same content table as pkg/doufa, with ties resolved in catalog order.
export const BLESSING_CATEGORIES = Object.freeze({
  edge: 'output',
  pierce: 'output',
  reach: 'output',
  fury: 'output',
  lance: 'output',
  star_pierce: 'output',
  spring: 'sustain',
  lotus: 'sustain',
  void_focus: 'sustain',
  vigor: 'sustain',
  ward: 'shield',
  aegis: 'shield',
  jade_barrier: 'shield',
  haste: 'burst',
  focus: 'burst',
  swift: 'utility',
  dash: 'utility',
  gale: 'utility',
  balance: 'utility',
  gale_step: 'utility',
});

export const RIFT_CODEX_CATEGORIES = Object.freeze([
  'output',
  'sustain',
  'shield',
  'burst',
  'utility',
]);

const EMPTY_ARRAY = Object.freeze([]);
const EMPTY_RECORD = Object.freeze({});
const CLASS_IDS = Object.freeze(['warrior', 'mage', 'ranger']);
const MAX_TRIBULATION = 3;
const FLOOR_STEPS = 7;
// ValidatePlaying bounds Cleared by MaxInt32. A new run needs one opening
// fight plus a boss for every completed floor. Even at the bound, all
// intermediate reward products fit in a JS safe integer.
export const MAX_CLEARED = 2147483647;
const HISTORY_LIMIT = 5;

// The weights are a display score only. Every input to the score is a real
// Mods field from content.json, and the affinity tag is the same tag used by
// ComputeRiftSynergies in pkg/doufa/rift_synergy.go.
const CLASS_SCORE_RULES = Object.freeze({
  warrior: {
    tags: Object.freeze({ sword: 24, vital: 20, thunder: 8, wind: 6 }),
    mods: Object.freeze({
      damage: 1.4,
      speed: 0.25,
      haste: 0.75,
      pierce: 3,
      regen: 0.55,
      vigor: 0.8,
      dodge: 0.35,
      focus: 0.3,
      reach: 0.65,
      ward: 10,
    }),
  },
  mage: {
    tags: Object.freeze({ thunder: 26, wind: 15, vital: 8, sword: 5 }),
    mods: Object.freeze({
      damage: 0.7,
      speed: 0.35,
      haste: 0.85,
      pierce: 4,
      regen: 0.8,
      vigor: 0.3,
      dodge: 0.45,
      focus: 1.35,
      reach: 0.2,
      ward: 5,
    }),
  },
  ranger: {
    tags: Object.freeze({ wind: 25, sword: 20, thunder: 8, vital: 5 }),
    mods: Object.freeze({
      damage: 1.05,
      speed: 0.9,
      haste: 0.7,
      pierce: 4,
      regen: 0.35,
      vigor: 0.25,
      dodge: 0.85,
      focus: 0.35,
      reach: 0.75,
      ward: 3,
    }),
  },
});

const asList = (value) => (Array.isArray(value) ? value : EMPTY_ARRAY);
const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isCount = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_CLEARED;
const safeCount = (value) => (isCount(value) ? value : 0);
const safeTribulation = (value) =>
  Number.isSafeInteger(value)
    ? Math.min(MAX_TRIBULATION, Math.max(0, value))
    : 0;

function classIdOf(value) {
  return CLASS_IDS.includes(value) ? value : CLASS_IDS[0];
}

function modScore(mods, weights) {
  let score = 0;
  for (const [key, weight] of Object.entries(weights)) {
    const value = safeCount(mods?.[key]);
    score += value * weight;
  }
  return score;
}

export function blessingScore(classId, blessing) {
  const id = classIdOf(classId);
  const rule = CLASS_SCORE_RULES[id];
  const tag = blessing?.tag;
  const tagBonus = typeof tag === 'string' ? safeCount(rule.tags[tag]) : 0;
  const raw = tagBonus + modScore(blessing?.mods, rule.mods);
  return Math.min(100, Math.max(0, Math.round(raw)));
}

function blessingCategory(id) {
  return BLESSING_CATEGORIES[id] || 'utility';
}

function normalizeBlessings(classId) {
  return asList(content.blessings)
    .filter((blessing) => blessing && typeof blessing.id === 'string')
    .map((blessing, index) => ({
      id: blessing.id,
      tag: typeof blessing.tag === 'string' ? blessing.tag : '',
      mods: isRecord(blessing.mods) ? blessing.mods : EMPTY_RECORD,
      category: blessingCategory(blessing.id),
      score: blessingScore(classId, blessing),
      index,
    }));
}

const sortScore = (a, b) => b.score - a.score || a.index - b.index;

// RiftHistoryLimit is five. Keep the latest valid rows in stable order,
// including ties within the same second, without sorting an unbounded save.
function historyStats(history) {
  const recent = [];
  for (const record of asList(history)) {
    if (!isRecord(record)) continue;
    const classId = record.class || record.cls;
    const { floor, cleared, crystals, at = 0 } = record;
    if (
      !CLASS_IDS.includes(classId) ||
      !isCount(floor) ||
      floor < 1 ||
      (cleared != null && !isCount(cleared)) ||
      (crystals != null && (!Number.isSafeInteger(crystals) || crystals < 0)) ||
      !Number.isSafeInteger(at) ||
      (record.won != null && typeof record.won !== 'boolean') ||
      (record.abandoned != null && typeof record.abandoned !== 'boolean')
    ) {
      continue;
    }
    let i = recent.length;
    while (i > 0 && recent[i - 1].at < at) i--;
    if (i === HISTORY_LIMIT) continue;
    recent.splice(i, 0, {
      classId,
      floor,
      cleared,
      at,
      abandoned: record.abandoned === true,
    });
    if (recent.length > HISTORY_LIMIT) recent.pop();
  }

  const rows = CLASS_IDS.map((classId) => ({
    classId,
    attempts: 0,
    wins: 0,
    winRate: 0,
    avgFloor: 0,
  }));
  const losses = { abandoned: 0, early: 0, rooms: 0, boss: 0 };
  let maxFloor = 0;
  for (const { classId, floor, cleared, abandoned } of recent) {
    const row = rows.find((item) => item.classId === classId);
    row.attempts++;
    row.avgFloor += floor;
    maxFloor = Math.max(maxFloor, floor);
    // RecordRift counts any non-abandoned run past the first boss as a
    // win. Cleared counts combat victories, not steps or visits to shrines.
    if (abandoned) losses.abandoned++;
    else if (floor > 1) row.wins++;
    else if (cleared === 0) losses.early++;
    else if (cleared === FLOOR_STEPS - 1) losses.boss++;
    else losses.rooms++;
  }
  for (const row of rows) {
    if (!row.attempts) continue;
    row.winRate = Math.round((1000 * row.wins) / row.attempts) / 10;
    row.avgFloor = Math.round((10 * row.avgFloor) / row.attempts) / 10;
  }
  const bottleneck = Object.entries(losses).reduce(
    (best, [kind, count]) => (count > best.count ? { kind, count } : best),
    { kind: 'none', count: 0 },
  );
  return {
    records: recent.length,
    rows,
    maxFloor,
    bottleneck,
    losses: Object.values(losses).reduce((sum, n) => sum + n, 0),
  };
}

// Run.Floor is the current floor. Run.Floors() counts defeated bosses.
function clearedFloors(snapshot) {
  if (snapshot.floors != null) return safeCount(snapshot.floors);
  return Math.max(0, safeCount(snapshot.floor) - 1);
}

// Raw RiftLootOf, Run.Crystals and Run.setup, before eligibility limits.
// Each resource is scaled once after summing, with Go integer division.
export function simulateRiftLoot(cleared, floors, tribulation = 0) {
  if (isRecord(cleared)) {
    const input = cleared;
    const run = isRecord(input.run) ? input.run : input;
    cleared = input.cleared ?? input.rooms ?? run.cleared;
    floors = clearedFloors(input.floors != null ? input : run);
    tribulation = input.tribulation ?? run.tribulation;
  }
  const rooms = safeCount(cleared);
  const completed = safeCount(floors);
  const trib = safeTribulation(tribulation);
  const base = {
    stone: 12 * rooms + 150 * completed,
    herb: 5 * rooms + 50 * completed,
    ore: 3 * rooms + 60 * completed,
  };
  const scale = 100 + 20 * trib;
  return {
    stone: Math.trunc((base.stone * scale) / 100),
    herb: Math.trunc((base.herb * scale) / 100),
    ore: Math.trunc((base.ore * scale) / 100),
    crystals: Math.trunc(((2 * rooms + 12 * completed) * scale) / 100),
    hpPct: Math.min(1000, 100 + 30 * completed + 15 * trib),
    dmgPct: Math.min(1000, 100 + 12 * completed + 12 * trib),
    base,
    tribulation: trib,
    cleared: rooms,
    floors: completed,
  };
}

export const riftLootOf = simulateRiftLoot;

// SkillRule.Reward uses the highest eligible tier, independent of
// tribulation. Missing or malformed rules do not imply a payout.
export function riftCoinTier(floors, tiers) {
  if (
    !isCount(floors) ||
    !Array.isArray(tiers) ||
    !tiers.length ||
    tiers.length > 6
  ) {
    return null;
  }
  let lastScore = 0;
  let lastCoins = 0;
  let reward = 0;
  for (const tier of tiers) {
    const { score, coins } = tier ?? EMPTY_RECORD;
    if (
      !Number.isSafeInteger(score) ||
      score <= lastScore ||
      !Number.isFinite(coins) ||
      coins < 0.01 ||
      coins > 100 ||
      coins < lastCoins ||
      Number(coins.toFixed(2)) !== coins
    ) {
      return null;
    }
    if (floors >= score) reward = coins;
    lastScore = score;
    lastCoins = coins;
  }
  return reward;
}

export function riftSimulation(cleared, floors, tribulation) {
  const valid = isCount(floors) && floors < MAX_CLEARED && isCount(cleared);
  floors = safeCount(floors);
  cleared = safeCount(cleared);
  tribulation = safeTribulation(tribulation);
  const minRooms = floors > 0 ? floors + 1 : 0;
  const maxRooms = Math.min(MAX_CLEARED, (floors + 1) * FLOOR_STEPS - 1);
  return {
    floors,
    cleared,
    tribulation,
    minRooms,
    maxRooms,
    reachable: valid && cleared >= minRooms && cleared <= maxRooms,
    byTribulation: Array.from({ length: MAX_TRIBULATION + 1 }, (_, level) =>
      simulateRiftLoot(cleared, floors, level),
    ),
  };
}

// Preview a fresh run's blessings alone, before talents. No saved run
// is rewritten. Legacy runs that lack use_synergy keep their server mods.
const MOD_LIMITS = {
  damage: 300,
  speed: 300,
  regen: 300,
  reach: 300,
  haste: 80,
  dodge: 80,
  focus: 80,
  pierce: 5,
  vigor: 500,
  ward: 5,
};

export function previewRiftBuild(ids) {
  const byId = new Map(content.blessings.map((item) => [item.id, item]));
  const seen = new Set();
  const counts = new Map();
  const effects = [];
  for (const id of asList(ids)) {
    const boon = byId.get(id);
    if (!boon || seen.has(id)) continue;
    seen.add(id);
    counts.set(boon.tag, (counts.get(boon.tag) || 0) + 1);
    effects.push(boon.mods);
    if (seen.size === byId.size) break;
  }
  const synergies = content.rift_synergies.map(({ tag, two, three }) => {
    const count = counts.get(tag) || 0;
    const tier = Math.max(0, Math.min(2, count - 1));
    const active = tier === 2 ? three : tier === 1 ? two : EMPTY_RECORD;
    if (tier) effects.push(active);
    return {
      tag,
      count,
      tier,
      next_need: count < 2 ? 2 - count : Math.max(0, 3 - count),
      active_effects: active,
    };
  });
  const mods = {};
  let roomHealPct = 0;
  for (const effect of effects) {
    roomHealPct += effect.room_heal_pct || 0;
    for (const [key, value] of Object.entries(effect)) {
      if (Object.hasOwn(MOD_LIMITS, key)) {
        mods[key] = Math.min(MOD_LIMITS[key], (mods[key] || 0) + value);
      }
    }
  }
  return { mods, synergies, roomHealPct };
}

function openingPlan(blessings, bottleneck) {
  // Only the fixed 20-entry catalog is sorted, never the input arrays.
  const byScore = [...blessings].sort(sortScore);
  const defensive = ['early', 'rooms', 'boss'].includes(bottleneck.kind);
  const core = byScore
    .filter(({ mods }) => !defensive || mods.vigor || mods.ward)
    .slice(0, 3);
  const avoid = byScore
    .filter((item) => !core.includes(item))
    .slice(-2)
    .sort((a, b) => a.score - b.score || a.index - b.index);
  return { core, avoid, build: previewRiftBuild(core.map((item) => item.id)) };
}

export function riftCodexView(input = EMPTY_RECORD) {
  const source = isRecord(input) ? input : EMPTY_RECORD;
  const run = isRecord(source.run) ? source.run : source;
  const sim = isRecord(source.simulation) ? source.simulation : source;
  const floors = sim.floors ?? source.floors;
  const floor = sim.floor ?? run.floor;
  const cleared = sim.cleared ?? sim.rooms ?? run.cleared ?? run.rooms;
  const sample = floors == null && floor == null && cleared == null;
  return {
    classId: classIdOf(source.classId || run.class || run.cls),
    history: asList(source.history),
    floors: sample ? 1 : clearedFloors({ floors, floor }),
    cleared: sample ? FLOOR_STEPS : safeCount(cleared),
    tribulation: safeTribulation(
      sim.tribulation ?? source.tribulation ?? run.tribulation,
    ),
  };
}

export function deriveRiftCodex(input) {
  const view = riftCodexView(input);
  const { classId, floors, cleared, tribulation } = view;
  const spec = content.classes[classId];
  const blessings = normalizeBlessings(classId);
  const history = historyStats(view.history);
  const plan = openingPlan(blessings, history.bottleneck);
  return {
    classId,
    classInfo: {
      hp: spec.hp,
      mp: spec.mp,
      speed: spec.speed,
      weapons: [...spec.weapons],
      skill: { ...spec.skill },
    },
    blessings,
    categories: RIFT_CODEX_CATEGORIES.map((category) => ({
      id: category,
      count: blessings.filter((blessing) => blessing.category === category)
        .length,
    })),
    recommendation: plan,
    simulation: riftSimulation(cleared, floors, tribulation),
    history: { ...history, opening: plan.core },
  };
}

export const deriveRiftCodexView = deriveRiftCodex;
