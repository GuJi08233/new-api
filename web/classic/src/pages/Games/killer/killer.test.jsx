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
import vectors from '../../../../../../pkg/killer/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { KillerIcon } from '../common/GameIcons';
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
import KillerGame from './KillerGame';

for (const { puzzle, seed, solution } of vectors) {
  test('matches Go at level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const total = puzzle.cages.length;
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      conflicts: new Set(),
      total,
      satisfied: total,
    });
  });
}

// Row cages allow more than one valid completion, with a shared given.
const session = {
  session_id: 18,
  level: 1,
  size: 4,
  box_rows: 2,
  box_cols: 2,
  clues: emptyGrid(4),
  cages: [0, 4, 8, 12].map((i) => ({
    cells: [i + 1, i + 3, i, i + 2],
    target: 10,
  })),
};
session.clues[2][2] = 4;
const solution = {
  level: 1,
  size: 4,
  grid: [
    [1, 2, 3, 4],
    [3, 4, 1, 2],
    [2, 1, 4, 3],
    [4, 3, 2, 1],
  ],
};
const alternate = {
  level: 1,
  size: 4,
  grid: [
    [2, 1, 3, 4],
    [3, 4, 2, 1],
    [1, 2, 4, 3],
    [4, 3, 1, 2],
  ],
};
const blank = { board: publicBoard(session), grid: session.clues };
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

test('both completions work without a reference answer, but rows, columns, boxes and givens are binding', () => {
  const puzzle = { ...session, solution: null };
  expect(verify(puzzle, solution.grid)).toBe(true);
  expect(verify(puzzle, alternate.grid)).toBe(true);
  const [a, b, c, d] = solution.grid;
  // Row swap preserves the Latin square but violates the 2×2 boxes.
  const open = { ...session, clues: emptyGrid(4) };
  for (const grid of [
    [a, c, b, d],
    [a, b, a, b],
    // Repeating a stack preserves columns and boxes but duplicates row digits.
    solution.grid.map(([x, y]) => [x, y, x, y]),
    [a, b, c],
    [a.slice(1), b, c, d],
  ]) {
    expect(verify(open, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
  }
  const changed = structuredClone(session);
  changed.clues[0][0] = 1;
  expect(verify(changed, alternate.grid)).toBe(false);
  expect(verify(changed, solution.grid)).toBe(true);
  expect(restoreMarks(changed, solved)).toEqual(changed.clues);
});

test('a correct sum cannot mask duplicate digits across boxes, and distinct digits still need the exact sum', () => {
  for (const [cells, target, valid] of [
    [[5, 10, 6], 9, false],
    [[5, 6, 7], 8, false],
    [[5, 6, 7], 7, true],
  ]) {
    const cages = [{ cells, target }];
    solution.grid.flat().forEach((d, v) => {
      if (!cells.includes(v)) cages.push({ cells: [v], target: d });
    });
    const puzzle = { ...session, cages };
    expect(validPuzzle(puzzle)).toBe(true);
    expect(verify(puzzle, solution.grid)).toBe(valid);
    const result = analyze(puzzle, solution.grid);
    expect(result.solved).toBe(valid);
    if (!valid) expect(result.conflicts.has(5)).toBe(true);
  }
});

test('impossible partial sums include gaps between attainable totals', () => {
  const puzzle = structuredClone(session);
  puzzle.cages.splice(
    0,
    1,
    { cells: [0, 1], target: 4 },
    { cells: [2, 3], target: 6 },
  );
  const grid = structuredClone(puzzle.clues);
  grid[0][0] = 2; // 2 + 2 is the only remaining way to reach 4.
  expect(analyze(puzzle, grid).badSums).toEqual(new Set([0]));
  grid[0][0] = 1;
  expect(analyze(puzzle, grid).conflicts.size).toBe(0);
});

test('reject missing, overlapping, disconnected, impossible or non-public cages', () => {
  for (const cells of [
    [0, 1, 2],
    [0, 1, 1, 3],
    [0, 1, 2, 4],
    [0, 1, 2, 16],
    [0, 1, 2, -1],
    [],
  ]) {
    const cages = [{ cells, target: 6 }, ...session.cages.slice(1)];
    expect(validPuzzle({ ...session, cages })).toBe(false);
  }
  // 3 and 4 are consecutive in memory but on different rows.
  const split = [3, 4, 7, 8, 11, 12];
  const cages = [
    [3, 4],
    [7, 8],
    [11, 12],
    ...[0, 4, 8, 12].map((i) =>
      [i, i + 1, i + 2, i + 3].filter((v) => !split.includes(v)),
    ),
  ].map((cells) => ({ cells, target: cells.length === 3 ? 8 : 5 }));
  expect(validPuzzle({ ...session, clues: emptyGrid(4), cages })).toBe(false);
  for (const patch of [
    { target: 9 },
    { target: 11 },
    { target: '10' },
    { answer: [1, 2, 3, 4] },
  ]) {
    const cages = [
      { ...session.cages[0], ...patch },
      ...session.cages.slice(1),
    ];
    expect(validPuzzle({ ...session, cages })).toBe(false);
  }
});

test('strict digits, bounded sessions and puzzle-bound drafts retain editable conflicts', () => {
  expect(validSession(session)).toBe(true);
  expect(restoreMarks(session, solved)).toEqual(solution.grid);
  expect(validReplay({ ...answer, extra: true })).toBe(false);
  expect(validReplay({ ...answer, grid: blank.grid })).toBe(false);
  expect(validReplay({ ...answer, level: 2 })).toBe(false);
  expect(validReplay({ ...answer, size: 6 })).toBe(false);
  for (const bad of [
    null,
    -0,
    0.5,
    '0',
    NaN,
    Infinity,
    -1,
    5,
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
  expect(analyze(session, marks.grid).solved).toBe(false);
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
    emptyGrid(5),
    [Array(4), ...emptyGrid(4).slice(1)],
    [[], ...emptyGrid(4).slice(1)],
  ]) {
    expect(validPuzzle({ ...session, clues })).toBe(false);
    expect(verify(session, clues)).toBe(false);
  }
  for (const value of [-0, -1, 0.5, 25, '5', null]) {
    const clues = emptyGrid(4);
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
  expect(GAME_ORDER.filter((k) => k === 'killer')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'killer').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).killer).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.killer.name',
  });
  expect(getGameLevelNames((k) => k).killer).toEqual([
    'games.killer.easy',
    'games.killer.medium',
    'games.killer.hard',
  ]);
  expect(GAME_ICONS.killer).toBe(KillerIcon);
  expect(GAME_PAGES.killer).toBeDefined();
});

