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

// pkg/wendao/alliance_wish.go sends the kinds and limits in the view.
// Payouts are local mirrors of AllianceWishRewards and AllianceWishBoostReward.
export const WISH_KINDS = Object.freeze(['stone', 'herb', 'aura']);
export const WISH_REQUIRED = 2;
export const WISH_BOOST_LIMIT = 3;
export const WISH_MAX_ENTRIES = 64;

export const WISH_REWARDS = Object.freeze({
  stone: Object.freeze({ stone: 100 }),
  herb: Object.freeze({ herb: 60 }),
  aura: Object.freeze({ rep: 30 }),
});

export const WISH_BOOST_RETURN = Object.freeze({ stone: 20, rep: 5 });
export const WISH_BOOST_CONTRIBUTION = 10;

// model/sect_alliance.go requires the new contribution to be strictly below
// common.MaxQuota (2^53). Stock instead uses math.MaxInt on amd64/arm64.
const STOCK_MAX = BigInt('9223372036854775807');
const REWARD_RESOURCE = { stone: 'stone', herb: 'herb', aura: 'rep' };

const validId = (value) => Number.isSafeInteger(value) && value > 0;
const validProgress = (value) =>
  Number.isInteger(value) && value >= 0 && value <= WISH_REQUIRED;

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day);
}

// Shared by the existing controls and the read-only advisor. Only the latter
// computes stock, ranks wishes and builds a plan, and only while expanded.
export function readWishBoard(snapshot) {
  if (
    snapshot?.alliance === null ||
    snapshot?.alliance === false ||
    snapshot?.alliance === 0 ||
    (snapshot?.alliance?.id != null && !validId(snapshot.alliance.id)) ||
    snapshot?.inAlliance === false ||
    snapshot?.founded === false ||
    snapshot?.notInAlliance === true ||
    (Array.isArray(snapshot?.list) && !snapshot?.alliance)
  )
    return { error: 'join' };
  const wish = snapshot?.wish ?? snapshot;
  if (!validDay(wish?.day) || Array.isArray(wish))
    return { error: 'unavailable' };
  if (
    wish === snapshot &&
    !['wishes', 'mine', 'published', 'claimed', 'boost_used', 'kinds'].some(
      (key) => key in wish,
    )
  )
    return { error: 'unavailable' };

  // The alliance page's game-center day can differ from the UTC wish day.
  const utcDay =
    snapshot.utcDay ??
    snapshot.expectedDay ??
    snapshot.currentDay ??
    (snapshot.member ? undefined : snapshot.day);
  if (utcDay && utcDay !== wish.day) return { error: 'stale' };

  const mine = wish.mine;
  const self =
    snapshot.self ??
    snapshot.user_id ??
    snapshot.member?.user_id ??
    wish.self_id ??
    mine?.user_id;
  const used = wish.boost_used;
  const rows = wish.wishes ?? [];
  const kinds = wish.kinds ?? WISH_KINDS;
  if (
    !Array.isArray(rows) ||
    rows.length + Number(Boolean(mine)) > WISH_MAX_ENTRIES ||
    !Array.isArray(kinds) ||
    kinds.length > WISH_KINDS.length ||
    (wish.required ?? WISH_REQUIRED) !== WISH_REQUIRED ||
    (wish.boost_limit ?? WISH_BOOST_LIMIT) !== WISH_BOOST_LIMIT ||
    (used != null && (!Number.isSafeInteger(used) || used < 0)) ||
    (self != null && !validId(self)) ||
    [wish.published, wish.claimed, wish.claimable].some(
      (value) => value != null && typeof value !== 'boolean',
    )
  )
    return { error: 'unavailable' };

  const published = wish.published ?? Boolean(mine || wish.claimed);
  const claimed = wish.claimed === true;
  if (
    (!published && (mine || claimed)) ||
    (claimed && mine && mine.boosts != null && mine.boosts !== WISH_REQUIRED) ||
    (mine != null &&
      (!WISH_KINDS.includes(mine.kind) ||
        !validProgress(mine.boosts ?? 0) ||
        (mine.user_id != null && mine.user_id !== self))) ||
    (!claimed &&
      wish.claimable === true &&
      (!published || !mine || mine.boosts !== WISH_REQUIRED)) ||
    (mine?.boosts === WISH_REQUIRED && !claimed && wish.claimable !== true)
  )
    return { error: 'unavailable' };

  // Lightweight action responses omit names and can still list former members.
  const members = snapshot.members;
  const active =
    Array.isArray(members) && members.length
      ? new Set(members.slice(0, WISH_MAX_ENTRIES).map((m) => m?.user_id ?? m))
      : null;
  const seen = new Set();
  const wishes = [];
  for (const entry of rows) {
    const id = entry?.user_id;
    if (
      !validId(id) ||
      id === self ||
      seen.has(id) ||
      (active && !active.has(id)) ||
      !WISH_KINDS.includes(entry.kind) ||
      !validProgress(entry.boosts ?? 0) ||
      (entry.boosted != null && typeof entry.boosted !== 'boolean')
    )
      continue;
    seen.add(id);
    const name = entry.name || snapshot.names?.[id];
    wishes.push({
      user_id: id,
      name: typeof name === 'string' ? name : '',
      kind: entry.kind,
      boosts: entry.boosts || 0,
      boosted: entry.boosted === true,
    });
  }
  const boostUsed = Math.min(
    WISH_BOOST_LIMIT,
    Math.max(0, used ?? wishes.filter((entry) => entry.boosted).length),
  );
  const remaining = WISH_BOOST_LIMIT - boostUsed;
  const contribution =
    snapshot.contribution ?? snapshot.member?.contribution ?? 0;
  const available =
    Number.isSafeInteger(contribution) && contribution >= 0
      ? Math.min(
          remaining,
          Math.floor(
            (Number.MAX_SAFE_INTEGER - contribution) / WISH_BOOST_CONTRIBUTION,
          ),
        )
      : 0;
  return {
    day: wish.day,
    self: self ?? 0,
    mine,
    published,
    claimed,
    claimable: wish.claimable === true && !claimed,
    kinds: WISH_KINDS.filter((kind) => kinds.includes(kind)),
    full: rows.length >= WISH_MAX_ENTRIES,
    wishes,
    boostUsed,
    remaining,
    available,
  };
}

