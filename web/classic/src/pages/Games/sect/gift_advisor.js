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

import { validDay } from './alliance_advisor';
import { allianceAssistQuota } from './bounty_advisor';

// pkg/wendao/alliance_gift.go · AllianceGiftState.View / ApplyAllianceGift.
// A send costs nothing. Recent outlives claims and is never the pending queue.
const CLAIM_LIMIT = 3;
const CAPACITY = 2048;
const RECENT = 8;
const REWARD = { stone: 20, herb: 5 };
const CONTRIBUTION = 2;
// pkg/wendao/alliance.go · AllianceAssistFunds and AllianceAssistContrib.
const ASSIST_CREDIT = 20;
const ASSIST_REWARD = { stone: 80, rep: 10 };

const valid = (n) => Number.isSafeInteger(n) && n >= 0;
const positive = (n) => valid(n) && n > 0;
const amount = (n, fallback) => (valid(n) ? n || 0 : fallback);
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Shared with the original controls, including compact views without sendable.
export function readGiftChest(gift, self, res) {
  try {
    if (!record(gift) || (self != null && !positive(self))) return null;
    const {
      day,
      claimed,
      claim_limit,
      remaining,
      sent,
      sendable,
      claimable,
      stock_full,
      recent,
      contribution,
      reward,
    } = gift;
    const used = claimed ?? 0;
    const count = remaining ?? 0;
    const limit = claim_limit ?? CLAIM_LIMIT;
    if (
      !validDay(day) ||
      [sent, sendable, claimed, claimable, remaining].every((v) => v == null) ||
      !valid(used) ||
      !positive(limit) ||
      limit > CLAIM_LIMIT ||
      used > limit ||
      !valid(count) ||
      count > CAPACITY ||
      [sent, sendable, stock_full, claimable].some(
        (flag) => flag != null && typeof flag !== 'boolean',
      )
    )
      return null;

    const senders = new Set();
    if (Array.isArray(recent)) {
      for (let i = 0; i < Math.min(RECENT, recent.length); i++) {
        const id = recent[i];
        if (positive(id)) senders.add(id);
      }
    }
    const hasSent = sent === true || senders.has(self);
    const stockFull =
      stock_full === true ||
      (res?.stone === STOCK_MAX_TEXT && res?.herb === STOCK_MAX_TEXT);
    return {
      day,
      recent: [...senders],
      sent: hasSent,
      claimed: used || 0,
      limit,
      remaining: count || 0,
      full: count === CAPACITY,
      stockFull,
      sendable: !hasSent && sendable !== false && count < CAPACITY,
      claimable: claimable === true && !stockFull && used < limit && count > 0,
      contribution: positive(contribution) ? contribution : CONTRIBUTION,
      reward: {
        stone: amount(reward?.stone, REWARD.stone),
        herb: amount(reward?.herb, REWARD.herb),
      },
    };
  } catch {
    // Accessors in an unreadable snapshot must not enable either action.
    return null;
  }
}

// Cost.cappedByStock uses Go's MaxInt on 64-bit servers. A JSON number
// rounded near that boundary cannot tell us the exact room left.
const STOCK_MAX_TEXT = '9223372036854775807';
const STOCK_MAX = BigInt(STOCK_MAX_TEXT);
function stock(value) {
  if (value == null) return BigInt(0); // Cost uses omitempty.
  if (valid(value)) return BigInt(value);
  if (typeof value === 'string' && /^\d{1,19}$/.test(value)) {
    const n = BigInt(value);
    if (n <= STOCK_MAX) return n;
  }
  return null;
}

// Even a rounded int64 stock above the safe range covers every amount
// the form can submit. It cannot be used to quote the remaining storage.
export function donationInputLimit(value) {
  if (Number.isInteger(value) && value > 0 && value <= Number(STOCK_MAX))
    return Math.min(value, Number.MAX_SAFE_INTEGER);
  if (typeof value !== 'string') return 0;
  const n = stock(value);
  return n == null ? 0 : Math.min(Number.MAX_SAFE_INTEGER, Number(n));
}

