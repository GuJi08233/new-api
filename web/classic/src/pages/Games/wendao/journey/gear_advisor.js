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

import { deriveTalismanCodex, rankTalismans } from '../world/talisman_codex';
import { forgeBaseAffixes } from '../cave/forge_codex';
import {
  deriveGearSetCodex,
  reforgePool,
  validAffix,
} from '../cave/gear_set_codex';
import {
  EQUIP_SET_RULES,
  EQUIP_SLOTS,
  GEAR_AFFIX_COUNTS,
  GEAR_MOD_CAPS,
  MAX_GEAR_ENHANCE,
  computeGearScore,
  gearAffixWeight,
  indexGearBag,
  scaleGearVal,
} from '../cave/text';

// pkg/wendao/equip.go MaxGearBag, content.go MaxRealm, cave.go MaxRoomLevel.
const MAX_BAG = 40;
const MAX_REALM = 6;
const MAX_ROOM_LEVEL = 14;
const MAX_AFFIXES = Math.max(...GEAR_AFFIX_COUNTS);
const valid = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;
const positive = (n) => valid(n) && n > 0;
const elementId = (n) => valid(n, EQUIP_SET_RULES.length - 1);
const bounded = (rows, limit) => Array.isArray(rows) && rows.length <= limit;
// Lightweight guard shared with the existing list and try-on picker. Keep
// legacy rows without quality or base available to the workbench.
export function readableGear(gear) {
  return (
    positive(gear?.id) &&
    EQUIP_SLOTS.includes(gear.slot) &&
    (gear.quality == null || valid(gear.quality, 4)) &&
    (gear.element == null || elementId(gear.element)) &&
    (gear.realm == null || valid(gear.realm, MAX_REALM)) &&
    (gear.enhance === undefined || valid(gear.enhance, MAX_GEAR_ENHANCE)) &&
    (gear.enchant == null || typeof gear.enchant === 'string') &&
    (gear.base == null || validAffix(gear.base)) &&
    (gear.affixes == null ||
      (bounded(gear.affixes, MAX_AFFIXES) &&
        gear.affixes.findIndex((a) => !validAffix(a)) === -1))
  );
}

export function gearPageBag(bag) {
  if (!bounded(bag, MAX_BAG)) return [];
  // findIndex also visits holes, which would otherwise reach Gear's ID lookup.
  return bag.findIndex((gear) => !readableGear(gear)) < 0
    ? bag
    : bag.filter(readableGear);
}

// Keep only stable HeroView fields and inventory scalars across heartbeats.
// Cost omits zero fields. A missing inventory snapshot is still unknown.
const stock = (bag, key) => {
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return null;
  const n = bag[key] === undefined ? 0 : bag[key];
  return valid(n) ? n : null;
};

export function gearAdvisorView(input) {
  const { hero, info, res, rare } = input ?? {};
  const journey = info?.journey ?? info;
  const summary = hero?.equip_summary ?? hero?.sheet?.equip;
  return {
    gearBag: hero?.gear_bag,
    equip: hero?.equip,
    equipped: summary?.equipped,
    fightMods: hero?.fight_mods ?? summary?.total_mods,
    rules: journey?.equip,
    level: valid(hero?.cave?.forge, MAX_ROOM_LEVEL) ? hero.cave.forge : null,
    inBattle: Boolean(hero?.battle),
    essence: valid(hero?.essence) ? hero.essence : null,
    stone: stock(res, 'stone'),
    ore: stock(res, 'ore'),
    lotus: stock(rare, 'lotus'),
    lingzhi: stock(rare, 'lingzhi'),
    worn: hero?.worn,
    relics: hero?.relics,
    guardBuff: hero?.buffs?.jingang?.power,
    refine: hero?.refine,
    bless: hero?.bless,
    refineRules: journey?.refine,
    refineStrength: hero?.refine_bonus?.strength,
    strength: hero?.strength,
    hp: hero?.max_hp,
    block: hero?.block,
  };
}

