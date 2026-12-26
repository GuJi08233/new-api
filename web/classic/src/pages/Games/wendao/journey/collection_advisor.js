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

import { BEAST_KINDS, beastBattleBonuses } from '../cave/beast_advisor';
import { DEFAULT_CAVE_THEMES, MAX_ROOM } from '../cave/cave_advisor';
import { EQUIP_SET_RULES, EQUIP_SLOTS, GEAR_MOD_CAPS } from '../cave/text';
import { MAX_MERIDIAN_LEVEL, meridianSpecs } from '../cave/meridian_codex';

// pkg/wendao/journey.go MaxCards, JourneyNodes. Reject oversized lists before
// iterating, including sparse arrays. Never sort or splice the source snapshot.
const MAX_COLLECTION_CARDS = 80;
const MAX_JOURNEY_NODES = 87;
const list = (rows, limit) =>
  Array.isArray(rows) && rows.length <= limit ? rows : [];
const valid = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCollectionCard = (card) =>
  record(card) &&
  typeof card.id === 'string' &&
  card.id.length > 0 &&
  !Object.hasOwn(Object.prototype, card.id);

// Keep the original action indices even if some CardViews are corrupt.
// pkg/dungeon/content.go cardList has at most two effects per card.
export function collectionCards(cards) {
  return list(cards, MAX_COLLECTION_CARDS).map((card) => {
    if (!isCollectionCard(card)) return null;
    const fx = [];
    for (const effect of list(card.fx, 2)) {
      if (!record(effect) || typeof effect.k !== 'string') continue;
      const { k, s, x, b } = effect;
      const n = effect.n ?? effect.v; // Older CardViews used kind and fx.v.
      if (
        (s != null &&
          (typeof s !== 'string' || Object.hasOwn(Object.prototype, s))) ||
        (n != null && !valid(n, Number.MAX_SAFE_INTEGER)) ||
        (x != null && !valid(x, Number.MAX_SAFE_INTEGER)) ||
        (b != null && !valid(b, Number.MAX_SAFE_INTEGER))
      )
        continue;
      fx.push({ k, s, n, x, b });
    }
    const type = card.type ?? card.kind;
    return {
      id: card.id,
      up: card.up === true,
      upgrade:
        card.upgrade === true || record(card.upgrade) ? card.upgrade : null,
      cost: Number.isSafeInteger(card.cost) ? card.cost : -1,
      type: ['attack', 'skill', 'power', 'curse'].includes(type)
        ? type
        : 'unknown',
      rarity: valid(card.rarity, 4) ? card.rarity : null,
      fx,
      exhaust: card.exhaust === true,
    };
  });
}

// pkg/wendao/codex_hub.go uses catalogue sizes, even before founding a sect.
// The order also breaks ties in NextHints. GazetteMask follows article order.
const articles = [
  'cloud_tea',
  'sunset_kiln',
  'ice_bells',
  'fox_market',
  'tide_letters',
  'crane_post',
  'singing_sand',
  'whale_lamps',
  'deer_path',
  'shell_clock',
  'rain_bridge',
  'ember_seeds',
  'snow_ink',
  'mushroom_stage',
];
// beast_bonds.go counts simultaneous occupants, unlike the permanent dex.
const cultivationBonds = {
  element_trio: 3,
  element_full: 5,
  fox_aura: 1,
  sacred_chorus: 2,
  awakened_echo: 1,
  heart_companions: 3,
};
const titleTargets = {
  dao_initiate: 1,
  dao_smith: 1,
  dao_alchemist: 10,
  dao_tamer: 6,
  dao_starwalker: 5,
  dao_pillar: 1,
  dao_roamer: 9,
  dao_evergreen: 30,
};
const dimensions = {
  travel_atlas: 6 * 3,
  gazette: articles.length,
  affix_codex: Object.keys(GEAR_MOD_CAPS).length,
  beast_bonds: Object.keys(cultivationBonds).length,
  meridian: 8 * MAX_MERIDIAN_LEVEL,
  dao_titles: Object.keys(titleTargets).length,
  garden_almanac: 6,
  manuals: 3,
};
const dimensionKeys = Object.keys(dimensions);
const hubTotal = Object.values(dimensions).reduce((a, b) => a + b, 0);

