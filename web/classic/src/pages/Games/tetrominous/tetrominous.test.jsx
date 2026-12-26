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
import golden from '../../../../../../pkg/tetrominous/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { TetrominousIcon } from '../common/GameIcons';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  accountId,
  analyze,
  LETTERS,
  blank,
  generate,
  parseDraft,
  validInfo,
  validPuzzle,
  validMarks,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import { createPuzzleAccount, requestPuzzle } from './request';
import axios from 'axios';
import TetrominousGame from './TetrominousGame';
import { usePuzzleStorage } from '../common/usePuzzleStorage';

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
const empty = blank(6);
const solved = easy.solution;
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

test('Tetrominous is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.tetrominous).toBeDefined();
  expect(GAME_ICONS.tetrominous).toBe(TetrominousIcon);
  expect(GAME_ORDER.filter((key) => key === 'tetrominous')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) =>
      section.games.includes('tetrominous'),
    ).map((section) => section.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).tetrominous).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.tetrominous.name',
  });
});

test('Go and JS agree on 4096 seeds per level, including unsigned boundaries', () => {
  expect(golden.boards).toHaveLength(15);
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
  }
  expect(golden.ranges).toEqual([0, 2147482624, 2147483648, 4294966272]);
  for (const level of [1, 2, 3]) {
    const n = 4 + 2 * level,
      hash = createHash('sha256');
    const tilings = new Set();
    let elapsed = 0;
    for (const base of golden.ranges)
      for (let i = 0; i < 1024; i++) {
        const start = performance.now();
        const { puzzle, solution } = generate(level, base + i);
        elapsed += performance.now() - start;
        expect(puzzle.size).toBe(n);
        expect(verify(puzzle, solution)).toBe(true);
        const clues = puzzle.clues.flat().filter(Boolean);
        expect(clues.length).toBeGreaterThanOrEqual(n * n * 0.32);
        expect(clues.length).toBeLessThanOrEqual(n * n * 0.45);
        expect(new Set(clues).size).toBeGreaterThanOrEqual(4);
        expect(analyze(puzzle, puzzle.clues).conflicts.size).toBe(0);
        const seen = new Set();
        const values = solution.flat();
        for (let j = 0; j < n * n; j++) {
          if (seen.has(j)) continue;
          const block = [j];
          seen.add(j);
          let hints = 0;
          for (const cell of block) {
            if (puzzle.clues[Math.floor(cell / n)][cell % n]) hints++;
            for (const k of [cell - n, cell + n, cell - 1, cell + 1]) {
              if (values[k] !== values[j] || seen.has(k)) continue;
              if (
                k % n !== cell % n &&
                Math.floor(k / n) !== Math.floor(cell / n)
              )
                continue;
              seen.add(k);
              block.push(k);
            }
          }
          expect(block.length).toBe(4);
          expect([1, 2]).toContain(hints);
        }
        tilings.add(JSON.stringify(solution));
        hash.update(JSON.stringify([puzzle, solution]));
      }
    expect(hash.digest('hex')).toBe(golden.sha256[level - 1]);
    expect(tilings.size).toBeGreaterThan(200);
    expect(elapsed / 4096).toBeLessThan(2);
  }
  for (const seed of [-1, -0, 2 ** 32, 1.5, '1', NaN, null])
    expect(generate(1, seed)).toBeNull();
  for (const level of [-1, 0, 4, 1.5, '2', null])
    expect(generate(level, 0)).toBeNull();
}, 30000);

