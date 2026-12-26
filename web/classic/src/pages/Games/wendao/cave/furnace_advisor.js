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

import { brewPreview, furnaceBaseScore } from './alchemy_codex';
import { MAX_ROOM } from './cave_advisor';
import {
  MAX_ELIXIR_STACK,
  furnaceRules,
  furnaceSlots,
  gradeOdds,
} from './text';

// pkg/wendao/elixir.go ElixirRecipes, Fires and content.go ExpNeed.
const RESOURCES = ['stone', 'herb', 'ore', 'rep'];
const RARES = { longhu: 'zhuguo', wudao: 'lingzhi', jiuzhuan: 'lotus' };
const REALM_EXP = [1, 4, 16, 70, 300, 1200, 4500];
const MAX_REALM = REALM_EXP.length - 1;
const MAX_LAYER = 9;
// content.go arrayCultivate and cave.go quietCultivate, expressed in sheet points.
const CULTIVATION_PCT_PER_LEVEL = 6;
const RATE_KEYS = [
  'base',
  'realm',
  'array',
  'quiet',
  'sect',
  'meridian',
  'meridian_resonance',
];
const valid = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;
const positive = (n) => valid(n) && n > 0;
const stock = (bag, key) => {
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return null;
  const n = bag[key] === undefined ? 0 : bag[key];
  return valid(n) ? n || 0 : null;
};

// Only stable rule tables, inventory values and relevant HeroView fields cross
// the memo boundary. Furnace already knows when the shared pill cooldown ends.
export function furnaceAdvisorView(input) {
  const { hero, res, rare, fire = 'steady', qiCooling } = input ?? {};
  const info = input?.info?.journey ?? input?.info;
  return {
    rules: input?.rules ?? info?.elixir,
    costs: info?.cave?.costs?.furnace,
    maxLevel: info?.cave?.max_level,
    level: hero?.cave?.furnace ?? 0,
    roomCap: hero?.room_cap,
    slots: hero?.furnace_slots,
    occupied:
      hero?.furnaces == null || Array.isArray(hero.furnaces)
        ? (hero?.furnaces?.length ?? 0)
        : null,
    base: valid(hero?.furnace_base_score)
      ? hero.furnace_base_score
      : hero?.alchemy_bonuses?.quality_score,
    mastery: hero?.mastery,
    elixirs: hero?.elixirs,
    tempered: hero?.tempered,
    temperCap: hero?.temper_cap,
    golden: hero?.golden,
    guard: hero?.buffs?.jingang?.left,
    tiger: hero?.buffs?.longhu?.left,
    realm: hero?.realm,
    layer: hero?.layer,
    exp: hero?.exp,
    bottleneck: hero?.bottleneck,
    rateParts: hero?.sheet?.rate,
    bond:
      hero?.sheet?.beast_bond?.summary?.cultivate_pct ??
      hero?.beast_bonds?.summary?.cultivate_pct,
    inBattle: Boolean(hero?.battle),
    qiCooling: Boolean(qiCooling),
    fire,
    stone: stock(res, 'stone'),
    herb: stock(res, 'herb'),
    ore: stock(res, 'ore'),
    rep: stock(res, 'rep'),
    zhuguo: stock(rare, 'zhuguo'),
    lingzhi: stock(rare, 'lingzhi'),
    lotus: stock(rare, 'lotus'),
  };
}

// Cost omits zero fields. Missing quotes and corrupt costs never imply free
// batches. A missing inventory is distinct from an empty inventory.
function materialsFor(view, cost, recipe) {
  if (!cost || typeof cost !== 'object' || Array.isArray(cost)) return [];
  const items = [];
  for (const key in cost) {
    if (!RESOURCES.includes(key) || !valid(cost[key])) return [];
    if (cost[key]) items.push({ key, need: cost[key] });
  }
  if (!items.length) return [];
  const rare = RARES[recipe?.id];
  if (rare || recipe?.rare || recipe?.rare_n) {
    if (!rare || rare !== recipe.rare || !positive(recipe.rare_n)) return [];
    items.push({ key: rare, need: recipe.rare_n, rare: true });
  }
  return items.map((item) => {
    const have = view[item.key];
    return {
      ...item,
      missing: valid(have) ? Math.max(0, item.need - have) : null,
      batches: valid(have) ? Math.floor((have || 0) / item.need) : null,
    };
  });
}

