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

// Only select stable HeroView fields here. Rule parsing, inventory lookups and
// all simulations run inside the expanded panel.
export function beastAdvisorView(input) {
  const hero = input?.hero;
  const info = input?.info?.journey ?? input?.info;
  const tide = hero?.tide?.tide;
  return {
    rules: info?.beast,
    bondRules: info?.beast_bonds,
    beasts: hero?.beasts,
    beastOut: hero?.beast_out,
    dex: hero?.beast_dex,
    patrols: hero?.beast_patrols,
    inBattle: Boolean(hero?.battle),
    den: hero?.cave?.den,
    realm: hero?.realm,
    roomCap: hero?.room_cap,
    essence: hero?.essence,
    meridianFeedPct: hero?.meridian_resonance?.summary?.feed_exp_pct,
    meridianBeastPct: hero?.meridian_summary?.beast_pct,
    tidePct: tide?.effect_key === 'beast' ? tide.bonus_pct : 0,
    tideIndex: tide?.index,
    tideCycle: info?.tide?.cycle,
    equipSummary: hero?.equip_summary,
    equip: hero?.equip,
    gearBag: hero?.gear_bag,
    formation: hero?.beast_formation,
    stone: input?.res?.stone,
    herb: input?.res?.herb,
    ore: input?.res?.ore,
    rep: input?.res?.rep,
    qi: input?.pills?.qi,
    peiyuan: input?.pills?.peiyuan,
    marrow: input?.pills?.marrow,
    zhuguo: input?.rare?.zhuguo,
    lingzhi: input?.rare?.lingzhi,
    lotus: input?.rare?.lotus,
  };
}

export const deriveBeastAdvisorView = beastAdvisorView;

const EMPTY_ARRAY = Object.freeze([]);
const EMPTY_RECORD = Object.freeze({});
const ELEMENT_KINDS = Object.freeze(['baihu', 'lu', 'gui', 'que', 'yuan']);
export const BEAST_KINDS = Object.freeze([...ELEMENT_KINDS, 'hu']);
const RESOURCE_KEYS = Object.freeze(['stone', 'herb', 'ore', 'rep']);
const TALENT_MULT = Object.freeze([0, 0.6, 0.8, 1, 1.3, 1.7]);
const STAGE_MULT = Object.freeze([1, 1.25, 1.6]);
const MAX_POWER = 99;
const MAX_LEVEL = 30;
const DEFAULT_STAGE_LEVELS = Object.freeze([10, 20, 30]);
const AWAKEN_PCT = Object.freeze([0, 12, 25, 40]);
const DEFAULT_BOND_RULES = Object.freeze([
  {
    id: 'element_trio',
    required_kinds: ['baihu', 'lu', 'gui'],
    target: 3,
    bonus: { cultivate_pct: 2 },
  },
  {
    id: 'element_full',
    required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan'],
    target: 5,
    bonus: { cultivate_pct: 5 },
  },
  {
    id: 'fox_aura',
    required_kinds: ['hu'],
    target: 1,
    bonus: { travel_pct: 2 },
  },
  {
    id: 'sacred_chorus',
    required_kinds: [...BEAST_KINDS],
    target: 2,
    bonus: { travel_pct: 4 },
  },
  {
    id: 'awakened_echo',
    required_kinds: [...BEAST_KINDS],
    target: 1,
    bonus: { cultivate_pct: 3 },
  },
  {
    id: 'heart_companions',
    required_kinds: [...BEAST_KINDS],
    target: 3,
    bonus: { feed_exp_pct: 10 },
  },
]);
const FORMATION_MILESTONES = Object.freeze([3, 10, 25]);

// beast.go BeastBondSpecs are permanent battle bonuses. The six cultivation
// goals above are separate even where their ids coincide.
const BATTLE_BONDS = [
  { id: 'element_trio', target: 3, power_pct: 10, mods: { vigor: 15 } },
  {
    id: 'element_full',
    target: 5,
    power_pct: 20,
    mods: { damage: 8, regen: 10 },
  },
  { id: 'fox_aura', target: 1, power_pct: 10, mods: { focus: 6 } },
  {
    id: 'sage_chorus',
    target: 2,
    power_pct: 15,
    mods: { damage: 10, vigor: 30 },
  },
];
const MAX_FEEDS = 6;
const HEART_BOND = 80;
const RARES = ['zhuguo', 'lingzhi', 'lotus'];
const list = (value) => (Array.isArray(value) ? value : EMPTY_ARRAY);
const validInt = (v, min, max) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
const amount = (v) => (validInt(v, 0, Number.MAX_SAFE_INTEGER) ? v : 0);
const positive = (v, max) => (validInt(v, 1, max) ? v : 0);

