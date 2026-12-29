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
  meridianResonanceRules,
  validMeridianCost,
} from './meridian_codex';
import { GEAR_MOD_CAPS, gearRows, gearSnapshotReader } from './text';

const MAX_REALM = 6;
const MOD_KEYS = Object.keys(GEAR_MOD_CAPS);
const validCount = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;
const units = ({ stone, essence }) => stone + essence;

function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

// The open codex and its advisor share one bounded copy of the wire fields.
// The reader caches failed accessors and aliases, including array slots.
// Only the original codex needs the cumulative effects and bonus tables.
export function readMeridianCodexSnapshot(input, options) {
  const read = gearSnapshotReader(null);
  const fields = (source, keys) => {
    if (!record(source)) return null;
    const row = Object.create(null);
    for (const key of keys) {
      const value = read(source, key);
      if (value !== undefined) row[key] = value;
      else if (key in source) row[key] = null;
    }
    return row;
  };
  try {
    if (!record(input)) return null;
    const effects = read(options, 'effects') === true;
    const canPlan = read(input, 'canPlan');
    const raw = meridianResonanceRules(read(input, 'resonanceRules'), read);
    const rules = gearRows(raw, DEFAULT_RESONANCE_RULES.length, read)?.map(
      (rule) => {
        const row = fields(rule, ['id', 'target']);
        if (!row) return null;
        row.required = gearRows(
          read(rule, 'required'),
          MERIDIAN_IDS.length,
          read,
        );
        if (effects) {
          row.nascent = fields(read(rule, 'nascent'), RESONANCE_BONUS_KEYS);
          row.grand = fields(read(rule, 'grand'), RESONANCE_BONUS_KEYS);
        }
        return row;
      },
    );
    const specs = gearRows(
      read(input, 'specs'),
      MERIDIAN_IDS.length,
      read,
    )?.map((spec) => {
      const row = fields(spec, ['id', 'min_realm']);
      if (!row) return null;
      row.costs = gearRows(read(spec, 'costs'), MAX_MERIDIAN_LEVEL, read)?.map(
        (cost) =>
          record(cost) && Reflect.ownKeys(cost).length === 2
            ? fields(cost, ['stone', 'essence'])
            : null,
      );
      if (effects) {
        row.tier = read(spec, 'tier');
        row.level_mods = gearRows(
          read(spec, 'level_mods'),
          MAX_MERIDIAN_LEVEL,
          read,
        )?.map((mods) => fields(mods, MOD_KEYS));
        for (const key of ['cultivate_pct', 'beast_pct', 'forge_luck_pct']) {
          row[key] = gearRows(read(spec, key), MAX_MERIDIAN_LEVEL, read);
        }
      }
      return row;
    });
    return {
      __proto__: null,
      canPlan: canPlan === undefined || canPlan === true,
      specs,
      resonanceRules: raw === undefined ? undefined : (rules ?? null),
      levels: fields(read(input, 'levels'), MERIDIAN_IDS),
      maxLevel: read(input, 'maxLevel'),
      realm: read(input, 'realm'),
      inBattle: read(input, 'inBattle'),
      stone: read(input, 'stone'),
      essence: read(input, 'essence'),
    };
  } catch {
    // A revoked proxy or a failing property descriptor cannot certify a quote.
    return null;
  }
}

// Each target is an independent prefix purchase. Charge each missing level
// once, then subtract the shared stock once, never once per meridian.
function milestonePlan(id, target, members, view) {
  const cost = { stone: 0, essence: 0 };
  const gaps = [];
  let locked = false;
  let steps = 0;
  for (const node of members) {
    if (node.level >= target) continue;
    locked ||= node.locked;
    steps += target - node.level;
    for (let i = node.level; i < target; i++) {
      cost.stone += node.costs[i].stone;
      cost.essence += node.costs[i].essence;
      if (!Number.isSafeInteger(units(cost))) return null;
    }
    const next = node.costs[node.level];
    gaps.push({
      id: node.id,
      from: node.level,
      to: target,
      cost: next,
      ready:
        !view.inBattle &&
        !node.locked &&
        view.stone >= next.stone &&
        view.essence >= next.essence,
    });
  }
  gaps.sort(
    (a, b) =>
      Number(b.ready) - Number(a.ready) || units(a.cost) - units(b.cost),
  );
  const missing = {
    stone: Math.max(0, cost.stone - view.stone),
    essence: Math.max(0, cost.essence - view.essence),
  };
  return { id, target, gaps, steps, cost, missing, locked };
}

export function deriveMeridianCodexAdvisor(input) {
  const view = readMeridianCodexSnapshot(input);
  if (!view) return null;
  const { specs, levels, maxLevel, realm, inBattle, stone, essence } = view;
  // Legacy journey snapshots may omit the entire resonance table. A supplied
  // but broken table must never silently turn into the default four sets.
  const { resonanceRules = DEFAULT_RESONANCE_RULES } = view;
  if (
    !view.canPlan ||
    !levels ||
    maxLevel !== MAX_MERIDIAN_LEVEL ||
    specs?.length !== MERIDIAN_IDS.length ||
    resonanceRules?.length !== DEFAULT_RESONANCE_RULES.length ||
    !validCount(realm, MAX_REALM) ||
    typeof inBattle !== 'boolean' ||
    !validCount(stone) ||
    !validCount(essence)
  )
    return null;

  const nodes = [];
  let totalLevel = 0;
  for (const id of MERIDIAN_IDS) {
    const spec = specs.find((item) => item?.id === id);
    const level = Object.hasOwn(levels, id) ? levels[id] : 0;
    if (
      !validCount(level, maxLevel) ||
      !validCount(spec?.min_realm, MAX_REALM) ||
      spec.costs?.length !== maxLevel ||
      !spec.costs.every(validMeridianCost)
    )
      return null;
    nodes.push({
      id,
      level,
      costs: spec.costs,
      locked: realm < spec.min_realm,
    });
    totalLevel += level;
  }

  const plans = [];
  for (const { id, required, target } of DEFAULT_RESONANCE_RULES) {
    const rule = resonanceRules.find((entry) => entry?.id === id);
    if (
      rule?.target !== target ||
      rule.required?.length !== required.length ||
      !required.every((key) => rule.required.includes(key))
    )
      return null;
    const members = nodes.filter((node) => required.includes(node.id));
    const floor = Math.min(...members.map((node) => node.level));
    if (floor === target) continue;
    const plan = milestonePlan(id, floor === 0 ? 1 : target, members, view);
    if (!plan) return null;
    plans.push(plan);
    // The eight-meridian milestones coincide with Grand Cycle at levels
    // one and three. Reaching two is collection progress only.
    if (id === 'grand_cycle' && floor === 1) {
      const second = milestonePlan('all', 2, members, view);
      if (!second) return null;
      plans.push(second);
    }
  }
  plans.sort(
    (a, b) =>
      Number(a.locked) - Number(b.locked) ||
      units(a.missing) - units(b.missing) ||
      units(a.cost) - units(b.cost) ||
      a.steps - b.steps,
  );
  const first = plans.find((plan) => !plan.locked && plan.gaps[0].ready);
  const maxLevels = nodes.length * maxLevel;
  return {
    totalLevel,
    maxLevels,
    percent: Math.round((totalLevel * 1000) / maxLevels) / 10,
    nodes: nodes.map(({ id, level }) => ({ id, level })),
    inBattle,
    plans,
    recommendation: first?.gaps[0] ?? null,
  };
}