function costs(view, items, level = 1) {
  const materials = items.map(({ key, need }) => ({
    key,
    need,
    missing: valid(view[key]) ? Math.max(0, need - view[key]) : null,
  }));
  const stocked = materials.every(({ missing }) => missing === 0);
  const locked = !valid(view.level, MAX_ROOM_LEVEL) || view.level < level;
  return {
    materials,
    level,
    stocked,
    locked,
    ready: stocked && !locked && !view.inBattle,
  };
}

function affixScore(affix, enhance) {
  return scaleGearVal(affix.val, enhance) * gearAffixWeight(affix.stat);
}

// equip.go ascendGear. +5 stays in place. A new random stat has exact
// endpoints but no predictable identity. Only show the certain stat changes.
function ascension(gear, currentMods, rules) {
  const { realm, enhance, base, slot } = gear;
  const affixes = gear.affixes ?? [];
  const immortal = forgeBaseAffixes(realm, 4).find((a) => a.key === slot);
  const deltas = {};
  const main =
    scaleGearVal(Math.max(immortal.val, base.val), enhance) -
    scaleGearVal(base.val, enhance);
  if (main) deltas[base.stat] = main;
  // Gear.Score adds 20 per quality and 5 per quality per infusion level.
  let gain = 20 + 5 * enhance + main * gearAffixWeight(base.stat);
  let high = gain;
  const pool = reforgePool(realm, 4);
  const random = affixes.length < MAX_AFFIXES;
  let upgraded;
  if (random) {
    let lowRoll = Infinity;
    let highRoll = 0;
    for (const [stat, [lo, hi]] of Object.entries(pool)) {
      if (affixes.some((a) => a.stat === stat)) continue;
      lowRoll = Math.min(lowRoll, affixScore({ stat, val: lo }, enhance));
      highRoll = Math.max(highRoll, affixScore({ stat, val: hi }, enhance));
    }
    gain += lowRoll;
    high += highRoll;
  } else {
    // Strict comparison keeps the first minimum on a tie, just as in Go.
    const weakest = affixes.reduce((a, b) =>
      affixScore(b, enhance) < affixScore(a, enhance) ? b : a,
    );
    const { stat, val } = weakest;
    const [lo, hi] = pool[stat];
    const step = Math.max(1, hi - reforgePool(realm, 3)[stat][1]);
    const delta =
      scaleGearVal(Math.max(val + step, lo), enhance) -
      scaleGearVal(val, enhance);
    deltas[stat] = (deltas[stat] ?? 0) + delta;
    gain += delta * gearAffixWeight(stat);
    high = gain;
    upgraded = stat;
  }
  for (const stat of Object.keys(deltas)) {
    const room = GEAR_MOD_CAPS[stat] - currentMods[stat];
    if (room <= 0) delete deltas[stat];
    else deltas[stat] = Math.min(room, deltas[stat]);
  }
  // EquipRulesOf publishes the full quote. Older views use Ascend*Cost.
  const items = [
    {
      key: 'essence',
      need: positive(rules?.ascend_essence) ? rules.ascend_essence : 180,
    },
    {
      key: 'stone',
      need: positive(rules?.ascend_stone) ? rules.ascend_stone : 1200,
    },
    {
      key: 'lotus',
      need: positive(rules?.ascend_rare_count) ? rules.ascend_rare_count : 2,
    },
  ];
  return { gain, high, deltas, random, upgraded, items };
}

// forge.go RefineStepOf and Hero.journeySetup. Only compare worn relics,
// separately from guaranteed gear upgrades. Reuse the codex's per-attempt
// blessing, extra ward thresholds, and caps on actual journey modifiers.
function wornRelics(view) {
  if (
    !bounded(view.worn, 2 + MAX_REALM) ||
    !view.worn.length ||
    !view.refineRules?.kinds ||
    !bounded(view.refineRules.steps, 10)
  )
    return [];
  const worn = view.worn;
  // pkg/dungeon/content.go has 20 relics. Avoid scanning an unbounded list.
  const owned = bounded(view.relics, 20) ? view.relics : [];
  const rules = view.refineRules;
  const { relics } = deriveTalismanCodex({
    steps: rules.steps,
    kinds: rules.kinds,
    hpPerLevel: rules.hp,
    blockPerLevel: rules.block,
    edgeStep: rules.edge_step,
    edgeCap: rules.strength_max,
    blessStep: rules.bless,
    relics: worn.filter((id) => owned.includes(id)),
    worn,
    forge: view.level,
    inBattle: view.inBattle,
    levels: view.refine,
    blessings: view.bless,
    edgeTotal: view.refineStrength,
    hp: view.hp,
    block: view.block,
    strength: view.strength,
    guardBuff: view.guardBuff,
    mods: view.fightMods,
    stone: view.stone,
    ore: view.ore,
    lingzhi: view.lingzhi,
    lotus: view.lotus,
  });
  return rankTalismans(relics.filter((r) => r.active && r.next)).map(
    ({ id, next }) => ({
      id,
      chance: next.chance,
      deltas: next.gain,
      ...costs(view, next.total.items, next.level),
    }),
  );
}