function upgradeCost(rule, kind) {
  const awaken = kind === 'awaken';
  if (!RARES.includes(rule?.rare) || !amount(rule.rare_n)) return null;
  const source = awaken ? rule : rule.cost;
  if (!amount(source?.stone)) return null;
  const cost = { stone: source.stone, rare: { [rule.rare]: rule.rare_n } };
  if (awaken) {
    if (!amount(source.essence)) return null;
    cost.essence = source.essence;
  } else {
    if (!amount(source.herb)) return null;
    cost.herb = source.herb;
    if (kind === 'sacred' || source.ore != null) {
      if (!amount(source.ore)) return null;
      cost.ore = source.ore;
    }
  }
  return cost;
}

function cultivationRules(bonds) {
  return DEFAULT_BOND_RULES.map((rule) => {
    const spec = list(bonds?.bonds).find((item) => item?.id === rule.id);
    const [key] = Object.keys(rule.bonus);
    const bonus = positive(spec?.bonus?.[key], 100);
    return bonus ? { ...rule, bonus: { [key]: bonus } } : rule;
  });
}

function normalizeRules(view) {
  const rules = view.rules ?? EMPTY_RECORD;
  const bonds = view.bondRules;
  const levels = list(rules.stage_levels);
  const stageLevels =
    levels.length === 3 &&
    levels.every(
      (n, i) => validInt(n, 1, MAX_LEVEL) && (!i || n > levels[i - 1]),
    )
      ? levels
      : DEFAULT_STAGE_LEVELS;
  const expNeed = Array.from(
    { length: MAX_LEVEL + 1 },
    (_, level) =>
      positive(rules.exp_need?.[level], 10000) ||
      Math.round(40 * level * (1 + level / 10)),
  );
  // A corrupted catalog must never widen the six-deep search or supply a
  // cost-free action. Don't compact indexed evolution/awakening tables.
  const feeds = [];
  for (const key of ['herb', 'qi', 'peiyuan']) {
    const feed = list(rules.feeds).find((f) => f?.key === key);
    if (!positive(feed?.exp, 10000)) continue;
    if (key === 'herb') {
      if (feed.pill || !amount(feed.cost?.herb)) continue;
      feeds.push({
        key,
        exp: feed.exp,
        units: feed.cost.herb,
        cost: { herb: feed.cost.herb },
      });
    } else if (feed.pill === key) {
      feeds.push({
        key,
        exp: feed.exp,
        units: 1,
        cost: { pills: { [key]: 1 } },
      });
    }
  }
  const bondRules = cultivationRules(bonds);
  return {
    stageLevels,
    expNeed,
    feeds,
    bondRules,
    maxLevel: stageLevels[2],
    denLevelCap: positive(rules.den_level_cap, MAX_LEVEL) || 3,
    feedsPerDay: positive(rules.feeds_per_day, MAX_FEEDS) || MAX_FEEDS,
    bondPlay: positive(rules.bond_play, 100) || 5,
    maxBond: positive(rules.max_bond, 100) || 100,
    evolutions: [0, 1].map((i) =>
      upgradeCost(rules.evolutions?.[i], i === 1 ? 'sacred' : 'mature'),
    ),
    awakenCosts: [0, 1, 2].map((i) =>
      upgradeCost(rules.awaken_costs?.[i], 'awaken'),
    ),
    awakenPct: AWAKEN_PCT.map((n, i) =>
      i ? positive(rules.awaken_power_pct?.[i], 100) || n : 0,
    ),
    maxAptitude: positive(bonds?.max_aptitude, 5) || 5,
    refineCost:
      bonds?.refine_pill && bonds.refine_pill !== 'marrow'
        ? null
        : {
            pills: { marrow: 1 },
            essence: amount(bonds?.refine_essence) || 40,
          },
  };
}

function ownedBeasts(source, levels) {
  const seen = new Set();
  const beasts = [];
  for (const raw of list(source)) {
    if (!amount(raw?.id) || seen.has(raw.id)) continue;
    // Older views may only expose an egg id and hatch time.
    const {
      id,
      kind = '',
      stage = 0,
      level = 0,
      aptitude = 0,
      hatch = 0,
      awaken = 0,
    } = raw;
    if ((!hatch || kind !== '') && !BEAST_KINDS.includes(kind)) continue;
    if (
      !validInt(hatch, 0, Number.MAX_SAFE_INTEGER) ||
      !validInt(stage, 0, 2) ||
      !validInt(aptitude, hatch ? 0 : 1, 5) ||
      !validInt(awaken, 0, 3) ||
      (awaken && (stage !== 2 || hatch)) ||
      !validInt(level, hatch ? 0 : 1, levels[stage])
    )
      continue;
    seen.add(id);
    beasts.push({
      raw,
      id,
      kind,
      level,
      aptitude,
      stage,
      awaken,
      hatch,
      hatched: !hatch,
      bond: Math.min(amount(raw.bond), 100),
    });
  }
  return beasts;
}

