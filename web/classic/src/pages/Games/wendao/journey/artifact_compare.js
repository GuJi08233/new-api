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
  EQUIP_SET_RULES as SET_RULES,
  EQUIP_SLOTS as ARTIFACT_COMPARE_SLOTS,
  GEAR_AFFIX_COUNTS as AFFIX_COUNTS,
  GEAR_MOD_CAPS as CAPS,
  computeGearScore as artifactGearScore,
  gearAffixWeight,
  gearInteger as safeInt,
  gearModsMap,
  gearRows,
  gearSnapshotReader,
  indexGearBag,
  ownGearField,
  MAX_GEAR_ENHANCE as MAX_ENHANCE,
  scaleGearVal,
} from '../cave/text';

export { ARTIFACT_COMPARE_SLOTS, artifactGearScore };

const MAX_QUALITY = 4;
const ELEMENTS = 5;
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

const clamp = (value, cap) => Math.min(cap, Math.max(0, safeInt(value)));

export function scaleArtifactValue(value, enhance = 0) {
  return scaleGearVal(value, safeInt(enhance));
}

// Read only the fields in GearView. The legacy comparison accepts numeric
// strings, while the advisor validates these values before giving advice.
export function readArtifactGear(source, id, read) {
  const base = read(source, 'base');
  const affixes = read(source, 'affixes');
  const affix = (row) => ({ stat: read(row, 'stat'), val: read(row, 'val') });
  return {
    id,
    slot: read(source, 'slot'),
    quality: read(source, 'quality'),
    element: read(source, 'element'),
    realm: read(source, 'realm'),
    enhance: read(source, 'enhance'),
    enchant: read(source, 'enchant'),
    score: read(source, 'score'),
    base: base === undefined ? undefined : affix(base),
    affixes:
      affixes == null
        ? []
        : gearRows(affixes, Math.max(...AFFIX_COUNTS), read)?.map(affix),
  };
}

function addCappedMods(target, source, read = ownGearField) {
  if (!source) return;
  for (const key of Object.keys(CAPS)) {
    const bonus = safeInt(read(source, key));
    target[key] = clamp((target[key] ?? 0) + bonus, CAPS[key]);
  }
}

export function artifactGearMods(gear, rules, read) {
  const result = Object.create(null);
  if (!gear) return result;
  addCappedMods(result, gearModsMap(gear, rules, read));
  return result;
}

export function modsScore(mods) {
  return Object.keys(CAPS).reduce(
    (score, stat) =>
      score +
      clamp(ownGearField(mods, stat), CAPS[stat]) * gearAffixWeight(stat),
    0,
  );
}

function summaryFor(byId, equippedIds, rules, read) {
  const mods = Object.create(null);
  const counts = Array(ELEMENTS).fill(0);
  const equipped = Object.create(null);
  let score = 0;

  for (const slot of ARTIFACT_COMPARE_SLOTS) {
    if (!equippedIds || !Object.hasOwn(equippedIds, slot)) continue;
    const gear = byId.get(equippedIds[slot]);
    if (!gear || gear.slot !== slot) continue;
    const gearScore = artifactGearScore(gear, rules);
    equipped[slot] = { ...gear, score: gearScore };
    score += gearScore;
    addCappedMods(mods, artifactGearMods(gear, rules, read));
    const element = safeInt(gear.element, -1);
    if (element >= 0 && element < ELEMENTS) counts[element]++;
  }
  const gearMods = { ...mods };

  const sets = [];
  const setMods = Object.create(null);
  counts.forEach((count, element) => {
    if (count < 2) return;
    const rule = rules.sets?.find((item) => read(item, 'element') === element);
    for (const pieces of [2, 4]) {
      if (count < pieces) continue;
      const key = pieces === 2 ? 'two' : 'four';
      const bonus = read(rule, key) ?? SET_RULES[element][key];
      sets.push({ element, count, pieces, mods: bonus });
      addCappedMods(setMods, bonus, read);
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
      typeof affix?.stat === 'string' &&
      Object.hasOwn(AFFIX_MIN_QUALITY, affix.stat) &&
      quality >= AFFIX_MIN_QUALITY[affix.stat],
  ).length;
}

export function gearBuildRatings(totalMods) {
  return BUILD_RULES.map((rule) => {
    let got = 0;
    let possible = 0;
    for (const [stat, weight] of Object.entries(rule.weight)) {
      const target = rule.target[stat];
      got += clamp(ownGearField(totalMods, stat), target) * weight;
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
  const builds = gearBuildRatings(summary.totalMods);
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
  const read = gearSnapshotReader();
  const byId = indexGearBag(read(hero, 'gear_bag'), read);
  const equipped = read(hero, 'equip');
  const ids = Object.create(null);
  for (const slot of ARTIFACT_COMPARE_SLOTS) ids[slot] = read(equipped, slot);
  for (const id of new Set([...Object.values(ids), candidateId])) {
    const gear = byId.get(id);
    if (gear) byId.set(id, readArtifactGear(gear, id, read));
  }
  const rawRules = read(info, 'equip');
  const rules = {
    enchant_score: read(rawRules, 'enchant_score'),
    enchants: read(rawRules, 'enchants'),
    sets: gearRows(read(rawRules, 'sets'), ELEMENTS, read),
  };
  const item = byId.get(candidateId);
  const candidate = ARTIFACT_COMPARE_SLOTS.includes(item?.slot) ? item : null;
  const currentSummary = summaryFor(byId, ids, rules, read);
  const currentRating = ratingFor(currentSummary);
  const previewSummary = candidate
    ? summaryFor(byId, { ...ids, [candidate.slot]: candidate.id }, rules, read)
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
  const modDelta = delta(currentSummary.totalMods, previewSummary.totalMods);
  const effects = Object.values(modDelta);
  return {
    slot: candidate?.slot ?? '',
    candidateId: candidate?.id ?? 0,
    candidate: previewSummary.equipped[candidate?.slot] ?? null,
    current: currentSummary.equipped[candidate?.slot] ?? null,
    currentSummary,
    previewSummary,
    currentMods: currentSummary.totalMods,
    previewMods: previewSummary.totalMods,
    modDelta,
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
    // The Go score flag alone can recommend breaking a set or losing stats.
    strictUpgrade:
      effects.some((value) => value > 0) &&
      !effects.some((value) => value < 0) &&
      !changes.some((change) => !change.preview),
  };
}
