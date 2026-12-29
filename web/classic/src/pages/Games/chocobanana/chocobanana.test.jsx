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
import golden from '../../../../../../pkg/chocobanana/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { ChocobananaIcon } from '../common/GameIcons';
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
import ChocobananaGame from './ChocobananaGame';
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

test('Chocobanana is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.chocobanana).toBeDefined();
  expect(GAME_ICONS.chocobanana).toBe(ChocobananaIcon);
  expect(GAME_ORDER.filter((key) => key === 'chocobanana')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) =>
      section.games.includes('chocobanana'),
    ).map((section) => section.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).chocobanana).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.chocobanana.name',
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
    let verification = 0;
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const started = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - started;
      const black = solution.flat().filter(Boolean).length;
      const { groups, invalid, solved } = analyze(puzzle, solution);
      const shown = groups.filter((g) => g.target);
      expect(solved).toBe(true);
      expect(invalid.size).toBe(0);
      expect(black / (size * size)).toBeGreaterThanOrEqual(0.35);
      expect(black / (size * size)).toBeLessThanOrEqual(0.62);
      expect(groups.filter((g) => !g.black).length).toBeGreaterThanOrEqual(2);
      expect(shown.length).toBeGreaterThanOrEqual([5, 8, 12][i]);
      expect(shown.length / groups.length).toBeGreaterThanOrEqual(0.45);
      expect(shown.length / groups.length).toBeLessThanOrEqual(0.65);
      expect(shown.some((g) => !g.black)).toBe(true);
      expect(shown.some((g) => g.black && g.area === 1)).toBe(true);
      expect(
        shown.some(
          (g) => g.black && g.area > 1 && Math.min(g.width, g.height) === 1,
        ),
      ).toBe(true);
      expect(
        shown.some((g) => g.black && Math.min(g.width, g.height) > 1),
      ).toBe(true);
      expect(verify(puzzle, blank(size))).toBe(false);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(2);
      const beforeVerify = performance.now();
      const valid = verify(puzzle, solution);
      verification += performance.now() - beforeVerify;
      expect(valid).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    console.info(
      'Chocobanana',
      size,
      'mean ms',
      elapsed / 2048,
      'verify',
      verification / 2048,
    );
    expect(elapsed / 2048).toBeLessThanOrEqual(2);
    expect(verification / 2048).toBeLessThanOrEqual(2);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
}, 35_000);

test('all 4×4 corner colorings agree with independent row and column sets', () => {
  const grid = blank(6);
  const puzzle = { level: 1, size: 6, clues: blank(6) };
  const numbered = { ...puzzle, clues: blank(6) };
  let legal = 0;
  for (let mask = 0; mask < 1 << 16; mask++) {
    for (let i = 0; i < 16; i++)
      grid[Math.floor(i / 4)][i % 4] = (mask >> i) & 1;

    // Merge equal neighbors in scan order, independently of analyze's flood
    // fill. A connected set is rectangular iff it covers its row × column set.
    const labels = [];
    for (let i = 0; i < 36; i++) {
      const r = Math.floor(i / 6),
        c = i % 6;
      const group = c && grid[r][c - 1] === grid[r][c] ? labels[i - 1] : [];
      group.push(i);
      labels[i] = group;
      const above = labels[i - 6];
      if (r && grid[r - 1][c] === grid[r][c] && above !== group) {
        for (const j of above) {
          group.push(j);
          labels[j] = group;
        }
      }
    }
    let valid = true;
    for (const cells of new Set(labels)) {
      const rows = new Set(),
        cols = new Set();
      for (const i of cells) {
        const r = Math.floor(i / 6),
          c = i % 6;
        rows.add(r);
        cols.add(c);
        numbered.clues[r][c] = cells.length;
      }
      const first = cells[0];
      const black = grid[Math.floor(first / 6)][first % 6] === 1;
      if ((rows.size * cols.size === cells.length) !== black) valid = false;
    }
    expect(verify(puzzle, grid), 'unclued mask ' + mask).toBe(valid);
    expect(verify(numbered, grid), 'fully clued mask ' + mask).toBe(valid);
    if (!valid) continue;
    legal++;
    for (const row of numbered.clues) {
      for (const [c, area] of row.entries()) {
        row[c] = (area % 36) + 1;
        expect(verify(numbered, grid), 'wrong area, mask ' + mask).toBe(false);
        row[c] = area;
      }
    }
  }
  expect(legal).toBe(7778);
}, 30_000);

