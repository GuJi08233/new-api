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
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/starbattle/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { StarBattleIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import StarBattleGame from './StarBattleGame';
import {
  analyze,
  generate,
  parseDraft,
  validPuzzle,
  validSession,
  validReplay,
  verify,
} from './engine';
import { useStarBattleStorage } from './useStarBattleStorage';

for (const { seed, puzzle, solution } of golden.boards) {
  test(`level ${puzzle.level}, seed ${seed} reproduces the Go regions and witness`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const n = puzzle.size,
      k = puzzle.stars_per_unit;
    const stats = analyze(puzzle, solution);
    for (const counts of [stats.rows, stats.cols, stats.zones])
      expect(counts).toEqual(Array(n).fill(k));
    expect(stats.count).toBe(n * k);
    expect(stats.conflicts.size).toBe(0);
    const ids = puzzle.regions.flat();
    expect(new Set(ids).size).toBe(n);
    for (const id of new Set(ids))
      expect(ids.filter((v) => v === id).length).toBeGreaterThanOrEqual(2 * k);
  });
}

test('all 664 master layouts yield exactly the Go acceptance sets', () => {
  const layouts = new Set();
  const boards = golden.boards.filter(({ puzzle }) => puzzle.level === 3);
  const matches = Object.fromEntries(boards.map(({ seed }) => [seed, []]));
  for (let seed = 0; seed < 664; seed++) {
    const { puzzle, solution } = generate(3, seed);
    expect(puzzle.size).toBe(9);
    expect(verify(puzzle, solution)).toBe(true);
    layouts.add(solution.flat().join(''));
    for (const fixture of boards) {
      if (verify(fixture.puzzle, solution)) matches[fixture.seed].push(seed);
    }
  }
  expect(layouts.size).toBe(664);
  expect(matches).toEqual(golden.masterMatches);
});

const { puzzle, solution } = golden.boards[0];
const easy = { ...puzzle, session_id: 17 };
const master = { ...golden.boards[8].puzzle, session_id: 18 };
const stars = golden.boards[8].solution;
const blank = Array(81).fill(0);
const board = (...positions) =>
  master.regions.map((row, r) =>
    row.map((_, c) => Number(positions.includes(r * 9 + c))),
  );

test('alternate solutions, exact double quotas and all directions of contact', () => {
  expect(verify(easy, [solution[1], solution[0], ...solution.slice(2)])).toBe(
    true,
  );
  for (const offset of [-10, -9, -8, -1, 1, 8, 9, 10]) {
    const stats = analyze(master, board(40, 40 + offset));
    expect(stats.conflicts).toEqual(new Set([40, 40 + offset]));
    expect(stats.violations).toEqual(new Set(['touch']));
    expect(stats.solved).toBe(false);
  }
  expect(analyze(master, board(8, 9)).conflicts.size).toBe(0);
  expect(analyze(master, board(1, 3)).conflicts.size).toBe(0);
  for (const [rule, positions] of [
    ['row', [0, 2, 5]],
    ['column', [0, 18, 36]],
    ['region', [0, 2, 9]],
  ]) {
    const stats = analyze(master, board(...positions));
    expect(stats.violations.has(rule)).toBe(true);
    expect(stats.conflicts).toEqual(new Set(positions));
  }
  const other = golden.boards[11].solution;
  expect(analyze(master, other).violations).toEqual(new Set(['region']));
  expect(verify(master, other)).toBe(false);
  const stripes = {
    ...master,
    regions: master.regions.map((row, r) => row.map(() => r)),
  };
  expect(verify(stripes, stars)).toBe(true);
  expect(verify(stripes, other)).toBe(true);
});

