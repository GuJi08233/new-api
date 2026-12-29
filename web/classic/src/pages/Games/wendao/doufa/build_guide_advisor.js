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

import { BUILD_GUIDE_RULES, evaluateBuildArchetypes } from './build_guide';

const NO_VALUE = Symbol('missing build guide field');
const MAX_LIST = 128;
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
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function safeInteger(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function reader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (
      source === null ||
      (typeof source !== 'object' && typeof source !== 'function')
    )
      return NO_VALUE;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      fields.set(key, Object.hasOwn(source, key) ? source[key] : NO_VALUE);
    }
    return fields.get(key);
  };
}

function ownField(read, source, key) {
  const value = read(source, key);
  return value === NO_VALUE ? undefined : value;
}

function denseArray(read, value, normalize) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    return null;
  const length = read(value, 'length');
  if (!safeInteger(length, 0, MAX_LIST)) return null;
  const result = [];
  for (let index = 0; index < length; index += 1) {
    const item = read(value, index);
    if (item === NO_VALUE) return null;
    const normalized = normalize(item, index);
    if (normalized === null) return null;
    result.push(normalized);
  }
  return result;
}

function readOptionalArray(read, source, key, normalize) {
  const value = read(source, key);
  if (value === NO_VALUE) return [];
  return denseArray(read, value, normalize);
}

function normalizeId(value) {
  if (typeof value === 'string') return value.length > 0 ? value : null;
  return safeInteger(value, 0) ? value : null;
}

function normalizeModObject(read, value) {
  if (!isPlainRecord(value)) return null;
  const result = {};
  for (const key of MOD_KEYS) {
    const amount = read(value, key);
    if (amount === NO_VALUE) continue;
    if (!safeInteger(amount, 0)) return null;
    result[key] = amount;
  }
  return result;
}

function normalizeAffix(read, value) {
  if (!isPlainRecord(value)) return null;
  const stat = read(value, 'stat');
  if (stat === NO_VALUE || typeof stat !== 'string') return null;
  const val = read(value, 'val');
  if (val !== NO_VALUE && !safeInteger(val, 0)) return null;
  return val === NO_VALUE ? { stat } : { stat, val };
}

function normalizeGear(read, value) {
  if (!isPlainRecord(value)) return null;
  const id = normalizeId(read(value, 'id'));
  if (id === null) return null;
  const element = ownField(read, value, 'element');
  const quality = ownField(read, value, 'quality');
  if (
    (element !== undefined && !safeInteger(element, 0, 4)) ||
    (quality !== undefined && !safeInteger(quality, 0, 10))
  )
    return null;

  const baseValue = read(value, 'base');
  if (baseValue !== NO_VALUE && !isPlainRecord(baseValue)) return null;
  const base =
    baseValue === NO_VALUE ? {} : normalizeModObject(read, baseValue);
  if (base === null) return null;

  const affixes = readOptionalArray(read, value, 'affixes', (item) =>
    normalizeAffix(read, item),
  );
  if (affixes === null) return null;
  return {
    id,
    element: element === undefined ? 0 : element,
    quality: quality === undefined ? 0 : quality,
    base,
    affixes,
  };
}

function normalizeGearMap(read, value) {
  if (!isPlainRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length > MAX_LIST) return null;
  const result = {};
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) return null;
    const gear = normalizeGear(read, read(value, key));
    if (gear === null) return null;
    result[key] = gear;
  }
  return result;
}

function normalizeGearBag(read, value) {
  return denseArray(read, value, (item) => normalizeGear(read, item));
}

function normalizeSets(read, value) {
  return denseArray(read, value, (item) => {
    if (!isPlainRecord(item)) return null;
    const element = ownField(read, item, 'element');
    const count = ownField(read, item, 'count');
    const pieces = ownField(read, item, 'pieces');
    if (
      (element !== undefined && !safeInteger(element, 0, 4)) ||
      (count !== undefined && !safeInteger(count, 0)) ||
      (pieces !== undefined && !safeInteger(pieces, 0))
    )
      return null;
    return {
      element: element === undefined ? 0 : element,
      count: count === undefined ? 0 : count,
      pieces: pieces === undefined ? 0 : pieces,
    };
  });
}

