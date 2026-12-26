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
  GEAR_AFFIX_COUNTS,
  GEAR_MOD_CAPS,
  gearAffixWeight,
  gearModsMap,
} from '../cave/text';
import {
  MAX_MERIDIAN_LEVEL,
  MERIDIAN_IDS,
  meridianEffects,
  meridianSpecs,
  validMeridianCost,
} from '../cave/meridian_codex';
import content from '../doufa/content.json';

// pkg/wendao/content.go, journey.go and pkg/dungeon/battle.go. StatPart
// lengths are the maximum emitted by Hero.sheet, including sect and pills.
export const MAX_STAT_REALM = 6;
const MAX_LAYER = 9;
const MAX_CARDS = 80;
const MAX_AFFIXES = Math.max(...GEAR_AFFIX_COUNTS);
export const MAX_STAT_RELICS = 2 + MAX_STAT_REALM;
export const SEAL_HP = 15;
export const SEAL_DAMAGE = 2;
// pkg/dungeon/content.go classStats, only used when the HP parts are missing.
const DUNGEON_HP = { warrior: 84, mage: 70, ranger: 72 };
const MAX_FIGHT_HP =
  Math.max(...Object.values(content.classes).map((c) => c.hp)) +
  GEAR_MOD_CAPS.vigor;
const CULTIVATION_CAPS = { hp: 999, strength: 10, block: 99 };
const PART_KEYS = {
  hp: ['class', 'layer', 'realm', 'spring', 'refine', 'temper', 'sect'],
  strength: ['realm', 'refine', 'golden', 'sect', 'longhu'],
  block: ['refine', 'jingang'],
  rate: [
    'base',
    'realm',
    'array',
    'quiet',
    'sect',
    'meridian',
    'meridian_resonance',
  ],
};
const STATS = Object.keys(GEAR_MOD_CAPS);
const PART_SOURCES = {
  layer: 'base',
  realm: 'base',
  spring: 'spring',
  temper: 'temper',
  golden: 'golden',
  sect: 'sect',
  refine: 'relic',
};

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const natural = (n) => Number.isSafeInteger(n) && n >= 0;
const amount = (n) => (natural(n) && n > 0 ? n : 0);
export { amount as statAmount };
const bounded = (n) => Math.min(n, Number.MAX_SAFE_INTEGER);
const limited = (list, max) => (Array.isArray(list) ? list.slice(0, max) : []);
const knownClass = (id) =>
  typeof id === 'string' && Object.hasOwn(DUNGEON_HP, id);

// Only static HeroView fields cross the memo boundary. StatSheet also has
// stand-alone callers that supply its original, smaller set of props.
export function statAdvisorView(props = {}) {
  if (!props) return {};
  const { hero, sheet = hero?.sheet } = props;
  return {
    sheet,
    class: hero?.class,
    realm: hero?.realm,
    layer: hero?.layer,
    bottleneck: hero?.bottleneck,
    break_key: hero?.break_key,
    keys: hero?.keys,
    max_hp: hero?.max_hp,
    strength: hero?.strength,
    block: hero?.block,
    tempered: hero?.tempered,
    buffs: hero?.buffs,
    cards: hero?.cards,
    worn: hero?.worn,
    relics: hero?.relics,
    relic_slots: hero?.relic_slots,
    beasts: hero?.beasts,
    beast_out: hero?.beast_out,
    beast_patrols: hero?.beast_patrols,
    beast_resonance: hero?.beast_resonance,
    fight_max_hp: props.hp ?? hero?.fight_max_hp,
    fight_mods: props.mods ?? hero?.fight_mods,
    beast_mods: props.beastMods ?? hero?.beast_mods,
    relic_bonuses: props.relicBonuses ?? hero?.relic_bonuses,
    equip_summary: props.equipSummary ?? hero?.equip_summary ?? sheet?.equip,
    meridian_summary:
      props.meridianSummary ?? hero?.meridian_summary ?? sheet?.meridian,
    beast_bonds:
      props.beastBondSummary ?? hero?.beast_bonds ?? sheet?.beast_bond,
    tribulation: props.tribulation ?? hero?.tribulation,
    meridians: hero?.meridians,
    meridianSpecs:
      props.meridianSpecs ??
      props.info?.journey?.meridian?.specs ??
      props.info?.meridian?.specs,
  };
}

