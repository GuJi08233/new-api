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
import { accountId, storedUserId, useAquapelagoRequest } from './account';
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/aquapelago/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { AquapelagoIcon } from '../common/GameIcons';
import {
  createReplayStore,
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
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import AquapelagoGame from './AquapelagoGame';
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

test('Aquapelago is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.aquapelago).toBeDefined();
  expect(GAME_ICONS.aquapelago).toBe(AquapelagoIcon);
  expect(GAME_ORDER.filter((key) => key === 'aquapelago')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('aquapelago')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).aquapelago).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.aquapelago.name',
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
    const puzzles = new Set();
    let elapsed = 0;
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const started = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - started;
      puzzles.add(JSON.stringify(puzzle.clues));
      const black = solution.flat().filter((v) => v === 2).length;
      const sizes = puzzle.clues.flat().filter(Boolean);
      expect(sizes.length).toBeGreaterThanOrEqual(size - 1);
      expect(sizes).toContain(1);
      expect(sizes).toContain(2);
      expect(Math.max(...sizes)).toBeGreaterThanOrEqual(3);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(5);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(black);
      expect(black - sizes.length).toBeGreaterThanOrEqual((size * size) / 10);
      expect(verify(puzzle, blank(size))).toBe(false);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(2);
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(puzzles.size).toBeGreaterThan(1536);
    expect(elapsed / 2048).toBeLessThanOrEqual(2);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
}, 30000);

test('all four public rules apply independently and alternative solutions count', () => {
  const { puzzle, solution } = generate(1, 42);
  for (const [cells, issue] of [
    [[9], 'touching'],
    [[5, 18], 'squares'],
    [[2, 8], null],
    [[15, 21], 'chains'],
    [[3, 10, 11], 'islands'],
  ]) {
    const grid = solution.map((row) => row.slice());
    for (const i of cells)
      grid[Math.floor(i / 6)][i % 6] = 3 - grid[Math.floor(i / 6)][i % 6];
    expect(verify(puzzle, grid)).toBe(false);
    if (issue) expect(analyze(puzzle, grid)[issue].size).toBeGreaterThan(0);
    if (issue && issue !== 'chains')
      expect(validReplay({ ...answer, grid })).toBe(false);
  }
  const board = generate(2, 42);
  const grid = board.solution.map((row) => row.slice());
  grid[0][1] = 1;
  grid[1][0] = 2;
  expect(grid).not.toEqual(board.solution);
  expect(verify(board.puzzle, grid)).toBe(true);
  expect(validReplay({ ...answer, grid })).toBe(true);
  board.puzzle.clues[1][4] = 0;
  board.puzzle.clues[1][0] = 5;
  expect(verify(board.puzzle, grid)).toBe(true);
  board.puzzle.clues[1][0] = 4;
  expect(verify(board.puzzle, grid)).toBe(false);
  const clues = session.clues.map((row) => row.slice());
  for (const k of [-2, -1, 19, -0, null, '3', 2.5]) {
    clues[0][5] = k;
    expect(validSession({ ...session, clues })).toBe(false);
  }
  expect(validSession({ ...session, clues: blank(6) })).toBe(false);
});

test('longer chains than those generated can satisfy public clues', () => {
  const puzzle = { level: 1, size: 6, clues: blank(6) };
  puzzle.clues[4][3] = 6;
  const grid = [
    [2, 1, 1, 1, 1, 2],
    [1, 1, 2, 1, 2, 1],
    [1, 2, 1, 1, 1, 1],
    [1, 1, 2, 1, 2, 1],
    [2, 1, 1, 2, 1, 1],
    [1, 1, 2, 1, 1, 2],
  ];
  expect(verify(puzzle, grid)).toBe(true);
  puzzle.clues[4][3] = 5;
  expect(verify(puzzle, grid)).toBe(false);
});

