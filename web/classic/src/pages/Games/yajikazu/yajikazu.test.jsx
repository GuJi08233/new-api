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
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/yajikazu/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { YajikazuIcon } from '../common/GameIcons';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  analyze,
  blank,
  ray,
  generate,
  parseDraft,
  validInfo,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import YajikazuGame from './YajikazuGame';
import { storedUserId, subscribeAccount, useYajikazuRequest } from './account';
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

test('Yajikazu is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.yajikazu).toBeDefined();
  expect(GAME_ICONS.yajikazu).toBe(YajikazuIcon);
  expect(GAME_ORDER.filter((key) => key === 'yajikazu')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('yajikazu')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).yajikazu).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.yajikazu.name',
  });
});

test('requests stay with the original account through dispatch, late 401s and unmount', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let raw, request, tree;
  const user = '{"id":31}';
  const i18n = i18next.createInstance();
  i18n.init({ lng: 'en', initImmediate: false, resources: {} });
  const api = axios.create();
  let sent = 0;
  let loggedOut = 0;
  const logout = () => loggedOut++;
  api.interceptors.request.use((config) => {
    config.headers['New-API-User'] = storedUserId();
    return config;
  });
  function Client() {
    request = useYajikazuRequest(31, api, logout);
    const owner = React.useSyncExternalStore(subscribeAccount, storedUserId);
    return <span>{owner ?? 'invalid'}</span>;
  }
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => raw },
    });
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <Client />
        </I18nextProvider>,
      );
    });
    api.defaults.adapter = async (config) => {
      sent++;
      return { data: { success: true, data: config.data } };
    };
    for (raw of [
      null,
      '{',
      '[]',
      '{"id":{}}',
      '{"id":[31]}',
      '{"id":"31"}',
      '{"id":0}',
      '{"id":9007199254740992}',
    ]) {
      expect(storedUserId()).toBeNull();
      expect((await request('/state')).network).toBe(true);
    }
    raw = user;
    const switched = request('/start', { level: 1 });
    raw = '{"id":32}';
    expect((await switched).network).toBe(true);
    expect(tree.toJSON().children).toEqual(['32']);
    expect(sent).toBe(0);
    raw = user;
    expect((await request('/start', { level: 1 })).data).toBe('{"level":1}');
    expect(sent).toBe(1);

    // Only a definite refusal can retire the local copy of a submission.
    for (const [status, message, expected] of [
      [429, 'busy', { limited: true }],
      [503, 'retry', { network: true }],
      [408, undefined, { network: true }],
      [403, 'disabled', { network: false, error: 'disabled' }],
    ]) {
      api.defaults.adapter = async (config) => {
        throw { config, response: { status, data: { message } } };
      };
      expect(await request('/finish', answer)).toMatchObject(expected);
    }
    api.defaults.adapter = async () => ({ data: { success: 'yes' } });
    expect((await request('/submit', answer)).network).toBe(true);

    for (const scenario of ['current', 'switch', 'corrupt', 'unmount']) {
      const started = Promise.withResolvers();
      const response = Promise.withResolvers();
      api.defaults.adapter = (config) => {
        started.resolve(config);
        return response.promise;
      };
      raw = user;
      const result =
        scenario === 'switch' ? request('/state') : request('/submit', answer);
      const config = await started.promise;
      expect(config.skipErrorHandler).toBe(true);
      if (scenario === 'switch') raw = '{"id":32}';
      if (scenario === 'corrupt') raw = '{"id":{}}';
      if (scenario === 'unmount') {
        act(() => tree.unmount());
        expect(config.signal.aborted).toBe(true);
      }
      response.reject({ config, response: { status: 401 } });
      const failure = await result;
      if (scenario === 'current') expect(failure.auth).toBe(true);
      else expect(failure.network).toBe(true);
      if (scenario === 'corrupt')
        expect(tree.toJSON().children).toEqual(['invalid']);
      expect(loggedOut).toBe(1);
    }
  } finally {
    act(() => tree?.unmount());
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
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
      const black = solution.flat().filter((cell) => cell === 2).length;
      expect(black).toBeGreaterThanOrEqual(Math.ceil(size * size * 0.24));
      expect(black).toBeLessThanOrEqual(Math.floor(size * size * 0.38));
      const { counts, met } = analyze(puzzle, solution);
      let decoys = 0;
      for (let r = 0; r < size; r++)
        for (let c = 0; c < size; c++) {
          if (solution[r][c] === 2 && counts[r][c] !== puzzle.clues[r][c].count)
            decoys++;
        }
      expect(decoys * 2).toBeGreaterThanOrEqual(black);
      expect(met).toBe(size * size - black);
      expect(verify(puzzle, blank(size))).toBe(false);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(2);
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(elapsed / 2048).toBeLessThanOrEqual(2);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
}, 30000);

