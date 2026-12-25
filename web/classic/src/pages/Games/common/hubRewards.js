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

import { nextCoinSeconds } from './skillRules';

// 合计上限按币计算，只在用尽时阻止新领。待发已占用过次数，补时不再占一次。
function gameReward(game, remaining) {
  if (!game.enabled) return null;
  if (game.kind === 'wager' && game.free_spins > 0) {
    const left = Math.max(game.free_spins - (game.free_used_today || 0), 0);
    return { left, pending: 0, available: left > 0, capped: false };
  }

  const ai = game.kind === 'pvp' && game.ai_enabled;
  if (game.kind !== 'skill' && !ai) return null;
  const limit = ai ? game.ai_daily_rewards : game.daily_rewards;
  const used = ai ? game.ai_rewards_today : game.rewards_today;
  const amount = ai ? game.ai_pending_reward : game.pending_reward;
  if (!(limit > 0 || amount > 0)) return null;
  if (remaining === 0) {
    return { left: 0, pending: 0, available: false, capped: true };
  }

  const left = Math.max((limit || 0) - (used || 0), 0);
  const pending = Math.min(amount || 0, remaining);
  let secondsLeft = 0;
  if (pending > 0) {
    const target = nextCoinSeconds(
      {
        min_seconds_per_coin: ai
          ? game.ai_min_seconds_per_coin
          : game.min_seconds_per_coin,
      },
      {
        earned_today: ai ? game.ai_earned_today : game.net_today,
        pending_reward: pending,
      },
    );
    const played = ai ? game.ai_seconds_today : game.seconds_today;
    secondsLeft = Math.max(target - (played || 0), 0);
  }
  return {
    left,
    pending,
    secondsLeft,
    available: left > 0 || pending > 0,
    capped: false,
  };
}

export function getHubRewards(games, free) {
  const freeEarned = Math.max(
    free?.earned_today || 0,
    free?.ip_earned_today || 0,
  );
  const remaining =
    free?.daily_limit > 0
      ? Math.max(free.daily_limit - freeEarned, 0)
      : Infinity;
  const catalog = games.map((game) => ({
    ...game,
    reward: gameReward(game, remaining),
  }));
  const rewards = catalog.filter((game) => game.reward);
  const claimable = rewards.filter((game) => game.reward.left > 0);
  const pending = rewards.reduce((sum, game) => sum + game.reward.pending, 0);
  return {
    games: catalog,
    freeEarned,
    remaining,
    capped: remaining === 0,
    hasRewards: rewards.length > 0,
    availableGames: rewards.filter((game) => game.reward.available),
    claimableGameCount: claimable.length,
    claimableCount: claimable.reduce((sum, game) => sum + game.reward.left, 0),
    pendingReward: Math.min(pending, remaining),
  };
}

export function randomGameCandidates(games, shownGames, collection) {
  if (collection === 'rewards') return shownGames;
  const pool = shownGames.length > 0 ? shownGames : games;
  const available = pool.filter((game) => game.reward?.available);
  // 没有可领奖励时仍可随机游玩其他游戏，避免回退到已触及合计上限的游戏。
  return available.length > 0
    ? available
    : pool.filter((game) => !game.reward?.capped);
}
