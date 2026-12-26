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
import { listUserPendingReplays, readGameStorage } from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { act, create } from 'react-test-renderer';
import { expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/snakegrid/testdata/golden.json';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { GAME_ORDER, GAME_SECTIONS } from '../../../constants/game.constants';
import { SnakegridIcon } from '../common/GameIcons';
import SnakegridGame from './SnakegridGame';
import {
  BLACK,
  analyze,
  blank,
  generate,
  initialMarks,
  parseDraft,
  validInfo,
  validReceipt,
  validState,
  validMarks,
  validPuzzle,
  validReplay,
  validSession,
  verify,
} from './engine';

const first = golden[0];
const answer = { session_id: 17, grid: first.solution };
const receipt = {
  session_id: 17,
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

const session = { ...first.puzzle, session_id: 17 };

function puzzleFor(grid, head, tail) {
  const rowClues = grid.map((row) =>
    row.reduce((sum, value) => sum + value, 0),
  );
  const colClues = grid[0].map((_, col) =>
    grid.reduce((sum, row) => sum + row[col], 0),
  );
  return {
    level: 1,
    size: grid.length,
    row_clues: rowClues,
    col_clues: colClues,
    head,
    tail,
    obstacles: [],
  };
}

test('Go and JS reproduce every golden puzzle and witness', () => {
  for (const fixture of golden) {
    const actual = generate(fixture.puzzle.level, fixture.seed);
    expect(actual).toEqual({
      puzzle: fixture.puzzle,
      solution: fixture.solution,
    });
    expect(verify(actual.puzzle, actual.solution)).toBe(true);
  }
});

test('the generated witness satisfies all four WPC Snake axioms', () => {
  for (const fixture of golden) {
    const { puzzle, solution } = fixture;
    expect(solution[puzzle.head.row][puzzle.head.col]).toBe(1);
    expect(solution[puzzle.tail.row][puzzle.tail.col]).toBe(1);
    expect(verify(puzzle, solution)).toBe(true);
    const status = analyze(puzzle, solution);
    expect(status.solved).toBe(true);
    expect(status.rowStatus.every((value) => value === 'met')).toBe(true);
    expect(status.colStatus.every((value) => value === 'met')).toBe(true);
  }
});

test('degree, diagonal checkerboard contact, and exact clues cannot be bypassed', () => {
  const chain = blank(6);
  for (const [row, col] of [
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 3],
    [2, 3],
    [2, 2],
    [3, 2],
  ])
    chain[row][col] = BLACK;
  const puzzle = puzzleFor(chain, { row: 1, col: 0 }, { row: 3, col: 2 });
  expect(verify(puzzle, chain)).toBe(false);

  const clean = blank(6);
  for (const [row, col] of [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
  ])
    clean[row][col] = BLACK;
  const cleanPuzzle = puzzleFor(clean, { row: 0, col: 0 }, { row: 0, col: 3 });
  expect(verify(cleanPuzzle, clean)).toBe(true);
  const wrong = clean.map((row) => row.slice());
  wrong[1][1] = BLACK;
  expect(verify(cleanPuzzle, wrong)).toBe(false);
  expect(
    verify(
      { ...cleanPuzzle, row_clues: cleanPuzzle.row_clues.slice(1) },
      clean,
    ),
  ).toBe(false);
});

test('malformed puzzles, marks, sessions, and replays are rejected without throwing', () => {
  expect(validPuzzle({ ...first.puzzle, obstacles: {} })).toBe(false);
  expect(validPuzzle({ ...first.puzzle, blocked: {} })).toBe(false);
  expect(
    validPuzzle({ ...first.puzzle, head: { row: 0, col: 0, extra: 1 } }),
  ).toBe(false);
  expect(validMarks(first.puzzle, [[0]])).toBe(false);
  expect(validMarks(first.puzzle, null)).toBe(false);
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, secret: true })).toBe(false);
  expect(validReplay({ session_id: 17, grid: first.solution })).toBe(true);
  expect(validReplay({ session_id: 17, grid: [] })).toBe(false);
  expect(validReplay({ session_id: 17, grid: first.solution, extra: 1 })).toBe(
    false,
  );
  expect(generate(0, 0)).toBeNull();
  expect(generate(1, -1)).toBeNull();
  expect(generate(1, 0x100000000)).toBeNull();
});

