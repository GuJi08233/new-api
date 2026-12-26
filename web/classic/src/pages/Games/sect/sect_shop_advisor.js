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

import content from '../wendao/doufa/content.json';
import { RARES, TALISMANS } from './text';

// pkg/wendao/items.go and controller/game_shop.go. Only the server knows
// the configured price multiplier. Never substitute a catalogue base price.
const SHOP_STACK = 99;
export const SHOP_BATCH = 20;
const SHOP_IDS = [...TALISMANS, 'pill_heal', 'pill_qi', 'pill_break'];
// Compact snapshots without /status can still represent the six decimals
// displayed by formatCoins. Only use this scale for exact round trips.
const DISPLAY_SCALE = 1_000_000;

// pkg/wendao/treasure_shop.go, TreasureShopView. Prices are frozen per shelf.
const SLOTS = 4;
const REFRESH_LIMIT = 3;
const TREASURES = [
  'herb',
  'ore',
  'essence',
  ...RARES.map((id) => 'rare_' + id),
  'pill_qi',
  'pill_peiyuan',
  'pill_marrow',
  'break_chest',
];

// pkg/wendao/path.go, NpcSects. Only the current sect's quoted goods apply.
const COMMON_GOODS = ['pill_heal', 'pill_qi', 'pill_break', 'rare_zhuguo'];
const MERIT_GOODS = {
  tianjian: [
    ...COMMON_GOODS,
    'rare_lingzhi',
    'arm_flying_sword',
    'arm_spear',
    'arm_halberd',
    'skill_blades',
    'skill_frost_ring',
    'skill_shadow_step',
  ],
  jingang: [
    ...COMMON_GOODS,
    'pill_marrow',
    'arm_spear',
    'arm_thunder',
    'arm_bell',
    'skill_quake',
  ],
  taixu: [
    ...COMMON_GOODS,
    'pill_peiyuan',
    'arm_thunder',
    'arm_talisman',
    'arm_fan',
    'skill_nova',
    'skill_thunder_seal',
    'skill_meteor_fall',
  ],
  wanhua: [
    ...COMMON_GOODS,
    'rare_lingzhi',
    'rare_lotus',
    'arm_talisman',
    'arm_flying_sword',
    'arm_whip',
    'arm_fan',
    'skill_lotus_ward',
  ],
};
const SECTS = Object.keys(MERIT_GOODS);
const WEAPONS = new Set(Object.keys(content.weapons));
const SKILLS = new Set([
  ...Object.keys(content.skills),
  ...Object.values(content.classes).map((spec) => spec.skill.kind),
]);

const valid = (n) => Number.isSafeInteger(n) && n >= 0;
const positive = (n) => valid(n) && n > 0;
const stackLimit = (n) => (positive(n) && n <= SHOP_STACK ? n : SHOP_STACK);
const validRank = (rank) => valid(rank) && rank <= 3; // path.go RankElder
const record = (x) => x != null && typeof x === 'object' && !Array.isArray(x);
const bounded = (list, max) => (Array.isArray(list) ? list.slice(0, max) : []);

// model.GameCoins.MarshalJSON divides integer units with decimal.Div, rounded
// to 16 decimal places. Round once in decimal even for repeating fractions.
export function shopCoinText(units, scale) {
  const divisor = BigInt(scale);
  const whole = BigInt(units) / divisor;
  const remainder = BigInt(units) % divisor;
  if (!remainder) return String(whole);
  const fraction = (remainder * BigInt(1e16) + divisor / BigInt(2)) / divisor;
  return (
    String(whole) + '.' + String(fraction).padStart(16, '0').replace(/0+$/, '')
  );
}

function coinUnits(n, scale) {
  if (!Number.isFinite(n) || n < 0 || !positive(scale)) return null;
  const units = Math.round(n * scale);
  if (!valid(units)) return null;
  return units / scale === n || Number(shopCoinText(units, scale)) === n
    ? units
    : null;
}

// Shared with the original shop so damaged rows never reach GameShop.
export function shopItems(items) {
  const seen = new Set();
  return bounded(items, SHOP_IDS.length).filter((item) => {
    if (
      !SHOP_IDS.includes(item?.id) ||
      seen.has(item.id) ||
      !Number.isFinite(item.price) ||
      item.price > Number.MAX_SAFE_INTEGER ||
      item.price <= 0
    )
      return false;
    seen.add(item.id);
    return true;
  });
}

export function shopStock(stock, id) {
  if (!record(stock)) return null;
  const count = Object.hasOwn(stock, id) ? stock[id] : 0;
  return valid(count) ? count : null;
}

