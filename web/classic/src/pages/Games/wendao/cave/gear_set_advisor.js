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

import { EQUIP_SET_RULES, EQUIP_SLOTS, GEAR_MOD_CAPS } from './text';

const stats = Object.keys(GEAR_MOD_CAPS);
const knownElement = (element) =>
  Number.isSafeInteger(element) &&
  element >= 0 &&
  element < EQUIP_SET_RULES.length;

// One read per own field, even for shared entries, throwing accessors and
// sparse arrays. Never invoke a snapshot's iterator, coercion or array methods.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key, onFailure) => {
    if (!source || typeof source !== 'object') return;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      try {
        fields.set(key, Object.hasOwn(source, key) ? source[key] : undefined);
      } catch {
        fields.set(key, onFailure);
      }
    }
    return fields.get(key);
  };
}

function record(value) {
  try {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value;
  } catch {
    // Revoked proxy.
  }
}

function entries(value, read) {
  try {
    if (!Array.isArray(value)) return null;
    const length = read(value, 'length');
    if (!Number.isSafeInteger(length) || length < 0) return null;
    return Object.getOwnPropertyNames(value)
      .filter((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < length)
      .map((key) => read(value, key));
  } catch {
    return null;
  }
}

function bonus(value, read) {
  const source = record(value);
  if (!source) return null;
  const mods = {};
  for (const stat of stats) {
    const amount = read(source, stat);
    if (Number.isSafeInteger(amount) && amount > 0) mods[stat] = amount;
  }
  return Object.keys(mods).length ? mods : null;
}

// GearSetCodexPanel shares this projection with the advisor. Only the original
// infusion/reforge view needs item details and quotes, never the advisor.
export function readGearSetSnapshot(input, { plans = false } = {}) {
  const read = snapshotReader();
  const view = record(input);
  const hero = record(read(view, 'hero'));
  const bag = hero ? read(hero, 'gear_bag') : read(view, 'gearBag');
  const worn = record(read(hero ?? view, 'equip'));
  const equip = Object.create(null);
  for (const slot of EQUIP_SLOTS) {
    const id = read(worn, slot);
    if (Number.isSafeInteger(id) && id > 0) equip[slot] = id;
  }

  const affix = (entry) => {
    const field = record(entry);
    return { stat: read(field, 'stat'), val: read(field, 'val') };
  };
  const ids = new Set();
  const gearBag = [];
  for (const item of entries(bag, read) ?? []) {
    const source = record(item);
    const id = read(source, 'id');
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) continue;
    // Hero.gearByID resolves the first ID before checking the slot.
    ids.add(id);
    const slot = read(source, 'slot');
    if (!EQUIP_SLOTS.includes(slot)) continue;
    const element = read(source, 'element');
    const gear = { id, slot, element: knownElement(element) ? element : null };
    if (plans && equip[slot] === id) {
      for (const key of ['quality', 'realm', 'enhance', 'enchant']) {
        gear[key] = read(source, key);
      }
      gear.base = affix(read(source, 'base'));
      const affixes = read(source, 'affixes', false) ?? [];
      const list = entries(affixes, read);
      // slotPlan must reject a malformed or sparse affix list. Treating it
      // as empty would produce a false positive infusion recommendation.
      gear.affixes =
        list && list.length === read(affixes, 'length')
          ? list.map(affix)
          : [null];
    }
    gearBag.push(gear);
  }

  const source = record(read(view, 'rules'));
  const elements = new Set();
  const rules = { sets: [] };
  for (const entry of entries(read(source, 'sets'), read) ?? []) {
    const rule = record(entry);
    const element = read(rule, 'element');
    if (!knownElement(element) || elements.has(element)) continue;
    elements.add(element);
    rules.sets.push({
      element,
      two: bonus(read(rule, 'two'), read),
      four: bonus(read(rule, 'four'), read),
    });
  }
  if (plans) {
    for (const key of [
      'enhance_costs',
      'enchants',
      'reforge_essence',
      'reforge_stone',
      'reforge_lock_ess_pct',
      'reforge_lock_stone_pct',
    ]) {
      rules[key] = read(source, key);
    }
  }
  return { gearBag, equip, rules };
}

// equipSummary stacks both tiers at four pieces. These are raw set effects,
// before fight caps, gear stats and any other sources of combat modifiers.
function activeBonuses(sets) {
  const result = Object.create(null);
  for (const set of sets) {
    for (const tier of set.tiers) {
      if (tier.gap) continue;
      if (!tier.mods) return null;
      for (const [stat, amount] of Object.entries(tier.mods)) {
        const sum = (result[stat] ?? 0) + amount;
        if (!Number.isSafeInteger(sum)) return null;
        result[stat] = sum;
      }
    }
  }
  return result;
}

export function deriveGearSetAdvisor(input) {
  const { gearBag, equip, rules } = readGearSetSnapshot(input);
  const byElement = new Map(rules.sets.map((rule) => [rule.element, rule]));
  const collected = EQUIP_SET_RULES.map(() => new Set());
  const worn = new Map();
  for (const { id, element, slot } of gearBag) {
    if (element === null) continue;
    collected[element].add(slot);
    if (equip[slot] === id) worn.set(slot, element);
  }

  const sets = collected.map((slots, element) => {
    const rule = byElement.get(element);
    const available = [];
    const missing = [];
    for (const slot of EQUIP_SLOTS) {
      if (!slots.has(slot)) missing.push(slot);
      else if (worn.get(slot) !== element) available.push(slot);
    }
    const count = slots.size - available.length;
    const tiers = [
      { pieces: 2, mods: rule?.two ?? null },
      { pieces: 4, mods: rule?.four ?? null },
    ].map((tier) => ({ ...tier, gap: Math.max(0, tier.pieces - count) }));
    const next = tiers.find((tier) => tier.gap > 0);
    return {
      element,
      count,
      collected: slots.size,
      tiers,
      available,
      missing,
      target: next?.pieces ?? null,
      gap: next?.gap ?? 0,
      toCollect: Math.max(0, (next?.gap ?? 0) - available.length),
    };
  });
  // Prefer a reachable tier, fewer changes, then the higher tier. Preserve
  // element order for ties. Never suggest breaking an equipped four-piece set.
  const complete = sets.find((set) => !set.gap) ?? null;
  const priority = complete
    ? null
    : (sets
        .filter((set) => set.collected)
        .sort(
          (a, b) =>
            a.toCollect - b.toCollect ||
            a.gap - b.gap ||
            b.target - a.target ||
            b.collected - a.collected,
        )[0] ?? null);
  return {
    sets,
    priority,
    complete,
    active: sets.filter((set) => set.count >= 2).length,
    bonuses: activeBonuses(sets),
  };
}
