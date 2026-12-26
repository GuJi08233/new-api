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

// pkg/wendao/alliance_banquet.go fixes the tier amounts for every alliance.
// The guest list is bounded, the number of participants is not.
export const BANQUET_RULES = Object.freeze({
  maxSeats: 32,
  blessingCount: 4,
  dailyLimit: 1,
  maxAllianceLevel: 5,
  tea: Object.freeze({ stone: 80, herb: 20, rep: 8 }),
  teaPerLevel: Object.freeze({ stone: 5, herb: 2, rep: 1 }),
  tiers: Object.freeze([
    Object.freeze({
      target: 3,
      reward: Object.freeze({ stone: 60, herb: 15, rep: 6 }),
    }),
    Object.freeze({
      target: 5,
      reward: Object.freeze({ stone: 100, herb: 25, rep: 10 }),
    }),
    Object.freeze({
      target: 8,
      reward: Object.freeze({ stone: 160, herb: 40, rep: 16 }),
    }),
  ]),
});

const RESOURCE_KEYS = ['stone', 'herb', 'ore', 'rep'];
const ZERO_COST = Object.freeze({ stone: 0, herb: 0, ore: 0, rep: 0 });
// No resource is spent. A return-to-cost ratio has no defined value.
const FREE_ROI = Object.freeze({
  stone: null,
  herb: null,
  ore: null,
  rep: null,
});

function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return (
    Number.isFinite(time) && new Date(time).toISOString().startsWith(value)
  );
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sumRewards(rewards) {
  const total = { ...ZERO_COST };
  for (const reward of rewards) {
    for (const key of RESOURCE_KEYS) total[key] += reward[key];
  }
  return total;
}

function teaForLevel(level) {
  const extra = level - 1;
  const { tea, teaPerLevel } = BANQUET_RULES;
  return {
    stone: tea.stone + teaPerLevel.stone * extra,
    herb: tea.herb + teaPerLevel.herb * extra,
    ore: 0,
    rep: tea.rep + teaPerLevel.rep * extra,
  };
}

// The toast response can contain a newer tea gift than the alliance page.
// Accept a returned gift only when it matches a real level in State.View.
function banquetLevel(level, tea) {
  if (isRecord(tea)) {
    for (let i = 1; i <= BANQUET_RULES.maxAllianceLevel; i++) {
      const reward = teaForLevel(i);
      if (
        tea.stone === reward.stone &&
        tea.herb === reward.herb &&
        tea.rep === reward.rep &&
        (tea.ore ?? 0) === 0
      )
        return i;
    }
  }
  return Number.isSafeInteger(level)
    ? Math.max(1, Math.min(level, BANQUET_RULES.maxAllianceLevel))
    : 1;
}

// Project only the bounded fields used for rendering and comparison. Neither
// the guest list nor unrelated sect data should enter the memo key.
export function banquetAdvisorView(snapshot) {
  const source = {
    ...(isRecord(snapshot?.snapshot) && snapshot.snapshot),
    ...(isRecord(snapshot?.view) && snapshot.view),
    ...(isRecord(snapshot) && snapshot),
  };
  const { alliance, sect } = source;
  const raw = isRecord(source.banquet) ? source.banquet : null;
  const joined =
    alliance !== null &&
    alliance !== false &&
    source.inAlliance !== false &&
    source.joined !== false &&
    source.member !== null &&
    (isRecord(alliance) ||
      source.joined === true ||
      source.inAlliance === true ||
      !!raw);
  const level = banquetLevel(
    alliance?.level ??
      source.allianceLevel ??
      source.alliance_level ??
      sect?.alliance_level ??
      sect?.allianceLevel,
    raw?.tea,
  );
  const stock = source.resources ?? source.inventory ?? source.res ?? sect?.res;
  const resources = { ...ZERO_COST };
  for (const key of RESOURCE_KEYS) {
    const value = stock?.[key];
    if (Number.isSafeInteger(value) && value > 0) resources[key] = value;
  }
  const day = source.day;
  const gameDay = source.gameDay ?? sect?.daily?.day;
  const view = {
    joined,
    level,
    resources,
    expired: source.expired === true,
    day: day == null || validDay(day) ? day : '',
    gameDay: gameDay == null || validDay(gameDay) ? gameDay : '',
    banquet: null,
  };
  if (!raw) return view;

  const count = raw.count === undefined ? 0 : raw.count;
  const valid =
    Number.isSafeInteger(count) &&
    count >= 0 &&
    (raw.toasted === undefined || typeof raw.toasted === 'boolean') &&
    (raw.claimable === undefined || typeof raw.claimable === 'boolean');
  const tiers = Array.isArray(raw.tiers)
    ? raw.tiers.slice(0, BANQUET_RULES.tiers.length)
    : [];
  // Only the claim bits vary per player. Match by target when the compact
  // response omits some tiers. Reached always follows the alliance count.
  const normalized = BANQUET_RULES.tiers.map(({ target, reward }, index) => {
    const tier =
      tiers.find((entry) => entry?.target === target) ??
      (tiers[index]?.target == null ? tiers[index] : null);
    const claimed =
      typeof tier?.claimed === 'boolean' ? tier.claimed : undefined;
    return {
      target,
      reward: { ...ZERO_COST, ...reward },
      reached: valid && count >= target,
      claimed,
    };
  });
  const toasted =
    raw.toasted === true ||
    (raw.toasted === undefined &&
      (raw.claimable === true || normalized.some((tier) => tier.claimed)));
  const pending = normalized.filter((tier) => tier.reached && !tier.claimed);
  if (toasted && raw.claimable === false) {
    // Go sets Claimable iff at least one reached tier is unclaimed.
    for (const tier of pending) tier.claimed = true;
  } else if (raw.claimable === true && pending.length === 1) {
    pending[0].claimed = false;
  }
  const claimable =
    toasted &&
    (raw.claimable === true || pending.some((tier) => tier.claimed === false));
  view.banquet = {
    day: validDay(raw.day) ? raw.day : '',
    valid: valid && (raw.claimable !== true || (toasted && pending.length > 0)),
    count: valid && count > 0 ? count : 0,
    tea: teaForLevel(level),
    tiers: normalized,
    toasted,
    claimable,
    // With multiple unlocked tiers the summary flag cannot identify which
    // ones have already paid out, especially after switching alliances.
    unknownClaims:
      toasted && pending.some((tier) => tier.claimed === undefined),
  };
  return view;
}