// Split the page and store wrappers into primitives and unchanged snapshots.
// No projection of passive income between settlements.
export function sectShopAdvisorView(input) {
  const { info, sect, hero, standing, book, balance } = input ?? {};
  // Match the phone inventory when the hero snapshot has already refreshed.
  const res = input?.res ?? sect?.res;
  const member = standing ?? hero;
  const path =
    !sect?.founded && member?.identity === 'disciple' ? member.path : null;
  return {
    founded: sect?.founded,
    items: sect?.items,
    pills: input?.pills ?? sect?.pills,
    // Cost.Stone and Path.{Rank,Merit} omit zero in Go.
    stone: record(res) && res.stone === undefined ? 0 : res?.stone,
    day: sect?.daily?.day,
    duelDay: book?.day,
    tideDay: hero?.tide?.day,
    enabled: info?.shop?.enabled,
    prices: info?.shop?.items,
    stack: stackLimit(info?.max_item_stack),
    balance: balance ?? info?.balance,
    quotaPerUnit: input?.quotaPerUnit,
    shelf: hero?.treasure_shop,
    inBattle: Boolean(hero?.battle),
    sects: path ? info?.path?.sects : undefined,
    membership: path?.sect,
    heroClass: path && hero?.class,
    rank: path?.rank,
    merit: path?.merit,
    weapons: path && book?.arms?.weapons,
    skills: path && book?.arms?.skills,
    heroWeapons: path && hero?.arms?.weapons,
    heroSkills: path && hero?.arms?.skills,
  };
}

// Each maximum is independent. The shared plan buys one of each in ascending
// price order (ties retain server order), spending the same balance only once.
function budget(kind, balance, rows) {
  let total = 0;
  let spend = 0;
  let planned = 0;
  let qiReserved = 0;
  rows.sort((a, b) => {
    const blockedA = Boolean(a.status || a.price === null);
    const blockedB = Boolean(b.status || b.price === null);
    return Number(blockedA) - Number(blockedB) || a.price - b.price;
  });
  for (const row of rows) {
    row.max = 0;
    row.gap = null;
    if (row.status) continue;
    if (row.price === null) {
      row.status = 'unknown';
      continue;
    }
    if (balance === null) {
      row.status = 'unknown';
    } else {
      row.gap = Math.max(0, row.price - balance);
      row.max = Math.min(row.limit, Math.floor(balance / row.price));
      row.status = row.max > 0 ? 'ready' : 'short';
    }
    // break_chest also delivers qi. Two individually valid lots may not fit together.
    if (row.qiRoom !== undefined) {
      if (
        qiReserved &&
        (row.qiRoom === null || row.count > row.qiRoom - qiReserved)
      ) {
        row.sharedLimit = true;
        continue;
      }
      qiReserved += row.count;
    }
    total += row.price;
    if (balance !== null && row.price <= balance - spend) {
      row.planned = true;
      spend += row.price;
      planned++;
    }
  }
  if (!valid(total)) total = null;
  return {
    kind,
    rows,
    balance,
    total,
    gap:
      total === null || balance === null ? null : Math.max(0, total - balance),
    spend,
    planned,
  };
}

function coinBudget(view) {
  const stack = stackLimit(view.stack);
  // model.GameCoinUnit uses the rounded site quota per unit. The quote
  // already includes the shop multiplier and truncation to whole units.
  const scale =
    view.quotaPerUnit === undefined
      ? DISPLAY_SCALE
      : Number.isFinite(view.quotaPerUnit)
        ? Math.round(view.quotaPerUnit)
        : null;
  const rows = shopItems(view.prices).map(({ id, price }) => {
    const pill = id.startsWith('pill_');
    const owned = pill
      ? shopStock(view.pills, id.slice(5))
      : shopStock(view.items, id);
    const limit = owned === null ? 0 : Math.max(0, stack - owned);
    let status;
    if (view.enabled !== true)
      status = view.enabled === false ? 'closed' : 'unknown';
    else if (!pill && view.founded !== true) status = 'locked';
    else if (owned === null) status = 'unknown';
    else if (!limit) status = 'full';
    return { id, price: coinUnits(price, scale), limit, owned, status };
  });
  return {
    ...budget('coin', coinUnits(view.balance, scale), rows),
    stack,
    scale,
  };
}

function validDay(day) {
  if (
    typeof day !== 'string' ||
    day.length !== 10 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day)
  )
    return false;
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(day);
}

