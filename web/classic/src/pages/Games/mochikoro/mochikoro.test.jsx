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
import { requestGame, useGameAccount } from './request';
import { accountId, setUserData } from '../../../helpers/data';
import { storedUserId } from '../common/usePuzzleRequest';
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/mochikoro/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { MochikoroIcon } from '../common/GameIcons';
import {
  createReplayStore,
  gameContextUserId,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  analyze,
  blank,
  initialMarks,
  generate,
  parseDraft,
  validInfo,
  validPuzzle,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import MochikoroGame from './MochikoroGame';
import { usePuzzleStorage } from '../common/usePuzzleStorage';

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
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

test('Mochikoro is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.mochikoro).toBeDefined();
  expect(GAME_ICONS.mochikoro).toBe(MochikoroIcon);
  expect(GAME_ORDER.filter((key) => key === 'mochikoro')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('mochikoro')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).mochikoro).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.mochikoro.name',
  });
});

test('all boundary seeds and 2048 complete boards per level agree with Go', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(new Set(solution.flat()).size).toBe(2);
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (const [i, size] of [6, 8, 10].entries()) {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const started = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - started;
      const white = solution.flat().filter((v) => v === 0).length;
      const shown = puzzle.clues.flat().filter(Boolean);
      const { islands, invalid, solved } = analyze(puzzle, solution);
      expect(solved).toBe(true);
      expect(invalid.size).toBe(0);
      expect(white / (size * size)).toBeGreaterThanOrEqual(0.45);
      expect(white / (size * size)).toBeLessThanOrEqual(0.65);
      expect(shown.length / islands.length).toBeGreaterThanOrEqual(0.65);
      expect(shown.length / islands.length).toBeLessThanOrEqual(0.85);
      expect(new Set(shown).size).toBeGreaterThanOrEqual(2);
      expect(islands.length).toBeGreaterThanOrEqual(5);
      expect(
        islands.some(({ width, height }) => Math.min(width, height) > 1),
      ).toBe(true);
      expect(
        islands.some(
          ({ width, height }) =>
            Math.min(width, height) === 1 && width + height > 2,
        ),
      ).toBe(true);
      expect(verify(puzzle, blank(size))).toBe(false);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(2);
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    console.info('Mochikoro', size, 'mean ms', elapsed / 2048);
    expect(elapsed / 2048).toBeLessThanOrEqual(2);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
  // The per-level budgets alone allow 3 × 2048 × 2 ms, plus validation.
}, 20_000);

const domino = { level: 1, size: 6, clues: blank(6) };
domino.clues[0][0] = 2;
const horizontal = blank(6).map((row, r) =>
  row.map((_, c) => (r + Math.floor(c / 2)) % 2),
);
const vertical = blank(6).map((row, r) =>
  row.map((_, c) => (Math.floor(r / 2) + c) % 2),
);
const checkers = blank(6).map((row, r) => row.map((_, c) => (r + c) % 2));

test('one set of clues can admit both orientations and unnumbered rectangles', () => {
  for (const grid of [horizontal, vertical]) {
    expect(verify(domino, grid)).toBe(true);
    expect(validReplay({ ...answer, grid })).toBe(true);
  }
  const clues = blank(6);
  const p = { ...domino, clues };
  expect(verify(p, checkers)).toBe(true);
  expect(verify(p, blank(6))).toBe(true);
  expect(
    verify(
      p,
      blank(6).map((row) => row.fill(1)),
    ),
  ).toBe(false);
  for (const k of [1, 3, 36]) {
    clues[0][0] = k;
    expect(verify(p, horizontal)).toBe(false);
  }
  clues[0][0] = clues[0][1] = 2;
  expect(verify(p, horizontal)).toBe(false);
  expect(verify(p, vertical)).toBe(false);
  expect(analyze(p, horizontal).byCell[0].status).toBe('multiple');
  const dotted = horizontal.map((row) => row.slice());
  dotted[0][1] = 2;
  expect(analyze(domino, dotted).solved).toBe(true);
  expect(verify(domino, dotted)).toBe(false);
  for (const bad of [-0, -1, 37, 0.1, null, '2', undefined]) {
    clues[0][0] = bad;
    expect(validPuzzle(p)).toBe(false);
  }
});

