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

import React from 'react';
import axios from 'axios';
import {
  accountId,
  contextUserId,
  requestGame,
  storedUserId,
  useGameAccount,
} from './request';
import { expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/lighthouses/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { LighthousesIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import { setUserData } from '../../../helpers/data';
import {
  analyze,
  emptyGrid,
  parseDraft,
  validReplay,
  restoreMarks,
  publicBoard,
  validSession,
  validInfo,
  validState,
  generate,
  validPuzzle,
  validReceipt,
  validRewardView,
  verify,
} from './engine';
import LighthousesGame from './LighthousesGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test('matches Go at level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    const total = puzzle.clues.flat().filter((v) => v >= 0).length;
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      conflicts: new Set(),
      total,
      satisfied: total,
    });
  });
}

test('generated boards require at least one ship even when the first clues are zero', () => {
  for (const [level, seed] of [
    [1, 10],
    [2, 4],
    [3, 63],
    [2, 1510],
  ]) {
    const { puzzle, solution } = generate(level, seed);
    expect(verify(puzzle, solution)).toBe(true);
    expect(verify(puzzle, emptyGrid(puzzle.size))).toBe(false);
  }
});

function fleet(...cells) {
  const grid = emptyGrid(5);
  for (const v of cells) grid[Math.floor(v / 5)][v % 5] = 1;
  return grid;
}

const session = {
  session_id: 18,
  level: 1,
  size: 5,
  clues: emptyGrid(5).map((row) => row.fill(-1)),
};
session.clues[2][2] = 1;
const solution = { size: 5, grid: fleet(2) };
const alternate = { size: 5, grid: fleet(14, 20) };
const blank = { board: publicBoard(session), grid: emptyGrid(5) };
const solved = { board: blank.board, grid: solution.grid };
const receipt = {
  session_id: 18,
  score: 1,
  best_score: 1,
  reward: 0,
  balance: 3,
  limited_by: '',
  free_daily_limit: 10,
  progress: {
    plays_today: 1,
    rewards_today: 0,
    ip_rewards_today: 0,
    earned_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    seconds_today: 25,
    pending_reward: 0,
  },
  rule: {
    daily_rewards: 1,
    tiers: [{ score: 2, coins: 1 }],
    min_seconds_per_coin: 180,
  },
};

const answer = { session_id: 18, ...solution };

test('ships and intervening towers never block sight, and clues include zero', () => {
  const clues = emptyGrid(5).map((row) => row.fill(-1));
  const puzzle = { ...session, clues };
  clues[0][0] = 4;
  expect(verify(puzzle, fleet(2, 4, 10, 20))).toBe(true);
  expect(verify(puzzle, fleet(2, 10, 20))).toBe(false);
  clues[0][0] = 1;
  clues[0][2] = 1;
  expect(verify(puzzle, fleet(4))).toBe(true);
  expect(verify(puzzle, fleet(4, 20))).toBe(false);
  clues[0][2] = 0;
  expect(verify(puzzle, fleet(4))).toBe(false);
  expect(verify(puzzle, fleet(10))).toBe(true);
  clues[0][0] = 0;
  expect(verify(puzzle, fleet())).toBe(true);
  expect(verify(puzzle, fleet(24))).toBe(true);
});

test('a lighthouse one square from both edges only has two usable rays', () => {
  const clues = emptyGrid(5).map((row) => row.fill(-1));
  clues[1][1] = 3;
  expect(validPuzzle({ ...session, clues })).toBe(false);
  clues[1][1] = 2;
  expect(verify({ ...session, clues }, fleet(8, 16))).toBe(true);
});

test('every public solution works, but no ship may touch a ship or tower even diagonally', () => {
  for (const grid of [solution.grid, alternate.grid, fleet(10), fleet(22)]) {
    expect(verify(session, grid)).toBe(true);
  }
  for (const grid of [
    fleet(12),
    fleet(7),
    fleet(2, 16),
    fleet(2, 3),
    fleet(2, 8),
    fleet(2, 14),
    fleet(6),
  ]) {
    expect(verify(session, grid)).toBe(false);
  }
  expect(analyze(session, fleet(2, 16))).toMatchObject({
    nearTower: true,
    adjacent: false,
    satisfied: 1,
    solved: false,
  });
  expect(analyze(session, fleet(2, 3))).toMatchObject({
    nearTower: false,
    adjacent: true,
    satisfied: 1,
    solved: false,
  });
});

test('strict binary answers, bounded sessions, pencil marks and puzzle-bound drafts', () => {
  expect(validSession(session)).toBe(true);
  expect(restoreMarks(session, solved)).toEqual(solution.grid);
  expect(restoreMarks({ ...session, clues: fleet(0) }, solved)).toEqual(
    blank.grid,
  );
  expect(validReplay({ ...answer, extra: true })).toBe(false);
  expect(validReplay({ ...answer, grid: blank.grid })).toBe(true);
  expect(validReplay({ ...answer, grid: fleet(0, 1) })).toBe(false);
  expect(validReplay({ ...answer, grid: fleet(1, 5) })).toBe(false);
  for (const bad of [
    null,
    -0,
    0.5,
    '0',
    NaN,
    Infinity,
    -1,
    3,
    false,
    undefined,
  ]) {
    const grid = structuredClone(solution.grid);
    grid[0][0] = bad;
    expect(verify(session, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(restoreMarks(session, { ...solved, grid })).toEqual(blank.grid);
  }
  const marks = structuredClone(solved);
  marks.grid[0][0] = 2;
  expect(restoreMarks(session, marks)).toEqual(marks.grid);
  expect(analyze(session, marks.grid).solved).toBe(true);
  expect(verify(session, marks.grid)).toBe(false);
  expect(validReplay({ ...answer, grid: marks.grid })).toBe(false);
  for (const v of [1, 2]) {
    marks.grid[2][2] = v;
    expect(parseDraft({ session_id: 18, marks })).toBeNull();
    expect(analyze(session, marks.grid).solved).toBe(false);
  }
  for (const clues of [
    null,
    [],
    Array(5),
    emptyGrid(5).map((row) => row.fill(-1)),
    [Array(5), ...fleet(0).slice(1)],
    [[], ...fleet(0).slice(1)],
  ]) {
    expect(validPuzzle({ ...session, clues })).toBe(false);
    expect(verify(session, clues)).toBe(false);
  }
  for (const value of [-0, -2, 0.5, 9, 25, '5', null]) {
    const clues = fleet(1);
    clues[0][0] = value;
    expect(validPuzzle({ ...session, clues })).toBe(false);
  }
  for (const patch of [{ size: 7 }, { level: 0 }, { level: '1' }, { level: 2 }])
    expect(validPuzzle({ ...session, ...patch })).toBe(false);
  for (const id of [0, -1, '18', 0.5, 2 ** 53]) {
    expect(validSession({ ...session, session_id: id })).toBe(false);
    expect(validReplay({ ...answer, session_id: id })).toBe(false);
  }
});

test('reward views accept disabled payouts and fractional coins but reject incomplete or unusable rules', () => {
  const rule = {
    daily_rewards: 0,
    min_seconds_per_coin: 0,
    tiers: [{ score: 2, coins: 0.01 }],
  };
  const progress = {
    earned_today: 0,
    plays_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    seconds_today: 0,
    rewards_today: 0,
    ip_rewards_today: 0,
    pending_reward: 0,
  };
  const view = {
    balance: 0,
    best_score: 0,
    free_daily_limit: 0,
    rule,
    progress,
  };
  expect(validRewardView(view)).toBe(true);
  for (const tiers of [null, [], [null], 'bad', [{ score: 4, coins: 1 }]]) {
    expect(validRewardView({ ...view, rule: { ...rule, tiers } })).toBe(false);
  }
  expect(validRewardView({ ...view, progress: {} })).toBe(false);
  expect(validRewardView({ ...view, balance: null })).toBe(false);
  for (const malformed of [
    null,
    { ...view, rule: null },
    { ...view, progress: null },
    { ...view, rule: undefined },
    { ...view, progress: undefined },
  ])
    expect(validRewardView(malformed)).toBe(false);
  const receipt = {
    ...view,
    session_id: 18,
    score: 1,
    best_score: 1,
    reward: 0,
    limited_by: '',
    progress: {
      ...progress,
      plays_today: 1,
      free_earned_today: 0,
      ip_free_earned_today: 0,
    },
  };
  const payload = { session_id: 18, ...solution };
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const patch of [
    { session_id: 19 },
    { score: 2, best_score: 2 },
    { best_score: 0 },
    { balance: -1 },
    { reward: -0 },
    { limited_by: 'unknown' },
    { detail: {} },
    { progress: { ...progress, seconds_today: undefined } },
    { progress: { ...receipt.progress, pending_reward: -0.5 } },
    { rule: { ...rule, tiers: [...rule.tiers, ...rule.tiers] } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'lighthouses')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'lighthouses').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).lighthouses).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.lighthouses.name',
  });
  expect(getGameLevelNames((k) => k).lighthouses).toEqual([
    'games.lighthouses.easy',
    'games.lighthouses.medium',
    'games.lighthouses.hard',
  ]);
  expect(GAME_ICONS.lighthouses).toBe(LighthousesIcon);
  expect(GAME_PAGES.lighthouses).toBeDefined();
});