function resourceStock(snapshot) {
  const source =
    snapshot.res ?? snapshot.inventory ?? snapshot.stock ?? snapshot.sect?.res;
  const stock = {};
  for (const key of ['stone', 'herb', 'ore', 'rep']) {
    const value = source?.[key];
    // Retain exact decimal strings from reduced snapshots. JSON numbers in
    // the last rounding bucket of int64 cannot guarantee any free space.
    const valid =
      typeof value === 'string'
        ? /^\d{1,19}$/.test(value)
        : Number.isInteger(value) && value > 0;
    const n = valid ? BigInt(value) : BigInt(0);
    const current = n > STOCK_MAX ? STOCK_MAX : n;
    stock[key] =
      current > Number.MAX_SAFE_INTEGER ? current.toString() : Number(current);
  }
  return stock;
}

function stockGain(current, amount) {
  return Math.min(amount, Number(STOCK_MAX - BigInt(current)));
}

function emptyReport(status) {
  return {
    status,
    advice: [status],
    day: '',
    personal: null,
    allies: [],
    options: [],
    actions: [],
    recommendedKind: null,
    boost: {
      used: 0,
      remaining: 0,
      available: 0,
      limit: WISH_BOOST_LIMIT,
      affordable: false,
    },
  };
}

export function deriveWishAdvisor(snapshot) {
  const board = readWishBoard(snapshot);
  if (board.error) return emptyReport(board.error);
  const { mine, published, claimed, claimable, remaining, available } = board;
  const stock = resourceStock(snapshot);
  const options = board.kinds
    .map((kind) => {
      const resource = REWARD_RESOURCE[kind];
      const current = stock[resource];
      const amount = WISH_REWARDS[kind][resource];
      const gain = stockGain(current, amount);
      return {
        kind,
        resource,
        reward: { [resource]: gain },
        rewardAmount: gain,
        requiredBoosts: WISH_REQUIRED,
        rewardPerBoost: gain / WISH_REQUIRED,
        currentStock: current,
        affordable: true,
        priorityScore: Number(current) / amount,
      };
    })
    .sort(
      (a, b) =>
        Number(b.rewardAmount > 0) - Number(a.rewardAmount > 0) ||
        a.priorityScore - b.priorityScore ||
        b.rewardPerBoost - a.rewardPerBoost,
    );

  let status;
  if (claimed) status = 'done';
  else if (claimable) status = 'claim';
  else if (mine) status = 'pending';
  else if (published) status = 'published';
  else if (board.full) status = 'full';
  else if (!options.length) return emptyReport('unavailable');
  else status = 'publish';

  const recommendedKind =
    status === 'publish' && options[0].rewardAmount > 0
      ? options[0].kind
      : null;
  const personal = published
    ? {
        userId: board.self,
        boosts: mine?.boosts || 0,
        required: WISH_REQUIRED,
        remaining: mine ? WISH_REQUIRED - (mine.boosts || 0) : 0,
        published,
        claimable,
        claimed,
      }
    : null;
  if (mine) {
    const resource = REWARD_RESOURCE[mine.kind];
    personal.kind = mine.kind;
    personal.reward = {
      [resource]: stockGain(stock[resource], WISH_REWARDS[mine.kind][resource]),
    };
  }

  const allies = board.wishes
    .map((entry) => {
      const needed = WISH_REQUIRED - entry.boosts;
      const canBoost = !entry.boosted && needed > 0 && available > 0;
      const resource = REWARD_RESOURCE[entry.kind];
      return {
        userId: entry.user_id,
        name: entry.name,
        kind: entry.kind,
        boosts: entry.boosts,
        remaining: needed,
        boosted: entry.boosted,
        canBoost,
        affordable: canBoost,
        rewardPerBoost: WISH_REWARDS[entry.kind][resource] / WISH_REQUIRED,
      };
    })
    .sort(
      (a, b) =>
        Number(b.canBoost) - Number(a.canBoost) ||
        Number(b.remaining > 0) - Number(a.remaining > 0) ||
        a.remaining - b.remaining ||
        b.rewardPerBoost - a.rewardPerBoost ||
        a.userId - b.userId,
    );

  const advice = [status];
  const actions = [];
  if (status === 'publish') {
    if (recommendedKind) {
      actions.push({ type: 'publish', kind: recommendedKind, priority: 1 });
      advice.push('choose');
    } else advice[0] = 'stockFull';
  }
  if (claimable) {
    const resource = REWARD_RESOURCE[mine.kind];
    if (personal.reward[resource] < WISH_REWARDS[mine.kind][resource])
      advice[0] = 'stockFull';
    else actions.push({ type: 'claim', priority: 1 });
  }
  if (status === 'pending')
    advice[0] = remaining ? 'boostMine' : 'boostsExhausted';
  if (available < remaining) advice.push('contributionLimit');
  if (allies[0]?.canBoost) advice.push('boostAlly');
  for (const ally of allies.slice(0, available)) {
    if (!ally.canBoost) break;
    actions.push({
      type: 'boost',
      userId: ally.userId,
      kind: ally.kind,
      remaining: ally.remaining,
      priority: claimable ? 2 : 1,
    });
  }
  if (status === 'pending')
    actions.push({ type: 'wait', priority: actions.length ? 3 : 1 });

  return {
    status,
    advice: advice.slice(0, 3),
    day: board.day,
    personal,
    allies,
    options,
    recommendedKind,
    actions: actions.slice(0, 3),
    stock,
    boost: {
      used: board.boostUsed,
      limit: WISH_BOOST_LIMIT,
      remaining,
      available,
      cost: { stone: 0, herb: 0, ore: 0, rep: 0 },
      reward: {
        stone: stockGain(stock.stone, WISH_BOOST_RETURN.stone),
        rep: stockGain(stock.rep, WISH_BOOST_RETURN.rep),
      },
      contribution: WISH_BOOST_CONTRIBUTION,
      affordable: available > 0,
    },
  };
}