test('maximal components must have the indicated shape and respect clues in every solution', () => {
  const clues = blank(6);
  const p = { level: 1, size: 6, clues };
  const second = solved.map((row) => row.toReversed());
  clues[0][1] = 1;
  expect(verify(p, solved)).toBe(true);
  expect(verify(p, second)).toBe(true);
  expect(verify(p, empty)).toBe(false);
  clues[2][0] = 3;
  expect(verify(p, second)).toBe(false);
  expect(validMarks(p, second)).toBe(false);
  expect(verify(p, solved)).toBe(true);
  for (const v of [null, -0, -1, 6, 1.5, '1', undefined]) {
    clues[2][0] = v;
    expect(validPuzzle(p)).toBe(false);
    expect(verify(p, solved)).toBe(false);
  }
  for (const bad of [
    { size: 8 },
    { level: 4 },
    { clues: blank(8) },
    { clues: Array(6) },
  ]) {
    expect(validPuzzle({ ...session, ...bad })).toBe(false);
  }
  for (let v = 1; v <= 5; v++) {
    const other = (v % 5) + 1;
    const swapped = solved.map((row) =>
      row.map((d) => (d === v ? other : d === other ? v : d)),
    );
    expect(verify({ ...session, clues: empty }, swapped)).toBe(false);
    expect(validReplay({ ...answer, grid: swapped })).toBe(false);
  }
});

test('live warnings distinguish touching twins, wrong shapes and trapped groups from open ones', () => {
  const p = { ...session, clues: empty };
  const touching = [
    [2, 2, 2, 2, 4, 4],
    [2, 2, 2, 2, 4, 1],
    [1, 1, 1, 1, 4, 1],
    [3, 3, 3, 5, 5, 1],
    [4, 3, 5, 5, 3, 1],
    [4, 4, 4, 3, 3, 3],
  ];
  expect(verify(p, touching)).toBe(false);
  expect(analyze(p, touching)).toMatchObject({
    complete: 7,
    large: true,
    conflicts: new Set([0, 1, 2, 3, 6, 7, 8, 9]),
  });
  const grid = blank(6);
  grid[0] = [2, 2, 2, 2, 0, 0];
  expect(analyze(p, grid)).toMatchObject({
    wrong: true,
    conflicts: new Set([0, 1, 2, 3]),
  });
  grid[0] = [1, 1, 3, 0, 0, 0];
  expect(analyze(p, grid).conflicts.size).toBe(0);
  grid[1][0] = grid[1][1] = 4;
  expect(analyze(p, grid)).toMatchObject({
    trapped: true,
    conflicts: new Set([0, 1]),
  });
  grid[1][1] = 0;
  expect(analyze(p, grid).conflicts.size).toBe(0);
});

test('a lone reachable blank cannot rescue a two-cell pocket', () => {
  const p = { ...session, clues: empty };
  const grid = blank(6);
  grid[0] = [1, 1, 0, 3, 0, 0];
  grid[1] = [2, 2, 4, 0, 0, 0];
  expect(analyze(p, grid).conflicts).toEqual(new Set([0, 1]));
  grid[0][3] = 1;
  expect(analyze(p, grid).conflicts.size).toBe(0);
});

test('late unauthorized responses stay with the old account, including requests retired before dispatch', async () => {
  for (const path of ['', '/state', '/start', '/submit', '/finish']) {
    const started = Promise.withResolvers(),
      reply = Promise.withResolvers();
    let owner = 31;
    const client = axios.create({
      adapter: (config) => {
        started.resolve(config);
        return reply.promise;
      },
    });
    client.interceptors.request.use((config) => {
      config.headers['New-API-User'] = owner;
      return config;
    });
    const abort = new AbortController();
    const run = () =>
      requestPuzzle(
        client,
        31,
        () => owner,
        abort.signal,
        (k) => k,
        path,
        path === '/start'
          ? { level: 1 }
          : path === '/submit' || path === '/finish'
            ? answer
            : undefined,
      );
    const pending = run();
    const config = await started.promise;
    expect(config.url).toBe('/api/game/tetrominous' + path);
    expect(config.skipErrorHandler).toBe(true);
    expect(config.signal).toBe(abort.signal);
    if (path === '/submit') expect(JSON.parse(config.data)).toEqual(answer);
    owner = 32;
    reply.reject({ response: { status: 401 } });
    expect(await pending).toEqual({
      network: true,
      error: 'games.tetrominous.changed',
    });
    expect(await run()).toEqual({
      network: true,
      error: 'games.tetrominous.changed',
    });
    owner = 31;
    abort.abort();
    expect(await run()).toEqual({
      network: true,
      error: 'games.tetrominous.changed',
    });
  }
});

