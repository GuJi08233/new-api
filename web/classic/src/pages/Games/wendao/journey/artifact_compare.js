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

/*
 * Pure artifact try-on calculations. Keep these constants and integer
 * operations aligned with pkg/wendao/equip.go and gear_rating.go.
 */

import {
  gearAffixWeight,
  MAX_GEAR_ENHANCE as MAX_ENHANCE,
  scaleGearVal,
} from '../cave/text';

export const ARTIFACT_COMPARE_SLOTS = [
  'weapon_charm',
  'robe',
  'pendant',
  'boots',
];

const MAX_QUALITY = 4;
const ELEMENTS = 5;
const CAPS = {
  damage: 300,
  speed: 300,
  haste: 80,
  pierce: 5,
  regen: 300,
  vigor: 500,
  dodge: 80,
  focus: 80,
  reach: 300,
  ward: 5,
};
const ENCHANTS = {
  edge: { damage: 6 },
  swift: { speed: 6 },
  spirit: { regen: 10 },
  guard: { vigor: 18 },
  haste: { haste: 5 },
  focus: { focus: 5 },
};
const SET_RULES = [
  { two: { damage: 8, pierce: 1 }, four: { damage: 16, pierce: 1, reach: 15 } },
  { two: { vigor: 25, regen: 20 }, four: { vigor: 50, regen: 40, ward: 1 } },
  { two: { focus: 8, regen: 25 }, four: { focus: 14, regen: 45, dodge: 8 } },
  { two: { damage: 10, haste: 8 }, four: { damage: 18, haste: 14, speed: 8 } },
  { two: { vigor: 30, ward: 1 }, four: { vigor: 60, ward: 1, dodge: 10 } },
];
const BUILD_RULES = [
  {
    key: 'burst',
    weight: { damage: 5, speed: 2, haste: 2, pierce: 3, reach: 1 },
    target: { damage: 80, speed: 24, haste: 20, pierce: 2, reach: 40 },
  },
  {
    key: 'ward',
    weight: { vigor: 5, ward: 4, regen: 2, dodge: 2 },
    target: { vigor: 300, ward: 2, regen: 100, dodge: 20 },
  },
  {
    key: 'flow',
    weight: { regen: 4, focus: 4, haste: 2, speed: 2 },
    target: { regen: 100, focus: 32, haste: 20, speed: 24 },
  },
];
const AFFIX_COUNTS = [1, 2, 2, 3, 3];
const AFFIX_MIN_QUALITY = {
  damage: 0,
  vigor: 0,
  speed: 0,
  haste: 0,
  regen: 0,
  dodge: 0,
  focus: 0,
  reach: 0,
  pierce: 2,
  ward: 2,
};

const safeInt = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : fallback;
};

const clamp = (value, cap) => Math.min(cap, Math.max(0, safeInt(value)));

export function scaleArtifactValue(value, enhance = 0) {
  return scaleGearVal(value, safeInt(enhance));
}

function enchantMods(gear, rules) {
  const key = gear.enchant;
  if (!Object.hasOwn(ENCHANTS, key)) return null;
  return (
    rules?.enchants?.find((item) => item.key === key)?.mods ?? ENCHANTS[key]
  );
}

function addCappedMods(target, source) {
  if (!source) return;
  for (const key of Object.keys(CAPS)) {
    target[key] = clamp((target[key] || 0) + safeInt(source[key]), CAPS[key]);
  }
}

export function artifactGearMods(gear, rules) {
  const result = {};
  if (!gear) return result;
  const enhance = safeInt(gear.enhance);
  addCappedMods(result, {
    [gear.base?.stat]: scaleArtifactValue(gear.base?.val, enhance),
  });
  for (const affix of Array.isArray(gear.affixes) ? gear.affixes : []) {
    addCappedMods(result, {
      [affix?.stat]: scaleArtifactValue(affix?.val, enhance),
    });
  }
  addCappedMods(result, enchantMods(gear, rules));
  return result;
}

function modsScore(mods) {
  return Object.entries(mods || {}).reduce(
    (score, [stat, value]) => score + safeInt(value) * gearAffixWeight(stat),
    0,
  );
}