test('a missing corner, an isolated corner and a pool each fail independently', () => {
  const clues = blank(6);
  const p = { ...domino, clues };
  const hollow = blank(6);
  hollow[2][2] = 1;
  expect(analyze(p, hollow).invalid.size).toBe(35);
  expect(verify(p, hollow)).toBe(false);
  const grid = checkers.map((row) => row.slice());
  grid[0][1] = 0;
  expect(analyze(p, grid).byCell[0].status).toBe('corner');
  expect(verify(p, grid)).toBe(false);
  grid[0][1] = grid[1][1] = 1;
  expect(analyze(p, grid).disconnected).toBe(true);
  expect(analyze(p, grid).pools.size).toBe(0);
  expect(verify(p, grid)).toBe(false);
  grid[0][0] = 1;
  expect(analyze(p, grid).disconnected).toBe(false);
  expect(analyze(p, grid).pools).toEqual(new Set([0, 1, 6, 7]));
  expect(verify(p, grid)).toBe(false);
  expect(validReplay({ ...answer, grid })).toBe(false);
});

test('invalid account objects and throwing getters fail closed', () => {
  const broken = {
    get id() {
      throw Error('denied');
    },
  };
  const revoked = Proxy.revocable({ id: 31 }, {});
  revoked.revoke();
  expect(
    gameContextUserId([
      {
        get user() {
          throw Error('broken');
        },
      },
    ]),
  ).toBeNull();
  for (const user of [
    broken,
    revoked.proxy,
    {
      get id() {
        return 31;
      },
    },
    new Proxy({ id: 31 }, { get: () => 32 }),
    new Proxy(
      { id: 31 },
      {
        get() {
          throw Error('denied');
        },
      },
    ),
    Object.create({ id: 31 }),
    Object.assign([], { id: 31 }),
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw Error('denied');
        },
      },
    ),
    { id: '31' },
    null,
  ]) {
    expect(accountId(user)).toBeNull();
  }
  expect(accountId({ id: 31 })).toBe(31);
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
      requestGame(api, 31, (k) => k, '/api/game/mochikoro/submit', {
        body: answer,
      });
    for (const id of [null, {}, [31], '31', -1, 0, 1.1, 2 ** 53]) {
      user = JSON.stringify({ id });
      expect(storedUserId()).toBeNull();
      expect((await submit()).network).toBe(true);
    }
    for (const damaged of [
      '{"id":31,"id":31}',
      '{"id":31.00000000000000001}',
      '{',
    ]) {
      user = damaged;
      expect(storedUserId()).toBeNull();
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
      error: 'games.mochikoro.changed',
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
    draft = usePuzzleStorage(31, 'mochikoro', parseDraft, validReplay, {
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
    act(() => draft.save(17, easy.solution));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:mochikoro:17';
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
    expect(JSON.parse(disk.get('mochikoro:v1:31')).marks).toEqual(
      easy.solution,
    );
    expect(disk.has('mochikoro:v1:32')).toBe(false);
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
    act(() => setUserData({ id: 32 }));
    expect(tree.toJSON()).toBeNull();
    act(() => setUserData({ id: 31 }));
    expect(tree.toJSON()).not.toBeNull();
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
    key: 'mochikoro',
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

test('contract rejects sparse, malformed or incomplete records and mismatched receipts', () => {
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, size: 7 })).toBe(false);
  expect(validSession({ ...session, clues: Array(6) })).toBe(false);
  expect(validSession({ ...session, clues: session.clues.map(() => -1) })).toBe(
    false,
  );
  expect(validReplay(answer)).toBe(true);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { detail: {} },
    { session_id: 18 },
    { score: 2 },
    { progress: {} },
    { progress: { ...receipt.progress, plays_today: 0.5 } },
    { reward: -1 },
    { balance: NaN },
    { rule: null },
    { rule: { ...receipt.rule, tiers: [] } },
    { rule: { ...receipt.rule, tiers: Array(2) } },
    { rule: { ...receipt.rule, extra: true } },
    { progress: { ...receipt.progress, detail: {} } },
    { best_score: 0 },
    { limited_by: 'corrupt' },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
  }
  for (const bad of [null, '/', -1, -0, 1.5, 3, false, undefined]) {
    const grid = easy.solution.map((row) => row.slice());
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [blank(7), Array(6), [[], ...blank(6).slice(1)]]) {
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  }
  expect(validReplay({ ...answer, grid: blank(6) })).toBe(false);
  expect(parseDraft({ session_id: 17, marks: blank(6) })).not.toBeNull();
});

