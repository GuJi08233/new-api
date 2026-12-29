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

import { MAX_ROOM } from './cave_advisor';
import { furnaceSlots, MAX_ELIXIR_STACK, MAX_FURNACES } from './text';

const MAX_ROWS = 64;
const MAX_MASTERY = 10; // pkg/wendao/elixir.go masteryMax
const MATERIAL_KEYS = ['stone', 'herb', 'ore', 'rep'];
// Only ElixirRecipes can be brewed. The three rare ingredients are mandatory.
const RECIPE_RARES = new Map([
  ['cuiti', undefined],
  ['jingang', undefined],
  ['longhu', 'zhuguo'],
  ['wudao', 'lingzhi'],
  ['jiuzhuan', 'lotus'],
]);
const ABSENT = Symbol();

function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

// A HeroView can alias the rules, inventory and the advisor inputs. Cache both
// successful and failed reads so one hostile getter can never run twice.
function snapshotReader() {
  const cache = new WeakMap();
  return (source, key, fallback) => {
    if (source === null || typeof source !== 'object') return undefined;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      let value;
      try {
        value = Object.hasOwn(source, key) ? source[key] : ABSENT;
      } catch {
        value = null;
      }
      fields.set(key, value);
    }
    const value = fields.get(key);
    return value === ABSENT ? fallback : value;
  };
}

function safeInt(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum
    ? value
    : null;
}

function readList(value, read, limit = MAX_ROWS) {
  try {
    if (!Array.isArray(value)) return null;
  } catch {
    return null;
  }
  const length = read(value, 'length');
  if (!Number.isSafeInteger(length) || length < 0 || length > limit)
    return null;
  const rows = [];
  for (let index = 0; index < length; index++)
    rows.push(read(value, String(index)));
  return rows;
}

function slotCount(level, rules, hero, read) {
  if (level === 0) return 0;
  const reported = read(hero, 'furnace_slots');
  if (reported !== undefined) return safeInt(reported, 0, MAX_FURNACES);
  const slots = read(rules, 'slots');
  if (slots === undefined) return furnaceSlots(level);
  const table = readList(slots, read, MAX_ROOM + 1);
  return table && level < table.length
    ? safeInt(table[level], 0, MAX_FURNACES)
    : null;
}

function readStock(read, bag, key) {
  // Cost omits zeros, and the sect's Rare map is sparse. A missing bag or
  // failed read, unlike an absent entry in a known bag, gives no stock count.
  return isRecord(bag) ? safeInt(read(bag, key, 0)) : null;
}

function recipeMaterials(recipe, res, rare, read) {
  const cost = read(recipe.raw, 'cost');
  if (!isRecord(cost)) return null;
  try {
    if (Object.keys(cost).some((key) => !MATERIAL_KEYS.includes(key)))
      return null;
  } catch {
    return null;
  }
  const materials = [];
  let hasCost = false;
  for (const key of MATERIAL_KEYS) {
    const raw = read(cost, key, ABSENT);
    if (raw === ABSENT) continue;
    hasCost = true;
    const need = safeInt(raw);
    if (need === null) return null;
    if (need > 0)
      materials.push({
        key,
        need,
        have: readStock(read, res, key),
        rare: false,
      });
  }
  if (!hasCost) return null;
  const rareKey = read(recipe.raw, 'rare');
  const rareNeed = read(recipe.raw, 'rare_n');
  if (rareKey !== RECIPE_RARES.get(recipe.id)) return null;
  if (rareKey !== undefined || rareNeed !== undefined) {
    const need = safeInt(rareNeed, 1);
    if (!rareKey || need === null) return null;
    materials.push({
      key: rareKey,
      need,
      have: readStock(read, rare, rareKey),
      rare: true,
    });
  }
  return materials;
}

function readInventory(read, hero, id) {
  const elixirs = read(hero, 'elixirs');
  const mastery = read(hero, 'mastery');
  const stock = isRecord(elixirs) ? readList(read(elixirs, id), read, 3) : null;
  const validStock =
    stock?.length === 3 &&
    stock.every((item) => safeInt(item, 0, MAX_ELIXIR_STACK) !== null);
  const masteryLevel = isRecord(mastery)
    ? safeInt(read(mastery, id), 0, MAX_MASTERY)
    : null;
  // collect increments mastery on success. takeElixir can delete the last dose.
  return {
    stock: validStock ? stock : null,
    mastery: masteryLevel ?? 0,
    collected:
      masteryLevel > 0 || (validStock && stock.some((item) => item > 0)),
  };
}

function normalizeRecipe(raw, index, read, seen) {
  if (!isRecord(raw)) return null;
  const id = read(raw, 'id');
  if (!RECIPE_RARES.has(id) || seen.has(id)) return null;
  const furnace = safeInt(read(raw, 'furnace'), 1, MAX_ROOM);
  const hours = safeInt(read(raw, 'hours'), 1, Number.MAX_SAFE_INTEGER);
  const yieldCount = safeInt(read(raw, 'yield'), 1, MAX_ELIXIR_STACK);
  if (furnace === null || hours === null || yieldCount === null) return null;
  const graded = read(raw, 'graded');
  if (graded !== undefined && typeof graded !== 'boolean') return null;
  seen.add(id);
  return {
    raw,
    id,
    index,
    furnace,
    hours,
    yield: yieldCount,
    graded: graded ?? id !== 'jiuzhuan',
  };
}