// pkg/wendao/achieve.go achieveSpecs. Missing rows are unknown, never pending.
// Keep this separate from the eight museum dimensions (which count Dao titles).
const categories = Object.entries({
  journey: {
    j_first_win: 1,
    j_qinglan_lamp: 1,
    j_golden_core: 2,
    j_reseal: 1,
    j_steps_10: 10,
    j_steps_50: 50,
    j_guixu_stele: 1,
    void_ascend: 5,
    gx_throne: 1,
    tower_floor_5: 5,
    tower_floor_15: 15,
    road_tier_5: 5,
    leviathan_slayer: 1,
    body_merge: 6,
    star_emperor: 1,
  },
  cave: {
    c_forge_spirit: 1,
    c_forge_immortal: 1,
    c_element_set: 4,
    c_elixir_high: 5,
    c_beast_evolve: 1,
    gear_enhance5: 5,
    meridian_open: 3,
    meridian_master: 12,
    beast_dex_3: 3,
    beast_dex_all: 6,
    beast_awaken: 1,
    beast_awaken_max: 3,
    build_preset: 1,
    gear_enchant: 1,
    cave_themes: 3,
    gear_ascend: 1,
    cave_realm_cap: 50,
  },
  world: {
    w_five_regions: 5,
    w_contract_done: 1,
    w_arms_collector: 2,
    w_weekly_triumph: 1,
    tide_traveler: 1,
    world_explorer: 4,
  },
  sect: {
    s_found_sect: 1,
    s_appoint_officer: 1,
    s_chronicle: 1,
    s_alliance_raid: 1,
    s_outpost_lineage: 1,
    arena_season: 5,
    grand_array: 1,
    expedition_clear: 1,
  },
  abyss: {
    a_rift_floor1: 1,
    a_rift_floor2: 2,
    a_rift_floor3: 3,
    rift_tribulation: 1,
  },
}).map(([key, targets]) => [key, Object.entries(targets)]);
const milestones = new Set(
  categories.flatMap(([, entries]) => entries.map(([id]) => id)),
);
const roomOpen = (level) => valid(level, MAX_ROOM) && level > 0;
const beastSlots = (den) => (roomOpen(den) ? 1 + Math.floor(den / 4) : 0);
const evergreenTarget = titleTargets.dao_evergreen; // Claims, not completions.
const percent = (n, total) => Math.round((n * 100) / total);
const byGap = (a, b) =>
  Math.ceil((a.gap * 100) / a.total) - Math.ceil((b.gap * 100) / b.total);

// Only stable collections and primitives cross the memo boundary.
export function collectionAdvisorView(input) {
  const hero = input?.hero;
  const info = input?.info?.journey ?? input?.info;
  return {
    hub: hero?.codex_hub,
    achieves: hero?.achieves,
    titles: hero?.dao_titles,
    dex: hero?.beast_dex,
    bonds: hero?.beast_bonds ?? hero?.sheet?.beast_bond,
    equip: hero?.equip_summary ?? hero?.sheet?.equip,
    cards: hero?.cards,
    basinBonus:
      hero?.cave_sanctum?.basin_bonus_pct ?? hero?.basin?.theme_bonus_pct,
    themes: hero?.cave_themes ?? hero?.cave_sanctum?.unlocked,
    nodes: hero?.nodes,
    nodeSpecs: info?.nodes,
    buildings: input?.sect?.buildings,
    disciples: input?.sect?.disciples,
    allianceLevel: input?.sect?.alliance_level,
    gear: hero?.gear_bag,
    families: hero?.affix_codex?.families,
    gazette: hero?.gazette,
    levels: hero?.meridians ?? hero?.meridian_summary?.levels,
    channels: info?.meridian?.specs,
    realm: hero?.realm,
    identity: hero?.identity,
    open: hero?.open,
    steps: hero?.steps_open === true,
    tower: hero?.tower?.unlocked === true,
    weekly: record(hero?.weekly),
    road: record(hero?.road),
    tide: record(hero?.tide?.encounter) && hero.tide.done === false,
    forge: hero?.cave?.forge,
    den: hero?.cave?.den,
    furnace: hero?.cave?.furnace,
  };
}

