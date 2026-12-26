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
  EQUIP_SET_RULES as SETS,
  EQUIP_SLOTS as BUILD_SLOTS,
  GEAR_MOD_CAPS as CAPS,
  computeGearScore as workbenchGearScore,
  gearModsMap,
  indexGearBag,
} from '../cave/text';
import { BEAST_KINDS, beastMods } from '../cave/beast_advisor';
import { content } from '../doufa/engine';
import { modsScore } from './artifact_compare';
import { readableGear } from './gear_advisor';

export { BUILD_SLOTS, workbenchGearScore };
export const PRESET_SLOTS = [0, 1, 2];

export const BEAST_ELEMENTS = { baihu: 0, lu: 1, gui: 2, que: 3, yuan: 4 };

export const WEAPONS = Object.keys(content.weapons);
export const SKILLS = [
  ...Object.values(content.classes).map((c) => c.skill.kind),
  ...Object.values(content.skills).map((s) => s.kind),
];
export const bounded = (list, max) =>
  Array.isArray(list) && list.length <= max ? list : [];

// applyBuildPreset is atomic for arms and patrolling beasts. Missing gear
// and a released beast, on the other hand, do not block the operation.
export function buildPresetBlocker(preset, hero) {
  if (!preset || typeof preset !== 'object' || Array.isArray(preset))
    return 'invalid';
  const { arms, class: cls } = hero;
  if (
    cls != null &&
    (typeof cls !== 'string' || !Object.hasOwn(content.classes, cls))
  )
    return 'invalid';
  if (preset.beast && hero.beast_patrols != null) {
    const patrols = bounded(hero.beast_patrols, 2);
    if (patrols !== hero.beast_patrols) return 'invalid';
    if (patrols.some((p) => p?.beast_id === preset.beast)) return 'patrol';
  }
  if (
    preset.equip != null &&
    (typeof preset.equip !== 'object' || Array.isArray(preset.equip))
  )
    return 'invalid';

  // arms.go loadoutOK. Ownership may be omitted from a compact HeroView.
  const weapons = bounded(preset.weapons, 2);
  if (!weapons.length || new Set(weapons).size !== weapons.length)
    return 'invalid';
  const owned = bounded(arms?.weapons, WEAPONS.length);
  for (const w of weapons) {
    if (
      !WEAPONS.includes(w) ||
      (Array.isArray(arms?.weapons) && !owned.includes(w))
    )
      return 'invalid';
  }
  if (
    !SKILLS.includes(preset.skill) ||
    (Array.isArray(arms?.skills) &&
      !bounded(arms.skills, SKILLS.length).includes(preset.skill))
  )
    return 'invalid';
  return null;
}

export function buildPresetName(name) {
  if (typeof name !== 'string' || name.length > 24) return '';
  const trimmed = name.trim();
  return [...trimmed].length <= 12 && !/[\r\n\t]/.test(trimmed) ? trimmed : '';
}

// BeastSlots(MaxRoomLevel) = 4. Even a completed patrol blocks summoning
// until it is collected (beast.go availableBeast).
function availableBuildBeasts(hero) {
  const beasts = new Map();
  const away = bounded(hero.beast_patrols, 2);
  for (const beast of bounded(hero.beasts, 4)) {
    if (
      !Number.isSafeInteger(beast?.id) ||
      beast.id <= 0 ||
      beast.hatch ||
      !BEAST_KINDS.includes(beast.kind) ||
      beasts.has(beast.id) ||
      away.some((p) => p?.beast_id === beast.id)
    )
      continue;
    beasts.set(beast.id, beast);
  }
  return beasts;
}

const AWAKEN_PCT = [0, 12, 25, 40];

// Combat modifiers are non-negative integers in HeroView. Missing rules
// should fall back per field, even if a partial rules table is present.
function statValue(value, fallback = 0) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n || 0 : fallback;
}

