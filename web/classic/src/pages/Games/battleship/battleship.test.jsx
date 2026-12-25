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
import golden from '../../../../../../pkg/battleship/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { BattleshipIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import BattleshipGame from './BattleshipGame';
import {
  analyze,
  fillWater,
  generate,
  parseDraft,
  initialMarks,
  restoreMarks,
  validPuzzle,
  validSession,
  validReplay,
  verify,
} from './engine';
import { readGameStorage } from '../common/gameStorage';
import { useBattleshipStorage } from './useBattleshipStorage';

for (const { seed, puzzle, solution } of golden.boards) {
  test(`level ${puzzle.level}, seed ${seed} reproduces Go ship placement and public clues`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const stats = analyze(puzzle, solution);
    expect(stats.rows).toEqual(puzzle.row_clues);
    expect(stats.cols).toEqual(puzzle.col_clues);
    expect(stats.deployed).toEqual(
      puzzle.level === 1 ? [0, 3, 2, 1, 0] : [0, 4, 3, 2, 1],
    );
    expect(stats.count).toBe(puzzle.level === 1 ? 10 : 20);
    const initial = initialMarks(puzzle);
    const partial = solution.map((row, r) =>
      row.map((_, c) => Number(initial[r * puzzle.size + c] === 1)),
    );
    const start = analyze(puzzle, partial, initial);
    expect(start.violations.size).toBe(0);
    expect(start.solved).toBe(false);
    const filled = fillWater(puzzle, initial, start);
    const hull = solution.flat();
    expect(
      filled.filter((v, i) => !v && !hull[i]).length,
    ).toBeGreaterThanOrEqual(2);
    for (const { row, col, type } of puzzle.hints) {
      expect(stats.shapes[row * puzzle.size + col]).toBe(type);
    }
  });
}

const { puzzle, solution } = golden.boards[0];
const easy = { ...puzzle, session_id: 17 };
const master = { ...golden.boards[12].puzzle, session_id: 18 };
const ships = golden.boards[12].solution;
const blank = Array(100).fill(0);
const board = (...positions) =>
  ships.map((row, r) =>
    row.map((_, c) => Number(positions.includes(r * 10 + c))),
  );

test('an alternate solution must match even the orientation of a fixed hull', () => {
  const second = structuredClone(ships);
  second[1][9] = second[5][2] = 0;
  second[1][2] = second[5][9] = 1;
  expect(verify(master, second)).toBe(true);
  expect(validReplay({ session_id: 18, grid: second })).toBe(true);
  for (const type of [
    'sub',
    'north',
    'south',
    'east',
    'west',
    'mid',
    'water',
  ]) {
    const hints = [...master.hints, { row: 2, col: 9, type }];
    expect(verify({ ...master, hints }, second)).toBe(type === 'north');
    expect(verify({ ...master, hints }, ships)).toBe(type === 'mid');
  }
  // These positions span all seven shapes on the alternate fleet.
  const cells = {
    water: 0,
    sub: 12,
    north: 29,
    mid: 39,
    south: 59,
    west: 66,
    east: 67,
  };
  for (const [shape, index] of Object.entries(cells)) {
    for (const type of Object.keys(cells)) {
      const hint = { row: Math.floor(index / 10), col: index % 10, type };
      expect(
        verify({ ...master, hints: [...master.hints, hint] }, second),
      ).toBe(shape === type);
    }
  }
  const cols = [...master.col_clues];
  cols[0]--;
  cols[1]++;
  expect(verify({ ...master, col_clues: cols }, ships)).toBe(false);
  expect(
    verify({ ...master, row_clues: [...master.row_clues].reverse() }, ships),
  ).toBe(false);
});

test('diagonals, bends, junctions, overlong ships and wrong fleet cannot pass', () => {
  const p = { ...master, hints: [] };
  for (const offset of [-11, -9, 9, 11]) {
    const stats = analyze(p, board(44, 44 + offset));
    expect(stats.conflicts).toEqual(new Set([44, 44 + offset]));
    expect(stats.violations.has('touch')).toBe(true);
  }
  for (const group of [
    [0, 1, 11],
    [0, 1, 2, 11],
    [0, 1, 2, 10, 11, 12],
  ]) {
    expect(analyze(p, board(...group)).violations.has('touch')).toBe(true);
  }
  for (const group of [
    [0, 1, 2, 3, 4],
    [0, 10, 20, 30, 40],
  ]) {
    const stats = analyze(p, board(...group));
    expect(stats.conflicts).toEqual(new Set(group));
    expect(stats.violations.has('long')).toBe(true);
  }
  const wrong = [
    '111010',
    '000000',
    '111010',
    '000000',
    '110000',
    '000000',
  ].map((s) => [...s].map(Number));
  const wrongFleet = analyze(
    {
      ...easy,
      row_clues: [4, 0, 4, 0, 2, 0],
      col_clues: [3, 3, 2, 0, 2, 0],
      hints: [],
    },
    wrong,
  );
  expect(wrongFleet.violations).toEqual(new Set(['fleet']));
  expect(wrongFleet.solved).toBe(false);
  expect(validReplay({ session_id: 17, grid: wrong })).toBe(false);
});

