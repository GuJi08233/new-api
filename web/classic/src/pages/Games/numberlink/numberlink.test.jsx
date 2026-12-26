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
import golden from '../../../../../../pkg/numberlink/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { NumberlinkIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
} from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import NumberlinkGame from './NumberlinkGame';
import {
  analyze,
  generate,
  initialPaths,
  parseDraft,
  restorePaths,
  validPuzzle,
  validReplay,
  validSession,
  verify,
} from './engine';

for (const { puzzle, seed, solution } of golden.boards) {
  test(`Go parity at level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(analyze(puzzle, solution).solved).toBe(true);
    expect(validReplay({ session_id: 1, paths: solution })).toBe(true);
  });
}
for (const [i, [n, min, max]] of [
  [5, 4, 5],
  [7, 6, 7],
  [9, 7, 9],
].entries()) {
  test(`${n}×${n} generates 2000 nondegenerate full covers`, () => {
    let elapsed = 0;
    const counts = new Set();
    for (let seed = 0; seed < 2000; seed++) {
      const start = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - start;
      expect(puzzle.size).toBe(n);
      expect(solution.length).toBeGreaterThanOrEqual(min);
      expect(solution.length).toBeLessThanOrEqual(max);
      counts.add(solution.length);
      expect(verify(puzzle, solution)).toBe(true);
      for (const path of solution) {
        const [r, c] = path[0],
          [y, x] = path.at(-1);
        expect(path.length).toBeGreaterThanOrEqual(3);
        expect(Math.abs(r - y) + Math.abs(c - x)).toBeGreaterThan(1);
        expect(
          path.some(([row]) => row !== r) && path.some(([, col]) => col !== c),
        ).toBe(true);
      }
    }
    expect(counts.size).toBe(max - min + 1);
    expect(elapsed / 2000).toBeLessThan(0.2);
  });
}
const { puzzle, solution } = generate(2, 0);
const session = { session_id: 18, ...puzzle };
const easy = { session_id: 17, ...golden.boards[0].puzzle };
const blank = { clues: puzzle.clues, paths: initialPaths(puzzle) };
const solved = { clues: puzzle.clues, paths: solution };
const alternate = structuredClone(solution);
alternate[2] = [
  [3, 5],
  [3, 4],
  [4, 4],
  [5, 4],
  [5, 3],
  [4, 3],
  [3, 3],
  [3, 2],
  [4, 2],
  [5, 2],
  [5, 1],
];
const alternativeDraft = { clues: puzzle.clues, paths: alternate };

test('same endpoints, different turns and parallel runs, arbitrary direction and order', () => {
  expect(alternate).not.toEqual(solution);
  expect(verify(puzzle, alternate)).toBe(true);
  const reversed = alternate.map((line) => line.slice().reverse()).reverse();
  expect(verify(puzzle, reversed)).toBe(true);
  expect(validReplay({ session_id: 18, paths: reversed })).toBe(true);
  expect(analyze(puzzle, alternate)).toMatchObject({
    covered: 49,
    connected: solution.length,
    solved: true,
  });
});

test('joining every pair is insufficient when a detour is omitted', () => {
  const gap = structuredClone(golden.boards[0].solution);
  gap[2].splice(5, 2);
  expect(analyze(easy, gap)).toMatchObject({
    connected: 4,
    covered: 23,
    solved: false,
  });
  expect(verify(easy, gap)).toBe(false);
  expect(validReplay({ session_id: 17, paths: gap })).toBe(false);
});

test('reject forks, diagonal full covers, isolated rings and misplaced terminals', () => {
  const { puzzle, solution } = generate(1, 1);
  const [line, ...others] = solution;
  const fork = line.slice();
  fork[3] = fork[1];
  const diagonal = line.slice();
  [diagonal[2], diagonal[3]] = [diagonal[3], diagonal[2]];
  const ring = [...line.slice(1, 5), line[1]];
  for (const paths of [
    [fork, ...others],
    [diagonal, ...others],
    [[line[0], ...line.slice(5)], ...others, ring],
  ]) {
    expect(verify(puzzle, paths)).toBe(false);
    expect(analyze(puzzle, paths)).toBeNull();
  }
  puzzle.clues[2][3] = 0;
  puzzle.clues[1][3] = 1;
  expect(validPuzzle(puzzle)).toBe(true);
  const gap = [line.slice(1), ...others];
  expect(analyze(puzzle, gap)).toMatchObject({
    connected: 4,
    covered: 24,
    solved: false,
  });
  expect(verify(puzzle, gap)).toBe(false);
  expect(verify(puzzle, [line.slice().reverse(), ...others])).toBe(false);
});

test('reject bad clues, noncanonical coordinates, jumps, overlaps, disconnected lines and loops', () => {
  for (const level of [null, '1', 0, 1.1, 4, Infinity])
    expect(generate(level, 0)).toBeNull();
  for (const seed of [-0, -1, 0.5, '1', 0x100000000])
    expect(generate(1, seed)).toBeNull();
  expect(validSession(session)).toBe(true);
  for (const extra of [
    { seed: 1 },
    { solution },
    { session_id: 0 },
    { level: 1 },
    { size: 5 },
    { clues: null },
  ]) {
    expect(validSession({ ...session, ...extra })).toBe(false);
  }
  for (const value of [0, -1, 1, NaN, null, undefined, 5]) {
    const bad = structuredClone(easy);
    bad.clues[0][2] = value;
    expect(validPuzzle(bad)).toBe(false);
  }
  const adjacent = structuredClone(easy);
  adjacent.clues[2][0] = 0;
  adjacent.clues[0][3] = 4;
  expect(validPuzzle(adjacent)).toBe(false);
  for (const point of [
    null,
    {},
    [],
    [3],
    [3, 4, 0],
    [3, 4.1],
    [-1, 4],
    [3, 7],
    [3, '4'],
    [3, -0],
    [3, 5],
    [5, 5],
  ]) {
    const paths = structuredClone(solution);
    paths[2][1] = point;
    expect(verify(puzzle, paths)).toBe(false);
    expect(validReplay({ session_id: 18, paths })).toBe(false);
    expect(
      parseDraft({ session_id: 18, marks: { clues: puzzle.clues, paths } }),
    ).toBeNull();
  }
  const loop = structuredClone(solution);
  loop[2].push(loop[2][0]);
  for (const paths of [
    null,
    [],
    loop,
    solution.slice(1),
    [...solution, solution[1]],
    solution.map(() => solution[0]),
    [null, ...solution.slice(1)],
  ]) {
    expect(verify(puzzle, paths)).toBe(false);
    expect(validReplay({ session_id: 18, paths })).toBe(false);
  }
  const crossed = structuredClone(puzzle);
  const [r, c] = solution[0][0],
    [y, x] = solution[1][0];
  crossed.clues[r][c] = 2;
  crossed.clues[y][x] = 1;
  expect(verify(crossed, solution)).toBe(false);
  expect(restorePaths(crossed, solved)).toEqual(initialPaths(crossed));
  for (const extra of [
    { session_id: 1.5 },
    { session_id: 0 },
    { score: 2 },
    { seed: 0 },
    { solution },
  ]) {
    expect(validReplay({ session_id: 18, paths: solution, ...extra })).toBe(
      false,
    );
    expect(parseDraft({ session_id: 18, marks: solved, ...extra })).toBeNull();
  }
});

test('the lobby offers one lazy level-based puzzle with a distinct paired-line emblem', () => {
  expect(GAME_ORDER.filter((v) => v === 'numberlink')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('numberlink')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).numberlink).toMatchObject({
    name: 'games.numberlink.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).numberlink).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.numberlink.' + k),
  );
  expect(GAME_PAGES.numberlink.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.numberlink).toBe(NumberlinkIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <NumberlinkIcon />
        <NumberlinkIcon />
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
          'games.numberlink.cell': '{{row}},{{col}} {{mark}}',
          'games.numberlink.matched': '{{count}} / {{total}}',
        },
      },
    },
  });
  const focus = [];
  const revealed = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <NumberlinkGame
          ready
          onStart={async (level) => ({ data: level === 2 ? session : easy })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          getBoundingClientRect: () => ({ left: 0, top: 0, width }),
          focus: () => focus.push(props['data-cell']),
          scrollIntoView: () => revealed.push(props['data-cell']),
        }),
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.numberlink.' + key) ||
        b.props['aria-label'] === 'games.numberlink.' + key,
    );
  const cells = () =>
    buttons().filter((b) => b.props['data-cell'] !== undefined);
  const cell = (i) => cells().find((b) => b.props['data-cell'] === i);
  return {
    button,
    cells,
    cell,
    focus,
    revealed,
    root: tree.root,
    tap: (i) => act(() => cell(i).props.onClick({ detail: 0 })),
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

test('tap all lines, redo, undoable reset and double-click clearing keep endpoints fixed', async () => {
  const sent = [];
  const game = renderGame({
    onFinish: async (payload) => {
      sent.push(payload);
      return { error: 'too early' };
    },
  });
  await game.press('start');
  expect(game.cells()).toHaveLength(25);
  expect(game.cell(13).props['aria-label']).toContain(
    'games.numberlink.endpoint',
  );
  const paths = golden.boards[0].solution;
  for (const line of paths) for (const [r, c] of line) game.tap(r * 5 + c);
  expect(
    game.root.findByProps({ className: 'nl-meters' }).findByType('strong')
      .children,
  ).toEqual(['4 / 4']);
  await game.press('finish');
  expect(sent).toEqual([{ session_id: 17, paths }]);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'too early',
  ]);
  act(() => game.cell(13).props.onDoubleClick());
  expect(game.cell(18).props['data-owner']).toBe(0);
  expect(game.cell(13).props['data-owner']).toBe(1);
  expect(game.cell(17).props['data-owner']).toBe(1);
  expect(game.button('finish')).toBeUndefined();
  await game.press('undo');
  expect(game.button('finish')).toBeDefined();
  await game.press('redo');
  await game.press('reset');
  expect(game.button('reset').props.disabled).toBe(true);
  await game.press('undo');
  expect(game.cell(23).props['data-owner']).toBe(2);
  game.tap(17);
  game.tap(18);
  game.tap(13);
  expect(game.button('finish')).toBeDefined();
  expect(game.button('redo').props.disabled).toBe(true);
  game.close();
});

test('keyboard moves without wrapping, enters a line, joins and backtracks', async () => {
  let marks;
  const game = renderGame({
    onProgress: (_, value) => {
      marks = value;
    },
  });
  await game.press('start');
  for (const key of [
    'ArrowLeft',
    'ArrowUp',
    'ArrowRight',
    'ArrowRight',
    'Enter',
    'ArrowLeft',
    'Enter',
    'ArrowLeft',
    'Enter',
    'ArrowDown',
    'Enter',
    'ArrowDown',
    'Enter',
  ])
    game.key(key);
  expect(marks.paths[3]).toEqual(
    golden.boards[0].solution[3].slice().reverse(),
  );
  game.key('Backspace');
  expect(game.focus.at(-1)).toBe(5);
  expect(marks.paths[3]).toEqual([
    [0, 2],
    [0, 1],
    [0, 0],
    [1, 0],
  ]);
  game.key('z', { ctrlKey: true });
  expect(marks.paths[3]).toHaveLength(5);
  game.close();
});

test('Backspace reveals the new tip even across the full width of a narrow board', async () => {
  const { puzzle, solution } = generate(3, 21);
  const game = renderGame(
    {
      onResume: async () => ({
        data: { session_id: 99, ...puzzle },
        marks: { clues: puzzle.clues, paths: solution },
      }),
    },
    266,
  );
  await game.press('resume');
  // The sixth line starts in column nine and ends near the left edge.
  act(() => game.cell(53).props.onFocus());
  game.key('Backspace');
  expect(game.focus.at(-1)).toBe(9);
  expect(game.revealed.at(-1)).toBe(9);
  expect(game.cell(9).props['aria-pressed']).toBe(true);
  game.close();
});

test('captured drag fills skipped cells, backtracks and cuts a crossed line in one undo step', async () => {
  let paths;
  const game = renderGame(
    {
      onProgress: (_, marks) => {
        paths = marks.paths;
      },
    },
    300,
  );
  await game.press('start');
  const board = () => game.root.findByProps({ className: 'nl-board' }).props;
  const begin = (i) =>
    act(() =>
      game.cell(i).props.onPointerDown({
        button: 0,
        pointerId: 7,
        preventDefault() {},
        currentTarget: { setPointerCapture() {} },
      }),
    );
  const move = (i, id = 7) =>
    act(() =>
      board().onPointerMove({
        pointerId: id,
        clientX: (i % 5) * 60 + 30,
        clientY: Math.floor(i / 5) * 60 + 30,
      }),
    );
  const end = () => act(() => board().onPointerUp({ pointerId: 7 }));
  begin(2);
  move(0, 8);
  expect(paths[3]).toEqual([]);
  move(0);
  move(10);
  expect(paths[3]).toEqual(golden.boards[0].solution[3].slice().reverse());
  move(5);
  expect(paths[3]).toHaveLength(4);
  move(10);
  end();
  await game.press('undo');
  expect(paths[3]).toEqual([]);
  await game.press('redo');
  begin(12);
  move(7);
  move(6);
  move(1);
  end();
  expect(paths[3]).toEqual([[0, 2]]);
  expect(paths[2]).toEqual([
    [2, 2],
    [1, 2],
    [1, 1],
    [0, 1],
  ]);
  await game.press('undo');
  expect(paths[2]).toEqual([]);
  expect(paths[3]).toHaveLength(5);
  // Backtracking can erase the cell where this drag started. Keep
  // drawing from the new tip, including a final step on pointer-up.
  begin(5);
  move(0);
  move(1);
  act(() => board().onPointerUp({ pointerId: 7, clientX: 90, clientY: 90 }));
  expect(paths[3]).toEqual([
    [0, 2],
    [0, 1],
    [1, 1],
  ]);
  await game.press('undo');
  begin(1);
  move(6);
  move(11);
  move(12);
  expect(paths[3]).toEqual([
    [0, 2],
    [0, 1],
    [1, 1],
    [2, 1],
  ]);
  act(() => board().onLostPointerCapture({ pointerId: 7 }));
  move(16);
  expect(paths[3]).toHaveLength(4);
  game.close();
});

test('touch double-tap clears just the selected line, a narrow board retains every target', async () => {
  const master = generate(3, 21);
  let marks;
  const game = renderGame(
    {
      onResume: async () => ({
        data: { session_id: 99, ...master.puzzle },
        marks: { clues: master.puzzle.clues, paths: master.solution },
      }),
      onProgress: (_, m) => {
        marks = m;
      },
    },
    300,
  );
  await game.press('resume');
  expect(game.cells()).toHaveLength(81);
  expect(game.button('next')).toBeDefined();
  const [r, c] = master.solution[0][0];
  for (const timeStamp of [10, 170]) {
    const e = {
      timeStamp,
      button: 0,
      pointerType: 'touch',
      pointerId: 5,
      preventDefault() {},
      currentTarget: {},
    };
    act(() => game.cell(r * 9 + c).props.onPointerDown(e));
    act(() =>
      game.root.findByProps({ className: 'nl-board' }).props.onPointerUp(e),
    );
  }
  expect(marks.paths[0]).toEqual([]);
  expect(marks.paths.slice(1)).toEqual(master.solution.slice(1));
  game.close();
});
test('late start and settlement callbacks retire on unmount', async () => {
  for (const starting of [true, false]) {
    let resolve,
      calls = 0;
    const pending = () => {
      calls++;
      return new Promise((done) => {
        resolve = done;
      });
    };
    const game = renderGame(
      starting
        ? { onStart: pending }
        : {
            onResume: async () => ({ data: session, marks: solved }),
            onFinish: pending,
            onLeave: () => {
              throw Error('retired callback');
            },
          },
    );
    if (!starting) await game.press('resume');
    let first;
    act(() => {
      const send = game.button(starting ? 'start' : 'finish').props.onClick;
      first = send();
      send();
    });
    expect(calls).toBe(1);
    game.close();
    await act(async () => {
      resolve(starting ? { data: easy } : { expired: true });
      await first;
    });
  }
});
test('a solved alternative submits only session and paths, suppresses duplicate sends and freezes for retries', async () => {
  const sent = [];
  let release;
  const game = renderGame({
    onResume: async () => ({
      data: session,
      marks: alternativeDraft,
    }),
    onFinish: (payload) => {
      sent.push(payload);
      if (sent.length === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return { data: { session_id: 18, score: 2, reward: 1 } };
    },
  });
  await game.press('start');
  expect(game.button('confirm')).toBeDefined();
  await game.press('cancel');
  await game.press('resume');
  const finish = game.button('finish').props.onClick;
  act(() => {
    const [r, c] = alternate[0][0];
    game.cell(r * 7 + c).props.onDoubleClick();
    finish();
  });
  expect(sent).toEqual([]);
  expect(game.button('finish')).toBeUndefined();
  await game.press('undo');
  let first;
  act(() => {
    const send = game.button('finish').props.onClick;
    first = send();
    send();
  });
  expect(sent).toEqual([{ session_id: 18, paths: alternate }]);
  await act(async () => {
    release({ network: true, error: 'offline' });
    await first;
  });
  expect(game.button('reset').props.disabled).toBe(true);
  expect(game.cell(0).props['aria-disabled']).toBe(true);
  await game.press('retry');
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(game.button('again')).toBeDefined();
  expect(game.button('finish')).toBeUndefined();
  game.close();
});

function storageHarness({ initial, locks, afterWrite, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('numberlink:v1:31', initial);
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
      afterWrite?.(disk, key, value);
    },
    removeItem: (key) => disk.delete(key),
  };
  const config = {
    getUserId,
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
    hook = usePuzzleStorage(
      userId,
      'numberlink',
      parseDraft,
      validReplay,
      config,
    );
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
  const key = 'numberlink:v1:31';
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
  const key = 'numberlink:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() => old.save(18, alternativeDraft));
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
  h.sync('numberlink:v1:10');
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
  store.save({ session_id: 23, paths: solution, score: 3 }, Date.now());
  store.save({ session_id: 24, paths: solution }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:numberlink:24';
  h.disk.delete(key);
  h.sync(key);
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});

test('truncated and structurally invalid drafts recover using only the new board', () => {
  for (const initial of [
    '{"session_id":18,"marks":[',
    '{"session_id":17,"session_id":18,"marks":' + JSON.stringify(blank) + '}',
    JSON.stringify({ session_id: 18, marks: blank }).replace(',0,', ',-0,'),
    JSON.stringify({ session_id: 18, marks: blank }) + ' '.repeat(100000),
    '{"session_id":18,"marks":' +
      '['.repeat(10000) +
      '0' +
      ']'.repeat(10000) +
      '}',
    JSON.stringify({
      session_id: 18,
      marks: { clues: session.clues, paths: [null] },
    }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('numberlink:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'numberlink:v1:31';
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
  const key = 'game-replay:v1:31:numberlink:18';
  const first = { session_id: 18, paths: solution };
  const second = { session_id: 18, paths: alternate };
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
  old.store.current.save({ session_id: 42, paths: solution }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set('numberlink:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('numberlink:v1:31')).toBe(false);
  expect(h.disk.get('numberlink:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:numberlink:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(
    last.beginReplay({ session_id: 18, paths: solution }, false),
  ).toBeNull();
  last.clear(18);
  expect(h.disk.get('numberlink:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:numberlink:';
  const store = h.hook().store.current;
  store.save({ session_id: 18, paths: solution }, Date.now());
  const record = JSON.parse(h.disk.get(prefix + 18));
  const replacement = {
    ...record,
    payload: { session_id: 18, paths: alternate },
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
        payload: { session_id: id, paths: solution },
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
    .beginReplay({ session_id: 18, paths: solution }, false);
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
  for (const key of ['numberlink:v1:31', 'game-replay:v1:31:numberlink:18']) {
    expect(readGameStorage(key, 4096, storage).ok).toBe(false);
  }
  expect(readGameStorage('user', 4096, storage).ok).toBe(true);
});

test('a Web Lock protects both replay creation and delayed receipt cleanup', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) =>
        new Promise((resolve) => queue.push(() => resolve(run()))),
    },
  });
  const key = 'game-replay:v1:31:numberlink:18';
  const create = h
    .hook()
    .beginReplay({ session_id: 18, paths: solution }, false);
  expect(h.disk.has(key)).toBe(false);
  await act(async () => queue.shift()());
  const resolve = await create;
  const done = resolve();
  const newer = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: { session_id: 18, paths: alternate },
  });
  h.disk.set(key, newer);
  await act(async () => queue.shift()());
  expect(await done).toBe(false);
  expect(h.disk.get(key)).toBe(newer);
  expect(h.hook().pending[0].payload.paths).toEqual(alternate);
  h.close();
});

test('read denial never authorizes overwriting or deleting another replay', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:numberlink:18';
  const other = 'unreadable';
  h.disk.set(key, other);
  h.blockReads();
  let resolve;
  act(() => {
    resolve = h.hook().beginReplay({ session_id: 18, paths: solution }, false);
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
  const key = 'game-replay:v1:31:numberlink:18';
  const payload = { session_id: 18, paths: solution };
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
  h.sync('game-replay:v1:31:numberlink:22');
  const resolve = h.hook().beginReplay(payload, true);
  act(() => {
    expect(resolve()).toBe(true);
    h.hook().refresh();
  });
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('noncanonical replay JSON cannot replace a valid pending paths', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:numberlink:18';
  const payload = { session_id: 18, paths: solution };
  h.hook().store.current.save(payload, Date.now());
  const raw = h.disk.get(key);
  for (const tampered of [
    raw.replace('"paths":', '"paths":null,"paths":'),
    raw.replace('[0,', '[0e0,'),
  ]) {
    expect(tampered).not.toBe(raw);
    h.disk.set(key, tampered);
    h.sync(key);
    expect(h.hook().pending).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  h.close();
});

test('a write followed immediately by a different tab’s write cannot claim its bytes', () => {
  const key = 'game-replay:v1:31:numberlink:18';
  const payload = { session_id: 18, paths: solution };
  const other = { session_id: 18, paths: alternate };
  const h = storageHarness({
    afterWrite: (disk, k, value) => {
      if (k === key)
        disk.set(k, JSON.stringify({ ...JSON.parse(value), payload: other }));
    },
  });
  const resolve = h.hook().beginReplay(payload, false);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(JSON.parse(h.disk.get(key)).payload).toEqual(other);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([other]);
  h.close();
});

test('a first send or memory-only retry never claims an identical answer saved by another tab', () => {
  const key = 'game-replay:v1:31:numberlink:18';
  const payload = { session_id: 18, paths: solution };
  for (const retry of [false, true]) {
    const h = storageHarness();
    h.hook().open(18);
    if (retry) {
      h.fillQuota();
      act(() => {
        h.hook().beginReplay(payload, false);
      });
    }
    const other = createReplayStore(
      () => ({ setItem: (key, value) => h.disk.set(key, value) }),
      31,
      'numberlink',
    );
    expect(other.save(payload, Date.now() - 1000).ok).toBe(true);
    const raw = h.disk.get(key);
    act(() => {
      expect(h.hook().beginReplay(payload, retry)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(raw);
    expect(h.hook().pending).toEqual([JSON.parse(raw)]);
    h.close();
  }
});

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:numberlink:18';
  const payload = { session_id: 18, paths: solution };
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

test('a pending receipt clears only the draft present at submission, even on the menu', () => {
  const initial = JSON.stringify({ session_id: 18, marks: blank });
  const key = 'numberlink:v1:31';
  const h = storageHarness({ initial });
  const payload = { session_id: 18, paths: solution };
  h.hook().store.current.save(payload, Date.now());
  act(() => {
    h.hook().refresh();
  });
  const resolve = h.hook().beginReplay(payload, true);
  const newer = JSON.stringify({
    session_id: 18,
    marks: alternativeDraft,
  });
  h.disk.set(key, newer);
  h.sync(key);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.get(key)).toBe(newer);
  expect(h.disk.has('game-replay:v1:31:numberlink:18')).toBe(false);
  h.hook().open(18);
  const accepted = h
    .hook()
    .beginReplay({ session_id: 18, paths: alternate }, false);
  act(() => {
    expect(accepted({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('a replaced or expired session cannot stay editable after the server refuses settlement', async () => {
  let left = 0;
  const game = renderGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async () => ({ expired: true }),
    onLeave: () => left++,
  });
  await game.press('resume');
  await game.press('finish');
  expect(left).toBe(1);
  expect(game.cells()).toHaveLength(0);
  expect(game.button('start')).toBeDefined();
  game.close();
});

test('a manual retry cannot erase a replacement or recreate a replay resolved in another tab', () => {
  const key = 'game-replay:v1:31:numberlink:18';
  const payload = { session_id: 18, paths: solution };
  for (const deleted of [false, true]) {
    const h = storageHarness();
    h.hook().open(18);
    h.hook().beginReplay(payload, false);
    const record = JSON.parse(h.disk.get(key));
    const newer = JSON.stringify({
      ...record,
      startedAt: record.startedAt - 1,
      expiresAt: record.expiresAt - 1,
    });
    if (deleted) h.disk.delete(key);
    else h.disk.set(key, newer);
    act(() => {
      expect(h.hook().beginReplay(payload, true)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(deleted ? undefined : newer);
    h.close();
  }
});

test('lobby and in-memory retries exclude oversized records and impossible save times', () => {
  const disk = new Map();
  const storage = () => ({
    length: disk.size,
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, value) => disk.set(k, value),
    key: (i) => [...disk.keys()][i],
    removeItem: (k) => disk.delete(k),
  });
  const now = () => 9000;
  const store = createReplayStore(storage, 31, 'numberlink', now);
  expect(store.save({ session_id: 1, paths: solution }, 8900).ok).toBe(true);
  expect(store.save({ session_id: 2, paths: solution }, 9001, true).ok).toBe(
    false,
  );
  expect(
    store.save({ session_id: 3, paths: Array(10000).fill(1) }, 9000, true).ok,
  ).toBe(false);
  expect(store.list().value.map((r) => r.sessionId)).toEqual([1]);
  const prefix = 'game-replay:v1:31:numberlink:';
  const record = JSON.parse(disk.get(prefix + 1));
  for (const [id, savedAt] of [
    [2, 8899],
    [3, 9001],
    [4, '9000'],
    [5, { valueOf: null }],
  ]) {
    disk.set(
      prefix + id,
      JSON.stringify({
        ...record,
        savedAt,
        sessionId: id,
        payload: { session_id: id, paths: solution },
      }),
    );
  }
  disk.set(prefix + 6, '['.repeat(100000));
  disk.set('game-replay:v1:32:numberlink:1', 'untouched');
  expect(listUserPendingReplays(storage, 31, now)).toEqual({
    ok: true,
    value: [record],
  });
  expect([...disk.keys()]).toEqual([
    prefix + 1,
    'game-replay:v1:32:numberlink:1',
  ]);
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
      .beginReplay({ session_id: 18, paths: solution }, false);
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
