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
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/compass/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { CompassIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage, strictPuzzle } from '../common/gameStorage';
import {
  analyze,
  emptyGrid,
  DIRECTIONS,
  validSession,
  validInfo,
  validState,
  validReplay,
  generate,
  validPuzzle,
  validReceipt,
  validRewardView,
  verify,
} from './engine';
import { accountId, requestCompass } from './request';
import { openSession, publicBoard, parseDraft, restoreMarks } from './draft';
import CompassGame from './CompassGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'exact Go puzzle and answer, level ' + puzzle.level + ' seed ' + seed,
    () => {
      expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
      expect(analyze(puzzle, solution)).toMatchObject({
        solved: true,
        satisfied: puzzle.compasses.length,
      });
    },
  );
}

test.each([1, 2, 3])(
  'level %i matches Go over 2048 seeds including uint32 boundaries',
  (level) => {
    const hash = createHash('sha256');
    const boards = [];
    const start = performance.now();
    for (const base of vectors.ranges)
      for (let i = 0; i < 512; i++) boards.push(generate(level, base + i));
    const elapsed = performance.now() - start;
    expect(boards).toHaveLength(2048);
    for (const board of boards) {
      const { puzzle, solution } = board;
      const k = puzzle.compasses.length;
      expect(puzzle.size).toBe(level * 2 + 4);
      expect(k).toBeGreaterThanOrEqual([5, 8, 11][level - 1]);
      expect(k).toBeLessThanOrEqual([7, 11, 15][level - 1]);
      expect(verify(puzzle, solution)).toBe(true);
      let visible = 0,
        zeros = 0,
        odd = 0;
      for (const [id, a] of puzzle.compasses.entries()) {
        const given = DIRECTIONS.map((d) => a[d]).filter((v) => v !== -1);
        expect(given.length).toBeGreaterThanOrEqual(2);
        visible += given.length;
        zeros += given.filter((x) => x === 0).length;
        let area = 0,
          top = 10,
          bottom = 0,
          left = 10,
          right = 0;
        for (let r = 0; r < solution.length; r++)
          for (let c = 0; c < solution.length; c++)
            if (solution[r][c] === id) {
              area++;
              top = Math.min(top, r);
              bottom = Math.max(bottom, r);
              left = Math.min(left, c);
              right = Math.max(right, c);
            }
        expect(area).toBeGreaterThanOrEqual(3);
        if (area < (bottom - top + 1) * (right - left + 1)) odd++;
      }
      expect(odd * 2).toBeGreaterThanOrEqual(k);
      expect(zeros).toBeGreaterThan(0);
      expect(visible / (4 * k)).toBeGreaterThanOrEqual(0.65);
      expect(visible / (4 * k)).toBeLessThanOrEqual(0.85);
      hash.update(JSON.stringify(board));
    }
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
    expect(elapsed / boards.length).toBeLessThanOrEqual(2);
  },
);

const session = {
  session_id: 18,
  level: 1,
  size: 6,
  compasses: Array.from({ length: 6 }, (_, row) => ({
    row,
    col: 0,
    north: 0,
    south: -1,
    east: -1,
    west: 0,
  })),
};
const solution = Array.from({ length: 6 }, (_, row) => Array(6).fill(row));
const alternate = solution.map((row) => row.slice());
alternate[3][5] = 2;
const blank = { board: publicBoard(session), grid: emptyGrid(session) };
const solved = { board: blank.board, grid: solution };

test('diagonals count twice, a compass never counts and any connected legal answer is accepted', () => {
  expect(verify(session, solution)).toBe(true);
  expect(verify(session, alternate)).toBe(true);
  const island = alternate.map((row) => row.slice());
  island[4][4] = 2;
  expect(verify(session, island)).toBe(false);
  expect(analyze(session, island).regions[2]).toMatchObject({
    split: true,
    excess: false,
  });
  const grid = solution.map((row) => row.slice());
  grid[0] = grid[1] = [0, 0, 0, 1, 1, 1];
  const p = {
    ...session,
    compasses: [
      { row: 1, col: 1, north: 3, south: 0, east: 2, west: 2 },
      { row: 0, col: 4, north: 0, south: 3, east: 2, west: 2 },
      ...session.compasses.slice(2),
    ],
  };
  expect(verify(p, grid)).toBe(true);
  expect(analyze(p, grid).regions[0]).toMatchObject({
    area: 6,
    north: 3,
    south: 0,
    east: 2,
    west: 2,
    complete: true,
  });
  for (const key of DIRECTIONS) {
    p.compasses[0][key]++;
    expect(verify(p, grid)).toBe(false);
    p.compasses[0][key]--;
  }
  grid[2][1] = 0;
  expect(analyze(p, grid).regions[0].excess).toBe(true);
  expect(verify(p, grid)).toBe(false);
});

