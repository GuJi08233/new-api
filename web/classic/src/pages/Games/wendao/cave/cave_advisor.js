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

// pkg/wendao/cave.go (RoomOrder, RoomCap, BasinRulesOf), content.go (MaxRealm).
const ROOMS = ['quiet', 'spring', 'furnace', 'forge', 'den'];
export const MAX_ROOM = 14;
const MAX_REALM = 6;
const UNLOCK = 4;
const MIN_SECONDS = 600;
const CAP_SECONDS = 24 * 3600;
const BASIN_RESOURCES = ['stone', 'herb', 'ore', 'essence'];

// sanctum.go CaveThemeSpecs. Shared with the scenery picker for older snapshots.
export const DEFAULT_CAVE_THEMES = [
  { key: 'qinglan', min_realm: 0, cost: {}, default: true },
  { key: 'chixia', min_realm: 1, cost: { stone: 300, herb: 150 } },
  { key: 'beiming', min_realm: 2, cost: { stone: 500, ore: 250 } },
  { key: 'wanyao', min_realm: 3, cost: { stone: 700, herb: 350 } },
  { key: 'guixu', min_realm: 4, cost: { stone: 1000 }, essence: 50 },
];

const natural = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const positive = (n, fallback) =>
  Number.isSafeInteger(n) && n > 0 ? n : fallback;
const list = (value) => (Array.isArray(value) ? value : []);
const roomCap = (realm) => Math.min(MAX_ROOM, 2 * (realm + 1));

// Select only snapshot fields. No ticking time, callbacks or inventory wrappers.
export function caveAdvisorView(input) {
  const hero = input?.hero;
  const info = input?.info?.journey ?? input?.info;
  const key = hero?.break_key;
  return {
    rules: info?.cave,
    basinRules: info?.basin,
    themeRules: info?.cave_themes,
    elixir: info?.elixir,
    beast: info?.beast,
    refineLevels: info?.refine?.steps?.length,
    enchantLevel: info?.equip?.enchant_min_forge,
    levels: hero?.cave,
    realm: hero?.realm,
    roomCap: hero?.room_cap,
    inBattle: Boolean(hero?.battle),
    bottleneck: hero?.bottleneck,
    hasKey:
      typeof key === 'string' && key ? natural(hero?.keys?.[key]) > 0 : null,
    basin: hero?.basin,
    resonance:
      hero?.meridian_resonance?.summary?.basin_pct ??
      hero?.sheet?.meridian_resonance?.summary?.basin_pct,
    themes: hero?.cave_themes,
    sanctum: hero?.cave_sanctum,
    incense: hero?.incense,
    charges: hero?.spirit_tree?.charges,
    dewClaimed: (hero?.spirit_tree_dew ?? hero?.spirit_tree?.dew)
      ?.claimed_today,
    fortuneLeft: hero?.fortune_tree?.remaining,
    stone: input?.res?.stone,
    herb: input?.res?.herb,
    ore: input?.res?.ore,
    essence: hero?.essence,
  };
}

// Cost omits zero fields. Never turn a missing or corrupt quote into a free upgrade.
function quote(cost, stock, essence = 0) {
  if (!cost || typeof cost !== 'object' || Array.isArray(cost)) return null;
  const required = {};
  const missing = {};
  let total = 0;
  for (const key of BASIN_RESOURCES) {
    const n = key === 'essence' ? essence : cost[key];
    if (n === undefined || n === 0) continue;
    if (natural(n) !== n) return null;
    required[key] = n;
    total += n;
    const gap = n - natural(stock[key]);
    if (gap > 0) missing[key] = gap;
  }
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  return { required, missing, total, affordable: !Object.keys(missing).length };
}

// A discrete unlock is a new activity, recipe or slot. Other upgrades give
// the same basin increment, so fewer units spent means more output per unit.
function roomBenefit(view, key, next) {
  switch (key) {
    case 'quiet':
      return { quiet: natural(view.rules?.quiet_pct) || 6 };
    case 'spring':
      return { hp: natural(view.rules?.spring_hp) || 3 };
    case 'furnace': {
      const slots = list(view.elixir?.slots);
      const recipes = list(view.elixir?.recipes).filter(
        (r) => r?.furnace === next,
      ).length;
      return {
        recipes,
        slots: Math.max(0, natural(slots[next]) - natural(slots[next - 1])),
        quality: natural(view.elixir?.furnace_score) || 4, // elixir.go
      };
    }
    case 'forge':
      return {
        forge: next === 1,
        enchant: next === (natural(view.enchantLevel) || 2), // equip.go
        refine: next <= (natural(view.refineLevels) || 10) ? next : 0, // forge.go
      };
    case 'den': {
      const slots = list(view.beast?.slots);
      const cap = natural(list(view.beast?.stage_levels).at(-1)) || 30;
      const step = natural(view.beast?.den_level_cap) || 3; // beast.go
      return {
        pens: Math.max(0, natural(slots[next]) - natural(slots[next - 1])),
        beastCap: (next - 1) * step < cap ? Math.min(cap, next * step) : 0,
      };
    }
  }
}

