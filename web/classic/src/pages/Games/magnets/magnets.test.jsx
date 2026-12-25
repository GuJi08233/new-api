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
import vectors from '../../../../../../pkg/magnets/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { MagnetsIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import MagnetsGame from './MagnetsGame';
import { useMagnetsDraft } from './useMagnetsDraft';
import {
  analyze,
  blank,
  edit,
  EXCLUDED,
  generate,
  matchesReceipt,
  validMarks,
  validPuzzle,
  verify,
} from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`level ${puzzle.level} seed ${seed} reproduces the full Go board and solution`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const status = analyze(puzzle, solution);
    expect(status.conflicts.size).toBe(0);
    expect(status.total).toBe([20, 20, 21][puzzle.level - 1]);
    expect(status.matched).toBe(status.total);
    expect(analyze(puzzle, blank(puzzle.rows, puzzle.cols)).solved).toBe(false);
    for (const [axis, counts] of Object.entries(status.counts)) {
      for (const [i, count] of counts.entries()) {
        if (puzzle[axis][i] >= 0) expect(count).toBe(puzzle[axis][i]);
      }
    }
  });
}

const first = vectors.boards[0];
const puzzle = { ...first.puzzle, session_id: 29 };
const solution = first.solution;
const empty = blank(4, 6);

test('both phases work, but even exact counts cannot mask adjacent like poles', () => {
  const board = {
    level: 1,
    rows: 4,
    cols: 6,
    dominoes: Array.from({ length: 12 }, (_, i) => [i * 2, i * 2 + 1]),
    row_pos: [3, 3, 3, 3],
    row_neg: [3, 3, 3, 3],
    col_pos: [2, 2, 2, 2, 2, 2],
    col_neg: [2, 2, 2, 2, 2, 2],
  };
  const a = [1, -1, 1, -1, 1, -1],
    b = a.map((v) => -v);
  expect(verify(board, [a, b, a, b])).toBe(true);
  expect(verify(board, [b, a, b, a])).toBe(true);
  const x = [-1, 1, 1, -1, 1, -1],
    y = x.map((v) => -v);
  for (const [grid, conflicts] of [
    [[a, a, b, b], 24],
    [[x, y, x, y], 8],
  ]) {
    const status = analyze(board, grid);
    expect(status.matched).toBe(status.total);
    expect(status.conflicts.size).toBe(conflicts);
    expect(status.solved).toBe(false);
    expect(verify(board, grid)).toBe(false);
  }
  for (const key of ['row_pos', 'row_neg', 'col_pos', 'col_neg']) {
    const clues = board[key].slice();
    clues[0]--;
    expect(verify({ ...board, [key]: clues }, [a, b, a, b])).toBe(false);
    clues[0] = -1;
    expect(verify({ ...board, [key]: clues }, [a, b, a, b])).toBe(true);
  }
});

test('either half sets the selected pole and the other half always follows', () => {
  for (const [a, b] of [
    [0, 1],
    [1, 0],
    [8, 14],
    [14, 8],
  ]) {
    let grid = empty;
    for (const expected of [1, -1, 0]) {
      grid = edit(puzzle, grid, a);
      expect(grid.flat()[a]).toBe(expected);
      expect(grid.flat()[b]).toBe(expected === 0 ? 0 : -expected);
      expect(validMarks(grid, puzzle)).toBe(true);
    }
    const excluded = edit(puzzle, grid, b, 'mark');
    expect(excluded.flat()[a]).toBe(EXCLUDED);
    expect(excluded.flat()[b]).toBe(EXCLUDED);
    expect(edit(puzzle, excluded, a, 'mark')).toEqual(empty);
    expect(analyze(puzzle, excluded).grid).toEqual(empty);
  }
  expect(empty).toEqual(blank(4, 6));
});