function renderGame(props = {}, width = 600) {
  const practice = { level: 1, size: 6, clues: blank(6) };
  practice.clues[0][3] = 1;
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.mochikoro.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  const scrolled = [];
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <MochikoroGame
          ready
          onStart={async (level) => ({
            data: {
              session_id: 17,
              ...(level === 1 ? practice : generate(level, 0).puzzle),
            },
          })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          focus() {},
          scrollIntoView: () => scrolled.push(props['aria-label']),
        }),
      },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'mochikoro-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.mochikoro.' + key) ||
          b.props['aria-label'] === 'games.mochikoro.' + key,
      );
  return {
    tree,
    cells,
    scrolled,
    button,
    press: (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    tap: (i, right = false) =>
      act(() =>
        cells()[i].props[right ? 'onContextMenu' : 'onClick']({
          preventDefault() {},
        }),
      ),
    key: (key, options = {}) =>
      act(() =>
        cells()
          .find((c) => c.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('fixed numbers resist every brush and keyboard, and a dot on one invalidates the draft', async () => {
  const marks = horizontal.map((row) => row.slice());
  marks[0][0] = 2;
  const g = renderGame({
    onResume: async () => ({ data: { session_id: 17, ...domino }, marks }),
  });
  await g.press('resume');
  expect(g.cells().every((cell) => cell.props['data-value'] === 0)).toBe(true);
  expect(g.cells()[0].props['aria-disabled']).toBe(true);
  g.tap(0);
  g.tap(0, true);
  for (const key of [' ', 'B', 'x', 'Backspace']) g.key(key);
  expect(g.button('undo').props.disabled).toBe(true);
  expect(g.cells()[0].props['data-value']).toBe(0);
  g.close();
});

test('live island and pool outlines update after edits, undo and redo', async () => {
  const clues = blank(6);
  clues[5][5] = 1;
  const g = renderGame({
    onResume: async () => ({
      data: { session_id: 17, ...domino, clues },
      marks: checkers,
    }),
  });
  await g.press('resume');
  const cell = (i) => g.cells()[i].props;
  expect(cell(0)['data-status']).toBe('met');
  expect(g.button('finish').props.disabled).toBe(false);
  g.tap(7);
  expect(cell(0)['aria-invalid']).toBe(true);
  expect(g.button('finish').props.disabled).toBe(true);
  g.tap(0);
  for (const i of [0, 1, 6, 7]) expect(cell(i)['aria-invalid']).toBe(true);
  expect(cell(2)['aria-invalid']).toBe(false);
  await g.press('undo');
  await g.press('undo');
  expect(g.cells().some((c) => c.props['aria-invalid'])).toBe(false);
  await g.press('redo');
  expect(cell(0)['data-invalid']).toBe(true);
  g.close();
});

test('either diagonal bridge can be removed and the alternate solution submitted', async () => {
  let submitted;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
    onFinish: async (payload) => {
      submitted = payload;
      return { data: receipt };
    },
  });
  await g.press('resume');
  g.tap(12);
  expect(g.button('finish').props.disabled).toBe(false);
  g.tap(24);
  expect(g.button('finish').props.disabled).toBe(true);
  expect(g.cells()[19].props['aria-invalid']).toBe(true);
  expect(
    g.tree.root.findAllByProps({ role: 'alert' }).map((node) => node.children),
  ).toEqual([['games.mochikoro.split']]);
  await g.press('eraser');
  g.tap(12);
  expect(g.cells()[19].props['aria-invalid']).toBe(false);
  expect(g.button('finish').props.disabled).toBe(false);
  await g.press('finish');
  const alternate = easy.solution.map((row) => row.slice());
  alternate[4][0] = 1;
  expect(submitted).toEqual({ session_id: 17, grid: alternate });
  expect(validReplay(submitted)).toBe(true);
  expect(g.button('again')).toBeDefined();
  g.close();
});

test('oversized and merged islands are highlighted even when their numbers scroll offscreen', async () => {
  for (const [count, second] of [
    [1, 0],
    [2, 2],
  ]) {
    const clues = blank(6);
    clues[0][0] = count;
    clues[0][1] = second;
    const g = renderGame(
      {
        onResume: async () => ({
          data: { session_id: 17, ...domino, clues },
          marks: horizontal,
        }),
      },
      220,
    );
    await g.press('resume');
    for (const i of [0, 1])
      expect(g.cells()[i].props['aria-invalid']).toBe(true);
    await g.press('next');
    expect(g.cells()[0].props['aria-invalid']).toBe(true);
    expect(
      g.tree.root
        .findByProps({ className: 'mochikoro-overview' })
        .findAllByType('rect')[0].props.fill,
    ).toBe('#df3444');
    g.close();
  }
});

test('cycle, brushes, right click and keyboard share history', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  for (const v of [1, 2, 0]) {
    g.tap(1);
    expect(saved[0][1]).toBe(v);
  }
  g.tap(1, true);
  expect(saved[0][1]).toBe(2);
  g.tap(1, true);
  expect(saved[0][1]).toBe(0);
  for (const [tool, value] of [
    ['dotPen', 2],
    ['blackPen', 1],
    ['eraser', 0],
    ['auto', 1],
  ]) {
    await g.press(tool);
    g.tap(1);
    expect(saved[0][1]).toBe(value);
  }
  g.key('Backspace');
  expect(saved[0][1]).toBe(0);
  g.key('ArrowDown');
  for (const options of [
    { isComposing: true },
    { keyCode: 229 },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    g.key('B', options);
    g.key('ArrowDown', options);
    for (const key of ['Enter', ' ']) {
      let prevented = false;
      g.key(key, {
        ...options,
        preventDefault: () => {
          prevented = true;
        },
      });
      expect(prevented).toBe(true);
    }
    expect(saved[1][1]).toBe(0);
  }
  g.key('X');
  g.key('ArrowRight');
  g.key('B');
  g.key('ArrowRight');
  g.key(' ');
  expect(saved[1].slice(1, 4)).toEqual([2, 1, 1]);
  g.key('z', { ctrlKey: true });
  expect(saved[1][3]).toBe(0);
  g.key('z', { metaKey: true, shiftKey: true });
  expect(saved[1][3]).toBe(1);
  await g.press('reset');
  expect(saved).toEqual(initialMarks(session));
  await g.press('undo');
  expect(saved[1][3]).toBe(1);
  g.tap(1);
  expect(g.button('redo').props.disabled).toBe(true);
  g.close();
});

test('drag interpolates skipped cells, ignores another pointer and skips locked clues as one undo step', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  const board = () =>
    g.tree.root.findByProps({ className: 'mochikoro-board' }).props;
  const target = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }),
  };
  const move = (id, x, y) =>
    act(() =>
      board().onPointerMove({
        pointerId: id,
        clientX: x,
        clientY: y,
        currentTarget: target,
      }),
    );
  act(() =>
    g
      .cells()[1]
      .props.onPointerDown({ button: 0, pointerId: 3, currentTarget: {} }),
  );
  act(() => {
    // Keyboard activation and a second finger cannot split a live stroke.
    g.cells()[1].props.onClick({ detail: 0 });
    g.cells()[3].props.onPointerDown({
      button: 0,
      pointerId: 5,
      isPrimary: false,
      currentTarget: {},
    });
  });
  move(5, 280, 20);
  expect(saved[0]).toEqual([0, 1, 0, 0, 0, 0]);
  act(() => board().onPointerUp({ pointerId: 5 }));
  move(3, 280, 20);
  expect(saved[0]).toEqual([0, 1, 1, 0, 1, 1]);
  move(3, 280, 280);
  expect(saved.map((row) => row[5])).toEqual([1, 1, 1, 1, 1, 1]);
  act(() => board().onPointerCancel({ pointerId: 3 }));
  move(3, 180, 190);
  act(() => {
    g.cells()[7].props.onPointerDown({
      button: 0,
      pointerId: 5,
      isPrimary: false,
      currentTarget: {},
    });
    g.cells()[7].props.onContextMenu({
      nativeEvent: { pointerType: 'touch' },
      preventDefault() {},
    });
  });
  expect(saved[1][1]).toBe(0);
  expect(saved[3][3]).toBe(0);
  await g.press('undo');
  expect(saved).toEqual(initialMarks(session));
  await g.press('redo');
  expect(saved[0]).toEqual([0, 1, 1, 0, 1, 1]);
  g.close();
});