// cave.go BasinRates: truncate the essence base first, add the two bonuses,
// then round each hourly rate once. Never apply +3% to an already rounded rate.
function basinRates(levels, realm, bonus, unlock) {
  if (levels < unlock) return { stone: 0, herb: 0, ore: 0, essence: 0 };
  const rate = (base) => Math.floor((base * (100 + bonus) + 50) / 100);
  return {
    stone: rate(12 + levels * 4 + realm * 14),
    herb: rate(6 + levels * 2 + realm * 7),
    ore: rate(6 + levels * 2 + realm * 6),
    essence: rate(6 + Math.floor(levels / 6) + realm * 2),
  };
}

function basinForecast(view, total, realm, bonus, nextBonus, maxTotal) {
  const snapshot = view.basin;
  const unlock = Math.min(
    MAX_ROOM * ROOMS.length,
    positive(
      snapshot?.need_levels,
      positive(view.basinRules?.unlock_levels, UNLOCK),
    ),
  );
  const cap = Math.min(
    CAP_SECONDS,
    positive(
      snapshot?.cap_seconds,
      positive(view.basinRules?.cap_seconds, CAP_SECONDS),
    ),
  );
  const min = Math.min(
    cap,
    positive(
      snapshot?.min_seconds,
      positive(view.basinRules?.min_seconds, MIN_SECONDS),
    ),
  );
  const elapsed = Math.min(cap, natural(snapshot?.elapsed));
  const unlocked = total >= unlock;
  const resonance = Math.min(natural(view.resonance), 10); // meridian_resonance.go, yinyang
  const hourly = basinRates(total, realm, bonus + resonance, unlock);
  const nextTheme = basinRates(total, realm, nextBonus + resonance, unlock);
  const nextRoom = basinRates(
    Math.min(total + 1, maxTotal),
    realm,
    bonus + resonance,
    unlock,
  );
  const yields = BASIN_RESOURCES.map((key) => {
    const delta = nextTheme[key] - hourly[key];
    return {
      key,
      hourly: hourly[key],
      daily: hourly[key] * 24,
      themeHourly: delta,
      themeDaily: delta * 24,
      roomHourly: nextRoom[key] - hourly[key],
    };
  });
  const full = unlocked && (snapshot?.full === true || elapsed >= cap);
  return {
    unlock,
    remaining: Math.max(0, unlock - total),
    resonance,
    capHours: cap / 3600,
    full,
    collect:
      unlocked &&
      (full ||
        (snapshot?.elapsed == null
          ? snapshot?.can_collect === true
          : elapsed >= min &&
            yields.some((row) => row.hourly * elapsed >= 3600))),
    yields,
  };
}

function upgradeStatus(locked, price) {
  if (locked) return 'realm';
  if (!price) return 'unknown';
  return price.affordable ? 'ready' : 'short';
}

const order = { ready: 0, short: 1, realm: 2, unknown: 3, maxed: 4 };