test('public sessions, clues and local drafts are checked before resuming', () => {
  expect(validSession(master)).toBe(true);
  expect(validSession({ ...master, hints: [] })).toBe(false);
  for (const prop of ['seed', 'solution', 'detail', 'started_at_ns'])
    expect(validSession({ ...master, [prop]: 0 })).toBe(false);
  for (const change of [
    { level: 0 },
    { size: 8 },
    { fleet: [...master.fleet, 1] },
    { row_clues: [0] },
    { col_clues: master.col_clues.map(() => 0) },
    { hints: null },
    { hints: [...master.hints, master.hints[0]] },
    ...[
      { row: -0 },
      { row: 10 },
      { col: 1.5 },
      { type: 'hull' },
      { type: 'water', solution: ships },
    ].map((h) => ({ hints: [{ ...master.hints[0], ...h }] })),
  ])
    expect(validPuzzle({ ...master, ...change })).toBe(false);
  const good = initialMarks(master);
  good[0] = 1;
  expect(restoreMarks(master, good)).toEqual(good);
  for (const h of master.hints) {
    const changed = [...good];
    changed[h.row * master.size + h.col] = 0;
    expect(restoreMarks(master, changed)).toEqual(initialMarks(master));
  }
});
test('untrusted drafts and replay payloads are limited to marks and canonical binary grids', () => {
  const draft = { session_id: 18, marks: blank };
  const replay = { session_id: 18, grid: ships };
  expect(parseDraft(draft)).toEqual(draft);
  expect(validReplay(replay)).toBe(true);
  for (const change of [
    { solution: ships },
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
    const grid = structuredClone(ships);
    grid[0][0] = value;
    expect(verify(master, grid)).toBe(false);
    expect(validReplay({ ...replay, grid })).toBe(false);
    expect(
      parseDraft({ ...draft, marks: [value, ...blank.slice(1)] }),
    ).toBeNull();
  }
});

test('the lobby offers one lazy level-based puzzle with a distinct radar emblem', () => {
  expect(GAME_ORDER.filter((v) => v === 'battleship')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('battleship')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).battleship).toMatchObject({
    name: 'games.battleship.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).battleship).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.battleship.' + k),
  );
  expect(GAME_PAGES.battleship.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.battleship).toBe(BattleshipIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <BattleshipIcon />
        <BattleshipIcon />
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
          'games.battleship.cell': '{{row}},{{col}} {{mark}}',
          'games.battleship.row': 'row {{index}} {{value}}/{{target}}',
          'games.battleship.column': 'column {{index}} {{value}}/{{target}}',
        },
      },
    },
  });
  const focus = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <BattleshipGame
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
        b.children.includes('games.battleship.' + key) ||
        b.props['aria-label'] === 'games.battleship.' + key,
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

test('locked cells survive every input, bulk fill, reset and undo', async () => {
  let last;
  const game = renderGame({
    onProgress: (id, marks) => {
      last = { id, marks };
    },
  });
  await game.press('start');
  const base = initialMarks(easy);
  expect(last).toEqual({ id: 17, marks: base });
  for (const { row, col, type } of easy.hints) {
    const i = row * 6 + col;
    expect(game.cell(i).props['data-type']).toBe(type);
    expect(game.cell(i).props['aria-disabled']).toBe(true);
    game.tap(i);
    game.key(' ');
    act(() => game.cell(i).props.onContextMenu({ preventDefault() {} }));
    expect(last.marks).toEqual(base);
  }
  expect(game.button('undo').props.disabled).toBe(true);
  for (const mark of [1, -1, 0]) {
    game.tap(0);
    expect(last.marks[0]).toBe(mark);
  }
  let prevented = false;
  act(() =>
    game.cell(1).props.onContextMenu({
      preventDefault() {
        prevented = true;
      },
    }),
  );
  expect(prevented).toBe(true);
  expect(last.marks[1]).toBe(-1);
  await game.press('fill');
  expect(last.marks.slice(0, 6)).toEqual(Array(6).fill(-1));
  expect([3, 9, 15, 21, 27, 33].map((i) => last.marks[i])).toEqual(
    Array(6).fill(-1),
  );
  const filled = last.marks;
  await game.press('reset');
  expect(last.marks).toEqual(base);
  await game.press('undo');
  expect(last.marks).toEqual(filled);
  game.key('z', { ctrlKey: true });
  expect(last.marks[0]).toBe(0);
  expect(last.marks[1]).toBe(-1);
  game.close();
});