function bonusScore(mods) {
  return Object.entries(mods).reduce(
    (sum, [stat, val]) => sum + val * gearAffixWeight(stat),
    0,
  );
}

// Evaluate a whole set change once. At four pieces the two-piece effect
// remains active. Removing two items of the same element can break it once.
function swapImpact(sets, picks, worn) {
  const counts = sets.map((set) => set.count);
  let gain = 0;
  for (const { slot, element, delta } of picks) {
    const old = worn.get(slot);
    if (old) counts[old.element]--;
    counts[element]++;
    gain += delta;
  }
  const lost = [];
  for (const { element, count, two, four } of sets) {
    for (const [threshold, mods] of [
      [2, two],
      [4, four],
    ]) {
      if (count >= threshold && counts[element] < threshold) {
        gain -= bonusScore(mods);
        lost.push({ element, threshold });
      }
      if (count < threshold && counts[element] >= threshold)
        gain += bonusScore(mods);
    }
  }
  return { gain, lost };
}

function radar(sets, bag, worn, excluded, rules) {
  const best = new Map();
  const spares = sets.map(() => new Map());
  for (const gear of bag.values()) {
    const { id, slot, element } = gear;
    if (
      excluded.has(id) ||
      !elementId(element) ||
      (gear.score == null ? !gear.base : !positive(gear.score))
    )
      continue;
    const old = worn.get(slot);
    if (
      old === null ||
      (old && (!elementId(old.element) || !positive(old.score)))
    )
      continue;
    const score = computeGearScore(gear, rules);
    if (!positive(score)) continue;
    const delta = score - (old?.score ?? 0);
    const item = { id, slot, element, score, delta, empty: !old };
    if (element !== old?.element) {
      const other = spares[element].get(slot);
      if (
        !other ||
        score > other.score ||
        (score === other.score && id < other.id)
      )
        spares[element].set(slot, item);
    }
    if (delta <= 0) continue;
    const impact = swapImpact(sets, [item], worn);
    const previous = best.get(slot);
    if (
      impact.gain > 0 &&
      (!previous ||
        impact.gain > previous.gain ||
        (impact.gain === previous.gain && id < previous.id))
    )
      best.set(slot, { ...item, ...impact });
  }

  const progress = [];
  for (const { count, target, gap, element, two, four } of sets) {
    const choices = [...spares[element].values()];
    if (!count && choices.length < gap) continue;
    let plan = null;
    // At most two slots needed, at most six pairs. Never pair two robes.
    if (gap > 0 && choices.length >= gap) {
      const options =
        gap === 1
          ? choices.map((item) => [item])
          : choices.flatMap((a, i) => choices.slice(i + 1).map((b) => [a, b]));
      for (const picks of options) {
        const impact = swapImpact(sets, picks, worn);
        if (!plan || impact.gain > plan.gain) plan = { picks, ...impact };
      }
    }
    progress.push({
      element,
      count,
      gap,
      target,
      plan,
      bonus: target === 2 ? two : four,
    });
  }
  return {
    swaps: [...best.values()].sort((a, b) => b.gain - a.gain || a.id - b.id),
    sets: progress.sort((a, b) => b.count - a.count),
  };
}

