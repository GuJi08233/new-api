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
import golden from '../../../../../../pkg/lits/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { LitsIcon } from '../common/GameIcons';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  analyze,
  blank,
  validPuzzle,
  generate,
  parseDraft,
  validInfo,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import LitsGame from './LitsGame';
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

test('Lits is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.lits).toBeDefined();
  expect(GAME_ICONS.lits).toBe(LitsIcon);
  expect(GAME_ORDER.filter((key) => key === 'lits')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('lits')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).lits).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.lits.name',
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
      const result = analyze(puzzle, solution);
      expect(result.solved).toBe(true);
      expect(new Set(result.shapes).size).toBeGreaterThanOrEqual(3);
      const areas = Array(result.total).fill(0);
      for (const id of puzzle.regions.flat()) areas[id]++;
      expect(Math.min(...areas)).toBeGreaterThanOrEqual(5);
      expect(Math.max(...areas)).toBeLessThanOrEqual(10);
      expect(verify(puzzle, blank(size))).toBe(false);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(2);
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(elapsed / 2048).toBeLessThan(0.5);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
});

const halves = {
  level: 1,
  size: 6,
  regions: blank(6).map((row, r) => row.fill(r < 3 ? 0 : 1)),
};

function shading(...indices) {
  const grid = blank(6);
  for (const i of indices) grid[Math.floor(i / 6)][i % 6] = 1;
  return grid;
}

test('multiple solutions need only satisfy the public rules, including the reflected S', () => {
  for (const [first, letter] of [
    [[6, 7, 8, 13], 'T'],
    [[12, 13, 14, 15], 'I'],
    [[6, 7, 13, 14], 'S'],
    [[7, 8, 12, 13], 'S'],
  ]) {
    const grid = shading(...first, 19, 25, 31, 32);
    expect(verify(halves, grid)).toBe(true);
    expect(analyze(halves, grid).shapes).toEqual([letter, 'L']);
    grid[0][0] = 2;
    expect(analyze(halves, grid).solved).toBe(true);
    expect(verify(halves, grid)).toBe(false);
  }
  // The two Ls touch diagonally, with a third piece bridging them.
  const puzzle = {
    ...halves,
    regions: blank(6).map((row, r) =>
      row.map((_, c) => (r < 3 ? Math.floor(c / 3) : 2)),
    ),
  };
  const grid = shading(1, 7, 13, 2, 9, 10, 11, 15, 18, 19, 20, 21);
  expect(analyze(puzzle, grid).shapes).toEqual(['L', 'L', 'I']);
  expect(verify(puzzle, grid)).toBe(true);
  const touching = shading(1, 7, 13, 2, 3, 4, 9, 15, 18, 19, 20, 21);
  expect(analyze(puzzle, touching)).toMatchObject({
    shapes: ['L', 'L', 'I'],
    same: new Set([2, 3]),
    islands: new Set(),
    squares: new Set(),
  });
  expect(verify(puzzle, touching)).toBe(false);
  const loop = {
    ...halves,
    regions: blank(6).map((row, r) =>
      row.map((_, c) => (r === 0 ? 0 : c < 2 ? 1 : 2)),
    ),
  };
  const ring = shading(0, 1, 2, 3, 6, 12, 18, 13, 9, 15, 14, 20);
  expect(analyze(loop, ring).shapes).toEqual(['I', 'T', 'S']);
  expect(verify(loop, ring)).toBe(true);
  const alternative = structuredClone(easy.solution);
  alternative[0][1] = 0;
  alternative[2][1] = 1;
  expect(verify(session, alternative)).toBe(true);
});