test('sessions, replays and drafts reject bad IDs, dimensions, extra data and changed clues', () => {
  expect(strictPuzzle('compass')).toBe(true);
  expect(validSession(session)).toBe(true);
  expect(validState({ session })).toBe(true);
  expect(validState({ session, detail: {} })).toBe(false);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, session_id: 0 })).toBe(false);
  for (const patch of [
    { north: -2 },
    { east: 40 },
    { col: 6 },
    { south: null },
    { row: 1 },
    { row: -0 },
    { seed: 0 },
  ]) {
    const compasses = [
      { ...session.compasses[0], ...patch },
      ...session.compasses.slice(1),
    ];
    expect(validPuzzle({ ...session, compasses })).toBe(false);
  }
  for (const value of [null, -0, -1, 6, 1.5, '0', false]) {
    const grid = solution.map((row) => row.slice());
    grid[0][2] = value;
    expect(verify(session, grid)).toBe(false);
    expect(validReplay({ session_id: 18, grid })).toBe(false);
  }
  for (const grid of [
    null,
    [],
    solution.slice(1),
    [[], ...solution.slice(1)],
  ]) {
    expect(verify(session, grid)).toBe(false);
    expect(validReplay({ session_id: 18, grid })).toBe(false);
  }
  const wrong = solution.map((row) => row.slice());
  wrong[2][0] = 1;
  expect(verify(session, wrong)).toBe(false);
  expect(
    parseDraft({ session_id: 18, marks: { ...blank, grid: wrong } }),
  ).toBeNull();
  const other = structuredClone(solved);
  other.board.compasses[0].east = 4;
  expect(restoreMarks(session, other)).toEqual(blank.grid);
  expect(restoreMarks(session, solved)).toEqual(solution);
  expect(generate(4, 0)).toBeNull();
  for (const seed of [-1, -0, 2 ** 32, NaN, 1.2])
    expect(generate(1, seed)).toBeNull();
});

test('reward views accept disabled payouts and fractional coins but reject incomplete or unusable rules', () => {
  const rule = {
    daily_rewards: 0,
    min_seconds_per_coin: 0,
    tiers: [{ score: 2, coins: 0.01 }],
  };
  const progress = {
    plays_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    earned_today: 0,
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
  const info = {
    ...view,
    key: 'compass',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    game_day: '2026-12-25',
    server_time: 1798156800,
    day_ends_at: 1798243200,
    play_turnstile: { required: false, site_key: '' },
    levels: [6, 8, 10].map((size, i) => ({ size, level: i + 1 })),
  };
  expect(validInfo(info)).toBe(true);
  expect(validInfo({ ...info, seed: 1 })).toBe(false);
  expect(validInfo({ ...info, levels: info.levels.slice(1) })).toBe(false);
  expect(validInfo({ ...info, play_turnstile: null })).toBe(false);
  for (const tiers of [null, [], [null], 'bad', [{ score: 4, coins: 1 }]]) {
    expect(validRewardView({ ...view, rule: { ...rule, tiers } })).toBe(false);
  }
  expect(validRewardView({ ...view, progress: {} })).toBe(false);
  expect(validRewardView({ ...view, balance: null })).toBe(false);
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
  const payload = { session_id: 18, grid: solution };
  expect(validReceipt(receipt, payload)).toBe(true);
  expect(validReceipt(receipt, { ...payload, grid: [] })).toBe(false);
  for (const patch of [
    { session_id: 19 },
    { score: 2, best_score: 2 },
    { best_score: 0 },
    { balance: -1 },
    { reward: -0 },
    { limited_by: 'unknown' },
    { detail: {} },
    { progress: { ...progress, plays_today: undefined } },
    { progress: { ...receipt.progress, pending_reward: -0.5 } },
    { rule: { ...rule, tiers: [...rule.tiers, ...rule.tiers] } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'compass')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'compass').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).compass).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.compass.name',
  });
  expect(getGameLevelNames((k) => k).compass).toEqual([
    'games.compass.easy',
    'games.compass.medium',
    'games.compass.hard',
  ]);
  expect(GAME_ICONS.compass).toBe(CompassIcon);
  expect(GAME_PAGES.compass).toBeDefined();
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
        <CompassGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.compass.' + key)),
    board: () => tree.root.findByProps({ className: 'compass-board' }),
    unmount: () => act(() => tree.unmount()),
  };
}
test('one pointer paints a continuous undoable stroke, respects anchors and ignores other fingers', async () => {
  let grid;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onProgress: (_, m) => {
      grid = m.grid;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const currentTarget = {
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 300, height: 300 }),
    focus() {},
    setPointerCapture() {},
  };
  const send = (kind, r, c, pointerId = 7, button = 0) =>
    act(() =>
      game.board().props[kind]({
        currentTarget,
        button,
        pointerId,
        preventDefault() {},
        clientX: c * 50 + 20,
        clientY: r * 50 + 20,
      }),
    );
  send('onPointerDown', 2, 0);
  send('onPointerMove', 4, 2);
  send('onPointerUp', 4, 2);
  expect(grid[4][2]).toBe(2);
  expect(analyze(session, grid).regions[2].split).toBe(false);
  act(() => game.button('undo').props.onClick());
  expect(grid).toEqual(blank.grid);
  send('onPointerDown', 2, 0);
  send('onPointerDown', 3, 0, 8);
  send('onPointerMove', 3, 5, 8);
  send('onPointerUp', 3, 5, 8);
  send('onPointerMove', 2, 5);
  send('onPointerUp', 2, 5);
  expect(grid[2]).toEqual(solution[2]);
  expect(grid[3]).toEqual(blank.grid[3]);
  act(() => game.button('undo').props.onClick());
  expect(grid).toEqual(blank.grid);
  act(() => game.button('redo').props.onClick());
  send('onPointerDown', 2, 0, 9, 2);
  send('onPointerUp', 2, 3, 9, 2);
  expect(grid[2]).toEqual([2, -1, -1, -1, 2, 2]);
  expect(
    game.root.findByProps({ className: 'compass-status' }).props['data-state'],
  ).toBe('bad');
  act(() => game.button('reset').props.onClick());
  expect(grid).toEqual(blank.grid);
  act(() => game.button('undo').props.onClick());
  expect(grid[2]).toEqual([2, -1, -1, -1, 2, 2]);
  game.unmount();
});