// The collapsed header uses only the server preview, without building a report.
export function fightPreview(hero) {
  const mods = hero.fight_mods;
  const hp = amount(hero.fight_max_hp);
  const base = knownClass(hero.class) ? content.classes[hero.class].hp : 0;
  const validHP =
    hp &&
    hp >= base &&
    hp <= (base ? base + GEAR_MOD_CAPS.vigor : MAX_FIGHT_HP);
  return {
    hp:
      base && natural(mods?.vigor)
        ? base + Math.min(mods.vigor, GEAR_MOD_CAPS.vigor)
        : validHP
          ? hp
          : '—',
    damage: Math.min(GEAR_MOD_CAPS.damage, amount(mods?.damage)),
    ward: Math.min(GEAR_MOD_CAPS.ward, amount(mods?.ward)),
  };
}

export function statParts(sheet, key) {
  const keys = PART_KEYS[key];
  const seen = new Set();
  return limited(sheet?.[key], keys.length).filter((part) => {
    if (!keys.includes(part?.key) || seen.has(part.key) || !natural(part.n))
      return false;
    seen.add(part.key);
    return true;
  });
}

// The source list includes next-battle pills. Only the permanent subtotal
// competes for the dungeon limit, including on compact views with totals.
export function cultivationStat(hero, key) {
  const parts = statParts(hero.sheet, key);
  const limit = CULTIVATION_CAPS[key];
  const cap = Math.min(limit, amount(hero.sheet?.[key + '_cap']) || limit);
  const pill =
    key === 'strength' ? 'longhu' : key === 'block' ? 'jingang' : null;
  const buff = pill
    ? amount(parts.find((p) => p.key === pill)?.n ?? hero.buffs?.[pill]?.power)
    : 0;
  const permanent = parts.filter((p) => p.key !== pill);
  const fallback = hero[key === 'hp' ? 'max_hp' : key];
  const raw = permanent.length
    ? permanent.reduce((sum, p) => sum + p.n, 0)
    : amount(fallback);
  const value = Math.min(raw, cap);
  return {
    parts,
    permanent,
    buff,
    known: permanent.length > 0 || natural(fallback),
    row: { key, cap, value, room: cap - value, overflow: bounded(raw - value) },
  };
}

// Go clamps the sum, without assigning overflow to a particular system.
// Allocate each capped stat proportionally. Largest remainders keep the
// displayed integer points and tenths of a percent exactly additive.
function apportion(weights, total) {
  // Products and even sums can exceed the safe integer range on a bad
  // snapshot. Only the bounded final shares need to be JS numbers.
  const sum = weights.reduce((a, b) => a + BigInt(b), BigInt(0));
  if (!sum) return weights.map(() => 0);
  const quotas = weights.map((weight) => BigInt(weight) * BigInt(total));
  const values = quotas.map((n) => Number(n / sum));
  const left = total - values.reduce((a, b) => a + b, 0);
  if (left > 0) {
    const order = quotas.map((quota, index) => ({
      index,
      remainder: quota % sum,
    }));
    order.sort((a, b) => Number(b.remainder - a.remainder));
    for (const { index } of order.slice(0, left)) values[index]++;
  }
  return values;
}

function addMods(sources, key, mods) {
  if (!mods) return;
  const source = (sources[key] ??= {});
  for (const stat of STATS) {
    const value = amount(mods[stat]);
    if (value) source[stat] = bounded((source[stat] ?? 0) + value);
  }
}