// Shared gates for museum hints, title conditions and achievement progress.
// Resource balances and daily cooldowns aren't unlock requirements.
function collectionAccess(view) {
  const { realm, levels } = view;
  const buildings = list(view.buildings, 6);
  const hall = buildings.find((b) => b?.key === 'hall')?.level;
  const field = buildings.find((b) => b?.key === 'field')?.level;
  const master = view.identity === 'master';
  // FoundSect starts with a level-one field. Crops unlock at 1,2,3,4,5,7.
  const crops =
    master && valid(field ?? 1, 10)
      ? Math.min(field ?? 1, 5) + Number(field >= 7)
      : 0;
  const next = meridianSpecs(list(view.channels, 8)).find(
    ({ id, min_realm }) =>
      valid(realm, 6) &&
      realm >= min_realm &&
      record(levels) &&
      valid(Object.hasOwn(levels, id) ? levels[id] : 0, MAX_MERIDIAN_LEVEL - 1),
  );
  const gear = list(view.gear, 40); // MaxGearBag
  return {
    crops,
    hall,
    next,
    expedition: master && valid(hall, 10) && hall >= 3,
    ascend:
      roomOpen(view.forge) &&
      gear.some((g) => g?.quality === 3 && g.enhance === 5),
  };
}

// TravelReached requires clearing a node in each middle region. Chapter 5
// isn't the sea gate: that region uses gx_tide or realm 5 independently.
function reachedRegions({ realm, nodes, nodeSpecs }) {
  if (!valid(realm, 6)) return 0;
  const reached = new Set([0]);
  if (record(nodes)) {
    for (const spec of list(nodeSpecs, MAX_JOURNEY_NODES)) {
      if (
        typeof spec?.id !== 'string' ||
        !valid(spec.chapter, Math.min(4, realm))
      )
        continue;
      const clears = nodes[spec.id]?.clears;
      if (Number.isSafeInteger(clears) && clears > 0) reached.add(spec.chapter);
    }
  }
  const tide = record(nodes) && nodes.gx_tide?.clears;
  if (realm >= 5 || (Number.isSafeInteger(tide) && tide > 0)) reached.add(5);
  return reached.size;
}

function collectionHints(view, rows, access) {
  const { gazette, bonds, den } = view;
  const issue = articles.indexOf(gazette?.article_id);
  const family = list(view.families, dimensions.affix_codex)
    .filter(
      (f) =>
        f?.count === 0 &&
        typeof f.stat === 'string' &&
        Object.hasOwn(GEAR_MOD_CAPS, f.stat),
    )
    .sort((a, b) => Number(a.rare === true) - Number(b.rare === true))[0];
  // BeastSlots = 1 + den/4 (integer division). Evolution needs levels
  // 10 and 20, and the den caps a beast at three levels per room level.
  const slots = beastSlots(den);
  const missingBond = list(bonds?.bonds, dimensions.beast_bonds)
    .filter(
      (b) =>
        typeof b?.id === 'string' &&
        Object.hasOwn(cultivationBonds, b.id) &&
        b.unlocked === false &&
        b.target === cultivationBonds[b.id] &&
        b.target <= slots &&
        (b.id !== 'sacred_chorus' || den >= 4) &&
        (b.id !== 'awakened_echo' || den >= 7) &&
        valid(b.progress, b.target - 1),
    )
    .sort((a, b) => b.progress / b.target - a.progress / a.target)[0];
  // DaoTitleViews includes both locked and unlocked titles.
  const titleSources = {
    dao_smith: access.ascend,
    dao_alchemist: roomOpen(view.furnace),
    dao_tamer: roomOpen(view.den),
    dao_starwalker: view.tower,
    dao_pillar: access.expedition,
    dao_roamer: view.tide,
    dao_evergreen: true,
  };
  const title = list(view.titles, dimensions.dao_titles)
    .filter(
      (row) =>
        typeof row?.id === 'string' &&
        Object.hasOwn(titleSources, row.id) &&
        titleSources[row.id] &&
        row.unlocked === false &&
        row.target === titleTargets[row.id] &&
        valid(row.progress, row.target - 1),
    )
    .sort((a, b) => b.progress / b.target - a.progress / a.target)[0];
  const sources = {
    travel_atlas: rows.some(
      (r) => r.key === 'travel_atlas' && r.collected < reachedRegions(view) * 3,
    ),
    gazette:
      issue >= 0 &&
      gazette.read_today === false &&
      !gazette.clock_skew &&
      valid(gazette.mask, (1 << articles.length) - 1) &&
      !(gazette.mask & (1 << issue)),
    affix_codex: roomOpen(view.forge),
    beast_bonds: Boolean(missingBond),
    meridian: Boolean(access.next),
    dao_titles: Boolean(title),
    garden_almanac: rows.some(
      (r) => r.key === 'garden_almanac' && r.collected < access.crops,
    ),
    // Without SectView an existing manual is evidence of ManualMinHall.
    manuals:
      view.identity === 'master' &&
      (access.hall == null
        ? rows.some((r) => r.key === 'manuals' && r.collected > 0)
        : valid(access.hall, 10) && access.hall >= 4),
  };
  const details = {
    gazette: articles[issue],
    affix_codex: family?.stat,
    beast_bonds: missingBond?.id,
    meridian: access.next?.id,
    dao_titles: title?.id,
  };
  return rows
    .filter((row) => row.gap > 0 && sources[row.key])
    .sort(byGap)
    .slice(0, 3)
    .map((row) => ({ ...row, detail: details[row.key] }));
}