test('shading cancels the clue and every valid alternative is accepted', () => {
  const puzzle = {
    level: 1,
    size: 6,
    clues: blank(6).map((row) => row.map(() => ({ dir: 2, count: 0 }))),
  };
  const grid = blank(6).map((row) => row.fill(1));
  expect(verify(puzzle, grid)).toBe(true);
  // No arrow faces the first column. Keep the clues identical for both answers.
  grid[0][0] = 2;
  expect(verify(puzzle, grid)).toBe(true);
  grid[0][0] = 1;
  grid[5][0] = 2;
  expect(verify(puzzle, grid)).toBe(true);
  grid[5][0] = 1;
  for (const r of [0, 5]) {
    grid[r][0] = 2;
    puzzle.clues[r][0].count = 1;
    expect(verify(puzzle, grid)).toBe(true);
  }
  grid[0][0] = 1;
  expect(verify(puzzle, grid)).toBe(false);
  puzzle.clues[0][0].count = 0;
  grid[4][0] = 2;
  expect(verify(puzzle, grid)).toBe(false);
  expect(analyze(puzzle, grid).adjacent).toEqual(new Set([24, 30]));
  grid[4][0] = 1;
  grid[4][1] = 2;
  puzzle.clues[4][0].count = 1;
  expect(analyze(puzzle, grid).islands).toEqual(new Set());
  grid[5][0] = 1;
  puzzle.clues[5][0].count = 0;
  grid[5][1] = 2;
  grid[4][0] = 2;
  grid[4][1] = 1;
  puzzle.clues[5][0].count = 1;
  expect(analyze(puzzle, grid).islands).toEqual(new Set([30]));
  expect(verify(puzzle, grid)).toBe(false);
});

test('rays continue beyond other shaded cells, but only kept arrows show count conflicts', () => {
  const puzzle = structuredClone(session);
  puzzle.clues[0][0] = { dir: 2, count: 2 };
  const marks = blank(6);
  expect(ray(puzzle, 0, 0)).toEqual([1, 2, 3, 4, 5]);
  expect(analyze(puzzle, marks).conflicts.size).toBe(0);
  marks[0][0] = 1;
  marks[0][1] = 2;
  expect(analyze(puzzle, marks).conflicts).toEqual(new Set([0]));
  marks[0][5] = 2;
  const state = analyze(puzzle, marks);
  expect(state.counts[0][0]).toBe(2);
  expect(state.conflicts.size).toBe(0);
  expect(state.solved).toBe(false);
  for (const clue of [
    null,
    {},
    { dir: 1 },
    { dir: 0, count: 0 },
    { dir: 5, count: 0 },
    { dir: 1, count: -0 },
    { dir: 1, count: 1.5 },
    { dir: 1, count: 0, seed: 1 },
  ]) {
    puzzle.clues[0][0] = clue;
    expect(validSession(puzzle)).toBe(false);
    expect(verify(puzzle, easy.solution)).toBe(false);
  }
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'yajikazu',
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
  for (const marks of [blank(7), Array(5), [[], ...blank(6).slice(1)]]) {
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  }
  expect(validReplay({ ...answer, grid: blank(6) })).toBe(false);
  expect(parseDraft({ session_id: 17, marks: blank(6) })).not.toBeNull();
});