export function deriveGearAdvisor(input) {
  const view = input?.hero ? gearAdvisorView(input) : (input ?? {});
  // Reject oversize bags before iteration, including sparse or corrupt saves.
  const bag = bounded(view.gearBag, MAX_BAG) ? view.gearBag : [];
  const byId = indexGearBag(bag);
  // Only lists searched by the codex need caps. The other tables use direct
  // quality/level lookup. GearEnchants has six entries in equip.go.
  const rules = {
    enhance_costs: view.rules?.enhance_costs,
    reforge_stone: view.rules?.reforge_stone,
    reforge_essence: view.rules?.reforge_essence,
    reforge_lock_ess_pct: view.rules?.reforge_lock_ess_pct,
    reforge_lock_stone_pct: view.rules?.reforge_lock_stone_pct,
    enchant_score: view.rules?.enchant_score,
    enchants: bounded(view.rules?.enchants, 6)
      ? view.rules.enchants
      : undefined,
    sets: bounded(view.rules?.sets, EQUIP_SET_RULES.length)
      ? view.rules.sets
      : undefined,
  };
  let partial = bag !== view.gearBag || byId.size !== bag.length;
  const excluded = new Set();
  const equip = {};
  const worn = new Map();
  for (const slot of EQUIP_SLOTS) {
    const summary = view.equipped?.[slot];
    const id = view.equip?.[slot] ?? summary?.id;
    if (positive(summary?.id)) excluded.add(summary.id);
    if (id == null || id === 0) continue;
    excluded.add(id);
    const item = byId.get(id) ?? (summary?.id === id ? summary : null);
    if (item?.slot !== slot || !readableGear(item) || !valid(item.quality, 4)) {
      partial = true;
      worn.set(slot, null);
      continue;
    }
    equip[slot] = item.id;
    byId.set(item.id, item);
    const score =
      item.score == null && item.base
        ? computeGearScore(item, rules)
        : item.score;
    worn.set(slot, { ...item, score });
    if (!elementId(item.element) || !item.base) partial = true;
  }
  for (const [id, gear] of byId) {
    if (!readableGear(gear) || !valid(gear.quality, 4)) {
      partial = true;
      byId.delete(id);
    }
  }

  const codex = deriveGearSetCodex({
    ...view,
    rules,
    gearBag: [...byId.values()],
    equip,
  });
  const ranked = [];
  const locks = [];
  for (const plan of codex.slots) {
    if (plan.empty || plan.invalid) continue;
    const { slot, id, enhance, quality, reforges } = plan;
    const gear = worn.get(slot);
    if (reforges.length > 1) {
      const keep = reforges
        .slice(1)
        .reduce((a, b) =>
          affixScore(b.lock, enhance) > affixScore(a.lock, enhance) ? b : a,
        );
      locks.push({
        slot,
        id,
        enhance,
        affix: keep.lock,
        score: affixScore(keep.lock, enhance),
        min: keep.minGain,
        max: keep.maxGain,
        ...costs(view, keep.items),
      });
    }
    let next = plan.next;
    if (!next && quality === 3 && enhance === MAX_GEAR_ENHANCE) {
      if (!valid(gear.realm, MAX_REALM)) {
        partial = true;
        continue;
      }
      next = ascension(gear, codex.currentMods, view.rules);
    }
    if (!next) continue;
    // The game has no exchange rate. Count one unit of every required
    // material, independent of inventory. Use the lower bound for a roll.
    const total = next.items.reduce((sum, item) => sum + item.need, 0);
    if (!positive(total) || !positive(next.gain)) {
      partial = true;
      continue;
    }
    ranked.push({
      slot,
      id,
      enhance,
      ascend: !plan.next,
      gain: next.gain,
      high: next.high ?? next.gain,
      deltas: next.deltas,
      random: Boolean(next.random),
      upgraded: next.upgraded,
      efficiency: next.gain / total,
      ...costs(view, next.items),
    });
  }
  ranked.sort(
    (a, b) =>
      b.efficiency - a.efficiency ||
      Number(b.ready) - Number(a.ready) ||
      b.gain - a.gain,
  );
  locks.sort((a, b) => b.score - a.score);
  return {
    partial,
    empty: codex.empty,
    maxed: codex.maxed && !ranked.length && !partial,
    inBattle: Boolean(view.inBattle),
    ranked: ranked.slice(0, 3),
    locks,
    relics: wornRelics(view),
    ...radar(codex.sets, byId, worn, excluded, rules),
  };
}