test('refuses corrupted rules, disconnected regions, trivial regions and leaked session data', () => {
  for (const args of [
    [0, 0],
    [4, 42],
    [1.5, 0],
    [1, 0.1],
    [1, -1],
    [2, 2 ** 32],
  ])
    expect(generate(...args)).toBeNull();
  expect(validSession(master)).toBe(true);
  for (const changes of [
    { level: 1 },
    { size: 7 },
    { stars_per_unit: 1 },
    { session_id: 0 },
    { session_id: '18' },
    { solution: stars },
    { seed: 0 },
    { regions: null },
  ])
    expect(validSession({ ...master, ...changes })).toBe(false);
  const regions = master.regions.map((row, r) => row.map(() => r));
  regions[0].fill(1, 3);
  expect(validPuzzle({ ...master, regions })).toBe(false);
  regions[0].fill(1, 2);
  regions[1].fill(0, 0, 2);
  expect(validPuzzle({ ...master, regions })).toBe(false);
  for (const value of [null, -0, -1, 9, 7.5, '7', 3]) {
    const copy = structuredClone(master.regions);
    copy[0][0] = value;
    expect(validPuzzle({ ...master, regions: copy })).toBe(false);
  }
  for (const grid of [
    [],
    stars.slice(1),
    stars.flat(),
    [stars[0].slice(1), ...stars.slice(1)],
    null,
  ])
    expect(verify(master, grid)).toBe(false);
});

test('untrusted drafts and replay payloads are limited to marks and canonical binary grids', () => {
  const draft = { session_id: 18, marks: blank };
  const replay = { session_id: 18, grid: stars };
  expect(parseDraft(draft)).toEqual(draft);
  expect(validReplay(replay)).toBe(true);
  for (const change of [
    { solution: stars },
    { score: 3 },
    { session_id: 0 },
    { session_id: 1.5 },
    { session_id: '18' },
    { session_id: 2 ** 53 },
  ]) {
    expect(parseDraft({ ...draft, ...change })).toBeNull();
    expect(validReplay({ ...replay, ...change })).toBe(false);
  }
  expect(validReplay({ ...replay, grid: board(0, 1) })).toBe(false);
  expect(parseDraft({ ...draft, marks: blank.slice(1) })).toBeNull();
  for (const value of [null, undefined, {}, '1', -0, 2, 0.5, false]) {
    const grid = structuredClone(stars);
    grid[0][0] = value;
    expect(verify(master, grid)).toBe(false);
    expect(validReplay({ ...replay, grid })).toBe(false);
    expect(
      parseDraft({ ...draft, marks: [value, ...blank.slice(1)] }),
    ).toBeNull();
  }
});

test('the lobby offers one lazy level-based puzzle with a distinct star emblem', () => {
  expect(GAME_ORDER.filter((v) => v === 'starbattle')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('starbattle')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).starbattle).toMatchObject({
    name: 'games.starbattle.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).starbattle).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.starbattle.' + k),
  );
  expect(GAME_PAGES.starbattle.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.starbattle).toBe(StarBattleIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <StarBattleIcon />
        <StarBattleIcon />
      </>,
    );
  });
  const ids = tree.root.findAllByType('linearGradient').map((g) => g.props.id);
  expect(ids.length).toBeGreaterThan(1);
  expect(new Set(ids).size).toBe(ids.length);
  act(() => tree.unmount());
});

