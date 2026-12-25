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

import { submitPendingReplay } from '../common/usePendingReplayRequest';
import { SIZES, validPuzzle } from './engine';

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const coins = (value) =>
  Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;

export function validRound(data, difficulty) {
  return (
    validPuzzle(data) &&
    Number.isSafeInteger(data.session_id) &&
    data.session_id > 0 &&
    Object.keys(data).length === 3 &&
    (difficulty === undefined || data.size === SIZES[difficulty - 1])
  );
}

// A replay can return today's counters and rules alongside yesterday's
// result. Only the session, level and win detail belong to the original game.
export function validReceipt(data, { session_id, difficulty }) {
  if (
    !Number.isSafeInteger(session_id) ||
    session_id <= 0 ||
    !Number.isInteger(difficulty) ||
    !SIZES[difficulty - 1] ||
    data?.session_id !== session_id ||
    data.score !== difficulty ||
    data.detail?.won !== true ||
    data.detail.difficulty !== difficulty ||
    data.detail.size !== SIZES[difficulty - 1] ||
    !count(data.best_score) ||
    data.best_score < difficulty ||
    data.best_score > SIZES.length ||
    !coins(data.reward) ||
    !coins(data.balance) ||
    !count(data.free_daily_limit) ||
    !['', 'daily', 'ip', 'total', 'time'].includes(data.limited_by)
  )
    return false;

  const { progress, rule } = data;
  if (
    !count(progress?.plays_today) ||
    !count(progress.rewards_today) ||
    !count(progress.ip_rewards_today) ||
    !count(progress.seconds_today) ||
    !coins(progress.earned_today) ||
    !coins(progress.free_earned_today) ||
    !coins(progress.ip_free_earned_today) ||
    !coins(progress.pending_reward) ||
    !count(rule?.daily_rewards) ||
    !count(rule.min_seconds_per_coin) ||
    !Array.isArray(rule.tiers) ||
    !rule.tiers.length
  )
    return false;
  let lastScore = 0;
  let lastCoins = 0;
  for (const tier of rule.tiers) {
    if (
      !Number.isInteger(tier?.score) ||
      tier.score <= lastScore ||
      tier.score > SIZES.length ||
      !coins(tier.coins) ||
      tier.coins <= 0 ||
      tier.coins < lastCoins
    )
      return false;
    lastScore = tier.score;
    lastCoins = tier.coins;
  }
  return true;
}

// Validate before the shared transport removes the persisted payload.
// An unreadable reply leaves settlement uncertain, just like a lost reply.
export function submitHitori(store, payload, post) {
  return submitPendingReplay(store, 'hitori', payload, async (...args) => {
    const response = await post(...args);
    const result = response?.data;
    if (result?.success === true && validReceipt(result.data, payload))
      return response;
    if (
      result?.success === false &&
      typeof result.message === 'string' &&
      result.message.trim()
    )
      return response;
    throw new Error('Invalid Hitori receipt');
  });
}