test('each conflict is diagnosed on its own, including cross-region squares and mirrored twins', () => {
  for (const [indices, issue, expected] of [
    [[8, 12, 13, 14, 19, 25, 31, 32], 'same', [13, 19]],
    [[6, 12, 13, 14, 19, 25, 31, 32], 'same', [13, 19]],
    [[6, 7, 8, 13, 19, 24, 25, 26], 'same', [13, 19]],
    [[6, 7, 13, 14, 20, 21, 25, 26], 'same', [14, 20]],
    [[8, 12, 13, 14, 18, 19, 25, 26], 'squares', [12, 13, 18, 19]],
    [[6, 7, 8, 13, 20, 26, 32, 33], 'islands', [20, 26, 32, 33]],
    [[6, 7, 12, 13, 19, 25, 31, 32], 'invalidRegions', [0]],
    [[12, 14, 7, 8, 18, 19, 20, 21], 'invalidRegions', [0]],
    [[6, 7, 13, 19, 25, 31, 32], 'incomplete', [0]],
    [[1, 6, 7, 8, 13, 19, 25, 31, 32], 'invalidRegions', [0]],
  ]) {
    const grid = shading(...indices);
    expect(verify(halves, grid)).toBe(false);
    expect(analyze(halves, grid)[issue]).toEqual(new Set(expected));
  }
  const marked = blank(6);
  for (let r = 0; r < 3; r++) marked[r].fill(2);
  expect(analyze(halves, marked).invalidRegions.has(0)).toBe(true);
  for (const grid of [
    shading(0, 1, 6, 7),
    shading(0, 1, 2, 8, 9, 10, 11),
    shading(0, 1, 2, 5),
  ])
    expect(validReplay({ ...answer, grid })).toBe(false);
});