function renderGame(props = {}, width = 600) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.yajikazu.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <YajikazuGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock: () => ({ clientWidth: width, focus() {} }) },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'yajikazu-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.yajikazu.' + key) ||
          b.props['aria-label'] === 'games.yajikazu.' + key,
      );
  return {
    tree,
    cells,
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

test('the cursor follows keyboard moves and lighting reaches the end of the selected ray', async () => {
  const g = renderGame();
  await g.press('start');
  expect(g.cells()).toHaveLength(36);
  const values = () => g.cells().map((c) => c.props['data-value']);
  const lit = () =>
    g.cells().flatMap((c, i) => (c.props['data-ray'] ? [i] : []));
  expect(lit()).toEqual(ray(session, 0, 0).sort((a, b) => a - b));
  g.tap(0);
  expect(values()[0]).toBe(2);
  g.tap(0);
  expect(values()[0]).toBe(1);
  g.tap(0);
  expect(values()[0]).toBe(0);
  g.tap(1, true);
  expect(values()[1]).toBe(1);
  g.key('ArrowDown');
  expect(g.cells()[7].props.tabIndex).toBe(0);
  expect(lit()).toEqual(ray(session, 1, 1).sort((a, b) => a - b));
  g.key('b');
  g.key('ArrowRight');
  g.key(' ');
  expect(g.cells()[7].props['aria-invalid']).toBe(true);
  expect(g.cells()[8].props['aria-invalid']).toBe(true);
  g.key('z', { ctrlKey: true });
  expect(values()[8]).toBe(0);
  g.key('y', { metaKey: true });
  expect(values()[8]).toBe(2);
  g.key('Delete');
  g.key('w');
  expect(values()[8]).toBe(1);
  await g.press('reset');
  expect(values()).toEqual(Array(36).fill(0));
  await g.press('undo');
  expect(values()[8]).toBe(1);
  await g.press('redo');
  expect(values()[8]).toBe(0);
  g.tap(9);
  expect(g.button('redo').props.disabled).toBe(true);
  g.close();
});

test('IME navigation and confirmation never move or paint a cell', async () => {
  const g = renderGame();
  await g.press('start');
  for (const event of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    g.key('ArrowRight', event);
    g.key('b', event);
    let prevented = false;
    g.key('Enter', { ...event, preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
    expect(g.cells()[0].props.tabIndex).toBe(0);
    expect(g.button('undo').props.disabled).toBe(true);
  }
  g.key('Enter');
  expect(g.cells()[0].props['data-value']).toBe(2);
  g.close();
});

test('a drag retains its pointer and brush and is one undo even when the first cell already matches', async () => {
  const g = renderGame();
  await g.press('start');
  const board = () =>
    g.tree.root.findByProps({ className: 'yajikazu-board' }).props;
  const values = () =>
    g
      .cells()
      .slice(0, 6)
      .map((c) => c.props['data-value']);
  const pointer = (id, x) => ({
    preventDefault() {},
    pointerId: id,
    button: 0,
    clientX: x,
    clientY: 12,
    currentTarget: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 300,
      }),
    },
  });
  await g.press('keep');
  g.tap(0);
  act(() => g.cells()[0].props.onPointerDown(pointer(4, 10)));
  act(() => g.cells()[5].props.onPointerDown(pointer(5, 270)));
  act(() => board().onPointerMove(pointer(5, 270)));
  act(() => board().onPointerCancel(pointer(5, 270)));
  expect(values()).toEqual([1, 0, 0, 0, 0, 0]);
  act(() => board().onPointerMove(pointer(4, 180)));
  act(() => board().onPointerMove(pointer(4, 220)));
  act(() => board().onPointerUp(pointer(4, 220)));
  act(() => board().onPointerMove(pointer(4, 270)));
  const secondary = {
    ...pointer(5, 270),
    isPrimary: false,
    nativeEvent: { pointerType: 'touch' },
  };
  act(() => {
    const last = g.cells()[5].props;
    last.onPointerDown(secondary);
    last.onClick(secondary);
    last.onContextMenu(secondary);
    last.onContextMenu({
      ...secondary,
      nativeEvent: { sourceCapabilities: { firesTouchEvents: true } },
    });
  });
  expect(values()).toEqual([1, 1, 1, 1, 1, 0]);
  await g.press('undo');
  expect(values()).toEqual([1, 0, 0, 0, 0, 0]);
  await g.press('shade');
  g.tap(1);
  expect(values()[1]).toBe(2);
  await g.press('erase');
  g.tap(1);
  expect(values()[1]).toBe(0);
  await g.press('toggle');
  g.tap(5);
  expect(values()[5]).toBe(2);
  g.close();
});