export function banquetAdvisorSnapshotKey(snapshot) {
  return JSON.stringify(banquetAdvisorView(snapshot));
}

// Banquets use the game-center day, unlike the UTC-based gift and wish.
export function currentBanquetDay({ banquet, day, gameDay, expired }) {
  return (
    !expired &&
    !!banquet?.day &&
    (day == null || day === banquet.day) &&
    (gameDay == null || gameDay === banquet.day)
  );
}

export function deriveBanquetAdvisor(snapshot) {
  const view = banquetAdvisorView(snapshot);
  const { banquet, joined, resources, level } = view;
  const sameDay = currentBanquetDay(view);
  const current = joined && sameDay && banquet.valid;
  const count = current ? banquet.count : 0;
  const toasted = current && banquet.toasted;
  const tea = banquet?.tea ?? teaForLevel(level);
  const tiers = (banquet?.tiers ?? BANQUET_RULES.tiers).map((tier) => {
    const reached = current && tier.reached;
    const claimed = current && tier.claimed === true;
    return {
      target: tier.target,
      reward: { ...ZERO_COST, ...tier.reward },
      reached,
      claimed,
      claimable: toasted && reached && tier.claimed === false,
      progress: Math.min(count, tier.target),
      cost: ZERO_COST,
      canAfford: true,
      roi: FREE_ROI,
    };
  });
  const unlocked = tiers.filter((tier) => tier.reached);
  const next = tiers.find((tier) => !tier.reached);
  const nextTier =
    current && next
      ? { target: next.target, remaining: next.target - count }
      : null;
  const first = current && !toasted;
  const claimable = current && banquet.claimable;
  // ToastAllianceBanquet increments before checking all three awards. A
  // subsequent claim neither adds a seat nor pays a second tea gift.
  const earned = tiers.filter((tier) =>
    first ? !tier.claimed && count >= tier.target - 1 : tier.claimable,
  );
  const personalTiers = sumRewards(earned.map((tier) => tier.reward));
  const personalTea = first ? tea : ZERO_COST;
  const used = toasted ? 1 : 0;
  const seats = Math.min(count, BANQUET_RULES.maxSeats);

  let status;
  let advice;
  if (!joined) {
    status = 'noAlliance';
    advice = ['join'];
  } else if (!banquet || !banquet.day) {
    status = 'unavailable';
    advice = banquet ? ['refresh'] : ['unavailable'];
  } else if (!current) {
    status = sameDay ? 'unavailable' : 'crossDay';
    advice = ['refresh'];
  } else if (first) {
    status = 'ready';
    advice = ['attend'];
  } else if (claimable) {
    status = 'claimable';
    advice = next ? ['claim', 'invite'] : ['claim'];
  } else if (tiers.every((tier) => tier.claimed)) {
    status = 'complete';
    advice = ['done'];
  } else if (banquet.unknownClaims) {
    status = 'unavailable';
    advice = ['refresh'];
  } else {
    status = 'waiting';
    advice = ['invite'];
  }
  return {
    status,
    joined,
    current,
    day: banquet?.day || view.day || null,
    level,
    count,
    maxSeats: BANQUET_RULES.maxSeats,
    progress: {
      count,
      seats,
      maxSeats: BANQUET_RULES.maxSeats,
      pct: Number(((seats * 100) / BANQUET_RULES.maxSeats).toFixed(2)),
    },
    currentTier: unlocked.at(-1)?.target ?? 0,
    nextTier,
    toasted,
    claimable,
    limits: {
      attend: {
        used,
        limit: BANQUET_RULES.dailyLimit,
        remaining: first ? 1 : 0,
      },
      host: { supported: false, used: null, limit: null, remaining: null },
    },
    resources,
    tea,
    resourceCost: ZERO_COST,
    canAfford: true,
    tiers,
    personal: {
      known: current && !banquet.unknownClaims,
      reward: sumRewards([personalTea, personalTiers]),
      tea: personalTea,
      tiers: personalTiers,
      cost: ZERO_COST,
      roi: FREE_ROI,
    },
    // Thresholds unlock a reward per participant. The server does not
    // report other members' claims or the level at their first toast.
    alliance: {
      unlocked: sumRewards(unlocked.map((tier) => tier.reward)),
      total: sumRewards(tiers.map((tier) => tier.reward)),
      participants: count,
      tea: current ? tea : ZERO_COST,
    },
    bonuses: { qi: 0, cultivation: 0, contribution: 0, morale: 0, items: 0 },
    advice,
    recommendations: advice.map((id) => ({
      id,
      target: nextTier?.target ?? null,
      remaining: nextTier?.remaining ?? 0,
    })),
  };
}
