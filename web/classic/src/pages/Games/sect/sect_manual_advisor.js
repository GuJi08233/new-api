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

// pkg/wendao/manual.go (ManualRulesOf, manualCosts, manualBonusesFor).
// The same validation is used by the read-only preview and the manual cards.
export const MANUAL_MIN_HALL = 4;
export const MANUAL_MAX_MANUALS = 3;
export const MANUAL_MAX_LEVEL = 5;
const MAX_NAME_RUNES = 10;
const MAX_BUILDING_LEVEL = 10; // pkg/wendao/content.go
const MAX_SCAN = 64; // Bound malformed lists even if every entry is invalid.

const DEFAULT_SCHOOLS = [
  { school: 'sword', primary_per: 4 },
  { school: 'alchemy', primary_per: 3, secondary_per: 2 },
  { school: 'body', primary_per: 3, secondary_per: 8 },
  { school: 'spirit', primary_per: 5 },
  { school: 'array', primary_per: 4 },
];
export const MANUAL_SCHOOLS = DEFAULT_SCHOOLS.map((rule) => rule.school);

const EFFECTS = {
  sword: ['combat_pct'],
  alchemy: ['double_pill_pct', 'alchemy_score'],
  body: ['mission_pct', 'injury_reduce_pct'],
  spirit: ['cultivate_pct'],
  array: ['prod_pct'],
};

const BONUS_KEYS = Object.values(EFFECTS).flat();

const DEFAULT_COSTS = [
  null,
  { stone: 600, ore: 200, rep: 80 },
  { stone: 1200, ore: 400, rep: 140 },
  { stone: 2400, ore: 800, rep: 240 },
  { stone: 4500, ore: 1400, rep: 380, rare: 'zhuguo', rare_n: 2 },
  { stone: 8000, ore: 2400, rep: 600, rare: 'lingzhi', rare_n: 2 },
];
const BASE_COST_KEYS = ['stone', 'ore', 'rep'];
const RARE_KEYS = DEFAULT_COSTS.filter((cost) => cost?.rare).map(
  (cost) => cost.rare,
);
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const validHall = (n) =>
  Number.isInteger(n) && n >= 0 && n <= MAX_BUILDING_LEVEL;
const limit = (n, max) => (positive(n) && n <= max ? n : max);
const isRecord = (obj) =>
  obj != null && typeof obj === 'object' && !Array.isArray(obj);

// A compact quote may omit fields. Never drop a required resource or accept
// a malformed quote as permission to submit an upgrade.
export function manualLevelCost(quote, target) {
  const base = DEFAULT_COSTS[target];
  if (!base) return null;
  if (quote == null) return { ...base };
  if (!isRecord(quote)) return null;
  const cost = { ...base };
  let quoted = false;
  for (const key of BASE_COST_KEYS) {
    const amount = quote[key];
    if (amount === undefined) continue;
    if (!positive(amount)) return null;
    cost[key] = amount;
    quoted = true;
  }
  const { herb, rare, rare_n } = quote;
  if (!quoted || (herb !== undefined && herb !== 0)) return null;
  if ((rare ?? '') !== '' || (rare_n ?? 0) !== 0) {
    if (!base.rare || rare !== base.rare || !positive(rare_n)) return null;
    cost.rare_n = rare_n;
  }
  return cost;
}

export function manualRulesFor(raw) {
  const maxLevel = limit(raw?.max_level, MANUAL_MAX_LEVEL);
  const schools = [];
  const entries = raw?.schools;
  if (Array.isArray(entries)) {
    for (const item of entries.slice(0, MAX_SCAN)) {
      const school = item?.school;
      const base = DEFAULT_SCHOOLS.find((rule) => rule.school === school);
      if (!base || schools.some((rule) => rule.school === base.school))
        continue;
      const rule = { ...base };
      for (const key of ['primary_per', 'secondary_per']) {
        const perLevel = item[key];
        if (positive(perLevel) && Number.isSafeInteger(perLevel * maxLevel))
          rule[key] = perLevel;
      }
      schools.push(rule);
      if (schools.length === DEFAULT_SCHOOLS.length) break;
    }
  }
  const minHall = raw?.min_hall;
  const upgradeCosts = raw?.upgrade_costs;
  return {
    minHall: validHall(minHall) && minHall > 0 ? minHall : MANUAL_MIN_HALL,
    maxManuals: limit(raw?.max_manuals, MANUAL_MAX_MANUALS),
    maxLevel,
    maxNameRunes: limit(raw?.max_name_runes, MAX_NAME_RUNES),
    authorCost: manualLevelCost(raw?.author_cost, 1),
    upgradeCosts: Array.isArray(upgradeCosts) ? upgradeCosts : [],
    schools: schools.length ? schools : DEFAULT_SCHOOLS,
  };
}