test('a shorter translated hint cannot redirect a horizontal stroke to another row', async () => {
  const g = renderGame({}, 300);
  await g.press('start');
  let top = 100;
  const board = {
    getBoundingClientRect: () => ({ left: 0, top, width: 300, height: 300 }),
  };
  const events = () =>
    g.tree.root.findByProps({ className: 'mochikoro-board' }).props;
  act(() => {
    g.cells()[0].props.onPointerDown({
      button: 0,
      pointerId: 3,
      currentTarget: { parentElement: board },
    });
  });
  // A three-line hint shrinks to one line after the first painted cell.
  top -= 40;
  act(() => {
    events().onPointerMove({
      pointerId: 3,
      clientX: 125,
      clientY: 125,
      currentTarget: board,
    });
    events().onPointerUp({ pointerId: 3 });
  });
  expect(
    g
      .cells()
      .slice(0, 12)
      .map((c) => c.props['data-value']),
  ).toEqual([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  await g.press('undo');
  expect(g.button('undo').props.disabled).toBe(true);
  g.close();
});

test('a resize that hides the capturing cell releases the brush without a pointerup', async () => {
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    'ResizeObserver',
  );
  let resize;
  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: class {
      constructor(measure) {
        this.measure = measure;
      }
      observe(frame) {
        resize = (width) => {
          frame.clientWidth = width;
          this.measure();
        };
      }
      disconnect() {}
    },
  });
  const g = renderGame({}, 300);
  try {
    await g.press('start');
    act(() => {
      g.cells()[0].props.onPointerDown({
        button: 0,
        pointerId: 7,
        currentTarget: {},
      });
    });
    act(() => {
      g.tree.root
        .findByProps({ className: 'mochikoro-board' })
        .props.onPointerMove({
          pointerId: 7,
          clientX: 275,
          clientY: 25,
          currentTarget: {
            getBoundingClientRect: () => ({
              left: 0,
              top: 0,
              width: 300,
              height: 300,
            }),
          },
        });
    });
    act(() => resize(220));
    expect(g.cells()[0].props['aria-label']).toStartWith('1,2 ');
    g.tap(5);
    expect(g.cells()[5].props['data-value']).toBe(1);
    await g.press('undo');
    expect(g.cells()[5].props['data-value']).toBe(0);
    expect(g.cells()[4].props['data-value']).toBe(1);
  } finally {
    g.close();
    if (original) Object.defineProperty(globalThis, 'ResizeObserver', original);
    else delete globalThis.ResizeObserver;
  }
});