function treasureBudget(view) {
  const { shelf, pills, day } = view;
  const stone = valid(view.stone) ? view.stone : null;
  // HeroApply checks the accounting day and quote version, never the device clock.
  const dated = validDay(shelf.day);
  const quoted =
    dated &&
    positive(shelf.version) &&
    [day, view.duelDay, view.tideDay].every(
      (value) =>
        value == null ||
        value === '' ||
        (validDay(value) && value <= shelf.day),
    );
  const rows = [];
  const seen = new Set();
  for (const [index, offer] of bounded(shelf.offers, SLOTS).entries()) {
    const id = offer?.item;
    if (!TREASURES.includes(id) || seen.has(id)) continue;
    seen.add(id);
    const { count, price_stone: price, bought } = offer;
    const row = {
      id,
      count: positive(count) ? count : null,
      price: positive(price) ? price : null,
      limit: 1,
    };
    const full = Array.isArray(shelf.full) ? shelf.full[index] : undefined;
    if (bought === true) row.status = 'sold';
    else if (!quoted || bought !== false || !row.count || !row.price)
      row.status = 'unknown';
    else if (view.inBattle) row.status = 'battle';
    else if (full === true) row.status = 'full';
    else if (id === 'break_chest' || id.startsWith('pill_')) {
      const keys = id === 'break_chest' ? ['break', 'qi'] : [id.slice(5)];
      for (const key of keys) {
        const stock = shopStock(pills, key);
        if (stock === null && (full !== false || record(pills)))
          row.status = 'unknown';
        if (stock !== null && stock > SHOP_STACK - count) row.status = 'full';
        if (key === 'qi')
          row.qiRoom = stock === null ? null : SHOP_STACK - stock;
      }
    }
    rows.push(row);
  }
  const left =
    quoted &&
    !view.inBattle &&
    shelf.refresh_limit === REFRESH_LIMIT &&
    valid(shelf.refreshes) &&
    shelf.refreshes <= REFRESH_LIMIT
      ? REFRESH_LIMIT - shelf.refreshes
      : null;
  const refresh =
    left && positive(shelf.refresh_stone) ? shelf.refresh_stone : null;
  return {
    ...budget('stone', stone, rows),
    day: dated ? shelf.day : null,
    left,
    refresh,
    refreshLimit: REFRESH_LIMIT,
    refreshGap: refresh && stone !== null ? Math.max(0, refresh - stone) : null,
    soldOut:
      rows.length === SLOTS && rows.every((row) => row.status === 'sold'),
  };
}

// arms.go ownedWeapons/ownedSkills always include the class defaults.
// A damaged list can prove ownership but cannot rule out missing unlocks.
function permanentArms(catalogue, starters, lists) {
  const owned = new Set(starters);
  let known = false;
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    let complete = list.length <= catalogue.size;
    for (const id of bounded(list, catalogue.size)) {
      if (catalogue.has(id)) owned.add(id);
      else complete = false;
    }
    if (complete) known = true;
  }
  return { owned, known };
}

// path.go Exchange increments consumables without the item shop's stack cap.
function meritBudget(view) {
  const catalogue = MERIT_GOODS[view.membership];
  const npc = bounded(view.sects, SECTS.length).find(
    (s) => s?.id === view.membership,
  );
  const rank = view.rank === undefined ? 0 : view.rank;
  const merit = view.merit === undefined ? 0 : view.merit;
  const starter =
    typeof view.heroClass === 'string' &&
    Object.hasOwn(content.classes, view.heroClass)
      ? content.classes[view.heroClass]
      : null;
  const weapons = permanentArms(WEAPONS, starter?.weapons, [
    view.weapons,
    view.heroWeapons,
  ]);
  const skills = permanentArms(SKILLS, starter ? [starter.skill.kind] : [], [
    view.skills,
    view.heroSkills,
  ]);
  const rows = [];
  const seen = new Set();
  for (const good of bounded(npc?.goods, catalogue.length)) {
    const id = good?.id;
    if (!catalogue.includes(id) || seen.has(id)) continue;
    seen.add(id);
    const weapon = id.startsWith('arm_');
    const once = weapon || id.startsWith('skill_');
    const price = positive(good.merit) ? good.merit : null;
    let status;
    if (!validRank(rank) || !validRank(good.rank)) status = 'unknown';
    else if (rank < good.rank) status = 'locked';
    else if (once) {
      const { owned, known } = weapon ? weapons : skills;
      const key = id.slice(weapon ? 4 : 6);
      if (owned.has(key)) status = 'owned';
      else if (!known) status = 'unknown';
    }
    rows.push({
      id,
      price,
      rank: good.rank,
      limit: once ? 1 : Number.MAX_SAFE_INTEGER,
      status,
    });
  }
  return budget('merit', valid(merit) ? merit : null, rows);
}

export function deriveSectShopAdvisor(view) {
  if (!view) return [];
  const groups = [];
  if (record(view.shelf)) groups.push(treasureBudget(view));
  if (SECTS.includes(view.membership)) groups.push(meritBudget(view));
  if (Array.isArray(view.prices)) groups.push(coinBudget(view));
  return groups;
}
