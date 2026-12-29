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
  BUILD_GUIDE_RULES,
  BUILD_GUIDE_SLOTS,
  evaluateBuildArchetypes,
} from './build_guide';

const NO_VALUE = Symbol('missing build guide field');
const MAX_LIST = 128;
const MOD_KEYS = Object.freeze([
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
]);
const HERO_FIELDS = Object.freeze([
  'equip_summary',
  'gear_bag',
  'equip',
  'meridian_summary',
  'meridians',
  'arms',
  'cards',
  'beasts',
  'beast_out',
]);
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

// A gear item or modifier map can occur in multiple places in one snapshot.
// Cache only own fields for this derivation, never across snapshots.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (source === NO_VALUE) return NO_VALUE;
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
    const normalized = normalize(item);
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
  const result = Object.create(null);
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
  return { stat, val: val === NO_VALUE ? 0 : val };
}

function normalizeGear(read, value) {
  if (!isPlainRecord(value)) return null;
  const id = normalizeId(read(value, 'id'));
  if (id === null) return null;
  const element = ownField(read, value, 'element');
  const quality = ownField(read, value, 'quality');
  if (
    (element !== undefined && !safeInteger(element, 0, 4)) ||
    (quality !== undefined && !safeInteger(quality, 0, 4))
  )
    return null;

  const baseValue = read(value, 'base');
  const base =
    baseValue === NO_VALUE ? undefined : normalizeModObject(read, baseValue);
  if (base === null) return null;

  const rolls = read(value, 'affixes');
  const affixes =
    rolls === NO_VALUE || rolls === null
      ? []
      : denseArray(read, rolls, (item) => normalizeAffix(read, item));
  if (affixes === null) return null;
  return {
    id,
    element: element === undefined ? 0 : element,
    quality: quality === undefined ? 0 : quality,
    base,
    affixes,
  };
}

function normalizeMap(read, value, normalize) {
  if (!isPlainRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length > MAX_LIST) return null;
  const result = Object.create(null);
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) return null;
    const item = normalize(read(value, key));
    if (item === null) return null;
    result[key] = item;
  }
  return result;
}