test('a brush stroke starting on the same color does not merge with the previous edit', async () => {
  const g = renderGame();
  await g.press('start');
  await g.press('blackPen');
  g.tap(6);
  const board = () =>
    g.tree.root.findByProps({ className: 'mochikoro-board' }).props;
  act(() =>
    g
      .cells()[6]
      .props.onPointerDown({ button: 0, pointerId: 4, currentTarget: {} }),
  );
  act(() =>
    board().onPointerMove({
      pointerId: 4,
      clientX: 120,
      clientY: 60,
      currentTarget: {
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          width: 300,
          height: 300,
        }),
      },
    }),
  );
  act(() => board().onPointerUp({ pointerId: 4 }));
  const colors = () =>
    g
      .cells()
      .slice(6, 9)
      .map((cell) => cell.props['data-value']);
  expect(colors()).toEqual([1, 1, 1]);
  await g.press('undo');
  expect(colors()).toEqual([1, 0, 0]);
  await g.press('undo');
  expect(colors()).toEqual([0, 0, 0]);
  g.close();
});

test('secondary touches and delayed touch clicks cannot move the cursor or add a dot', async () => {
  const g = renderGame();
  await g.press('start');
  const second = () => g.cells()[4].props;
  let prevented = false;
  act(() => {
    second().onPointerDown({
      pointerId: 8,
      button: 0,
      isPrimary: false,
      preventDefault: () => {
        prevented = true;
      },
    });
    if (!prevented) second().onFocus();
  });
  expect(second().tabIndex).toBe(-1);
  act(() => {
    second().onClick({ detail: 0, nativeEvent: { pointerType: 'touch' } });
  });
  expect(second()['data-value']).toBe(0);
  act(() => {
    second().onContextMenu({
      nativeEvent: { sourceCapabilities: { firesTouchEvents: true } },
      preventDefault() {},
    });
  });
  expect(second()['data-value']).toBe(0);
  expect(g.button('undo').props.disabled).toBe(true);
  g.tap(4);
  expect(second()['data-value']).toBe(1);
  g.close();
});