test('a late 401 retires the old board even without a same-tab storage event', async () => {
  let raw = '{"id":31}';
  const events = new EventTarget();
  const account = createPuzzleAccount(31, events, () => ({
    getItem: () => raw,
  }));
  function AccountView() {
    const owner = React.useSyncExternalStore(
      account.subscribe,
      account.snapshot,
    );
    return owner === account.userId ? 'board' : 'signed out';
  }
  let tree;
  act(() => {
    tree = create(<AccountView />);
  });
  expect(tree.toJSON()).toBe('board');
  const client = axios.create({
    headers: { 'New-API-User': 31 },
    adapter: async () => {
      raw = '{"id":32}';
      throw { response: { status: 401 } };
    },
  });
  await act(async () => {
    const result = await requestPuzzle(
      client,
      31,
      account.storedUserId,
      new AbortController().signal,
      (key) => key,
      '/submit',
      answer,
    );
    expect(result.error).toBe('games.tetrominous.changed');
  });
  expect(tree.toJSON()).toBe('signed out');
  expect(account.snapshot()).toBe(32);
  raw = '{"id":31}';
  act(() => {
    events.dispatchEvent(Object.assign(new Event('storage'), { key: 'user' }));
  });
  expect(tree.toJSON()).toBe('board');
  raw = '{"id":{}}';
  act(() => {
    expect(account.storedUserId()).toBeNull();
  });
  expect(tree.toJSON()).toBe('signed out');
  act(() => tree.unmount());
});

test('account and transport guards keep uncertain answers available for retry', async () => {
  const signal = new AbortController().signal;
  const client = axios.create();
  const send = () =>
    requestPuzzle(
      client,
      31,
      () => 31,
      signal,
      (k) => k,
      '/finish',
      answer,
    );
  let calls = 0;
  let status = 401;
  client.defaults.adapter = async () => {
    calls++;
    throw { response: { status } };
  };
  client.defaults.headers.common['New-API-User'] = 32;
  expect((await send()).network).toBe(true);
  expect(calls).toBe(0);
  client.defaults.headers.common['New-API-User'] = 31;
  expect((await send()).auth).toBe(true);
  status = 429;
  expect((await send()).limited).toBe(true);
  status = 503;
  expect((await send()).network).toBe(true);
  client.defaults.adapter = async () => ({
    data: { success: true, data: receipt },
  });
  expect((await send()).data).toEqual(receipt);
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'tetrominous',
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
  const one = blank(6);
  one[0][0] = one[0][1] = 1;
  expect(validReplay({ ...answer, grid: one })).toBe(false);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, size: 7 })).toBe(false);
  expect(validSession({ ...session, clues: Array(6) })).toBe(false);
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
    { rule: { ...receipt.rule, tiers: Array(1) } },
    { rule: { ...receipt.rule, extra: true } },
    { progress: { ...receipt.progress, detail: {} } },
    { best_score: 0 },
    { limited_by: 'corrupt' },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
  }
  for (const bad of [null, '/', -2, -0, 1.5, 6, false, undefined]) {
    const grid = structuredClone(easy.solution);
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const grid of [
    null,
    blank(6),
    Array(5),
    [[], ...blank(5).slice(1)],
    blank(5),
  ]) {
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [
    null,
    blank(4),
    Array(5),
    [[], ...empty.slice(1)],
    { grid: empty },
  ])
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  expect(parseDraft({ session_id: 17, marks: empty }).marks).toEqual(empty);
});