test('hull, counters, progress and conflict frames update in the same edit', async () => {
  const game = renderGame();
  await game.press('start');
  game.tap(6);
  expect(game.cell(6).props['data-type']).toBe('sub');
  game.tap(12);
  expect(game.cell(6).props['data-type']).toBe('north');
  expect(game.cell(12).props['data-type']).toBe('south');
  game.tap(18);
  expect(game.cell(12).props['data-type']).toBe('mid');
  expect(game.root.findAllByType('progress').map((b) => b.props.value)).toEqual(
    [1, 0, 2],
  );
  expect(game.cell(18).props['aria-label']).toContain('column 1 3/3');
  game.tap(0);
  for (const i of [0, 6, 12, 18])
    expect(game.cell(i).props['aria-invalid']).toBe(true);
  expect(
    game.root.findAllByProps({ className: 'bs-counter is-over' }).length,
  ).toBeGreaterThan(0);
  expect(game.button('finish')).toBeUndefined();
  await game.press('undo');
  game.tap(1);
  for (const i of [1, 6]) expect(game.cell(i).props['aria-invalid']).toBe(true);
  game.close();
});

for (const [width, columns] of [
  [286, 5],
  [341, 6],
]) {
  for (const level of [2, 3]) {
    test(`level ${level} across ${columns} visible columns uses absolute coordinates and full-board clues`, async () => {
      const data = { ...generate(level, 0).puzzle, session_id: 20 };
      const n = data.size;
      let saved;
      const game = renderGame(
        {
          onStart: async () => ({ data }),
          onProgress: (_, marks) => {
            saved = marks;
          },
        },
        width,
      );
      await game.press(level === 2 ? 'medium' : 'hard');
      await game.press('start');
      expect(game.cells()).toHaveLength(n * columns);
      for (let i = 1; i < n; i++) {
        game.key('ArrowRight');
        expect(game.focus.at(-1)).toBe(i);
        expect(game.cell(i).props.tabIndex).toBe(0);
      }
      game.key('ArrowDown');
      const target = n * 2 - 1;
      game.key(' ');
      expect(saved[target]).toBe(1);
      expect(game.cell(target).props['aria-label']).toContain(
        '2,' + n + ' games.battleship.sub',
      );
      game.key('X');
      expect(saved[target]).toBe(-1);
      game.key('z');
      expect(saved[target]).toBe(1);
      await game.press('left');
      expect(game.focus.at(-1)).toBe(n + columns - 1);
      expect(game.cell(target)).toBeUndefined();
      expect(game.cells().filter((b) => b.props.tabIndex === 0)).toHaveLength(
        1,
      );
      const shown = game.cell(n).props['aria-label'];
      expect(shown).toContain(
        'row 2 ' + (level === 2 ? 1 : 2) + '/' + data.row_clues[1],
      );
      await game.press('right');
      expect(game.cell(target).props['aria-pressed']).toBe(true);
      game.close();
    });
  }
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
    'games.battleship.invalid',
  );
  await game.press('resume');
  expect(marks).toEqual(initialMarks(easy));
  game.close();
});