function normalizeLevels(read, value) {
  if (!isPlainRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length > MAX_LIST) return null;
  const result = {};
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) return null;
    const level = read(value, key);
    if (!safeInteger(level, 0)) return null;
    result[key] = level;
  }
  return result;
}

function normalizeCards(read, value) {
  return denseArray(read, value, (item) => {
    if (!isPlainRecord(item)) return null;
    const up = read(item, 'up');
    if (up !== NO_VALUE && typeof up !== 'boolean') return null;
    return { up: up === true };
  });
}

function normalizeBeast(read, value) {
  if (!isPlainRecord(value)) return null;
  const id = read(value, 'id');
  if (!safeInteger(id, 0)) return null;
  const kind = read(value, 'kind');
  if (kind !== NO_VALUE && typeof kind !== 'string') return null;
  const hatch = read(value, 'hatch');
  const stage = read(value, 'stage');
  const awaken = read(value, 'awaken');
  const bond = read(value, 'bond');
  if (
    (hatch !== NO_VALUE && !safeInteger(hatch, 0)) ||
    (stage !== NO_VALUE && !safeInteger(stage, 0)) ||
    (awaken !== NO_VALUE && !safeInteger(awaken, 0)) ||
    (bond !== NO_VALUE && !safeInteger(bond, 0))
  )
    return null;
  return {
    id,
    kind: kind === NO_VALUE ? '' : kind,
    hatch: hatch === NO_VALUE ? 0 : hatch,
    stage: stage === NO_VALUE ? 0 : stage,
    awaken: awaken === NO_VALUE ? 0 : awaken,
    bond: bond === NO_VALUE ? 0 : bond,
  };
}

function normalizeLoadout(read, hero) {
  const arms = read(hero, 'arms');
  if (arms === NO_VALUE) return { weapons: [], skill: '' };
  if (!isPlainRecord(arms)) return null;
  const loadout = read(arms, 'loadout');
  if (loadout === NO_VALUE) return { weapons: [], skill: '' };
  if (!isPlainRecord(loadout)) return null;
  const weapons = readOptionalArray(read, loadout, 'weapons', (item) =>
    typeof item === 'string' && item.length > 0 ? item : null,
  );
  if (weapons === null) return null;
  const skill = read(loadout, 'skill');
  if (skill !== NO_VALUE && typeof skill !== 'string') return null;
  return { weapons, skill: skill === NO_VALUE ? '' : skill };
}

function normalizeHero(read, hero) {
  if (!isPlainRecord(hero)) return null;

  const summary = read(hero, 'equip_summary');
  if (summary !== NO_VALUE && !isPlainRecord(summary)) return null;
  const equipped = summary === NO_VALUE ? NO_VALUE : read(summary, 'equipped');
  if (equipped !== NO_VALUE && !isPlainRecord(equipped)) return null;
  const equippedMap =
    equipped === NO_VALUE ? null : normalizeGearMap(read, equipped);
  if (equippedMap === null && equipped !== NO_VALUE) return null;

  const gearBagValue = read(hero, 'gear_bag');
  const gearBag =
    gearBagValue === NO_VALUE ? [] : normalizeGearBag(read, gearBagValue);
  if (gearBag === null) return null;
  const equipValue = read(hero, 'equip');
  if (equipValue !== NO_VALUE && !isPlainRecord(equipValue)) return null;
  const equip = equipValue === NO_VALUE ? {} : normalizeIdMap(read, equipValue);
  if (equip === null) return null;

  const totalMods =
    summary === NO_VALUE ? NO_VALUE : read(summary, 'total_mods');
  if (totalMods !== NO_VALUE && normalizeModObject(read, totalMods) === null)
    return null;
  const sets = summary === NO_VALUE ? NO_VALUE : read(summary, 'sets');
  const normalizedSets = sets === NO_VALUE ? [] : normalizeSets(read, sets);
  if (normalizedSets === null) return null;

  const summaryLevels = read(hero, 'meridian_summary');
  if (summaryLevels !== NO_VALUE && !isPlainRecord(summaryLevels)) return null;
  const levelsValue =
    summaryLevels === NO_VALUE ? NO_VALUE : read(summaryLevels, 'levels');
  const meridiansValue = read(hero, 'meridians');
  const levelsSource =
    levelsValue !== NO_VALUE && levelsValue !== undefined
      ? levelsValue
      : meridiansValue === NO_VALUE
        ? {}
        : meridiansValue;
  const meridians = normalizeLevels(read, levelsSource);
  if (meridians === null) return null;

  const cardsValue = read(hero, 'cards');
  const cards = cardsValue === NO_VALUE ? [] : normalizeCards(read, cardsValue);
  if (cards === null) return null;
  const beastsValue = read(hero, 'beasts');
  const beasts =
    beastsValue === NO_VALUE
      ? []
      : denseArray(read, beastsValue, (item) => normalizeBeast(read, item));
  if (beasts === null) return null;
  const beastOut = read(hero, 'beast_out');
  if (beastOut !== NO_VALUE && !safeInteger(beastOut, 0)) return null;
  const loadout = normalizeLoadout(read, hero);
  if (loadout === null) return null;

  const normalized = {
    equip_summary: {
      equipped: equippedMap ?? {},
      total_mods:
        totalMods === NO_VALUE ? {} : normalizeModObject(read, totalMods),
      sets: normalizedSets,
    },
    gear_bag: gearBag,
    equip,
    meridian_summary: { levels: meridians },
    cards,
    beasts,
    beast_out: beastOut === NO_VALUE ? 0 : beastOut,
    arms: { loadout },
  };
  return normalized;
}