function normalizeBeasts(view, rules) {
  return ownedBeasts(view.beasts, rules.stageLevels).map(
    ({ raw, ...beast }) => {
      const { id, stage, hatch, awaken, level } = beast;
      const stageCap = rules.stageLevels[stage];
      const denCap =
        view.den === undefined
          ? amount(raw.cap)
          : amount(view.den) * rules.denLevelCap;
      const cap = Math.min(
        stageCap,
        denCap,
        raw.cap === undefined ? stageCap : amount(raw.cap),
      );
      const patrol = list(view.patrols).find((p) => p?.beast_id === id);
      const fed = raw.fed_today ?? 0;
      const fedToday = validInt(fed, 0, rules.feedsPerDay)
        ? fed
        : rules.feedsPerDay;
      const awakenCost =
        stage === 2 && !hatch && awaken < 3
          ? raw.next_awaken_cost === undefined
            ? rules.awakenCosts[awaken]
            : upgradeCost(raw.next_awaken_cost, 'awaken')
          : null;
      return {
        ...beast,
        cap,
        stageCap,
        fedToday,
        awakenCost,
        exp:
          Number.isFinite(raw.exp) &&
          raw.exp >= 0 &&
          raw.exp < rules.expNeed[level]
            ? raw.exp
            : 0,
        bond: Math.min(amount(raw.bond), rules.maxBond),
        playedToday: raw.played_today === true,
        resonance: typeof raw.resonance === 'boolean' ? raw.resonance : null,
        patrolling: Boolean(patrol),
        available: !hatch && !patrol && !view.inBattle,
        patrol_bonus_pct: hatch
          ? 0
          : patrol
            ? Math.min(120, amount(patrol.bonus_pct))
            : Math.round((STAGE_MULT[stage] - 1) * 100) +
              rules.awakenPct[awaken] +
              Math.floor(Math.min(amount(raw.bond), rules.maxBond) / 5),
      };
    },
  );
}

function battleBonuses(beasts, history) {
  const dex = Object.create(null);
  for (const kind of BEAST_KINDS) {
    if (amount(history?.[kind])) dex[kind] = Math.min(3, history[kind]);
  }
  for (const b of beasts) {
    if (b.hatched) dex[b.kind] = Math.max(dex[b.kind] || 0, b.stage + 1);
  }
  const elements = ELEMENT_KINDS.filter((kind) => dex[kind]).length;
  const sages = Object.values(dex).filter((tier) => tier === 3).length;
  const mods = Object.create(null);
  const active_ids = [];
  let power_pct = 0;
  for (const spec of BATTLE_BONDS) {
    const progress =
      spec.id === 'sage_chorus'
        ? sages
        : spec.id === 'fox_aura'
          ? Number(Boolean(dex.hu))
          : elements;
    if (progress < spec.target) continue;
    active_ids.push(spec.id);
    power_pct += spec.power_pct;
    for (const [key, n] of Object.entries(spec.mods))
      mods[key] = (mods[key] || 0) + n;
  }
  return {
    dex,
    owned_count: Object.keys(dex).length,
    active_ids,
    power_pct,
    mods,
  };
}

export {
  BATTLE_BONDS as BEAST_BATTLE_BONDS,
  DEFAULT_BOND_RULES as BEAST_CULTIVATION_BONDS,
  DEFAULT_STAGE_LEVELS as BEAST_STAGE_LEVELS,
  battleBonuses as beastBattleBonuses,
  currentBonds as currentBeastBonds,
};

function powerAt(beast, rules, extraPct = 0) {
  if (!beast.hatched) return 0;
  const p =
    (1 + 0.3 * beast.level) *
    TALENT_MULT[beast.aptitude] *
    STAGE_MULT[beast.stage] *
    (1 + beast.bond / 500);
  const base = Math.max(1, Math.round(p));
  return Math.floor(
    (base * (100 + rules.awakenPct[beast.awaken] + extraPct) + 50) / 100,
  );
}

export function beastMods(kind, power) {
  const value = Math.min(power, MAX_POWER);
  if (!value) return {};
  switch (kind) {
    case 'baihu':
      return {
        damage: 2 + Math.floor(value / 4),
        haste: Math.min(4 + Math.floor(value / 3), 25),
      };
    case 'lu':
      return { vigor: value, regen: Math.min(8 + Math.floor(value / 2), 40) };
    case 'gui':
      return { vigor: value, ward: Math.min(1 + Math.floor(value / 25), 2) };
    case 'que':
      return {
        damage: 2 + Math.floor(value / 4),
        speed: Math.min(4 + Math.floor(value / 3), 20),
      };
    case 'yuan':
      return {
        damage: 2 + Math.floor(value / 5),
        reach: Math.min(6 + Math.floor(value / 2), 30),
        vigor: Math.floor(value / 2),
      };
    case 'hu':
      return {
        damage: 2 + Math.floor(value / 4),
        focus: Math.min(5 + Math.floor(value / 3), 25),
        regen: Math.min(6 + Math.floor(value / 3), 30),
      };
    default:
      return { damage: 2 + Math.floor(value / 4) };
  }
}

