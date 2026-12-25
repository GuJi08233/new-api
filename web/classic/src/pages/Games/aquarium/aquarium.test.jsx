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
import vectors from '../../../../../../pkg/aquarium/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { AquariumIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import AquariumGame from './AquariumGame';
import { useAquariumDraft } from './useAquariumDraft';
import {
  analyze,
  blank,
  edit,
  generate,
  matchesReceipt,
  validMarks,
  validPuzzle,
  verify,
} from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`level ${puzzle.difficulty} seed ${seed} matches the Go puzzle and witness`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const status = analyze(puzzle, solution);
    expect(status.rows).toEqual(puzzle.row_clues);
    expect(status.cols).toEqual(puzzle.col_clues);
    expect(status.matched).toBe(2 * puzzle.size);
    expect(status.conflicts.size).toBe(0);
    expect(analyze(puzzle, blank(puzzle.size)).solved).toBe(false);
  });
}

const puzzle = {
  size: 5,
  session_id: 29,
  tanks: [
    [0, 1, 0, 2, 3],
    [0, 0, 0, 4, 5],
    [6, 7, 8, 9, 10],
    [11, 12, 13, 14, 15],
    [16, 17, 13, 18, 19],
  ],
  row_clues: [2, 3, 2, 2, 2],
  col_clues: [2, 3, 2, 2, 2],
};
const solution = [
  [0, 1, 0, 1, 0],
  [1, 1, 1, 0, 0],
  [1, 0, 0, 0, 1],
  [0, 1, 0, 0, 1],
  [0, 0, 1, 1, 0],
];

test('gravity applies across gaps and below the waterline even when all clues match', () => {
  const [a, b, c, d, e] = solution;
  expect(verify(puzzle, solution)).toBe(true);
  expect(verify(puzzle, [a, b, d, c, e])).toBe(true);
  for (const [grid, id] of [
    [[[1, 0, 0, 1, 0], b, d, d, e], 0],
    [[a, b, c, e, d], 13],
  ]) {
    const status = analyze(puzzle, grid);
    expect(status.matched).toBe(10);
    expect(status.conflicts).toEqual(new Set([id]));
    expect(status.solved).toBe(false);
    expect(verify(puzzle, grid)).toBe(false);
  }
  expect(verify(puzzle, [a, b, d, d, e])).toBe(false);
  expect(verify(puzzle, [a, b, [0, 0, 0, 0, 1], [1, 1, 0, 0, 1], e])).toBe(
    false,
  );
});

test('malformed boards, submissions and drafts cannot solve a round', () => {
  for (const [d, seed] of [
    [1.5, 1],
    [0, 0],
    [4, 0],
    [1, -1],
    [2, 2 ** 32],
  ])
    expect(generate(d, seed)).toBeNull();
  const disconnected = puzzle.tanks.map((row) => row.slice());
  disconnected[4][4] = 0;
  for (const change of [
    { size: 4 },
    { difficulty: 3 },
    { row_clues: [2, 2, 2, 2, 2] },
    { col_clues: [3, 2] },
    { tanks: disconnected },
    { tanks: [] },
    { tanks: [null, ...puzzle.tanks.slice(1)] },
  ])
    expect(validPuzzle({ ...puzzle, ...change })).toBe(false);
  for (const grid of [
    null,
    [],
    solution.flat(),
    solution.slice(1),
    [...solution, null],
    [null, ...solution.slice(1)],
  ]) {
    expect(verify(puzzle, grid)).toBe(false);
    expect(validMarks(grid, 5)).toBe(false);
  }
  for (const value of [null, undefined, false, '0', [0], 0.5, -1, 2]) {
    const grid = solution.map((row) => row.slice());
    grid[0][0] = value;
    expect(verify(puzzle, grid)).toBe(false);
    expect(validMarks(grid, 5)).toBe(value === -1);
  }
});

test('raising or lowering one tank sets complete layers and preserves unrelated marks', () => {
  const { tanks } = puzzle;
  const initial = blank(5);
  initial[0] = [-1, 1, 0, -1, 0];
  const low = edit(tanks, initial, 1, 1, 'level');
  expect(low[0]).toEqual([-1, 1, 0, -1, 0]);
  expect(low[1]).toEqual([1, 1, 1, 0, 0]);
  const high = edit(tanks, low, 0, 2, 'level');
  expect(high[0]).toEqual([1, 1, 1, -1, 0]);
  expect(high[1]).toEqual(low[1]);
  const drained = edit(tanks, high, 1, 0, 'level');
  expect(drained[0]).toEqual([0, 1, 0, -1, 0]);
  expect(drained[1]).toEqual([0, 0, 0, 0, 0]);
  expect(initial[1]).toEqual([0, 0, 0, 0, 0]);
});