function mountGame(props, options) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <LighthousesGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.lighthouses.' + key)),
    cell: (n) => tree.root.findByProps({ 'data-cell': n }),
    board: () => tree.root.findByProps({ role: 'grid' }),
    unmount: () => act(() => tree.unmount()),
  };
}
test('unmounting retires a delayed start or finish before it can save or leave a round', async () => {
  for (const finish of [false, true]) {
    let release,
      writes = 0,
      leaves = 0;
    const delayed = new Promise((done) => {
      release = done;
    });
    const game = mountGame({
      onResume: async () =>
        finish ? { data: session, marks: solved } : delayed,
      onFinish: async () => delayed,
      onProgress: () => {
        writes++;
      },
      onLeave: () => {
        leaves++;
      },
    });
    if (finish) await act(async () => game.button('resume').props.onClick());
    let response;
    act(() => {
      response = game.button(finish ? 'finish' : 'resume').props.onClick();
    });
    game.unmount();
    release(finish ? { expired: true } : { data: session });
    await response;
    expect(writes).toBe(finish ? 1 : 0);
    expect(leaves).toBe(0);
  }
});

test('double start and submit are locked, uncertain retries send only the exact original answer', async () => {
  const sent = [];
  let starts = 0;
  const game = mountGame({
    onResume: async () => {
      starts++;
      return { data: session, marks: solved };
    },
    onFinish: async (payload) => {
      sent.push(payload);
      if (sent.length === 1) return { network: true };
      return { data: receipt };
    },
  });
  for (const key of ['resume', 'finish']) {
    const click = game.button(key).props.onClick;
    await act(async () => {
      await Promise.all([click(), click()]);
    });
  }
  expect(starts).toBe(1);
  expect(sent).toEqual([{ session_id: 18, ...solution }]);
  expect(game.cell(1).props['aria-disabled']).toBe(true);
  expect(game.button('undo').props.disabled).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(sent).toEqual(Array(2).fill({ session_id: 18, ...solution }));
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('a definitive refusal leaves the answer editable and expiry retires the board', async () => {
  let count = 0;
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async () =>
      ++count === 1 ? { error: 'early' } : { expired: true },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  expect(game.cell(1).props['aria-disabled']).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('lighthouses:v1:31', initial);
  const events = new EventTarget();
  let hook,
    tree,
    readable = true,
    fail = false,
    full = false;
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => {
      if (full) throw new Error('QuotaExceededError');
      disk.set(key, value);
    },
    removeItem: (key) => disk.delete(key),
  };
  const config = {
    storage: () => storage,
    events,
    locks,
    getUserId,
    read: (key, limit) => {
      if (!readable) return { ok: false, value: null };
      return readGameStorage(key, limit, () => storage);
    },
    write: (key, value) => {
      if (fail) return { ok: false };
      storage.setItem(key, JSON.stringify(value));
      return { ok: true };
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function TestDraft({ userId = 31 }) {
    hook = usePuzzleStorage(
      userId,
      'lighthouses',
      parseDraft,
      validReplay,
      config,
    );
    return null;
  }
  act(() => {
    tree = create(<TestDraft />);
  });
  return {
    disk,
    hook: () => hook,
    account: (userId) => act(() => tree.update(<TestDraft userId={userId} />)),
    blockReads: () => {
      readable = false;
    },
    fillQuota: () => {
      full = true;
    },
    fail: () => {
      fail = true;
    },
    sync: (key) =>
      act(() => {
        events.dispatchEvent(
          Object.assign(new Event('storage'), {
            key,
            newValue: storage.getItem(key),
          }),
        );
      }),
    close: () => act(() => tree.unmount()),
  };
}

test('a menu observes new notes without reloading and unreadable storage is never overwritten', () => {
  const h = storageHarness();
  const key = 'lighthouses:v1:31';
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  act(() => h.hook().leave());
  const next = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, next);
  h.sync(key);
  expect(h.hook().revision).toBe(0);
  expect(h.hook().open(18)).toEqual(solved);
  h.blockReads();
  act(() => h.hook().save(18, blank));
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(18)).toEqual(blank);
  act(() => h.hook().clear(18));
  expect(h.disk.get(key)).toBe(next);
  h.close();
});

test('a stale tab cannot overwrite new notes, clear a newer session or resurrect a deleted draft', () => {
  const h = storageHarness();
  const key = 'lighthouses:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() =>
    old.save(18, {
      ...blank,
      grid: alternate.grid,
    }),
  );
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().revision).toBe(1);
  expect(h.hook().open(18)).toEqual(solved);
  h.disk.delete(key);
  h.sync(key);
  act(() => old.save(18, blank));
  expect(h.disk.has(key)).toBe(false);
  h.disk.set(key, JSON.stringify({ session_id: 22, marks: blank }));
  h.sync(key);
  act(() => old.clear(18));
  expect(h.hook().open(18)).toBeNull();
  expect(h.hook().open(22)).toEqual(blank);
  const rev = h.hook().revision;
  h.sync('lighthouses:v1:10');
  expect(h.hook().revision).toBe(rev);
  h.close();
});