// ManualView has already been normalized by Go. The client cannot allocate
// replacement IDs or invent an expected_level for a stale or invalid record.
export function manualRecords(raw, rules) {
  const manuals = [];
  if (!Array.isArray(raw)) return manuals;
  for (let i = 0; i < Math.min(raw.length, MAX_SCAN); i++) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const { id, level: rank, school } = item;
    if (
      !positive(id) ||
      !positive(rank) ||
      !MANUAL_SCHOOLS.includes(school) ||
      manuals.some((m) => m.school === school || m.id === id)
    )
      continue;
    const { name, author } = item;
    const level = Math.min(rank, rules.maxLevel);
    // upgrade_costs[0] is the quote for level 2.
    const quote =
      level < rules.maxLevel
        ? (item.next_cost ?? rules.upgradeCosts[level - 1])
        : null;
    const cost = quote == null ? null : manualLevelCost(quote, level + 1);
    const rule = manualSchoolRule(school, rules);
    manuals.push({
      id,
      name:
        typeof name === 'string'
          ? Array.from(name.slice(0, MAX_NAME_RUNES * 2))
              .slice(0, MAX_NAME_RUNES)
              .join('')
          : '',
      author: typeof author === 'string' ? author : '',
      school,
      level,
      bonus: manualEffects(rule, level, item.bonus),
      next_cost: cost,
      invalidCost: quote != null && !cost,
    });
    if (manuals.length === rules.maxManuals) break;
  }
  return manuals;
}

export function manualSchoolRule(school, rules) {
  return (
    rules.schools.find((rule) => rule.school === school) ??
    DEFAULT_SCHOOLS.find((rule) => rule.school === school)
  );
}

export function manualEffects(rule, level, bonus) {
  const [primary, secondary] = EFFECTS[rule.school];
  const first = bonus?.[primary];
  const values = {
    [primary]: positive(first) ? first : rule.primary_per * level,
  };
  if (secondary) {
    const second = bonus?.[secondary];
    values[secondary] = positive(second) ? second : rule.secondary_per * level;
  }
  return values;
}

export function manualSnapshotBonuses(snapshot) {
  const bonuses = {};
  for (const key of BONUS_KEYS) {
    const value = snapshot?.[key];
    if (positive(value)) bonuses[key] = value;
  }
  return bonuses;
}

export function manualStock(inventory, key) {
  if (!isRecord(inventory)) return null;
  // Cost uses omitempty, and an empty rare inventory is an empty map.
  if (!Object.hasOwn(inventory, key)) return 0;
  const n = inventory[key];
  return Number.isSafeInteger(n) && n >= 0 ? Math.max(0, n) : null;
}

// All candidate purchases and multi-rank routes compare against the same
// balances. Read only the resources used by the manual rules and Sect.afford.
export function manualInventory({ res, rare }) {
  return {
    res: Object.fromEntries(
      [...BASE_COST_KEYS, 'herb'].map((key) => [key, manualStock(res, key)]),
    ),
    rare: Object.fromEntries(
      RARE_KEYS.map((key) => [key, manualStock(rare, key)]),
    ),
  };
}

// Sect.afford also compares the herb balance against the zero herb cost.
export function canPayManualCost(cost, { res, rare }) {
  return (
    Boolean(cost) &&
    manualStock(res, 'herb') != null &&
    BASE_COST_KEYS.every((key) => (manualStock(res, key) ?? 0) >= cost[key]) &&
    (!cost.rare || (manualStock(rare, cost.rare) ?? 0) >= cost.rare_n)
  );
}

// Only scalar values and stored snapshot references cross React.memo.
export function manualAdvisorView(input, manualRules) {
  const sect = input && Object.hasOwn(input, 'sect') ? input.sect : input;
  const buildings = sect?.buildings;
  const hall = Array.isArray(buildings)
    ? buildings.slice(0, MAX_SCAN).find((b) => b?.key === 'hall')?.level
    : sect?.hall;
  return {
    hasSnapshot:
      sect?.hasSnapshot !== false &&
      isRecord(sect) &&
      (sect.founded != null ||
        buildings != null ||
        sect.hall != null ||
        sect.manuals != null ||
        sect.manual_bonuses != null ||
        sect.res != null ||
        sect.rare != null),
    founded:
      sect?.founded === true ||
      (sect?.founded == null && validHall(hall) && hall > 0),
    hall: validHall(hall) ? hall : null,
    manuals: Array.isArray(sect?.manuals) ? sect.manuals : null,
    manual_bonuses: sect?.manual_bonuses,
    res: sect?.res,
    rare: sect?.rare,
    manualRules: manualRules ?? input?.manualRules,
  };
}