// Hero.stats caps permanent values first. Hero.journeySetup then applies
// buffs, converts block to HP and wards, and removes the dungeon class HP.
// The actual fight starts with a different class HP (doufa.PlayerMaxHP).
function cultivation(hero, sources) {
  const rows = [];
  const splits = {};
  for (const key of Object.keys(CULTIVATION_CAPS)) {
    const { permanent, buff, known, row } = cultivationStat(hero, key);
    const { value } = row;
    if (known) rows.push(row);
    if (key === 'block') {
      const ward = Math.floor(value / 12);
      // RefineBonus.Block is the only permanent source. The pill can
      // complete a ward even if it gives fewer than 12 points on its own.
      if (value) addMods(sources, 'relic', { ward, vigor: value });
      if (buff)
        addMods(sources, 'buff', {
          vigor: buff,
          ward: Math.floor((value + buff) / 12) - ward,
        });
      continue;
    }
    if (buff) addMods(sources, 'buff', { damage: bounded(buff * 5) });
    if (!permanent.length) {
      if (key === 'hp' && value && knownClass(hero.class)) {
        addMods(sources, 'other', {
          vigor: Math.max(0, value - DUNGEON_HP[hero.class]),
        });
      }
      if (key === 'strength' && value)
        addMods(sources, 'other', { damage: value * 5 });
      continue;
    }
    const mod = key === 'strength' ? 'damage' : 'vigor';
    const multiplier = key === 'strength' ? 5 : 1;
    const bonusParts = permanent.filter((p) => p.key !== 'class');
    if (row.overflow) {
      // Retain the exact ratio until the final point allocation. Rounding
      // 6:5 strength to 5:5 before converting to damage loses 9 points.
      const weights = {};
      const base = amount(permanent.find((p) => p.key === 'class')?.n);
      for (const part of bonusParts) {
        const source = PART_SOURCES[part.key];
        sources[source] ??= {};
        weights[source] = (weights[source] ?? BigInt(0)) + BigInt(part.n);
      }
      splits[mod] = { weights, bonus: Math.max(0, value - base) * multiplier };
    } else {
      for (const part of bonusParts)
        addMods(sources, PART_SOURCES[part.key], {
          [mod]: part.n * multiplier,
        });
    }
  }
  return { training: rows, splits };
}

// equip.go modsScore applied to the ten effective bonuses, never Gear.Score,
// which also includes quality and enhancement points. Passive beast mods
// enter in startBattle, after the HeroView preview, and are quoted separately.
function combatStats(hero, { sources, splits, beastMods, gearOverflow }) {
  const scores = {};
  const stats = {};
  let score = 0;
  let beastGain = 0;
  let partial = !record(hero.fight_mods) || !record(hero.sheet);
  for (const stat of STATS) {
    const cap = GEAR_MOD_CAPS[stat];
    const weight = gearAffixWeight(stat);
    const split = splits[stat];
    const raw = Object.values(sources).reduce(
      (sum, mods) => sum + (mods[stat] ?? 0),
      split?.bonus ?? 0,
    );
    const shown = hero.fight_mods?.[stat];
    // doufa.Mods uses omitempty. A supplied preview with a missing field
    // means zero, whereas a missing preview calls for reconstruction.
    let current = raw;
    if (natural(shown)) current = amount(shown);
    else if (record(hero.fight_mods) && shown === undefined) current = 0;
    else if (stat === 'vigor' && knownClass(hero.class)) {
      const extra = amount(hero.fight_max_hp) - content.classes[hero.class].hp;
      if (extra >= 0 && extra <= cap) current = extra;
    }
    const value = Math.min(cap, current);
    const room = cap - value;
    const overflow = room
      ? 0
      : bounded(Math.max(raw + (gearOverflow[stat] ?? 0), current) - value);
    stats[stat] = { value, cap, room, overflow, weight };
    beastGain += Math.min(room, amount(beastMods?.[stat])) * weight;
    if (value > raw) addMods(sources, 'other', { [stat]: value - raw });
    if (value < Math.min(raw, cap) || (shown !== undefined && !natural(shown)))
      partial = true;
    const points = value * weight;
    score += points;
    if (!points) continue;
    const keys = Object.keys(sources);
    let weights = keys.map((key) => sources[key][stat] ?? 0);
    if (split?.bonus) {
      const denominator = Object.values(split.weights).reduce((a, b) => a + b);
      weights = weights.map(
        (n, i) =>
          BigInt(n) * denominator +
          BigInt(split.bonus) * (split.weights[keys[i]] ?? BigInt(0)),
      );
    }
    const shares = apportion(weights, points);
    keys.forEach((key, i) => {
      scores[key] = (scores[key] ?? 0) + shares[i];
    });
  }
  const breakdown = Object.entries(scores)
    .filter(([, points]) => points > 0)
    .map(([key, points]) => ({ key, points }))
    .sort((a, b) => b.points - a.points);
  const tenths = apportion(
    breakdown.map((row) => row.points),
    1000,
  );
  breakdown.forEach((row, i) => {
    row.share = tenths[i] / 10;
  });
  return {
    stats,
    score,
    breakdown,
    beastGain,
    partial: partial || !!scores.other,
  };
}

