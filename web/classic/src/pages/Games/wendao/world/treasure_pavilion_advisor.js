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
  EQUIP_SET_RULES,
  EQUIP_SLOTS,
  GEAR_MOD_CAPS,
  gearAffixWeight,
  indexGearBag,
} from '../cave/text';

// pkg/wendao/forge.go relicPassives and RefineKind. Tier labels follow
// pkg/dungeon/content.go. Only owned or journey-awarded relics enter the list.
const RELICS = {
  warrior_heart: ['exclusive', { reach: 8 }, 'edge'],
  ember_staff: ['exclusive', { regen: 12 }, 'edge'],
  quiver: ['exclusive', { speed: 6 }, 'edge'],
  iron_plate: ['common', { dodge: 6 }, 'guard'],
  whetstone: ['common', { haste: 6 }, 'edge'],
  lucky_coin: ['common', { speed: 5, dodge: 4 }],
  herb_pouch: ['common', { regen: 10 }],
  spiked_mail: ['common', { reach: 10 }, 'guard'],
  potion_belt: ['common', {}],
  jade: ['common', { regen: 12, dodge: 4 }],
  scroll: ['common', { focus: 8 }],
  crystal: ['uncommon', { regen: 18 }, 'guard'],
  hawk_eye: ['uncommon', { pierce: 1 }, 'edge'],
  metronome: ['uncommon', { haste: 8 }, 'guard'],
  vampire_fang: ['uncommon', { speed: 8, haste: 4 }],
  eternal_flame: ['uncommon', { focus: 6, reach: 8 }, 'edge'],
  guard_rune: ['uncommon', { dodge: 10 }, 'guard'],
  phoenix: ['rare', { speed: 10, dodge: 8 }],
  sage_tome: ['rare', { regen: 24, focus: 8 }],
  crown: ['rare', { haste: 8, focus: 10 }, 'edge'],
};
const list = (value) => (Array.isArray(value) ? value : []);
const record = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = (id) =>
  typeof id === 'string' &&
  /^[a-z][a-z0-9_]*$/.test(id) &&
  id !== 'constructor';
const valid = (n) => Number.isSafeInteger(n) && n >= 0;
const amount = (n) => (valid(n) && n > 0 ? n : 0);
const MAX_REALM = 6; // content.go
const MAX_ITEM_STACK = 99; // items.go
// forge.go MaxRefine, refineEdgeStep, RefineBlock and RefineHP.
const MAX_REFINE = 10;
const REFINEMENT = {
  edge: { key: 'strength', step: 5, points: 1 },
  guard: { key: 'block', step: 1, points: 2 },
  vital: { key: 'hp', step: 1, points: 3 },
};

// Only references and scalars. Do not traverse the bag, nodes or offers
// while collapsed, or create a fresh empty collection on each heartbeat.
export function treasureAdvisorView(input) {
  const hero = input?.hero ?? input;
  const rules = input?.info?.journey ?? input?.rules;
  const summary = hero?.equip_summary ?? hero?.sheet?.equip;
  const res = input?.res ?? input?.resources;
  const stone = record(res)
    ? res.stone === undefined
      ? 0
      : res.stone
    : input?.stone;
  return {
    relics: hero?.relics,
    worn: hero?.worn,
    refine: hero?.refine,
    bonuses: hero?.relic_bonuses ?? input?.bonuses,
    refineBonus: hero?.refine_bonus ?? input?.refineBonus,
    slots: hero?.relic_slots ?? input?.slots,
    realm: hero?.realm,
    open: hero?.open,
    nodes: hero?.nodes,
    journeyNodes: rules?.nodes ?? input?.journeyNodes,
    fightMods: hero?.fight_mods ?? input?.fightMods,
    gearBag: hero?.gear_bag ?? input?.gearBag,
    equip: hero?.equip,
    equipped: summary?.equipped ?? input?.equipped,
    activeSets: summary?.sets ?? input?.activeSets,
    setRules: rules?.equip?.sets ?? input?.setRules,
    shop: hero?.treasure_shop ?? input?.shop,
    inBattle: Boolean(hero?.battle ?? input?.inBattle),
    stone: valid(stone) ? amount(stone) : null,
    pills: input?.pills,
    maxStack:
      input?.info?.sect?.max_item_stack ?? input?.maxStack ?? MAX_ITEM_STACK,
  };
}

function addMods(total, mods) {
  for (const [stat, cap] of Object.entries(GEAR_MOD_CAPS)) {
    const n = amount(mods?.[stat]);
    if (n) total[stat] = Math.min(cap, (total[stat] ?? 0) + n);
  }
}