function normalizeIdMap(read, value) {
  if (!isPlainRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length > MAX_LIST) return null;
  const result = {};
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) return null;
    const id = read(value, key);
    if (normalizeId(id) === null) return null;
    result[key] = id;
  }
  return result;
}

function checkView(check) {
  return {
    id: check.id,
    labelKey: check.labelKey,
    suggestionKey: check.suggestionKey,
    current: check.current,
    target: check.target,
    missing: Math.max(0, check.target - check.current),
    weight: check.weight,
    met: check.met,
    suggestionParams: {
      missing: Math.max(1, check.target - check.current),
      current: check.current,
      target: check.target,
    },
  };
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

export function deriveBuildGuideAdvisor(snapshot) {
  try {
    const read = reader();
    if (!isPlainRecord(snapshot)) return null;
    const nestedHero = read(snapshot, 'hero');
    const hero = nestedHero === NO_VALUE ? snapshot : nestedHero;
    const knownFields = [
      'equip_summary',
      'gear_bag',
      'equip',
      'meridian_summary',
      'meridians',
      'arms',
      'cards',
      'beasts',
      'beast_out',
    ];
    if (
      !isPlainRecord(hero) ||
      !knownFields.some((key) => read(hero, key) !== NO_VALUE)
    )
      return null;
    const normalized = normalizeHero(read, hero);
    if (normalized === null) return null;

    const evaluations = evaluateBuildArchetypes(normalized);
    if (
      !Array.isArray(evaluations) ||
      evaluations.length !== BUILD_GUIDE_RULES.length
    )
      return null;
    const archetypes = evaluations.map((evaluation) => {
      const checks = evaluation.checks.map(checkView);
      const shortfalls = checks
        .map((check, index) => ({ check, index }))
        .filter(({ check }) => !check.met)
        .sort(
          (left, right) =>
            right.check.weight - left.check.weight || left.index - right.index,
        )
        .map(({ check }, index) => ({ ...check, priority: index + 1 }));
      return {
        id: evaluation.id,
        titleKey: evaluation.titleKey,
        subtitleKey: evaluation.subtitleKey,
        percent: evaluation.percent,
        recommended: evaluation.recommended,
        shortfalls,
        gaps: shortfalls.slice(0, 3),
        completed: checks.filter((check) => check.met),
      };
    });
    const recommended = archetypes.find((item) => item.recommended);
    return freeze({
      recommended: recommended?.id ?? null,
      archetypes,
    });
  } catch {
    return null;
  }
}

export default deriveBuildGuideAdvisor;