function normalizeSets(read, value) {
  return denseArray(read, value, (item) => {
    if (!isPlainRecord(item)) return null;
    const element = ownField(read, item, 'element');
    const count = ownField(read, item, 'count');
    const pieces = ownField(read, item, 'pieces');
    if (
      (element !== undefined && !safeInteger(element, 0, 4)) ||
      (count !== undefined &&
        !safeInteger(count, 0, BUILD_GUIDE_SLOTS.length)) ||
      (pieces !== undefined &&
        !safeInteger(pieces, 0, BUILD_GUIDE_SLOTS.length))
    )
      return null;
    return {
      element: element === undefined ? 0 : element,
      count: count === undefined ? 0 : count,
      pieces: pieces === undefined ? 0 : pieces,
    };
  });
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
  if (!safeInteger(id, 1)) return null;
  const kind = read(value, 'kind');
  if (kind !== NO_VALUE && typeof kind !== 'string') return null;
  const hatch = read(value, 'hatch');
  const stage = read(value, 'stage');
  const awaken = read(value, 'awaken');
  const bond = read(value, 'bond');
  if (
    (hatch !== NO_VALUE && !safeInteger(hatch, 0)) ||
    (stage !== NO_VALUE && !safeInteger(stage, 0, 2)) ||
    (awaken !== NO_VALUE && !safeInteger(awaken, 0, 3)) ||
    (bond !== NO_VALUE && !safeInteger(bond, 0, 100))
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
  if (
    !isPlainRecord(hero) ||
    !HERO_FIELDS.some((key) => Object.hasOwn(hero, key))
  )
    return null;

  const summary = read(hero, 'equip_summary');
  if (summary !== NO_VALUE && !isPlainRecord(summary)) return null;
  const worn = read(summary, 'equipped');
  const equipped =
    worn === NO_VALUE
      ? {}
      : normalizeMap(read, worn, (gear) => normalizeGear(read, gear));
  if (equipped === null) return null;

  // Match getBuildProfile: a populated summary wins over the inventory.
  let gearBag = [];
  let equip = {};
  if (Object.keys(equipped).length === 0) {
    const ids = read(hero, 'equip');
    equip = ids === NO_VALUE ? {} : normalizeMap(read, ids, normalizeId);
    if (equip === null) return null;
    gearBag = readOptionalArray(read, hero, 'gear_bag', (gear) =>
      normalizeGear(read, gear),
    );
    if (gearBag === null) return null;
  }

  // An explicit empty total overrides all rolls. Missing totals leave gear bonuses intact.
  const totals = read(summary, 'total_mods');
  const totalMods =
    totals === NO_VALUE ? undefined : normalizeModObject(read, totals);
  if (totalMods === null) return null;
  const sets = read(summary, 'sets');
  const normalizedSets = sets === NO_VALUE ? [] : normalizeSets(read, sets);
  if (normalizedSets === null) return null;

  const meridianSummary = read(hero, 'meridian_summary');
  if (meridianSummary !== NO_VALUE && !isPlainRecord(meridianSummary))
    return null;
  const levels = read(meridianSummary, 'levels');
  const source =
    levels === NO_VALUE || levels === undefined
      ? read(hero, 'meridians')
      : levels;
  const meridians =
    source === NO_VALUE
      ? {}
      : normalizeMap(read, source, (level) =>
          safeInteger(level) ? level : null,
        );
  if (meridians === null) return null;

  const cardsValue = read(hero, 'cards');
  const cards = cardsValue === NO_VALUE ? [] : normalizeCards(read, cardsValue);
  if (cards === null) return null;
  const beasts = readOptionalArray(read, hero, 'beasts', (beast) =>
    normalizeBeast(read, beast),
  );
  if (beasts === null) return null;
  const beastOut = read(hero, 'beast_out');
  if (beastOut !== NO_VALUE && !safeInteger(beastOut)) return null;
  const loadout = normalizeLoadout(read, hero);
  if (loadout === null) return null;

  return {
    equip_summary: { equipped, total_mods: totalMods, sets: normalizedSets },
    gear_bag: gearBag,
    equip,
    meridian_summary: { levels: meridians },
    cards,
    beasts,
    beast_out: beastOut === NO_VALUE ? 0 : beastOut,
    arms: { loadout },
  };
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
    suggestionParams: check.suggestionParams,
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
    if (!isPlainRecord(snapshot)) return null;
    const read = snapshotReader();
    const nestedHero = read(snapshot, 'hero');
    const normalized = normalizeHero(
      read,
      nestedHero === NO_VALUE ? snapshot : nestedHero,
    );
    if (normalized === null) return null;

    // The guide evaluator reads optional targets and indexes a plain object
    // for meridians. Only offer it IDs present in the verified projection.
    const levels = normalized.meridian_summary.levels;
    const rules = BUILD_GUIDE_RULES.map((rule) => ({
      ...rule,
      checks: rule.checks.map((check) => {
        const own = { __proto__: null, ...check };
        if (own.type === 'meridianAny')
          own.ids = own.ids.filter((id) => Object.hasOwn(levels, id));
        return own;
      }),
    }));
    const evaluations = evaluateBuildArchetypes(normalized, rules);
    // Multiple individually safe rolls can still produce an unsafe total.
    if (
      evaluations.some((row) =>
        row.checks.some((check) => !safeInteger(check.current)),
      )
    )
      return null;
    const archetypes = evaluations.map((evaluation) => {
      // Stable sorting preserves the guide's rule order for equal weights.
      const shortfalls = evaluation.checks
        .filter((check) => !check.met)
        .sort((left, right) => right.weight - left.weight)
        .map((check, index) => ({ ...checkView(check), priority: index + 1 }));
      return {
        id: evaluation.id,
        titleKey: evaluation.titleKey,
        subtitleKey: evaluation.subtitleKey,
        percent: evaluation.percent,
        recommended: evaluation.recommended,
        shortfalls,
        gaps: shortfalls.slice(0, 3),
        completed: evaluation.completed.map(checkView),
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