function museumProgress(view, access) {
  const { hub } = view;
  if (!record(hub)) return null;
  const supplied = list(hub.dimensions, dimensionKeys.length);
  const rows = [];
  let collected = 0;
  for (const key of dimensionKeys) {
    const item = supplied.find((row) => row?.key === key);
    const total = dimensions[key];
    if (!valid(item?.collected, total) || item.total !== total) continue;
    collected += item.collected;
    rows.push({
      key,
      collected: item.collected,
      total,
      percent: percent(item.collected, total),
      gap: total - item.collected,
    });
  }
  const partial = rows.length !== dimensionKeys.length;
  const hints = collectionHints(view, rows, access);
  // Keep Go's denominator even when the current roster cannot fill it.
  // beast.go's permanent dex can still unlock the namesake battle bonus.
  const slots = beastSlots(MAX_ROOM);
  const kinds = cultivationBonds.element_full;
  const bondLimit =
    slots < kinds &&
    rows.some((r) => r.key === 'beast_bonds' && r.gap > 0) &&
    list(view.bonds?.bonds, dimensions.beast_bonds).some(
      (b) =>
        b?.id === 'element_full' && b.target === kinds && b.unlocked === false,
    )
      ? { slots, kinds }
      : null;
  const progress = { rows, hints, partial, bondLimit };
  if (partial) {
    if (
      hub.total !== hubTotal ||
      !valid(hub.collected, hubTotal) ||
      hub.collected < collected ||
      hub.collected > hubTotal - rows.reduce((n, r) => n + r.gap, 0)
    )
      return progress;
    collected = hub.collected;
  }
  // Go rounds the percentage *before* integer division. The first count
  // rounding to p% is ceil((p - 0.5) * total / 100).
  const pct = percent(collected, hubTotal);
  const rank = Math.floor(pct / 25);
  const next =
    rank < 4
      ? {
          rank: rank + 1,
          gap:
            Math.ceil((((rank + 1) * 25 - 0.5) * hubTotal) / 100) - collected,
        }
      : null;
  return {
    ...progress,
    collected,
    total: hubTotal,
    percent: pct,
    rank,
    next,
  };
}

const nodeFor = {
  j_first_win: 'c1_backhill',
  j_qinglan_lamp: 'ql_return',
  j_reseal: 'c5_epilogue',
  j_guixu_stele: 'gx_stele',
  gx_throne: 'gx_throne',
  leviathan_slayer: 'gx_leviathan',
  star_emperor: 'gx_star_emperor',
};