const diff = (next, current) => {
  const result = {};
  const keys = new Set([
    ...Object.keys(next || {}),
    ...Object.keys(current || {}),
  ]);
  for (const key of keys) {
    const value = amount(next?.[key]) - amount(current?.[key]);
    if (value > 0) result[key] = value;
  }
  return result;
};

function materialsFor(cost, view) {
  const items = [];
  for (const key of RESOURCE_KEYS) {
    const need = amount(cost?.[key]);
    if (!need) continue;
    const have = amount(view.stock[key]);
    items.push({ key, have, need, missing: Math.max(0, need - have) });
  }
  for (const [key, needValue] of Object.entries(cost?.pills || {})) {
    const need = amount(needValue);
    const have = amount(view.pills[key]);
    items.push({
      key: `pill:${key}`,
      pill: key,
      have,
      need,
      missing: Math.max(0, need - have),
    });
  }
  for (const [key, needValue] of Object.entries(cost?.rare || {})) {
    const need = amount(needValue);
    const have = amount(view.rare[key]);
    items.push({
      key: `rare:${key}`,
      rare: key,
      have,
      need,
      missing: Math.max(0, need - have),
    });
  }
  if (amount(cost?.essence)) {
    const need = amount(cost.essence);
    const have = amount(view.essence);
    items.push({
      key: 'essence',
      have,
      need,
      missing: Math.max(0, need - have),
    });
  }
  return {
    items,
    missing: items.filter((item) => item.missing > 0),
    ready: items.every((item) => item.missing === 0),
  };
}

// Old HeroViews without a bond summary still need the same live rules in
// BeastBondsPanel. No feed catalogs or action simulations are needed there.
export function fallbackBeastBonds(hero, info) {
  const beasts = ownedBeasts(hero?.beasts, DEFAULT_STAGE_LEVELS);
  return beastBondsView(beasts, hero?.beast_dex, info?.beast_bonds);
}

// The scroll can also receive a validated compact roster without growth stats.
export function beastBondsView(beasts, history, rules) {
  const bonds = currentBonds(beasts, cultivationRules(rules));
  const summary = Object.create(null);
  for (const bond of bonds) {
    if (!bond.unlocked) continue;
    for (const [key, value] of Object.entries(bond.bonus))
      summary[key] = (summary[key] || 0) + value;
  }
  return {
    bonds,
    summary,
    dex: battleBonuses(beasts, history).dex,
    current_owned_count: new Set(
      beasts.filter((b) => b.hatched).map((b) => b.kind),
    ).size,
    total_count: BEAST_KINDS.length,
  };
}

function currentBonds(beasts, rules = DEFAULT_BOND_RULES) {
  const hatched = beasts.filter((beast) => beast.hatched);
  const owned = new Set(hatched.map((beast) => beast.kind));
  return rules.map((rule) => {
    let progress = 0;
    if (rule.id === 'sacred_chorus')
      progress = hatched.filter((beast) => beast.stage >= 1).length;
    else if (rule.id === 'awakened_echo')
      progress = hatched.filter((beast) => beast.awaken >= 1).length;
    else if (rule.id === 'heart_companions')
      progress = hatched.filter((beast) => beast.bond >= HEART_BOND).length;
    else
      progress = rule.required_kinds.filter((kind) => owned.has(kind)).length;
    progress = Math.min(progress, rule.target);
    const missingKinds = ['element_trio', 'element_full', 'fox_aura'].includes(
      rule.id,
    )
      ? rule.required_kinds.filter((kind) => !owned.has(kind))
      : [];
    return {
      ...rule,
      progress,
      unlocked: progress >= rule.target,
      remaining: Math.max(0, rule.target - progress),
      missing_kinds: missingKinds,
    };
  });
}

function addCost(total, cost) {
  for (const key of [...RESOURCE_KEYS, 'essence']) {
    if (cost[key]) total[key] = (total[key] || 0) + cost[key];
  }
  for (const group of ['pills', 'rare']) {
    if (!cost[group]) continue;
    total[group] ??= {};
    for (const [key, n] of Object.entries(cost[group])) {
      total[group][key] = (total[group][key] || 0) + n;
    }
  }
}

function upgrade(cost, view) {
  const materials = materialsFor(cost, view);
  return { cost, materials, ready: materials.ready };
}