export function artifactGearScore(gear, rules) {
  if (!gear) return 0;
  const supplied = safeInt(gear.score);
  if (supplied > 0) return supplied;
  const quality = Math.min(MAX_QUALITY, Math.max(0, safeInt(gear.quality)));
  const enhance = Math.min(MAX_ENHANCE, Math.max(0, safeInt(gear.enhance)));
  let score = (quality + 1) * 20 + enhance * (15 + quality * 5);
  score +=
    scaleArtifactValue(gear.base?.val, enhance) *
    gearAffixWeight(gear.base?.stat);
  for (const affix of Array.isArray(gear.affixes) ? gear.affixes : []) {
    score +=
      scaleArtifactValue(affix?.val, enhance) * gearAffixWeight(affix?.stat);
  }
  if (Object.hasOwn(ENCHANTS, gear.enchant)) {
    score += safeInt(rules?.enchant_score, 18);
  }
  return score;
}

function summaryFor(byId, equippedIds, rules) {
  const mods = {};
  const counts = Array(ELEMENTS).fill(0);
  const equipped = {};
  let score = 0;

  for (const slot of ARTIFACT_COMPARE_SLOTS) {
    const gear = byId.get(equippedIds?.[slot]);
    if (!gear || gear.slot !== slot) continue;
    const gearScore = artifactGearScore(gear, rules);
    equipped[slot] = { ...gear, score: gearScore };
    score += gearScore;
    addCappedMods(mods, artifactGearMods(gear, rules));
    const element = safeInt(gear.element ?? 0, -1);
    if (element >= 0 && element < ELEMENTS) counts[element]++;
  }
  const gearMods = { ...mods };

  const sets = [];
  const setMods = {};
  counts.forEach((count, element) => {
    if (count < 2) return;
    const rule = rules?.sets?.find((item) => item.element === element);
    for (const pieces of [2, 4]) {
      if (count < pieces) continue;
      const key = pieces === 2 ? 'two' : 'four';
      const bonus = rule?.[key] ?? SET_RULES[element][key];
      sets.push({ element, count, pieces, mods: bonus });
      addCappedMods(setMods, bonus);
    }
  });
  addCappedMods(mods, setMods);
  score += modsScore(setMods);
  return { equipped, counts, sets, gearMods, setMods, totalMods: mods, score };
}

function validAffixCount(gear) {
  const quality = Math.min(MAX_QUALITY, Math.max(0, safeInt(gear?.quality)));
  return (Array.isArray(gear?.affixes) ? gear.affixes : []).filter(
    (affix) =>
      safeInt(affix?.val) > 0 &&
      Object.hasOwn(AFFIX_MIN_QUALITY, affix?.stat) &&
      quality >= AFFIX_MIN_QUALITY[affix.stat],
  ).length;
}

function ratingFor(summary) {
  const equipped = Object.values(summary.equipped);
  let qualitySum = 0;
  let enhanceSum = 0;
  let affixWant = 0;
  let affixHave = 0;
  for (const gear of equipped) {
    const quality = Math.min(MAX_QUALITY, Math.max(0, safeInt(gear.quality)));
    qualitySum += quality;
    enhanceSum += Math.min(MAX_ENHANCE, Math.max(0, safeInt(gear.enhance)));
    affixWant += AFFIX_COUNTS[quality];
    affixHave += Math.min(validAffixCount(gear), AFFIX_COUNTS[quality]);
  }
  const affixCoverage = affixWant
    ? Math.min(
        100,
        Math.floor((affixHave * 100 + Math.floor(affixWant / 2)) / affixWant),
      )
    : 0;
  const bestSetPieces = summary.counts.reduce(
    (best, count) => Math.max(best, count),
    0,
  );
  const qualityPct = Math.floor(
    (qualitySum * 100) / (ARTIFACT_COMPARE_SLOTS.length * MAX_QUALITY),
  );
  const enhancePct = Math.floor(
    (enhanceSum * 100) / (ARTIFACT_COMPARE_SLOTS.length * MAX_ENHANCE),
  );
  const setPoints =
    bestSetPieces >= 4
      ? 10
      : bestSetPieces === 3
        ? 7
        : bestSetPieces === 2
          ? 5
          : 0;
  const score = Math.min(
    100,
    Math.floor((qualityPct * 45 + enhancePct * 25 + affixCoverage * 20) / 100) +
      setPoints,
  );
  const builds = BUILD_RULES.map((rule) => {
    let got = 0;
    let possible = 0;
    for (const [stat, weight] of Object.entries(rule.weight)) {
      const target = rule.target[stat];
      got +=
        Math.min(Math.max(safeInt(summary.totalMods[stat]), 0), target) *
        weight;
      possible += target * weight;
    }
    return {
      key: rule.key,
      fit_pct: possible
        ? Math.min(
            100,
            Math.floor((got * 100 + Math.floor(possible / 2)) / possible),
          )
        : 0,
    };
  });
  const grade = score >= 90 ? 'S' : score >= 75 ? 'A' : score >= 50 ? 'B' : 'C';
  const recommendation =
    equipped.length === 0
      ? 'equip_empty_slot'
      : bestSetPieces < 2
        ? 'complete_2pc_set'
        : bestSetPieces < 4
          ? 'complete_4pc_set'
          : score >= 100 && affixCoverage >= 100
            ? 'all_optimal'
            : 'upgrade_lowest_slot';
  return {
    score,
    grade,
    equipped_slots: equipped.length,
    best_set_pieces: bestSetPieces,
    affix_coverage: affixCoverage,
    recommendation,
    builds,
  };
}

