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
import golden from '../../../../../../pkg/heyawake/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { HeyawakeIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
} from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import HeyawakeGame from './HeyawakeGame';
import {
  analyze,
  generate,
  initialMarks,
  parseDraft,
  restoreMarks,
  validPuzzle,
  validReplay,
  validSession,
  verify,
} from './engine';

for (const { puzzle, seed, solution } of golden.boards) {
  test(`Go parity at level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const checked = analyze(
      puzzle,
      solution.flat().map((v) => v || 2),
    );
    expect(checked.solved).toBe(true);
    expect(checked.grid).toEqual(solution);
  });
}
for (const [i, n] of [6, 8, 10].entries()) {
  test(`${n}×${n} generates 2000 valid nondegenerate puzzles`, () => {
    let elapsed = 0;
    for (let seed = 0; seed < 2000; seed++) {
      const start = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - start;
      expect(puzzle.size).toBe(n);
      expect(puzzle.rooms.length).toBeGreaterThan(1);
      expect(puzzle.rooms.some((r) => r.clue === -1)).toBe(true);
      expect(puzzle.rooms.some((r) => r.clue > 0)).toBe(true);
      expect(solution.flat().includes(1)).toBe(true);
      expect(verify(puzzle, solution)).toBe(true);
    }
    expect(elapsed / 2000).toBeLessThan(0.5);
  });
}
const { puzzle, solution } = generate(3, 21);
const master = { session_id: 18, ...puzzle };
const easy = { session_id: 17, ...golden.boards[0].puzzle };
const blank = initialMarks(master);
const alternate = structuredClone(solution);
alternate[3][0] = 0;

test('an unnumbered room admits different legal black counts', () => {
  expect(alternate).not.toEqual(solution);
  expect(verify(puzzle, alternate)).toBe(true);
  expect(validReplay({ session_id: 18, grid: alternate })).toBe(true);
});

const halves = {
  level: 1,
  size: 6,
  rooms: [
    { row: 0, col: 0, width: 3, height: 6, clue: 2 },
    { row: 0, col: 3, width: 3, height: 6, clue: 0 },
  ],
};
test('side contact, isolated whites, exact counts and zero clues are independent', () => {
  const marks = initialMarks(halves);
  marks[7] = 1;
  expect(analyze(halves, marks).solved).toBe(false);
  marks[14] = 1;
  expect(analyze(halves, marks).solved).toBe(true);
  marks[35] = 1;
  expect(analyze(halves, marks).over).toEqual(new Set([1]));
  marks[35] = 0;
  for (const other of [8, 13]) {
    marks[14] = 0;
    marks[other] = 1;
    const result = analyze(halves, marks);
    expect(result.solved).toBe(false);
    expect(result.adjacent).toEqual(new Set([7, other]));
    marks[other] = 0;
  }
  marks[7] = 0;
  marks[1] = marks[6] = 1;
  const island = analyze(halves, marks);
  expect(island.islands).toEqual(new Set([0]));
  expect(island.solved).toBe(false);
});

test('the second border is forbidden on both axes until black splits the white run', () => {
  const rooms = [0, 2, 4].map((col) => ({
    row: 0,
    col,
    width: 2,
    height: 1,
    clue: -1,
  }));
  rooms.push({ row: 1, col: 0, height: 5, width: 6, clue: -1 });
  for (const vertical of [false, true]) {
    const p = {
      level: 1,
      size: 6,
      rooms: vertical
        ? rooms.map((r) => ({
            row: r.col,
            col: r.row,
            width: r.height,
            height: r.width,
            clue: r.clue,
          }))
        : rooms,
    };
    const step = vertical ? 6 : 1;
    const marks = initialMarks(p);
    marks[35] = 1;
    marks[step * 2] = 2;
    const result = analyze(p, marks);
    expect(result.solved).toBe(false);
    expect(vertical ? result.vertical : result.horizontal).toEqual(
      new Set([0, 1, 2, 3, 4, 5].map((k) => k * step)),
    );
    for (let k = 0; k < 6; k++) {
      marks[k * step] = 1;
      expect(analyze(p, marks).solved).toBe(k > 0 && k < 5);
      marks[k * step] = 0;
    }
  }
});

test('reject invalid geometry, levels, malformed answers, drafts and receipts', () => {
  for (const level of [0, 4, -1, '1', 1.5])
    expect(generate(level, 0)).toBeNull();
  for (const seed of [-1, -0, 2 ** 32, Infinity, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(validSession(master)).toBe(true);
  for (const bad of [
    { session_id: 0 },
    { size: 8 },
    { level: 1 },
    { rooms: [] },
    { solution },
    { detail: {} },
    { seed: 0 },
  ]) {
    expect(validSession({ ...master, ...bad })).toBe(false);
  }
  for (const bad of [
    { row: -1 },
    { col: 6 },
    { width: 2 },
    { height: 0 },
    { clue: -2 },
    { clue: 10 },
    { clue: null },
    { clue: 1.5 },
    { clue: -0 },
    { seed: 2 },
  ]) {
    expect(
      validPuzzle({
        ...halves,
        rooms: [{ ...halves.rooms[0], ...bad }, halves.rooms[1]],
      }),
    ).toBe(false);
  }
  expect(
    validPuzzle({ ...halves, rooms: [...halves.rooms, halves.rooms[0]] }),
  ).toBe(false);
  expect(
    validPuzzle({
      ...halves,
      rooms: [{ row: 0, col: 0, height: 6, width: 6, clue: 2 }],
    }),
  ).toBe(false);
  for (const grid of [
    [],
    null,
    solution.flat(),
    solution.slice(1),
    [solution[0].slice(1), ...solution.slice(1)],
    ...[-1, -0, 2, 0.5, true, null, '0', '.', undefined].map((v) => [
      [v, ...solution[0].slice(1)],
      ...solution.slice(1),
    ]),
  ]) {
    expect(verify(master, grid)).toBe(false);
    expect(validReplay({ session_id: 18, grid })).toBe(false);
  }
  const draft = { session_id: 18, marks: solution.flat() };
  expect(parseDraft(draft)).toEqual(draft);
  for (const marks of [
    null,
    new Array(100),
    blank.slice(1),
    [3, ...blank.slice(1)],
    [-0, ...blank.slice(1)],
  ])
    expect(parseDraft({ ...draft, marks })).toBeNull();
  expect(restoreMarks(easy, draft.marks)).toEqual(initialMarks(easy));
  expect(
    validReplay({
      session_id: 18,
      grid: solution.map((row) => row.map(() => 0)),
    }),
  ).toBe(false);
  for (const extra of [
    { session_id: 0 },
    { score: 3 },
    { solution },
    { reward: 1 },
    { seed: 21 },
  ]) {
    expect(validReplay({ session_id: 18, grid: solution, ...extra })).toBe(
      false,
    );
    expect(parseDraft({ ...draft, ...extra })).toBeNull();
  }
});
test('the lobby offers one lazy level-based puzzle with a distinct floor plan emblem', () => {
  expect(GAME_ORDER.filter((v) => v === 'heyawake')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('heyawake')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).heyawake).toMatchObject({
    name: 'games.heyawake.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).heyawake).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.heyawake.' + k),
  );
  expect(GAME_PAGES.heyawake.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.heyawake).toBe(HeyawakeIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <HeyawakeIcon />
        <HeyawakeIcon />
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
          'games.heyawake.cell': '{{row}},{{col}} {{mark}}',
          'games.heyawake.count': '{{black}} of {{clue}}',
        },
      },
    },
  });
  const focus = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <HeyawakeGame
          ready
          onStart={async (level) => ({ data: level === 3 ? master : easy })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          getBoundingClientRect: () => ({ left: 0, top: 0, width }),
          focus: () => focus.push(props['data-cell']),
        }),
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.heyawake.' + key) ||
        b.props['aria-label'] === 'games.heyawake.' + key,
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

test('tap, right click, keys, redo branching and undoable reset', async () => {
  const game = renderGame();
  await game.press('start');
  const mark = (i) => game.cell(i).props['data-mark'];
  expect(game.cells()).toHaveLength(36);
  for (const value of [1, 2, 0]) {
    game.tap(0);
    expect(mark(0)).toBe(value);
  }
  const right = () =>
    act(() =>
      game.cell(2).props.onContextMenu({
        preventDefault() {},
        currentTarget: { focus() {} },
      }),
    );
  right();
  expect(mark(2)).toBe(2);
  right();
  expect(mark(2)).toBe(0);
  game.key('ArrowRight');
  game.key('ArrowDown');
  expect(game.focus.at(-1)).toBe(7);
  game.key(' ');
  expect(mark(7)).toBe(1);
  game.key('X');
  expect(mark(7)).toBe(2);
  game.key('0');
  expect(mark(7)).toBe(0);
  await game.press('undo');
  expect(mark(7)).toBe(2);
  await game.press('redo');
  expect(mark(7)).toBe(0);
  game.key('z', { ctrlKey: true });
  game.tap(4);
  expect(game.button('redo').props.disabled).toBe(true);
  await game.press('reset');
  expect(game.cells().every((c) => c.props['data-mark'] === 0)).toBe(true);
  await game.press('undo');
  expect(mark(7)).toBe(2);
  expect(mark(4)).toBe(1);
  game.close();
});

test('board highlights conflicts, including overfilled zero rooms and isolated whites', async () => {
  const game = renderGame({
    onStart: async () => ({ data: { ...halves, session_id: 27 } }),
  });
  await game.press('start');
  game.tap(1);
  game.tap(6);
  expect(game.cell(0).props.className).toContain('hw-island');
  game.tap(7);
  expect(game.cell(6).props.className).toContain('hw-adjacent');
  game.tap(3);
  expect(game.cell(3).props.className).toContain('hw-over');
  expect(game.cell(3).findByType('b').children).toEqual(['0']);
  expect(game.cell(3).props['aria-label']).toContain('1 of 0');
  game.close();
});

test('fast drag paints skipped cells once, ignores a different pointer and ends on capture loss', async () => {
  const game = renderGame({}, 450);
  await game.press('hard');
  await game.press('start');
  const board = game.root.findByProps({ className: 'hw-board' });
  const event = {
    button: 0,
    clientX: 22,
    clientY: 22,
    pointerId: 4,
    preventDefault() {},
    currentTarget: { focus() {}, setPointerCapture() {} },
  };
  const marked = () =>
    game
      .cells()
      .filter((c) => c.props['data-mark'])
      .map((c) => c.props['data-cell']);
  act(() => game.cell(0).props.onPointerDown(event));
  act(() =>
    board.props.onPointerMove({ ...event, pointerId: 7, clientY: 160 }),
  );
  expect(marked()).toEqual([0]);
  act(() => board.props.onPointerMove({ ...event, clientY: 160 }));
  expect(marked()).toEqual([0, 10, 20, 30]);
  act(() => board.props.onLostPointerCapture(event));
  act(() => board.props.onPointerMove({ ...event, clientY: 320 }));
  expect(marked()).toEqual([0, 10, 20, 30]);
  await game.press('undo');
  expect(marked()).toEqual([]);
  await game.press('redo');
  expect(marked()).toEqual([0, 10, 20, 30]);
  game.close();
});

test('compact board pages preserve global addresses, focus and marks', async () => {
  const game = renderGame({}, 264);
  await game.press('hard');
  await game.press('start');
  expect(game.cells()).toHaveLength(60);
  for (let i = 1; i < 10; i++) {
    game.key('ArrowRight');
    expect(game.focus.at(-1)).toBe(i);
    expect(game.cell(i).props['aria-label']).toContain('1,' + (i + 1));
    expect(game.cells().filter((c) => c.props.tabIndex === 0)).toHaveLength(1);
  }
  game.key('x');
  await game.press('prev');
  expect(game.cell(9)).toBeUndefined();
  await game.press('next');
  expect(game.cell(9).props['data-mark']).toBe(2);
  game.close();
});

test('a definitive early rejection leaves the board editable', async () => {
  let sent;
  const game = renderGame({
    onFinish: async (payload) => {
      sent = payload;
      return { error: 'too early' };
    },
  });
  await game.press('start');
  expect(game.button('finish')).toBeUndefined();
  const grid = golden.boards[0].solution;
  grid.flat().forEach((mark, i) => {
    if (mark) game.tap(i);
  });
  await game.press('finish');
  expect(sent).toEqual({ session_id: 17, grid });
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'too early',
  ]);
  await game.press('reset');
  expect(game.button('finish')).toBeUndefined();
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
            onResume: async () => ({ data: master, marks: solution.flat() }),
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
test('a solved alternative submits only session and grid, suppresses duplicate sends and freezes for retries', async () => {
  const sent = [];
  let release;
  const game = renderGame({
    onResume: async () => ({
      data: master,
      marks: alternate.flat().map((m) => m || 2),
    }),
    onFinish: (payload) => {
      sent.push(payload);
      if (sent.length === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return { data: { session_id: 18, score: 3, reward: 1 } };
    },
  });
  await game.press('start');
  expect(game.button('confirm')).toBeDefined();
  await game.press('cancel');
  await game.press('resume');
  const finish = game.button('finish').props.onClick;
  act(() => {
    game.cell(3).props.onClick({ detail: 0 });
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
  expect(sent).toEqual([{ session_id: 18, grid: alternate }]);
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

function storageHarness({ initial, locks, afterWrite } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('heyawake:v1:31', initial);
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
      'heyawake',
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
  const key = 'heyawake:v1:31';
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
  const key = 'heyawake:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set(key, other);
  act(() => old.save(18, [2, ...blank.slice(1)]));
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
  h.sync('heyawake:v1:10');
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
  const key = 'game-replay:v1:31:heyawake:24';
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
    JSON.stringify({ session_id: 18, marks: [-2, ...blank.slice(1)] }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('heyawake:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'heyawake:v1:31';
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
  const key = 'game-replay:v1:31:heyawake:18';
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
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set('heyawake:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)[0]).toBe(1);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('heyawake:v1:31')).toBe(false);
  expect(h.disk.get('heyawake:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:heyawake:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(
    last.beginReplay({ session_id: 18, grid: solution }, false),
  ).toBeNull();
  last.clear(18);
  expect(h.disk.get('heyawake:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:heyawake:';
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

test('a Web Lock protects both replay creation and delayed receipt cleanup', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) =>
        new Promise((resolve) => queue.push(() => resolve(run()))),
    },
  });
  const key = 'game-replay:v1:31:heyawake:18';
  const create = h
    .hook()
    .beginReplay({ session_id: 18, grid: solution }, false);
  expect(h.disk.has(key)).toBe(false);
  await act(async () => queue.shift()());
  const resolve = await create;
  const done = resolve();
  const newer = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: { session_id: 18, grid: alternate },
  });
  h.disk.set(key, newer);
  await act(async () => queue.shift()());
  expect(await done).toBe(false);
  expect(h.disk.get(key)).toBe(newer);
  expect(h.hook().pending[0].payload.grid).toEqual(alternate);
  h.close();
});

test('read denial never authorizes overwriting or deleting another replay', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:heyawake:18';
  const other = 'unreadable';
  h.disk.set(key, other);
  h.blockReads();
  let resolve;
  act(() => {
    resolve = h.hook().beginReplay({ session_id: 18, grid: solution }, false);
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
  const key = 'game-replay:v1:31:heyawake:18';
  const payload = { session_id: 18, grid: solution };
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
  h.sync('game-replay:v1:31:heyawake:22');
  const resolve = h.hook().beginReplay(payload, true);
  act(() => {
    expect(resolve()).toBe(true);
    h.hook().refresh();
  });
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('noncanonical replay JSON cannot replace a valid pending grid', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:heyawake:18';
  const payload = { session_id: 18, grid: solution };
  h.hook().store.current.save(payload, Date.now());
  const raw = h.disk.get(key);
  for (const tampered of [
    raw.replace('"grid":', '"grid":null,"grid":'),
    raw.replace('[[0,', '[[0e0,'),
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
  const key = 'game-replay:v1:31:heyawake:18';
  const payload = { session_id: 18, grid: solution };
  const other = { session_id: 18, grid: alternate };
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

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:heyawake:18';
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

test('a pending receipt clears only the draft present at submission, even on the menu', () => {
  const initial = JSON.stringify({ session_id: 18, marks: blank });
  const key = 'heyawake:v1:31';
  const h = storageHarness({ initial });
  const payload = { session_id: 18, grid: solution };
  h.hook().store.current.save(payload, Date.now());
  act(() => {
    h.hook().refresh();
  });
  const resolve = h.hook().beginReplay(payload, true);
  const newer = JSON.stringify({
    session_id: 18,
    marks: alternate.flat().map((m) => m || 2),
  });
  h.disk.set(key, newer);
  h.sync(key);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.get(key)).toBe(newer);
  expect(h.disk.has('game-replay:v1:31:heyawake:18')).toBe(false);
  h.hook().open(18);
  const accepted = h
    .hook()
    .beginReplay({ session_id: 18, grid: alternate }, false);
  act(() => {
    expect(accepted({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('a replaced or expired session cannot stay editable after the server refuses settlement', async () => {
  let left = 0;
  const game = renderGame({
    onResume: async () => ({ data: master, marks: solution.flat() }),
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
  const key = 'game-replay:v1:31:heyawake:18';
  const payload = { session_id: 18, grid: solution };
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
  const store = createReplayStore(storage, 31, 'heyawake', now);
  expect(store.save({ session_id: 1, grid: solution }, 8900).ok).toBe(true);
  expect(store.save({ session_id: 2, grid: solution }, 9001, true).ok).toBe(
    false,
  );
  expect(
    store.save({ session_id: 3, grid: Array(10000).fill(1) }, 9000, true).ok,
  ).toBe(false);
  expect(store.list().value.map((r) => r.sessionId)).toEqual([1]);
  const prefix = 'game-replay:v1:31:heyawake:';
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
        payload: { session_id: id, grid: solution },
      }),
    );
  }
  disk.set(prefix + 6, '['.repeat(100000));
  disk.set('game-replay:v1:32:heyawake:1', 'untouched');
  expect(listUserPendingReplays(storage, 31, now)).toEqual({
    ok: true,
    value: [record],
  });
  expect([...disk.keys()]).toEqual([
    prefix + 1,
    'game-replay:v1:32:heyawake:1',
  ]);
});

test('receipt cleanup waiting for a lock retires with its account or component', async () => {
  for (const switchUser of [false, true]) {
    const queue = [];
    const h = storageHarness({
      initial: JSON.stringify({
        session_id: 18,
        marks: solution.flat(),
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