// Use equip.go modsScore only for comparing passive effects.
function modsScore(mods) {
  return Object.entries(mods).reduce(
    (sum, [stat, n]) => sum + n * gearAffixWeight(stat),
    0,
  );
}

function equippedBonuses(view, worn) {
  const activeMods = {};
  const refineBonus = { hp: 0, block: 0, strength: 0 };
  const missing = { hp: 0, block: 0, strength: 0 };
  const bonuses = new Map();
  for (const row of list(view.bonuses)) {
    if (worn.has(row?.id)) bonuses.set(row.id, row);
  }
  for (const id of worn) {
    const [, mods, kind = 'vital'] = RELICS[id];
    const bonus = bonuses.get(id);
    const passive = bonus?.mods;
    addMods(
      activeMods,
      record(passive) && Object.keys(mods).every((key) => valid(passive[key]))
        ? passive
        : mods,
    );
    // A compact snapshot can carry just the individual amounts or just
    // the total. Only the worn relics with no details leave room for it.
    const level = view.refine?.[id] ?? bonus?.level;
    const { key, step, points } = REFINEMENT[kind];
    const max = Math.floor(MAX_REFINE / step) * points;
    if (valid(level)) {
      refineBonus[key] +=
        Math.floor(Math.min(MAX_REFINE, level) / step) * points;
    } else if (valid(bonus?.[key]) && bonus[key] <= max) {
      refineBonus[key] += bonus[key];
    } else {
      missing[key] += max;
    }
  }
  for (const key of Object.keys(refineBonus)) {
    const total = view.refineBonus?.[key];
    if (
      valid(total) &&
      total > refineBonus[key] &&
      total <= refineBonus[key] + missing[key]
    )
      refineBonus[key] = total;
  }
  refineBonus.strength = Math.min(3, refineBonus.strength);
  return { activeMods, activePassiveScore: modsScore(activeMods), refineBonus };
}

// Hero.Unlocked and the first-clear branch of hero.go. First is a reward,
// never a purchase price. A cleared node cannot grant its relic again.
function relicSources(view) {
  const sources = new Map();
  const open = Array.isArray(view.open) ? new Set(view.open) : null;
  for (const node of list(view.journeyNodes)) {
    const id = node?.relic;
    if (
      !validId(node?.id) ||
      !validId(id) ||
      !Object.hasOwn(RELICS, id) ||
      sources.has(id)
    )
      continue;
    if (node.requires != null && !Array.isArray(node.requires)) continue;
    const progress = view.nodes?.[node.id];
    if (progress != null && !valid(progress.clears)) continue;
    const requires = list(node.requires);
    if (!requires.every(validId)) continue;
    const missingPrerequisites =
      record(view.nodes) && Array.isArray(node.requires)
        ? requires.filter((key) => !amount(view.nodes[key]?.clears)).length
        : null;
    const realmGap =
      valid(node.chapter) &&
      node.chapter <= MAX_REALM &&
      valid(view.realm) &&
      view.realm <= MAX_REALM
        ? Math.max(0, node.chapter - view.realm)
        : null;
    const ready = open
      ? open.has(node.id)
      : realmGap === 0 && missingPrerequisites === 0;
    sources.set(id, {
      id: node.id,
      cleared: progress?.clears > 0,
      ready,
      realmGap,
      missingPrerequisites,
    });
  }
  return sources;
}