export function beastFeedExp(base, tide, pct) {
  const boosted = Math.floor((amount(base) * (100 + amount(tide)) + 50) / 100);
  return Math.floor((boosted * (100 + amount(pct)) + 50) / 100);
}

// feedBeast increments intimacy before testing heart_companions. A batch
// instead snapshots its bonus once, before the first feed.
export function singleFeedBondPct(hero, beast, info) {
  const summary = hero.beast_bonds?.summary?.feed_exp_pct;
  if (beast.bond !== HEART_BOND - 1 && Number.isSafeInteger(summary))
    return positive(summary, 100);
  const rule = cultivationRules(info.beast_bonds).find(
    (b) => b.id === 'heart_companions',
  );
  const count = ownedBeasts(hero.beasts, DEFAULT_STAGE_LEVELS).filter(
    (b) => b.hatched && b.bond + Number(b.id === beast.id) >= HEART_BOND,
  ).length;
  return count >= rule.target ? rule.bonus.feed_exp_pct : 0;
}

function feedBonus(beast, view, bond) {
  const others = view.hearts - Number(beast.bond >= HEART_BOND);
  return (
    view.meridianFeedPct +
    (others + Number(bond >= HEART_BOND) >= view.heartRule.target
      ? view.heartRule.bonus.feed_exp_pct
      : 0)
  );
}

function advanceLevel(level, exp, offered, cap, rules) {
  exp += offered;
  while (level < cap && exp >= rules.expNeed[level]) {
    exp -= rules.expNeed[level++];
  }
  if (level === cap)
    return { level, exp: 0, absorbed: Math.trunc(Math.max(0, offered - exp)) };
  return { level, exp, absorbed: offered };
}

function computeDailyChain(beast, view, rules) {
  const { level, exp, cap } = beast;
  const next =
    beast.hatched && level < cap
      ? {
          level: level + 1,
          need: rules.expNeed[level],
          exp,
          remaining_exp: rules.expNeed[level] - exp,
        }
      : null;
  const remaining =
    next && beast.available ? rules.feedsPerDay - beast.fedToday : 0;
  const feeds = remaining ? rules.feeds : EMPTY_ARRAY;
  const bonuses = Array.from({ length: remaining }, (_, i) =>
    feedBonus(beast, view, Math.min(rules.maxBond, beast.bond + i + 1)),
  );
  const options = feeds.map((feed) => {
    const materials = materialsFor(feed.cost, view);
    const gains = bonuses.map((bonus) =>
      beastFeedExp(feed.exp, view.tidePct, bonus),
    );
    const trial = advanceLevel(level, exp, gains[0], cap, rules);
    let need = next.remaining_exp;
    const last = gains.findIndex((gain) => {
      need -= gain;
      return need <= 0;
    });
    return {
      key: feed.key,
      pill: feed.key === 'herb' ? null : feed.key,
      exp: trial.absorbed,
      offered: gains[0],
      gains,
      batch_offered: beastFeedExp(
        feed.exp,
        view.tidePct,
        feedBonus(beast, view, beast.bond),
      ),
      cost: feed.cost,
      can_afford: materials.ready,
      missing: materials.missing,
      feeds_to_next: last < 0 ? null : last + 1,
    };
  });

  // Search at most 3^6 sequences. A feed later in the chain can receive a
  // larger bonus, so a descending sort by experience isn't sufficient.
  const stock = { herb: view.stock.herb, ...view.pills };
  const path = [];
  let bestLevel = level;
  let bestUnits = 0;
  let steps = [];
  function visit(current, experience, units) {
    if (current > bestLevel || (current === bestLevel && units < bestUnits)) {
      bestLevel = current;
      bestUnits = units;
      steps = path.slice();
    }
    if (
      path.length === remaining ||
      current >= cap ||
      (bestLevel === cap && units >= bestUnits)
    )
      return;
    for (const [i, feed] of feeds.entries()) {
      const key = feed.key;
      if (stock[key] < feed.units) continue;
      const gain = options[i].gains[path.length];
      const advanced = advanceLevel(current, experience, gain, cap, rules);
      stock[key] -= feed.units;
      path.push({
        key,
        level_before: current,
        level_after: advanced.level,
        exp: advanced.absorbed,
        cost: feed.cost,
      });
      visit(advanced.level, advanced.exp, units + feed.units);
      path.pop();
      stock[key] += feed.units;
    }
  }
  visit(level, exp, 0);
  const cost = {};
  for (const step of steps) addCost(cost, step.cost);
  return {
    remaining_today: remaining,
    options,
    levels: bestLevel - level,
    max_level: bestLevel,
    ready: bestLevel > level,
    steps,
    cost,
    materials: materialsFor(cost, view),
    next,
  };
}