test('lost capture before pointer down is handled as one tap without locking later edits', async () => {
  const g = renderGame();
  await g.press('start');
  act(() => {
    g.cells()[0].props.onPointerDown({
      button: 0,
      pointerId: 2,
      currentTarget: {
        setPointerCapture() {
          throw new DOMException('Pointer ended', 'NotFoundError');
        },
      },
    });
  });
  expect(g.cells()[0].props['data-value']).toBe(1);
  g.key('ArrowRight');
  g.key('x');
  expect(g.cells()[1].props['data-value']).toBe(2);
  await g.press('undo');
  expect(g.cells()[0].props['data-value']).toBe(1);
  expect(g.cells()[1].props['data-value']).toBe(0);
  g.close();
});

test.each([320, 375])(
  '10×10 remains keyboard accessible at %ipx',
  async (width) => {
    // Mobile content and stage padding plus the two 1px stage borders.
    const available = width - 30;
    const g = renderGame({}, available);
    await g.press('hard');
    await g.press('start');
    expect(g.cells()).toHaveLength(10 * Math.floor(available / 44));
    await g.press('next');
    expect(g.cells().at(-1).props['aria-label']).toStartWith('10,10 ');
    await g.press('previous');
    for (let i = 0; i < 9; i++) g.key('ArrowRight');
    const cursor = g.cells().filter((c) => c.props.tabIndex === 0);
    expect(cursor).toHaveLength(1);
    expect(cursor[0].props['aria-label']).toContain(',10 ');
    expect(g.scrolled.at(-1)).toStartWith('1,10 ');
    for (let i = 0; i < 9; i++) g.key('ArrowDown');
    expect(g.scrolled.at(-1)).toStartWith('10,10 ');
    g.key('ArrowUp');
    expect(g.scrolled.at(-1)).toStartWith('9,10 ');
    g.close();
  },
);

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = easy.solution.map((row) => row.slice());
  marks[0][4] = 2;
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onFinish: (payload) => {
      expect(payload).toEqual(answer);
      calls++;
      return calls === 1 ? deferred.promise : { data: receipt };
    },
  });
  await g.press('resume');
  await g.press('reset');
  await g.press('undo');
  const submit = g.button('finish').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(calls).toBe(1);
  expect(g.button('leave').props.disabled).toBe(true);
  await act(async () => {
    deferred.resolve({ network: true, error: 'offline' });
  });
  g.tap(4);
  expect(g.cells()[4].props['data-value']).toBe(2);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(4, true);
  expect(g.cells()[4].props['data-value']).toBe(2);
  g.close();
  const start = Promise.withResolvers();
  let starts = 0;
  const h = renderGame({
    onStart: () => {
      starts++;
      return start.promise;
    },
    onProgress: () => {
      throw Error('retired board');
    },
  });
  const begin = h.button('start').props.onClick;
  act(() => {
    begin();
    begin();
  });
  h.close();
  await act(async () => {
    start.resolve({ data: session });
  });
  expect(starts).toBe(1);
});

