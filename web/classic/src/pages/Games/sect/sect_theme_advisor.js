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

// pkg/wendao/sect_theme.go · bamboo is always owned. Suggest a contrasting
// palette first, then fall back to another scene that can be used for free.
const partners = {
  bamboo: 'starlight',
  crimson: 'frost',
  frost: 'crimson',
  starlight: 'bamboo',
};
const keys = Object.keys(partners);
// A snapshot proxy can echo any symbol used to probe for a trusted view.
const validatedViews = new WeakSet();
const level = (n) => Number.isSafeInteger(n) && n >= 1 && n <= 10;
const amount = (n) => Number.isSafeInteger(n) && n >= 0;

function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

// A missing Cost field means zero in Go. A failed read never does.
function read(source, key, missing) {
  try {
    if (typeof key !== 'number' && key !== 'length' && !isRecord(source))
      return undefined;
    return Object.hasOwn(source, key) ? source[key] : missing;
  } catch {
    return null;
  }
}

function lengthOf(rows, limit) {
  try {
    if (!Array.isArray(rows)) return -1;
    const n = read(rows, 'length');
    return amount(n) && n <= limit ? n : -1;
  } catch {
    return -1;
  }
}

// The collapsed courtyard needs the selected seal but no prices, resources
// or building rows. Bound both arrays even for sparse or hostile inputs.
export function readSectThemeHeader(sect) {
  const themes = read(sect, 'courtyard_themes');
  const catalog = read(themes, 'catalog');
  const length = lengthOf(catalog, keys.length * 2);
  if (length < 1) return null;
  const list = read(themes, 'unlocked');
  const n = list === catalog ? -1 : lengthOf(list, keys.length * 2);
  const unlocked = new Set(['bamboo']);
  let known = n >= 0;
  for (let i = 0; i < n; i++) {
    const key = read(list, i);
    if (typeof key !== 'string') known = false;
    else if (Object.hasOwn(partners, key)) unlocked.add(key);
  }
  const active = read(themes, 'active');
  return {
    catalog,
    list,
    length,
    unlocked,
    known,
    active: unlocked.has(active) ? active : 'bamboo',
  };
}

function readHall(sect, header, seen) {
  const buildings = read(sect, 'buildings');
  if (buildings === header.catalog || buildings === header.list) return null;
  const n = lengthOf(buildings, 6); // pkg/wendao/content.go · BuildingOrder
  let hall = null;
  for (let i = 0; i < n; i++) {
    const building = read(buildings, i);
    if (seen.has(building)) continue;
    seen.add(building);
    if (read(building, 'key') !== 'hall') continue;
    if (hall !== null) return null;
    const value = read(building, 'level');
    if (!level(value)) return null;
    hall = value;
  }
  return hall;
}

// The original controls and the report share a validated copy so opening
// the advisor cannot re-read a price or change an action's eligibility.
export function readSectThemeView(
  sect,
  hall,
  header = readSectThemeHeader(sect),
) {
  if (!header) return null;
  const { catalog, length, unlocked, known } = header;
  const costs = new Map();
  function resources(raw) {
    if (costs.has(raw)) return costs.get(raw);
    // Sect.afford checks all four stocks even when a cost component is zero.
    const stone = read(raw, 'stone', 0);
    const rep = read(raw, 'rep', 0);
    const herb = read(raw, 'herb', 0);
    const ore = read(raw, 'ore', 0);
    const result =
      amount(stone) && amount(rep) && amount(herb) && amount(ore)
        ? { stone, rep, herb, ore }
        : null;
    costs.set(raw, result);
    return result;
  }
  const byKey = new Map();
  const seen = new Set();
  for (let i = 0; i < length; i++) {
    const spec = read(catalog, i);
    if (seen.has(spec)) continue;
    seen.add(spec);
    const key = read(spec, 'key');
    if (typeof key !== 'string' || !Object.hasOwn(partners, key)) continue;
    const previous = byKey.get(key);
    if (previous === null) continue;
    // set_sect_theme only checks ownership, never the unlock requirements.
    if (unlocked.has(key)) {
      byKey.set(key, { key, owned: true, minHall: null, cost: null });
      continue;
    }
    const minHall = read(spec, 'min_hall');
    const cost = resources(read(spec, 'cost'));
    // A missing price or conflicting duplicate cannot create a bargain.
    if (
      !level(minHall) ||
      !cost?.stone ||
      !cost.rep ||
      cost.herb !== 0 ||
      cost.ore !== 0 ||
      (previous &&
        (previous.minHall !== minHall ||
          previous.cost.stone !== cost.stone ||
          previous.cost.rep !== cost.rep))
    ) {
      byKey.set(key, null);
      continue;
    }
    byKey.set(key, { key, minHall, cost, owned: false });
  }

  const options = keys.map((key) => byKey.get(key)).filter(Boolean);
  const res = resources(read(sect, 'res'));
  const currentHall = hall === undefined ? readHall(sect, header, seen) : hall;
  const canCompare = known && level(currentHall) && res !== null;
  const view = {
    options,
    active: header.active,
    hall: level(currentHall) ? currentHall : null,
    res,
    canCompare,
    known,
  };
  validatedViews.add(view);
  return view;
}

export function deriveSectThemeAdvisor(sect, hall) {
  const view = validatedViews.has(sect) ? sect : readSectThemeView(sect, hall);
  if (!view?.known) return null;
  const { options, active, canCompare, res } = view;
  const owned = [];
  const pending = [];
  for (const { key, owned: unlocked, minHall, cost } of options) {
    if (unlocked) {
      owned.push(key);
      continue;
    }
    const gap = canCompare
      ? {
          hall: Math.max(0, minHall - view.hall),
          stone: Math.max(0, cost.stone - res.stone),
          rep: Math.max(0, cost.rep - res.rep),
        }
      : null;
    pending.push({
      key,
      gap,
      ready: !!gap && !gap.hall && !gap.stone && !gap.rep,
    });
  }

  // A partial catalog must not silently change which scene is in use.
  if (!owned.includes(active)) return null;

  // Compare each option against the same stock. Do not combine unlike
  // resources into one score. Stable ties follow the Go catalog order.
  if (canCompare)
    pending.sort(
      (a, b) =>
        a.gap.hall - b.gap.hall ||
        a.gap.stone - b.gap.stone ||
        a.gap.rep - b.gap.rep,
    );
  const pair = owned.includes(partners[active])
    ? partners[active]
    : owned.find((key) => key !== active);
  return {
    active,
    pair: pair ?? null,
    owned,
    pending,
    incomplete: options.length < keys.length,
    complete: owned.length === keys.length,
    recommended: canCompare ? (pending[0]?.key ?? null) : null,
  };
}