test('keyboard shortcuts respect IME, shift brushes, clear and send only the alternate partition', async () => {
  let grid, payload;
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onProgress: (_, m) => {
      grid = m.grid;
    },
    onFinish: async (body) => {
      payload = body;
      return { error: 'early' };
    },
  });
  await act(async () => game.button('resume').props.onClick());
  const key = (key, extra = {}) =>
    act(() =>
      game.board().props.onKeyDown({ key, preventDefault() {}, ...extra }),
    );
  for (let i = 0; i < 3; i++) key('ArrowDown');
  for (let i = 0; i < 5; i++) key('ArrowRight');
  key('Delete', { nativeEvent: { isComposing: true } });
  key('Backspace', { keyCode: 229 });
  expect(grid).toEqual(solution);
  key('Delete');
  expect(grid[3][5]).toBe(-1);
  key('2');
  key(']');
  key('4', { isComposing: true });
  key('Enter');
  expect(grid).toEqual(alternate);
  act(() =>
    game.root.findByProps({ className: 'compass-stage' }).props.onKeyDown({
      ctrlKey: true,
      key: 'z',
      nativeEvent: { keyCode: 229 },
    }),
  );
  expect(grid).toEqual(alternate);
  await act(async () => game.button('finish').props.onClick());
  expect(payload).toEqual({ session_id: 18, grid: alternate });
  game.unmount();
});