export function deriveCaveAdvisor(input) {
  const view =
    input?.hero || input?.info ? caveAdvisorView(input) : (input ?? {});
  const { rules, levels } = view;
  const hasLevels =
    levels != null && typeof levels === 'object' && !Array.isArray(levels);
  const realm = Math.min(MAX_REALM, natural(view.realm));
  const max = Math.min(MAX_ROOM, natural(rules?.max_level) || MAX_ROOM);
  const reportedCap = positive(view.roomCap, roomCap(realm));
  const cap = Math.min(max, roomCap(realm), reportedCap);
  const maxTotal = max * ROOMS.length;
  const configuredRooms =
    rules?.rooms == null
      ? ROOMS
      : list(rules.rooms).filter((key) => ROOMS.includes(key));
  const configuredRoomSet = new Set(configuredRooms);
  const rooms = [];
  let total = 0;
  let maxed = 0;
  for (const key of ROOMS) {
    const level = Math.min(max, natural(levels?.[key]));
    total += level;
    if (level === max) maxed++;
    if (!hasLevels || !configuredRoomSet.has(key)) continue;
    if (level === max) {
      rooms.push({ key, level, status: 'maxed' });
      continue;
    }
    const next = level + 1;
    const valid = !Object.hasOwn(levels, key) || levels[key] === level;
    const price = valid ? quote(list(rules?.costs?.[key])[level], view) : null;
    const benefit = roomBenefit(view, key, next);
    const unlock = Boolean(
      benefit.forge ||
      benefit.enchant ||
      benefit.recipes ||
      benefit.slots ||
      benefit.pens,
    );
    rooms.push({
      key,
      level,
      next,
      status: upgradeStatus(next > cap, price),
      price,
      benefit,
      unlock,
      minRealm: Math.floor(level / 2),
    });
  }
  if (!hasLevels) total = Math.min(maxTotal, natural(view.basin?.total_levels));
  rooms.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      Number(!!b.unlock) - Number(!!a.unlock) ||
      (a.price?.total ?? 0) - (b.price?.total ?? 0),
  );

  // sanctum.go counts unique non-default themes, regardless of which one is active.
  const keys = list(view.themes).length
    ? list(view.themes)
    : list(view.sanctum?.unlocked);
  const keySet = new Set(keys.filter((key) => typeof key === 'string'));
  const perTheme = Math.min(12, positive(view.themeRules?.bonus_per_theme, 3));
  const themeCount = DEFAULT_CAVE_THEMES.length;
  const maxBonus = Math.min(
    12,
    natural(view.themeRules?.max_bonus_pct) || perTheme * (themeCount - 1),
  );
  const owned = DEFAULT_CAVE_THEMES.filter(
    (theme) => theme.default || keySet.has(theme.key),
  );
  // A partial snapshot may give only an aggregate bonus. It determines yield
  // but cannot identify which individual landscapes are still available.
  const reported = Math.min(
    12,
    natural(view.sanctum?.basin_bonus_pct ?? view.basin?.theme_bonus_pct),
  );
  const ownedCount = keys.length
    ? owned.length
    : Math.min(
        themeCount,
        Math.max(
          1,
          positive(
            view.sanctum?.unlocked_count,
            1 + Math.floor(reported / perTheme),
          ),
        ),
      );
  const bonus = Math.min(maxBonus, (ownedCount - 1) * perTheme);
  const nextBonus =
    ownedCount === themeCount ? bonus : Math.min(maxBonus, bonus + perTheme);
  const specs = list(view.themeRules?.themes);
  const themes = DEFAULT_CAVE_THEMES.map((base) => {
    const { key } = base;
    if (ownedCount === themeCount || owned.includes(base))
      return { key, status: 'owned' };
    if (ownedCount > owned.length) return { key, status: 'unconfirmed' };
    const spec = specs.find((item) => item?.key === key) ?? base;
    const minRealm = Math.min(
      MAX_REALM,
      natural(spec.min_realm) || base.min_realm,
    );
    const price = quote(spec.cost, view, spec.essence);
    return {
      key,
      minRealm,
      price,
      status: upgradeStatus(realm < minRealm, price),
    };
  });
  const nextTheme =
    themes.find((theme) => theme.status === 'ready') ??
    themes.find((theme) => theme.status === 'short') ??
    themes.find((theme) => theme.status === 'realm');
  const basin = basinForecast(view, total, realm, bonus, nextBonus, maxTotal);
  const nextRoom = rooms.find(
    (room) => room.status === 'ready' || room.status === 'short',
  );

  return {
    empty: !hasLevels && !view.basin,
    rooms,
    nextRoom,
    total,
    maxed,
    cap,
    realm,
    roomCount: ROOMS.length,
    breakthrough:
      realm < MAX_REALM
        ? {
            realm: realm + 1,
            cap: Math.min(max, roomCap(realm + 1)),
            bottleneck: view.bottleneck === true,
            hasKey: view.hasKey,
          }
        : null,
    themes,
    ownedCount,
    bonus,
    maxBonus,
    perTheme,
    nextTheme,
    canGainBonus: nextBonus > bonus,
    basin,
    inBattle: view.inBattle === true,
    daily: {
      incense:
        !view.incense?.receipt &&
        list(view.incense?.options).some(
          (option) => typeof option?.key === 'string' && option.key.length > 0,
        ),
      dew: view.dewClaimed === false,
      charges: Math.min(natural(view.charges), 12), // spirit_tree.go
      fortune: Math.min(natural(view.fortuneLeft), 3), // fortune_tree.go
    },
  };
}