// equip.go equipSummary counts the four equipped slots only. Both bonuses
// remain active at four pieces. A reduced HeroView can omit the bag.
function equipmentSets(view) {
  const counts = EQUIP_SET_RULES.map(() => 0);
  const equipped = record(view.equipped);
  if (equipped || (Array.isArray(view.gearBag) && record(view.equip))) {
    const byId = equipped ? null : indexGearBag(view.gearBag);
    const seen = new Set();
    for (const slot of EQUIP_SLOTS) {
      const gear = equipped ? view.equipped[slot] : byId.get(view.equip[slot]);
      if (!gear || (gear.slot !== slot && !(equipped && gear.slot == null)))
        continue;
      if (!valid(gear.element) || gear.element >= counts.length) continue;
      if (gear.id != null) {
        if (!amount(gear.id) || seen.has(gear.id)) continue;
        seen.add(gear.id);
      }
      counts[gear.element]++;
    }
  } else {
    // A four-piece set is reported twice. Both rows describe the same slots.
    for (const row of list(view.activeSets)) {
      const element = row?.element;
      const count = row?.count ?? row?.pieces;
      if (
        !valid(element) ||
        element >= counts.length ||
        ![2, 4].includes(row.pieces)
      )
        continue;
      if (valid(count) && count >= row.pieces && count <= EQUIP_SLOTS.length) {
        counts[element] = Math.max(counts[element], count);
      }
    }
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total || total > EQUIP_SLOTS.length) {
      return { sets: [], setMods: {} };
    }
  }
  const setMods = {};
  const sets = counts.map((current, element) => {
    const rule = list(view.setRules).find((row) => row?.element === element);
    const stages = [];
    for (const [key, pieces] of [
      ['two', 2],
      ['four', 4],
    ]) {
      const mods = {};
      addMods(mods, rule?.[key]);
      if (!Object.keys(mods).length)
        addMods(mods, EQUIP_SET_RULES[element][key]);
      if (current >= pieces) addMods(setMods, mods);
      stages.push({ pieces, mods, active: current >= pieces });
    }
    const target = current < 2 ? 2 : 4;
    return { element, current, target, missing: target - current, stages };
  });
  sets.sort((a, b) => b.current - a.current);
  return { sets, setMods };
}

// treasure_shop.go newTreasureShop and pillsFull. The chest adds its
// count to both stacks. Herbs, ore, essence and rare plants have no pill cap.
const PILL_STACKS = {
  herb: [],
  ore: [],
  essence: [],
  rare_zhuguo: [],
  rare_lingzhi: [],
  rare_lotus: [],
  pill_qi: ['qi'],
  pill_peiyuan: ['peiyuan'],
  pill_marrow: ['marrow'],
  break_chest: ['break', 'qi'],
};

export function validTreasureOffer(offer) {
  return (
    typeof offer?.item === 'string' &&
    Object.hasOwn(PILL_STACKS, offer.item) &&
    amount(offer.count) > 0 &&
    amount(offer.price_stone) > 0 &&
    valid(offer.base_stone) &&
    offer.base_stone >= offer.price_stone
  );
}

// HeroApply requires the same day and version for buying and refreshing.
export function treasureShelfQuote(shop) {
  if (
    typeof shop?.day !== 'string' ||
    !shop.day.trim() ||
    !amount(shop.version)
  )
    return null;
  return { expected_day: shop.day, expected_version: shop.version };
}

// The refresh price is fixed at the realm of this shelf, even after a
// breakthrough. A missing or exhausted quote cannot be refreshed.
export function treasureRefreshQuote(shop) {
  const limit = amount(shop?.refresh_limit);
  const left = valid(shop?.refreshes) ? Math.max(0, limit - shop.refreshes) : 0;
  return { limit, left, price: left > 0 ? amount(shop.refresh_stone) : 0 };
}

function fitsPillStacks(picks, pills, maxStack) {
  const added = {};
  for (const { item, count } of picks) {
    for (const key of PILL_STACKS[item]) {
      // Without an inventory, full[index] proves only a single lot fits.
      if (!record(pills) && added[key]) return false;
      const have = pills?.[key] ?? 0;
      added[key] = (added[key] ?? 0) + count;
      if (
        !valid(have) ||
        !valid(maxStack) ||
        added[key] > Math.min(maxStack, MAX_ITEM_STACK) - have
      )
        return false;
    }
  }
  return true;
}

// treasure_shop.go freezes each of four quotes for the shelf version.
// Maximize the total saving against those list prices within the balance.
// For equal savings prefer spending fewer stones, then the earlier slots.
function exchangePlan({ shop, stone, inBattle, pills, maxStack }) {
  if (
    stone === null ||
    !treasureShelfQuote(shop) ||
    !Array.isArray(shop.offers) ||
    !shop.offers.length ||
    shop.offers.length > 4
  )
    return null;
  const offers = [];
  const seen = new Set();
  for (const [index, offer] of shop.offers.entries()) {
    if (!validTreasureOffer(offer) || seen.has(offer.item)) continue;
    seen.add(offer.item);
    if (
      offer.bought !== false ||
      shop.full?.[index] !== false ||
      !fitsPillStacks([offer], pills, maxStack)
    )
      continue;
    const { count, item, price_stone: price, base_stone: base } = offer;
    offers.push({
      index,
      item,
      count,
      price,
      saving: base - price,
      missing: Math.max(0, price - stone),
    });
  }
  let best = { picks: [], cost: 0, saving: 0 };
  if (!inBattle) {
    for (let mask = 1; mask < 1 << offers.length; mask++) {
      const picks = offers.filter((_, index) => mask & (1 << index));
      const cost = picks.reduce((sum, item) => sum + item.price, 0);
      if (cost > stone || !fitsPillStacks(picks, pills, maxStack)) continue;
      const saving = picks.reduce((sum, item) => sum + item.saving, 0);
      if (!valid(saving)) continue;
      if (
        saving > best.saving ||
        (saving === best.saving && cost < best.cost)
      ) {
        best = { picks, cost, saving };
      }
    }
  }
  const { price: refresh } = treasureRefreshQuote(shop);
  return { ...best, offers, remaining: stone - best.cost, refresh, inBattle };
}