test('registered once in puzzles, with three scoring levels and a custom icon', () => {
  expect(GAME_ORDER.filter((k) => k === 'aquarium')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('aquarium')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameLevelNames((k) => k).aquarium).toEqual([
    'games.aquarium.easy',
    'games.aquarium.medium',
    'games.aquarium.hard',
  ]);
  expect(getGameMetaMap((k) => k).aquarium).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.aquarium.name',
  });
  expect(GAME_PAGES.aquarium).toBeDefined();
  expect(GAME_ICONS.aquarium).toBe(AquariumIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <AquariumIcon />
        <AquariumIcon />
      </>,
    );
  });
  const icons = tree.root.findAllByType('svg');
  expect(icons[0].props.viewBox).toBe('0 0 32 32');
  expect(icons[0].findAllByType('linearGradient')[0].props.id).not.toBe(
    icons[1].findAllByType('linearGradient')[0].props.id,
  );
  act(() => tree.unmount());
});

// Inject only component props. The game, translations and renderer have
// per-test instances and do not replace any shared modules.
function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <AquariumGame
          ready
          symbol='✦'
          onStart={async () => ({ data: puzzle })}
          {...props}
        />
      </I18nextProvider>,
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find((node) => node.children.includes('games.aquarium.' + key));
  const cells = () =>
    buttons().filter((node) => node.props.className?.includes('aq-cell'));
  return {
    root: tree.root,
    button,
    cells,
    click: async (label) =>
      act(async () => {
        await button(label).props.onClick();
      }),
    tap: (i) => act(() => cells()[i].props.onClick()),
    key: (i, key, options = {}) =>
      act(() =>
        cells()[i].props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('live counts, conflict highlights, keyboard movement, undo and reset', async () => {
  const game = renderGame();
  await game.click('start');
  const { cells, button, key, tap } = game;
  expect(cells()).toHaveLength(25);
  expect(button('undo').props.disabled).toBe(true);
  key(0, 'ArrowRight');
  expect(cells()[1].props.tabIndex).toBe(0);
  key(1, 'ArrowUp');
  expect(cells()[1].props.tabIndex).toBe(0);
  key(1, 'x');
  expect(cells()[1].props.className).toContain('is-marked');
  key(1, 'Backspace');
  expect(cells()[1].props.className).not.toContain('is-marked');
  await game.click('water');
  tap(0);
  expect(cells().filter((c) => c.props['aria-invalid'])).toHaveLength(5);
  expect(button('finish')).toBeUndefined();
  key(0, 'z', { ctrlKey: true });
  expect(cells().every((c) => !c.props['aria-invalid'])).toBe(true);
  key(0, 'L');
  // Only the top row of this U-shaped tank has a surface, even where
  // the cell above a submerged square belongs to another tank.
  expect(cells()[2].props.className).toContain('is-surface');
  expect(cells()[6].props.className).not.toContain('is-surface');
  const counts = () =>
    game.root
      .findAllByProps({ role: 'img' })
      .filter((node) => node.props.className.includes('aq-row'));
  expect(counts()[0].props.className).toContain('is-met');
  expect(counts()[1].props.className).toContain('is-met');
  tap(1);
  expect(counts()[0].props.className).toContain('is-over');
  await game.click('reset');
  expect(cells().every((c) => !c.props['aria-pressed'])).toBe(true);
  await game.click('undo');
  expect(cells().filter((c) => c.props['aria-pressed'])).toHaveLength(6);
  game.unmount();
});

test('batched taps solve a public-only board, submit only binary cells and retry the same answer', async () => {
  const sent = [];
  const starts = [];
  let draft;
  const game = renderGame({
    onStart: async (difficulty) => {
      starts.push(difficulty);
      return { data: puzzle };
    },
    onProgress: (id, marks) => {
      draft = { id, marks };
    },
    onFinish: async (body) => {
      sent.push(body);
      if (sent.length === 1) return { network: true, error: 'offline' };
      return { data: { score: 1, reward: 0 } };
    },
  });
  const start = game.button('start').props.onClick;
  await act(async () => {
    await Promise.all([start(), start()]);
  });
  expect(starts).toEqual([1]);
  await game.click('mark');
  game.tap(0);
  await game.click('level');
  const cells = game.cells();
  act(() => {
    for (const i of [1, 3, 5, 10, 14, 16, 19, 22, 23]) cells[i].props.onClick();
  });
  expect(draft.id).toBe(29);
  expect(draft.marks[0][0]).toBe(-1);
  const finish = game.button('finish').props.onClick;
  await act(async () => {
    await Promise.all([finish(), finish()]);
  });
  expect(sent).toHaveLength(1);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'offline',
  ]);
  expect(game.cells().every((c) => c.props.disabled)).toBe(true);
  await game.click('retry');
  expect(sent).toEqual([
    { session_id: 29, grid: solution },
    { session_id: 29, grid: solution },
  ]);
  expect(game.button('again')).toBeDefined();
  await game.click('again');
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

test('resume infers the level from size, restores marks and allows correction after a refusal', async () => {
  const {
    solution: answer,
    puzzle: { difficulty, ...publicClues },
  } = vectors.boards.at(-1);
  const marks = answer.map((row) => row.map((v) => v || -1));
  const game = renderGame({
    onResume: async () => ({ data: { ...publicClues, session_id: 81 }, marks }),
    onFinish: async () => ({ error: 'rejected' }),
  });
  await game.click('start');
  expect(game.button('confirm')).toBeDefined();
  await game.click('cancel');
  await game.click('resume');
  expect(game.cells()).toHaveLength(49);
  expect(
    game.root.findByProps({ className: 'aq-stats' }).findByType('button')
      .children,
  ).toContain('games.aquarium.hard');
  expect(
    game.cells().some((c) => c.props.className.includes('is-marked')),
  ).toBe(true);
  await game.click('finish');
  expect(game.cells().every((c) => !c.props.disabled)).toBe(true);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'rejected',
  ]);
  game.tap(0);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('reject a size mismatch on start and discard a corrupted saved grid on resume', async () => {
  const game = renderGame({
    onResume: async () => ({
      data: puzzle,
      marks: [null, ...solution.slice(1)],
    }),
  });
  await game.click('start');
  await game.click('confirm');
  expect(game.cells()).toHaveLength(25);
  game.unmount();
  const restored = renderGame({
    onResume: async () => ({
      data: puzzle,
      marks: [null, ...solution.slice(1)],
    }),
  });
  await restored.click('resume');
  expect(restored.cells().every((c) => !c.props['aria-pressed'])).toBe(true);
  restored.unmount();
  const invalid = renderGame();
  act(() => invalid.button('hard').props.onClick());
  await invalid.click('start');
  expect(invalid.cells()).toHaveLength(0);
  expect(invalid.root.findByProps({ role: 'alert' }).children).toContain(
    'games.aquarium.invalid',
  );
  invalid.unmount();
});

test('single-cell water conflicts even with a dry lower cell around a corner', () => {
  // In this inverted U, two legs join at the top. The lower right leg
  // must fill even though there is no water in the connecting top layer.
  const tanks = puzzle.tanks.map((row) => row.slice());
  tanks[0] = [0, 0, 0, 2, 3];
  tanks[1] = [0, 1, 0, 4, 5];
  tanks[2][2] = 0;
  const board = { ...puzzle, tanks };
  expect(validPuzzle(board)).toBe(true);
  const low = edit(tanks, blank(5), 1, 0, 'level');
  expect(low[1]).toEqual([1, 0, 1, 0, 0]);
  expect(low[2][2]).toBe(1);
  expect(analyze(board, low).conflicts.size).toBe(0);
  for (const [r, c] of [
    [1, 2],
    [2, 2],
  ]) {
    const dry = edit(tanks, low, r, c, 'water');
    expect(analyze(board, dry).conflicts).toEqual(new Set([0]));
    const marked = edit(tanks, low, r, c, 'mark');
    expect(analyze(board, marked).conflicts).toEqual(new Set([0]));
    expect(edit(tanks, marked, 1, 0, 'level')[1]).toEqual([
      0,
      0,
      r === 1 ? -1 : 0,
      0,
      0,
    ]);
  }
});

test('dry cells cannot hide invalid draft values or negative zero', () => {
  for (const value of [null, -0, '0', false, 2]) {
    const grid = solution.map((row) => row.slice());
    grid[0][0] = value;
    expect(verify(puzzle, grid)).toBe(false);
    expect(analyze(puzzle, grid).solved).toBe(false);
  }
});

test('only the matching successful round can clear a pending submission', () => {
  const payload = { session_id: 29, grid: solution };
  const data = {
    session_id: 29,
    score: 1,
    detail: { difficulty: 1, size: 5, won: true },
    balance: 3,
    reward: 0,
    progress: { plays_today: 1 },
    rule: { tiers: [{ score: 2, coins: 1 }] },
  };
  expect(matchesReceipt(payload, data)).toBe(true);
  for (const change of [
    { session_id: 30 },
    { score: 2 },
    { detail: { ...data.detail, size: 6 } },
    { detail: { ...data.detail, won: false } },
    { reward: -1 },
    { progress: null },
    { balance: NaN },
  ])
    expect(matchesReceipt(payload, { ...data, ...change })).toBe(false);
});

test('a late start cannot open a round after unmount', async () => {
  let resolve;
  const opened = [];
  const game = renderGame({
    onOpen: (id) => opened.push(id),
    onStart: () =>
      new Promise((done) => {
        resolve = done;
      }),
  });
  let start;
  act(() => {
    start = game.button('start').props.onClick();
  });
  game.unmount();
  await act(async () => {
    resolve({ data: puzzle });
    await start;
  });
  expect(opened).toEqual([]);
});

test('a queued edit invalidates submit and submission locks reset, leave and repeat taps', async () => {
  const requests = [];
  let resolve;
  let leaves = 0;
  const game = renderGame({
    onResume: async () => ({ data: puzzle, marks: solution }),
    onLeave: () => {
      leaves++;
    },
    onFinish: (body) =>
      new Promise((done) => {
        requests.push(body);
        resolve = done;
      }),
  });
  await game.click('resume');
  const stale = game.button('finish').props.onClick;
  act(() => {
    game.cells()[0].props.onClick();
    stale();
  });
  expect(requests).toHaveLength(0);
  await game.click('undo');
  const submit = game.button('finish').props.onClick;
  const reset = game.button('reset').props.onClick;
  const leave = game.root
    .findByProps({ className: 'aq-stats' })
    .findByType('button').props.onClick;
  let first;
  act(() => {
    first = submit();
    reset();
    leave();
    submit();
  });
  expect(requests).toEqual([{ session_id: 29, grid: solution }]);
  expect(leaves).toBe(0);
  expect(game.cells().filter((c) => c.props['aria-pressed'])).toHaveLength(11);
  game.unmount();
  await act(async () => {
    resolve({ data: { session_id: 29 } });
    await first;
  });
  expect(leaves).toBe(0);
});

function draftFixture(value) {
  const records = new Map([['aquarium:v1:7', value]]);
  const store = {
    events: new EventTarget(),
    read: (key) => ({ value: records.get(key) }),
    write: (key, value) => {
      if (store.full) return { ok: false };
      records.set(key, value);
      return { ok: true };
    },
    remove: (key) => ({ ok: records.delete(key) }),
  };
  let current, tree;
  function Probe() {
    current = useAquariumDraft(7, store);
    return null;
  }
  act(() => {
    tree = create(<Probe />);
  });
  return {
    store,
    current: () => current,
    notify: (key) =>
      act(() => {
        store.events.dispatchEvent(
          Object.assign(new Event('storage'), { key }),
        );
      }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('a second tab updates the menu, invalidates stale edits and cannot resurrect a cleared round', () => {
  const key = 'aquarium:v1:7';
  const fixture = draftFixture({ session_id: 29, marks: blank(5) });
  const { store, current, notify } = fixture;
  const newer = { session_id: 29, marks: solution };
  store.write(key, newer);
  notify(key);
  expect(current().read()).toEqual(newer);
  current().open();
  const old = current();
  store.write(key, { session_id: 29, marks: blank(5) });
  // Save before the storage event is delivered.
  act(() => old.save(29, solution));
  expect(current().revision).toBeGreaterThan(old.revision);
  expect(store.read(key).value.marks).toEqual(blank(5));
  act(() => old.clear(29));
  expect(store.read(key).value).toBeDefined();
  const active = current();
  active.open();
  store.remove(key);
  notify(key);
  act(() => active.save(29, solution));
  expect(store.read(key).value).toBeUndefined();
  expect(current().read()).toBeNull();
  fixture.unmount();
});

test('invalid drafts never block a new session and undo clears unsaved changes after a quota error', () => {
  const fixture = draftFixture({ session_id: '9999999', marks: solution });
  const { store, current } = fixture;
  expect(current().read()).toBeNull();
  current().open();
  act(() => current().save(29, blank(5)));
  store.full = true;
  act(() => current().save(29, solution));
  expect(current().warning).toBe(true);
  expect(current().read().marks).toEqual(solution);
  act(() => current().save(29, blank(5)));
  current().leave();
  expect(current().read().marks).toEqual(blank(5));
  fixture.unmount();
});