// The original golden vector uses six aliases. The panel compares the ten
// actual modifiers instead, including cooldown reduction and pierce.
export const ARTIFACT_COMPARE_METRICS = [
  ['attack', 'damage'],
  ['defense', 'vigor'],
  ['hp', 'vigor'],
  ['speed', 'speed'],
  ['crit', 'focus'],
  ['block', 'ward'],
];

function projection(mods) {
  return Object.fromEntries(
    ARTIFACT_COMPARE_METRICS.map(([name, stat]) => [name, mods[stat]]),
  );
}

function delta(a, b) {
  return Object.fromEntries(
    Object.keys(a).map((key) => [key, b[key] - a[key]]),
  );
}

export function compareArtifact(hero, candidateId, info) {
  const bag = Array.isArray(hero?.gear_bag) ? hero.gear_bag : [];
  const byId = new Map();
  for (const gear of bag) {
    // gearByID returns the first matching item. Zero is an empty slot.
    if (Number.isSafeInteger(gear?.id) && gear.id > 0 && !byId.has(gear.id)) {
      byId.set(gear.id, gear);
    }
  }
  const item = byId.get(candidateId);
  const candidate = ARTIFACT_COMPARE_SLOTS.includes(item?.slot) ? item : null;
  const currentSummary = summaryFor(byId, hero?.equip, info?.equip);
  const currentRating = ratingFor(currentSummary);
  const previewSummary = candidate
    ? summaryFor(
        byId,
        { ...hero.equip, [candidate.slot]: candidate.id },
        info?.equip,
      )
    : currentSummary;
  const previewRating = candidate ? ratingFor(previewSummary) : currentRating;
  const changes = [];
  for (const [element, count] of currentSummary.counts.entries()) {
    for (const pieces of [2, 4]) {
      const current = count >= pieces;
      const preview = previewSummary.counts[element] >= pieces;
      if (current !== preview) {
        changes.push({ element, pieces, current, preview });
      }
    }
  }
  const currentStats = projection(currentSummary.totalMods);
  const previewStats = projection(previewSummary.totalMods);
  const scoreDelta = previewSummary.score - currentSummary.score;
  const ratingScoreDelta = previewRating.score - currentRating.score;
  return {
    slot: candidate?.slot ?? '',
    candidateId: candidate?.id ?? 0,
    candidate: previewSummary.equipped[candidate?.slot] ?? null,
    current: currentSummary.equipped[candidate?.slot] ?? null,
    currentSummary,
    previewSummary,
    currentMods: currentSummary.totalMods,
    previewMods: previewSummary.totalMods,
    modDelta: delta(currentSummary.totalMods, previewSummary.totalMods),
    currentStats,
    previewStats,
    delta: delta(currentStats, previewStats),
    currentSets: currentSummary.sets,
    previewSets: previewSummary.sets,
    setChanges: changes,
    currentScore: currentSummary.score,
    previewScore: previewSummary.score,
    scoreDelta,
    currentRating,
    previewRating,
    ratingScoreDelta,
    recommendedUpgrade: scoreDelta > 0 || ratingScoreDelta > 0,
  };
}