const corners = { level: 1, size: 6, clues: blank(6) };
corners.clues[0][0] = corners.clues[0][1] = 3;
const bar = blank(6);
bar[0][0] = bar[0][1] = bar[0][2] = 1;
const elbow = blank(6);
elbow[0][2] = elbow[1][1] = elbow[2][0] = 1;

test('both digits can share a white L or a black bar', () => {
  for (const grid of [bar, elbow]) {
    expect(verify(corners, grid)).toBe(true);
    const clues = blank(6);
    const puzzle = { ...corners, clues };
    expect(verify(puzzle, grid)).toBe(true);
    clues[0][0] = 3;
    for (const k of [2, 4]) {
      clues[0][1] = k;
      expect(verify(puzzle, grid)).toBe(false);
      expect(analyze(puzzle, grid).invalid.has(1)).toBe(true);
    }
    for (const k of [-0, -1, 1.5, true, null, undefined, '3', 37]) {
      clues[0][0] = k;
      expect(validPuzzle(puzzle)).toBe(false);
    }
  }
});

test('black L and T, white singleton, bar, box, strip and full board all fail', () => {
  const p = { ...corners, clues: blank(6) };
  for (const cells of [
    [0, 1, 6],
    [0, 1, 2, 7],
    [1, 6],
    [2, 6, 7],
    [2, 8, 12, 13],
    [6, 7, 8, 9, 10, 11],
    [],
  ]) {
    const grid = blank(6);
    for (const cell of cells) grid[Math.floor(cell / 6)][cell % 6] = 1;
    expect(verify(p, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
  }
  const grid = blank(6);
  grid[2][2] = 1;
  expect(verify(p, grid)).toBe(true);
  grid[3][3] = grid[3][4] = grid[4][3] = grid[4][4] = 1;
  expect(verify(p, grid)).toBe(true);
  expect(
    verify(
      p,
      grid.map((row) => row.fill(1)),
    ),
  ).toBe(true);
  for (const malformed of [
    grid.slice(1),
    [[], ...grid.slice(1)],
    blank(8),
    null,
  ])
    expect(verify(p, malformed)).toBe(false);
  grid[0][0] = 2;
  expect(verify(p, grid)).toBe(false);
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
      requestGame(api, 31, (k) => k, '/api/game/chocobanana/submit', {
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
      error: 'games.chocobanana.changed',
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
    draft = usePuzzleStorage(31, 'chocobanana', parseDraft, validReplay, {
      getUserId,
    });
    return <section />;
  }
  function Page() {
    account = useGameAccount(31);
    return account.owner === 31 ? (
      <Board key={account.revision} getUserId={account.getUserId} />
    ) : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    draft.open(17);
    act(() => draft.save(17, easy.solution));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:chocobanana:17';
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
    expect(JSON.parse(disk.get('chocobanana:v1:31')).marks).toEqual(
      easy.solution,
    );
    expect(disk.has('chocobanana:v1:32')).toBe(false);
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
    const oldAccount = account;
    const oldDraft = draft;
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(tree.toJSON()).not.toBeNull();
    expect(oldAccount.getUserId()).toBeNull();
    expect(oldDraft.open(17)).toBeNull();
    expect(draft.pending.map((r) => r.payload)).toEqual([answer]);
    // A storage event can be delivered after the other tab switched back.
    const prior = account;
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'user',
          newValue: '{"id":32}',
        }),
      );
    });
    expect(prior.getUserId()).toBeNull();
    expect(account.getUserId()).toBe(31);
    expect(disk.get(key)).toBe(pending);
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
    key: 'chocobanana',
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
        translation: { 'games.chocobanana.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  const scrolled = [];
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <ChocobananaGame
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
  const cells = () =>
    tree.root.findAllByProps({ className: 'chocobanana-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.chocobanana.' + key) ||
          b.props['aria-label'] === 'games.chocobanana.' + key,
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

test('numbered cells retain their labels and accept either color or erasure', async () => {
  const g = renderGame();
  await g.press('start');
  const clue = () => g.cells()[3].props;
  expect(clue()['aria-disabled']).toBe(false);
  g.tap(3);
  expect(clue()['data-value']).toBe(1);
  expect(g.button('finish').props.disabled).toBe(false);
  g.tap(3, true);
  expect(clue()['data-value']).toBe(2);
  expect(clue()['aria-invalid']).toBe(true);
  g.key('Backspace');
  expect(clue()['data-value']).toBe(0);
  g.key('B');
  expect(clue()['aria-invalid']).toBe(false);
  g.key('X');
  expect(clue()['data-value']).toBe(2);
  expect(clue()['data-clue']).toBe(1);
  g.close();
});

test('live shape errors follow edits, undo and redo, including sealed white pockets', async () => {
  const g = renderGame();
  await g.press('start');
  await g.press('blackPen');
  const invalid = (i) => g.cells()[i].props['data-invalid'];
  g.tap(1);
  g.tap(6);
  expect(invalid(0)).toBe(true);
  g.tap(0);
  for (const i of [0, 1, 6]) expect(invalid(i)).toBe(true);
  g.tap(7);
  for (const i of [0, 1, 6, 7]) expect(invalid(i)).toBe(false);
  expect(g.cells()[0].props.style.borderRadius).toBe('10px 0 0 0');
  await g.press('undo');
  expect(invalid(6)).toBe(true);
  await g.press('redo');
  expect(invalid(6)).toBe(false);
  g.close();
  const white = renderGame({
    onResume: async () => ({
      data: session,
      marks: blank(6).map((row) => row.fill(2)),
    }),
  });
  await white.press('resume');
  expect(white.cells().every((c) => c.props['aria-invalid'])).toBe(true);
  white.close();
});

test('the same session accepts either color solution and submits white dots as zero', async () => {
  for (const solution of [bar, elbow]) {
    let sent;
    const g = renderGame({
      onResume: async () => ({
        data: { ...corners, session_id: 17 },
        marks: solution.map((row) => row.map((v) => v || 2)),
      }),
      onFinish: async (payload) => {
        sent = payload;
        return { data: receipt };
      },
    });
    await g.press('resume');
    expect(g.button('finish').props.disabled).toBe(false);
    await g.press('finish');
    expect(sent).toEqual({ session_id: 17, grid: solution });
    expect(g.button('again')).toBeDefined();
    g.close();
  }
});

test('a numbered black bar reports both insufficient and excess area as it grows', async () => {
  const g = renderGame({
    onStart: async () => ({ data: { ...corners, session_id: 17 } }),
  });
  await g.press('start');
  const alerts = () =>
    g.tree.root.findAllByProps({ role: 'alert' }).flatMap((p) => p.children);
  g.tap(0);
  expect(alerts()).toContain('games.chocobanana.under');
  expect(g.cells()[0].props['aria-invalid']).toBe(true);
  g.tap(1);
  g.tap(2);
  expect(alerts()).toEqual([]);
  expect(g.button('finish').props.disabled).toBe(false);
  g.tap(3);
  expect(alerts()).toContain('games.chocobanana.over');
  expect(g.cells()[3].props['aria-invalid']).toBe(true);
  expect(g.button('finish').props.disabled).toBe(true);
  g.close();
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

test('drag interpolates skipped cells, ignores another pointer and paints through numbers as one undo step', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  const board = () =>
    g.tree.root.findByProps({ className: 'chocobanana-board' }).props;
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
  expect(saved[0]).toEqual([0, 1, 1, 1, 1, 1]);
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
  expect(saved[0]).toEqual([0, 1, 1, 1, 1, 1]);
  g.close();
});

test('release paints the final skipped cells and an active stroke owns its undo step', async () => {
  const g = renderGame();
  try {
    await g.press('start');
    const board = () =>
      g.tree.root.findByProps({ className: 'chocobanana-board' }).props;
    const frame = {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 300,
      }),
    };
    act(() => {
      g.cells()[0].props.onPointerDown({
        button: 0,
        pointerId: 3,
        currentTarget: { parentElement: frame },
      });
    });
    const end = {
      pointerId: 3,
      clientX: 225,
      clientY: 25,
      currentTarget: frame,
    };
    act(() => board().onPointerUp({ ...end, pointerId: 4 }));
    for (const key of ['undo', 'reset', 'leave', 'blackPen'])
      expect(g.button(key).props.disabled, key).toBe(true);
    act(() => board().onPointerUp(end));
    const colors = () =>
      g
        .cells()
        .slice(0, 6)
        .map((c) => c.props['data-value']);
    expect(colors()).toEqual([1, 1, 1, 1, 1, 0]);
    expect(g.button('undo').props.disabled).toBe(false);
    await g.press('undo');
    expect(colors()).toEqual([0, 0, 0, 0, 0, 0]);
    await g.press('redo');
    expect(colors()).toEqual([1, 1, 1, 1, 1, 0]);
  } finally {
    g.close();
  }
});

test('a shorter translated hint cannot redirect a horizontal stroke to another row', async () => {
  const g = renderGame({}, 300);
  await g.press('start');
  let top = 100;
  const board = {
    getBoundingClientRect: () => ({ left: 0, top, width: 300, height: 300 }),
  };
  const events = () =>
    g.tree.root.findByProps({ className: 'chocobanana-board' }).props;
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
  const released = [];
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
        currentTarget: { releasePointerCapture: (id) => released.push(id) },
      });
    });
    act(() => {
      g.tree.root
        .findByProps({ className: 'chocobanana-board' })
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
    expect(released).toEqual([7]);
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
    g.tree.root.findByProps({ className: 'chocobanana-board' }).props;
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
  if (initial !== undefined) disk.set('chocobanana:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'chocobanana', parseDraft, validReplay, config);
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

test('denied Web Locks getter falls back to checked draft writes', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let h;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        get locks() {
          throw new DOMException('Denied', 'SecurityError');
        },
      },
    });
    h = storageFixture();
    const key = 'chocobanana:v1:31';
    const active = h.hook();
    active.open(17);
    act(() => active.save(17, easy.solution));
    expect(JSON.parse(h.disk.get(key)).marks).toEqual(easy.solution);
    const replacement = JSON.stringify({ session_id: 18, marks: blank(6) });
    h.disk.set(key, replacement);
    act(() => active.save(17, blank(6)));
    expect(h.disk.get(key)).toBe(replacement);
  } finally {
    h?.close();
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});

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
  const key = 'chocobanana:v1:31';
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
  const key = 'game-replay:v1:31:chocobanana:17';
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
  const key = 'game-replay:v1:31:chocobanana:17';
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
  h.disk.set('chocobanana:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('chocobanana:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:chocobanana:17';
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
  const store = createReplayStore(storage, 31, 'chocobanana', () => now);
  const key = 'game-replay:v1:31:chocobanana:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:chocobanana:17';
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
    const other = createReplayStore(() => h.storage, 31, 'chocobanana');
    const key = 'game-replay:v1:31:chocobanana:17';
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
  const key = 'chocobanana:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: blank(6) }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, easy.solution));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:chocobanana:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'chocobanana:v1:31';
  const replay = 'game-replay:v1:31:chocobanana:17';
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
      const newer = createReplayStore(() => h.storage, 31, 'chocobanana');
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