export function deriveTreasurePavilionAdvisor(input) {
  const view = treasureAdvisorView(input);
  const ids = new Set(list(view.relics).filter(validId));
  const owned = [...ids].filter((id) => Object.hasOwn(RELICS, id));
  const unknownIds = [...ids].filter((id) => !Object.hasOwn(RELICS, id));
  const worn = new Set(list(view.worn).filter((id) => owned.includes(id)));
  const bonuses = equippedBonuses(view, worn);
  const sources = relicSources(view);
  const hasCollection = Array.isArray(view.relics);
  // journey.go grants all non-class relics except lucky_coin and herb_pouch.
  // A truncated rule list cannot establish that the collection is complete.
  const partial =
    !hasCollection ||
    unknownIds.length > 0 ||
    !owned.some((id) => RELICS[id][0] === 'exclusive') ||
    Object.keys(RELICS).some(
      (id) =>
        RELICS[id][0] !== 'exclusive' &&
        id !== 'lucky_coin' &&
        id !== 'herb_pouch' &&
        !sources.has(id),
    );
  // Hero.RelicSlots and content.go MaxRealm.
  const slots =
    view.slots ??
    (valid(view.realm) && view.realm <= MAX_REALM ? 2 + view.realm : null);
  const canPreview =
    Array.isArray(view.worn) &&
    valid(slots) &&
    slots <= 2 + MAX_REALM &&
    view.worn.length < slots &&
    record(view.fightMods) &&
    Object.keys(GEAR_MOD_CAPS).every(
      (key) => view.fightMods[key] === undefined || valid(view.fightMods[key]),
    );
  const items = [];
  const groups = new Map();
  for (const id of new Set([...owned, ...sources.keys()])) {
    const [tier, mods] = RELICS[id];
    const source = sources.get(id);
    const group = groups.get(tier) ?? { id: tier, owned: 0, total: 0 };
    group.total++;
    if (ids.has(id)) group.owned++;
    groups.set(tier, group);
    // Hero.journeySetup clamps the sum of all sources. Only an empty
    // slot auto-equips a new relic. Never assume which relic is replaced.
    const gain = {};
    if (canPreview && !ids.has(id)) {
      for (const [stat, n] of Object.entries(mods)) {
        const room = Math.max(
          0,
          GEAR_MOD_CAPS[stat] - amount(view.fightMods[stat]),
        );
        if (room) gain[stat] = Math.min(n, room);
      }
    }
    items.push({
      id,
      tier,
      source,
      mods,
      owned: ids.has(id),
      worn: worn.has(id),
      score: modsScore(mods),
      marginalGain: canPreview && !ids.has(id) ? modsScore(gain) : null,
    });
  }
  const sourceRanked = items.filter(
    (row) => hasCollection && !row.owned && row.source && !row.source.cleared,
  );
  const ranked = [...sourceRanked].sort(
    (a, b) =>
      Number(b.source.ready) - Number(a.source.ready) ||
      (b.marginalGain ?? b.score) - (a.marginalGain ?? a.score),
  );
  // achieve.go w_arms_collector also has an alternative arms route. This
  // tracks only the six-relic route, never claims an achievement or reward.
  const milestone = {
    current: owned.length,
    target: 6,
    missing: Math.max(0, 6 - owned.length),
  };
  return {
    hasCollection,
    partial,
    unknownIds,
    owned,
    items,
    collected: owned.length,
    totalCount: items.length,
    complete: !partial && items.length === owned.length,
    nextMilestone: hasCollection && milestone.missing ? milestone : null,
    tiers: [...groups.values()],
    ranked,
    sourceRanked,
    recommendation: ranked.find((row) => row.source.ready) ?? null,
    ...bonuses,
    ...equipmentSets(view),
    exchange: exchangePlan(view),
  };
}

export const deriveTreasureAdvisor = deriveTreasurePavilionAdvisor;
