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

// pkg/wendao/sect_array.go: grandArrayCosts and grandArrayBonusesFor.
// A compact View can omit next_cost and only the selected stance has a bonus.
export const ARRAY_MIN_HALL = 3;
export const ARRAY_MAX_LEVEL = 5;
const COSTS = [
  null,
  { stone: 800, ore: 200, rep: 60 },
  { stone: 1800, ore: 450, rep: 120 },
  { stone: 3600, ore: 900, rep: 240 },
  { stone: 6800, ore: 1600, rep: 420, zhuguo: 2 },
  { stone: 12000, ore: 2800, rep: 700, lingzhi: 2 },
];

export { COSTS as ARRAY_COSTS };

export const ARRAY_STANCES = [
  { name: '庚金剑阵', per: { combat_pct: 5, mission_pct: 2 } },
  { name: '乙木生息阵', per: { herb_prod_pct: 6, garden_yield: 6 } },
  { name: '癸水聚灵阵', per: { cultivate_pct: 6 } },
  { name: '离火炼丹阵', per: { double_pill_pct: 3, alchemy_score: 3 } },
  { name: '戊土厚德阵', per: { stone_ore_pct: 6, outpost_pct: 4 } },
];

// content.go: MaxBuildingLevel, BuildingOrder. sect.go: Cap, MissionSlots.
const MAX_BUILDING = 10;
const MAX_BUILDINGS = 6;
const MAX_DISCIPLES = 2 + MAX_BUILDING;
const MAX_MISSIONS = 1 + Math.floor(MAX_BUILDING / 3);
const MAX_EXPEDITION_STAGE = 3; // expedition.go: ExpeditionMaxStage
const valid = (n) => Number.isSafeInteger(n) && n >= 0;
const positive = (n) => valid(n) && n > 0;
const isElement = (n) => valid(n) && n < ARRAY_STANCES.length;
const arrayLevel = (n) => (valid(n) ? Math.min(n, ARRAY_MAX_LEVEL) : 0);

// Cost omits zero fields. An absent inventory or malformed amount is unknown.
function stock(inventory, key) {
  if (!inventory || typeof inventory !== 'object' || Array.isArray(inventory))
    return null;
  if (!Object.hasOwn(inventory, key)) return 0;
  return valid(inventory[key]) ? inventory[key] : null;
}

// The compass can still act on compact server quotes. A complete quote
// must agree with this tier, and a preview alone can never enable an action.
function hasUpgradeQuote(array, level) {
  const quote = array?.next_cost;
  const expected = COSTS[level + 1];
  if (!expected || !quote || typeof quote !== 'object' || Array.isArray(quote))
    return false;
  if (array.level !== undefined && !valid(array.level)) return false;
  if (quote.herb !== undefined && quote.herb !== 0) return false;
  const amounts = [quote.stone, quote.ore, quote.rep];
  if (
    !amounts.some(positive) ||
    amounts.some((n) => n !== undefined && !valid(n))
  )
    return false;
  const fullPrice = amounts.every((n) => n !== undefined);
  if (
    fullPrice &&
    (quote.stone !== expected.stone ||
      quote.ore !== expected.ore ||
      quote.rep !== expected.rep)
  )
    return false;
  if (quote.rare == null || quote.rare === '') {
    if (fullPrice && (expected.zhuguo || expected.lingzhi)) return false;
    return quote.rare_n == null || quote.rare_n === 0;
  }
  return (
    (quote.rare === 'zhuguo' || quote.rare === 'lingzhi') &&
    positive(quote.rare_n) &&
    quote.rare_n === expected[quote.rare]
  );
}

// Keep only scalars and stored lists across the memo boundary. The compass
// owns the live cooldown. Never read disciples or project income here.
export function arrayAdvisorView(input) {
  const sect = input && Object.hasOwn(input, 'sect') ? input.sect : input;
  const array = sect?.grand_array;
  const buildings = Array.isArray(sect?.buildings) ? sect.buildings : [];
  let hall = null;
  let invalidHall = false;
  let field = 0;
  let alchemy = 0;
  let mine = 0;
  for (let i = 0; i < Math.min(buildings.length, MAX_BUILDINGS); i++) {
    const b = buildings[i];
    if (!valid(b?.level) || b.level > MAX_BUILDING) {
      if (b?.key === 'hall' && b.level != null) invalidHall = true;
      continue;
    }
    if (b.key === 'hall') hall = b.level;
    if (b.key === 'field') field = b.level;
    if (b.key === 'alchemy') alchemy = b.level;
    if (b.key === 'mine') mine = b.level;
  }
  const founded =
    (sect?.founded == null || sect.founded === true) && hall !== 0;
  const level = founded ? arrayLevel(array?.level) : 0;

  const quoted = hasUpgradeQuote(array, level);
  const stage = sect?.expedition?.active?.stage;
  return {
    hasSnapshot: founded && (hall !== null || valid(array?.level) || quoted),
    hall,
    field,
    mine,
    alchemy,
    level,
    element: isElement(array?.element) ? array.element : 0,
    unlocked:
      founded &&
      !invalidHall &&
      (array?.unlocked == null || array.unlocked === true) &&
      (hall === null ? array?.unlocked === true : hall >= ARRAY_MIN_HALL),
    quoted,
    disciples: sect?.disciples,
    missions: sect?.missions,
    expedition: positive(stage) && stage <= MAX_EXPEDITION_STAGE,
    fought: [
      sect?.stats?.tournaments,
      sect?.arena?.battles,
      sect?.stats?.missions,
    ].some(positive),
    stone: stock(sect?.res, 'stone'),
    ore: stock(sect?.res, 'ore'),
    rep: stock(sect?.res, 'rep'),
    zhuguo: stock(sect?.rare, 'zhuguo'),
    lingzhi: stock(sect?.rare, 'lingzhi'),
  };
}

