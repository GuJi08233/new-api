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
import vectors from '../../../../../../pkg/renban/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { RenbanIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import { setUserData } from '../../../helpers/data';
import {
  analyze,
  validDraftGrid,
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
import RenbanGame from './RenbanGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'matches Go at difficulty ' + puzzle.difficulty + ' seed ' + seed,
    () => {
      expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
      expect(verify(puzzle, solution)).toBe(true);
      expect(analyze(puzzle, puzzle.givens)).toMatchObject({
        filled: 0,
        solved: false,
      });
      expect(analyze(puzzle, solution).conflicts.size).toBe(0);
      expect(validSession({ session_id: 18, ...puzzle })).toBe(true);
    },
  );
}

test('4×4 puzzles cannot reduce all groups to complete boxes', () => {
  const { puzzle, solution } = generate(1, 102685344);
  expect(verify(puzzle, solution)).toBe(true);
  expect(
    puzzle.cages.some(({ cells }) => cells.length > 1 && cells.length < 4),
  ).toBe(true);
});

function fourByFour(cells) {
  return {
    difficulty: 1,
    size: 4,
    givens: Array(16).fill(0),
    cages: [
      { cells },
      ...Array.from({ length: 16 }, (_, i) => i)
        .filter((i) => !cells.includes(i))
        .map((i) => ({ cells: [i] })),
    ],
  };
}

const session = { session_id: 18, ...fourByFour([1, 4, 0]) };
const solution = {
  difficulty: 1,
  grid: [1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1],
};
const alternate = { difficulty: 1, grid: solution.grid.map((d) => 5 - d) };
const blank = { board: publicBoard(session), grid: session.givens };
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

test('any order and every valid solution are accepted without consulting a witness', () => {
  const puzzle = {
    ...session,
    get solution() {
      throw new Error('private witness');
    },
  };
  expect(verify(puzzle, solution.grid)).toBe(true);
  expect(verify(puzzle, alternate.grid)).toBe(true);
  const clues = [...session.givens];
  clues[0] = 1;
  clues[4] = 3;
  const partial = { ...session, givens: clues };
  expect(analyze(partial, clues).cages[0].status).toBe('pending');
  expect(verify(partial, solution.grid)).toBe(true);
  expect(verify(partial, alternate.grid)).toBe(false);
  expect(validDraftGrid(partial, alternate.grid)).toBe(false);
  expect(restoreMarks(partial, solved)).toEqual(clues);
  expect(restoreMarks(session, solved)).toEqual(solution.grid);
  clues[4] = 4;
  expect(validPuzzle(partial)).toBe(false);
});

test('row, column, box and group constraints flag the affected cells', () => {
  for (const [a, b] of [
    [1, 3],
    [0, 8],
    [0, 5],
  ]) {
    const grid = [...session.givens];
    grid[a] = grid[b] = 2;
    expect(analyze(session, grid).duplicates).toEqual(new Set([a, b]));
  }
  const latin = [1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3];
  expect(verify(session, latin)).toBe(false);
  expect(validReplay({ ...answer, grid: latin })).toBe(false);
  for (const cells of [
    [0, 4],
    [2, 6, 5, 4],
  ]) {
    const analysis = analyze(fourByFour(cells), solution.grid);
    expect(analysis.duplicates.size).toBe(0);
    expect(analysis.conflicts).toEqual(new Set(cells));
    expect(analysis.solved).toBe(false);
  }
});

test('reject malformed game state, grids and oversized or private replays', () => {
  for (const seed of [-1, 1.5, 2 ** 32, null])
    expect(generate(1, seed)).toBeNull();
  for (const d of [0, 4, false, '1']) expect(generate(d, 0)).toBeNull();
  for (const cells of [[-1], [3, 4], [0, 0], [16], [0, 1, 2, 3, 7], []])
    expect(validPuzzle(fourByFour(cells))).toBe(false);
  for (const grid of [
    null,
    [],
    Array(16),
    solution.grid.slice(1),
    [...solution.grid, 1],
    ...[0, -1, 5, 1.5, '1', null, NaN].map((d) => [
      d,
      ...solution.grid.slice(1),
    ]),
  ]) {
    expect(verify(session, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
  }
  for (const patch of [
    { session_id: 0 },
    { session_id: 2 ** 53 },
    { difficulty: '1' },
    { difficulty: { toString: 1 } },
    { difficulty: 2 },
    { seed: 1 },
    { solution: solution.grid },
  ]) {
    expect(validReplay({ ...answer, ...patch })).toBe(false);
  }
  expect(validReplay(answer)).toBe(true);
  expect(
    parseDraft({ session_id: 18, marks: { ...solved, solution } }),
  ).toBeNull();
  expect(
    parseDraft({
      session_id: 18,
      marks: { ...solved, board: { ...blank.board, seed: 1 } },
    }),
  ).toBeNull();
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
  expect(GAME_ORDER.filter((k) => k === 'renban')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'renban').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).renban).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.renban.name',
  });
  expect(getGameLevelNames((k) => k).renban).toEqual([
    'games.renban.easy',
    'games.renban.medium',
    'games.renban.hard',
  ]);
  expect(GAME_ICONS.renban).toBe(RenbanIcon);
  expect(GAME_PAGES.renban).toBeDefined();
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
        <RenbanGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.renban.' + key)),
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