// A forecast uses a separate single-feed allowance per beast and carries it
// across evolution. Only the current day gets today's tide bonus.
function stagePlan(beast, target, view, rules) {
  const cost = {};
  let { stage, level, exp, bond } = beast;
  let feeds = 0;
  let qiFinishes = 0;
  const qi = rules.feeds.find((feed) => feed.key === 'qi');
  const food = rules.feeds.reduce(
    (best, f) => (!best || f.exp * best.units > best.exp * f.units ? f : best),
    null,
  );
  while (stage < target) {
    const limit = rules.stageLevels[stage];
    const evolution = rules.evolutions[stage];
    if (!evolution || (level < limit && view.den * rules.denLevelCap < limit))
      return null;
    while (level < limit) {
      if (!food || feeds >= 1000) return null;
      const day = Math.floor((beast.fedToday + feeds) / rules.feedsPerDay);
      const tide = view.tideCycle[(view.tideIndex + day) % 6];
      const pct =
        day === 0
          ? view.tidePct
          : view.tideIndex >= 0 && tide?.effect_key === 'beast'
            ? positive(tide.bonus_pct, 100)
            : 0;
      bond = Math.min(rules.maxBond, bond + 1);
      const bonus = feedBonus(beast, view, bond);
      // Surplus at a stage cap is discarded. Record interchangeable
      // finishing pills, then allocate them once for the whole bond.
      if (
        food.key === 'peiyuan' &&
        qi &&
        qi.exp <= food.exp &&
        view.pills.qi &&
        advanceLevel(level, exp, beastFeedExp(qi.exp, pct, bonus), limit, rules)
          .level === limit
      ) {
        qiFinishes++;
      }
      const gain = beastFeedExp(food.exp, pct, bonus);
      ({ level, exp } = advanceLevel(level, exp, gain, limit, rules));
      addCost(cost, food.cost);
      feeds++;
    }
    addCost(cost, evolution);
    stage++;
  }
  if (target === 2) {
    const awakenCost =
      beast.stage === 2 ? beast.awakenCost : rules.awakenCosts[0];
    if (!awakenCost) return null;
    addCost(cost, awakenCost);
  }
  const units =
    [...RESOURCE_KEYS, 'essence'].reduce(
      (sum, key) => sum + (cost[key] || 0),
      0,
    ) +
    Object.values(cost.pills || {}).reduce((sum, n) => sum + n, 0) +
    Object.values(cost.rare || {}).reduce((sum, n) => sum + n, 0);
  return {
    id: beast.id,
    cost,
    units,
    qiFinishes,
    days: feeds ? Math.ceil((beast.fedToday + feeds) / rules.feedsPerDay) : 0,
  };
}

function bondPlan(bond, beasts, view, rules) {
  if (bond.unlocked) return null;
  const available = beasts.filter((b) => b.available);
  if (bond.id === 'heart_companions') {
    const candidates = available
      .filter((b) => b.bond < HEART_BOND)
      .map((b) => ({
        id: b.id,
        days:
          Math.ceil((HEART_BOND - b.bond) / rules.bondPlay) +
          Number(b.playedToday),
      }))
      .sort((a, b) => a.days - b.days || a.id - b.id)
      .slice(0, bond.remaining);
    if (candidates.length < bond.remaining) return { unavailable: true };
    return {
      beasts: candidates.map((b) => b.id),
      days: candidates.map((b) => b.days),
    };
  }
  if (!['sacred_chorus', 'awakened_echo'].includes(bond.id)) return null;
  const target = bond.id === 'sacred_chorus' ? 1 : 2;
  const candidates = available.filter((b) =>
    target === 1 ? b.stage < 1 : !b.awaken,
  );
  if (candidates.length < bond.remaining)
    return {
      unavailable: true,
      missing_beasts: bond.remaining - candidates.length,
    };
  const selected = candidates
    .map((b) => stagePlan(b, target, view, rules))
    .filter(Boolean)
    .sort((a, b) => a.units - b.units || a.days - b.days || a.id - b.id)
    .slice(0, bond.remaining);
  if (selected.length < bond.remaining) {
    const den = Math.ceil(rules.stageLevels[target - 1] / rules.denLevelCap);
    return {
      unavailable: true,
      required_den: view.den < den && den <= 14 ? den : null,
      required_realm: Math.max(0, Math.ceil(den / 2) - 1),
    };
  }
  const cost = {};
  let qiLeft = view.pills.qi;
  for (const choice of selected) {
    addCost(cost, choice.cost);
    const replace = Math.min(qiLeft, choice.qiFinishes);
    if (!replace) continue;
    qiLeft -= replace;
    cost.pills.qi = (cost.pills.qi || 0) + replace;
    cost.pills.peiyuan -= replace;
    if (!cost.pills.peiyuan) delete cost.pills.peiyuan;
  }
  const days = Math.max(...selected.map((c) => c.days));
  const materials = materialsFor(cost, view);
  return {
    target_stage: target,
    beasts: selected.map((c) => c.id),
    cost,
    total_cost: cost,
    minimum_cost: cost,
    materials,
    feeding_days: days,
    ready: days <= 1 && materials.ready,
  };
}