test('submits only the binary fleet, locks a pending replay and retries exactly once per click', async () => {
  const payloads = [];
  let release;
  const game = renderGame({
    onResume: async () => ({
      data: master,
      marks: ships.flat().map((v) => v || -1),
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
  expect(payloads).toEqual([{ session_id: 18, grid: ships }]);
  expect(game.cell(0).props.disabled).toBe(true);
  await act(async () => {
    release({ network: true, error: 'offline' });
    await promise;
  });
  game.tap(0);
  expect(game.cell(0).props['aria-pressed']).toBe(false);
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
  if (initial !== undefined) disk.set('battleship:v1:31', initial);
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
    hook = useBattleshipStorage(userId, config);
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

test('a menu observes new notes without reloading and unreadable storage is never overwritten', () => {
  const h = storageHarness();
  const key = 'battleship:v1:31';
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
  const key = 'battleship:v1:31';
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
  h.sync('battleship:v1:10');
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
  store.save({ session_id: 23, grid: ships, score: 3 }, Date.now());
  store.save({ session_id: 24, grid: ships }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:battleship:24';
  h.disk.delete(key);
  h.sync(key);
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});

test('truncated and structurally invalid drafts recover using only the new board', () => {
  for (const initial of [
    '{"session_id":18,"marks":[',
    JSON.stringify({ session_id: 18, marks: blank }) + ' '.repeat(100000),
    '{"session_id":18,"marks":' +
      '['.repeat(10000) +
      '0' +
      ']'.repeat(10000) +
      '}',
    JSON.stringify({ session_id: 18, marks: [-2, ...blank.slice(1)] }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('battleship:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'battleship:v1:31';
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
  const key = 'game-replay:v1:31:battleship:18';
  const first = { session_id: 18, grid: ships };
  const second = { session_id: 18, grid: golden.boards[13].solution };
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
  old.store.current.save({ session_id: 42, grid: ships }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set('battleship:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)[0]).toBe(1);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('battleship:v1:31')).toBe(false);
  expect(h.disk.get('battleship:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:battleship:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, grid: ships }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('battleship:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:battleship:';
  const store = h.hook().store.current;
  store.save({ session_id: 18, grid: ships }, Date.now());
  const record = JSON.parse(h.disk.get(prefix + 18));
  const replacement = {
    ...record,
    payload: { session_id: 18, grid: golden.boards[13].solution },
  };
  h.disk.set(prefix + 18, JSON.stringify(replacement));
  h.sync(prefix + 18);
  expect(h.hook().pending).toEqual([replacement]);
  for (const [id, override] of [
    [19, { savedAt: { toString: null, valueOf: null } }],
    [20, { extra: 'x'.repeat(100000) }],
    [21, { startedAt: 1e100, expiresAt: 1e100 }],
    [22, { sessionId: 18 }],
  ]) {
    h.disk.set(
      prefix + id,
      JSON.stringify({
        ...record,
        sessionId: id,
        payload: { session_id: id, grid: ships },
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

test('a Web Lock protects both replay creation and delayed receipt cleanup', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) =>
        new Promise((resolve) => queue.push(() => resolve(run()))),
    },
  });
  const key = 'game-replay:v1:31:battleship:18';
  const create = h.hook().beginReplay({ session_id: 18, grid: ships }, false);
  expect(h.disk.has(key)).toBe(false);
  await act(async () => queue.shift()());
  const resolve = await create;
  const done = resolve();
  const newer = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: { session_id: 18, grid: golden.boards[13].solution },
  });
  h.disk.set(key, newer);
  await act(async () => queue.shift()());
  expect(await done).toBe(false);
  expect(h.disk.get(key)).toBe(newer);
  expect(h.hook().pending[0].payload.grid).toEqual(golden.boards[13].solution);
  h.close();
});

test('read denial never authorizes overwriting or deleting another replay', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:battleship:18';
  const other = 'unreadable';
  h.disk.set(key, other);
  h.blockReads();
  let resolve;
  act(() => {
    resolve = h.hook().beginReplay({ session_id: 18, grid: ships }, false);
  });
  expect(h.disk.get(key)).toBe(other);
  act(() => {
    expect(resolve()).toBe(true);
  });
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().warning).toBe(true);
  h.close();
});

test('a cleared replay stays cleared while an unsaved submission can be recovered from memory', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:battleship:18';
  const payload = { session_id: 18, grid: ships };
  h.hook().beginReplay(payload, false);
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  h.disk.delete(key);
  act(() => {
    expect(h.hook().beginReplay(payload, true)).toBeNull();
  });
  expect(h.hook().pending).toEqual([]);
  h.fillQuota();
  act(() => {
    h.hook().beginReplay(payload, false);
    h.hook().refresh();
  });
  expect(h.disk.has(key)).toBe(false);
  expect(h.hook().pending).toHaveLength(1);
  h.sync('game-replay:v1:31:battleship:22');
  const resolve = h.hook().beginReplay(payload, true);
  act(() => {
    expect(resolve()).toBe(true);
    h.hook().refresh();
  });
  expect(h.hook().pending).toEqual([]);
  h.close();
});