// A multi-rank route can require more than one kind of rare herb.
export function manualMaterials(totals, view) {
  return Object.entries(totals).map(([key, need]) => {
    const inventory = BASE_COST_KEYS.includes(key) ? view.res : view.rare;
    const have = manualStock(inventory, key);
    return {
      key,
      need,
      have,
      gap: have == null ? null : Math.max(0, need - have),
    };
  });
}

export function manualUpgradeCandidate(manual, view, rule) {
  const nextLevel = manual.level + 1;
  const cost = manual.next_cost ?? DEFAULT_COSTS[nextLevel];
  const { rare, rare_n, ...totals } = cost;
  if (rare) totals[rare] = rare_n;
  const costs = manualMaterials(totals, view);
  const nextBonus = manualEffects(rule, nextLevel);
  const gain = {};
  for (const [key, amount] of Object.entries(nextBonus)) {
    gain[key] = amount - manual.bonus[key];
  }
  const affordable = canPayManualCost(cost, view);
  return {
    id: manual.id,
    name: manual.name,
    school: manual.school,
    level: manual.level,
    nextLevel,
    nextBonus,
    gain: Object.values(gain).every(positive) ? gain : null,
    costs,
    affordable,
    ready: Boolean(manual.next_cost) && affordable,
    unknownStock:
      manualStock(view.res, 'herb') == null ||
      costs.some((entry) => entry.gap == null),
  };
}

export function deriveManualAdvisor(input) {
  const view = manualAdvisorView(input);
  const rules = manualRulesFor(view.manualRules);
  const { founded, hall } = view;
  const unlocked =
    view.hasSnapshot && founded && hall != null && hall >= rules.minHall;
  const manuals = unlocked ? manualRecords(view.manuals, rules) : [];
  const truncated =
    unlocked &&
    (view.manuals?.length > manuals.length ||
      manuals.some((m) => m.invalidCost));
  // A compact snapshot can carry aggregate bonuses without manual details.
  const hasDetails = view.manuals != null;
  const bonuses = unlocked ? manualSnapshotBonuses(view.manual_bonuses) : {};
  const recommendations = [];
  for (const manual of manuals) {
    // Schools are unique and their effect fields are disjoint.
    for (const [key, value] of Object.entries(manual.bonus)) {
      bonuses[key] ??= value;
    }
    if (manual.level < rules.maxLevel && !manual.invalidCost) {
      const rule = manualSchoolRule(manual.school, rules);
      recommendations.push(manualUpgradeCandidate(manual, view, rule));
    }
  }

  const progress = MANUAL_SCHOOLS.map((school) => {
    const manual = manuals.find((item) => item.school === school);
    const level = manual?.level ?? 0;
    return {
      school,
      level,
      max: rules.maxLevel,
      remaining: rules.maxLevel - level,
      bonus: manual?.bonus ?? {},
    };
  });
  // Display order only. Go defines no exchange rate between materials,
  // percentages and alchemy quality points.
  recommendations.sort(
    (a, b) =>
      Number(b.ready) - Number(a.ready) ||
      Number(b.affordable) - Number(a.affordable) ||
      Number(a.unknownStock) - Number(b.unknownStock) ||
      a.nextLevel - b.nextLevel ||
      MANUAL_SCHOOLS.indexOf(a.school) - MANUAL_SCHOOLS.indexOf(b.school),
  );
  recommendations.forEach((candidate, i) => {
    candidate.rank = i + 1;
  });
  return {
    hasSnapshot: view.hasSnapshot,
    hasDetails,
    founded,
    hall,
    unlocked,
    minHall: rules.minHall,
    maxManuals: rules.maxManuals,
    maxLevel: rules.maxLevel,
    manuals,
    manualCount: manuals.length,
    bonuses,
    progress,
    recommendations,
    recommendation: recommendations[0] ?? null,
    truncated,
    allMaxed: !truncated && manuals.length > 0 && recommendations.length === 0,
  };
}