function mountGame(props, options) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: {
      en: {
        translation: { 'games.killer.cell': 'Cage {{cage}}, size {{length}}' },
      },
    },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <KillerGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.killer.' + key)),
    cell: (n) => tree.root.findByProps({ 'data-cell': n }),
    board: () => tree.root.findByProps({ role: 'grid' }),
    unmount: () => act(() => tree.unmount()),
  };
}
test('focus follows the first editable cell and returns to the chosen level, including a failed restart', async () => {
  const puzzle = structuredClone(session);
  puzzle.clues[0][0] = solution.grid[0][0];
  const marks = { board: publicBoard(puzzle), grid: solution.grid };
  const focused = [];
  const game = mountGame(
    {
      onResume: async () => ({ data: puzzle, marks }),
      onStart: async () => ({ network: true, error: 'offline' }),
    },
    {
      createNodeMock: ({ props }) => ({
        focus: () =>
          focused.push(props['aria-pressed'] ? 'level' : props['data-cell']),
      }),
    },
  );
  expect(focused).toEqual([]);
  await act(async () => game.button('resume').props.onClick());
  expect(focused).toEqual([1]);
  act(() => game.button('leave').props.onClick());
  expect(focused).toEqual([1, 'level']);
  await act(async () => game.button('start').props.onClick());
  await act(async () => game.button('confirm').props.onClick());
  expect(focused).toEqual([1, 'level', 'level']);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'offline',
  ]);
  await act(async () => game.button('resume').props.onClick());
  expect(game.button('finish').props.disabled).toBe(false);
  game.unmount();
});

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
  if (initial !== undefined) disk.set('killer:v1:31', initial);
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
    hook = usePuzzleStorage(userId, 'killer', parseDraft, validReplay, config);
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
  const key = 'killer:v1:31';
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
  const key = 'killer:v1:31';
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
  h.sync('killer:v1:10');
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
  const key = 'game-replay:v1:31:killer:24';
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
    expect(JSON.parse(h.disk.get('killer:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'killer:v1:31';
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
  const key = 'game-replay:v1:31:killer:18';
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
  h.disk.set('killer:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('killer:v1:31')).toBe(false);
  expect(h.disk.get('killer:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:killer:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('killer:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:killer:';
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
  const key = 'game-replay:v1:31:killer:18';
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
  const key = 'game-replay:v1:31:killer:18';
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
      game: 'killer',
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
  for (const key of ['killer:v1:31', 'game-replay:v1:31:killer:18']) {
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
      requestGame(api, 31, (k) => k, '/api/game/killer/submit', {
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
      error: 'games.killer.changed',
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
    error: 'games.killer.changed',
    network: true,
  });
  expect(dispatched).toBe(false);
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
    draft = usePuzzleStorage(31, 'killer', parseDraft, validReplay, {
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
    const key = 'game-replay:v1:31:killer:18';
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
    expect(JSON.parse(disk.get('killer:v1:31')).marks).toEqual(solved);
    expect(disk.has('killer:v1:32')).toBe(false);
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
    key: 'killer',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [4, 6, 6].map((size, i) => ({ level: i + 1, size })),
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
    expect(JSON.parse(h.disk.get('killer:v1:31')).marks).toEqual(solved);
    h.disk.set(
      'killer:v1:31',
      JSON.stringify({ session_id: 22, marks: blank }),
    );
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('killer:v1:31')).session_id).toBe(22);
  } finally {
    h?.close();
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});

test('numeric keypad, keyboard navigation, IME, readonly givens, conflicts, undo, redo and reset', async () => {
  let saved;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onProgress: (_, marks) => (saved = marks),
  });
  await act(async () => game.button('start').props.onClick());
  const click = (n) => act(() => game.cell(n).props.onClick());
  const key = (n, key, props = {}) =>
    act(() =>
      game.cell(n).props.onKeyDown({ key, preventDefault() {}, ...props }),
    );
  const press = (name) => act(() => game.button(name).props.onClick());
  const pad = () =>
    game.root
      .findAllByType('button')
      .filter((node) => /^\d$/.test(node.children[0]));
  expect(pad()).toHaveLength(4);
  expect(game.button('reset').props.disabled).toBe(true);
  click(10);
  key(10, '1');
  expect(game.cell(10).props['aria-readonly']).toBe(true);
  expect(pad().every((button) => button.props.disabled)).toBe(true);
  expect(saved.grid[2][2]).toBe(4);
  key(10, 'ArrowUp');
  expect(game.cell(6).props.tabIndex).toBe(0);
  key(6, 'ArrowRight');
  expect(game.cell(7).props.tabIndex).toBe(0);
  key(7, 'ArrowRight');
  expect(game.cell(7).props.tabIndex).toBe(0);
  key(7, 'Home');
  expect(game.cell(4).props.tabIndex).toBe(0);
  for (const props of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { nativeEvent: { keyCode: 229 } },
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true },
  ]) {
    key(4, '1', props);
    key(4, 'ArrowDown', props);
  }
  key(4, '5');
  expect(game.cell(4).props.tabIndex).toBe(0);
  expect(saved).toEqual(blank);
  act(() => pad()[0].props.onClick());
  expect(saved.grid[1][0]).toBe(1);
  click(1);
  key(1, '1');
  for (const cell of [1, 4])
    expect(game.cell(cell).props['aria-invalid']).toBe(true);
  press('undo');
  expect(saved.grid[0][1]).toBe(0);
  expect(game.cell(4).props['aria-invalid']).toBe(false);
  press('redo');
  expect(saved.grid[0][1]).toBe(1);
  press('reset');
  expect(saved).toEqual(blank);
  press('undo');
  expect(saved.grid[0][1]).toBe(1);
  press('erase');
  expect(game.button('redo').props.disabled).toBe(true);
  expect(saved.grid[0][1]).toBe(0);
  for (const clear of ['0', 'Delete', 'Backspace']) {
    key(1, '3');
    key(1, clear);
    expect(saved.grid[0][1]).toBe(0);
  }
  const stage = game.root.findByProps({ className: 'killer-stage' });
  const shortcut = (key, props = {}) =>
    act(() =>
      stage.props.onKeyDown({
        key,
        ctrlKey: true,
        preventDefault() {},
        ...props,
      }),
    );
  shortcut('z', { isComposing: true });
  expect(saved.grid[0][1]).toBe(0);
  shortcut('z');
  expect(saved.grid[0][1]).toBe(3);
  shortcut('z', { shiftKey: true });
  expect(saved.grid[0][1]).toBe(0);
  game.unmount();
});

test('an alternate keyboard completion submits exactly the public answer', async () => {
  const sent = [];
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (payload) => {
      sent.push(payload);
      return { data: receipt };
    },
  });
  await act(async () => game.button('start').props.onClick());
  expect(game.button('finish')).toBeUndefined();
  act(() =>
    alternate.grid.flat().forEach((digit, i) => {
      game.cell(i).props.onKeyDown({ key: String(digit), preventDefault() {} });
    }),
  );
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual([{ session_id: 18, ...alternate }]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test.each([2, 3])(
  'a 6×6 receipt must identify the exact level %i',
  async (level) => {
    const { puzzle, solution: grid } = vectors.find(
      (v) => v.puzzle.level === level,
    );
    const payload = { session_id: 18, level, size: 6, grid };
    expect(validReplay(payload)).toBe(true);
    expect(
      validReceipt({ ...receipt, score: 5 - level, best_score: 3 }, payload),
    ).toBe(false);
    const sent = [];
    const game = mountGame({
      onResume: async () => ({
        data: { session_id: 18, ...puzzle },
        marks: { board: puzzle, grid },
      }),
      onFinish: async (data) => {
        sent.push(data);
        return { data: { ...receipt, score: level, best_score: level } };
      },
    });
    await act(async () => game.button('resume').props.onClick());
    expect(game.root.findAllByProps({ role: 'gridcell' })).toHaveLength(36);
    await act(async () => game.button('finish').props.onClick());
    expect(sent).toEqual([payload]);
    expect(game.button('again')).toBeDefined();
    game.unmount();
  },
);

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

test('right press clears once and a late contextmenu cannot clear later edits or a different cell', async () => {
  let saved;
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onProgress: (_, marks) => (saved = marks),
  });
  await act(async () => game.button('resume').props.onClick());
  const right = (i, props = {}) =>
    act(() =>
      game.cell(i).props.onPointerDown({
        pointerId: 7,
        pointerType: 'mouse',
        button: 2,
        preventDefault() {},
        ...props,
      }),
    );
  right(0, { isPrimary: false });
  right(0, { pointerType: 'touch' });
  right(10);
  expect(saved).toEqual(solved);
  right(0);
  expect(saved.grid[0][0]).toBe(0);
  act(() => game.cell(0).props.onKeyDown({ key: '3', preventDefault() {} }));
  const edited = saved;
  let suppressed = 0;
  for (const i of [0, 1, 10]) {
    for (const nativeEvent of [
      { pointerId: 7 },
      { button: 2 },
      { pointerType: 'touch' },
      {},
    ]) {
      act(() =>
        game.cell(i).props.onContextMenu({
          preventDefault() {
            suppressed++;
          },
          nativeEvent,
        }),
      );
    }
  }
  expect(suppressed).toBe(12);
  expect(saved).toBe(edited);
  expect(saved.grid[0]).toEqual([3, 2, 3, 4]);
  act(() => game.button('undo').props.onClick());
  expect(saved.grid[0][0]).toBe(0);
  game.unmount();
});

test('the selected cage highlights across box edges with one target in reading order', async () => {
  const game = mountGame({ onStart: async () => ({ data: session }) });
  await act(async () => game.button('start').props.onClick());
  act(() => game.cell(6).props.onFocus());
  for (let i = 0; i < 16; i++) {
    const cell = game.cell(i);
    expect(cell.props['data-cage']).toBe(i >= 4 && i < 8);
    // All four cages have target 10. Equal sums cannot identify their edges.
    expect(cell.props['aria-label']).toBe(
      `Cage ${Math.floor(i / 4) + 1}, size 4`,
    );
    expect(cell.findAllByType('b')).toHaveLength(i % 4 === 0 ? 1 : 0);
  }
  expect(game.cell(4).findByType('b').children).toEqual(['10']);
  game.unmount();
});