test('failed persistence keeps unsaved edits and recovered replays reject extra fields', () => {
  const h = storageHarness();
  h.fail();
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  expect(h.hook().warning).toBe(true);
  act(() => h.hook().leave());
  expect(h.hook().open(18)).toEqual(blank);
  const store = h.hook().store.current;
  store.save({ session_id: 23, ...solution, score: 3 }, Date.now());
  store.save({ session_id: 24, ...solution }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:lighthouses:24';
  h.disk.delete(key);
  h.sync(key);
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});

test('truncated and structurally invalid drafts recover using only the new board', () => {
  for (const initial of [
    '{"session_id":18,"marks":[',
    '{"session_id":17,"session_id":18,"marks":' + JSON.stringify(blank) + '}',
    JSON.stringify({ session_id: 18, marks: blank }).replace('[0,', '[-0,'),
    JSON.stringify({ session_id: 18, marks: blank }) + ' '.repeat(100000),
    '{"session_id":18,"marks":' +
      '['.repeat(10000) +
      '0' +
      ']'.repeat(10000) +
      '}',
    JSON.stringify({ session_id: 18, marks: { ...blank, grid: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('lighthouses:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'lighthouses:v1:31';
  const locks = {
    request: async (name, callback) => {
      queue.push([name, callback]);
    },
  };
  const h = storageHarness({ locks });
  const latest = solved;
  h.hook().open(18);
  act(() => {
    h.hook().save(18, blank);
    h.hook().save(18, latest);
  });
  expect(queue[0][0]).toBe(key);
  act(() => queue.shift()[1]());
  expect(h.disk.has(key)).toBe(false);
  act(() => queue.shift()[1]());
  expect(JSON.parse(h.disk.get(key)).marks).toEqual(latest);
  act(() => h.hook().save(18, blank));
  h.disk.delete(key);
  act(() => queue.shift()[1]());
  expect(h.disk.has(key)).toBe(false);
  expect(h.hook().revision).toBe(1);
  h.hook().open(19);
  act(() => h.hook().save(19, latest));
  h.close();
  act(() => queue.shift()[1]());
  expect(h.disk.has(key)).toBe(false);
});

test('delayed replay responses cannot replace or erase another tab’s solution', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:lighthouses:18';
  const first = { session_id: 18, ...solution };
  const second = { session_id: 18, ...alternate };
  const resolve = h.hook().beginReplay(first, false);
  const other = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: second,
  });
  h.disk.set(key, other);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([second]);
  act(() => {
    expect(h.hook().beginReplay(first, false)).toBeNull();
  });
  expect(h.disk.get(key)).toBe(other);
  const recover = h.hook().beginReplay(second, true);
  act(() => {
    expect(recover()).toBe(true);
    h.hook().refresh();
  });
  expect(h.disk.has(key)).toBe(false);
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('switching users retires pending, active and queued writes even with matching session IDs', () => {
  const queued = [];
  const h = storageHarness({
    locks: { request: async (_, run) => queued.push(run) },
  });
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  old.store.current.save({ session_id: 42, ...solution }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set('lighthouses:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('lighthouses:v1:31')).toBe(false);
  expect(h.disk.get('lighthouses:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:lighthouses:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('lighthouses:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:lighthouses:';
  const store = h.hook().store.current;
  store.save({ session_id: 18, ...solution }, Date.now());
  const record = JSON.parse(h.disk.get(prefix + 18));
  const replacement = {
    ...record,
    payload: { session_id: 18, ...alternate },
  };
  h.disk.set(prefix + 18, JSON.stringify(replacement));
  h.sync(prefix + 18);
  expect(h.hook().pending).toEqual([replacement]);
  for (const [id, override] of [
    [19, { savedAt: { toString: null, valueOf: null } }],
    [25, { savedAt: -1 }],
    [26, { savedAt: record.startedAt - 1 }],
    [27, { savedAt: 0.5 }],
    [28, { savedAt: record.startedAt + 86400000 }],
    [20, { extra: 'x'.repeat(100000) }],
    [21, { startedAt: 1e100, expiresAt: 1e100 }],
    [22, { sessionId: 18 }],
  ]) {
    h.disk.set(
      prefix + id,
      JSON.stringify({
        ...record,
        sessionId: id,
        payload: { session_id: id, ...solution },
        ...override,
      }),
    );
    h.sync(prefix + id);
    expect(h.hook().pending).toEqual([replacement]);
    expect(h.disk.has(prefix + id)).toBe(false);
  }
  h.hook().open(30);
  h.disk.clear();
  h.sync(null);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().revision).toBe(1);
  h.close();
});

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:lighthouses:18';
  const payload = { session_id: 18, ...solution };
  h.hook().store.current.save(payload, Date.now() - 100);
  act(() => {
    h.hook().refresh();
  });
  const queued = h.hook().beginReplay(h.hook().pending[0].payload, true);
  const record = JSON.parse(h.disk.get(key));
  const newer = JSON.stringify({
    ...record,
    startedAt: record.startedAt - 1,
    expiresAt: record.expiresAt - 1,
  });
  h.disk.set(key, newer);
  await act(async () => queue.shift()());
  expect(await queued).toBeNull();
  expect(h.disk.get(key)).toBe(newer);
  h.close();
});

test('a first submit or memory-only retry cannot take over a matching replay from another tab', () => {
  const key = 'game-replay:v1:31:lighthouses:18';
  const payload = { session_id: 18, ...solution };
  for (const retry of [false, true]) {
    const h = storageHarness();
    h.hook().open(18);
    if (retry) {
      h.fillQuota();
      act(() => {
        expect(h.hook().beginReplay(payload, false)).toBeFunction();
      });
      expect(h.disk.has(key)).toBe(false);
    }
    // Another tab persisted the same answer before the storage event arrived.
    const startedAt = Date.now() - 100;
    const record = JSON.stringify({
      version: 1,
      userId: 31,
      game: 'lighthouses',
      sessionId: 18,
      startedAt,
      expiresAt: startedAt + 7200000,
      savedAt: startedAt,
      payload,
    });
    h.disk.set(key, record);
    act(() => {
      expect(h.hook().beginReplay(payload, retry)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(record);
    expect(h.hook().pending).toEqual([JSON.parse(record)]);
    act(() => {
      const resolve = h.hook().beginReplay(payload, true);
      expect(resolve()).toBe(true);
    });
    expect(h.disk.has(key)).toBe(false);
    h.close();
  }
});

test('receipt cleanup waiting for a lock retires with its account or component', async () => {
  for (const switchUser of [false, true]) {
    const queue = [];
    const h = storageHarness({
      initial: JSON.stringify({
        session_id: 18,
        marks: solved,
      }),
      locks: {
        request: (_, run) =>
          new Promise((resolve) => queue.push(() => resolve(run()))),
      },
    });
    h.hook().open(18);
    const pending = h
      .hook()
      .beginReplay({ session_id: 18, ...solution }, false);
    await act(async () => queue.shift()());
    const acknowledge = await pending;
    const saved = new Map(h.disk);
    const cleanup = acknowledge({ clearDraft: true });
    if (switchUser) h.account(32);
    else h.close();
    await act(async () => queue.shift()());
    expect(await cleanup).toBeNull();
    expect(h.disk).toEqual(saved);
    if (switchUser) h.close();
  }
});

test('a changed HTTP account retires queued writes before React receives the storage event', async () => {
  let owner = 31;
  const queue = [];
  const h = storageHarness({
    getUserId: () => owner,
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  h.hook().open(18);
  h.hook().save(18, solved);
  const queued = h.hook().beginReplay({ session_id: 18, ...solution }, false);
  owner = 32;
  await act(async () => {
    for (const run of queue) run();
  });
  expect(await queued).toBeNull();
  expect(h.hook().unchanged()).toBe(false);
  expect(h.disk.size).toBe(0);
  h.close();
});

test('an explicit read limit cannot relax the puzzle record limit', () => {
  const storage = () => ({
    getItem: () => JSON.stringify({ data: 'x'.repeat(2048) }),
  });
  for (const key of ['lighthouses:v1:31', 'game-replay:v1:31:lighthouses:18']) {
    expect(readGameStorage(key, 4096, storage).ok).toBe(false);
  }
  expect(readGameStorage('user', 4096, storage).ok).toBe(true);
});

test('invalid contexts and throwing or revoked account objects cannot open a session', () => {
  const broken = {
    get id() {
      throw new Error('getter');
    },
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const user of [
    undefined,
    null,
    '31',
    [],
    { id: '31' },
    Object.create({ id: 31 }),
    {
      get id() {
        return 31;
      },
    },
    new Proxy({ id: 32 }, { get: () => 31 }),
    broken,
    revoked.proxy,
    new Proxy(
      { id: 31 },
      {
        get() {
          throw Error();
        },
      },
    ),
  ]) {
    expect(accountId(user)).toBeNull();
    expect(contextUserId([{ user }])).toBeNull();
  }
  expect(
    contextUserId([
      {
        get user() {
          throw new Error('retired');
        },
      },
    ]),
  ).toBeNull();
  expect(contextUserId(revoked.proxy)).toBeNull();
  expect(contextUserId([{ user: { id: 31 } }])).toBe(31);
});
test('invalid owners and late 401 responses cannot submit or clear another login', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let user = null;
  const storage = {
    getItem: () => user,
    removeItem: () => {
      user = null;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
  try {
    let dispatches = 0;
    const gate = Promise.withResolvers();
    const api = axios.create({
      adapter: async (config) => {
        dispatches++;
        expect(config.skipErrorHandler).toBe(true);
        expect(config.headers.get('New-API-User')).toBe('31');
        await gate.promise;
        throw { response: { status: 401 } };
      },
    });
    api.interceptors.request.use((config) => {
      config.headers.set('New-API-User', storedUserId());
      return config;
    });
    const submit = () =>
      requestGame(api, 31, (k) => k, '/api/game/lighthouses/submit', {
        body: answer,
      });
    for (const id of [null, {}, [31], '31', -1, 0, 1.1, 2 ** 53]) {
      user = JSON.stringify({ id });
      expect(storedUserId()).toBeNull();
      expect((await submit()).network).toBe(true);
    }
    user = '{"id":31}';
    const switched = submit();
    user = '{"id":32}';
    expect((await switched).network).toBe(true);
    expect(dispatches).toBe(0);
    user = '{"id":31}';
    const delayed = submit();
    await Promise.resolve();
    await Promise.resolve();
    expect(dispatches).toBe(1);
    user = '{"id":32}';
    gate.resolve();
    expect(await delayed).toEqual({
      network: true,
      error: 'games.lighthouses.changed',
    });
    expect(storedUserId()).toBe(32);
    user = '{"id":31}';
    expect((await submit()).auth).toBe(true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('an owner reader that throws retires the request without sending it', async () => {
  let dispatched = false;
  const api = axios.create({
    adapter: async () => {
      dispatched = true;
      return { data: { success: true, data: {} }, status: 200, headers: {} };
    },
  });
  const result = await requestGame(api, 31, (key) => key, '/submit', {
    body: answer,
    getUserId: () => {
      throw new Error('storage revoked');
    },
  });
  expect(result).toEqual({
    error: 'games.lighthouses.changed',
    network: true,
  });
  expect(dispatched).toBe(false);
});

test('an offline restart keeps the current puzzle and uses a neutral retry message', async () => {
  const api = axios.create({
    adapter: async () => {
      throw new Error('offline');
    },
  });
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onStart: (level) =>
      requestGame(api, 31, (key) => key, '/start', {
        body: { level },
        getUserId: () => 31,
      }),
  });
  await act(async () => game.button('start').props.onClick());
  await act(async () => game.button('confirm').props.onClick());
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    '网络异常，请稍后重试',
  ]);
  await act(async () => game.button('resume').props.onClick());
  expect(game.cell(2).props['data-mark']).toBe(1);
  expect(game.button('finish')).toBeDefined();
  game.unmount();
});

test('only a definite refusal can retire a pending submission', async () => {
  for (const [status, message, network] of [
    [400, 'invalid grid', false],
    [400, {}, true],
    [403, '  ', true],
    [408, 'timeout', true],
    [503, 'retry', true],
  ]) {
    const api = axios.create({
      headers: { 'New-API-User': '31' },
      adapter: async () => {
        throw { response: { status, data: { message } } };
      },
    });
    const result = await requestGame(api, 31, (key) => key, '/submit', {
      body: answer,
      getUserId: () => 31,
    });
    expect(result.network).toBe(network);
    expect(typeof result.error).toBe('string');
  }
});

function memoryStorage(disk) {
  return {
    get length() {
      return disk.size;
    },
    key: (index) => [...disk.keys()][index],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
}

test('the first mismatched account read retires a live board and preserves the original pending result', async () => {
  const disk = new Map([['user', '{"id":31}']]);
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: memoryStorage(disk),
  };
  const original = {};
  for (const [key, value] of Object.entries(globals)) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let tree, draft, account;
  function Board({ getUserId }) {
    draft = usePuzzleStorage(31, 'lighthouses', parseDraft, validReplay, {
      getUserId,
    });
    return <section />;
  }
  function Page() {
    account = useGameAccount(31);
    return account.owner === 31 ? (
      <Board key={account.epoch} getUserId={account.getUserId} />
    ) : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    const firstLogin = account.getUserId;
    const sessionStorage = memoryStorage(new Map());
    act(() => {
      for (const key of ['user', null]) {
        window.dispatchEvent(
          Object.assign(new Event('storage'), {
            key,
            newValue: null,
            storageArea: sessionStorage,
          }),
        );
      }
    });
    expect(firstLogin()).toBe(31);
    // A delayed storage event still retires the old login even though the
    // following write has already restored the original numeric ID.
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'user',
          newValue: '{"id":32}',
          storageArea: globals.localStorage,
        }),
      );
    });
    expect(firstLogin()).toBeNull();
    const originalLogin = account.getUserId;
    expect(originalLogin()).toBe(31);
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(account.getUserId()).toBe(31);
    expect(originalLogin()).toBeNull();
    // The app's own same-tab login event must work without a frame or
    // a later focus, input or network event to reveal the account change.
    act(() => setUserData({ id: 32 }));
    expect(tree.toJSON()).toBeNull();
    act(() => setUserData({ id: 31 }));
    expect(tree.toJSON()).not.toBeNull();
    draft.open(18);
    act(() => draft.save(18, solved));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:lighthouses:18';
    const pending = disk.get(key);
    expect(JSON.parse(pending).payload).toEqual(answer);
    const sent = Promise.withResolvers();
    const response = Promise.withResolvers();
    const api = axios.create({
      headers: { 'New-API-User': '31' },
      adapter: () => {
        sent.resolve();
        return response.promise;
      },
    });
    const submit = requestGame(api, 31, (key) => key, '/submit', {
      body: answer,
      getUserId: account.getUserId,
    });
    await sent.promise;
    disk.set('user', '{"id":32}');
    await act(async () => {
      response.reject({ response: { status: 401 } });
      expect((await submit).network).toBe(true);
    });
    expect(tree.toJSON()).toBeNull();
    expect(await resolve({ clearDraft: true })).toBeNull();
    expect(disk.get('user')).toBe('{"id":32}');
    expect(disk.get(key)).toBe(pending);
    expect(JSON.parse(disk.get('lighthouses:v1:31')).marks).toEqual(solved);
    expect(disk.has('lighthouses:v1:32')).toBe(false);
    for (const raw of [
      '{"id":{}}',
      '{"id":[31]}',
      '{',
      '{"id":32}',
      '{"id":32,"id":31}',
      '{"id":31.0000000000000001}',
    ]) {
      disk.set('user', '{"id":31}');
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(tree.toJSON()).not.toBeNull();
      disk.set('user', raw);
      act(() => {
        draft.unchanged();
      });
      expect(tree.toJSON()).toBeNull();
      expect(disk.get(key)).toBe(pending);
    }
    disk.set('user', '{"id":31}');
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user' }),
      );
    });
    expect(draft.pending.map((r) => r.payload)).toEqual([answer]);
    // Only the asynchronous HTTP interceptor observes B. By the time the
    // request transform runs, storage already contains A again.
    const preInterceptor = account.getUserId;
    let dispatched = false;
    const intercepted = axios.create({
      adapter: async () => {
        dispatched = true;
        throw { response: { status: 401 } };
      },
    });
    intercepted.interceptors.request.use((config) => {
      disk.set('user', '{"id":32}');
      config.headers.set('New-API-User', storedUserId());
      disk.set('user', '{"id":31}');
      return config;
    });
    await act(async () => {
      const result = await requestGame(intercepted, 31, (k) => k, '/submit', {
        body: answer,
        getUserId: preInterceptor,
      });
      expect(result.network).toBe(true);
    });
    expect(dispatched).toBe(false);
    expect(preInterceptor()).toBeNull();
    expect(account.getUserId()).toBe(31);
    expect(disk.get(key)).toBe(pending);
    disk.delete('user');
    act(() => {
      window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
    });
    expect(tree.toJSON()).toBeNull();
  } finally {
    act(() => tree?.unmount());
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'lighthouses',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [5, 6, 7].map((size, i) => ({ level: i + 1, size })),
    play_turnstile: { required: false, site_key: '' },
    game_day: '2026-12-25',
    server_time: 1798156800,
    day_ends_at: 1798243200,
  };
  expect(validInfo(info)).toBe(true);
  expect(validState({ session })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  expect(validState({})).toBe(false);
  for (const field of ['detail', 'solution', 'seed']) {
    expect(validInfo({ ...info, [field]: 1 })).toBe(false);
    expect(validState({ session, [field]: 1 })).toBe(false);
    expect(validState({ session: { ...session, [field]: 1 } })).toBe(false);
    expect(validReceipt({ ...receipt, [field]: 1 }, answer)).toBe(false);
  }
  expect(validInfo({ ...info, levels: info.levels.toReversed() })).toBe(false);
  expect(validInfo({ ...info, play_turnstile: null })).toBe(false);
});

test('an incomplete receipt keeps the original answer locked until a verified retry', async () => {
  const sent = [];
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async (payload) => {
      sent.push(payload);
      return {
        data: sent.length === 1 ? { ...receipt, progress: null } : receipt,
      };
    },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  expect(game.cell(1).props['aria-disabled']).toBe(true);
  expect(game.button('again')).toBeUndefined();
  await act(async () => game.button('retry').props.onClick());
  expect(game.button('again')).toBeDefined();
  expect(sent).toEqual([answer, answer]);
  game.unmount();
});

test('a throwing Web Locks getter falls back to checked writes and warns', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      get locks() {
        throw Error('denied');
      },
    },
  });
  let h;
  try {
    h = storageHarness();
    h.hook().open(18);
    act(() => h.hook().save(18, solved));
    expect(h.hook().warning).toBe(true);
    expect(JSON.parse(h.disk.get('lighthouses:v1:31')).marks).toEqual(solved);
    h.disk.set(
      'lighthouses:v1:31',
      JSON.stringify({ session_id: 22, marks: blank }),
    );
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('lighthouses:v1:31')).session_id).toBe(22);
  } finally {
    h?.close();
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});

test('ship toggle, sea note, keyboard, IME, undo, redo and reset', async () => {
  let saved;
  const revealed = [];
  const game = mountGame(
    {
      onStart: async () => ({ data: session }),
      onProgress: (_, marks) => (saved = marks),
    },
    {
      createNodeMock: ({ props }) =>
        props.role === 'grid'
          ? {
              querySelector: (selector) => ({
                focus() {},
                scrollIntoView: () => revealed.push(selector),
              }),
            }
          : null,
    },
  );
  await act(async () => game.button('start').props.onClick());
  const click = (n) => act(() => game.cell(n).props.onClick({ detail: 0 }));
  const key = (n, key, props = {}) =>
    act(() =>
      game.cell(n).props.onKeyDown({ key, preventDefault() {}, ...props }),
    );
  click(0);
  expect(saved.grid[0][0]).toBe(1);
  click(0);
  expect(saved.grid[0][0]).toBe(0);
  act(() =>
    game.cell(0).props.onKeyDown({ key: 'ContextMenu', preventDefault() {} }),
  );
  expect(saved.grid[0][0]).toBe(2);
  click(12);
  key(12, '1');
  expect(saved.grid[2][2]).toBe(0);
  expect(game.cell(12).props['aria-readonly']).toBe(true);
  expect(game.cell(12).props['aria-selected']).toBe(true);
  for (let i = 0; i < 25; i++) {
    expect(!!game.cell(i).props['data-target']).toBe(
      [2, 7, 10, 11, 13, 14, 17, 22].includes(i),
    );
  }
  act(() => game.cell(0).props.onFocus());
  expect(game.cell(2).props['data-target']).toBeUndefined();
  expect(game.cell(12).findByType('b').children).toEqual(['−']);
  for (const props of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    key(0, 'ArrowDown', props);
    key(0, 'Delete', props);
    act(() =>
      game.root
        .findByType('section')
        .props.onKeyDown({ ctrlKey: true, key: 'z', ...props }),
    );
    expect(game.cell(0).props.tabIndex).toBe(0);
    expect(saved.grid[0][0]).toBe(2);
  }
  expect(revealed).toEqual([]);
  key(0, 'd');
  expect(game.cell(1).props.tabIndex).toBe(0);
  key(1, 'ArrowDown');
  expect(game.cell(6).props.tabIndex).toBe(0);
  expect(revealed).toEqual(['[data-cell="1"]', '[data-cell="6"]']);
  key(6, '1');
  key(7, ' ');
  for (const cell of [6, 7])
    expect(game.cell(cell).props['aria-invalid']).toBe(true);
  key(7, '0');
  key(7, '2');
  key(6, 'Enter', { shiftKey: true });
  act(() => game.button('reset').props.onClick());
  expect(saved.grid).toEqual(blank.grid);
  act(() => game.button('undo').props.onClick());
  expect(saved.grid[1].slice(1, 3)).toEqual([2, 2]);
  act(() => game.button('redo').props.onClick());
  expect(saved.grid).toEqual(blank.grid);
  game.unmount();
});

test('an alternate keyboard solution sends only the public answer', async () => {
  const sent = [];
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (body) => {
      sent.push(body);
      return { data: receipt };
    },
  });
  await act(async () => game.button('start').props.onClick());
  act(() =>
    game.cell(0).props.onKeyDown({ key: 'ContextMenu', preventDefault() {} }),
  );
  act(() =>
    alternate.grid.flat().forEach((value, i) => {
      if (value)
        game
          .cell(i)
          .props.onKeyDown({ key: String(value), preventDefault() {} });
    }),
  );
  await act(async () => game.button('finish').props.onClick());
  expect(game.cell(12).findByType('b').children).toEqual(['✓']);
  expect(sent).toEqual([{ session_id: 18, ...alternate }]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('a brush follows a shifted board, clips exits, and stops on undo or a size change', async () => {
  let saved;
  const rect = { left: 10, top: 0, width: 300, height: 300 };
  const released = [];
  const game = mountGame(
    {
      onStart: async () => ({ data: session }),
      onProgress: (_, marks) => (saved = marks),
    },
    {
      createNodeMock: ({ props }) =>
        props.role === 'grid'
          ? {
              getBoundingClientRect: () => ({ ...rect }),
              setPointerCapture() {},
              releasePointerCapture: (id) => released.push(id),
            }
          : null,
    },
  );
  const down = (cell, pointerId) =>
    act(() =>
      game
        .cell(cell)
        .props.onPointerDown({ pointerId, button: 0, preventDefault() {} }),
    );
  const move = (pointerId, clientX, clientY, method = 'onPointerMove') =>
    act(() => game.board().props[method]({ pointerId, clientX, clientY }));
  try {
    await act(async () => game.button('start').props.onClick());
    down(5, 1);
    rect.top = 50;
    move(1, 220, 135);
    expect(saved.grid[1]).toEqual([1, 1, 1, 1, 0]);
    expect(saved.grid[2]).toEqual(blank.grid[2]);
    move(1, 345, 135, 'onPointerUp');
    expect(saved.grid[1]).toEqual(Array(5).fill(1));
    down(0, 2);
    move(2, -40, 75);
    move(2, -40, 325);
    move(2, 35, 325);
    expect(saved.grid.map((row) => row[0])).toEqual([1, 1, 0, 0, 1]);
    act(() =>
      game.root.findByType('section').props.onKeyDown({
        key: 'z',
        ctrlKey: true,
        preventDefault() {},
      }),
    );
    move(2, 285, 325, 'onPointerUp');
    expect(saved.grid).toEqual(
      blank.grid.map((row, r) => (r === 1 ? Array(5).fill(1) : row)),
    );
    expect(game.button('redo').props.disabled).toBe(false);
    down(0, 3);
    rect.width = 240;
    move(3, 220, 75, 'onPointerUp');
    expect(saved.grid[0]).toEqual([1, 0, 0, 0, 0]);
    expect(released).toEqual([1, 2, 3]);
  } finally {
    game.unmount();
  }
});

test('paint interpolates pointerup, ignores competing touches, releases capture on shrink and groups undo', async () => {
  const events = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const viewport = new EventTarget();
  Object.defineProperty(globalThis, 'window', {
    value: viewport,
    configurable: true,
  });
  const captured = [],
    released = [];
  let saved, game;
  try {
    game = mountGame(
      {
        onStart: async () => ({ data: session }),
        onProgress: (_, marks) => (saved = marks),
      },
      {
        createNodeMock: ({ props }) =>
          props.role === 'grid'
            ? {
                getBoundingClientRect: () => ({
                  top: 0,
                  left: 0,
                  width: 300,
                  height: 300,
                }),
                setPointerCapture: (id) => captured.push(id),
                releasePointerCapture: (id) => released.push(id),
              }
            : null,
      },
    );
    await act(async () => game.button('start').props.onClick());
    const down = (i, id) =>
      act(() =>
        game.cell(i).props.onPointerDown({
          button: 0,
          pointerId: id,
          preventDefault() {},
        }),
      );
    const move = (method, id, x, y) =>
      act(() =>
        game.board().props[method]({ pointerId: id, clientX: x, clientY: y }),
      );
    act(() => game.button('water').props.onClick());
    down(0, 1);
    down(10, 2);
    move('onPointerMove', 2, 275, 275);
    move('onPointerUp', 2, 275, 275);
    move('onPointerMove', 1, 125, 25);
    move('onPointerUp', 1, 275, 25);
    expect(captured).toEqual([1]);
    expect(released).toEqual([1]);
    expect(saved.grid[0]).toEqual(Array(5).fill(2));
    expect(saved.grid.slice(1)).toEqual(blank.grid.slice(1));
    act(() => game.button('undo').props.onClick());
    expect(saved.grid).toEqual(blank.grid);
    act(() => game.button('ship').props.onClick());
    down(7, 3);
    move('onPointerUp', 3, 150, 275);
    expect(saved.grid.map((row) => row[2])).toEqual([0, 1, 0, 1, 1]);
    act(() => game.button('erase').props.onClick());
    down(22, 4);
    act(() => {
      viewport.dispatchEvent(new Event('resize'));
    });
    move('onPointerUp', 4, 275, 25);
    expect(saved.grid.map((row) => row[2])).toEqual([0, 1, 0, 1, 0]);
    expect(released).toEqual([1, 3, 4]);
    down(0, 5);
    game.unmount();
    game = null;
    expect(released).toEqual([1, 3, 4, 5]);
  } finally {
    game?.unmount();
    if (events) Object.defineProperty(globalThis, 'window', events);
    else delete globalThis.window;
  }
});

test('right drag locks sea note or erase, releases on cancel, lost capture and missing buttons', async () => {
  let saved;
  const released = [];
  const game = mountGame(
    {
      onStart: async () => ({ data: session }),
      onProgress: (_, marks) => (saved = marks),
    },
    {
      createNodeMock: ({ props }) =>
        props.role === 'grid'
          ? {
              getBoundingClientRect: () => ({
                top: 0,
                left: 0,
                width: 250,
                height: 250,
              }),
              setPointerCapture(id) {
                if (id === 9) throw Error('ended');
              },
              releasePointerCapture(id) {
                released.push(id);
              },
            }
          : null,
    },
  );
  const down = (id, cell = 0) =>
    act(() =>
      game
        .cell(cell)
        .props.onPointerDown({ button: 2, pointerId: id, preventDefault() {} }),
    );
  const drag = (event, id, x, buttons = 2) =>
    act(() =>
      game.board().props[event]({
        type: event === 'onPointerMove' ? 'pointermove' : 'pointerup',
        pointerId: id,
        clientX: x,
        clientY: 25,
        buttons,
      }),
    );
  try {
    await act(async () => game.button('start').props.onClick());
    down(1);
    act(() =>
      game.cell(0).props.onKeyDown({ key: 'ContextMenu', preventDefault() {} }),
    );
    drag('onPointerMove', 1, 225);
    drag('onPointerMove', 1, 25);
    drag('onPointerCancel', 2);
    expect(released).toEqual([]);
    drag('onPointerCancel', 1);
    expect(saved.grid[0]).toEqual([2, 2, 2, 2, 2]);
    down(2);
    drag('onPointerMove', 2, 125);
    drag('onLostPointerCapture', 2);
    drag('onPointerUp', 2, 225);
    act(() => game.cell(2).props.onContextMenu({ preventDefault() {} }));
    expect(saved.grid[0]).toEqual([0, 0, 0, 2, 2]);
    down(3);
    drag('onPointerMove', 3, 225, 0);
    expect(saved.grid[0]).toEqual([2, 0, 0, 2, 2]);
    down(9, 4);
    drag('onPointerUp', 9, 25);
    expect(saved.grid[0]).toEqual([2, 0, 0, 2, 0]);
    expect(released).toEqual([1, 2, 3, 9]);
  } finally {
    game.unmount();
  }
});

test('a same-tab A to B to A switch retires the first account epoch', () => {
  const disk = new Map([['user', '{"id":31}']]);
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: memoryStorage(disk),
  };
  const original = {};
  for (const [key, value] of Object.entries(globals)) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let tree, account;
  function Page({ userId = 31 }) {
    account = useGameAccount(userId);
    return account.owner === userId ? <section /> : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    const stale = account.getUserId;
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(stale()).toBeNull();
    const secondLogin = account.getUserId;
    expect(secondLogin()).toBe(31);
    // A fresh login with the same numeric ID also retires pending work.
    act(() => setUserData({ id: 31 }));
    expect(secondLogin()).toBeNull();
    expect(account.getUserId()).toBe(31);
    expect(tree.toJSON()).not.toBeNull();
    // React can see the new context before storage catches up. Returning
    // to the previous ID must not make callbacks from that login valid.
    const beforeContextChange = account.getUserId;
    act(() => tree.update(<Page userId={32} />));
    expect(tree.toJSON()).toBeNull();
    act(() => tree.update(<Page userId={31} />));
    expect(beforeContextChange()).toBeNull();
    expect(account.getUserId()).toBe(31);
  } finally {
    act(() => tree?.unmount());
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('cancelled pointers and failed captures never extend a stroke or paint on a synthetic click', async () => {
  let marks;
  const releases = [];
  const game = mountGame(
    {
      onStart: async () => ({ data: session }),
      onProgress: (_, next) => {
        marks = next;
      },
    },
    {
      createNodeMock: ({ props }) =>
        props.role === 'grid'
          ? {
              getBoundingClientRect: () => ({
                left: 0,
                top: 0,
                width: 250,
                height: 250,
              }),
              setPointerCapture(id) {
                if (id === 4) throw new Error('ended');
              },
              releasePointerCapture(id) {
                releases.push(id);
                if (id === 4) throw new Error('already lost');
              },
            }
          : null,
    },
  );
  try {
    await act(async () => game.button('start').props.onClick());
    const down = (pointerId, isPrimary = true, button = 0) =>
      act(() =>
        game.cell(0).props.onPointerDown({
          pointerId,
          isPrimary,
          button,
          preventDefault() {},
        }),
      );
    const end = (method, pointerId, props = {}) =>
      act(() =>
        game
          .board()
          .props[method]({ pointerId, clientX: 25, clientY: 225, ...props }),
      );
    down(9, false);
    expect(marks.grid).toEqual(blank.grid);
    for (const id of [1, 2, 3, 4]) {
      down(id);
      if (id === 1) end('onPointerCancel', id);
      if (id === 2) end('onLostPointerCapture', id);
      if (id === 3)
        end('onPointerMove', id, { type: 'pointermove', buttons: 0 });
      end('onPointerUp', id);
      act(() => game.cell(20).props.onClick({ detail: 1 }));
      act(() =>
        game.cell(20).props.onContextMenu({
          preventDefault() {},
          nativeEvent: { pointerType: 'touch' },
        }),
      );
      expect(marks.grid.slice(1)).toEqual(blank.grid.slice(1));
      expect(marks.grid[0]).toEqual([id % 2, 0, 0, 0, 0]);
    }
    expect(releases).toEqual([1, 2, 3, 4]);
    // A mouse only emits pointerup when its last pressed button is released.
    for (const [id, button, remaining] of [
      [5, 0, 2],
      [6, 2, 1],
    ]) {
      down(id, true, button);
      end('onPointerMove', id, { type: 'pointermove', buttons: remaining });
      expect(releases.at(-1)).toBe(id);
      end('onPointerUp', id);
      // The menu can arrive after both buttons have been released.
      act(() =>
        game.cell(20).props.onContextMenu({
          preventDefault() {},
          nativeEvent: { pointerType: 'mouse', pointerId: id },
        }),
      );
      expect(marks.grid.slice(1)).toEqual(blank.grid.slice(1));
      expect(marks.grid[0]).toEqual([button === 2 ? 2 : 1, 0, 0, 0, 0]);
    }
    // A coalesced move can leave pointerup as the only indication that
    // the initiating button had already been released.
    act(() => game.button('reset').props.onClick());
    down(8, true, 2);
    end('onPointerUp', 8, { button: 0, type: 'pointerup' });
    expect(marks.grid[0][0]).toBe(2);
    expect(marks.grid.slice(1)).toEqual(blank.grid.slice(1));
    act(() => game.button('reset').props.onClick());
    down(7, true, 2);
    end('onPointerUp', 7);
    // Some browsers deliver the menu at the release cell after capture ends.
    for (const pointerId of [7, undefined, 0]) {
      act(() =>
        game.cell(20).props.onContextMenu({
          preventDefault() {},
          nativeEvent: { pointerType: 'mouse', pointerId },
        }),
      );
      expect(marks.grid[4][0]).toBe(2);
    }
    expect(marks.grid).toEqual(emptyGrid(5).map(() => [2, 0, 0, 0, 0]));
    act(() => game.button('undo').props.onClick());
    expect(marks.grid).toEqual(blank.grid);
    // A pen and a mouse can each deliver a menu after another pointer
    // has already started and finished a new stroke.
    down(10, true, 2);
    end('onPointerCancel', 10);
    down(11, true, 2);
    end('onPointerCancel', 11);
    down(12);
    down(13, true, 2);
    end('onPointerCancel', 12);
    for (const nativeEvent of [
      { pointerType: 'pen', pointerId: 10 },
      { pointerType: 'mouse', pointerId: 11 },
      { pointerType: 'pen', pointerId: 13 },
      {},
    ]) {
      act(() =>
        game.cell(20).props.onContextMenu({ preventDefault() {}, nativeEvent }),
      );
      expect(marks.grid[4][0]).toBe(0);
    }
    act(() => game.button('undo').props.onClick());
    expect(marks.grid).toEqual(blank.grid);
    // A delayed pointer menu must not consume a keyboard activation, even
    // if the keyboard's native menu arrives after the pointer's.
    for (const [key, shiftKey, expected] of [
      ['ContextMenu', false, 2],
      ['F10', true, 0],
    ]) {
      act(() =>
        game.cell(20).props.onKeyDown({ key, shiftKey, preventDefault() {} }),
      );
      act(() =>
        game.cell(1).props.onContextMenu({
          preventDefault() {},
          nativeEvent: { pointerType: 'pen', pointerId: 10 },
        }),
      );
      act(() => game.cell(20).props.onContextMenu({ preventDefault() {} }));
      expect(marks.grid[0][1]).toBe(0);
      expect(marks.grid[4][0]).toBe(expected);
    }
  } finally {
    game.unmount();
  }
});

test('a selected tower highlights the whole row and column and violations update as the board changes', async () => {
  const game = mountGame(
    {
      onStart: async () => ({ data: session }),
    },
    { createNodeMock: ({ props }) => (props.role === 'grid' ? {} : null) },
  );
  try {
    await act(async () => game.button('start').props.onClick());
    const click = (i) => act(() => game.cell(i).props.onClick({ detail: 0 }));
    const clue = () => game.cell(12);
    act(() =>
      clue().props.onPointerDown({
        button: 0,
        pointerId: 1,
        preventDefault() {},
      }),
    );
    expect(clue().props['aria-selected']).toBe(true);
    expect(clue().props['aria-invalid']).toBe(true);
    expect(clue().props['data-mark']).toBe(0);
    expect(game.button('undo').props.disabled).toBe(true);
    expect(game.cell(10).props['data-target']).toBe(true);
    expect(game.cell(11).props['data-target']).toBe(true);
    click(14);
    expect(clue().props['aria-invalid']).toBe(false);
    expect(game.button('finish')).toBeDefined();
    click(2);
    expect(game.button('finish')).toBeUndefined();
    expect(clue().findByType('b').children).toEqual(['+']);
    for (const cell of [2, 12, 14])
      expect(game.cell(cell).props['aria-invalid']).toBe(true);
    click(2);
    click(0);
    click(5);
    expect(game.cell(0).props['aria-invalid']).toBe(true);
    expect(game.button('finish')).toBeUndefined();
    act(() => game.button('undo').props.onClick());
    expect(game.cell(0).props['aria-invalid']).toBe(false);
    expect(game.button('finish')).toBeDefined();
  } finally {
    game.unmount();
  }
});

test('zero towers stay read-only and empty solutions submit without any pencil marks', async () => {
  const zero = structuredClone(session);
  zero.clues[2][2] = 0;
  const sent = [];
  const game = mountGame({
    onStart: async () => ({ data: zero }),
    onFinish: async (payload) => {
      sent.push(payload);
      return { data: receipt };
    },
  });
  try {
    await act(async () => game.button('start').props.onClick());
    expect(game.cell(12).props['data-clue']).toBe(0);
    expect(game.cell(12).props['aria-readonly']).toBe(true);
    act(() => game.cell(12).props.onKeyDown({ key: '1', preventDefault() {} }));
    expect(game.cell(12).props['data-mark']).toBe(0);
    act(() => game.cell(0).props.onKeyDown({ key: '2', preventDefault() {} }));
    await act(async () => game.button('finish').props.onClick());
    expect(sent).toEqual([{ session_id: 18, size: 5, grid: emptyGrid(5) }]);
  } finally {
    game.unmount();
  }
});

test('keyboard focus moves from the menu to one grid cell, the receipt, then the chosen level', async () => {
  const focused = [];
  const game = mountGame(
    {
      onResume: async () => ({ data: session, marks: solved }),
      onFinish: async () => ({ data: receipt }),
    },
    {
      createNodeMock: ({ props }) => ({
        querySelector: (selector) => ({ focus: () => focused.push(selector) }),
        focus: () => focused.push(props['aria-pressed'] ? 'level' : 'again'),
      }),
    },
  );
  try {
    await act(async () => game.button('resume').props.onClick());
    expect(focused.at(-1)).toBe('[tabindex="0"]');
    act(() =>
      game.cell(0).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }),
    );
    expect(focused.at(-1)).toBe('[data-cell="1"]');
    expect(
      game.root.findAllByProps({ role: 'gridcell', tabIndex: 0 }),
    ).toHaveLength(1);
    await act(async () => game.button('finish').props.onClick());
    expect(focused.at(-1)).toBe('again');
    act(() => game.button('again').props.onClick());
    expect(focused.at(-1)).toBe('level');
  } finally {
    game.unmount();
  }
});
