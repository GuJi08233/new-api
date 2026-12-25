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

// Combat Build Guide uses the view model already returned by the Wendao hero API.
// It deliberately has no side effects so it can be used by the journey page and tests.

export const BUILD_GUIDE_RULES = [
  {
    id: 'qinglian',
    titleKey: 'wendao.buildGuide.archetype.qinglian.title',
    subtitleKey: 'wendao.buildGuide.archetype.qinglian.subtitle',
    mottoKey: 'wendao.buildGuide.archetype.qinglian.motto',
    element: 3,
    checks: [
      {
        id: 'fire-gear',
        type: 'gearElement',
        element: 3,
        target: 2,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.fireGear',
        suggestionKey: 'wendao.buildGuide.gap.fireGear',
      },
      {
        id: 'haste',
        type: 'mod',
        stat: 'haste',
        target: 8,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.haste',
        suggestionKey: 'wendao.buildGuide.gap.haste',
      },
      {
        id: 'speed',
        type: 'mod',
        stat: 'speed',
        target: 8,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.speed',
        suggestionKey: 'wendao.buildGuide.gap.speed',
      },
      {
        id: 'swift-meridians',
        type: 'meridianAny',
        ids: ['chong', 'dai', 'yangqiao'],
        target: 2,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.swiftMeridians',
        suggestionKey: 'wendao.buildGuide.gap.swiftMeridians',
      },
      {
        id: 'swift-weapon',
        type: 'weaponAny',
        ids: ['sword', 'flying_sword', 'chakram', 'whip'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.swiftWeapon',
        suggestionKey: 'wendao.buildGuide.gap.swiftWeapon',
      },
      {
        id: 'swift-skill',
        type: 'skillAny',
        ids: ['shadow_step', 'sword_rain', 'blades'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.swiftSkill',
        suggestionKey: 'wendao.buildGuide.gap.swiftSkill',
      },
    ],
  },
  {
    id: 'jiuxiao',
    titleKey: 'wendao.buildGuide.archetype.jiuxiao.title',
    subtitleKey: 'wendao.buildGuide.archetype.jiuxiao.subtitle',
    mottoKey: 'wendao.buildGuide.archetype.jiuxiao.motto',
    element: 0,
    checks: [
      {
        id: 'metal-gear',
        type: 'gearElement',
        element: 0,
        target: 2,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.metalGear',
        suggestionKey: 'wendao.buildGuide.gap.metalGear',
      },
      {
        id: 'damage',
        type: 'mod',
        stat: 'damage',
        target: 18,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.damage',
        suggestionKey: 'wendao.buildGuide.gap.damage',
      },
      {
        id: 'focus',
        type: 'mod',
        stat: 'focus',
        target: 8,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.focus',
        suggestionKey: 'wendao.buildGuide.gap.focus',
      },
      {
        id: 'thunder-weapon',
        type: 'weaponAny',
        ids: ['thunder', 'chakram', 'flying_sword'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.thunderWeapon',
        suggestionKey: 'wendao.buildGuide.gap.thunderWeapon',
      },
      {
        id: 'thunder-skill',
        type: 'skillAny',
        ids: ['thunder_seal', 'meteor_fall', 'void_nova'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.thunderSkill',
        suggestionKey: 'wendao.buildGuide.gap.thunderSkill',
      },
      {
        id: 'thunder-meridian',
        type: 'meridianAny',
        ids: ['du', 'yinwei'],
        target: 2,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.thunderMeridian',
        suggestionKey: 'wendao.buildGuide.gap.thunderMeridian',
      },
    ],
  },
  {
    id: 'xuanwu',
    titleKey: 'wendao.buildGuide.archetype.xuanwu.title',
    subtitleKey: 'wendao.buildGuide.archetype.xuanwu.subtitle',
    mottoKey: 'wendao.buildGuide.archetype.xuanwu.motto',
    element: 2,
    checks: [
      {
        id: 'water-gear',
        type: 'gearElement',
        element: 2,
        target: 2,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.waterGear',
        suggestionKey: 'wendao.buildGuide.gap.waterGear',
      },
      {
        id: 'vigor',
        type: 'mod',
        stat: 'vigor',
        target: 40,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.vigor',
        suggestionKey: 'wendao.buildGuide.gap.vigor',
      },
      {
        id: 'ward',
        type: 'mod',
        stat: 'ward',
        target: 1,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.ward',
        suggestionKey: 'wendao.buildGuide.gap.ward',
      },
      {
        id: 'turtle',
        type: 'beastKind',
        kind: 'gui',
        weight: 20,
        labelKey: 'wendao.buildGuide.check.turtle',
        suggestionKey: 'wendao.buildGuide.gap.turtle',
      },
      {
        id: 'guard-meridian',
        type: 'meridianAny',
        ids: ['ren', 'dai', 'yangwei'],
        target: 2,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.guardMeridian',
        suggestionKey: 'wendao.buildGuide.gap.guardMeridian',
      },
      {
        id: 'ward-skill',
        type: 'skillAny',
        ids: ['lotus_ward', 'frost_ring'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.wardSkill',
        suggestionKey: 'wendao.buildGuide.gap.wardSkill',
      },
    ],
  },
  {
    id: 'lihuo',
    titleKey: 'wendao.buildGuide.archetype.lihuo.title',
    subtitleKey: 'wendao.buildGuide.archetype.lihuo.subtitle',
    mottoKey: 'wendao.buildGuide.archetype.lihuo.motto',
    element: 3,
    checks: [
      {
        id: 'fire-resonance',
        type: 'setResonance',
        element: 3,
        target: 4,
        weight: 25,
        labelKey: 'wendao.buildGuide.check.fireResonance',
        suggestionKey: 'wendao.buildGuide.gap.fireResonance',
      },
      {
        id: 'area-damage',
        type: 'mod',
        stat: 'damage',
        target: 25,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.areaDamage',
        suggestionKey: 'wendao.buildGuide.gap.areaDamage',
      },
      {
        id: 'area-weapon',
        type: 'weaponAny',
        ids: ['fan', 'talisman', 'thunder'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.areaWeapon',
        suggestionKey: 'wendao.buildGuide.gap.areaWeapon',
      },
      {
        id: 'area-skill',
        type: 'skillAny',
        ids: ['nova', 'meteor_fall', 'thunder_seal'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.areaSkill',
        suggestionKey: 'wendao.buildGuide.gap.areaSkill',
      },
      {
        id: 'fire-meridian',
        type: 'meridianAny',
        ids: ['du', 'yinwei', 'yangqiao'],
        target: 2,
        weight: 10,
        labelKey: 'wendao.buildGuide.check.fireMeridian',
        suggestionKey: 'wendao.buildGuide.gap.fireMeridian',
      },
      {
        id: 'cultivation',
        type: 'cultivation',
        target: 3,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.cultivation',
        suggestionKey: 'wendao.buildGuide.gap.cultivation',
      },
    ],
  },
  {
    id: 'taichu',
    titleKey: 'wendao.buildGuide.archetype.taichu.title',
    subtitleKey: 'wendao.buildGuide.archetype.taichu.subtitle',
    mottoKey: 'wendao.buildGuide.archetype.taichu.motto',
    element: null,
    checks: [
      {
        id: 'sacred-beast',
        type: 'beastStage',
        target: 2,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.sacredBeast',
        suggestionKey: 'wendao.buildGuide.gap.sacredBeast',
      },
      {
        id: 'beast-awaken',
        type: 'beastAwaken',
        target: 1,
        weight: 20,
        labelKey: 'wendao.buildGuide.check.beastAwaken',
        suggestionKey: 'wendao.buildGuide.gap.beastAwaken',
      },
      {
        id: 'beast-bond',
        type: 'beastBond',
        target: 60,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.beastBond',
        suggestionKey: 'wendao.buildGuide.gap.beastBond',
      },
      {
        id: 'beast-meridian',
        type: 'meridianAny',
        ids: ['yangwei', 'yinwei'],
        target: 2,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.beastMeridian',
        suggestionKey: 'wendao.buildGuide.gap.beastMeridian',
      },
      {
        id: 'beast-cultivation',
        type: 'cultivation',
        target: 4,
        weight: 15,
        labelKey: 'wendao.buildGuide.check.beastCultivation',
        suggestionKey: 'wendao.buildGuide.gap.beastCultivation',
      },
      {
        id: 'beast-loadout',
        type: 'skillAny',
        ids: ['lotus_ward', 'blades', 'frost_ring'],
        weight: 15,
        labelKey: 'wendao.buildGuide.check.beastLoadout',
        suggestionKey: 'wendao.buildGuide.gap.beastLoadout',
      },
    ],
  },
];

export const buildGuideRules = BUILD_GUIDE_RULES;
export const BUILD_ARCHETYPES = BUILD_GUIDE_RULES;
export const ARCHETYPES = BUILD_GUIDE_RULES;

export const BUILD_GUIDE_SLOTS = ['weapon_charm', 'robe', 'pendant', 'boots'];

for (const rule of BUILD_GUIDE_RULES) {
  rule.slots = BUILD_GUIDE_SLOTS;
  rule.checks.push({
    id: 'quality-gear',
    type: 'gearQuality',
    minQuality: 3,
    target: 2,
    weight: 10,
    labelKey: 'wendao.buildGuide.check.qualityGear',
    suggestionKey: 'wendao.buildGuide.gap.qualityGear',
  });
}

const ELEMENT_COUNT = 5;
const MOD_KEYS = [
  'damage',
  'speed',
  'haste',
  'pierce',
  'regen',
  'vigor',
  'dodge',
  'focus',
  'reach',
  'ward',
];

const numberOrZero = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const addMods = (target, source) => {
  if (!source) return;
  for (const key of MOD_KEYS) target[key] += numberOrZero(source[key]);
};

const getEquippedGear = (hero) => {
  const summary = hero?.equip_summary?.equipped;
  if (summary && typeof summary === 'object') {
    const seen = new Set();
    const result = [];
    for (const gear of Object.values(summary)) {
      if (!gear || seen.has(gear.id)) continue;
      seen.add(gear.id);
      result.push(gear);
    }
    if (result.length) return result;
  }
  const bag = Array.isArray(hero?.gear_bag) ? hero.gear_bag : [];
  const equipped =
    hero?.equip && typeof hero.equip === 'object' ? hero.equip : {};
  return Object.values(equipped)
    .map((id) => bag.find((gear) => gear?.id === id))
    .filter(Boolean);
};

const getActiveBeast = (hero) => {
  const beasts = Array.isArray(hero?.beasts) ? hero.beasts : [];
  const id = numberOrZero(hero?.beast_out);
  return (
    beasts.find((beast) => beast && beast.id === id && !beast.hatch) || null
  );
};

export const getBuildProfile = (hero) => {
  const gears = getEquippedGear(hero);
  const elementCounts = Array(ELEMENT_COUNT).fill(0);
  const qualityCounts = Array(5).fill(0);
  const mods = Object.fromEntries(MOD_KEYS.map((key) => [key, 0]));
  for (const gear of gears) {
    const element = Math.floor(numberOrZero(gear.element));
    if (element >= 0 && element < ELEMENT_COUNT) elementCounts[element] += 1;
    const quality = Math.floor(numberOrZero(gear.quality));
    if (quality >= 0 && quality < qualityCounts.length)
      qualityCounts[quality] += 1;
    addMods(mods, gear.base);
    for (const affix of Array.isArray(gear.affixes) ? gear.affixes : []) {
      if (MOD_KEYS.includes(affix?.stat))
        mods[affix.stat] += numberOrZero(affix.val);
    }
  }
  const summaryMods = hero?.equip_summary?.total_mods;
  if (summaryMods && typeof summaryMods === 'object') {
    for (const key of MOD_KEYS) mods[key] = numberOrZero(summaryMods[key]);
  }

  const setCounts = Array(ELEMENT_COUNT).fill(0);
  for (const set of Array.isArray(hero?.equip_summary?.sets)
    ? hero.equip_summary.sets
    : []) {
    const element = Math.floor(numberOrZero(set?.element));
    if (element < 0 || element >= ELEMENT_COUNT) continue;
    setCounts[element] = Math.max(
      setCounts[element],
      Math.floor(numberOrZero(set?.count)),
      Math.floor(numberOrZero(set?.pieces)),
    );
  }
  for (let element = 0; element < ELEMENT_COUNT; element += 1) {
    setCounts[element] = Math.max(setCounts[element], elementCounts[element]);
  }

  const levels = hero?.meridian_summary?.levels || hero?.meridians || {};
  const meridians = {};
  for (const [id, level] of Object.entries(levels))
    meridians[id] = Math.max(0, Math.floor(numberOrZero(level)));
  const cards = Array.isArray(hero?.cards) ? hero.cards : [];
  const cultivation = cards.reduce(
    (total, card) => total + (card?.up ? 1 : 0),
    0,
  );
  const loadout = hero?.arms?.loadout || {};
  const activeBeast = getActiveBeast(hero);
  return {
    gears,
    gearCount: gears.length,
    elementCounts,
    qualityCounts,
    mods,
    setCounts,
    meridians,
    weapons: Array.isArray(loadout.weapons) ? loadout.weapons : [],
    skill: typeof loadout.skill === 'string' ? loadout.skill : '',
    cultivation,
    cards,
    beast: activeBeast,
    beastKind: activeBeast?.kind || '',
    beastStage: Math.max(0, Math.floor(numberOrZero(activeBeast?.stage))),
    beastAwaken: Math.max(0, Math.floor(numberOrZero(activeBeast?.awaken))),
    beastBond: Math.max(0, Math.floor(numberOrZero(activeBeast?.bond))),
  };
};

const evaluateCheck = (check, profile) => {
  let current = 0;
  let target = check.target ?? 1;
  let met = false;
  switch (check.type) {
    case 'gearElement':
      current = profile.elementCounts[check.element] || 0;
      met = current >= target;
      break;
    case 'setResonance':
      current = profile.setCounts[check.element] || 0;
      met = current >= target;
      break;
    case 'mod':
      current = profile.mods[check.stat] || 0;
      met = current >= target;
      break;
    case 'gearQuality':
      current = profile.qualityCounts
        .slice(Math.max(0, Math.floor(numberOrZero(check.minQuality))))
        .reduce((sum, count) => sum + count, 0);
      met = current >= target;
      break;
    case 'meridianAny':
      current = Math.max(
        ...check.ids.map((id) => profile.meridians[id] || 0),
        0,
      );
      met = current >= target;
      break;
    case 'weaponAny':
      current = check.ids.some((id) => profile.weapons.includes(id)) ? 1 : 0;
      met = current === 1;
      break;
    case 'skillAny':
      current = check.ids.includes(profile.skill) ? 1 : 0;
      met = current === 1;
      break;
    case 'beastKind':
      current = profile.beastKind === check.kind ? 1 : 0;
      met = current === 1;
      break;
    case 'beastStage':
      current = profile.beastStage;
      met = Boolean(profile.beast) && current >= target;
      break;
    case 'beastAwaken':
      current = profile.beastAwaken;
      met = Boolean(profile.beast) && current >= target;
      break;
    case 'beastBond':
      current = profile.beastBond;
      met = Boolean(profile.beast) && current >= target;
      break;
    case 'cultivation':
      current = profile.cultivation;
      met = current >= target;
      break;
    default:
      current = 0;
  }
  return {
    ...check,
    current,
    target,
    met,
    suggestionParams: {
      missing: Math.max(1, target - current),
      current,
      target,
    },
  };
};

export const evaluateBuildArchetypes = (hero, rules = BUILD_GUIDE_RULES) => {
  const profile = getBuildProfile(hero || {});
  const evaluations = (Array.isArray(rules) ? rules : []).map((rule) => {
    const checks = (Array.isArray(rule.checks) ? rule.checks : []).map(
      (check) => evaluateCheck(check, profile),
    );
    const totalWeight = checks.reduce(
      (sum, check) => sum + Math.max(0, numberOrZero(check.weight)),
      0,
    );
    const earnedWeight = checks.reduce(
      (sum, check) =>
        sum + (check.met ? Math.max(0, numberOrZero(check.weight)) : 0),
      0,
    );
    const percent =
      totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
    return {
      ...rule,
      percent: Math.min(
        100,
        Math.max(0, Number.isFinite(percent) ? percent : 0),
      ),
      score: Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0)),
      checks,
      completed: checks.filter((check) => check.met),
      gaps: checks
        .filter((check) => !check.met)
        .sort(
          (left, right) =>
            numberOrZero(right.weight) - numberOrZero(left.weight),
        )
        .slice(0, 2),
      shortfalls: checks
        .filter((check) => !check.met)
        .sort(
          (left, right) =>
            numberOrZero(right.weight) - numberOrZero(left.weight),
        )
        .slice(0, 2),
      fit: Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0)),
      profile,
      recommended: false,
    };
  });
  const best = evaluations.reduce(
    (winner, item, index) =>
      !winner ||
      item.percent > winner.percent ||
      (item.percent === winner.percent && index < winner.index)
        ? { item, index }
        : winner,
    null,
  );
  if (best) evaluations[best.index].recommended = true;
  return evaluations;
};

export default BUILD_GUIDE_RULES;