test('game center registration and initial board are available', async () => {
  expect(GAME_ORDER.filter((game) => game === 'snakegrid')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('snakegrid')).map(
      ({ key }) => key,
    ),
  ).toEqual(['puzzles']);
  expect(GAME_PAGES.snakegrid).toBeDefined();
  expect(GAME_ICONS.snakegrid).toBe(SnakegridIcon);

  const g = renderGame();
  await g.press('start');
  expect(g.cells()).toHaveLength(session.size * session.size);
  g.close();
});

test('initial marks are square and every solved grid has no highlighted violation', () => {
  const marks = initialMarks(first.puzzle);
  expect(marks).toHaveLength(first.puzzle.size);
  expect(marks.every((row) => row.length === first.puzzle.size)).toBe(true);
  const status = analyze(first.puzzle, first.solution);
  expect(status.violations.size).toBe(0);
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
      requestGame(api, 31, (k) => k, '/api/game/snakegrid/submit', {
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
      error: 'games.snakegrid.changed',
    });
    expect(storedUserId()).toBe(32);
    user = '{"id":31}';
    expect((await submit()).auth).toBe(true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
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
    draft = usePuzzleStorage(31, 'snakegrid', parseDraft, validReplay, {
      getUserId,
    });
    return <section />;
  }
  function Page() {
    account = useGameAccount(31);
    return account.owner === 31 ? (
      <Board getUserId={account.getUserId} />
    ) : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    draft.open(17);
    act(() => draft.save(17, first.solution));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:snakegrid:17';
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
    expect(JSON.parse(disk.get('snakegrid:v1:31')).marks).toEqual(
      first.solution,
    );
    expect(disk.has('snakegrid:v1:32')).toBe(false);
    for (const raw of ['{"id":{}}', '{"id":[31]}', '{', '{"id":32}']) {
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
    key: 'snakegrid',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [6, 8, 10].map((size, i) => ({ level: i + 1, size })),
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

function storageFixture(initial, locks, getUserId) {
  const disk = new Map();
  if (initial !== undefined) disk.set('snakegrid:v1:31', initial);
  const events = new EventTarget();
  const storage = memoryStorage(disk);
  let hook, tree;
  const config = {
    events,
    locks,
    getUserId,
    storage: () => storage,
    read: (key, max) => readGameStorage(key, max, () => storage),
    write: (key, value) => {
      try {
        storage.setItem(key, JSON.stringify(value));
        return { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function Draft({ id }) {
    hook = usePuzzleStorage(id, 'snakegrid', parseDraft, validReplay, config);
    return null;
  }
  act(() => {
    tree = create(<Draft id={31} />);
  });
  return {
    disk,
    storage,
    hook: () => hook,
    sync: (key) =>
      act(() => {
        events.dispatchEvent(Object.assign(new Event('storage'), { key }));
      }),
    switchAccount: () => act(() => tree.update(<Draft id={32} />)),
    close: () => act(() => tree.unmount()),
  };
}

test('oversized and corrupt drafts are replaceable and never become submissions', () => {
  for (const initial of [
    '{',
    JSON.stringify({ session_id: 17, marks: blank(6) }).replace('[[0', '[[-0'),
    JSON.stringify({ session_id: 17, marks: blank(6) }).replace(
      '{',
      '{\"session_id\":17,',
    ),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blank(7) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, blank(6)));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(blank(6));
    expect(h.hook().beginReplay({ session_id: 17, grid: blank(6) })).toBeNull();
    h.close();
  }
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'snakegrid:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, blank(6)));
  const next = JSON.stringify({ session_id: 17, marks: first.solution });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, blank(6));
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)).toEqual(first.solution);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, first.solution));
  queued.switchAccount();
  await act(async () => {
    lock.resolve();
  });
  expect(queued.disk.get(key)).toBe(next);
  expect(queued.hook().open(17)).toBeNull();
  expect(stale.beginReplay(answer)).toBeNull();
  queued.close();
});

test('only matching bounded pending replays survive reload and another tab cannot lose its replacement', () => {
  const key = 'game-replay:v1:31:snakegrid:17';
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const saved = h.disk.get(key);
  expect(listUserPendingReplays(() => h.storage, 32).value).toHaveLength(0);
  expect(listUserPendingReplays(() => h.storage, 31).value).toHaveLength(1);
  const replacement = JSON.stringify({
    ...JSON.parse(saved),
    startedAt: JSON.parse(saved).startedAt - 1,
    expiresAt: JSON.parse(saved).expiresAt - 1,
  });
  h.disk.set(key, replacement);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(h.disk.get(key)).toBe(replacement);
  h.disk.set(key, ' '.repeat(4096) + saved);
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(0);
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('a full storage quota keeps a retry in memory without erasing another tab’s draft', async () => {
  const h = storageFixture();
  h.storage.setItem = () => {
    throw new Error('quota exceeded');
  };
  const store = h.hook();
  store.open(17);
  await act(async () => {
    store.save(17, first.solution);
    await store.beginReplay(answer, false);
    store.leave();
  });
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(17)).toEqual(first.solution);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
  const resolve = h.hook().beginReplay(answer, true);
  const other = JSON.stringify({ session_id: 18, marks: blank(6) });
  h.disk.set('snakegrid:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('snakegrid:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:snakegrid:17';
  const before = h.disk.get(key);
  expect(before).toBeDefined();
  h.close();
  expect(await resolve({ clearDraft: true })).toBeNull();
  expect(h.disk.get(key)).toBe(before);
});

test('throwing account getters, revoked proxies and non-numeric IDs fail closed', async () => {
  const fail = () => {
    throw new Error('unreadable');
  };
  const revoked = Proxy.revocable({ id: 31 }, {});
  revoked.revoke();
  for (const user of [
    {
      get id() {
        return fail();
      },
    },
    new Proxy({ id: 31 }, { get: fail }),
    revoked.proxy,
    Object.create({ id: 31 }),
    Object.assign([], { id: 31 }),
    { id: '31' },
    { id: -0 },
    { id: 1.5 },
    null,
  ]) {
    expect(accountId(user)).toBeNull();
    expect(contextUserId([{ user }])).toBeNull();
  }
  expect(
    contextUserId([
      {
        get user() {
          return fail();
        },
      },
    ]),
  ).toBeNull();
  expect(contextUserId(new Proxy([], { get: fail }))).toBeNull();
  expect(contextUserId([{ user: { id: 31 } }])).toBe(31);
  let calls = 0;
  const api = { request: () => calls++ };
  expect(
    (await requestGame(api, 31, (k) => k, '/submit', { getUserId: fail }))
      .network,
  ).toBe(true);
  expect(calls).toBe(0);
});

test('both witnesses for identical clues are accepted and a white obstacle rules out just one', () => {
  const { puzzle, solution } = generate(1, 2366);
  const other = generate(1, 2807);
  expect(puzzle).toEqual(other.puzzle);
  expect(solution).not.toEqual(other.solution);
  for (const grid of [solution, other.solution]) {
    expect(verify(puzzle, grid)).toBe(true);
    expect(analyze(puzzle, grid).violations.size).toBe(0);
  }
  for (const field of ['obstacles', 'blocked']) {
    const withWhite = { ...puzzle, [field]: [{ row: 2, col: 0 }] };
    expect(verify(withWhite, solution)).toBe(true);
    expect(validMarks(withWhite, solution)).toBe(true);
    expect(analyze(withWhite, solution).solved).toBe(true);
    expect(verify(withWhite, other.solution)).toBe(false);
    expect(validMarks(withWhite, other.solution)).toBe(false);
  }
});

test('topology is checked even with exact counts and rejected before replay recovery', () => {
  for (const [cells, end, bad, reason] of [
    [[0, 1, 2, 7], 2, [1], 'branch'],
    [[0, 1, 3, 4], 4, [1, 3], 'isolated'],
    [[0, 1, 18, 19, 24, 25], 1, [18, 19, 24, 25], 'overlap'],
    [
      [0, 1, 18, 19, 20, 24, 26, 30, 31, 32],
      1,
      [18, 19, 20, 24, 26, 30, 31, 32],
      'isolated',
    ],
    [[6, 7, 1, 2, 3, 9, 15, 14, 20], 20, [7, 14], 'diagonal'],
    [[11, 10, 4, 3, 2, 8, 14, 15, 21], 21, [10, 15], 'diagonal'],
  ]) {
    const grid = blank(6);
    for (const cell of cells) grid[Math.floor(cell / 6)][cell % 6] = BLACK;
    const point = (i) => ({ row: Math.floor(i / 6), col: i % 6 });
    const puzzle = puzzleFor(grid, point(cells[0]), point(end));
    expect(validPuzzle(puzzle)).toBe(true);
    expect(verify(puzzle, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
    const analysis = analyze(puzzle, grid);
    expect(analysis.solved).toBe(false);
    expect(analysis.reasons.has(reason)).toBe(true);
    for (const i of bad) expect(analysis.violations.has(i)).toBe(true);
  }
});

test('incomplete clues stay amber without flooding an open board with violations', () => {
  const p = generate(1, 2366).puzzle;
  const marks = initialMarks(p);
  expect(analyze(p, marks).violations.size).toBe(0);
  marks[4][1] = BLACK;
  marks[4][0] = BLACK;
  expect(analyze(p, marks).violations.size).toBe(0);
  marks[2][2] = BLACK;
  expect([...analyze(p, marks).violations]).toEqual([14]);
  marks[2][2] = 0;
  marks[0][0] = BLACK;
  expect(analyze(p, marks).rowStatus[0]).toBe('over');
});

test('sparse boards and partial receipts cannot replace a saved result', () => {
  const sparse = first.solution.map((row) => row.slice());
  delete sparse[0][0];
  for (const grid of [sparse, Array(6)]) {
    expect(verify(session, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
  }
  const rest = { ...session };
  delete rest.obstacles;
  expect(validSession({ ...rest, seed: 1 })).toBe(false);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { progress: {} },
    { session_id: 18 },
    { score: 2 },
    { limited_by: 'unknown' },
    { best_score: 0 },
    { rule: { ...receipt.rule, tiers: Array(1) } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
});

test('10×10 generation averages at most 2 ms per board', () => {
  const samples = 512;
  const start = performance.now();
  for (let seed = 0; seed < samples; seed++) generate(3, seed);
  expect((performance.now() - start) / samples).toBeLessThanOrEqual(2);
});

function renderGame(props = {}, width = 600) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree, marks, focus;
  const createNodeMock = ({ props }) => ({
    clientWidth: width,
    firstElementChild: { offsetWidth: 28 },
    focus: () => {
      focus = props['aria-label'];
    },
    getBoundingClientRect: () => ({ left: 28, top: 28, height: 44, width: 44 }),
  });
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SnakegridGame
          ready
          onStart={async () => ({ data: session })}
          onProgress={(_, next) => {
            marks = next;
          }}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const cells = () =>
    buttons().filter((b) => b.props.className?.includes('snakegrid-cell'));
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.snakegrid.' + key) ||
        b.children.includes(key),
    );
  return {
    cells,
    button,
    marks: () => marks,
    focus: () => focus,
    board: () => tree.root.findByProps({ className: 'snakegrid-board' }).props,
    nav: () => tree.root.findByProps({ className: 'snakegrid-nav' }),
    press: (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    key: (index, key, extra = {}) =>
      act(() =>
        cells()[index].props.onKeyDown({ key, preventDefault() {}, ...extra }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('IME and keyboard editing protect fixed endpoints, support right-click and reversible reset', async () => {
  const g = renderGame();
  await g.press('start');
  const before = initialMarks(session);
  expect(g.marks()).toEqual(before);
  for (const extra of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { nativeEvent: { keyCode: 229 } },
    { repeat: true },
    { ctrlKey: true },
    { metaKey: true },
  ])
    g.key(0, 's', extra);
  g.key(2, 'Backspace');
  g.key(10, 'x');
  expect(g.marks()).toEqual(before);
  g.key(0, ' ');
  expect(g.marks()[0][0]).toBe(1);
  g.key(0, ' ');
  expect(g.marks()[0][0]).toBe(2);
  g.key(0, 'Delete');
  const context = () =>
    act(() => g.cells()[1].props.onContextMenu({ preventDefault() {} }));
  context();
  expect(g.marks()[0][1]).toBe(2);
  context();
  expect(g.marks()).toEqual(before);
  g.key(0, 'S');
  g.key(1, 'x');
  await g.press('reset');
  expect(g.marks()).toEqual(before);
  await g.press('undo');
  expect(g.marks()[0].slice(0, 2)).toEqual([1, 2]);
  await g.press('redo');
  expect(g.marks()).toEqual(before);
  await g.press('undo');
  g.key(0, 'Backspace');
  expect(g.button('redo').props.disabled).toBe(true);
  g.close();
});

test('a stroke starting on its own color keeps its undo boundary and ignores other pointers and obstacles', async () => {
  const data = { ...session, obstacles: [{ row: 0, col: 1 }] };
  const g = renderGame({ onStart: async () => ({ data }) });
  await g.press('start');
  g.key(0, 's');
  const down = (index, id, isPrimary = true) =>
    act(() =>
      g.cells()[index].props.onPointerDown({
        button: 0,
        pointerId: id,
        isPrimary,
        currentTarget: {},
      }),
    );
  const move = (pointerId) =>
    act(() =>
      g
        .board()
        .onPointerMove({ pointerId, clientX: 28 + 4.5 * 44, clientY: 50 }),
    );
  down(0, 7);
  down(5, 9, false);
  down(5, 10);
  move(9);
  act(() => g.board().onPointerUp({ pointerId: 9 }));
  move(7);
  act(() => g.board().onLostPointerCapture({ pointerId: 7 }));
  expect(g.marks()[0]).toEqual([1, 0, 1, 1, 1, 0]);
  await g.press('undo');
  expect(g.marks()[0]).toEqual([1, 0, 1, 0, 0, 0]);
  await g.press('undo');
  expect(g.marks()).toEqual(initialMarks(data));
  down(4, 11);
  act(() => g.board().onPointerCancel({ pointerId: 11 }));
  down(5, 12);
  expect(g.marks()[0].slice(4)).toEqual([1, 1]);
  g.close();
});

test.each([320, 375])(
  'at %i px arrows follow focus across column pages with a full-board preview',
  async (width) => {
    const data = { ...generate(3, 0).puzzle, session_id: 17 };
    const g = renderGame(
      { ready: false, onResume: async () => ({ data }) },
      width - 28,
    );
    await g.press('resume');
    const columns = width === 320 ? 6 : 7;
    expect(g.cells()).toHaveLength(columns * 10);
    expect(
      g
        .nav()
        .findAllByType('svg')
        .find((node) => node.props.width === '60').props.viewBox,
    ).toBe('0 0 10 10');
    const nav = () => g.nav().findAllByType('button');
    expect(nav()[0].props.disabled).toBe(true);
    g.key(columns - 1, 'ArrowRight', { keyCode: 229 });
    expect(nav()[0].props.disabled).toBe(true);
    g.key(columns - 1, 'ArrowRight');
    expect(nav()[0].props.disabled).toBe(false);
    expect(g.focus()).toBe(g.cells()[columns - 1].props['aria-label']);
    g.key(0, 'ArrowLeft');
    expect(nav()[0].props.disabled).toBe(true);
    for (let i = columns; i < 10; i++) act(() => nav()[1].props.onClick());
    expect(nav()[1].props.disabled).toBe(true);
    g.close();
  },
);

test('start and settlement lock synchronously, and an uncertain receipt retries exactly the submitted board', async () => {
  let starts = 0;
  const attempts = [];
  const start = Promise.withResolvers(),
    finish = Promise.withResolvers();
  const g = renderGame({
    onStart: () => {
      starts++;
      return start.promise;
    },
    onFinish: (payload, retry) => {
      attempts.push({ payload, retry });
      return retry ? { data: receipt } : finish.promise;
    },
  });
  const begin = g.button('start').props.onClick;
  await act(async () => {
    const first = begin();
    begin();
    start.resolve({ data: session });
    await first;
  });
  expect(starts).toBe(1);
  first.solution.flat().forEach((cell, i) => {
    if (cell) g.key(i, 's');
  });
  expect(g.button('finish').props.disabled).toBe(false);
  const submit = g.button('finish').props.onClick;
  await act(async () => {
    const pending = submit();
    submit();
    finish.resolve({ data: { ...receipt, progress: {} } });
    await pending;
  });
  expect(attempts).toEqual([{ payload: answer, retry: false }]);
  expect(g.button('reset').props.disabled).toBe(true);
  g.key(0, 's');
  await g.press('retry');
  expect(attempts).toEqual([
    { payload: answer, retry: false },
    { payload: answer, retry: true },
  ]);
  expect(g.button('finish')).toBeUndefined();
  g.close();
});

test('explicit refusal unlocks edits and an expired response after unmount cannot leave another round', async () => {
  let leaves = 0,
    submits = 0;
  const delayed = Promise.withResolvers();
  const g = renderGame({
    onResume: async () => ({ data: session, marks: first.solution }),
    onFinish: () => (submits++ ? delayed.promise : { error: 'too soon' }),
    onLeave: () => leaves++,
  });
  await g.press('start');
  expect(g.button('确认')).toBeDefined();
  await g.press('取消');
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(false);
  let request;
  act(() => {
    request = g.button('finish').props.onClick();
  });
  g.close();
  delayed.resolve({ expired: true });
  await request;
  expect(leaves).toBe(0);
});