function addMods(target, source) {
  if (!source) return;
  for (const key of Object.keys(CAPS)) {
    target[key] = Math.min(
      CAPS[key],
      (target[key] ?? 0) + statValue(source[key]),
    );
  }
}

// Rebuild the uncapped permanent contribution. Subtracting the old gear from
// fight_mods alone loses overflow, e.g. when two sources already grant 5 wards.
function permanentMods(hero, previous) {
  const block = statValue(hero.block) + statValue(hero.buffs?.jingang?.power);
  const strength =
    statValue(hero.strength) + statValue(hero.buffs?.longhu?.power);
  const maxHP = statValue(hero.max_hp);
  const baseHP = bounded(hero.sheet?.hp, 7).find(
    (part) => part?.key === 'class',
  )?.n;
  const mods = {
    vigor: Math.max(0, maxHP - statValue(baseHP, maxHP)) + block,
    damage:
      strength * 5 +
      bounded(hero.cards, 80).filter((card) => card?.up === true).length,
    ward: Math.floor(block / 12),
  };
  for (const relic of bounded(hero.relic_bonuses, 8))
    addMods(mods, relic?.mods);
  addMods(mods, hero.meridian_summary?.mods ?? hero.sheet?.meridian?.mods);
  addMods(mods, hero.beast_bonds?.mods ?? hero.sheet?.beast_bond?.mods);
  const trials = bounded(hero.tribulation?.trials, 6);
  const realm = statValue(hero.realm, trials.length);
  const seals = trials.filter((trial, i) => i < realm && trial?.seal).length;
  addMods(mods, {
    vigor: seals * statValue(hero.tribulation?.seal_hp, 15),
    damage: seals * statValue(hero.tribulation?.seal_damage, 2),
  });
  if (hero.fight_mods && previous) {
    for (const key of Object.keys(CAPS)) {
      mods[key] = Math.max(
        mods[key],
        statValue(hero.fight_mods[key]) - statValue(previous[key]),
      );
    }
  }
  return mods;
}

// BeastView.power already includes awakening. Recover the integer base so
// awakening, meridians and bonds stack additively as in Beast.fightSetup.
export function beastSetup(beast, hero, info, resonance) {
  if (!beast) return null;
  const level = statValue(beast.awaken);
  const awaken = statValue(
    info?.beast?.awaken_power_pct?.[level],
    AWAKEN_PCT[level] ?? 0,
  );
  const base = Math.round((statValue(beast.power, 1) * 100) / (100 + awaken));
  const pct =
    awaken +
    statValue(
      hero.meridian_summary?.beast_pct ?? hero.sheet?.meridian?.beast_pct,
    ) +
    statValue(hero.beast_bonds?.power_pct ?? hero.sheet?.beast_bond?.power_pct);
  return {
    kind: beast.kind,
    power: Math.min(200, Math.max(1, Math.round((base * (100 + pct)) / 100))),
    stage: Math.min(2, statValue(beast.stage)),
    resonance,
  };
}

// Tags describe the selectable bonuses, independent of permanent cultivation.
function buildStyle(mods, resonance) {
  if (resonance) return 'resonance';
  if (mods.pierce) return 'sword';
  if (mods.ward) return 'guard';
  if (mods.speed || mods.haste) return 'swift';
  if (mods.damage >= 10) return 'sword';
  if (mods.vigor >= 25) return 'guard';
  return 'balanced';
}