// Price only the next unlocked level of each channel. Compare marginal
// modsScore per stone after caps, keeping the separate essence cost visible.
function bestMeridian(specs, levels, realm, stats) {
  if (!record(levels) || realm == null) return null;
  let best = null;
  for (const spec of meridianSpecs(limited(specs, MERIDIAN_IDS.length))) {
    const level = levels[spec.id] ?? 0;
    if (
      !natural(level) ||
      level >= MAX_MERIDIAN_LEVEL ||
      realm < spec.min_realm
    )
      continue;
    if (!Array.isArray(spec.costs)) continue;
    const cost = spec.costs[level];
    if (!validMeridianCost(cost) || !Array.isArray(spec.level_mods)) continue;
    if (level && !record(spec.level_mods[level - 1])) continue;
    const before = meridianEffects(spec, level - 1).mods;
    const after = meridianEffects(spec, level).mods;
    let gain = 0;
    for (const [key, value] of Object.entries(after)) {
      const delta = Math.max(0, value - (before[key] ?? 0));
      gain += Math.min(stats[key].room, delta) * stats[key].weight;
    }
    if (gain && (!best || gain / cost.stone > best.gain / best.stone)) {
      best = {
        id: spec.id,
        level: level + 1,
        gain,
        stone: cost.stone,
        essence: cost.essence,
      };
    }
  }
  return best;
}

// Class lenses follow the practice guide's melee / spell / mobile sword
// pairings. They are suggestions only. Beast.resonates is independent of
// class and checks any matching two pieces (any element for the fox).
const CLASS_FOCUS = {
  warrior: ['ward', 'reach'],
  mage: ['focus', 'regen'],
  ranger: ['haste', 'speed'],
};
const ELEMENT_KINDS = ['baihu', 'lu', 'gui', 'que', 'yuan'];

// availableBeast excludes eggs and both patrol slots, even before collection.
// Legacy StatSheet props may supply only the server's passive bonus.
export function activeStatBeast(hero) {
  if (hero.beast_out === undefined && hero.beasts === undefined)
    return record(hero.beast_mods) ? { mods: hero.beast_mods } : null;
  const id = amount(hero.beast_out);
  if (!id || limited(hero.beast_patrols, 2).some((p) => p?.beast_id === id))
    return null;
  // BeastSlots(MaxRoomLevel=14) = 4.
  const beast = limited(hero.beasts, 4).find((b) => b?.id === id);
  if (
    !beast ||
    (beast.hatch ?? 0) !== 0 ||
    !(beast.kind === 'hu' || ELEMENT_KINDS.includes(beast.kind))
  )
    return null;
  return {
    kind: beast.kind,
    resonance: beast.resonance,
    mods: hero.beast_mods ?? beast.mods,
  };
}

export function statEquipment(equip) {
  const counts = EQUIP_SET_RULES.map(() => 0);
  const items = [];
  const seen = new Set();
  const hasSlots = record(equip?.equipped);
  for (const slot of EQUIP_SLOTS) {
    const gear = equip?.equipped?.[slot];
    if (!record(gear) || (gear.slot != null && gear.slot !== slot)) continue;
    if (gear.id != null) {
      if (!amount(gear.id) || seen.has(gear.id)) continue;
      seen.add(gear.id);
    }
    if (!natural(gear.element) || gear.element >= counts.length) continue;
    items.push(gear);
    counts[gear.element]++;
  }
  let worn = items.length;
  const sets = [];
  for (const set of limited(equip?.sets, EQUIP_SLOTS.length)) {
    const count = set?.count ?? set?.pieces;
    const el = set?.element;
    if (
      !natural(el) ||
      el >= counts.length ||
      !natural(count) ||
      count < 2 ||
      count > EQUIP_SLOTS.length
    )
      continue;
    if (!hasSlots && count > counts[el]) {
      const extra = count - counts[el];
      if (worn + extra > EQUIP_SLOTS.length) continue;
      counts[el] = count;
      worn += extra;
    }
    if (
      [2, 4].includes(set.pieces) &&
      set.pieces <= counts[el] &&
      !sets.some((s) => s.element === el && s.pieces === set.pieces)
    )
      sets.push(set);
  }
  return { counts, worn, hasSlots, sets, items };
}