function openChannel(id, category, view, open, progress, access) {
  if (Object.hasOwn(nodeFor, id)) return open.includes(nodeFor[id]);
  if (id.startsWith('j_steps_')) return view.steps;
  if (id.startsWith('tower_floor_')) return view.tower;
  if (id === 'road_tier_5') return view.road;
  if (id === 's_found_sect')
    return view.identity === 'loose' && valid(view.realm, 6) && view.realm >= 2;
  if (category === 'sect') {
    if (view.identity !== 'master') return false;
    if (id === 'grand_array' || id === 'expedition_clear')
      return access.expedition;
    if (id === 's_alliance_raid')
      return valid(view.allianceLevel, 5) && view.allianceLevel > 0;
    if (id === 's_appoint_officer' || id === 's_outpost_lineage') {
      // OfficerMinRealm / OutpostMinRealm = 1, LineageMinRealm = 2.
      const outposts = valid(access.hall, 10) && access.hall >= 3;
      const minRealm = id === 's_appoint_officer' || outposts ? 1 : 2;
      return list(view.disciples, 12).some(
        (d) => valid(d?.realm, 6) && d.realm >= minRealm,
      );
    }
    return true;
  }
  if (id === 'c_beast_evolve') return roomOpen(view.den) && view.den >= 4;
  if (id.startsWith('beast_awaken')) return roomOpen(view.den) && view.den >= 7;
  if (id.startsWith('beast_dex_')) return roomOpen(view.den);
  if (id === 'c_elixir_high') return roomOpen(view.furnace);
  if (id === 'gear_ascend') return access.ascend;
  if (id === 'gear_enchant') return roomOpen(view.forge) && view.forge >= 2; // EnchantMinForge
  if (id.startsWith('meridian_')) return Boolean(access.next);
  if (id === 'cave_realm_cap')
    return valid(view.realm, 6) && progress < 5 * (2 * (view.realm + 1));
  // sanctum.go has one default theme, then one per realm up to realm 4.
  // w_five_regions also starts at one and counts only the first five regions.
  if (id === 'cave_themes' || id === 'w_five_regions')
    return valid(view.realm, 6) && view.realm >= progress;
  if (id.startsWith('gear_') || id.startsWith('c_forge_'))
    return roomOpen(view.forge);
  if (id === 'w_weekly_triumph' || id === 'w_contract_done') return view.weekly;
  if (id === 'tide_traveler') return view.tide;
  if (id === 'world_explorer')
    return ['ql_return', 'cx_legacy', 'bm_oath', 'wy_pact'].some((key) =>
      open.includes(key),
    );
  // HeroView carries no current rift unlocks.
  return category !== 'abyss' && valid(view.realm, 6);
}

function achievementProgress(view, access) {
  const { achieves } = view;
  const evergreen = list(view.titles, dimensions.dao_titles).find(
    (row) => row?.id === 'dao_evergreen',
  );
  if (!record(achieves) && !evergreen) return null;
  const total = milestones.size;
  const items = new Map();
  for (const item of list(achieves?.items, total)) {
    if (milestones.has(item?.id) && !items.has(item.id))
      items.set(item.id, item);
  }
  const open = list(view.open, MAX_JOURNEY_NODES);
  const pending = [];
  const rows = [];
  let done = 0,
    claimed = 0,
    known = 0,
    knownClaims = 0;
  for (const [key, entries] of categories) {
    let completed = 0,
      seen = 0;
    for (const [id, target] of entries) {
      const item = items.get(id);
      if (!item || (item.category != null && item.category !== key)) continue;
      const { progress } = item;
      const measured = item.target === target && valid(progress, target);
      const received =
        item.claimed === true ||
        (Number.isSafeInteger(item.claimed_at) && item.claimed_at > 0);
      // Compact historical views may have flags only. A claimed reward
      // remains complete even if the current condition has regressed.
      if (!received && !measured && typeof item.done !== 'boolean') continue;
      const finished =
        received || (measured ? progress === target : item.done === true);
      seen++;
      if (finished) completed++;
      if (received) claimed++;
      if (received || !finished || item.claimed === false) knownClaims++;
      if (
        !finished &&
        measured &&
        openChannel(id, key, view, open, progress, access)
      ) {
        pending.push({
          id,
          key,
          progress,
          total: target,
          gap: target - progress,
        });
      }
    }
    done += completed;
    known += seen;
    if (seen)
      rows.push({
        key,
        collected: completed,
        total: entries.length,
        percent:
          seen === entries.length ? percent(completed, entries.length) : null,
      });
  }
  const compatible = achieves?.total == null || achieves.total === total;
  if (known < total) {
    done =
      compatible &&
      valid(achieves?.done, total - known + done) &&
      achieves.done >= done
        ? achieves.done
        : null;
  }
  if (knownClaims < total) {
    claimed =
      compatible &&
      valid(
        achieves?.claimed,
        Math.min(done ?? total, total - knownClaims + claimed),
      ) &&
      achieves.claimed >= claimed
        ? achieves.claimed
        : null;
  }
  const titleProgress =
    evergreen?.target === evergreenTarget &&
    valid(evergreen.progress, evergreenTarget)
      ? evergreen.progress
      : claimed;
  return {
    rows,
    total,
    done,
    claimed,
    percent: done == null ? null : percent(done, total),
    partial: known !== total || claimed == null,
    evergreenGap:
      titleProgress == null
        ? null
        : Math.max(0, evergreenTarget - titleProgress),
    pending: pending.sort((a, b) => byGap(a, b) || a.gap - b.gap).slice(0, 3),
  };
}