function claimYield(inventory, reward, times) {
  const gain = {};
  for (const key of ['stone', 'herb']) {
    const current = inventory?.[key];
    const total = reward[key] * times;
    if (current == null || !valid(total)) return null;
    gain[key] = Math.min(total, Number(STOCK_MAX - current));
  }
  return gain;
}

// AssistAllianceMember adds the whole reward without cappedByStock.
// Only recommend assists that fit after the first suggested gift claim.
function assistStorageLimit(current, reward, reserved = 0) {
  if (current == null) return 0;
  if (!reward) return Number.MAX_SAFE_INTEGER;
  const room = STOCK_MAX - current - BigInt(reserved);
  return room <= 0 ? 0 : Number(room / BigInt(reward));
}

// The original assist button has no prior claim to reserve.
export function allianceAssistCapacity(
  res,
  reward,
  creditRoom,
  reservedStone = 0,
) {
  const capacity = Math.floor(creditRoom / ASSIST_CREDIT);
  if (!capacity || !res) return capacity;
  return Math.min(
    capacity,
    assistStorageLimit(
      stock(res.stone),
      amount(reward?.stone, ASSIST_REWARD.stone),
      reservedStone,
    ),
    assistStorageLimit(stock(res.rep), amount(reward?.rep, ASSIST_REWARD.rep)),
  );
}

// pkg/wendao/alliance.go · DonationFunds and Donate. The draft lives in
// AllianceHome. Quote it against current stock, never against future gifts.
function donationQuote(inventory, draft, room) {
  if (room == null || !inventory || Object.values(inventory).includes(null))
    return null;
  // A remaining balance of one or two points cannot fit a unit of ore.
  const oreFunds = 3 * Math.min(Number(inventory.ore), Math.floor(room / 3));
  const maximum =
    oreFunds +
    Math.min(room - oreFunds, Number(inventory.stone + inventory.herb));
  if (draft == null) return { maximum, funds: 0 };
  const { stone = 0, herb = 0, ore = 0, rep = 0 } = draft;
  if (!record(draft) || rep !== 0 || ![stone, herb, ore].every(valid))
    return { maximum, error: 'invalid' };
  const funds = stone + herb + 3 * ore;
  if (!valid(funds)) return { maximum, error: 'limit' };
  const enough =
    inventory.stone >= stone && inventory.herb >= herb && inventory.ore >= ore;
  return {
    maximum,
    funds: funds || 0,
    enough,
    error: !enough ? 'short' : funds > room ? 'limit' : null,
  };
}

function unavailable(status) {
  return { status, actions: [], advice: [status] };
}

// model/sect_alliance{,_gift}.go requires both balances to stay below 2^53.
export function allianceCreditRoom(balance = 0) {
  return valid(balance) ? Number.MAX_SAFE_INTEGER - balance : null;
}

export function deriveGiftAdvisor(snapshot) {
  try {
    return giftPlan(snapshot);
  } catch {
    // Host snapshots can include throwing getters even on nested records.
    return unavailable('unavailable');
  }
}

