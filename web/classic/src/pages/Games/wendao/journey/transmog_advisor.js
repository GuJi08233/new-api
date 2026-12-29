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

import { GEAR_AFFIX_COUNTS, GEAR_MOD_CAPS } from '../cave/text';

// pkg/wendao/transmog_codex.go · transmogSkins. The live price becomes
// zero both for permanent unlocks and for goals that are currently met.
const skins = {
  azure_frost: { target: 0, price: 0 },
  crimson_flame: { target: 5, price: 60 },
  violet_thunder: { target: 6, price: 90 },
  abyss_mist: { target: 2, price: 120 },
  jade_bamboo: { target: 4, price: 100 },
  star_river: { target: 1, price: 180 },
};
const total = Object.keys(skins).length;
const familyTotal = Object.keys(GEAR_MOD_CAPS).length;
const qualityTotal = GEAR_AFFIX_COUNTS.length;
const maxGearBag = 40; // pkg/wendao/equip.go · MaxGearBag

const count = (n) => Number.isSafeInteger(n) && n >= 0;

// Copy each snapshot field once. A throwing accessor is invalid even where
// a genuinely omitted field has a default in a compact view.
export function readGearField(source, key) {
  try {
    if (
      !source ||
      typeof source !== 'object' ||
      (typeof key === 'string' && Array.isArray(source)) ||
      !Object.hasOwn(source, key)
    )
      return undefined;
    return source[key];
  } catch {
    return null;
  }
}

function size(list, limit) {
  try {
    if (!Array.isArray(list)) return 0;
    const length = list.length;
    return count(length) && length <= limit ? length : 0;
  } catch {
    return 0;
  }
}

// Share progress validation without requiring the collection guide to read
// prices. Only the wardrobe and the purchase advisor need a verified quote.
function readTransmogSkins(view, withPrices, seen = new Set()) {
  const rows = readGearField(view, 'skins');
  const length = size(rows, total * 2);
  seen.add(rows);
  const byId = new Map();
  for (let i = 0; i < length; i++) {
    const row = readGearField(rows, i);
    if (!row || typeof row !== 'object' || seen.has(row)) continue;
    seen.add(row);
    const id = readGearField(row, 'id');
    if (typeof id !== 'string' || !Object.hasOwn(skins, id)) continue;
    const previous = byId.get(id);
    if (previous === null) continue;
    const { target } = skins[id];
    const unlocked = target === 0 || readGearField(row, 'unlocked');
    const progress = readGearField(row, 'progress');
    const goal = readGearField(row, 'target');
    const known =
      (goal === undefined || goal === target) &&
      count(progress) &&
      progress <= target;
    if (unlocked !== true && (unlocked !== false || !known)) continue;
    let skin = { id, unlocked, progress: known ? progress : null, target };
    if (withPrices) {
      const stone = readGearField(row, 'stone');
      if (unlocked) {
        if (stone !== undefined && stone !== 0) continue;
      } else if (stone !== (progress === target ? 0 : skins[id].price))
        continue;
      skin = { ...skin, stone: unlocked ? 0 : stone };
    }
    // Identical duplicates count once. A conflict invalidates this ID for the
    // whole snapshot, even if a later row repeats one of the two versions.
    if (previous) {
      if (
        unlocked !== previous.unlocked ||
        (!unlocked && progress !== previous.progress)
      )
        byId.set(id, null);
      continue;
    }
    byId.set(id, skin);
  }
  return [...byId.values()].filter(Boolean);
}

export function readTransmogProgress(view, seen) {
  return readTransmogSkins(view, false, seen);
}

export function readTransmogView(view, seen) {
  const valid = readTransmogSkins(view, true, seen);
  const equipped = readGearField(view, 'equipped');
  return {
    skins: valid,
    equipped:
      valid.find((s) => s.id === equipped && s.unlocked)?.id ??
      valid.find((s) => s.id === 'azure_frost')?.id,
  };
}