test('malformed accounts cannot dispatch, late 401s and aborted responses are inert', async () => {
  for (const user of [
    null,
    [],
    {},
    { id: [] },
    { id: '31' },
    { id: 0 },
    { id: -1 },
    { id: 1.5 },
    { id: { valueOf: null } },
    Object.create({ id: 31 }),
    Object.defineProperty({}, 'id', {
      enumerable: true,
      get() {
        throw new Error('corrupt account');
      },
    }),
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error('corrupt account');
        },
      },
    ),
  ]) {
    expect(accountId(user)).toBeNull();
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let owner = '{"id":31}';
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => owner },
  });
  try {
    const request = new AbortController();
    let reject,
      config,
      dispatches = 0;
    const api = {
      post: (_, body, options) => {
        dispatches++;
        config = options;
        return new Promise((_, fail) => {
          reject = fail;
        });
      },
    };
    const call = () =>
      requestCompass(
        api,
        31,
        request.signal,
        (k) => k,
        '/api/game/compass/submit',
        { session_id: 18, grid: solution },
      );
    const late = call();
    expect(config.skipErrorHandler).toBe(true);
    owner = '{"id":32}';
    reject({ response: { status: 401 } });
    expect(await late).toMatchObject({
      network: true,
      error: 'games.compass.changed',
    });
    for (const corrupt of [
      '{',
      'null',
      '[]',
      '{"id":{"toString":null}}',
      '{"id":"31"}',
    ]) {
      owner = corrupt;
      expect(await call()).toMatchObject({ network: true });
    }
    expect(dispatches).toBe(1);
    owner = '{"id":31}';
    const current = call();
    reject({ response: { status: 401 } });
    expect(await current).toMatchObject({ auth: true });
    const pending = call();
    request.abort();
    reject({ response: { status: 401 } });
    expect(await pending).toMatchObject({ network: true });
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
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
      return { data: { session_id: 18, score: 1, reward: 0 } };
    },
  });
  for (const key of ['resume', 'finish']) {
    const click = game.button(key).props.onClick;
    await act(async () => {
      await Promise.all([click(), click()]);
    });
  }
  expect(starts).toBe(1);
  expect(sent).toEqual([{ session_id: 18, grid: solution }]);
  expect(game.board().props['aria-disabled']).toBe(true);
  expect(game.button('undo').props.disabled).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(sent).toEqual(Array(2).fill({ session_id: 18, grid: solution }));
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
  expect(game.board().props['aria-disabled']).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('compass:v1:31', initial);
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
    hook = usePuzzleStorage(userId, 'compass', parseDraft, validReplay, config);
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

test('a pending replay arriving during start or resume keeps the new board inactive', () => {
  for (const id of [18, 19]) {
    const h = storageHarness();
    const response = { ...session, session_id: id };
    const draft = h.hook();
    expect(draft.pending).toEqual([]);
    const payload = { session_id: 18, grid: solution };
    draft.store.current.save(payload, Date.now());
    act(() => {
      expect(openSession(draft, response)).toBeNull();
      draft.save(id, blank);
    });
    expect(h.disk.has('compass:v1:31')).toBe(false);
    expect(h.hook().pending.map((entry) => entry.payload)).toEqual([payload]);
    act(() => {
      const resolve = h.hook().beginReplay(payload, true);
      expect(resolve()).toBe(true);
      expect(openSession(h.hook(), response)?.data).toEqual(response);
    });
    h.close();
  }
});

test('a menu observes new notes without reloading and unreadable storage is never overwritten', () => {
  const h = storageHarness();
  const key = 'compass:v1:31';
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
  const key = 'compass:v1:31';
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
      grid: alternate,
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
  h.sync('compass:v1:10');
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
  store.save({ session_id: 23, grid: solution, score: 3 }, Date.now());
  store.save({ session_id: 24, grid: solution }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:compass:24';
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
    expect(JSON.parse(h.disk.get('compass:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'compass:v1:31';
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
  const key = 'game-replay:v1:31:compass:18';
  const first = { session_id: 18, grid: solution };
  const second = { session_id: 18, grid: alternate };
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
  old.store.current.save({ session_id: 42, grid: solution }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set('compass:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('compass:v1:31')).toBe(false);
  expect(h.disk.get('compass:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:compass:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(
    last.beginReplay({ session_id: 18, grid: solution }, false),
  ).toBeNull();
  last.clear(18);
  expect(h.disk.get('compass:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:compass:';
  const store = h.hook().store.current;
  store.save({ session_id: 18, grid: solution }, Date.now());
  const record = JSON.parse(h.disk.get(prefix + 18));
  const replacement = {
    ...record,
    payload: { session_id: 18, grid: alternate },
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
        payload: { session_id: id, grid: solution },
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
  const key = 'game-replay:v1:31:compass:18';
  const payload = { session_id: 18, grid: solution };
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
  const key = 'game-replay:v1:31:compass:18';
  const payload = { session_id: 18, grid: solution };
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
      game: 'compass',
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
      .beginReplay({ session_id: 18, grid: solution }, false);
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
  const queued = h
    .hook()
    .beginReplay({ session_id: 18, grid: solution }, false);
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
  for (const key of ['compass:v1:31', 'game-replay:v1:31:compass:18']) {
    expect(readGameStorage(key, 4096, storage).ok).toBe(false);
  }
  expect(readGameStorage('user', 4096, storage).ok).toBe(true);
});