function giftPlan(snapshot) {
  if (!record(snapshot)) return unavailable('unavailable');
  if (
    snapshot.alliance === null ||
    snapshot.alliance === false ||
    snapshot.alliance === 0 ||
    (snapshot.alliance?.id != null && !positive(snapshot.alliance.id)) ||
    (!snapshot.alliance && Array.isArray(snapshot.list)) ||
    snapshot.inAlliance === false ||
    snapshot.notInAlliance === true ||
    snapshot.joined === false ||
    snapshot.founded === false
  )
    return unavailable('join');

  const gift = Object.hasOwn(snapshot, 'gift') ? snapshot.gift : snapshot;
  const res =
    snapshot.res ??
    snapshot.inventory ??
    snapshot.resources ??
    snapshot.sect?.res;
  const chest = readGiftChest(
    gift,
    snapshot.self ?? snapshot.member?.user_id,
    res,
  );
  if (!chest) return unavailable('unavailable');
  // Alliance day is a game-center day. Only the gift's UTC day applies here.
  const utcDay = snapshot.utcDay ?? snapshot.utc_day;
  if (utcDay != null && utcDay !== chest.day) return unavailable('stale');

  const inventory = record(res)
    ? { stone: stock(res.stone), herb: stock(res.herb), ore: stock(res.ore) }
    : null;
  const { sent, claimed, limit, remaining, contribution, reward } = chest;
  const claimLeft = limit - claimed;
  const next = claimYield(inventory, reward, 1);
  const stockFull = chest.stockFull || (next?.stone === 0 && next.herb === 0);
  const canClaim = chest.claimable && !stockFull;
  const gain = canClaim ? next : null;
  // This is the ceiling if more allies send gifts, never a promise that
  // 'remaining' belongs to other members or that several claims will succeed.
  const potential = stockFull ? null : claimYield(inventory, reward, claimLeft);

  const contributionRoom = allianceCreditRoom(
    snapshot.memberContribution ?? snapshot.member?.contribution,
  );
  const fundsRoom = allianceCreditRoom(
    snapshot.allianceFunds ?? snapshot.alliance?.funds,
  );
  const canSend =
    chest.sendable &&
    contributionRoom != null &&
    contributionRoom >= contribution;

  // Spirit assists follow the game-center day, with distinct targets. Use
  // the bounty board's conservative count when some IDs are missing.
  const hasAssists =
    (snapshot.assistUsed ??
      snapshot.assist_used ??
      snapshot.assistedIds ??
      snapshot.assisted_ids) != null;
  const gameDay = snapshot.gameDay ?? snapshot.sect?.daily?.day;
  const expired =
    snapshot.assistExpired ||
    (gift !== snapshot &&
      gameDay != null &&
      snapshot.day != null &&
      (!validDay(gameDay) || gameDay !== snapshot.day));
  const quota = !expired && hasAssists && allianceAssistQuota(snapshot);
  let assist = null;
  if (quota) {
    const assistReward = snapshot.assistReward ?? snapshot.rules?.assist_reward;
    const stone = amount(assistReward?.stone, ASSIST_REWARD.stone);
    const rep = amount(assistReward?.rep, ASSIST_REWARD.rep);
    const capacity = allianceAssistCapacity(
      res,
      { stone, rep },
      Math.min(fundsRoom ?? 0, contributionRoom ?? 0),
      canClaim ? reward.stone : 0,
    );
    assist = {
      left: quota.left,
      times: Math.min(quota.available, capacity),
      stone,
      rep,
      contribution: ASSIST_CREDIT,
    };
  }

  // Claim the shared gift first. Prefer free actions to spending resources.
  // At the contribution boundary, keep the higher-paying assists.
  const actions = [];
  if (canClaim) actions.push('claim');
  const assistGain = assist ? assist.times * assist.contribution : 0;
  const send = canSend && contributionRoom - assistGain >= contribution;
  if (send) actions.push('send');
  if (assistGain) actions.push('assist');
  const room =
    fundsRoom == null || contributionRoom == null
      ? null
      : Math.min(
          fundsRoom - assistGain,
          contributionRoom - assistGain - (send ? contribution : 0),
        );
  const donation = donationQuote(inventory, snapshot.donation, room);
  if (donation?.funds && !donation.error) actions.push('donate');

  const advice = [...actions];
  if (!sent && !send) {
    if (chest.full) advice.push('full');
    else if (!chest.sendable || contributionRoom == null)
      advice.push('refresh');
    else advice.push('contributionLimit');
  }
  if (!claimLeft) advice.push(sent ? 'done' : 'claimed');
  else if (stockFull) advice.push('stockFull');
  else if (!remaining) advice.push('empty');
  else if (!canClaim) advice.push('wait');
  else if (gain && (gain.stone < reward.stone || gain.herb < reward.herb))
    advice.unshift('partial');

  return {
    status: 'ready',
    sent,
    sendLeft: sent ? 0 : 1,
    canSend,
    contribution,
    claimed,
    limit,
    claimLeft,
    remaining,
    canClaim,
    stockFull,
    reward,
    gain,
    potential,
    assist,
    donation,
    actions,
    advice,
  };
}