function activeSetCounts(input) {
  const counts = Array(5).fill(0);
  const seen = new Set();
  for (const slot of ['weapon_charm', 'robe', 'pendant', 'boots']) {
    const id = amount(input.equip?.[slot]);
    const gear =
      input.equipSummary?.equipped?.[slot] ??
      (id && list(input.gearBag).find((g) => g?.id === id));
    if (
      !amount(gear?.id) ||
      seen.has(gear.id) ||
      (gear.slot && gear.slot !== slot) ||
      !validInt(gear.element, 0, 4)
    )
      continue;
    seen.add(gear.id);
    counts[gear.element]++;
  }
  // Two- and four-piece entries describe the same equipment. They never
  // stack counts, and other elements may still have one piece equipped.
  for (const set of list(input.equipSummary?.sets)) {
    if (!validInt(set?.element, 0, 4)) continue;
    counts[set.element] = Math.max(
      counts[set.element],
      positive(set.count ?? set.pieces, 4),
    );
  }
  return counts;
}

function resonanceFor(beasts, input) {
  const counts = activeSetCounts(input);
  const activeElements = counts.flatMap((n, i) => (n >= 2 ? [i] : []));
  const out = beasts.find(
    (b) => b.hatched && !b.patrolling && b.id === input.beastOut,
  );
  const matching = (b) =>
    b.kind === 'hu'
      ? Math.max(...counts)
      : counts[ELEMENT_KINDS.indexOf(b.kind)];
  const matches = (b) => b.resonance ?? matching(b) >= 2;
  const active = Boolean(out && matches(out));
  const alternatives = beasts
    .filter((b) => b.available && b !== out && matches(b))
    .sort((a, b) => b.power - a.power || a.id - b.id)
    .map(({ id, kind, power }) => ({ id, kind, power }));
  const count = out ? matching(out) : 0;
  return {
    active,
    beast_id: out?.id || 0,
    kind: out?.kind || '',
    element: out && out.kind !== 'hu' ? ELEMENT_KINDS.indexOf(out.kind) : null,
    active_elements: activeElements,
    matching_count: count,
    missing_pieces: active || !out ? 0 : Math.max(0, 2 - count),
    alternatives,
    can_switch: !active && alternatives.length > 0,
  };
}
function formationFor(input) {
  const milestones = list(input.formation?.milestones).map((item) =>
    amount(item?.at),
  );
  const thresholds =
    milestones.length === 3 &&
    milestones.every((n, i) => n > 0 && (!i || n > milestones[i - 1]))
      ? milestones
      : FORMATION_MILESTONES;
  const count = amount(input.formation?.count);
  const target = thresholds.find((milestone) => milestone > count) || null;
  return {
    available:
      Number.isSafeInteger(input.formation?.count) &&
      input.formation.count >= 0,
    count,
    milestones: [...thresholds],
    next: target,
    remaining: target ? target - count : 0,
    complete: !target,
  };
}

function recommendationRows(rows, bonds, resonance) {
  const recommendations = [];
  const immediate = rows
    .filter((row) => row.hatched && row.feed.ready)
    .sort(
      (a, b) => b.power_gain_per_level - a.power_gain_per_level || a.id - b.id,
    )[0];
  if (immediate)
    recommendations.push({
      type: 'immediate',
      beast_id: immediate.id,
      kind: immediate.kind,
      levels: immediate.feed.levels,
      gain: immediate.next_gain,
    });
  const nextBond = bonds
    .filter((bond) => !bond.unlocked && !bond.plan?.unavailable)
    .sort((a, b) => a.remaining - b.remaining || a.id.localeCompare(b.id))[0];
  if (nextBond)
    recommendations.push({
      type: 'bond',
      bond_id: nextBond.id,
      remaining: nextBond.remaining,
      missing_kinds: nextBond.missing_kinds,
      plan: nextBond.plan || null,
    });
  if (!resonance.active && (resonance.can_switch || resonance.missing_pieces)) {
    recommendations.push({
      type: 'resonance',
      beast_id: resonance.beast_id,
      can_switch: resonance.can_switch,
      missing_pieces: resonance.missing_pieces,
      alternative:
        resonance.alternatives.find(
          (beast) => beast.id !== resonance.beast_id,
        ) || null,
    });
  }
  return recommendations.slice(0, 3);
}