test.each([320, 375])(
  'all ten columns are reachable at width %d with a single tab stop',
  async (width) => {
    const g = renderGame(
      {
        onResume: async () => ({
          data: { session_id: 8, ...generate(3, 0).puzzle },
        }),
      },
      width,
    );
    await g.press('resume');
    const shown = Math.floor(width / 44);
    expect(g.cells()).toHaveLength(10 * shown);
    const overview = () =>
      g.tree.root
        .findByProps({ className: 'yajikazu-overview' })
        .findAllByType('rect');
    expect(overview()).toHaveLength(101);
    const before = overview()[0].props.fill;
    g.tap(0);
    await g.press('next');
    expect(overview()[0].props.fill).not.toBe(before);
    expect(overview().at(-1).props.x).toBe((10 - shown) * 8 + 1);
    expect(g.button('next').props.disabled).toBe(true);
    await g.press('previous');
    for (let i = 0; i < 9; i++) g.key('ArrowRight');
    expect(g.cells().filter((c) => c.props.tabIndex === 0)).toHaveLength(1);
    expect(g.cells()[shown - 1].props.tabIndex).toBe(0);
    g.close();
  },
);

test('only submission maps unmarked cells to white, drafts keep both kinds of white', async () => {
  const marks = easy.solution.map((row) => row.map((v) => (v === 1 ? 0 : 2)));
  const i = marks.flat().indexOf(0);
  marks[Math.floor(i / 6)][i % 6] = 1;
  let saved, submitted;
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onProgress: (id, data) => {
      saved = data;
    },
    onFinish: async (data) => {
      submitted = data;
      return { error: 'early' };
    },
  });
  await g.press('resume');
  expect(g.button('finish').props.disabled).toBe(false);
  await g.press('finish');
  expect(submitted).toEqual(answer);
  expect(saved).toEqual(marks);
  expect(new Set(saved.flat())).toEqual(new Set([0, 1, 2]));
  expect(verify(session, saved)).toBe(false);
  g.close();
});

test('a draft of the wrong size is reported and falls back to a fresh grid', async () => {
  const g = renderGame({
    onResume: async () => ({ data: session, marks: blank(8) }),
  });
  await g.press('resume');
  expect(g.cells().every((cell) => cell.props['data-value'] === 0)).toBe(true);
  expect(g.tree.root.findByProps({ role: 'alert' }).children).toContain(
    'games.yajikazu.storage',
  );
  g.close();
});

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = easy.solution.map((row) => row.slice());
  const original = marks[0][2];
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
  g.tap(2);
  expect(g.cells()[2].props['data-value']).toBe(original);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(2, true);
  expect(g.cells()[2].props['data-value']).toBe(original);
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
  if (initial !== undefined) disk.set('yajikazu:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'yajikazu', parseDraft, validReplay, config);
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
  const key = 'yajikazu:v1:31';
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
  const key = 'game-replay:v1:31:yajikazu:17';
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
  const key = 'game-replay:v1:31:yajikazu:17';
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
  h.disk.set('yajikazu:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('yajikazu:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:yajikazu:17';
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
  const store = createReplayStore(storage, 31, 'yajikazu', () => now);
  const key = 'game-replay:v1:31:yajikazu:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:yajikazu:17';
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
    JSON.stringify(record).replace('[[1', '[[1.0').replace('[[2', '[[2.0'),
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
    const other = createReplayStore(() => h.storage, 31, 'yajikazu');
    const key = 'game-replay:v1:31:yajikazu:17';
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
  const key = 'yajikazu:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: blank(6) }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, easy.solution));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:yajikazu:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'yajikazu:v1:31';
  const replay = 'game-replay:v1:31:yajikazu:17';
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
      const newer = createReplayStore(() => h.storage, 31, 'yajikazu');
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