function equipmentFor(gearById, ids, rules, summary) {
  const equip = {};
  let mods = {};
  const counts = SETS.map(() => 0);
  let score = 0;
  for (const slot of BUILD_SLOTS) {
    const gear = gearById.get(ids?.[slot]);
    if (!gear || gear.slot !== slot) continue;
    equip[slot] = gear.id;
    if (
      Number.isInteger(gear.element) &&
      gear.element >= 0 &&
      gear.element < counts.length
    ) {
      counts[gear.element]++;
    }
    addMods(mods, gearModsMap(gear, rules));
    score += workbenchGearScore(gear, rules);
  }
  // A compact summary can omit all individual GearViews. Its total_mods
  // already includes the thresholds, including both effects at four pieces.
  const totalsOnly =
    summary?.total_mods &&
    (!Object.keys(equip).length ||
      BUILD_SLOTS.some((slot) => ids[slot] && !equip[slot]));
  if (totalsOnly) {
    counts.fill(0);
    for (const set of bounded(summary.sets, BUILD_SLOTS.length)) {
      if (!Number.isInteger(set?.element) || !SETS[set.element]) continue;
      if (set.pieces !== 2 && set.pieces !== 4) continue;
      const n = statValue(set.count, set.pieces);
      if (n >= set.pieces && n <= BUILD_SLOTS.length)
        counts[set.element] = Math.max(counts[set.element], n);
    }
    if (counts.reduce((sum, n) => sum + n, 0) > BUILD_SLOTS.length)
      counts.fill(0);
    score = statValue(summary.score);
    mods = {};
    addMods(mods, summary.total_mods);
  }
  const sets = [];
  const setMods = {};
  for (const [element, count] of counts.entries()) {
    if (count < 2) continue;
    const rule = rules.sets[element];
    for (const pieces of [2, 4]) {
      if (count < pieces) continue;
      sets.push({ element, pieces });
      if (totalsOnly) continue;
      const key = pieces === 2 ? 'two' : 'four';
      addMods(setMods, rule[key]);
    }
  }
  score += modsScore(setMods);
  addMods(mods, setMods);
  return { equip, mods, counts, sets, score };
}

// Only read the ten doufa.Mods keys, including on malformed rules tables.
function bonus(source, fallback) {
  const mods = {};
  for (const stat of Object.keys(CAPS)) {
    const n = source?.[stat];
    if (n == null || n === 0) continue;
    if (!Number.isSafeInteger(n) || n < 0) return fallback;
    mods[stat] = Math.min(n, CAPS[stat]);
  }
  return Object.keys(mods).length ? mods : fallback;
}

// Index the bag and rebuild permanent stats once, even when comparing
// every single-slot swap. The current equipment is the only subtraction
// from HeroView.fight_mods, regardless of which candidate is previewed.
export function buildBaseline(hero, info, { strict = true } = {}) {
  const summary = hero.equip_summary ?? hero.sheet?.equip;
  const bag = bounded(hero.gear_bag, 40);
  const byId = indexGearBag(bag);
  let partial = bag !== hero.gear_bag || byId.size !== bag.length;
  for (const [id, gear] of byId) {
    if (readableGear(gear)) continue;
    if (strict) byId.delete(id);
    partial = true;
  }
  const worn = {};
  for (const slot of BUILD_SLOTS) {
    const item = summary?.equipped?.[slot];
    const id = hero.equip?.[slot] ?? item?.id;
    if (id == null || id === 0) continue;
    if (
      !byId.has(id) &&
      item?.id === id &&
      item.slot === slot &&
      (!strict || readableGear(item))
    ) {
      byId.set(id, item);
      partial = true;
    }
    worn[slot] = id;
    if (byId.get(id)?.slot !== slot) partial = true;
  }

  const equipRules = (info?.journey ?? info)?.equip;
  const sets = bounded(equipRules?.sets, SETS.length);
  const rules = {
    sets: SETS.map((fallback, element) => {
      const rule = sets.find((s) => s?.element === element);
      return {
        element,
        two: bonus(rule?.two, fallback.two),
        four: bonus(rule?.four, fallback.four),
      };
    }),
    enchants: bounded(equipRules?.enchants, 6).map((e) => ({
      key: e?.key,
      mods: bonus(e?.mods),
    })),
    enchant_score: equipRules?.enchant_score,
  };
  const current = equipmentFor(byId, worn, rules, summary);
  const permanent = permanentMods(hero, current.mods);
  const beasts = availableBuildBeasts(hero);
  if (
    (hero.beast_patrols != null &&
      bounded(hero.beast_patrols, 2) !== hero.beast_patrols) ||
    (hero.beasts != null && bounded(hero.beasts, 4) !== hero.beasts) ||
    (hero.beast_out && !beasts.has(hero.beast_out)) ||
    (!Object.keys(worn).length && bonus(summary?.total_mods))
  )
    partial = true;
  return { hero, info, rules, byId, beasts, current, permanent, partial };
}