// hero.go CultivateRate uses the additive sheet parts and then the beast
// multiplier. HeroView.rate is IdleRateAt, which can be zero during travel
// or include meditation, tide and divination bonuses that pills do not get.
function insightRate(view) {
  const { rateParts } = view;
  if (!Array.isArray(rateParts) || rateParts.length > RATE_KEYS.length)
    return null;
  const parts = {};
  for (const part of rateParts) {
    if (
      !RATE_KEYS.includes(part?.key) ||
      !valid(part.n) ||
      Object.hasOwn(parts, part.key)
    )
      return null;
    parts[part.key] = part.n;
  }
  if (
    !parts.base ||
    !parts.realm ||
    parts.array == null ||
    parts.quiet == null ||
    !valid(view.bond ?? 0)
  )
    return null;
  // CultivateRate multiplies each building level before adding the other
  // percentages. Summing integer percentages first changes boundary results.
  let bonus = 0;
  for (const pct of [parts.array, parts.quiet]) {
    const levels = pct / CULTIVATION_PCT_PER_LEVEL;
    bonus += Number.isInteger(levels)
      ? (CULTIVATION_PCT_PER_LEVEL / 100) * levels
      : pct / 100;
  }
  bonus += (parts.sect ?? 0) / 100;
  bonus += (parts.meridian ?? 0) / 100;
  bonus += (parts.meridian_resonance ?? 0) / 100;
  const rate =
    parts.base * parts.realm * (1 + bonus) * (1 + (view.bond ?? 0) / 100);
  return rate <= Number.MAX_SAFE_INTEGER ? rate : null;
}

const expNeed = (realm, layer) =>
  Math.round(100 * REALM_EXP[realm] * (1 + 0.2 * (layer - 1)));

// travel.go expCapacity / hero.go addExp: carry excess into subsequent
// layers, stopping at the realm boundary, not the next layer.
function expCapacity({ realm, layer, exp, bottleneck }) {
  if (bottleneck) return 0;
  if (
    !valid(realm, MAX_REALM) ||
    !positive(layer) ||
    layer > MAX_LAYER ||
    !Number.isFinite(exp) ||
    exp < 0
  )
    return null;
  let room = -exp;
  for (let i = layer; i <= MAX_LAYER; i++) {
    room += expNeed(realm, i);
  }
  return Math.max(0, room);
}

// Replay addExp in low-to-high grade order. A gain just below the remaining
// capacity can still round to the cap when added to the current layer.
function storedInsightCovers({ realm, layer, exp }, bag, effect, rate) {
  for (let grade = 0; grade < 3; grade++) {
    const dose = effect[grade] * rate;
    for (let n = 0; n < bag[grade]; n++) {
      exp += dose;
      while (exp >= expNeed(realm, layer)) {
        if (layer === MAX_LAYER) return true;
        exp -= expNeed(realm, layer);
        layer++;
      }
    }
  }
  return false;
}

// collect rolls ONE grade for the whole batch. Apply takeElixir caps to
// each possible outcome before averaging, including the zero from an explosion.
// Combat doses are taken in succession, after the previous buff runs out.
function batchBenefit(view, recipe, odds, success) {
  const { id, effect, battles, yield: count } = recipe;
  const combat = id === 'jingang' || id === 'longhu';
  if (!Array.isArray(effect) || (combat && !Array.isArray(battles)))
    return null;
  const bag = view.elixirs?.[id];
  if (
    bag != null &&
    (!Array.isArray(bag) ||
      bag.length !== 3 ||
      ![0, 1, 2].every((i) => valid(bag[i], MAX_ELIXIR_STACK)))
  )
    return null;
  let remaining = null;
  let rate = 1;
  let unit = id;
  if (id === 'cuiti') {
    const cap =
      view.temperCap ??
      (valid(view.realm, MAX_REALM) ? 10 * (view.realm + 1) : null);
    if (!valid(cap) || !valid(view.tempered ?? 0)) return null;
    remaining = Math.max(0, cap - (view.tempered ?? 0));
  } else if (id === 'jiuzhuan') {
    const cap = view.rules.golden_max ?? 2;
    if (!valid(cap) || !valid(view.golden ?? 0)) return null;
    remaining = Math.max(0, cap - (view.golden ?? 0));
  } else if (id === 'wudao') {
    remaining = expCapacity(view);
    rate = remaining === 0 ? 0 : insightRate(view);
    if (remaining !== 0 && (remaining == null || rate == null)) {
      unit = 'hours';
      remaining = null;
      rate = 1;
    }
  }
  let total = 0;
  let stored = 0;
  for (let i = 0; i < 3; i++) {
    if (!positive(effect?.[i]) || (combat && !positive(battles?.[i])))
      return null;
    const dose = effect[i] * rate * (combat ? battles[i] : 1);
    const amount = count * dose;
    total += odds[i] * Math.min(amount, remaining ?? amount);
    if (bag && id !== 'wudao') stored += bag[i] * dose;
  }
  const gain = (total * success) / 10000;
  if (!Number.isFinite(gain) || gain > Number.MAX_SAFE_INTEGER) return null;
  // The forecast describes this batch alone. Existing pills only affect
  // whether another batch would serve a need in the current realm.
  return {
    gain,
    unit,
    remaining,
    covered:
      remaining > 0 &&
      (id === 'wudao' && bag
        ? storedInsightCovers(view, bag, effect, rate)
        : stored >= remaining),
  };
}

