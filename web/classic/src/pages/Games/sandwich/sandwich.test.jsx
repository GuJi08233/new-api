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
import vectors from '../../../../../../pkg/sandwich/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { SandwichIcon } from '../common/GameIcons';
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
  verify,
} from './engine';
import SandwichGame from './SandwichGame';

const puzzle = {
  level: 1,
  size: 4,
  clues: [
    [0, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  rowClues: [5, 0, -1, 0],
  colClues: [5, 0, 0, -1],
};
const first = [
  [1, 2, 3, 4],
  [2, 3, 4, 1],
  [3, 4, 1, 2],
  [4, 1, 2, 3],
];
const alternative = [
  [4, 2, 3, 1],
  [2, 3, 1, 4],
  [3, 1, 4, 2],
  [1, 4, 2, 3],
];
const session = { session_id: 18, ...puzzle };
const solution = { size: 4, grid: alternative };
const solved = {
  board: publicBoard(session),
  grid: alternative,
  notes: emptyGrid(4),
};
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

for (const { puzzle, seed, solution } of vectors.boards) {
  test('matches Go at level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(validSession({ ...puzzle, session_id: 18 })).toBe(true);
    expect(analyze(puzzle, puzzle.clues).conflicts.size).toBe(0);
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      filled: puzzle.size ** 2,
    });
    expect(verify(puzzle, puzzle.clues)).toBe(false);
    expect(
      validReplay({ session_id: 18, size: puzzle.size, grid: solution }),
    ).toBe(true);
  });
}

test('both Latin squares from TestAnyMatchingLatinSquare win with no box constraint', () => {
  for (const grid of [first, alternative]) {
    expect(verify(puzzle, grid)).toBe(true);
    expect(
      verify(
        { ...puzzle, clues: [[0, 3, 0, 0], ...puzzle.clues.slice(1)] },
        grid,
      ),
    ).toBe(false);
    for (const axis of ['rowClues', 'colClues']) {
      const edge = puzzle[axis].slice();
      edge[1] = 2;
      expect(verify({ ...puzzle, [axis]: edge }, grid)).toBe(false);
      edge[1] = 0;
      edge[0] = 0;
      expect(verify({ ...puzzle, [axis]: edge }, grid)).toBe(false);
      edge[0] = -1;
      expect(verify({ ...puzzle, [axis]: edge }, grid)).toBe(true);
    }
  }
  const oneGap = [
    [1, 2, 4, 3],
    [2, 3, 1, 4],
    [3, 4, 2, 1],
    [4, 1, 3, 2],
  ];
  const p = { ...puzzle, rowClues: [2, 0, 2, 0], colClues: [5, 0, 0, 0] };
  expect(verify(p, oneGap)).toBe(true);
  expect(verify({ ...p, rowClues: [2, 0, 3, 0] }, oneGap)).toBe(false);
});