test('unmarked cells can still join seas or extend chains without a false warning', () => {
  for (const { puzzle, solution } of golden.boards) {
    const grid = initialMarks(puzzle);
    for (let i = 0; i < puzzle.size ** 2; i++) {
      const r = Math.floor(i / puzzle.size),
        c = i % puzzle.size;
      grid[r][c] = solution[r][c];
      expect(analyze(puzzle, grid).invalid.size).toBe(0);
    }
  }
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'aquapelago',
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
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.aquapelago.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree, focused;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <AquapelagoGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: (element) => ({
          clientWidth: width,
          focus() {
            focused = element.props['aria-label'];
          },
        }),
      },
    );
  });
  const cells = () =>
    tree.root.findAllByProps({ className: 'aquapelago-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.aquapelago.' + key) ||
          b.props['aria-label'] === 'games.aquapelago.' + key,
      );
  return {
    tree,
    focused: () => focused,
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

test('IME confirmation, including legacy composition key 229, never edits or moves the cursor', async () => {
  const g = renderGame();
  await g.press('start');
  g.tap(1);
  for (const options of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    g.key('Enter', options);
    g.key('ArrowRight', options);
    g.key('z', { ...options, ctrlKey: true });
    expect(g.cells()[1].props.tabIndex).toBe(0);
    expect(g.cells()[1].props['data-value']).toBe(2);
  }
  g.key('Enter');
  expect(g.cells()[1].props['data-value']).toBe(1);
  g.close();
});

test('secondary touches and synthesized taps cannot edit a primary stroke or create history', async () => {
  const g = renderGame();
  await g.press('start');
  const cell = (i) => g.cells()[i].props;
  const touch = {
    button: 0,
    pointerType: 'touch',
    currentTarget: {},
    pointerId: 9,
    isPrimary: false,
  };
  act(() => cell(2).onPointerDown(touch));
  expect(g.button('undo').props.disabled).toBe(true);
  act(() => cell(1).onPointerDown({ ...touch, pointerId: 7, isPrimary: true }));
  act(() => cell(2).onPointerDown(touch));
  act(() => cell(2).onClick({ nativeEvent: touch, detail: 0 }));
  act(() =>
    g.tree.root
      .findByProps({ className: 'aquapelago-board' })
      .props.onPointerUp({ pointerId: 7 }),
  );
  act(() => cell(2).onContextMenu({ preventDefault() {}, nativeEvent: touch }));
  expect(cell(1)['data-value']).toBe(2);
  expect(cell(2)['data-value']).toBe(0);
  await g.press('undo');
  expect(cell(1)['data-value']).toBe(0);
  expect(g.button('undo').props.disabled).toBe(true);
  g.close();
});

test('locked gold numbers, diagonal bridges and live errors follow the marked grid', async () => {
  const g = renderGame();
  await g.press('start');
  const cell = (i) => g.cells()[i].props;
  const bridges = () =>
    g.tree.root
      .findByProps({ className: 'aquapelago-bridges' })
      .findAllByType('g');
  expect(g.button('finish').props.disabled).toBe(true);
  expect(g.cells().some((node) => node.props['aria-invalid'])).toBe(false);
  expect(bridges()).toHaveLength(0);
  for (const i of [5, 7, 20]) {
    expect(g.cells()[i].findByType('b').children).toEqual([
      String(session.clues[Math.floor(i / 6)][i % 6]),
    ]);
    g.tap(i);
    g.tap(i, true);
    g.key('1');
    g.key('Backspace');
    expect(cell(i)['aria-disabled']).toBe(true);
    expect(cell(i)['data-value']).toBe(2);
  }
  g.tap(0);
  expect(bridges()).toHaveLength(1);
  expect(cell(7)['aria-invalid']).toBe(false);
  g.tap(12);
  expect(cell(7)['data-chain']).toBe('over');
  expect(cell(7)['aria-invalid']).toBe(true);
  await g.press('reset');
  for (const i of [0, 2, 12, 14]) g.tap(i, true);
  expect(cell(7)['data-chain']).toBe('under');
  await g.press('reset');
  for (const i of [12, 13, 18, 19]) g.tap(i, true);
  for (const i of [12, 13, 18, 19]) expect(cell(i)['aria-invalid']).toBe(true);
  await g.press('reset');
  g.tap(1);
  g.tap(6);
  for (const i of [1, 6, 7]) expect(cell(i)['aria-invalid']).toBe(true);
  for (const i of [0, 3, 4]) g.tap(i, true);
  expect(cell(0)['data-island']).toBe(true);
  expect(cell(0)['aria-invalid']).toBe(true);
  g.close();
});

test('cycle, brushes, right click and keyboard share history without changing clues', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  for (const v of [2, 1, 0]) {
    g.tap(1);
    expect(saved[0][1]).toBe(v);
  }
  g.tap(1, true);
  expect(saved[0][1]).toBe(1);
  g.tap(1, true);
  expect(saved[0][1]).toBe(0);
  for (const [tool, value] of [
    ['seaPen', 1],
    ['reefPen', 2],
    ['eraser', 0],
    ['auto', 2],
  ]) {
    await g.press(tool);
    g.tap(1);
    expect(saved[0][1]).toBe(value);
  }
  g.key('Backspace');
  expect(saved[0][1]).toBe(0);
  g.key('ArrowRight');
  g.key('1');
  g.key('ArrowRight');
  g.key('2');
  g.key('ArrowRight');
  g.key(' ');
  expect(saved[0].slice(2, 5)).toEqual([1, 2, 2]);
  g.key('z', { ctrlKey: true });
  expect(saved[0][4]).toBe(0);
  g.key('z', { metaKey: true, shiftKey: true });
  expect(saved[0][4]).toBe(2);
  await g.press('reset');
  expect(saved).toEqual(initialMarks(session));
  await g.press('undo');
  expect(saved[0][4]).toBe(2);
  g.tap(1);
  expect(g.button('redo').props.disabled).toBe(true);
  g.close();
});