function renderGame(props = {}, frameWidth) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.tetrominous.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree, focus;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TetrominousGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth:
            props.className === 'tetrominous-frame' ? frameWidth : undefined,
          focus() {
            focus = props['aria-label'];
          },
        }),
      },
    );
  });
  const cells = () =>
    tree.root.findAllByProps({ className: 'tetrominous-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.tetrominous.' + key) ||
          b.props['aria-label'] === 'games.tetrominous.' + key,
      );
  return {
    tree,
    cells,
    button,
    focused: () => focus,
    press: (key) =>
      act(async () => {
        focus = key;
        await button(key).props.onClick();
      }),
    tap: (i) =>
      act(() =>
        cells()[i].props.onClick({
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

test('brush and keyboard preserve locked clues, merge matching edges, restore focus and undo resets', async () => {
  let latest;
  const g = renderGame({
    onProgress: (_, marks) => {
      latest = marks;
    },
  });
  await g.press('start');
  expect(g.cells()).toHaveLength(36);
  expect(latest).toEqual(session.clues);
  expect(g.cells()[0].props['data-given']).toBe(true);
  g.tap(0);
  g.key('Backspace');
  expect(latest[0][0]).toBe(5);
  for (let i = 0; i < 3; i++) g.key('ArrowRight');
  expect(g.focused()).toContain('1,4');
  for (const opt of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { repeat: true },
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
  ])
    g.key('O', opt);
  expect(latest[0][3]).toBe(0);
  for (let i = 0; i < 5; i++) {
    g.key(LETTERS[i].toLowerCase());
    expect(latest[0][3]).toBe(i + 1);
    g.key('Backspace');
    expect(latest[0][3]).toBe(0);
    g.key(String(i + 1));
    expect(latest[0][3]).toBe(i + 1);
  }
  expect(g.cells()[3].props.style.borderLeftWidth).toBeGreaterThan(0);
  g.key('i');
  expect(g.cells()[2].props.style.borderRightWidth).toBe(0);
  expect(g.cells()[3].props.style.borderLeftWidth).toBe(0);
  const brush = g.tree.root
    .findByProps({ className: 'tetrominous-pad' })
    .findAllByType('button')[1];
  act(() => brush.props.onClick());
  g.tap(4);
  expect(latest[0].slice(3, 5)).toEqual([1, 2]);
  act(() => g.cells()[4].props.onContextMenu({ preventDefault() {} }));
  expect(latest[0][4]).toBe(0);
  await g.press('undo');
  expect(latest[0][4]).toBe(2);
  expect(g.focused()).toContain('1,5');
  await g.press('redo');
  expect(latest[0][4]).toBe(0);
  await g.press('clear');
  g.tap(3);
  expect(latest).toEqual(session.clues);
  g.key('L');
  await g.press('reset');
  expect(latest).toEqual(session.clues);
  await g.press('undo');
  expect(latest[0][3]).toBe(4);
  g.key('ArrowDown');
  expect(g.focused()).toContain('2,4');
  g.close();
});

test('IME and modified activation keys cannot paint through a native button click', async () => {
  const g = renderGame();
  await g.press('start');
  for (let i = 0; i < 3; i++) g.key('ArrowRight');
  for (const key of [' ', 'Enter']) {
    for (const options of [
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { isComposing: true },
      { nativeEvent: { isComposing: true } },
      { keyCode: 229 },
      { nativeEvent: { keyCode: 229 } },
    ]) {
      let prevented = false;
      g.key(key, {
        ...options,
        preventDefault() {
          prevented = true;
        },
      });
      // The browser activates a focused button on Enter or Space unless
      // the corresponding default action was cancelled.
      if (!prevented) g.tap(3);
      expect(g.cells()[3].props['data-value']).toBe(0);
    }
  }
  g.key(' ');
  expect(g.cells()[3].props['data-value']).toBe(1);
  g.key('Delete');
  g.key('Enter');
  expect(g.cells()[3].props['data-value']).toBe(1);
  g.close();
});

test('one drag paints skipped cells, ignores other fingers and can be undone as one move', async () => {
  const puzzle = { ...session, clues: blank(6) };
  puzzle.clues[0][2] = 2;
  let latest;
  const g = renderGame({
    onStart: async () => ({ data: puzzle }),
    onProgress: (_, marks) => {
      latest = marks;
    },
  });
  await g.press('start');
  const board = g.tree.root.findByProps({ className: 'tetrominous-board' });
  const event = (pointerId, col) => ({
    pointerId,
    button: 0,
    clientX: col * 50 + 25,
    clientY: 25,
    preventDefault() {},
    currentTarget: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 300,
      }),
    },
  });
  act(() => g.cells()[0].props.onPointerDown(event(7, 0)));
  act(() => g.cells()[1].props.onPointerDown(event(8, 1)));
  act(() => board.props.onPointerMove(event(8, 5)));
  act(() => board.props.onPointerUp(event(8, 5)));
  expect(latest[0]).toEqual([1, 0, 2, 0, 0, 0]);
  act(() => board.props.onPointerMove(event(7, 4)));
  act(() => board.props.onPointerUp({ ...event(7, 5), type: 'pointerup' }));
  expect(latest[0]).toEqual([1, 1, 2, 1, 1, 1]);
  await g.press('undo');
  expect(latest).toEqual(puzzle.clues);
  await g.press('redo');
  expect(latest[0][5]).toBe(1);
  act(() => g.cells()[6].props.onPointerDown(event(9, 0)));
  act(() => board.props.onPointerCancel(event(9, 0)));
  act(() => board.props.onPointerMove(event(9, 5)));
  expect(latest[1]).toEqual([1, 0, 0, 0, 0, 0]);
  g.close();
});

