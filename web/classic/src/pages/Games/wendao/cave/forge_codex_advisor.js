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
  CATALYSTS,
  catalystKey,
  forgeArrayLength,
  readForgeInventory,
  forgeRecord as record,
  readForgeField as own,
} from './forge_codex';
import { EQUIP_SLOTS, indexGearBag } from './text';

const QUALITIES = [0, 1, 2, 3, 4];

export { readForgeInventory };

// HeroView.forge_odds already includes the catalyst, luck and resonance.
// Missing quotes are distinct from a valid zero-probability quality.
export function readForgeQuotes(source) {
  const quotes = Object.create(null);
  const cache = new WeakMap();
  const rows = record(source);
  const read = (key) => {
    const row = own(rows, key);
    if (!row || typeof row !== 'object') return null;
    if (!cache.has(row)) {
      const values =
        forgeArrayLength(row) === QUALITIES.length
          ? QUALITIES.map((q) => own(row, q))
          : null;
      const valid =
        values?.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 100) &&
        values.reduce((sum, n) => sum + n, 0) === 100;
      cache.set(row, valid ? values : null);
    }
    return cache.get(row);
  };
  // The forge preview needs only the selected plan while the codex is closed.
  for (const key of CATALYSTS) {
    let quote;
    Object.defineProperty(quotes, key, {
      enumerable: true,
      get() {
        if (quote === undefined) quote = read(key);
        return quote;
      },
    });
  }
  return quotes;
}

// Hero.gearByID uses the first matching ID. Equipped items are already in
// gear_bag. Neither equip_summary nor cumulative forge counts add ownership.
export function deriveForgeCodexAdvisor(input) {
  const view = record(input);
  const hero = record(own(view, 'hero')) ?? view;
  const bag = own(view, 'gearBag') ?? own(hero, 'gear_bag');
  const { gearBag } = readForgeInventory(bag);
  if (!gearBag) return null;

  const odds = readForgeQuotes(own(view, 'odds') ?? own(hero, 'forge_odds'));
  const quote = odds[catalystKey(own(view, 'catalyst'))];
  const owned = new Map(EQUIP_SLOTS.map((slot) => [slot, new Set()]));
  const byId = indexGearBag(gearBag);
  let partial = byId.size !== gearBag.length;
  for (const { slot, quality } of byId.values()) {
    if (!owned.has(slot) || !QUALITIES.includes(quality)) {
      partial = true;
      continue;
    }
    owned.get(slot).add(quality);
  }

  const qualities = QUALITIES.map((quality) => ({
    quality,
    collected: EQUIP_SLOTS.filter((slot) => owned.get(slot).has(quality))
      .length,
    total: EQUIP_SLOTS.length,
  }));
  const slots = EQUIP_SLOTS.map((slot) => {
    const found = owned.get(slot);
    const gaps = QUALITIES.filter((q) => !found.has(q));
    if (quote) gaps.sort((a, b) => quote[b] - quote[a]);
    return {
      slot,
      collected: found.size,
      total: QUALITIES.length,
      gaps,
      chance: quote ? gaps.reduce((sum, q) => sum + quote[q], 0) : null,
    };
  });
  // One attempt targets a slot, not a quality. Sum all its missing outcomes.
  // Ties prefer more gaps, then the server's slot order.
  slots.sort(
    (a, b) =>
      (b.chance ?? 0) - (a.chance ?? 0) || b.gaps.length - a.gaps.length,
  );
  const total = EQUIP_SLOTS.length * QUALITIES.length;
  const collected = slots.reduce((sum, row) => sum + row.collected, 0);
  const target = (Math.floor(collected / 5) + 1) * 5;
  return {
    collected,
    total,
    missing: total - collected,
    partial,
    milestone:
      collected < total ? { target, remaining: target - collected } : null,
    qualities,
    slots,
  };
}