function normalizeRules(input, read) {
  const rawRules = isRecord(input) ? input : undefined;
  const rows = readList(read(rawRules, 'recipes'), read);
  if (!rows) return [];
  const recipes = [];
  const seen = new Set();
  for (let index = 0; index < rows.length; index++) {
    const recipe = normalizeRecipe(rows[index], index, read, seen);
    if (recipe) recipes.push(recipe);
  }
  return recipes;
}

export function readAlchemyCodexAdvisor(input) {
  if (!isRecord(input)) return null;
  const read = snapshotReader();
  const hero = read(input, 'hero', input);
  if (!isRecord(hero)) return null;
  const cave = read(hero, 'cave');
  if (!isRecord(cave)) return null;
  const level = safeInt(read(cave, 'furnace', 0), 0, MAX_ROOM);
  if (level === null) return null;

  let rules = read(input, 'rules');
  if (rules === undefined) {
    const info = read(input, 'info');
    const journey = isRecord(info) ? read(info, 'journey', info) : null;
    if (isRecord(journey)) rules = read(journey, 'elixir');
  }
  const recipes = normalizeRules(rules, read);
  if (!recipes.length) return null;
  const furnaces = read(hero, 'furnaces');
  const furnaceRows =
    furnaces === undefined ? [] : readList(furnaces, read, MAX_FURNACES);
  return {
    read,
    hero,
    recipes,
    res: read(input, 'res'),
    rare: read(input, 'rare'),
    level,
    slots: slotCount(level, rules, hero, read),
    occupied: furnaceRows ? furnaceRows.length : null,
  };
}

export function deriveAlchemyCodexAdvisor(input, shared) {
  const view = shared ?? readAlchemyCodexAdvisor(input);
  if (!view) return null;
  const { read, hero, recipes: normalized } = view;
  const recipeRows = [];
  const byLevel = new Map();
  const free =
    view.slots === null || view.occupied === null
      ? null
      : Math.max(0, view.slots - view.occupied);

  for (const recipe of normalized) {
    const inventory = readInventory(read, hero, recipe.id);
    const costs = recipeMaterials(recipe, view.res, view.rare, read);
    const materials = (costs ?? []).map((item) => ({
      ...item,
      batches: item.have === null ? null : Math.floor(item.have / item.need),
      missing: item.have === null ? null : Math.max(0, item.need - item.have),
    }));
    const shortages = materials
      .filter(({ missing }) => missing !== null && missing > 0)
      .map(({ key, missing, rare }) => ({ key, missing, rare }));
    const unlocked = recipe.furnace <= view.level;
    const inventoryKnown =
      costs !== null && materials.every(({ have }) => have !== null);
    // As in deriveAlchemyCodex, explicit zero costs have no material limit
    // (Math.min of an empty list). Slots still cap starts. The bag only affects collection.
    const maxBatches = !unlocked
      ? 0
      : inventoryKnown
        ? Math.min(...materials.map(({ batches }) => batches))
        : null;
    const availableNow =
      free === null || maxBatches === null ? null : Math.min(free, maxBatches);
    const row = {
      id: recipe.id,
      index: recipe.index,
      furnace: recipe.furnace,
      hours: recipe.hours,
      yield: recipe.yield,
      graded: recipe.graded,
      unlocked,
      collected: inventory.collected,
      mastery: inventory.mastery,
      stock: inventory.stock,
      materials,
      maxBatches,
      shortageKeys: shortages.map(({ key }) => key),
      shortages,
      hasShortage: shortages.length > 0,
      canCraft: availableNow !== null && availableNow > 0,
      availableNow,
      bagKnown: inventory.stock !== null,
      materialsKnown: costs !== null,
      inventoryKnown,
    };
    recipeRows.push(row);
    if (!unlocked) {
      if (!byLevel.has(row.furnace)) byLevel.set(row.furnace, []);
      byLevel.get(row.furnace).push(row.id);
    }
  }

  const collected = recipeRows.filter(({ collected }) => collected).length;
  const total = recipeRows.length;
  const missing = total - collected;
  const milestones = [];
  for (const [level, ids] of byLevel) {
    milestones.push({
      level,
      gap: level - view.level,
      ids,
      recipes: ids,
      remaining: ids.length,
    });
  }
  milestones.sort((a, b) => a.level - b.level);
  const milestone = milestones[0] ?? null;
  // Prefer brews that can start now, then fill gaps before repeating recipes.
  const ranked = recipeRows
    .slice()
    .sort(
      (a, b) =>
        Number(b.canCraft) - Number(a.canCraft) ||
        Number(b.unlocked) - Number(a.unlocked) ||
        Number(a.collected) - Number(b.collected) ||
        Number(a.hasShortage) - Number(b.hasShortage) ||
        a.furnace - b.furnace ||
        a.index - b.index,
    );
  const priority = ranked[0];
  const order = ranked.map((row) => row.id);
  return {
    total,
    collected,
    missing,
    complete: missing === 0,
    level: view.level,
    slots: view.slots,
    occupied: view.occupied,
    free,
    recipes: recipeRows,
    craftable: recipeRows.filter(({ canCraft }) => canCraft),
    shortages: recipeRows.filter(({ hasShortage }) => hasShortage),
    milestones,
    milestone,
    priority,
    recommended: priority,
    order,
    readOnly: true,
  };
}