test('a second input cannot shift the visible columns under a live stroke', async () => {
  for (const width of [308, 363]) {
    const g = renderGame(
      {
        onResume: async () => ({
          data: { session_id: 17, ...generate(3, 0).puzzle },
        }),
      },
      width,
    );
    await g.press('resume');
    const columns = Math.floor(width / 44);
    expect(g.cells()).toHaveLength(10 * columns);
    const board = g.tree.root.findByProps({ className: 'tetrominous-board' });
    const pointer = {
      pointerId: 4,
      button: 0,
      currentTarget: {},
      preventDefault() {},
    };
    act(() => g.cells()[0].props.onPointerDown(pointer));
    await g.press('right');
    expect(g.cells()[0].props['aria-label']).toStartWith('1,1 ');
    act(() => board.props.onPointerCancel(pointer));
    await g.press('right');
    expect(g.cells()[0].props['aria-label']).toStartWith(`1,${11 - columns} `);
    await g.press('left');
    for (let i = 1; i < 10; i++) g.key('ArrowRight');
    expect(g.focused()).toStartWith('1,10 ');
    expect(g.button('right').props.disabled).toBe(true);
    g.close();
  }
});

test('a damaged master draft cannot replace a clue or survive a reset', async () => {
  const { puzzle, solution } = generate(3, 42);
  const corrupted = structuredClone(solution);
  const i = puzzle.clues.flat().findIndex(Boolean);
  corrupted[Math.floor(i / 10)][i % 10] = 0;
  let latest;
  const g = renderGame({
    onResume: async () => ({
      data: { ...puzzle, session_id: 17 },
      marks: corrupted,
    }),
    onProgress: (_, marks) => {
      latest = marks;
    },
  });
  await g.press('resume');
  expect(g.cells()).toHaveLength(100);
  expect(latest).toEqual(puzzle.clues);
  g.tap(i);
  g.key('Delete');
  expect(latest).toEqual(puzzle.clues);
  const free = puzzle.clues.flat().indexOf(0);
  g.tap(free);
  await g.press('reset');
  expect(latest).toEqual(puzzle.clues);
  g.close();
});

test('visible red cells follow conflicts and a partial solution cannot submit', async () => {
  const g = renderGame({
    onStart: async () => ({ data: { ...session, clues: empty } }),
  });
  await g.press('start');
  for (let i = 0; i < 5; i++) g.tap(i);
  expect(g.cells().filter((cell) => cell.props['aria-invalid'])).toHaveLength(
    5,
  );
  expect(g.button('finish').props.disabled).toBe(true);
  await g.press('undo');
  expect(g.cells().filter((cell) => cell.props['aria-invalid'])).toHaveLength(
    0,
  );
  g.close();
});

