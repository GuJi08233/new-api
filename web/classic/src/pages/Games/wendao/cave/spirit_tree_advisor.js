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

// These values mirror pkg/wendao/spirit_tree.go and spirit_tree_dew.go.
export const SPIRIT_TREE_THRESHOLDS = Object.freeze([
  0, 5, 15, 35, 70, 120, 190, 285, 410, 570,
]);
export const SPIRIT_TREE_MAX_CHARGES = 12;
export const SPIRIT_TREE_RECHARGE_SECONDS = 30 * 60;
export const SPIRIT_TREE_PITY_LIMIT = 10;
export const SPIRIT_TREE_DEW_CYCLE_DAYS = 5;
export const FORTUNE_TREE_LIMIT = 3; // pkg/wendao/fortune_tree.go

// waterSpiritTree replaces the base reward every fifth consecutive UTC day.
const DEW_BASE = { resources: { stone: 12, herb: 6 }, nourishment: 1 };
const DEW_GRAND = { resources: { stone: 24, herb: 12 }, nourishment: 2 };
const DEW_MAX_EXP = 120;

const RESOURCE_KEYS = ['stone', 'herb', 'ore'];
const RARE_KEYS = new Set(['zhuguo', 'lingzhi', 'lotus']);
const RESOURCE_REWARDS = Object.freeze({
  common: Object.freeze({
    stone: [10, 16],
    herb: [6, 9],
    ore: [4, 7],
  }),
  spirit: Object.freeze({ stone: 16, herb: 8, ore: 6 }),
  gold: Object.freeze({ stone: 65, herb: 30, ore: 20 }),
});

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const safeInteger = (value, fallback = 0, maximum = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= 0 && value <= maximum
    ? value
    : fallback;

const MAX_REALM = 6; // pkg/wendao/content.go

// The tree and advisor must agree even when a compact view omits the pool.
// Grades and gear depend solely on level. Only resource yield uses realm.
function spiritTreePool(raw, level, realm) {
  const goldPct = 3 + level;
  const spiritPct = 24;
  const base = 100 + 10 * (level - 1);
  const yieldPct = raw?.yield_pct;
  const rare = ['zhuguo'];
  if (level >= 3) rare.push('lingzhi');
  if (level >= 6) rare.push('lotus');
  const herbs = raw?.rare;
  return {
    commonPct: 100 - spiritPct - goldPct,
    spiritPct,
    goldPct,
    yieldPct:
      Number.isSafeInteger(yieldPct) &&
      yieldPct >= base &&
      yieldPct <= base + 10 * MAX_REALM &&
      yieldPct % 10 === 0
        ? yieldPct
        : base + 10 * Math.min(safeInteger(realm), MAX_REALM),
    rare:
      Array.isArray(herbs) &&
      herbs.length > 0 &&
      herbs.length <= RARE_KEYS.size &&
      herbs.every((key) => typeof key === 'string' && key.length > 0)
        ? herbs
        : rare,
    gearPct: level >= 4 ? 10 + 2 * (level - 4) : 0,
    minQuality: level >= 8 ? 3 : level >= 4 ? 2 : 0,
  };
}

// The existing tree meters also need these fields while advice is collapsed.
// Go derives progress from total_shakes, which continues to grow at level 10.
export function spiritTreeState(tree, realm) {
  if (!isObject(tree) || tree.unlocked === false || tree.level === 0)
    return null;
  const thresholds = SPIRIT_TREE_THRESHOLDS;
  const maxLevel = thresholds.length;
  let level = safeInteger(tree.level, 0, maxLevel);
  let totalShakes = safeInteger(tree.total_shakes, null);
  if (totalShakes === null) {
    if (!level) return null;
    const start = thresholds[level - 1];
    const need = level === maxLevel ? 0 : thresholds[level] - start;
    totalShakes = start + safeInteger(tree.exp, 0, need);
  }
  level = 1;
  while (level < maxLevel && totalShakes >= thresholds[level]) level++;
  const maxed = level === maxLevel;
  const start = thresholds[level - 1];
  return {
    level,
    maxLevel,
    maxed,
    totalShakes,
    exp: maxed ? 0 : totalShakes - start,
    expNeed: maxed ? 0 : thresholds[level] - start,
    today: safeInteger(tree.today),
    charges: Math.min(safeInteger(tree.charges), SPIRIT_TREE_MAX_CHARGES),
    maxCharges: SPIRIT_TREE_MAX_CHARGES,
    rechargeSeconds: SPIRIT_TREE_RECHARGE_SECONDS,
    pity: Math.min(safeInteger(tree.pity), SPIRIT_TREE_PITY_LIMIT - 1),
    pityLimit: SPIRIT_TREE_PITY_LIMIT,
    pool: spiritTreePool(tree.pool, level, realm),
  };
}

function scaled(value, yieldPct) {
  return Math.round(value * (yieldPct / 100));
}

function scaledRange(value, yieldPct) {
  return [scaled(value[0], yieldPct), scaled(value[1], yieldPct)];
}

// Cost.scale rounds resources, while shakeSpiritTree uses integer division
// for essence. These are the odds of the next shake, before any level-up.
function rewardProfiles(pool, guaranteed) {
  return [
    {
      key: 'common',
      probability: guaranteed ? 0 : pool.commonPct,
      resources: Object.fromEntries(
        RESOURCE_KEYS.map((key) => [
          key,
          scaledRange(RESOURCE_REWARDS.common[key], pool.yieldPct),
        ]),
      ),
      essence: 0,
      rare: [],
      gearPct: 0,
    },
    {
      key: 'spirit',
      probability: guaranteed ? 0 : pool.spiritPct,
      resources: Object.fromEntries(
        RESOURCE_KEYS.map((key) => [
          key,
          scaled(RESOURCE_REWARDS.spirit[key], pool.yieldPct),
        ]),
      ),
      essence: Math.floor(pool.yieldPct / 100),
      rare: [],
      gearPct: 0,
    },
    {
      key: 'gold',
      probability: guaranteed ? 100 : pool.goldPct,
      resources: Object.fromEntries(
        RESOURCE_KEYS.map((key) => [
          key,
          scaled(RESOURCE_REWARDS.gold[key], pool.yieldPct),
        ]),
      ),
      essence: Math.floor((5 * pool.yieldPct) / 100),
      rare: pool.rare,
      gearPct: pool.gearPct,
      minQuality: pool.minQuality,
    },
  ];
}

function normalizeDew(raw) {
  if (typeof raw?.claimed_today !== 'boolean') return { snapshot: false };
  const streak = safeInteger(raw.streak, null);
  const progressMax = SPIRIT_TREE_DEW_CYCLE_DAYS;
  const progress =
    streak === null
      ? safeInteger(raw.progress, null, progressMax)
      : streak > 0
        ? ((streak - 1) % progressMax) + 1
        : 0;
  // Streak alone cannot tell whether a day was missed or how much EXP
  // survived the cultivation cap. Only show the actual server receipt.
  const reward = raw.last_reward;
  return {
    snapshot: true,
    claimedToday: raw.claimed_today,
    available: !raw.claimed_today,
    streak,
    totalDays: safeInteger(raw.total_days, null),
    cycleCount: safeInteger(raw.cycle_count),
    progress,
    progressMax,
    base: DEW_BASE,
    grand: DEW_GRAND,
    maxGrandExp: DEW_MAX_EXP,
    nourishment: safeInteger(raw.nourishment),
    lastReward: isObject(reward)
      ? {
          resources: {
            stone: safeInteger(
              reward.resources?.stone,
              0,
              DEW_GRAND.resources.stone,
            ),
            herb: safeInteger(
              reward.resources?.herb,
              0,
              DEW_GRAND.resources.herb,
            ),
          },
          nourishment: safeInteger(
            reward.nourishment,
            0,
            DEW_GRAND.nourishment,
          ),
          exp: safeInteger(reward.exp, 0, DEW_MAX_EXP),
          grand: reward.grand === true,
          cycle: safeInteger(reward.cycle),
        }
      : null,
  };
}

function normalizeFortune(raw) {
  if (!isObject(raw)) return { snapshot: false };
  const limit = FORTUNE_TREE_LIMIT;
  const used = safeInteger(raw.used, null, limit);
  const remaining = safeInteger(
    raw.remaining,
    used === null ? null : limit - used,
    limit,
  );
  if (remaining === null || (used !== null && used + remaining !== limit)) {
    return { snapshot: false };
  }
  return {
    snapshot: true,
    limit,
    used: limit - remaining,
    remaining,
    available: remaining > 0,
  };
}

function normalizeGraft(raw) {
  if (
    !isObject(raw) ||
    typeof raw.day !== 'string' ||
    !raw.day ||
    typeof raw.done !== 'boolean' ||
    (raw.full !== undefined && typeof raw.full !== 'boolean')
  )
    return { snapshot: false };
  const full = raw.full === true;
  const par = safeInteger(raw.par, 0, 12);
  const moves = raw.reference_moves;
  return {
    snapshot: true,
    day: raw.day,
    done: raw.done,
    full,
    available: !raw.done && !full,
    par,
    referenceMoves:
      raw.done &&
      par >= 4 &&
      Array.isArray(moves) &&
      moves.length === par &&
      moves.every((move) => Number.isInteger(move) && move >= 0 && move < 9)
        ? moves
        : [],
  };
}

function dailyItems(dew, graft, fortune) {
  return Object.entries({ dew, graft, fortune }).map(([key, item]) => {
    let status = 'unknown';
    if (item.snapshot) {
      status = item.full ? 'blocked' : item.available ? 'ready' : 'done';
    }
    return { key, status };
  });
}

export function spiritTreeAdvisorView(input) {
  const object = isObject(input) ? input : null;
  const hero = isObject(object?.hero) ? object.hero : null;
  const hasTree = object && Object.hasOwn(object, 'tree');
  const tree = hasTree ? object.tree : hero ? hero.spirit_tree : object;
  return {
    tree: tree ?? null,
    currentCharges: object?.currentCharges,
    // An explicit null masks a previous UTC day's nested watering snapshot.
    dew:
      object && Object.hasOwn(object, 'dew')
        ? object.dew
        : hero?.spirit_tree_dew,
    realm: object?.realm ?? hero?.realm ?? 0,
    fortuneTree:
      object?.fortuneTree ?? object?.fortune_tree ?? hero?.fortune_tree ?? null,
    graft:
      object?.graftView ??
      object?.graft_view ??
      object?.spiritGraft ??
      object?.graft ??
      hero?.spirit_graft ??
      null,
  };
}

export function deriveSpiritTreeAdvisor(view) {
  const state = spiritTreeState(view?.tree, view?.realm);
  if (!state) {
    return { hasSnapshot: false, unlocked: false, daily: [], priority: [] };
  }
  const { level, maxed, exp, expNeed, maxCharges, pool, pity, pityLimit } =
    state;
  const charges = safeInteger(view.currentCharges, state.charges, maxCharges);
  const guaranteed = pity === pityLimit - 1;
  const expRemaining = expNeed - exp;
  const dew = normalizeDew(view.dew === undefined ? view.tree.dew : view.dew);
  const fortune = normalizeFortune(view.fortuneTree);
  const graft = normalizeGraft(view.graft);
  const daily = dailyItems(dew, graft, fortune);
  return {
    ...state,
    hasSnapshot: true,
    unlocked: true,
    charges,
    canShake: charges > 0,
    canShakeFive: charges >= 2,
    guaranteed,
    expRemaining,
    nextLevel: maxed
      ? null
      : {
          level: level + 1,
          threshold: SPIRIT_TREE_THRESHOLDS[level],
          remaining: expRemaining,
          ready: expRemaining === 0,
        },
    rewardProfiles: rewardProfiles(pool, guaranteed),
    roadPoints: state.today === 4 ? 10 : 0,
    dew,
    fortune,
    graft,
    daily,
    priority: daily
      .filter((item) => item.status === 'ready')
      .map((item) => item.key),
    noResourceCost: true,
    unknownRare: pool.rare.filter((key) => !RARE_KEYS.has(key)),
  };
}