export function deriveBeastAdvisor(input) {
  const source =
    input?.hero || input?.info
      ? beastAdvisorView(input)
      : (input ?? EMPTY_RECORD);
  const rules = normalizeRules(source);
  const beasts = normalizeBeasts(source, rules);
  const hatched = beasts.filter((b) => b.hatched);
  const battle = battleBonuses(beasts, source.dex);
  const view = {
    stock: Object.fromEntries(
      RESOURCE_KEYS.map((key) => [key, amount(source[key])]),
    ),
    essence: amount(source.essence),
    pills: {
      qi: amount(source.qi),
      peiyuan: amount(source.peiyuan),
      marrow: amount(source.marrow),
    },
    rare: Object.fromEntries(RARES.map((key) => [key, amount(source[key])])),
    den: Math.min(amount(source.den), 14),
    meridianFeedPct: positive(source.meridianFeedPct, 100),
    tidePct: positive(source.tidePct, 100),
    tideIndex: validInt(source.tideIndex, 0, 5) ? source.tideIndex : -1,
    tideCycle: list(source.tideCycle),
    hearts: hatched.filter((b) => b.bond >= HEART_BOND).length,
    heartRule: rules.bondRules.find((rule) => rule.id === 'heart_companions'),
  };
  const roomCap =
    positive(source.roomCap, 14) ||
    Math.min(14, 2 * (amount(source.realm) + 1));
  const rows = beasts.map((beast) => {
    const power = powerAt(beast, rules);
    const mods = beastMods(beast.kind, power);
    const feed = computeDailyChain(beast, view, rules);
    let nextGain = null;
    if (feed.next) {
      const nextPower = powerAt({ ...beast, level: beast.level + 1 }, rules);
      nextGain = {
        power: nextPower - power,
        mods: diff(beastMods(beast.kind, nextPower), mods),
      };
    }
    const evolutionCost = rules.evolutions[beast.stage];
    const evolution =
      beast.available && beast.level >= beast.stageCap && evolutionCost
        ? {
            ...upgrade(evolutionCost, view),
            target_stage: beast.stage + 1,
            level: beast.stageCap,
          }
        : null;
    const awakenPlan =
      beast.available && beast.awakenCost
        ? { ...upgrade(beast.awakenCost, view), level: beast.awaken + 1 }
        : null;
    const refine =
      beast.available && rules.refineCost && beast.aptitude < rules.maxAptitude
        ? {
            ...upgrade(rules.refineCost, view),
            aptitude: beast.aptitude + 1,
            power: powerAt({ ...beast, aptitude: beast.aptitude + 1 }, rules),
          }
        : null;
    const denCapped =
      beast.hatched && beast.level >= beast.cap && beast.cap < beast.stageCap;
    const nextDen = Math.min(
      14,
      Math.ceil((beast.level + 1) / rules.denLevelCap),
    );
    return {
      ...beast,
      power,
      mods,
      next_gain: nextGain,
      power_gain_per_level: nextGain?.power || 0,
      next_level: feed.next
        ? { ...feed.next, cost_options: feed.options }
        : null,
      chain_levels: feed.levels,
      shortage: feed.materials.missing,
      feed,
      evolution,
      awaken_plan: awakenPlan,
      refine,
      stage_capped: beast.level >= beast.stageCap,
      den_capped: denCapped,
      required_den: denCapped ? nextDen : null,
      required_realm:
        denCapped && nextDen > roomCap ? Math.ceil(nextDen / 2) - 1 : null,
      maxed: beast.hatched && beast.level >= rules.maxLevel,
    };
  });
  const bonds = currentBonds(beasts, rules.bondRules).map((bond) => ({
    ...bond,
    plan: bondPlan(bond, beasts, view, rules),
  }));
  const resonance = resonanceFor(rows, source);
  const out = rows.find((b) => b.id === resonance.beast_id);
  const assist = out
    ? {
        id: out.id,
        kind: out.kind,
        power: Math.min(
          200,
          powerAt(
            out,
            rules,
            battle.power_pct + positive(source.meridianBeastPct, 100),
          ),
        ),
        skill_cd: 300 - out.stage * 30 - (resonance.active ? 30 : 0),
        resonance: resonance.active,
      }
    : null;
  return {
    rows,
    beasts: rows,
    bonds,
    battle,
    assist,
    resonance,
    nextBond: bonds.find((bond) => !bond.unlocked) || null,
    formation: formationFor(source),
    recommendations:
      !hatched.length || source.inBattle
        ? []
        : recommendationRows(rows, bonds, resonance),
    stock: view.stock,
    essence: view.essence,
    empty: !hatched.length,
    allMaxed:
      hatched.length > 0 && rows.filter((b) => b.hatched).every((b) => b.maxed),
  };
}