test('duplicates on each axis, partial sums and immutable public clues', () => {
  const p = {
    ...puzzle,
    clues: emptyGrid(4),
    rowClues: [-1, -1, -1, -1],
    colClues: [-1, -1, -1, -1],
  };
  for (const grid of [
    first.map((row) => row.map(() => row[0])),
    first.map(() => first[0]),
  ]) {
    expect(verify(p, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(analyze(p, grid).duplicate).toBe(true);
  }
  const grid = structuredClone(puzzle.clues);
  grid[0][0] = 1;
  grid[0][2] = 4;
  const before = structuredClone(grid);
  expect(analyze(puzzle, grid).rows[0]).toBe('impossible');
  expect(validPuzzle({ ...puzzle, clues: grid })).toBe(false);
  expect(grid).toEqual(before);
  expect(analyze(puzzle, puzzle.clues).rows[0]).toBe('open');
});

test('untrusted dimensions, sums, digits and noncanonical payloads cannot reach a round or replay', () => {
  for (const change of [
    { size: 3 },
    { level: '1' },
    { level: 2 },
    { clues: null },
    { clues: [...puzzle.clues, []] },
    { rowClues: Array(4) },
    { rowClues: [0, 0, 0] },
    { colClues: [-2, 0, 0, 0] },
    { colClues: [1, 0, 0, 0] },
    { rowClues: [6, 0, 0, 0] },
    { rowClues: [-0, 0, 0, 0] },
  ]) {
    expect(validPuzzle({ ...puzzle, ...change })).toBe(false);
  }
  for (const value of [
    0,
    -1,
    5,
    -0,
    1.2,
    '1',
    true,
    null,
    undefined,
    NaN,
    Infinity,
  ]) {
    const grid = structuredClone(first);
    grid[0][0] = value;
    expect(verify(puzzle, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
  }
  for (const id of [0, -1, 2 ** 53, '18', null]) {
    expect(validSession({ ...session, session_id: id })).toBe(false);
    expect(validReplay({ ...answer, session_id: id })).toBe(false);
  }
  expect(validReplay({ ...answer, notes: [] })).toBe(false);
  expect(validReplay({ ...answer, level: 1 })).toBe(false);
  expect(validReceipt({ ...receipt, session_id: 19 }, answer)).toBe(false);
  expect(validReceipt({ ...receipt, score: 2, best_score: 2 }, answer)).toBe(
    false,
  );
  expect(validReceipt({ ...receipt, progress: null }, answer)).toBe(false);
  expect(validReceipt({ ...receipt, reward: -1 }, answer)).toBe(false);
});

test('draft notes stay bound to both clue axes, fixed cells and their round', () => {
  const blank = restoreMarks(session, null);
  expect(blank).toEqual({ grid: puzzle.clues, notes: emptyGrid(4) });
  expect(restoreMarks(session, solved)).toEqual({
    grid: alternative,
    notes: emptyGrid(4),
  });
  for (const axis of ['rowClues', 'colClues']) {
    expect(
      restoreMarks({ ...session, [axis]: [-1, -1, -1, -1] }, solved),
    ).toEqual(blank);
  }
  const marks = { board: puzzle, ...blank };
  marks.notes[0][0] = 15;
  expect(parseDraft({ session_id: 18, marks })).not.toBeNull();
  for (const change of [
    { notes: [[16, 0, 0, 0], ...marks.notes.slice(1)] },
    { notes: [[0, 1, 0, 0], ...marks.notes.slice(1)] },
    { grid: emptyGrid(4) },
    { grid: alternative },
    { solution: first },
    { board: { ...puzzle, seed: 42 } },
  ])
    expect(
      parseDraft({ session_id: 18, marks: { ...marks, ...change } }),
    ).toBeNull();
});
test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'sandwich')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'sandwich').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).sandwich).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.sandwich.name',
  });
  expect(getGameLevelNames((k) => k).sandwich).toEqual([
    'games.sandwich.easy',
    'games.sandwich.medium',
    'games.sandwich.hard',
  ]);
  expect(GAME_ICONS.sandwich).toBe(SandwichIcon);
  expect(GAME_PAGES.sandwich).toBeDefined();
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
        <SandwichGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.sandwich.' + key)),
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

