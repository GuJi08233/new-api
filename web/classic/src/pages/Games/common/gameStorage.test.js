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
import {
  PUZZLE_STORAGE_LIMIT,
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
  strictPuzzle,
} from './gameStorage';

export function replayStorage() {
  const data = new Map();
  return {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

describe('待结算录像的账户隔离与生命周期', () => {
  test('连通三限、巧克方阵、巧克香蕉和涂黑迷宫的大小和序列化限制不影响同一账号的旧版 Hitori 草稿与录像', () => {
    const disk = replayStorage();
    const storage = () => disk;
    const now = () => 1000;
    const cells = [1, ...Array(24).fill(0)];
    const legacy = { session_id: 7, difficulty: 1, cells };
    const grid = Array.from({ length: 6 }, () => Array(6).fill(0));
    grid[0][0] = 1;
    for (const game of ['hitori', 'chocona', 'aqre', 'chocobanana', 'nurimaze']) {
      const draft = { session_id: 7, marks: game === 'hitori' ? cells : grid };
      const payload = game === 'hitori' ? legacy : { session_id: 7, grid };
      const key = `${game}:v1:1`;
      const padded = ' '.repeat(PUZZLE_STORAGE_LIMIT) + JSON.stringify(draft);
      disk.setItem(key, padded);
      const saved = readGameStorage(key, storage);
      if (game === 'hitori') expect(saved).toEqual({ ok: true, value: draft });
      else expect(saved.ok).toBe(false);

      const store = createReplayStore(storage, 1, game, now);
      expect(store.save(payload, now()).ok).toBe(true);
      const replay = `game-replay:v1:1:${game}:7`;
      disk.setItem(replay, ' ' + disk.getItem(replay));
    }
    const records = listUserPendingReplays(storage, 1, now);
    expect(records.ok).toBe(true);
    expect(records.value.map((r) => [r.game, r.payload])).toEqual([
      ['hitori', legacy],
    ]);
    expect(disk.getItem('game-replay:v1:1:hitori:7')).not.toBeNull();
    expect(disk.getItem('game-replay:v1:1:chocona:7')).toBeNull();
    expect(disk.getItem('game-replay:v1:1:aqre:7')).toBeNull();
    expect(disk.getItem('game-replay:v1:1:chocobanana:7')).toBeNull();
    expect(disk.getItem('game-replay:v1:1:nurimaze:7')).toBeNull();
  });

  test('雕像公园、群岛连珠和五格骨牌的严格校验不影响其他游戏的存档格式和长度', () => {
    const storage = replayStorage();
    const strictGames = ['statuepark', 'aquapelago', 'pentominous'];
    for (const game of [...strictGames, 'hitori', 'snake']) {
      const strict = strictGames.includes(game);
      for (const key of [`${game}:v1:31`, `game-replay:v1:31:${game}:17`]) {
        storage.setItem(key, '{"session_id":17,"grid":[[0]]}');
        expect(readGameStorage(key, () => storage).ok).toBe(true);
        for (const raw of [
          '{ "session_id": 17, "grid": [[0]] }',
          JSON.stringify({ moves: '1'.repeat(4096) }),
        ]) {
          storage.setItem(key, raw);
          expect(readGameStorage(key, () => storage).ok, key).toBe(!strict);
          expect(storage.getItem(key)).toBe(raw);
        }
      }
    }
  });

  test('snakegrid 录像走严格谜题白名单、容量上限和规范 JSON 校验', () => {
    expect(strictPuzzle('snakegrid')).toBe(true);
    const storage = replayStorage();
    const key = 'snakegrid:v1:1';
    storage.setItem(key, '{"session_id":1} ');
    expect(readGameStorage(key, Infinity, () => storage).ok).toBe(false);
    storage.setItem(key, JSON.stringify({ session_id: 1 }));
    expect(readGameStorage(key, Infinity, () => storage).value).toEqual({
      session_id: 1,
    });
    storage.setItem(key, 'x'.repeat(PUZZLE_STORAGE_LIMIT + 1));
    expect(readGameStorage(key, Infinity, () => storage).ok).toBe(false);
  });

  test('snakegrid 同会话的非规范回放不会被恢复', () => {
    const storage = replayStorage();
    const store = createReplayStore(
      () => storage,
      1,
      'snakegrid',
      () => 1000,
    );
    expect(store.save({ session_id: 9, grid: [[1]] }, 900).ok).toBe(true);
    const key = 'game-replay:v1:1:snakegrid:9';
    storage.setItem(key, storage.getItem(key) + ' ');
    expect(store.list().value).toEqual([]);
    expect(storage.getItem(key)).toBeNull();
  });

  test('刷新能恢复同账户同游戏的完整录像，其他账户或游戏不能读取', () => {
    const storage = replayStorage();
    const make = (user, game) =>
      createReplayStore(
        () => storage,
        user,
        game,
        () => 1000,
      );
    const inputs = [
      [0, 1],
      [10, 2],
    ];
    expect(
      make(1, 'snake').save({ session_id: 7, inputs, steps: 12 }, 900).ok,
    ).toBe(true);
    inputs.push([12, 3]);
    expect(make(1, 'snake').list().value[0].payload).toEqual({
      session_id: 7,
      inputs: [
        [0, 1],
        [10, 2],
      ],
      steps: 12,
    });
    expect(make(2, 'snake').list().value).toEqual([]);
    expect(make(1, 'tetris').list().value).toEqual([]);
    make(2, 'snake').save({ session_id: 7, inputs: [], steps: 1 }, 900);
    make(1, 'snake').remove(7);
    expect(make(1, 'snake').list().value).toEqual([]);
    expect(make(2, 'snake').list().value).toHaveLength(1);
  });

  test('TTL 到期不会恢复过期录像；更新检查点不会延长对局寿命', () => {
    const storage = replayStorage();
    let now = 1000;
    const store = createReplayStore(
      () => storage,
      1,
      '2048',
      () => now,
    );
    store.save({ session_id: 8, moves: '012' }, 1000);
    now += REPLAY_TTL_MS - 1;
    store.save({ session_id: 8, moves: '0123' }, 1000);
    expect(store.list().value).toHaveLength(1);
    now += 1;
    expect(store.list().value).toEqual([]);
    expect(storage.length).toBe(0);
  });

  test('损坏或不兼容的录像被跳过，不阻断其他对局的恢复', () => {
    const storage = replayStorage();
    const store = createReplayStore(
      () => storage,
      1,
      'snake',
      () => 1000,
    );
    storage.setItem('game-replay:v1:1:snake:3', '{broken');
    storage.setItem('game-replay:v1:1:snake:4', JSON.stringify({ version: 9 }));
    store.save({ session_id: 5, steps: 3, inputs: [] }, 900);
    expect(store.list().value.map((record) => record.sessionId)).toEqual([5]);
  });

  test('存储写满仍保留最新内存录像，并报告不能刷新恢复', () => {
    const storage = replayStorage();
    const store = createReplayStore(
      () => storage,
      1,
      'snake',
      () => 1000,
    );
    store.save({ session_id: 7, steps: 1, inputs: [] }, 900);
    storage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    expect(
      store.save({ session_id: 7, steps: 12, inputs: [[2, 1]] }, 900).ok,
    ).toBe(false);
    expect(store.list().value[0].payload.steps).toBe(12);
  });

  test('浏览器拒绝整个存储 API 也不会抛出到游戏页面', () => {
    const store = createReplayStore(
      () => {
        throw new Error('SecurityError');
      },
      1,
      'flappy',
      () => 1000,
    );
    expect(store.save({ session_id: 9, ticks: 10, flaps: [0] }, 900).ok).toBe(
      false,
    );
    expect(store.list().value).toHaveLength(1);
    expect(store.remove(9).ok).toBe(false);
    expect(store.list().value).toEqual([]);
  });

  test('迟到的旧回执不能删除同会话的新负载', () => {
    const storage = replayStorage();
    let now = 1000;
    const first = createReplayStore(
      () => storage,
      1,
      'snake',
      () => now,
    );
    const oldPayload = { session_id: 7, ticks: 1 };
    const newPayload = { session_id: 7, ticks: 2 };
    first.save(oldPayload, 900);
    const second = createReplayStore(
      () => storage,
      1,
      'snake',
      () => 1001,
    );
    expect(second.list().value[0].payload).toEqual(oldPayload);
    now = 1001;
    first.save(newPayload, 1001);
    expect(first.remove(7, oldPayload).ok).toBe(true);
    expect(second.list().value[0].payload).toEqual(newPayload);
    expect(storage.length).toBe(1);

    const freshMismatch = createReplayStore(
      () => storage,
      1,
      'snake',
      () => 1002,
    );
    expect(freshMismatch.remove(7, oldPayload).ok).toBe(true);
    expect(storage.length).toBe(1);

    const freshMatch = createReplayStore(
      () => storage,
      1,
      'snake',
      () => 1002,
    );
    expect(freshMatch.remove(7, newPayload).ok).toBe(true);
    expect(storage.length).toBe(0);
  });

  test('strict 谜题成功删除后，同会话的新磁盘记录仍可被 list 感知与校验', () => {
    const storage = replayStorage();
    const now = 1000;
    const store = createReplayStore(
      () => storage,
      3,
      'tapa',
      () => now,
    );
    const first = { session_id: 17, grid: [[1]] };
    const second = { session_id: 17, grid: [[0]] };
    expect(store.save(first, now).ok).toBe(true);
    expect(store.remove(17).ok).toBe(true);
    expect(storage.length).toBe(0);

    const peer = createReplayStore(
      () => storage,
      3,
      'tapa',
      () => now,
    );
    expect(peer.save(second, now).ok).toBe(true);
    expect(store.list().value.map((r) => r.payload)).toEqual([second]);
  });

  test('listUserPendingReplays 按账号汇总本设备待提交街机录像并清理过期项', () => {
    const storage = replayStorage();
    let now = 2000;
    createReplayStore(
      () => storage,
      10,
      'snake',
      () => now,
    ).save({ session_id: 1, steps: 5 }, 1000);
    createReplayStore(
      () => storage,
      10,
      'tetris',
      () => now + 10,
    ).save({ session_id: 2, score: 100 }, 1500);
    createReplayStore(
      () => storage,
      20,
      'snake',
      () => now,
    ).save({ session_id: 3, steps: 8 }, 1000);
    storage.setItem('game-replay:v1:10:dino:99', '{corrupt');
    const malformed = {
      version: 1,
      userId: 10,
      game: 'battleship',
      sessionId: 7,
      savedAt: { toString: null, valueOf: null },
      startedAt: 1000,
      expiresAt: 1000 + REPLAY_TTL_MS,
      payload: { session_id: 7 },
    };
    storage.setItem(
      'game-replay:v1:10:battleship:7',
      JSON.stringify(malformed),
    );
    storage.setItem(
      'game-replay:v1:10:starbattle:8',
      JSON.stringify({
        ...malformed,
        game: 'starbattle',
        sessionId: { toString: null },
      }),
    );

    const user10 = listUserPendingReplays(
      () => storage,
      10,
      () => now,
    );
    expect(user10.ok).toBe(true);
    expect(storage.getItem('game-replay:v1:10:battleship:7')).toBeNull();
    expect(storage.getItem('game-replay:v1:10:starbattle:8')).toBeNull();
    expect(user10.value.map((r) => `${r.game}:${r.sessionId}`)).toEqual([
      'snake:1',
      'tetris:2',
    ]);
    expect(
      listUserPendingReplays(
        () => storage,
        20,
        () => now,
      ).value.map((r) => `${r.game}:${r.sessionId}`),
    ).toEqual(['snake:3']);
    // 过期后只清理过期项，其他未过期项仍保留。
    now = 1000 + REPLAY_TTL_MS + 1;
    expect(
      listUserPendingReplays(
        () => storage,
        10,
        () => now,
      ).value.map((r) => `${r.game}:${r.sessionId}`),
    ).toEqual(['tetris:2']);
  });
});