function renderGame(props = {}, width = 496) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: {
          'games.starbattle.cell': '{{row}},{{col}} {{mark}}',
          'games.starbattle.row': 'row {{index}} {{value}}/{{target}}',
          'games.starbattle.column': 'column {{index}} {{value}}/{{target}}',
          'games.starbattle.region': 'region {{index}} {{value}}/{{target}}',
        },
      },
    },
  });
  const focus = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <StarBattleGame
          ready
          onStart={async (level) => ({ data: level === 3 ? master : easy })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          focus: () => focus.push(props['data-cell']),
        }),
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.starbattle.' + key) ||
        b.props['aria-label'] === 'games.starbattle.' + key,
    );
  const cells = () =>
    buttons().filter((b) => b.props['data-cell'] !== undefined);
  const cell = (i) => cells().find((b) => b.props['data-cell'] === i);
  return {
    button,
    cells,
    cell,
    focus,
    root: tree.root,
    tap: (i) => act(() => cell(i).props.onClick()),
    press: async (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    key: (key, options = {}) =>
      act(() =>
        cells()
          .find((b) => b.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('cycles marks, right-clicks, pencil, reset, undo and batching preserve every edit', async () => {
  let last;
  const game = renderGame({
    onProgress: (id, marks) => {
      last = { id, marks };
    },
  });
  await game.press('start');
  expect(last).toEqual({ id: 17, marks: Array(36).fill(0) });
  for (const mark of [1, -1, 0]) {
    game.tap(0);
    expect(last.marks[0]).toBe(mark);
  }
  let prevented = false;
  act(() =>
    game.cell(2).props.onContextMenu({
      preventDefault() {
        prevented = true;
      },
    }),
  );
  expect(prevented).toBe(true);
  expect(last.marks[2]).toBe(-1);
  await game.press('pen');
  game.tap(0);
  game.tap(2);
  expect(last.marks.slice(0, 3)).toEqual([-1, 0, 0]);
  await game.press('pen');
  act(() => {
    game.cell(0).props.onClick();
    game.cell(1).props.onClick();
    game.cell(7).props.onClick();
  });
  expect(last.marks.slice(0, 2)).toEqual([0, 1]);
  for (const i of [1, 7]) expect(game.cell(i).props['aria-invalid']).toBe(true);
  expect(game.cell(1).props['aria-label']).toContain('column 2 2/1');
  expect(game.cell(1).props['aria-label']).toContain('region 6 2/1');
  expect(game.button('finish')).toBeUndefined();
  await game.press('reset');
  expect(last.marks.every((v) => v === 0)).toBe(true);
  await game.press('undo');
  expect(last.marks[7]).toBe(1);
  game.key('z');
  expect(last.marks[7]).toBe(0);
  expect(game.cell(1).props['aria-invalid']).toBe(false);
  game.close();
});

for (const [width, columns] of [
  [286, 5],
  [341, 6],
]) {
  test(`narrow board with ${columns} visible columns keeps absolute focus, tools and counters`, async () => {
    let saved;
    const game = renderGame(
      {
        onProgress: (_, marks) => {
          saved = marks;
        },
      },
      width,
    );
    await game.press('hard');
    await game.press('start');
    expect(game.cells()).toHaveLength(9 * columns);
    expect(game.button('left').props.disabled).toBe(true);
    for (let i = 1; i <= 8; i++) {
      game.key('ArrowRight');
      expect(game.focus.at(-1)).toBe(i);
      expect(game.cell(i).props.tabIndex).toBe(0);
    }
    game.key('ArrowDown');
    game.key(' ');
    expect(saved[17]).toBe(1);
    expect(game.cell(17).props['aria-label']).toContain(
      '2,9 games.starbattle.star',
    );
    expect(game.cell(17).props['aria-label']).toContain('row 2 1/2');
    game.key('X');
    expect(saved[17]).toBe(-1);
    game.key('z', { ctrlKey: true });
    expect(saved[17]).toBe(1);
    await game.press('left');
    expect(game.focus.at(-1)).toBe(9 + columns - 1);
    expect(game.cell(17)).toBeUndefined();
    expect(
      game.cells().filter((cell) => cell.props.tabIndex === 0),
    ).toHaveLength(1);
    await game.press('right');
    expect(game.focus.at(-1)).toBe(9 + columns - 1);
    expect(game.cell(17).props['aria-pressed']).toBe(true);
    game.tap(16);
    expect(game.cell(17).props['aria-invalid']).toBe(true);
    game.tap(16);
    expect(game.cell(17).props['aria-invalid']).toBe(false);
    game.close();
  });
}

test('resume requires a public session and discards notes of the wrong size', async () => {
  let marks,
    starts = 0;
  const game = renderGame({
    onStart: async () => {
      starts++;
      return { data: master };
    },
    onResume: async () => ({ data: easy, marks: blank.map(() => 1) }),
    onProgress: (_, saved) => {
      marks = saved;
    },
  });
  await game.press('start');
  expect(starts).toBe(0);
  await game.press('confirm');
  expect(starts).toBe(1);
  expect(game.cells()).toHaveLength(0);
  expect(game.root.findByProps({ role: 'alert' }).children).toContain(
    'games.starbattle.invalid',
  );
  await game.press('resume');
  expect(marks).toEqual(Array(36).fill(0));
  game.close();
});

test('submits only the 18 stars, locks a pending replay and retries exactly once per click', async () => {
  const payloads = [];
  let release;
  const game = renderGame({
    onResume: async () => ({
      data: master,
      marks: stars.flat().map((v) => v || -1),
    }),
    onFinish: async (payload) => {
      payloads.push(payload);
      if (payloads.length === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return { data: { session_id: 18, score: 3, reward: 1 } };
    },
  });
  await game.press('resume');
  expect(payloads).toHaveLength(0);
  const send = game.button('finish').props.onClick;
  let promise;
  act(() => {
    promise = send();
    send();
  });
  expect(payloads).toEqual([{ session_id: 18, grid: stars }]);
  expect(game.cell(0).props.disabled).toBe(true);
  await act(async () => {
    release({ network: true, error: 'offline' });
    await promise;
  });
  game.tap(0);
  expect(game.cell(0).props['aria-pressed']).toBe(true);
  await game.press('retry');
  expect(payloads).toEqual([payloads[0], payloads[0]]);
  expect(game.button('again')).toBeDefined();
  await game.press('again');
  expect(game.button('start')).toBeDefined();
  game.close();
});

test('rapid start, edit and submit cannot send a stale board or reopen a closed page', async () => {
  let release,
    starts = 0,
    sends = 0;
  const game = renderGame({
    onStart: () => {
      starts++;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    onFinish: () => {
      sends++;
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  });
  const start = game.button('start').props.onClick;
  let request;
  act(() => {
    request = start();
    start();
  });
  expect(starts).toBe(1);
  await act(async () => {
    release({ data: easy });
    await request;
  });
  solution.flat().forEach((mark, i) => {
    if (mark) game.tap(i);
  });
  const finish = game.button('finish').props.onClick;
  act(() => {
    game.cell(0).props.onClick();
    finish();
  });
  expect(sends).toBe(0);
  await game.press('undo');
  act(() => {
    request = game.button('finish').props.onClick();
  });
  expect(sends).toBe(1);
  game.close();
  await act(async () => {
    release({ data: { session_id: 17, score: 1 } });
    await request;
  });
  expect(sends).toBe(1);
});

function storageHarness({ initial, locks } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('starbattle:v1:31', initial);
  const events = new EventTarget();
  let hook,
    tree,
    readable = true,
    fail = false;
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
  const config = {
    storage: () => storage,
    events,
    locks,
    read: (key) => {
      if (!readable) return { ok: false, value: null };
      try {
        return { ok: true, value: JSON.parse(storage.getItem(key)) };
      } catch (error) {
        return { ok: false, value: null, error };
      }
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
  function TestDraft() {
    hook = useStarBattleStorage(31, config);
    return null;
  }
  act(() => {
    tree = create(<TestDraft />);
  });
  return {
    disk,
    hook: () => hook,
    blockReads: () => {
      readable = false;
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

test('a menu observes new notes without reloading and unreadable storage is never overwritten', () => {
  const h = storageHarness();
  const key = 'starbattle:v1:31';
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  act(() => h.hook().leave());
  const next = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set(key, next);
  h.sync(key);
  expect(h.hook().revision).toBe(0);
  expect(h.hook().open(18)[0]).toBe(1);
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
  const key = 'starbattle:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set(key, other);
  act(() => old.save(18, [-1, ...blank.slice(1)]));
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().revision).toBe(1);
  expect(h.hook().open(18)[0]).toBe(1);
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
  h.sync('starbattle:v1:10');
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
  store.save({ session_id: 23, grid: stars, score: 3 }, Date.now());
  store.save({ session_id: 24, grid: stars }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:starbattle:24';
  h.disk.delete(key);
  h.sync(key);
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});

test('truncated and structurally invalid drafts recover using only the new board', () => {
  for (const initial of [
    '{"session_id":18,"marks":[',
    JSON.stringify({ session_id: 18, marks: [-2, ...blank.slice(1)] }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('starbattle:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'starbattle:v1:31';
  const locks = {
    request: async (name, callback) => {
      queue.push([name, callback]);
    },
  };
  const h = storageHarness({ locks });
  const latest = [1, ...blank.slice(1)];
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
  const key = 'game-replay:v1:31:starbattle:18';
  const first = { session_id: 18, grid: stars };
  const second = { session_id: 18, grid: golden.boards[11].solution };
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