export function evaluateBuild(hero, candidate = {}, info = {}) {
  return previewBuild(
    buildBaseline(hero ?? {}, info, { strict: false }),
    candidate,
  );
}

// equip is a complete slot -> ID replacement. A missing field in a saved
// preset means an empty slot, including beast 0 (Go omitempty).
export function previewBuild(baseline, candidate = {}) {
  const { hero, info, byId, rules, current, permanent, beasts } = baseline;
  const preset = PRESET_SLOTS.includes(candidate.presetIndex)
    ? hero.build_presets?.[candidate.presetIndex]
    : null;
  const choice = preset ?? candidate;
  const ids = choice.equip ?? (preset ? {} : null);
  const {
    equip,
    mods: equipmentMods,
    counts,
    sets,
    score,
  } = ids ? equipmentFor(byId, ids, rules) : current;
  // GearBuildRatings uses EquipSummary.TotalMods before beast and cultivation.
  const mods = { ...equipmentMods };
  const beastId = choice.beast ?? (preset ? 0 : hero.beast_out);
  // applyBuildPreset leaves the current beast in place if its saved replacement is gone.
  const beast =
    beastId != null && beastId !== 0
      ? (beasts.get(beastId) ?? beasts.get(hero.beast_out))
      : null;
  const resonance =
    !!beast &&
    (beast.kind === 'hu'
      ? sets.length > 0
      : counts[BEAST_ELEMENTS[beast.kind]] >= 2);
  // HeroView.fight_mods excludes the companion. Power in BeastView already
  // includes awakening, without the active skill's meridian and bond bonuses.
  const passive =
    beast &&
    (beast.mods ??
      (beast.id === hero.beast_out ? hero.beast_mods : null) ??
      beastMods(beast.kind, statValue(beast.power)));
  addMods(mods, passive);
  const style = buildStyle(mods, resonance);
  addMods(mods, permanent);
  const loadout = hero.arms?.loadout;
  const skill = choice.skill ?? loadout?.skill;
  return {
    score,
    mods,
    equipmentMods,
    counts,
    sets,
    resonance,
    style,
    equip,
    beast: beast?.id || 0,
    beastMods: bonus(passive),
    beastSetup: beastSetup(beast, hero, info, resonance),
    weapons: bounded(choice.weapons ?? loadout?.weapons, 2).filter((id) =>
      WEAPONS.includes(id),
    ),
    skill: SKILLS.includes(skill) ? skill : '',
  };
}

function missingSets(from, to) {
  return from.filter(
    ({ element, pieces }) =>
      !to.some((set) => set.element === element && set.pieces === pieces),
  );
}

export function diffBuildSnapshots(current, candidate) {
  const a = current.mods;
  const b = candidate.mods;
  return {
    deltaScore: candidate.score - current.score,
    deltaHP: b.vigor - a.vigor,
    deltaDmgPct: b.damage - a.damage,
    deltaSpeedPct: b.speed - a.speed,
    deltaCdPct: b.haste - a.haste,
    deltaSkillCdPct: b.focus - a.focus,
    deltaDodgeCdPct: b.dodge - a.dodge,
    deltaPierce: b.pierce - a.pierce,
    deltaWard: b.ward - a.ward,
    deltaRegenPct: b.regen - a.regen,
    deltaReachPct: b.reach - a.reach,
    resonanceChange: Number(candidate.resonance) - Number(current.resonance),
    setChange: {
      gained: missingSets(candidate.sets, current.sets),
      lost: missingSets(current.sets, candidate.sets),
    },
  };
}
