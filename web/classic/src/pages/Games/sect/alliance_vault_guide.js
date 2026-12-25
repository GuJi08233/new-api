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
// These are the five server-side goods in pkg/wendao/alliance.go. Keeping a
// read-only fallback here lets the guide remain useful when a partial response
// omits the vault array without inventing a second set of game rules.
export const ALLIANCE_VAULT_GOODS = Object.freeze([
  Object.freeze({
    id: 'vault_essence',
    kind: 'essence',
    item: '',
    amount: 30,
    cost: 60,
    minLevel: 1,
    weeklyLimit: 3,
    priority: 70,
  }),
  Object.freeze({
    id: 'vault_qi',
    kind: 'pill',
    item: 'qi',
    amount: 2,
    cost: 50,
    minLevel: 1,
    weeklyLimit: 3,
    priority: 60,
  }),
  Object.freeze({
    id: 'vault_break',
    kind: 'pill',
    item: 'break',
    amount: 1,
    cost: 100,
    minLevel: 2,
    weeklyLimit: 2,
    priority: 90,
  }),
  Object.freeze({
    id: 'vault_fruit',
    kind: 'rare',
    item: 'zhuguo',
    amount: 2,
    cost: 90,
    minLevel: 2,
    weeklyLimit: 2,
    priority: 80,
  }),
  Object.freeze({
    id: 'vault_lotus',
    kind: 'rare',
    item: 'lotus',
    amount: 1,
    cost: 180,
    minLevel: 3,
    weeklyLimit: 1,
    priority: 100,
  }),
]);

const STOCK_LIMIT = 99;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const IDS = new Set(ALLIANCE_VAULT_GOODS.map((good) => good.id));

const asList = (value) => (Array.isArray(value) ? value : []);

function finite(value, fallback = 0) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function count(value, fallback = 0) {
  const number = Math.floor(finite(value, fallback));
  return Math.min(MAX_SAFE, Math.max(0, number));
}

function nonNegativeOrFallback(value, fallback) {
  const number = finite(value, NaN);
  return Number.isFinite(number) && number >= 0 ? count(number) : fallback;
}

function positiveOrFallback(value, fallback) {
  const number = finite(value, NaN);
  return Number.isFinite(number) && number > 0 ? count(number) : fallback;
}

function positiveCount(value) {
  return count(value, 0);
}