export function deriveFurnaceAdvisor(snapshot) {
  const view =
    snapshot?.hero || snapshot?.info
      ? furnaceAdvisorView(snapshot)
      : (snapshot ?? {});
  const { fire = 'steady' } = view;
  const rules = furnaceRules(view.rules);
  const level = valid(view.level, MAX_ROOM) ? view.level || 0 : 0;
  const max = positive(view.maxLevel)
    ? Math.min(view.maxLevel, MAX_ROOM)
    : MAX_ROOM;
  const realmCap = valid(view.realm, MAX_REALM) ? 2 * (view.realm + 1) : null;
  const cap = positive(view.roomCap) ? view.roomCap : realmCap;
  const slots = furnaceSlots(level, rules, view.slots);
  const free = valid(view.occupied) ? Math.max(0, slots - view.occupied) : 0;
  const upgrade =
    level < max
      ? {
          level: level + 1,
          realm: cap != null && level >= cap ? Math.floor(level / 2) : null,
          materials: materialsFor(view, view.costs?.[level]),
        }
      : null;
  const result = {
    level,
    free,
    upgrade,
    inBattle: Boolean(view.inBattle),
    recipes: [],
    recommended: null,
    next: null,
    fire: null,
    success: null,
  };
  const spec = rules.fires.find((item) => item.key === fire);
  if (
    !spec ||
    !valid(spec.explode ?? 0, 100) ||
    (fire === 'fierce' && spec.explode == null) ||
    !Number.isSafeInteger(spec.score) ||
    !positive(spec.time_pct) ||
    !valid(rules.mastery_score ?? 0) ||
    !valid(rules.mastery_max ?? 0)
  )
    return result;
  result.fire = fire;
  result.success = 100 - (spec.explode ?? 0);

  const roomScore = valid(rules.furnace_score) ? rules.furnace_score : 0;
  const base = furnaceBaseScore(
    {
      furnace_base_score: valid(view.base) ? view.base : undefined,
      cave: { furnace: level },
    },
    { furnace_score: roomScore },
  );
  const recipes = rules.recipes
    .filter((r) => positive(r.furnace) && r.furnace <= max)
    .sort((a, b) => a.furnace - b.furnace);
  const seen = new Set();
  for (const recipe of recipes) {
    const { id, furnace, yield: count } = recipe;
    const graded = recipe.graded ?? id !== 'jiuzhuan';
    if (seen.has(id) || !positive(count) || !positive(recipe.hours)) continue;
    if (typeof graded !== 'boolean') continue;
    const unlocked = furnace <= level;
    // Project only the minimum room increase for the next locked recipe.
    const extra = Math.max(0, furnace - level) * roomScore;
    const { score, seconds } = brewPreview(
      view,
      rules,
      recipe,
      spec,
      base + extra,
    );
    if (!positive(seconds) || !Number.isSafeInteger(score)) continue;
    if (
      graded &&
      (!positive(rules.grade_mid) ||
        !positive(rules.grade_high) ||
        rules.grade_high <= rules.grade_mid)
    )
      continue;
    const odds = graded ? gradeOdds(score, rules) : [0, 0, 100];
    const stokedHigh =
      graded && positive(rules.stoke_bonus)
        ? gradeOdds(score + rules.stoke_bonus, rules)[2]
        : null;
    const materials = materialsFor(view, recipe.cost, recipe);
    const maxBatches =
      materials.length && materials.every((item) => item.batches != null)
        ? Math.min(...materials.map((item) => item.batches))
        : null;
    const bag = view.elixirs?.[id];
    const stack = rules.max_stack ?? MAX_ELIXIR_STACK;
    const bagBlocked = odds.some(
      (p, i) =>
        p > 0 &&
        (!valid(stack) ||
          !valid(bag?.[i] ?? 0) ||
          stack - (bag?.[i] ?? 0) < count),
    );
    const row = {
      id,
      level: furnace,
      unlocked,
      materials,
      maxBatches,
      bagBlocked,
      available:
        unlocked && !view.inBattle ? Math.min(free, maxBatches ?? 0) : 0,
      score,
      odds,
      stokedHigh,
      seconds,
      expectedYield: (count * result.success) / 100,
      benefit: batchBenefit(view, recipe, odds, result.success),
      cooling: id === 'wudao' && Boolean(view.qiCooling),
      active:
        (id === 'jingang' && positive(view.guard)) ||
        (id === 'longhu' && positive(view.tiger)),
    };
    if (!unlocked) {
      result.next = row;
      break;
    }
    seen.add(id);
    result.recipes.push(row);
  }

  // Preference, not a conversion between HP, experience and combat stats.
  // Within a tier prefer the smallest strain on the limiting stock.
  const priority = (row) =>
    row.id === 'wudao' ? 0 : row.benefit.remaining != null ? 1 : 2;
  const choices = result.recipes.filter(
    (row) =>
      row.available &&
      row.benefit?.gain > 0 &&
      row.benefit.unit !== 'hours' &&
      !row.benefit.covered &&
      !row.cooling &&
      !row.active &&
      !row.bagBlocked,
  );
  choices.sort(
    (a, b) =>
      priority(a) - priority(b) ||
      b.maxBatches - a.maxBatches ||
      a.seconds - b.seconds,
  );
  result.recommended = choices[0]?.id ?? null;
  return result;
}