function storageFixture(initial, locks, getUserId) {
  const disk = new Map();
  if (initial !== undefined) disk.set('mochikoro:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'mochikoro', parseDraft, validReplay, config);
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
  const key = 'mochikoro:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, blank(6)));
  const next = JSON.stringify({ session_id: 17, marks: easy.solution });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, blank(6));
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)).toEqual(easy.solution);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, easy.solution));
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
  const key = 'game-replay:v1:31:mochikoro:17';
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

test('a corrupt draft with an invalid pencil mark is discarded on resume', async () => {
  const marks = initialMarks(session);
  marks[0][2] = 3;
  let saved;
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('resume');
  expect(saved).toEqual(initialMarks(session));
  g.close();
});

test('a stale pending recovery cannot consume a replaced record or draft after waiting for a lock', async () => {
  const key = 'game-replay:v1:31:mochikoro:17';
  const lock = Promise.withResolvers();
  let wait = false;
  const h = storageFixture(undefined, {
    request: (_, commit) =>
      wait ? lock.promise.then(commit) : Promise.resolve(commit()),
  });
  await act(async () => {
    await h.hook().beginReplay(answer);
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  wait = true;
  const recover = h.hook().beginReplay(answer, true);
  const record = JSON.parse(h.disk.get(key));
  const newer = JSON.stringify({
    ...record,
    startedAt: record.startedAt - 1,
    expiresAt: record.expiresAt - 1,
  });
  h.disk.set(key, newer);
  await act(async () => {
    lock.resolve();
    expect(await recover).toBeNull();
  });
  expect(h.disk.get(key)).toBe(newer);
  h.close();
});

test('a malformed receipt keeps the submitted marks locked until the matching retry', async () => {
  let calls = 0;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
    onFinish: async (payload, retry) => {
      expect(payload).toEqual(answer);
      expect(retry).toBe(calls > 0);
      return { data: calls++ ? receipt : { ...receipt, session_id: 18 } };
    },
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(true);
  g.tap(4);
  await g.press('retry');
  expect(g.button('again')).toBeDefined();
  g.close();
});

test('a full storage quota keeps a retry in memory without erasing another tab’s draft', async () => {
  const h = storageFixture();
  h.storage.setItem = () => {
    throw new Error('quota exceeded');
  };
  const store = h.hook();
  store.open(17);
  await act(async () => {
    store.save(17, easy.solution);
    await store.beginReplay(answer, false);
    store.leave();
  });
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(17)).toEqual(easy.solution);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
  const resolve = h.hook().beginReplay(answer, true);
  const other = JSON.stringify({ session_id: 18, marks: blank(6) });
  h.disk.set('mochikoro:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('mochikoro:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:mochikoro:17';
  const before = h.disk.get(key);
  expect(before).toBeDefined();
  h.close();
  expect(await resolve({ clearDraft: true })).toBeNull();
  expect(h.disk.get(key)).toBe(before);
});

test('a rejected early answer stays editable but an expired round returns to the menu', async () => {
  let leaves = 0;
  let expired = false;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
    onLeave: () => leaves++,
    onFinish: async () => ({ error: 'rejected', expired }),
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(false);
  expect(leaves).toBe(0);
  expired = true;
  await g.press('finish');
  expect(leaves).toBe(1);
  expect(g.cells()).toHaveLength(0);
  g.close();
});

test('the lobby and the retry queue reject oversized records and invalid save times', () => {
  const h = storageFixture();
  const storage = () => h.storage;
  let now = 5000;
  const store = createReplayStore(storage, 31, 'mochikoro', () => now);
  const key = 'game-replay:v1:31:mochikoro:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:mochikoro:17';
  h.disk.set(foreign, 'other account');
  for (const savedAt of [null, 4899, 5001, 4999.5, '5000', { valueOf: null }]) {
    h.disk.set(key, JSON.stringify({ ...record, savedAt }));
    expect(store.list().value).toEqual([]);
    h.disk.set(key, JSON.stringify({ ...record, savedAt }));
    expect(listUserPendingReplays(storage, 31, () => now).value).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  for (const raw of [
    '['.repeat(100000),
    JSON.stringify(record).replace('{', '{"savedAt":4999,'),
    JSON.stringify(record).replace(/\[\[([01])/, '[[$1.0'),
  ]) {
    h.disk.set(key, raw);
    expect(readGameStorage(key, 200000, storage).ok).toBe(false);
    expect(store.list().value).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  expect(store.save({ ...answer, grid: blank(50) }, 4900, true).ok).toBe(false);
  expect(store.save(answer, 5001, true).ok).toBe(false);
  expect(store.list().value).toEqual([]);
  expect(store.save(answer, 4900).ok).toBe(true);
  now = 4900 + REPLAY_TTL_MS;
  expect(store.list().value).toEqual([]);
  expect(h.disk.get(foreign)).toBe('other account');
  h.close();
});

test('neither a fresh submit nor a memory-only retry can claim a concurrent copy on disk', () => {
  for (const quota of [false, true]) {
    const h = storageFixture();
    h.hook().open(17);
    if (quota) {
      const write = h.storage.setItem;
      h.storage.setItem = () => {
        throw new Error('full');
      };
      act(() => {
        h.hook().beginReplay(answer, false);
      });
      h.storage.setItem = write;
    }
    const other = createReplayStore(() => h.storage, 31, 'mochikoro');
    const key = 'game-replay:v1:31:mochikoro:17';
    expect(other.save(answer, Date.now() - 1000).ok).toBe(true);
    const newer = h.disk.get(key);
    act(() => {
      expect(h.hook().beginReplay(answer, quota)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(newer);
    expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
    const recover = h.hook().beginReplay(answer, true);
    act(() => {
      expect(recover()).toBe(true);
    });
    expect(h.disk.has(key)).toBe(false);
    h.close();
  }
});

test('a deleted draft and a deleted retry cannot be recreated by a stale tab', () => {
  const key = 'mochikoro:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: blank(6) }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, easy.solution));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:mochikoro:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'mochikoro:v1:31';
  const replay = 'game-replay:v1:31:mochikoro:17';
  for (const change of ['draft', 'replay', 'user', 'context', 'unmount']) {
    const lock = Promise.withResolvers();
    let user = 31;
    let wait = false;
    const h = storageFixture(
      JSON.stringify({ session_id: 17, marks: easy.solution }),
      {
        request: (_, run) =>
          wait ? lock.promise.then(run) : Promise.resolve(run()),
      },
      () => user,
    );
    h.hook().open(17);
    const resolve = await h.hook().beginReplay(answer);
    wait = true;
    const pending = resolve({ clearDraft: true });
    if (change === 'draft')
      h.disk.set(key, JSON.stringify({ session_id: 17, marks: blank(6) }));
    if (change === 'replay') {
      const newer = createReplayStore(() => h.storage, 31, 'mochikoro');
      expect(newer.save(answer, Date.now() - 1000).ok).toBe(true);
    }
    if (change === 'user') user = 32;
    if (change === 'context') h.switchAccount();
    if (change === 'unmount') h.close();
    const snapshot = new Map(h.disk);
    await act(async () => {
      lock.resolve();
      expect(await pending).toBeFalsy();
    });
    expect(h.disk).toEqual(snapshot);
    expect(h.disk.has(replay)).toBe(true);
    if (change !== 'unmount') h.close();
  }
});
