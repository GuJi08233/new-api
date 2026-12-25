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

import { describe, expect, test } from 'bun:test';
import { getHubRewards, randomGameCandidates } from './hubRewards';

const pipes = {
  key: 'pipes',
  kind: 'skill',
  enabled: true,
  daily_rewards: 1,
  rewards_today: 0,
  min_seconds_per_coin: 150,
};
const ai = {
  key: 'gomoku',
  kind: 'pvp',
  enabled: true,
  ai_enabled: true,
  ai_daily_rewards: 1,
  ai_rewards_today: 0,
  ai_min_seconds_per_coin: 60,
};
const wheel = { key: 'wheel', kind: 'wager', enabled: true, free_spins: 1 };
const pendingPipes = {
  ...pipes,
  rewards_today: 1,
  net_today: 0,
  seconds_today: 149,
  pending_reward: 1,
};

describe('game hub rewards', () => {
  test('account cap leaves only the free wheel spin in the summary and random pool', () => {
    const hub = getHubRewards([pipes, ai, wheel], {
      daily_limit: 10,
      earned_today: 10,
    });
    expect(hub.claimableCount).toBe(1);
    expect(hub.claimableGameCount).toBe(1);
    expect(hub.availableGames.map((game) => game.key)).toEqual(['wheel']);
    expect(hub.games[0].reward.capped).toBe(true);
    expect(hub.games[1].reward.capped).toBe(true);
    expect(randomGameCandidates(hub.games, hub.games, 'all')).toEqual(
      hub.availableGames,
    );
  });

  test('IP cap prevents both new claims and reminders for pending rewards', () => {
    const hub = getHubRewards([pendingPipes, ai], {
      daily_limit: 10,
      earned_today: 0,
      ip_earned_today: 10,
    });
    expect(hub.capped).toBe(true);
    expect(hub.claimableCount).toBe(0);
    expect(hub.pendingReward).toBe(0);
    expect(hub.availableGames).toEqual([]);
    expect(randomGameCandidates(hub.games, hub.games, 'all')).toEqual([]);
    expect(
      randomGameCandidates(hub.games, hub.availableGames, 'rewards'),
    ).toEqual([]);
  });

  test('unlimited or fractional balance preserves per-game opportunities', () => {
    for (const daily_limit of [0, 10]) {
      const hub = getHubRewards([pipes, ai, wheel], {
        daily_limit,
        earned_today: 8,
        ip_earned_today: 9.5,
      });
      expect(hub.remaining).toBe(daily_limit ? 0.5 : Infinity);
      expect(hub.claimableCount).toBe(3);
      expect(hub.availableGames).toHaveLength(3);
    }
  });

  test('149 seconds keeps a pending-only game available without counting another claim', () => {
    const hub = getHubRewards([pendingPipes]);
    expect(hub.claimableCount).toBe(0);
    expect(hub.claimableGameCount).toBe(0);
    expect(hub.pendingReward).toBe(1);
    expect(hub.availableGames).toHaveLength(1);
    expect(hub.availableGames[0].reward.secondsLeft).toBe(1);
    const paid = getHubRewards([
      { ...pendingPipes, seconds_today: 150, net_today: 1, pending_reward: 0 },
    ]);
    expect(paid.claimableCount).toBe(0);
    expect(paid.pendingReward).toBe(0);
    expect(paid.availableGames).toEqual([]);
    expect(paid.games[0].reward.capped).toBe(false);
  });

  test('AI play time uses AI earnings independently of player matches and new claims', () => {
    const game = {
      ...ai,
      net_today: -3,
      ai_earned_today: 1,
      ai_pending_reward: 1,
      ai_seconds_today: 75,
    };
    const hub = getHubRewards([game, pendingPipes]);
    expect(hub.availableGames).toHaveLength(2);
    expect(hub.claimableGameCount).toBe(1);
    expect(hub.claimableCount).toBe(1);
    expect(hub.pendingReward).toBe(2);
    expect(hub.games[0].reward.secondsLeft).toBe(45);
    expect(
      getHubRewards([{ ...game, ai_enabled: false }]).availableGames,
    ).toEqual([]);
  });

  test('remaining half coin limits pending payout and its required play time', () => {
    const hub = getHubRewards([{ ...pendingPipes, seconds_today: 74 }], {
      daily_limit: 10,
      earned_today: 9.5,
    });
    expect(hub.pendingReward).toBe(0.5);
    expect(hub.games[0].reward.secondsLeft).toBe(1);
  });
});
