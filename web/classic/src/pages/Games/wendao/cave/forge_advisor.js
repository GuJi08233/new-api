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

import { forgeQualityOdds, forgeView } from './forge_codex';
import { EQUIP_SLOTS, MAX_GEAR_ENHANCE } from './text';

// pkg/wendao/equip.go, forge_pity.go, cave.go and build_preset.go.
const MAX_BAG = 40;
const MAX_PITY = 5;
const MAX_ROOM = 14;
const MAX_PRESETS = 3;
const CATALYSTS = ['zhuguo', 'lingzhi', 'lotus'];
const DISMANTLE_ESSENCE = [8, 18, 35, 70, 140];
const SERIES = 10; // Ten successive forge_gear submissions, priced one at a time.
const valid = (n, limit = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= limit;
const stock = (n) => (valid(n) ? n : 0);
const positive = (n) => valid(n) && n > 0;
const boundedInteger = (n, limit) =>
  Number.isSafeInteger(n) ? Math.min(limit, Math.max(0, n)) : 0;

export const dismantleBonusPct = (input = {}) => {
  const { tide, divination } = input ?? {};
  const iron =
    tide?.tide?.key === 'iron_vein' ? stock(tide.tide.second_pct) || 20 : 0;
  return (
    iron + (divination?.blessing === 'forge' ? stock(divination.bonus) : 0)
  );
};

// equip.go DismantleYield. Round the essence bonus per piece before adding.
export function dismantleYield(gear, rules, bonusPct) {
  if (!gear || typeof gear !== 'object') {
    return { stone: 0, ore: 0, essence: 0 };
  }
  const quality = boundedInteger(gear.quality, 4);
  const realm = boundedInteger(gear.realm, 6);
  const enhance = boundedInteger(gear.enhance ?? 0, MAX_GEAR_ENHANCE);
  const base = positive(rules?.dismantle_essence?.[quality])
    ? rules.dismantle_essence[quality]
    : DISMANTLE_ESSENCE[quality];
  const essence = base + realm * 2 + enhance * Math.floor(base / 2);
  const bonus = positive(bonusPct) ? bonusPct : 0;
  const boosted =
    bonus > 0 ? Math.floor((essence * (100 + bonus) + 50) / 100) : essence;
  return {
    stone: 30 + realm * 25 + quality * 15,
    ore: 15 + realm * 12 + quality * 8,
    essence: valid(boosted) ? boosted : essence,
  };
}

// Reuse Forge's price (already discounted) and project only the selected herb,
// stable bag/rules references and scalars. Never pass the whole HeroView.
export function forgeAdvisorView(input) {
  const { hero, info, res, rare, catalyst = '' } = input ?? {};
  const journey = info?.journey ?? info;
  const view =
    input?.view ?? forgeView({ hero, rules: journey?.equip, res, rare });
  const key = catalyst === 'zhu_guo' ? 'zhuguo' : catalyst;
  const selected = CATALYSTS.includes(key) ? key : '';
  const next = journey?.cave?.costs?.forge?.[view.level];
  return {
    level: view.level,
    realm: view.realm,
    roomCap: hero?.room_cap,
    maxLevel: journey?.cave?.max_level,
    upgradeStone: next?.stone,
    upgradeOre: next?.ore,
    inBattle: Boolean(hero?.battle),
    rules: view.rules,
    luck: view.luck,
    quoted: view.odds?.[selected],
    points: hero?.forge_pity?.points,
    max: hero?.forge_pity?.max,
    stoneCost: view.stoneCost,
    oreCost: view.oreCost,
    stone: stock(res?.stone),
    ore: stock(res?.ore),
    catalyst: selected,
    herbs: selected ? stock(rare?.[selected]) : 0,
    gearBag: hero?.gear_bag,
    equip: view.equip,
    equipped: view.equipped,
    presets: hero?.build_presets,
    bonus: hero ? dismantleBonusPct(hero) : 0,
  };
}

// A high roll, including resonance, resets to zero. Only a miss moves to the
// next state. Propagate the whole distribution so a series can resonate twice.
function forecast(view, level, points, max, catalyst) {
  const { quoted } = view;
  const useQuote =
    level === view.level &&
    Array.isArray(quoted) &&
    quoted.length === 5 &&
    quoted.findIndex((n) => !valid(n, 100)) === -1 &&
    quoted.reduce((a, b) => a + b, 0) === 100;
  const normal =
    useQuote && points < max
      ? quoted
      : forgeQualityOdds(
          {
            rules: view.rules,
            level,
            luck: view.luck,
            points: 0,
            max,
          },
          catalyst,
        );
  const high = (normal[3] + normal[4]) / 100;
  const immortal = normal[4] / 100;
  // forge.go shifts a quarter of the original Spirit Treasure weight first.
  const boosted =
    useQuote && points === max && quoted[3] + quoted[4] === 100
      ? quoted[4] / 100
      : (normal[4] + Math.floor(normal[3] / 4)) / 100;
  const mass = Array(max + 1).fill(0);
  mass[points] = 1;
  const yields = [{ high: 0, immortal: 0 }];
  for (let i = 0; i < SERIES; i++) {
    const ready = mass[max];
    const hit = ready + (1 - ready) * high;
    yields.push({
      high: yields[i].high + hit,
      immortal: yields[i].immortal + ready * boosted + (1 - ready) * immortal,
    });
    for (let p = max; p > 0; p--) mass[p] = mass[p - 1] * (1 - high);
    mass[0] = hit;
  }
  return yields;
}

function budget(stockpile, stone, ore, herbs = 0, slots = 0) {
  const missing = {
    stone: Math.max(0, stone - stockpile.stone),
    ore: Math.max(0, ore - stockpile.ore),
    herbs: Math.max(0, herbs - stockpile.herbs),
    slots: Math.max(0, slots - stockpile.free),
  };
  return {
    stone,
    ore,
    herbs,
    missing,
    covered: Object.values(missing).every((n) => n === 0),
  };
}

// Preview the lowest batch threshold that makes room for the guarantee.
// Do not count speculative refunds as stock or recommend specific gear for disposal.
function salvagePreview(view, slots) {
  const bag = view.gearBag;
  const presets = view.presets ?? [];
  if (slots <= 0 || bag.length > MAX_BAG) return null;
  if (!Array.isArray(presets) || presets.length > MAX_PRESETS) return null;
  const protectedIds = new Set();
  for (const slot of EQUIP_SLOTS) {
    protectedIds.add(view.equip?.[slot]);
    protectedIds.add(view.equipped?.[slot]?.id);
    for (const preset of presets) protectedIds.add(preset?.equip?.[slot]);
  }
  const seen = new Set();
  const eligible = [];
  for (const gear of bag) {
    if (!positive(gear?.id) || seen.has(gear.id) || !valid(gear.quality, 4)) {
      return null;
    }
    seen.add(gear.id);
    if (gear.quality > 2 || protectedIds.has(gear.id)) continue;
    if (
      !EQUIP_SLOTS.includes(gear.slot) ||
      !valid(gear.realm, 6) ||
      !valid(gear.enhance ?? 0, MAX_GEAR_ENHANCE)
    ) {
      return null;
    }
    eligible.push(gear);
  }
  const refund = { count: 0, grade: 0, stone: 0, ore: 0, essence: 0 };
  for (let grade = 0; grade <= 2 && refund.count < slots; grade++) {
    for (const gear of eligible) {
      if (gear.quality !== grade) continue;
      const base = view.rules?.dismantle_essence?.[grade];
      if (base != null && !positive(base)) return null;
      const gain = dismantleYield(gear, view.rules, stock(view.bonus));
      if (!valid(refund.essence + gain.essence)) return null;
      refund.grade = grade;
      refund.count++;
      refund.stone += gain.stone;
      refund.ore += gain.ore;
      refund.essence += gain.essence;
    }
  }
  return refund.count >= slots ? refund : null;
}

export function deriveForgeAdvisor(snapshot) {
  const view =
    snapshot?.hero || snapshot?.info
      ? forgeAdvisorView(snapshot)
      : (snapshot ?? {});
  const level = Math.min(stock(view.level), MAX_ROOM);
  const realm = Math.min(stock(view.realm), 6);
  const maxLevel = Math.min(stock(view.maxLevel) || MAX_ROOM, MAX_ROOM);
  const cap = Math.min(
    maxLevel,
    2 * (realm + 1),
    stock(view.roomCap) || MAX_ROOM,
  );
  const maxBag = Math.min(stock(view.rules?.max_bag ?? MAX_BAG), MAX_BAG);
  const free = Array.isArray(view.gearBag)
    ? Math.max(0, maxBag - view.gearBag.length)
    : null;
  const catalyst = CATALYSTS.includes(view.catalyst) ? view.catalyst : '';
  const inventory = {
    stone: stock(view.stone),
    ore: stock(view.ore),
    herbs: stock(view.herbs),
    free,
  };
  // cave.go RoomCost, content.go Cost.scale. Room prices have no tide discount.
  const upgrade =
    level < cap
      ? {
          level: level + 1,
          ...budget(
            inventory,
            positive(view.upgradeStone)
              ? view.upgradeStone
              : Math.round(180 * 1.8 ** level),
            positive(view.upgradeOre)
              ? view.upgradeOre
              : Math.round(120 * 1.8 ** level),
          ),
        }
      : null;
  const report = {
    level,
    free,
    maxLevel,
    catalyst,
    upgrade,
    available: 0,
    plain: 0,
    batches: 0,
    pity: null,
    salvage: null,
    decision: 'partial',
  };
  if (!level) return { ...report, decision: 'build' };
  const { stoneCost, oreCost } = view;
  if (
    free === null ||
    !positive(stoneCost) ||
    !positive(oreCost) ||
    !valid(stoneCost * SERIES) ||
    !valid(oreCost * SERIES)
  ) {
    return report;
  }

  const plain = Math.min(
    free,
    Math.floor(inventory.stone / stoneCost),
    Math.floor(inventory.ore / oreCost),
  );
  const available = catalyst ? Math.min(plain, inventory.herbs) : plain;
  report.plain = plain;
  report.available = available;
  report.batches = Math.floor(available / SERIES);
  const { points, max = MAX_PITY } = view;
  const known = positive(max) && max <= MAX_PITY && valid(points, max);
  const yields = known ? forecast(view, level, points, max, catalyst) : null;
  const plan = (n) => ({
    n,
    ...budget(inventory, stoneCost * n, oreCost * n, catalyst ? n : 0, n),
    expected: yields?.[n] ?? null,
  });
  report.single = plan(1);
  report.ten = plan(SERIES);
  if (known) {
    const within = max - points + 1;
    report.pity = { points, max, ...plan(within) };
    if (upgrade?.covered && available > 0) {
      const before = Math.min(SERIES, available);
      const after = Math.min(
        before,
        Math.floor((inventory.stone - upgrade.stone) / stoneCost),
        Math.floor((inventory.ore - upgrade.ore) / oreCost),
      );
      const improved = forecast(view, level + 1, points, max, catalyst);
      upgrade.before = { n: before, high: yields[before].high };
      upgrade.after = { n: after, high: improved[after].high };
    }
  }
  report.salvage = salvagePreview(view, (report.pity?.n ?? 1) - free);
  if (view.inBattle) report.decision = 'battle';
  else if (!free || report.pity?.missing.slots) report.decision = 'space';
  else if (!known) report.decision = 'partial';
  else if (plain < report.pity.n) report.decision = 'materials';
  else if (available < report.pity.n) report.decision = 'skipHerb';
  else if (points === max) report.decision = 'ready';
  else if (upgrade?.after?.high > upgrade?.before?.high)
    report.decision = 'upgrade';
  else if (report.batches) report.decision = 'ten';
  else report.decision = 'finish';
  return report;
}