// Only complete inventories can identify a missing family or quality.
// The two rare families in equip.go are part of the ten, not extra slots.
export function readAffixCodex(codex, skinSources) {
  const rows = readGearField(codex, 'families');
  const levels = readGearField(codex, 'qualities');
  // A second pass over a skin array could return different values from getters.
  if (
    rows === levels ||
    skinSources?.has(rows) ||
    skinSources?.has(levels) ||
    size(rows, familyTotal) !== familyTotal ||
    size(levels, qualityTotal) !== qualityTotal
  )
    return null;
  const qualities = [];
  let pieces = 0;
  for (let i = 0; i < qualityTotal; i++) {
    const amount = readGearField(levels, i);
    if (!count(amount) || amount > maxGearBag - pieces) return null;
    pieces += amount;
    qualities.push(amount);
  }
  // Each piece counts once per family. Only qualities 2+ can roll rare affixes.
  const rarePieces = pieces - qualities[0] - qualities[1];
  const seen = new Set();
  const families = [];
  for (let i = 0; i < familyTotal; i++) {
    const row = readGearField(rows, i);
    if (seen.has(row) || skinSources?.has(row)) return null;
    seen.add(row);
    const stat = readGearField(row, 'stat');
    const amount = readGearField(row, 'count');
    const rare = stat === 'pierce' || stat === 'ward';
    if (
      typeof stat !== 'string' ||
      !Object.hasOwn(GEAR_MOD_CAPS, stat) ||
      seen.has(stat) ||
      !count(amount) ||
      amount > (rare ? rarePieces : pieces)
    )
      return null;
    seen.add(stat);
    families.push({ stat, count: amount, rare });
  }
  const found = families.filter((f) => f.count > 0);
  return {
    families,
    qualities,
    family_count: found.length,
    rare_count: found.filter((f) => f.rare).length,
    quality_count: qualities.filter((n) => n > 0).length,
  };
}

export function deriveTransmogAdvisor(snapshot) {
  // A failed or explicitly empty envelope must not expose a stale fallback.
  const rawHero = readGearField(snapshot, 'hero');
  const hero = rawHero === undefined ? snapshot : rawHero;
  let view = readGearField(snapshot, 'view');
  if (view === undefined) view = readGearField(hero, 'transmog');
  if (view === undefined) view = hero;
  const { skins: entries } = readTransmogView(view);
  let stock = readGearField(snapshot, 'stone');
  if (stock === undefined) {
    const res = readGearField(snapshot, 'res');
    if (res !== snapshot) stock = readGearField(res, 'stone');
  }
  const stone = count(stock) ? stock : 0;
  const owned = [];
  const free = [];
  const locked = [];
  for (const entry of entries) {
    if (entry.unlocked) owned.push(entry.id);
    else if (entry.stone === 0) free.push(entry.id);
    else
      locked.push({
        ...entry,
        remaining: entry.target - entry.progress,
        short: Math.max(0, entry.stone - stone),
      });
  }

  // Free first, largest avoided price first. For unfinished goals compare
  // fractions (their units differ), with the same saving as a tie-breaker.
  free.sort((a, b) => skins[b].price - skins[a].price);
  locked.sort(
    (a, b) =>
      b.progress * a.target - a.progress * b.target || b.stone - a.stone,
  );
  const closest = locked[0] ?? null;
  const cheapest = locked.reduce(
    (best, row) => (!best || row.stone < best.stone ? row : best),
    null,
  );
  let missingAffix = null;
  let missingQuality = null;
  if (
    closest &&
    ['jade_bamboo', 'violet_thunder', 'abyss_mist'].includes(closest.id)
  ) {
    const rawCodex = readGearField(snapshot, 'codex');
    const codex = readAffixCodex(
      rawCodex === undefined ? readGearField(hero, 'affix_codex') : rawCodex,
    );
    const { id, progress } = closest;
    if (id === 'jade_bamboo' && codex?.quality_count === progress)
      missingQuality = codex.qualities.indexOf(0);
    if (id === 'violet_thunder' && codex?.family_count === progress)
      missingAffix = codex.families.find((f) => !f.count)?.stat;
    if (id === 'abyss_mist' && codex?.rare_count === progress)
      missingAffix = codex.families.find((f) => f.rare && !f.count)?.stat;
  }
  return {
    total,
    owned,
    free,
    locked,
    incomplete: entries.length < total,
    complete: owned.length === total,
    recommended:
      free[0] ?? (cheapest?.short === 0 ? cheapest.id : closest?.id) ?? null,
    saving: free.length ? skins[free[0]].price : 0,
    cheapest,
    closest,
    missingAffix,
    missingQuality,
  };
}