test('keyboard focus follows the editable cell, history changes and return to the menu', async () => {
  let focused;
  const givens = [...session.givens];
  givens[0] = 1;
  const game = mountGame(
    { onStart: async () => ({ data: { ...session, givens } }) },
    {
      createNodeMock: ({ props }) => ({
        focus() {
          focused = props;
        },
      }),
    },
  );
  expect(focused).toBeUndefined();
  await act(async () => game.button('start').props.onClick());
  expect(focused['data-cell']).toBe(1);
  act(() => game.cell(1).props.onKeyDown({ key: '2', preventDefault() {} }));
  focused = null;
  act(() => game.button('undo').props.onClick());
  expect(focused['data-cell']).toBe(1);
  act(() => game.button('leave').props.onClick());
  expect(focused['aria-pressed']).toBe(true);
  game.unmount();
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
  expect(game.cell(1).props['aria-readonly']).toBe(true);
  expect(game.button('undo').props.disabled).toBe(true);
  act(() => {
    game.cell(0).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
    game.cell(1).props.onKeyDown({ key: 'Delete', preventDefault() {} });
  });
  expect(game.cell(1).props.tabIndex).toBe(0);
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
  expect(game.cell(1).props['aria-readonly']).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('renban:v1:31', initial);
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
    hook = usePuzzleStorage(userId, 'renban', parseDraft, validReplay, config);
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

test('a stale tab cannot overwrite new notes, clear a newer session or resurrect a deleted draft', () => {
  const h = storageHarness();
  const key = 'renban:v1:31';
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
  h.sync('renban:v1:10');
  expect(h.hook().revision).toBe(rev);
  h.close();
});

test('delayed replay responses cannot replace or erase another tab’s solution', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:renban:18';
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
  for (const key of ['renban:v1:31', 'game-replay:v1:31:renban:18']) {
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
      requestGame(api, 31, (k) => k, '/api/game/renban/submit', {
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
      error: 'games.renban.changed',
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
    error: 'games.renban.changed',
    network: true,
  });
  expect(dispatched).toBe(false);
});

test('offline requests give a neutral retry message even before a round starts', async () => {
  const api = axios.create({
    adapter: async () => {
      throw new Error('offline');
    },
  });
  for (const [path, body] of [
    ['state', undefined],
    ['start', { difficulty: 1 }],
    ['submit', answer],
  ]) {
    const result = await requestGame(api, 31, (key) => key, '/' + path, {
      getUserId: () => 31,
      body,
    });
    expect(result).toEqual({ network: true, error: '网络异常，请稍后重试' });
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
    draft = usePuzzleStorage(31, 'renban', parseDraft, validReplay, {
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
    const key = 'game-replay:v1:31:renban:18';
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
    expect(JSON.parse(disk.get('renban:v1:31')).marks).toEqual(solved);
    expect(disk.has('renban:v1:32')).toBe(false);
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
    key: 'renban',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [4, 5, 6].map((size, i) => ({ difficulty: i + 1, size })),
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
  expect(game.cell(1).props['aria-readonly']).toBe(true);
  expect(game.button('again')).toBeUndefined();
  await act(async () => game.button('retry').props.onClick());
  expect(game.button('again')).toBeDefined();
  expect(sent).toEqual([answer, answer]);
  game.unmount();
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

test('givens stay fixed and late context menus do not erase newer digits or redo history', async () => {
  const givens = [...session.givens];
  givens[0] = 1;
  const changes = [];
  const game = mountGame({
    onStart: async () => ({ data: { ...session, givens } }),
    onProgress: (_, marks) => changes.push(marks.grid),
  });
  await act(async () => game.button('start').props.onClick());
  const key = (i, key, extra = {}) =>
    act(() =>
      game.cell(i).props.onKeyDown({ key, preventDefault() {}, ...extra }),
    );
  key(0, '2');
  key(1, '3', { nativeEvent: { isComposing: true } });
  key(1, '4', { ctrlKey: true });
  expect(changes).toEqual([givens]);
  key(1, '1');
  expect(game.cell(0).props['aria-invalid']).toBe(true);
  const late = game.cell(1).props.onContextMenu;
  act(() =>
    game
      .cell(1)
      .props.onPointerDown({ button: 2, isPrimary: true, preventDefault() {} }),
  );
  expect(changes.at(-1)[1]).toBe(0);
  key(1, '2');
  let prevented = false;
  act(() =>
    late({
      preventDefault() {
        prevented = true;
      },
    }),
  );
  expect(prevented).toBe(true);
  expect(changes.at(-1)[1]).toBe(2);
  act(() => game.button('undo').props.onClick());
  expect(changes.at(-1)[1]).toBe(0);
  act(() => game.button('redo').props.onClick());
  key(1, 'ArrowRight');
  expect(game.cell(2).props.tabIndex).toBe(0);
  act(() =>
    game.root
      .findAllByType('button')
      .find((b) => b.children.includes('3') && !b.props.role)
      .props.onClick(),
  );
  expect(changes.at(-1).slice(0, 3)).toEqual([1, 2, 3]);
  act(() => game.button('reset').props.onClick());
  expect(changes.at(-1)).toEqual(givens);
  game.unmount();
});

test('an alternate keyboard solution sends exactly the round ID, difficulty and digits', async () => {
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
    alternate.grid.forEach((digit, i) =>
      game.cell(i).props.onKeyDown({ key: String(digit), preventDefault() {} }),
    ),
  );
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual([{ session_id: 18, ...alternate }]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});