function activeMods(source) {
  const mods = {};
  for (const [stat, cap] of Object.entries(GEAR_MOD_CAPS)) {
    const n = source?.[stat];
    if (valid(n, cap) && n > 0) mods[stat] = n;
  }
  return mods;
}

// equip.go equipSummary adds both thresholds for a four-piece set. GearMods
// and TotalMods include other stats and must never be added to SetMods.
function setBonuses(equip) {
  if (!record(equip)) return null;
  const counts = EQUIP_SET_RULES.map(() => 0);
  if (record(equip.equipped)) {
    for (const slot of EQUIP_SLOTS) {
      const gear = equip.equipped[slot];
      if (
        valid(gear?.element, counts.length - 1) &&
        (gear.slot == null || gear.slot === slot)
      )
        counts[gear.element]++;
    }
  } else {
    for (const set of list(equip.sets, 2)) {
      const count = set?.count ?? set?.pieces;
      if (
        valid(set?.element, counts.length - 1) &&
        [2, 4].includes(set.pieces) &&
        valid(count, EQUIP_SLOTS.length) &&
        count >= set.pieces
      )
        counts[set.element] = Math.max(counts[set.element], count);
    }
    if (counts.reduce((a, b) => a + b, 0) > EQUIP_SLOTS.length) return null;
  }
  const sets = [];
  const mods = {};
  for (const [element, count] of counts.entries()) {
    if (!count) continue;
    const rule = EQUIP_SET_RULES[element];
    const gap = count < 2 ? 2 - count : 4 - count;
    sets.push({ element, count, gap });
    for (const bonus of [count >= 2 && rule.two, count === 4 && rule.four]) {
      if (!bonus) continue;
      for (const [stat, n] of Object.entries(bonus))
        mods[stat] = (mods[stat] ?? 0) + n;
    }
  }
  return {
    sets,
    mods: record(equip.set_mods) ? activeMods(equip.set_mods) : mods,
  };
}

// beast.go beastBondSummary uses historical best stages, including released
// beasts. beast_bonds.go's current roster affects cultivation separately.
function beastBonuses(dex, bonds) {
  if (!record(dex) && !record(bonds)) return null;
  // BeastDexView already includes every hatched beast. Do not re-add the
  // current roster or mistake current_active_ids for permanent bonds.
  const history = record(dex) ? beastBattleBonuses([], dex) : null;
  const ids = ['element_trio', 'element_full', 'fox_aura', 'sage_chorus'];
  const current = bonds?.summary;
  return {
    ids:
      history?.active_ids ??
      ids.filter((id) => list(bonds?.active_ids, ids.length).includes(id)),
    missing: history ? BEAST_KINDS.filter((kind) => !history.dex[kind]) : null,
    mods: history?.mods ?? activeMods(bonds?.mods),
    power:
      history?.power_pct ?? (valid(bonds?.power_pct, 55) ? bonds.power_pct : 0),
    cultivation: valid(current?.cultivate_pct, 10) ? current.cultivate_pct : 0,
    travel: valid(current?.travel_pct, 6) ? current.travel_pct : 0,
    feed: valid(current?.feed_exp_pct, 10) ? current.feed_exp_pct : 0,
  };
}

export function deriveCollectionAdvisor(input) {
  const view =
    input?.hero || input?.info ? collectionAdvisorView(input) : (input ?? {});
  // hero.go journeySetup: every retained upgraded copy adds one damage
  // percentage point, independent of the deck and before the combat cap.
  const cards = view.cards;
  const damage =
    Array.isArray(cards) && cards.length <= MAX_COLLECTION_CARDS
      ? cards.filter((card) => isCollectionCard(card) && card.up === true)
          .length
      : null;
  const access = collectionAccess(view);
  // sanctum.go CaveThemeBonusPct counts each non-default theme once.
  let basinBonus =
    valid(view.basinBonus, 12) && view.basinBonus % 3 === 0
      ? view.basinBonus
      : null;
  if (
    basinBonus == null &&
    Array.isArray(view.themes) &&
    view.themes.length <= DEFAULT_CAVE_THEMES.length
  ) {
    basinBonus =
      3 *
      DEFAULT_CAVE_THEMES.filter(
        (theme) => !theme.default && view.themes.includes(theme.key),
      ).length;
  }
  return {
    museum: museumProgress(view, access),
    achievements: achievementProgress(view, access),
    basinBonus,
    equipment: setBonuses(view.equip),
    beasts: beastBonuses(view.dex, view.bonds),
    damage,
  };
}