test('a locked answer keeps its row and column clues available to keyboard users', async () => {
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async () => ({ network: true }),
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  const key = (index, value) =>
    act(() => game.cell(index).props.onKeyDown(keyboard(value)));
  key(0, 'ArrowRight');
  key(1, 'ArrowDown');
  key(5, 'ArrowDown');
  const cell = game.cell(9);
  expect(cell.props.tabIndex).toBe(0);
  expect(cell.props['aria-readonly']).toBe(true);
  const headers = cell.props['aria-describedby']
    .split(' ')
    .map((id) => game.board().findByProps({ id }));
  expect(headers.map((node) => node.props.role)).toEqual([
    'rowheader',
    'columnheader',
  ]);
  expect(headers.map((node) => node.children[0])).toEqual(['–', '0']);
  key(9, 'Backspace');
  expect(game.cell(9).children[0]).toBe(String(alternative[2][1]));
  expect(game.button('retry')).toBeDefined();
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
test('an explicit read limit cannot relax the puzzle record limit', () => {
  const storage = () => ({
    getItem: () => JSON.stringify({ data: 'x'.repeat(2048) }),
  });
  for (const key of ['sandwich:v1:31', 'game-replay:v1:31:sandwich:18']) {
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
      requestGame(api, 31, (k) => k, '/api/game/sandwich/submit', {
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
      error: 'games.sandwich.changed',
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
    error: 'games.sandwich.changed',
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
    draft = usePuzzleStorage(31, 'sandwich', parseDraft, validReplay, {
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
    const key = 'game-replay:v1:31:sandwich:18';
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
    expect(JSON.parse(disk.get('sandwich:v1:31')).marks).toEqual(solved);
    expect(disk.has('sandwich:v1:32')).toBe(false);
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
    key: 'sandwich',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [4, 5, 6].map((size, i) => ({ level: i + 1, size })),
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

const keyboard = (key, options = {}) => ({
  key,
  preventDefault() {},
  ...options,
});

test('pencil marks, keypad, locked givens, IME and history work on the same draft', async () => {
  let draft;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onProgress: (id, marks) => {
      expect(id).toBe(18);
      draft = marks;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const key = (index, value, options) =>
    act(() => game.cell(index).props.onKeyDown(keyboard(value, options)));
  const press = (name) => act(() => game.button(name).props.onClick());
  const pad = (digit) =>
    act(() =>
      game.root
        .findByProps({ className: 'sandwich-pad' })
        .findAllByType('button')
        [digit - 1].props.onClick(),
    );
  key(0, 'ArrowRight');
  expect(game.cell(1).props.tabIndex).toBe(0);
  key(1, '4');
  expect(draft.grid[0][1]).toBe(2);
  key(1, 'a');
  expect(game.cell(0).props.tabIndex).toBe(0);
  key(0, '1', { nativeEvent: { isComposing: true } });
  key(0, '4', { keyCode: 229 });
  key(0, '5');
  expect(draft.grid[0][0]).toBe(0);
  key(0, 'n');
  pad(2);
  key(0, '4');
  expect(draft.notes[0][0]).toBe(10);
  expect(draft.grid[0][0]).toBe(0);
  key(0, '4', { repeat: true });
  expect(draft.notes[0][0]).toBe(10);
  press('pencil');
  pad(2);
  expect(draft.notes[0][0]).toBe(0);
  expect(game.cell(0).props['aria-invalid']).toBe(true);
  expect(game.cell(1).props['aria-invalid']).toBe(true);
  press('undo');
  expect(draft.notes[0][0]).toBe(10);
  press('redo');
  expect(draft.grid[0][0]).toBe(2);
  press('reset');
  expect(draft.grid).toEqual(puzzle.clues);
  press('undo');
  press('erase');
  expect(game.button('redo').props.disabled).toBe(true);
  expect(draft.grid[0][0]).toBe(0);
  expect(puzzle.clues[0][0]).toBe(0);
  game.unmount();
});

test('a delayed pointer contextmenu cannot erase a newer digit or a keyboard edit', async () => {
  let draft;
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onProgress: (_, marks) => {
      draft = marks;
    },
  });
  await act(async () => game.button('resume').props.onClick());
  const right = (pointerType) =>
    act(() =>
      game.cell(0).props.onPointerDown({
        pointerType,
        button: 2,
        isPrimary: true,
        preventDefault() {},
        currentTarget: { focus() {} },
      }),
    );
  const key = (k, options) =>
    act(() => game.cell(0).props.onKeyDown(keyboard(k, options)));
  right('touch');
  expect(draft.grid[0][0]).toBe(4);
  right('mouse');
  expect(draft.grid[0][0]).toBe(0);
  act(() => game.button('undo').props.onClick());
  let menus = 0;
  for (const event of [{ pointerId: 42 }, {}, { pointerType: 'touch' }]) {
    act(() =>
      game.board().props.onContextMenu({
        ...event,
        preventDefault() {
          menus++;
        },
      }),
    );
    expect(draft.grid[0][0]).toBe(4);
    key('F10', { shiftKey: true });
    expect(draft.grid[0][0]).toBe(0);
    key('4');
  }
  expect(menus).toBe(3);
  key('ContextMenu');
  expect(draft.grid[0][0]).toBe(0);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('the last missing digit enables submission of either solution with no notes or private fields', async () => {
  for (const grid of [first, alternative]) {
    const sent = [];
    const game = mountGame({
      onStart: async () => ({ data: session }),
      onFinish: async (payload) => {
        sent.push(payload);
        return { data: receipt };
      },
    });
    await act(async () => game.button('start').props.onClick());
    for (const [i, v] of grid.flat().entries()) {
      expect(game.button('finish')).toBeUndefined();
      act(() => game.cell(i).props.onKeyDown(keyboard(String(v))));
    }
    await act(async () => game.button('finish').props.onClick());
    expect(sent).toEqual([{ session_id: 18, size: 4, grid }]);
    expect(game.button('again')).toBeDefined();
    game.unmount();
  }
});