test('rejected inputs include malformed tilings, half magnets, invalid marks and negative zero', () => {
  for (const args of [
    [0, 0],
    [2.5, 42],
    [4, 42],
    [2, -1],
    [2, 2 ** 32],
  ])
    expect(generate(...args)).toBeNull();
  for (const pair of [
    null,
    [],
    [0],
    [0, 1, 2],
    [0, 0],
    [0, 2],
    [0, 24],
    [1, 7],
    [4, 5],
  ]) {
    const dominoes = [pair, ...puzzle.dominoes.slice(1)];
    expect(validPuzzle({ ...puzzle, dominoes })).toBe(false);
  }
  for (const bad of [
    { level: 3 },
    { cols: 8 },
    { dominoes: [] },
    { row_pos: [1] },
    { row_neg: [0, -2, 1, 1] },
    { col_neg: null },
    { col_pos: Array(6).fill(3) },
  ])
    expect(validPuzzle({ ...puzzle, ...bad })).toBe(false);
  for (const grid of [
    null,
    [],
    solution[0],
    solution.slice(1),
    [null, ...solution.slice(1)],
    [[1], ...solution.slice(1)],
  ])
    expect(verify(puzzle, grid)).toBe(false);
  for (const v of [null, undefined, NaN, '0', -0, 1.5, EXCLUDED, -1, 1]) {
    const grid = structuredClone(solution);
    grid[0][4] = v;
    expect(validMarks(grid, puzzle)).toBe(false);
    expect(verify(puzzle, grid)).toBe(false);
  }
  const marks = edit(puzzle, solution, 4, 'mark');
  expect(analyze(puzzle, marks).solved).toBe(true);
  expect(verify(puzzle, marks)).toBe(false);
});
test('registered once in puzzles, with three scoring levels and a custom icon', () => {
  expect(GAME_ORDER.filter((k) => k === 'magnets')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('magnets')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameLevelNames((k) => k).magnets).toEqual([
    'games.magnets.easy',
    'games.magnets.medium',
    'games.magnets.hard',
  ]);
  expect(getGameMetaMap((k) => k).magnets).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.magnets.name',
  });
  expect(GAME_PAGES.magnets).toBeDefined();
  expect(GAME_ICONS.magnets).toBe(MagnetsIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <MagnetsIcon />
        <MagnetsIcon />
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
function renderGame(props = {}, width) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree, focused;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <MagnetsGame
          ready
          symbol='✦'
          onStart={async () => ({ data: puzzle })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock({ props }) {
          if (props.className === 'magnets-window' && width)
            return { clientWidth: width };
          if (props.className === 'magnets-cell')
            return {
              focus: () => {
                focused = props['data-index'];
              },
            };
          return null;
        },
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find((node) => node.children.includes('games.magnets.' + key));
  const cells = () =>
    buttons().filter((node) => node.props.className?.includes('magnets-cell'));
  return {
    root: tree.root,
    focused: () => focused,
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

test('live clues, repulsion, exclusion, keyboard shortcuts and undoable reset', async () => {
  const game = renderGame();
  await game.click('start');
  const { cells, button, key, tap } = game;
  expect(cells()).toHaveLength(24);
  const states = (axis) =>
    game.root
      .findAllByProps({ role: 'img', 'data-axis': axis })
      .map((node) => node.props['data-state']);
  const selectedClues = (axis) =>
    game.root
      .findAllByProps({ role: 'img', 'data-axis': axis })
      .map((node) => node.props['data-selected']);
  expect(selectedClues('row_pos')).toEqual([true, false, false, false]);
  expect(selectedClues('col_pos')).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
  ]);
  expect(states('col_pos')[4]).toBe('met');
  tap(4);
  expect(selectedClues('row_pos')).toEqual([true, false, false, false]);
  expect(selectedClues('col_pos')).toEqual([
    false,
    false,
    false,
    false,
    true,
    false,
  ]);
  expect(states('col_pos')[4]).toBe('over');
  key(4, 'z', { ctrlKey: true });
  expect(states('col_pos')[4]).toBe('met');
  tap(0);
  tap(3);
  expect(
    cells()
      .filter((n) => n.props['aria-invalid'])
      .map((n) => n.props['data-index']),
  ).toEqual([1, 2]);
  expect(button('finish')).toBeUndefined();
  expect(states('row_pos')[0]).toBe('met');
  act(() => cells()[3].props.onContextMenu({ preventDefault() {} }));
  expect(cells()[2].props['data-pole']).toBe(EXCLUDED);
  expect(cells().every((n) => !n.props['aria-invalid'])).toBe(true);
  key(3, 'Backspace');
  expect(cells()[2].props['data-pole']).toBe(0);
  key(3, '-');
  expect(cells()[2].props['data-pole']).toBe(1);
  key(8, 'x');
  expect(cells()[14].props['data-pole']).toBe(EXCLUDED);
  await game.click('reset');
  expect(cells().every((c) => c.props['data-pole'] === 0)).toBe(true);
  await game.click('undo');
  expect(cells()[14].props['data-pole']).toBe(EXCLUDED);
  game.unmount();
});

for (const [width, visible] of [
  [298, 5],
  [353, 6],
]) {
  test(`narrow board at ${width}px moves focus and actions using original cell coordinates`, async () => {
    const hard = { ...vectors.boards.at(-1).puzzle, session_id: 81 };
    let saved;
    const game = renderGame(
      {
        onResume: async () => ({ data: hard }),
        onProgress: (_, marks) => {
          saved = marks;
        },
      },
      width,
    );
    await game.click('resume');
    const { cells, focused } = game;
    expect(cells()).toHaveLength(visible * 6);
    expect(focused()).toBe(0);
    const current = () => cells().findIndex((c) => c.props.tabIndex === 0);
    for (let i = 1; i <= 7; i++) {
      game.key(current(), 'ArrowRight');
      expect(focused()).toBe(i);
    }
    game.key(current(), 'ArrowRight');
    expect(focused()).toBe(7);
    game.key(current(), 'ArrowDown');
    expect(focused()).toBe(15);
    game.tap(current());
    expect(saved[1][7]).toBe(1);
    const pair = hard.dominoes.find((p) => p.includes(15));
    expect(saved.flat()[pair.find((i) => i !== 15)]).toBe(-1);
    const page = (key) =>
      game.root.findByProps({ 'aria-label': 'games.magnets.' + key });
    act(() => page('previous').props.onClick());
    expect(cells()[0].props['data-index']).toBe(0);
    act(() => page('next').props.onClick());
    expect(cells()[current()].props['data-index']).toBe(15);
    for (let i = 14; i >= 8; i--) {
      game.key(current(), 'ArrowLeft');
      expect(focused()).toBe(i);
    }
    expect(
      game.root.findAllByProps({ 'data-axis': 'row_pos', role: 'img' }),
    ).toHaveLength(6);
    game.unmount();
  });
}

test('batched edits and a lost response preserve exactly the same validated submission', async () => {
  const sent = [],
    starts = [];
  const game = renderGame({
    onStart: async (level) => {
      starts.push(level);
      return { data: puzzle };
    },
    onFinish: async (payload) => {
      sent.push(payload);
      return sent.length === 1
        ? { network: true, error: 'offline' }
        : { data: { score: 1, reward: 0 } };
    },
  });
  const start = game.button('start').props.onClick;
  await act(async () => {
    await Promise.all([start(), start()]);
  });
  expect(starts).toEqual([1]);
  const cells = game.cells();
  act(() => {
    cells[4].props.onContextMenu({ preventDefault() {} });
    for (const [i, v] of solution.flat().entries())
      if (v === 1) cells[i].props.onClick();
  });
  const submit = game.button('finish').props.onClick;
  await act(async () => {
    await Promise.all([submit(), submit()]);
  });
  expect(sent).toHaveLength(1);
  expect(game.cells().every((c) => c.props.disabled)).toBe(true);
  await game.click('retry');
  expect(sent).toEqual([
    { session_id: 29, grid: solution },
    { session_id: 29, grid: solution },
  ]);
  await game.click('again');
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

test('only a server puzzle opens a round, and tampered half slots cannot be restored', async () => {
  const marks = structuredClone(solution);
  marks[0][0] = 0;
  const game = renderGame({ onResume: async () => ({ data: puzzle, marks }) });
  await game.click('start');
  expect(game.button('confirm')).toBeDefined();
  await game.click('cancel');
  await game.click('resume');
  expect(game.cells().every((c) => c.props['data-pole'] === 0)).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
  const wrong = renderGame();
  await wrong.click('hard');
  await wrong.click('start');
  expect(wrong.cells()).toHaveLength(0);
  expect(wrong.root.findByProps({ role: 'alert' }).children).toContain(
    'games.magnets.invalid',
  );
  wrong.unmount();
});

test('only the matching server receipt can clear the saved answer', () => {
  const payload = { session_id: 29, grid: solution };
  const data = {
    session_id: 29,
    score: 1,
    reward: 0,
    balance: 3,
    progress: { plays_today: 1 },
    rule: { tiers: [] },
  };
  expect(matchesReceipt(payload, data)).toBe(true);
  for (const change of [
    { session_id: 28 },
    { score: 2 },
    { score: 4 },
    { reward: -1 },
    { progress: null },
    { balance: NaN },
    { rule: {} },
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
    .findByProps({ className: 'magnets-stats' })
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
  expect(game.cells().map((c) => c.props['data-pole'])).toEqual(
    solution.flat(),
  );
  game.unmount();
  await act(async () => {
    resolve({ data: { session_id: 29 } });
    await first;
  });
  expect(leaves).toBe(0);
});

function draftFixture(value) {
  const records = new Map([['magnets:v1:7', value]]);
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
    current = useMagnetsDraft(7, store);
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
  const key = 'magnets:v1:7';
  const fixture = draftFixture({ session_id: 29, marks: blank(4, 6) });
  const { store, current, notify } = fixture;
  const newer = { session_id: 29, marks: solution };
  store.write(key, newer);
  notify(key);
  expect(current().read()).toEqual(newer);
  current().open();
  const old = current();
  store.write(key, { session_id: 29, marks: blank(4, 6) });
  // Save before the storage event is delivered.
  act(() => old.save(29, solution));
  expect(current().revision).toBeGreaterThan(old.revision);
  expect(store.read(key).value.marks).toEqual(blank(4, 6));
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
  act(() => current().save(29, blank(4, 6)));
  store.full = true;
  act(() => current().save(29, solution));
  expect(current().warning).toBe(true);
  expect(current().read().marks).toEqual(solution);
  act(() => current().save(29, blank(4, 6)));
  current().leave();
  expect(current().read().marks).toEqual(blank(4, 6));
  expect(current().warning).toBe(false);
  fixture.unmount();
});