// This is a planning preference, never a multiplier. GrandArrayBonuses has
// no disciple-element term. A mission uses the live bonus at claim (sect.go),
// and expeditionTeamStats uses combatPower at each stage (expedition.go).
function recommend(view, counts, training, costs) {
  const missions = Array.isArray(view.missions) ? view.missions : [];
  if (view.expedition) return { element: 0, reason: 'expedition' };
  for (let i = 0; i < Math.min(missions.length, MAX_MISSIONS); i++) {
    const id = missions[i]?.id;
    if (positive(id)) return { element: 0, reason: 'mission' };
  }
  if (
    view.level &&
    costs.some(
      ({ key, gap }) =>
        gap > 0 && (key === 'stone' || (key === 'ore' && positive(view.mine))),
    )
  )
    return { element: 4, reason: 'materials' };

  // Among useful activities, prefer the most represented root and avoid
  // spending a switch on a tie. Water is the general cultivation fallback.
  const candidates = [
    training > 0 && { element: 2, reason: 'training' },
    view.fought && { element: 0, reason: 'combat' },
    positive(view.field) && { element: 1, reason: 'field' },
    positive(view.alchemy) && { element: 3, reason: 'alchemy' },
    positive(view.hall) && { element: 4, reason: 'production' },
  ];
  let best = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const { element } = candidate;
    if (
      !best ||
      counts[element] > counts[best.element] ||
      (counts[element] === counts[best.element] &&
        view.level &&
        element === view.element)
    )
      best = candidate;
  }
  return best;
}

export function deriveArrayAdvisor(input) {
  const view =
    typeof input?.hasSnapshot === 'boolean' ? input : arrayAdvisorView(input);
  const level = view.hasSnapshot ? arrayLevel(view.level) : 0;
  const hall = valid(view.hall) && view.hall <= MAX_BUILDING ? view.hall : null;
  const unlocked =
    view.hasSnapshot &&
    view.unlocked === true &&
    (hall === null || hall >= ARRAY_MIN_HALL);
  const active = isElement(view.element) ? view.element : 0;
  const nextLevel = level < ARRAY_MAX_LEVEL ? level + 1 : null;
  const costs = Object.entries(COSTS[nextLevel] ?? {}).map(([key, need]) => {
    const have = valid(view[key]) ? view[key] : null;
    return {
      key,
      need,
      have,
      gap: have == null ? null : Math.max(0, need - have),
    };
  });
  const counts = ARRAY_STANCES.map(() => 0);
  const roster = Array.isArray(view.disciples) ? view.disciples : [];
  const ids = new Set();
  let training = 0;
  for (let i = 0; i < Math.min(roster.length, MAX_DISCIPLES); i++) {
    const d = roster[i];
    if (!isElement(d?.element)) continue;
    if (d.id != null) {
      if (!positive(d.id) || ids.has(d.id)) continue;
      ids.add(d.id);
    }
    counts[d.element]++;
    // View.Rate is zero at a bottleneck or while away.
    if (
      !d.mission &&
      !d.break_chance &&
      (d.rate == null || (Number.isFinite(d.rate) && d.rate > 0))
    )
      training++;
  }

  const stances = ARRAY_STANCES.map(({ name, per }, element) => ({
    name,
    element,
    active: level > 0 && element === active,
    effects: Object.entries(per).map(([key, perLevel]) => ({
      key,
      current: perLevel * level,
      next: nextLevel ? perLevel * nextLevel : null,
      delta: nextLevel ? perLevel : null,
    })),
  }));
  return {
    hasSnapshot: view.hasSnapshot,
    hall,
    unlocked,
    level,
    nextLevel,
    costs,
    counts,
    truncated: roster.length > MAX_DISCIPLES,
    stances,
    recommendation: view.hasSnapshot
      ? recommend(view, counts, training, costs)
      : null,
  };
}
