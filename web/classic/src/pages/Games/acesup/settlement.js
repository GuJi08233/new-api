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

import { LEVELS, MAX_ACTIONS } from './engine';

const count = (n) => Number.isSafeInteger(n) && n >= 0;
const coins = (n) =>
  Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;

// A retry may arrive on a different day and after a rule change. Match the
// immutable round details, but validate today's account fields independently.
function validReceipt(data, payload, difficulty) {
  const level = LEVELS.find((item) => item.difficulty === data?.score);
  if (
    !level ||
    (difficulty !== undefined && level.difficulty !== difficulty) ||
    !count(payload.session_id) ||
    !payload.session_id ||
    data.session_id !== payload.session_id ||
    !Array.isArray(payload.actions) ||
    payload.actions.length > MAX_ACTIONS
  )
    return false;
  const { detail, progress, rule } = data;
  const deals = level.rounds - 1;
  if (
    detail?.difficulty !== level.difficulty ||
    detail.won !== true ||
    detail.stock_left !== 0 ||
    detail.deals !== deals ||
    detail.discarded !== deals * 4 ||
    detail.moves !== payload.actions.length - deals * 5 ||
    payload.actions.filter((a) => a?.type === 'deal').length !== deals ||
    payload.actions.filter((a) => a?.type === 'discard').length !==
      detail.discarded ||
    payload.actions.filter((a) => a?.type === 'move').length !== detail.moves
  )
    return false;

  return (
    coins(data.reward) &&
    coins(data.balance) &&
    count(data.best_score) &&
    data.best_score >= data.score &&
    data.best_score <= LEVELS.length &&
    count(data.free_daily_limit) &&
    ['', 'time', 'daily', 'ip', 'total'].includes(data.limited_by) &&
    count(progress?.plays_today) &&
    count(progress.rewards_today) &&
    count(progress.ip_rewards_today) &&
    count(progress.seconds_today) &&
    coins(progress.earned_today) &&
    coins(progress.free_earned_today) &&
    coins(progress.ip_free_earned_today) &&
    coins(progress.pending_reward) &&
    count(rule?.daily_rewards) &&
    rule.daily_rewards <= 100 &&
    count(rule.min_seconds_per_coin) &&
    rule.min_seconds_per_coin <= 3600 &&
    Array.isArray(rule.tiers) &&
    rule.tiers.length > 0 &&
    rule.tiers.length <= LEVELS.length &&
    rule.tiers.every(
      (tier, i, tiers) =>
        count(tier?.score) &&
        tier.score > 0 &&
        tier.score <= LEVELS.length &&
        coins(tier.coins) &&
        tier.coins >= 0.01 &&
        tier.coins <= 100 &&
        (!i ||
          (tier.score > tiers[i - 1].score &&
            tier.coins >= tiers[i - 1].coins)),
    )
  );
}

// Only a verified receipt or an explicit rejection may retire a saved clear.
// Live submissions and restored replays use the same acknowledgement path.
export async function submitClear(replay, payload, difficulty) {
  const response = await replay.send(payload);
  const error = typeof response?.error === 'string' ? response.error : '';
  if (response?.network || response?.limited || response?.auth) {
    return { network: true, error };
  }
  if (response && typeof response === 'object' && 'data' in response) {
    if (error || !validReceipt(response.data, payload, difficulty))
      return { network: true };
  } else if (!error) return { network: true };
  replay.complete(payload.session_id, !!response.data);
  return response;
}