test('replacing an existing board requires confirmation', async () => {
  let calls = 0;
  const g = renderGame({
    onResume: async () => ({ data: session }),
    onStart: async () => {
      calls++;
      return { data: session };
    },
  });
  await g.press('start');
  expect(calls).toBe(0);
  await g.press('cancel');
  await g.press('start');
  await g.press('confirm');
  expect(calls).toBe(1);
  g.close();
});

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = solved;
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
  g.tap(5);
  expect(g.cells()[5].props['data-value']).toBe(solved[0][5]);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(5);
  expect(g.cells()[5].props['data-value']).toBe(solved[0][5]);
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
  if (initial !== undefined) disk.set('tetrominous:v1:31', initial);
  const events = new EventTarget();
  const storage = {
    get length() {
      return disk.size;
    },
    getItem: (key) => disk.get(key) ?? null,
    key: (i) => [...disk.keys()][i],
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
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
    hook = usePuzzleStorage(id, 'tetrominous', parseDraft, validReplay, config);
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
    JSON.stringify({ session_id: 17, marks: empty }).replace('[[0', '[[-0'),
    JSON.stringify({ session_id: 17, marks: empty }).replace(
      '{',
      '{\"session_id\":17,',
    ),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blank(7) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, empty));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(empty);
    expect(h.hook().beginReplay({ session_id: 17, grid: blank(6) })).toBeNull();
    h.close();
  }
});

test('re-reading a corrupt account gives a stable signed-out snapshot', () => {
  for (const id of [{}, [31], '31', null, 0, -1, 1.5, 2 ** 53]) {
    const raw = JSON.stringify({ id });
    const snapshot = accountId(JSON.parse(raw));
    expect(snapshot).toBeNull();
    expect(accountId(JSON.parse(raw))).toBe(snapshot);
  }
  expect(accountId(null)).toBeNull();
  expect(accountId({ id: 31 })).toBe(31);
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'tetrominous:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, empty));
  const next = JSON.stringify({ session_id: 17, marks: solved });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, empty);
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)).toEqual(solved);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, solved));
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
  const key = 'game-replay:v1:31:tetrominous:17';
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

test('a stale pending recovery cannot consume a replaced record or draft after waiting for a lock', async () => {
  const key = 'game-replay:v1:31:tetrominous:17';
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
    onResume: async () => ({ data: session, marks: solved }),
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
    store.save(17, solved);
    await store.beginReplay(answer, false);
    store.leave();
  });
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(17)).toEqual(solved);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
  const resolve = h.hook().beginReplay(answer, true);
  const other = JSON.stringify({ session_id: 18, marks: empty });
  h.disk.set('tetrominous:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('tetrominous:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:tetrominous:17';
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
    onResume: async () => ({ data: session, marks: solved }),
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
  const store = createReplayStore(storage, 31, 'tetrominous', () => now);
  const key = 'game-replay:v1:31:tetrominous:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:tetrominous:17';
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
    JSON.stringify(record).replace(/\[\[\d/, '[[-0'),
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
    const other = createReplayStore(() => h.storage, 31, 'tetrominous');
    const key = 'game-replay:v1:31:tetrominous:17';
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
  const key = 'tetrominous:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: empty }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, solved));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:tetrominous:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer marks or a replaced replay while waiting for a lock', async () => {
  const key = 'tetrominous:v1:31';
  const replay = 'game-replay:v1:31:tetrominous:17';
  for (const change of ['draft', 'replay', 'user', 'context', 'unmount']) {
    const lock = Promise.withResolvers();
    let user = 31;
    let wait = false;
    const h = storageFixture(
      JSON.stringify({ session_id: 17, marks: solved }),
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
      h.disk.set(key, JSON.stringify({ session_id: 17, marks: empty }));
    if (change === 'replay') {
      const newer = createReplayStore(() => h.storage, 31, 'tetrominous');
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