test('drag interpolates skipped cells, ignores another pointer and protects fixed clues as one undo step', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  await g.press('seaPen');
  const board = () =>
    g.tree.root.findByProps({ className: 'aquapelago-board' }).props;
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
  move(5, 280, 20);
  expect(saved[0]).toEqual([0, 1, 0, 0, 0, 2]);
  act(() => board().onPointerUp({ pointerId: 5 }));
  move(3, 280, 20);
  expect(saved[0]).toEqual([0, 1, 1, 1, 1, 2]);
  move(3, 280, 280);
  expect(saved.map((row) => row[5])).toEqual([2, 1, 2, 1, 1, 1]);
  act(() => board().onPointerCancel({ pointerId: 3 }));
  move(3, 180, 190);
  expect(saved[3][3]).toBe(0);
  await g.press('undo');
  expect(saved).toEqual(initialMarks(session));
  await g.press('redo');
  expect(saved[0]).toEqual([0, 1, 1, 1, 1, 2]);
  g.close();
});

test('a brush stroke starting on the same color does not merge with the previous edit', async () => {
  const g = renderGame();
  await g.press('start');
  await g.press('reefPen');
  g.tap(6);
  const board = () =>
    g.tree.root.findByProps({ className: 'aquapelago-board' }).props;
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
  expect(colors()).toEqual([2, 2, 2]);
  await g.press('undo');
  expect(colors()).toEqual([2, 2, 0]);
  await g.press('undo');
  expect(colors()).toEqual([0, 2, 0]);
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
    expect(g.focused()).toBe(cursor[0].props['aria-label']);
    g.close();
  },
);

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = easy.solution.map((row) => row.slice());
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
  g.tap(1);
  expect(g.cells()[1].props['data-value']).toBe(1);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(1, true);
  expect(g.cells()[1].props['data-value']).toBe(1);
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
  if (initial !== undefined) disk.set('aquapelago:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'aquapelago', parseDraft, validReplay, config);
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
  const key = 'aquapelago:v1:31';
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
  const key = 'game-replay:v1:31:aquapelago:17';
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

test('a corrupt draft on a numbered square is discarded on resume', async () => {
  const marks = initialMarks(session);
  marks[0][5] = 1;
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
  const key = 'game-replay:v1:31:aquapelago:17';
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
  h.disk.set('aquapelago:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('aquapelago:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:aquapelago:17';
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
  const store = createReplayStore(storage, 31, 'aquapelago', () => now);
  const key = 'game-replay:v1:31:aquapelago:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:aquapelago:17';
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
    JSON.stringify(record).replace('[[1', '[[1.0'),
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
    const other = createReplayStore(() => h.storage, 31, 'aquapelago');
    const key = 'game-replay:v1:31:aquapelago:17';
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
  const key = 'aquapelago:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: blank(6) }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, easy.solution));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:aquapelago:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'aquapelago:v1:31';
  const replay = 'game-replay:v1:31:aquapelago:17';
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
      const newer = createReplayStore(() => h.storage, 31, 'aquapelago');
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

test('account ownership rejects invalid, inherited, ambiguous and rounded IDs without coercion', () => {
  let reads = 0;
  const changingUser = {
    get id() {
      reads++;
      return reads === 1 ? 31 : 32;
    },
  };
  expect(accountId(changingUser)).toBeNull();
  expect(reads).toBe(0);
  expect(accountId(Object.freeze({ id: 31 }))).toBe(31);
  for (const user of [
    null,
    '31',
    {},
    { id: [31] },
    { id: '31' },
    { id: { toString: null } },
    Object.create({ id: 31 }),
    Object.assign([], { id: 31 }),
  ])
    expect(accountId(user)).toBeNull();
  for (const raw of [
    '{',
    'null',
    '[]',
    '{"id":0}',
    '{"id":-1}',
    '{"id":31.000000000000001}',
    '{"id":32,"id":31}',
    '{"id":9007199254740992}',
  ])
    expect(storedUserId({ getItem: () => raw })).toBeNull();
  expect(
    storedUserId({
      getItem() {
        throw Error('denied');
      },
    }),
  ).toBeNull();
  expect(storedUserId({ getItem: () => '{"id":31,"username":"player"}' })).toBe(
    31,
  );
});

function renderRequests(api) {
  let request,
    user = 31,
    logouts = 0,
    root;
  const i18n = i18next.createInstance();
  i18n.init({ lng: 'en', initImmediate: false, resources: {} });
  function Client() {
    request = useAquapelagoRequest(
      31,
      api,
      () => logouts++,
      () => user,
    );
    return null;
  }
  act(() => {
    root = create(
      <I18nextProvider i18n={i18n}>
        <Client />
      </I18nextProvider>,
    );
  });
  return {
    request,
    switchTo: (next) => {
      user = next;
    },
    logouts: () => logouts,
    close: () => act(() => root.unmount()),
  };
}

test('a delayed 401 can only log out its issuing account while the page remains mounted', async () => {
  for (const next of [31, 32, null, 'unmount']) {
    for (const body of [undefined, answer]) {
      const response = Promise.withResolvers();
      const client = renderRequests(
        axios.create({ adapter: () => response.promise }),
      );
      const result = client.request(
        '/api/game/aquapelago' + (body ? '/submit' : ''),
        body,
      );
      if (next === 'unmount') client.close();
      else client.switchTo(next);
      response.reject({ response: { status: 401 } });
      expect((await result).auth).toBe(true);
      expect(client.logouts()).toBe(next === 31 ? 1 : 0);
      if (next !== 'unmount') client.close();
    }
  }
});

test('account changes in the Axios interceptor cannot send a stale start or replay as the new owner', async () => {
  let sent = 0;
  const api = axios.create({
    adapter: async () => {
      sent++;
      return { data: { success: true, data: session } };
    },
  });
  api.interceptors.request.use((config) => {
    config.headers['New-API-User'] = 32;
    return config;
  });
  const client = renderRequests(api);
  for (const body of [{ level: 1 }, answer]) {
    const res = await client.request(
      '/api/game/aquapelago/' + (body.level ? 'start' : 'finish'),
      body,
    );
    expect(res.data).toBeUndefined();
  }
  expect(sent).toBe(0);
  client.close();
});

test('uncertain settlement responses retain replays and cannot render an object as an error', async () => {
  let data;
  const api = axios.create({ adapter: async () => ({ data }) });
  const client = renderRequests(api);
  for (data of [
    null,
    { success: 'false', data: receipt },
    { success: false, message: {} },
    { message: 'gateway' },
  ]) {
    const response = await client.request(
      '/api/game/aquapelago/submit',
      answer,
    );
    expect(response.network).toBe(true);
    expect(typeof response.error).toBe('string');
  }
  data = { success: false, message: 'early' };
  expect(await client.request('/api/game/aquapelago/submit', answer)).toEqual({
    error: 'early',
  });
  data = { success: true, data: receipt };
  expect(await client.request('/api/game/aquapelago/submit', answer)).toEqual({
    data: receipt,
  });
  client.close();
});
