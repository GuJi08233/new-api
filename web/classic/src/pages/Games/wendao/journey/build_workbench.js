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

import { computeGearScore, gearAffixWeight, gearModsMap } from '../cave/text';

export const BUILD_SLOTS = ['weapon_charm', 'robe', 'pendant', 'boots'];
export const PRESET_SLOTS = [0, 1, 2];

// Hero-only previews use the same defaults as EquipRulesOf. The page supplies info.equip.
const SETS = [
  { two: { damage: 8, pierce: 1 }, four: { damage: 16, pierce: 1, reach: 15 } },
  { two: { vigor: 25, regen: 20 }, four: { vigor: 50, regen: 40, ward: 1 } },
  { two: { focus: 8, regen: 25 }, four: { focus: 14, regen: 45, dodge: 8 } },
  { two: { damage: 10, haste: 8 }, four: { damage: 18, haste: 14, speed: 8 } },
  { two: { vigor: 30, ward: 1 }, four: { vigor: 60, ward: 1, dodge: 10 } },
];
const ENCHANTS = {
  edge: { damage: 6 },
  swift: { speed: 6 },
  spirit: { regen: 10 },
  guard: { vigor: 18 },
  haste: { haste: 5 },
  focus: { focus: 5 },
};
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
const ELEMENTS = { baihu: 0, lu: 1, gui: 2, que: 3, yuan: 4 };

const AWAKEN_PCT = [0, 12, 25, 40];

// Combat modifiers are non-negative integers in HeroView. Missing rules
// should fall back per field, even if a partial rules table is present.
function statValue(value, fallback = 0) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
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
function permanentMods(hero) {
  const block = statValue(hero.block) + statValue(hero.buffs?.jingang?.power);
  const strength =
    statValue(hero.strength) + statValue(hero.buffs?.longhu?.power);
  const maxHP = statValue(hero.max_hp);
  const baseHP = hero.sheet?.hp?.find((part) => part?.key === 'class')?.n;
  const mods = {
    vigor: Math.max(0, maxHP - statValue(baseHP, maxHP)) + block,
    damage: strength * 5 + (hero.cards || []).filter((card) => card?.up).length,
    ward: Math.floor(block / 12),
  };
  for (const relic of hero.relic_bonuses || []) addMods(mods, relic.mods);
  addMods(mods, hero.meridian_summary?.mods ?? hero.sheet?.meridian?.mods);
  addMods(mods, hero.beast_bonds?.mods ?? hero.sheet?.beast_bond?.mods);
  const trials = hero.tribulation?.trials ?? [];
  const realm = statValue(hero.realm, trials.length);
  const seals = trials.filter((trial, i) => i < realm && trial?.seal).length;
  addMods(mods, {
    vigor: seals * statValue(hero.tribulation?.seal_hp, 15),
    damage: seals * statValue(hero.tribulation?.seal_damage, 2),
  });
  const previous =
    hero.equip_summary?.total_mods ??
    hero.sheet?.equip?.total_mods ??
    (Object.keys(hero.equip ?? {}).length ? null : {});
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

// GearView.score already includes the enchant. Use the same fallback for the
// bag selector and the total when a gear entry only has its raw affixes.
export function workbenchGearScore(gear, rules) {
  if (Number.isSafeInteger(gear.score) && gear.score > 0) return gear.score;
  const bonus = ENCHANTS[gear.enchant]
    ? statValue(rules?.enchant_score, 18)
    : 0;
  return computeGearScore(gear) + bonus;
}

// equip is a complete slot -> ID replacement. A missing field in a saved
// preset means an empty slot, including beast 0 (Go omitempty).
export function evaluateBuild(hero, candidate = {}, info = {}) {
  const preset = PRESET_SLOTS.includes(candidate.presetIndex)
    ? hero.build_presets?.[candidate.presetIndex]
    : null;
  const choice = preset ?? candidate;
  const ids = choice.equip ?? (preset ? {} : hero.equip);
  const gearById = new Map(
    (hero.gear_bag || []).map((gear) => [gear.id, gear]),
  );
  const equip = {};
  const mods = {};
  const counts = SETS.map(() => 0);
  const rules = info.equip;
  let score = 0;
  for (const slot of BUILD_SLOTS) {
    const gear = gearById.get(ids?.[slot]);
    if (!gear || gear.slot !== slot) continue;
    equip[slot] = gear.id;
    if (counts[gear.element] !== undefined) counts[gear.element]++;
    addMods(mods, gearModsMap(gear));
    score += workbenchGearScore(gear, rules);
    if (gear.enchant) {
      const enchant =
        rules?.enchants?.find((rule) => rule.key === gear.enchant)?.mods ??
        ENCHANTS[gear.enchant];
      addMods(mods, enchant);
    }
  }
  const sets = [];
  const setMods = {};
  for (const [element, count] of counts.entries()) {
    if (count < 2) continue;
    const rule =
      rules?.sets?.find((item) => item.element === element) ?? SETS[element];
    for (const pieces of [2, 4]) {
      if (count < pieces) continue;
      sets.push({ element, pieces });
      addMods(setMods, pieces === 2 ? rule.two : rule.four);
    }
  }
  for (const [key, value] of Object.entries(setMods)) {
    score += value * gearAffixWeight(key);
  }
  addMods(mods, setMods);

  const beasts = new Map(
    (hero.beasts || []).filter((b) => !b.hatch).map((b) => [b.id, b]),
  );
  const beastId = choice.beast ?? (preset ? 0 : hero.beast_out);
  // applyBuildPreset leaves the current beast in place if its saved replacement is gone.
  const beast = beastId
    ? (beasts.get(beastId) ?? beasts.get(hero.beast_out))
    : null;
  const resonance =
    !!beast &&
    (beast.kind === 'hu'
      ? sets.length > 0
      : counts[beast.element ?? ELEMENTS[beast.kind]] >= 2);
  if (beast)
    addMods(
      mods,
      beast.mods ?? (beast.id === hero.beast_out ? hero.beast_mods : null),
    );
  const style = buildStyle(mods, resonance);
  addMods(mods, permanentMods(hero));
  const loadout = hero.arms?.loadout;
  return {
    score,
    mods,
    sets,
    resonance,
    style,
    equip,
    beast: beast?.id || 0,
    beastSetup: beastSetup(beast, hero, info, resonance),
    weapons: [...(choice.weapons ?? loadout?.weapons ?? [])],
    skill: choice.skill ?? loadout?.skill ?? '',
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