function synergy(hero, equipment, stats, beast) {
  const { counts, worn, hasSlots } = equipment;
  let resonance = null;
  if (beast?.kind) {
    const fox = beast.kind === 'hu';
    const element = fox ? -1 : ELEMENT_KINDS.indexOf(beast.kind);
    const pieces = fox ? Math.max(...counts) : counts[element];
    const active =
      pieces >= 2 ||
      (!hasSlots && (hero.beast_resonance ?? beast.resonance) === true);
    if (active || hasSlots) {
      resonance = { element, gap: active ? 0 : 2 - pieces };
    }
  }
  let focus = null;
  if (knownClass(hero.class)) {
    const [a, b] = CLASS_FOCUS[hero.class];
    const stat =
      stats[a].value / stats[a].cap <= stats[b].value / stats[b].cap ? a : b;
    if (stats[stat].room) {
      const matching = EQUIP_SET_RULES.findIndex(
        (rule, i) => rule.two[stat] && counts[i] < 2,
      );
      focus = { stat, element: hasSlots ? matching : -1 };
    }
  }
  return {
    counts,
    empty: hasSlots ? EQUIP_SLOTS.length - worn : 0,
    focus,
    resonance,
  };
}

export function statTrials(hero) {
  const limit = hero.realm === undefined ? MAX_STAT_REALM : amount(hero.realm);
  if (limit > MAX_STAT_REALM) return [];
  return limited(hero.tribulation?.trials, limit).filter(
    (trial) => record(trial) && (trial.seal == null || record(trial.seal)),
  );
}