test('region labels are dense, orthogonally connected, and cover each cell exactly once', () => {
  for (const value of [-0, -1, null, false, '1', 0.5, 1, 2, 99]) {
    const puzzle = structuredClone(halves);
    puzzle.regions[0][0] = value;
    expect(validPuzzle(puzzle)).toBe(false);
    expect(verify(puzzle, easy.solution)).toBe(false);
  }
  for (const regions of [
    Array(6),
    [],
    halves.regions.slice(1),
    halves.regions.map((row) => row.slice(1)),
    halves.regions.map((row) => row.map((id) => 2 * id)),
  ])
    expect(validPuzzle({ ...halves, regions })).toBe(false);
  const tiny = blank(6);
  tiny[0].fill(1, 0, 3);
  expect(validPuzzle({ ...halves, regions: tiny })).toBe(false);
  tiny[0][3] = 1;
  expect(validPuzzle({ ...halves, regions: tiny })).toBe(true);
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'lits',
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
  expect(validSession({ ...session, regions: Array(6) })).toBe(false);
  expect(validReplay(answer)).toBe(true);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { detail: {} },
    { session_id: 18 },
    { score: 2 },
    { progress: {} },
    { progress: { ...receipt.progress, plays_today: 0.5 } },
    { reward: -1 },
    { reward: 1e100 },
    { balance: NaN },
    { rule: null },
    { rule: { ...receipt.rule, tiers: [] } },
    { rule: { ...receipt.rule, tiers: Array(1) } },
    { rule: { ...receipt.rule, tiers: [{ score: 1, coins: 0.001 }] } },
    { rule: { ...receipt.rule, tiers: [{ score: 1, coins: 101 }] } },
    { rule: { ...receipt.rule, daily_rewards: 101 } },
    { rule: { ...receipt.rule, min_seconds_per_coin: 3601 } },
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
        translation: { 'games.lits.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <LitsGame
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
  const cells = () => tree.root.findAllByProps({ className: 'lits-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.lits.' + key) ||
          b.props['aria-label'] === 'games.lits.' + key,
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

test('borders follow the partition, badges appear at four and stay visible during a conflict', async () => {
  const g = renderGame({
    onResume: async () => ({ data: { ...halves, session_id: 17 } }),
  });
  await g.press('resume');
  const style = (i) => g.cells()[i].props.style;
  expect(style(12).borderBottomWidth + style(18).borderTopWidth).toBe(3);
  expect(style(12)['--tint']).not.toBe(style(18)['--tint']);
  expect(style(12).borderRightWidth + style(13).borderLeftWidth).toBe(0);
  const badges = () => g.cells().flatMap((c) => c.findByType('b').children);
  for (const i of [12, 13, 14]) g.tap(i);
  expect(badges()).toEqual([]);
  expect(g.cells()[12].props['data-incomplete']).toBe(true);
  g.tap(8);
  expect(badges()).toEqual(['L']);
  for (const i of [19, 25, 31, 32]) g.tap(i);
  expect(badges()).toEqual(['L', 'L']);
  expect(g.cells()[13].props['aria-invalid']).toBe(true);
  expect(g.cells()[19].props['aria-invalid']).toBe(true);
  expect(g.button('finish').props.disabled).toBe(true);
  g.tap(8);
  g.tap(7);
  expect(badges()).toEqual(['T', 'L']);
  expect(g.button('finish').props.disabled).toBe(false);
  g.tap(18);
  expect(g.button('finish').props.disabled).toBe(true);
  for (const i of [12, 13, 18, 19])
    expect(g.cells()[i].props['aria-invalid']).toBe(true);
  g.close();
});

test('click, dot, keyboard, undo and redo share history and a new edit discards redo', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  for (const v of [1, 2, 0]) {
    g.tap(2);
    expect(saved[0][2]).toBe(v);
  }
  g.tap(2, true);
  expect(saved[0][2]).toBe(2);
  g.key('0');
  g.key('ArrowRight');
  g.key('X');
  g.key('ArrowDown');
  g.key(' ');
  g.key('ArrowLeft');
  g.key('x');
  expect(saved[0].slice(2, 4)).toEqual([0, 2]);
  expect(saved[1].slice(2, 4)).toEqual([2, 1]);
  g.key('z', { ctrlKey: true });
  expect(saved[1][2]).toBe(0);
  g.key('z', { metaKey: true, shiftKey: true });
  expect(saved[1][2]).toBe(2);
  await g.press('reset');
  expect(saved).toEqual(blank(6));
  await g.press('undo');
  expect(saved[1][2]).toBe(2);
  await g.press('redo');
  expect(saved).toEqual(blank(6));
  await g.press('undo');
  g.tap(2);
  expect(g.button('redo').props.disabled).toBe(true);
  g.close();
});

test('drag interpolates skipped cells, ignores another pointer and creates one undo step', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  const board = () =>
    g.tree.root.findByProps({ className: 'lits-board' }).props;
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
      .cells()[6]
      .props.onPointerDown({ button: 0, pointerId: 3, currentTarget: {} }),
  );
  move(5, 295, 55);
  expect(saved[1]).toEqual([1, 0, 0, 0, 0, 0]);
  act(() => board().onPointerUp({ pointerId: 5 }));
  move(3, 295, 55);
  expect(saved[1]).toEqual([1, 1, 1, 1, 1, 1]);
  move(3, 295, 295);
  expect(saved.map((row) => row[5])).toEqual([0, 1, 1, 1, 1, 1]);
  act(() => board().onPointerCancel({ pointerId: 3 }));
  move(3, 295, 15);
  expect(saved[0][5]).toBe(0);
  await g.press('undo');
  expect(saved).toEqual(blank(6));
  await g.press('redo');
  expect(saved[1]).toEqual([1, 1, 1, 1, 1, 1]);
  act(() => {
    g.cells()[0].props.onPointerDown({
      button: 0,
      pointerId: 8,
      currentTarget: {},
    });
    board().onPointerUp({
      type: 'pointerup',
      pointerId: 8,
      clientX: 175,
      clientY: 25,
      currentTarget: target,
    });
  });
  expect(saved[0]).toEqual([1, 1, 1, 1, 0, 0]);
  await g.press('undo');
  expect(saved[0]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(saved[1]).toEqual([1, 1, 1, 1, 1, 1]);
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
    g.close();
  },
);

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = easy.solution.map((row) => row.slice());
  marks[0][2] = 2;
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
  expect(g.cells()[2].props['data-value']).toBe(2);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(2, true);
  expect(g.cells()[2].props['data-value']).toBe(2);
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
  if (initial !== undefined) disk.set('lits:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'lits', parseDraft, validReplay, config);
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
  const key = 'lits:v1:31';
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
  expect(h.hook().open(17)[1][1]).toBe(1);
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
  const key = 'game-replay:v1:31:lits:17';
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

test('a corrupt draft with an unknown mark is discarded on resume', async () => {
  const marks = blank(6);
  marks[0][0] = 3;
  let saved;
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('resume');
  expect(saved).toEqual(blank(6));
  g.close();
});

test('a stale pending recovery cannot consume a replaced record or draft after waiting for a lock', async () => {
  const key = 'game-replay:v1:31:lits:17';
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
  h.disk.set('lits:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('lits:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:lits:17';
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
  const store = createReplayStore(storage, 31, 'lits', () => now);
  const key = 'game-replay:v1:31:lits:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:lits:17';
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
    JSON.stringify(record).replace('[[0', '[[-0'),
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
    const other = createReplayStore(() => h.storage, 31, 'lits');
    const key = 'game-replay:v1:31:lits:17';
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
  const key = 'lits:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: blank(6) }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, easy.solution));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:lits:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'lits:v1:31';
  const replay = 'game-replay:v1:31:lits:17';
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
      const newer = createReplayStore(() => h.storage, 31, 'lits');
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