function boolean(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

function joinedFrom(input) {
  if (typeof input.joined === 'boolean') return input.joined;
  if (input.allianceLevel != null)
    return positiveCount(input.allianceLevel) > 0;
  const alliance = input.alliance;
  return Boolean(
    alliance &&
    (positiveCount(alliance.id) > 0 || positiveCount(alliance.level) > 0),
  );
}

function normalizeLevel(input) {
  return count(input.allianceLevel ?? input.alliance?.level, 0);
}

function normalizedContribution(input, joined) {
  if (!joined) return 0;
  return positiveCount(input.contribution ?? input.member?.contribution);
}

function normalizedGoods(vault) {
  const rows = asList(vault);
  const byId = new Map(
    rows.filter((row) => IDS.has(row?.id)).map((row) => [row.id, row]),
  );
  return ALLIANCE_VAULT_GOODS.map((rule) => {
    const row = byId.get(rule.id) || {};
    const weeklyLimit = positiveOrFallback(row.weekly_limit, rule.weeklyLimit);
    const bought = Math.min(weeklyLimit, nonNegativeOrFallback(row.bought, 0));
    const remainingFromServer =
      row.remaining == null
        ? Math.max(weeklyLimit - bought, 0)
        : nonNegativeOrFallback(row.remaining, 0);
    return {
      ...rule,
      // The item id is the contract key. If a damaged row disagrees with the
      // canonical kind/item, keep the safe rule instead of showing a free or
      // uncapped exchange.
      amount: positiveOrFallback(row.amount, rule.amount),
      cost: positiveOrFallback(row.cost, rule.cost),
      minLevel: positiveOrFallback(row.min_level, rule.minLevel),
      weeklyLimit,
      bought,
      remaining: Math.min(weeklyLimit, remainingFromServer),
      serverUnlocked: row.unlocked,
    };
  });
}

function stockSnapshot(input, item) {
  const sect = input.sect || input.storehouse || {};
  const inventory = input.inventory || {};
  const pills = input.pills || sect.pills || inventory.pills || {};
  const rares = input.rare || input.rares || sect.rare || inventory.rare || {};
  const hero = input.hero || {};
  const hasHero =
    input.hasHero !== undefined
      ? boolean(input.hasHero)
      : input.has_hero !== undefined
        ? boolean(input.has_hero)
        : true;
  let stock = null;
  let capacity = null;
  let known = true;
  if (item.kind === 'pill') {
    const value = pills[item.item];
    stock = value == null ? 0 : finite(value, NaN);
    capacity = STOCK_LIMIT;
  } else if (item.kind === 'rare') {
    const value = rares[item.item];
    stock = value == null ? 0 : finite(value, NaN);
    // Rare materials have no stock cap in Sect. The market's per-listing
    // maximum is unrelated and must not be treated as warehouse capacity.
    capacity = null;
  } else if (item.kind === 'essence') {
    const value = input.heroEssence ?? input.hero_essence ?? hero.essence;
    if (value != null) stock = finite(value, NaN);
    else known = false;
  }
  if (stock != null && (!Number.isFinite(stock) || stock < 0)) known = false;
  if (known && stock != null) stock = count(stock);
  const full = capacity != null && stock >= capacity;
  const overflow = capacity != null && stock + item.amount > capacity;
  return {
    stock,
    capacity,
    remaining:
      capacity == null || stock == null || !known
        ? null
        : Math.max(capacity - stock, 0),
    full,
    overflow,
    known,
    hasHero,
  };
}

function normalizeItems(input, joined, level) {
  return normalizedGoods(input.vault).map((item, index) => {
    const unlockedByLevel = joined && level >= item.minLevel;
    const unlocked =
      typeof item.serverUnlocked === 'boolean'
        ? item.serverUnlocked && unlockedByLevel
        : unlockedByLevel;
    const stock = stockSnapshot(input, item);
    const needHero = item.kind === 'essence' && !stock.hasHero;
    const redeemable =
      unlocked &&
      item.remaining > 0 &&
      !needHero &&
      stock.known &&
      !stock.full &&
      !stock.overflow;
    const totalCost = item.cost * item.remaining;
    return {
      ...item,
      min_level: item.minLevel,
      weekly_limit: item.weeklyLimit,
      index,
      unlocked,
      needHero,
      stock: stock.stock,
      stockCapacity: stock.capacity,
      stockRemaining: stock.remaining,
      stockFull: stock.full,
      stockOverflow: stock.overflow,
      stockUnknown: !stock.known,
      stock_remaining: stock.remaining,
      stock_full: stock.full,
      stock_overflow: stock.overflow,
      redeemable,
      canRedeem: redeemable,
      totalCost,
      total_cost: totalCost,
      priority: item.priority + (redeemable ? 1000 : 0),
      blocked:
        !unlocked ||
        item.remaining === 0 ||
        needHero ||
        stock.known === false ||
        stock.full ||
        stock.overflow,
    };
  });
}

function normalizeClaimRows(rows) {
  return asList(rows).filter(Boolean);
}

function source(
  id,
  available,
  remaining,
  contribution,
  kind,
  reason = '',
  extra = {},
) {
  const safeRemaining = positiveCount(remaining);
  const safeContribution = positiveCount(contribution);
  return {
    id,
    kind,
    available: Boolean(available),
    remaining: safeRemaining,
    contribution: safeContribution,
    totalContribution: safeRemaining * safeContribution,
    reason,
    ...extra,
  };
}

function buildContributionSources(input, joined) {
  if (!joined) return [];
  const sources = [];
  const sect = input.sect || input.storehouse || {};
  const resources =
    sect.res || input.sectRes || input.sect_res || input.res || {};
  const donationCapacity = count(
    positiveCount(resources.stone) +
      positiveCount(resources.herb) +
      positiveCount(resources.ore) * 3,
  );
  sources.push(
    source('donate', donationCapacity > 0, donationCapacity, 1, 'direct', '', {
      daily: false,
      maxContribution: donationCapacity,
      unit: 'contribution',
    }),
  );

  const assistLimit = positiveCount(input.assistLimit ?? input.assist_limit);
  const assistUsed = positiveCount(input.assistUsed ?? input.assist_used);
  const assistedIds = new Set(
    asList(input.assistedIds ?? input.assisted_ids)
      .map((id) => positiveCount(id))
      .filter(Boolean),
  );
  const members = asList(input.members);
  const selfId = positiveCount(input.self);
  const eligibleAssistTargets =
    members.length && selfId > 0
      ? new Set(
          members
            .map((row) => positiveCount(row?.user_id))
            .filter((id) => id > 0 && id !== selfId && !assistedIds.has(id)),
        ).size
      : assistLimit;
  const assistRemaining = Math.min(
    Math.max(assistLimit - assistUsed, 0),
    eligibleAssistTargets,
  );
  sources.push(
    source('assist', assistRemaining > 0, assistRemaining, 20, 'direct', '', {
      daily: true,
      limit: assistLimit,
      used: assistUsed,
      targetRemaining: eligibleAssistTargets,
    }),
  );

  const gift = input.gift || {};
  // Sending a daily gift grants the sender contribution. Claiming another
  // member's gift grants sect resources and must not be counted here.
  const giftAvailable = gift.sent === false && gift.sendable === true;
  sources.push(
    source(
      'gift',
      giftAvailable,
      giftAvailable ? 1 : 0,
      positiveCount(gift.contribution),
      'direct',
      '',
      {
        daily: true,
        limit: 1,
        used: gift.sent === true ? 1 : 0,
      },
    ),
  );

  const mentor = input.mentor || {};
  const mentorAvailable =
    mentor.learnable === true &&
    mentor.learned !== true &&
    mentor.stock_full !== true;
  const mentorReward = mentor.reward?.contribution;
  const mentorBonus = mentor.bonus_reward?.contribution ?? mentorReward;
  sources.push(
    source(
      'mentor',
      mentorAvailable,
      mentorAvailable ? 1 : 0,
      mentorReward,
      'direct',
      '',
      {
        daily: true,
        bonusContribution: positiveCount(mentorBonus),
        maxContribution: positiveCount(mentorBonus),
        minContribution: positiveCount(mentorReward),
        totalContribution: mentorAvailable ? positiveCount(mentorBonus) : 0,
      },
    ),
  );

  const wish = input.wish || {};
  const wishLimit = positiveCount(wish.boost_limit ?? wish.boostLimit);
  const wishUsed = positiveCount(wish.boost_used ?? wish.boostUsed);
  const wishRows = normalizeClaimRows(wish.wishes);
  const wishEligible = wishRows.filter(
    (row) =>
      row.boosted !== true &&
      positiveCount(row.boosts) < positiveCount(wish.required),
  ).length;
  const wishRemaining = Math.min(
    Math.max(wishLimit - wishUsed, 0),
    wishEligible,
  );
  sources.push(
    source('wish', wishRemaining > 0, wishRemaining, 10, 'direct', '', {
      daily: true,
      limit: wishLimit,
      used: wishUsed,
    }),
  );

  const astrolabe = input.astrolabe || {};
  const tiers = asList(astrolabe.tiers);
  const claimableTiers = tiers.filter(
    (tier) =>
      tier?.claimable === true &&
      tier.claimed !== true &&
      tier.reached === true,
  );
  const infusionAvailable =
    astrolabe.infused === false && Boolean(astrolabe.day && astrolabe.week);
  const infusionContribution = positiveCount(
    astrolabe.infuse_contribution ?? astrolabe.contribution,
  );
  const tierContribution = claimableTiers.reduce(
    (sum, tier) => sum + positiveCount(tier.contribution),
    0,
  );
  const astrolabeRemaining =
    (infusionAvailable ? 1 : 0) + claimableTiers.length;
  sources.push(
    source(
      'astrolabe',
      astrolabeRemaining > 0,
      astrolabeRemaining,
      infusionContribution,
      'direct',
      '',
      {
        daily: true,
        claimableTiers: claimableTiers.length,
        totalContribution:
          (infusionAvailable ? infusionContribution : 0) + tierContribution,
      },
    ),
  );

  const bounties = normalizeClaimRows(input.bounties);
  const claimableBounties = bounties.filter(
    (row) => row.claimable === true && row.claimed !== true,
  );
  const bountyContribution = claimableBounties.reduce(
    (sum, row) => sum + positiveCount(row.contribution),
    0,
  );
  sources.push(
    source(
      'bounty',
      claimableBounties.length > 0,
      claimableBounties.length,
      claimableBounties.length > 0
        ? Math.floor(bountyContribution / claimableBounties.length)
        : 0,
      'weekly',
      '',
      {
        claimable: claimableBounties.length,
        totalContribution: bountyContribution,
      },
    ),
  );

  // These two activities are useful daily alliance actions, but their real
  // contract grants resources or boss progress and no personal contribution.
  const member = input.member || {};
  const boss = input.boss || {};
  const attackAvailable =
    positiveCount(boss.hp) > 0 &&
    Boolean(input.day) &&
    member.attack_day !== input.day;
  const banquetAvailable =
    Boolean(input.banquet) &&
    (input.banquet.toasted === false || input.banquet.claimable === true);
  sources.push(
    source(
      'banquet',
      banquetAvailable,
      banquetAvailable ? 1 : 0,
      0,
      'support',
      '',
      {
        daily: true,
        direct: false,
      },
    ),
  );
  sources.push(
    source(
      'attack',
      attackAvailable,
      attackAvailable ? 1 : 0,
      0,
      'support',
      '',
      {
        daily: true,
        direct: false,
      },
    ),
  );
  return sources;
}

function recommendationOrder(items) {
  return items
    .filter((item) => item.unlocked && item.remaining > 0)
    .slice()
    .sort((left, right) => {
      if (left.redeemable !== right.redeemable) return left.redeemable ? -1 : 1;
      if (left.stockFull !== right.stockFull) return left.stockFull ? 1 : -1;
      if (left.stockOverflow !== right.stockOverflow)
        return left.stockOverflow ? 1 : -1;
      if (right.priority !== left.priority)
        return right.priority - left.priority;
      if (right.cost !== left.cost) return right.cost - left.cost;
      return left.index - right.index;
    })
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

/**
 * Derive the current weekly vault plan from server snapshots only. This
 * function never mutates its input and never depends on a clock or storage
 * field that is not already present in the alliance/sect views.
 */
export function buildAllianceVaultGuide(snapshot = {}) {
  const input =
    snapshot?.view && typeof snapshot.view === 'object'
      ? { ...snapshot.view, ...snapshot }
      : snapshot || {};
  const joined = joinedFrom(input);
  const level = normalizeLevel(input);
  const contribution = normalizedContribution(input, joined);
  const items = normalizeItems(input, joined, level);
  const unlockedItems = items.filter(
    (item) => item.unlocked && item.remaining > 0,
  );
  const totalCost = unlockedItems.reduce(
    (sum, item) => sum + item.totalCost,
    0,
  );
  const covered = Math.min(contribution, totalCost);
  const shortfall = Math.max(totalCost - contribution, 0);
  const coverage = totalCost > 0 ? covered / totalCost : joined ? 1 : 0;
  const recommendations = recommendationOrder(items);
  const sources = buildContributionSources(input, joined);
  const directSources = sources.filter(
    (item) =>
      item.totalContribution > 0 && item.direct !== false && item.available,
  );
  const availableContribution = directSources.reduce(
    (sum, item) => sum + positiveCount(item.totalContribution),
    0,
  );
  const allRedeemed = joined && unlockedItems.length === 0;
  const status = !joined
    ? 'not_joined'
    : allRedeemed
      ? 'complete'
      : contribution === 0
        ? 'zero_contribution'
        : 'ready';

  return {
    joined,
    status,
    allianceLevel: level,
    contribution,
    totalCost,
    total_cost: totalCost,
    coveredContribution: covered,
    covered_contribution: covered,
    coverage,
    coverageRatio: coverage,
    coveragePercent: Math.round(coverage * 100),
    coverage_percent: Math.round(coverage * 100),
    shortfall,
    gap: shortfall,
    requiredContribution: totalCost,
    remainingContribution: shortfall,
    allRedeemed,
    items,
    goods: items,
    recommendations,
    recommendedOrder: recommendations.map((item) => item.id),
    sources,
    contributionSources: sources,
    availableContribution,
    canCoverShortfall: availableContribution >= shortfall,
  };
}

export const computeAllianceVaultGuide = buildAllianceVaultGuide;
export const calculateAllianceVaultGuide = buildAllianceVaultGuide;
export const deriveAllianceVaultGuide = buildAllianceVaultGuide;
export const analyzeAllianceVault = buildAllianceVaultGuide;
export default buildAllianceVaultGuide;