export function deriveStatAdvisor(snapshot) {
  const hero = snapshot?.hero ? statAdvisorView(snapshot) : snapshot;
  if (
    !hero ||
    !(
      record(hero.sheet) ||
      record(hero.fight_mods) ||
      record(hero.equip_summary) ||
      record(hero.meridian_summary) ||
      record(hero.beast_bonds) ||
      amount(hero.strength) ||
      amount(hero.block) ||
      amount(hero.fight_max_hp) ||
      amount(hero.max_hp)
    )
  )
    return null;
  const realm =
    natural(hero.realm) && hero.realm <= MAX_STAT_REALM
      ? amount(hero.realm)
      : null;
  const equip = hero.equip_summary ?? hero.sheet?.equip;
  const meridian = hero.meridian_summary ?? hero.sheet?.meridian;
  const bond = hero.beast_bonds ?? hero.sheet?.beast_bond;
  const sources = {};
  const { training, splits } = cultivation(hero, sources);
  const upgraded = limited(hero.cards, MAX_CARDS).filter(
    (card) => card?.up === true,
  ).length;
  if (upgraded) addMods(sources, 'cards', { damage: upgraded });
  for (const relic of limited(
    hero.relic_bonuses,
    2 + (realm ?? MAX_STAT_REALM),
  )) {
    addMods(sources, 'relic', relic?.mods);
  }
  // equipSummary clamps individual gear, the gear and set subtotals, then
  // their sum. Only TotalMods competes with other sources for journey caps.
  const equipment = statEquipment(equip);
  const gearOverflow = {};
  if (equip) {
    const derived = {};
    for (const item of equipment.items) {
      addMods(
        derived,
        'gear',
        gearModsMap({
          base: item.base,
          enhance: item.enhance,
          enchant: item.enchant,
          affixes: limited(item.affixes, MAX_AFFIXES),
        }),
      );
    }
    equipment.counts.forEach((count, i) => {
      if (count >= 2) addMods(derived, 'set', EQUIP_SET_RULES[i].two);
      if (count === 4) addMods(derived, 'set', EQUIP_SET_RULES[i].four);
    });
    const gear = {};
    for (const stat of STATS) {
      const cap = GEAR_MOD_CAPS[stat];
      const pieces = amount(equip.gear_mods?.[stat] ?? derived.gear?.[stat]);
      const sets = amount(equip.set_mods?.[stat] ?? derived.set?.[stat]);
      const combined = Math.min(pieces, cap) + Math.min(sets, cap);
      const total = amount(equip.total_mods?.[stat] ?? combined);
      gear[stat] = Math.min(total, cap);
      if (gear[stat] === cap) {
        const raw = Math.max(pieces, derived.gear?.[stat] ?? 0) + sets;
        gearOverflow[stat] = bounded(Math.max(raw, total) - cap);
      }
    }
    addMods(sources, 'gear', gear);
  }
  addMods(sources, 'meridian', meridian?.mods);
  addMods(sources, 'bond', bond?.mods);
  const trials = statTrials(hero);
  const seals = trials.filter((trial) => trial?.seal).length;
  // tribulation.go: only unlocked realms contribute, including older trials.
  if (seals)
    addMods(sources, 'seals', {
      vigor: seals * SEAL_HP,
      damage: seals * SEAL_DAMAGE,
    });

  const beast = activeStatBeast(hero);
  const combat = combatStats(hero, {
    sources,
    splits,
    beastMods: beast?.mods,
    gearOverflow,
  });
  const { stats, breakdown } = combat;
  const shownHP = amount(hero.fight_max_hp);
  const baseHP = knownClass(hero.class)
    ? content.classes[hero.class].hp
    : Object.values(content.classes).find(
        (c) => c.hp + stats.vigor.value === shownHP,
      )?.hp;
  const hpCap = baseHP ? baseHP + stats.vigor.cap : null;
  const hp = baseHP
    ? baseHP + stats.vigor.value
    : shownHP <= MAX_FIGHT_HP
      ? shownHP
      : 0;
  if (shownHP && shownHP !== hp) combat.partial = true;
  const affinity = synergy(hero, equipment, stats, beast);
  const temper =
    hero.tempered ??
    statParts(hero.sheet, 'hp').find((p) => p.key === 'temper')?.n;
  if (natural(temper) && realm != null) {
    const cap = 10 * (realm + 1); // elixir.go TemperCap
    training.push({
      key: 'temper',
      value: Math.min(amount(temper), cap),
      cap,
      room: Math.max(0, cap - temper),
      overflow: Math.max(0, temper - cap),
    });
  }

  // Compare only systems with a concrete, unlocked next step. Missing or
  // finished systems must not become weak points just because they score 0.
  const capped = STATS.filter((key) => !stats[key].room);
  const full = capped.length === STATS.length;
  const actions = [];
  if (!full && affinity.empty) actions.push({ key: 'gear', n: affinity.empty });
  if (
    !full &&
    Array.isArray(hero.worn) &&
    Array.isArray(hero.relics) &&
    Math.min(amount(hero.relic_slots), 2 + (realm ?? MAX_STAT_REALM)) >
      hero.worn.length &&
    hero.relics.length > hero.worn.length
  ) {
    actions.push({ key: 'relic' });
  }
  const plan = bestMeridian(
    hero.meridianSpecs,
    meridian?.levels ?? hero.meridians,
    realm,
    stats,
  );
  if (plan) actions.push({ key: 'meridian', ...plan });
  const sealGain =
    Math.min(stats.vigor.room, SEAL_HP) +
    Math.min(stats.damage.room, SEAL_DAMAGE) * stats.damage.weight;
  if (realm != null && sealGain && trials.some((trial) => !trial.seal)) {
    actions.push({ key: 'seals', gain: sealGain });
  }
  const hpRoom = training.find((row) => row.key === 'hp')?.room ?? 0;
  const room = Math.min(stats.vigor.room, hpRoom);
  const temperGain = Math.min(
    room,
    training.find((row) => row.key === 'temper')?.room ?? 0,
  );
  if (temperGain) actions.push({ key: 'temper', n: temperGain });

  const points = new Map(breakdown.map((row) => [row.key, row.points]));
  const weak = actions
    .map(({ key }) => key)
    .sort((a, b) => (points.get(a) ?? 0) - (points.get(b) ?? 0))
    .slice(0, 2);
  const advice = [];
  if (full) advice.push({ key: 'full' });
  else {
    if (capped.length) advice.push({ key: 'cap', stats: capped });
    if (
      hero.bottleneck === true &&
      realm != null &&
      realm < MAX_STAT_REALM &&
      typeof hero.break_key === 'string' &&
      hero.break_key &&
      record(hero.keys)
    ) {
      advice.push({ key: amount(hero.keys[hero.break_key]) ? 'break' : 'key' });
    }
    // Empty slots first, then the best priced channel, seals and tempering.
    advice.push(...actions);
    if (
      room &&
      natural(hero.layer) &&
      hero.layer > 0 &&
      hero.layer < MAX_LAYER
    ) {
      advice.push({
        key: 'layer',
        n: Math.min(room, (MAX_LAYER - hero.layer) * 5),
      });
    }
  }
  if (!advice.length) advice.push({ key: 'practice' });
  return {
    ...combat,
    training,
    hp,
    hpCap,
    affinity,
    weak,
    advice: advice.slice(0, 3),
  };
}
