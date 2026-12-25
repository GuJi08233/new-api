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
import { test, expect } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/queens/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { QueensIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import QueensGame from './QueensGame';
import {
  analyze,
  generate,
  parseDraft,
  sameDraft,
  validPuzzle,
  validReplay,
  validSession,
  verify,
} from './engine';

for (const { seed, puzzle, solution } of golden.boards) {
  test(`Queens ${puzzle.size}×${puzzle.size}, seed ${seed}, matches both Go matrices`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const ids = puzzle.regions.flat();
    expect(new Set(ids).size).toBe(puzzle.size);
    for (const id of new Set(ids))
      expect(ids.filter((v) => v === id).length).toBeGreaterThan(1);
    const { count, conflicts, solved } = analyze(puzzle, solution);
    expect(count).toBe(puzzle.size);
    expect(conflicts.size).toBe(0);
    expect(solved).toBe(true);
  });
}

const { puzzle, solution } = golden.boards[0];
const session = { session_id: 17, size: puzzle.size, regions: puzzle.regions };
const board = (...cells) =>
  puzzle.regions.map((row, r) =>
    row.map((_, c) => Number(cells.includes(r * 6 + c))),
  );

test('accepts alternate solutions and identifies both ends of each isolated conflict', () => {
  expect(verify(session, board(0, 9, 13, 22, 26, 35))).toBe(true);
  expect(verify(session, solution)).toBe(true);
  for (const [rule, cells, ends] of [
    ['row', [0, 9, 11, 13, 22, 26], [9, 11]],
    ['column', [0, 9, 12, 22, 26, 35], [0, 12]],
    ['region', [0, 8, 16, 19, 27, 35], [8, 16]],
    ['touch', [0, 9, 13, 22, 29, 32], [22, 29]],
  ]) {
    const { count, conflicts, violations, solved } = analyze(
      session,
      board(...cells),
    );
    expect(count).toBe(6);
    expect(solved).toBe(false);
    expect(violations).toEqual(new Set([rule]));
    expect(conflicts).toEqual(new Set(ends));
  }
  expect(analyze(session, board(0, 1, 6)).violations).toEqual(
    new Set(['row', 'column', 'region', 'touch']),
  );
  expect(verify(session, board(0, 9, 13, 22, 26))).toBe(false);
  expect(verify(session, board(0, 9, 13, 22, 26, 35, 34))).toBe(false);
});

test('rejects invalid inputs, disconnected colors, ragged grids, nulls and non-binary entries', () => {
  for (const args of [
    [0, 0],
    [4, 1],
    [1.5, 42],
    [1, -1],
    [2, 2 ** 32],
    [2, 1.5],
  ])
    expect(generate(...args)).toBeNull();
  for (const change of [
    { size: 7 },
    { difficulty: 2 },
    { regions: null },
    { regions: [] },
    { regions: solution },
  ]) {
    expect(validPuzzle({ ...puzzle, ...change })).toBe(false);
  }
  for (const value of [null, '5', -1, 6, 1.5, 4]) {
    const regions = structuredClone(puzzle.regions);
    regions[0][0] = value;
    expect(validPuzzle({ ...session, regions })).toBe(false);
  }
  for (const grid of [
    null,
    solution.slice(1),
    [...solution, []],
    solution.flat(),
    [null, ...solution.slice(1)],
    [solution[0].slice(1), ...solution.slice(1)],
  ]) {
    expect(verify(session, grid)).toBe(false);
  }
  for (const value of [null, undefined, false, '0', -0, -1, 2, 0.5, []]) {
    const grid = structuredClone(solution);
    grid[0][0] = value;
    expect(verify(session, grid)).toBe(false);
  }
});

test('appears once in puzzles as a lazy skill game with a custom emblem', () => {
  expect(GAME_ORDER.filter((g) => g === 'queens')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('queens')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).queens).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.queens.name',
  });
  expect(getGameLevelNames((k) => k).queens).toEqual([
    'games.queens.easy',
    'games.queens.medium',
    'games.queens.hard',
  ]);
  expect(GAME_PAGES.queens).toBeDefined();
  expect(GAME_ICONS.queens).toBe(QueensIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <QueensIcon />
        <QueensIcon />
      </>,
    );
  });
  const gradients = tree.root
    .findAllByType('linearGradient')
    .map((g) => g.props.id);
  expect(new Set(gradients).size).toBe(gradients.length);
  expect(tree.root.findAllByType('svg')[0].props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function renderGame(props = {}, createNodeMock = () => null) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: {
          'games.queens.cell': '{{row}},{{col}} #{{region}} {{mark}}',
        },
      },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <QueensGame
          ready
          symbol='✦'
          onStart={async () => ({ data: session })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (label) =>
    buttons().find((b) => b.children.includes('games.queens.' + label));
  const cells = () =>
    buttons().filter((b) => b.props.className?.includes('queens-cell'));
  return {
    button,
    cells,
    root: tree.root,
    press: async (label) => act(async () => button(label).props.onClick()),
    tap: (i) => act(() => cells()[i].props.onClick()),
    key: (key, options = {}) =>
      act(() =>
        cells()
          .find((b) => b.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('loads a strict three-field master board and refuses mismatched levels', async () => {
  const levels = [];
  const game = renderGame({
    onStart: async (d) => {
      levels.push(d);
      const { size, regions } = golden.boards[6].puzzle;
      return {
        data: levels.length === 1 ? session : { session_id: 18, size, regions },
      };
    },
  });
  await game.press('hard');
  await game.press('start');
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.queens.invalid',
  ]);
  expect(game.cells()).toHaveLength(0);
  await game.press('start');
  expect(levels).toEqual([3, 3]);
  expect(game.cells()).toHaveLength(64);
  expect(new Set(game.cells().map((b) => b.props['data-color'])).size).toBe(8);
  game.unmount();
});

test('cycles blank, exclusion, crown and blank, then navigates, flags conflicts, resets and undoes', async () => {
  const game = renderGame();
  await game.press('start');
  const cell = (i) => game.cells()[i].props;
  expect(cell(0)['aria-label']).toBe('1,1 #6 games.queens.empty');
  expect(cell(1).className).not.toContain('edge-left');
  expect(cell(2).className).toContain('edge-left');
  expect(cell(6).className).toContain('edge-top');
  for (const label of ['excluded', 'crown', 'empty']) {
    game.tap(0);
    expect(cell(0)['aria-label']).toEndWith(label);
  }
  await game.press('undo');
  game.key('ArrowLeft');
  expect(cell(0).tabIndex).toBe(0);
  game.key('ArrowDown');
  game.key('ArrowRight');
  expect(cell(7).tabIndex).toBe(0);
  game.key(' ');
  game.key('Enter');
  for (const i of [0, 7]) {
    expect(cell(i)['aria-invalid']).toBe(true);
    expect(cell(i).className).toContain('is-conflict');
  }
  expect(game.root.findByType('b').children).toEqual([
    'games.queens.touchConflict',
  ]);
  game.key('Delete');
  expect(cell(0)['aria-invalid']).toBe(false);
  game.key('z', { ctrlKey: true });
  expect(cell(0)['aria-invalid']).toBe(true);
  await game.press('reset');
  expect(
    game.cells().every((b) => b.props['aria-label'].endsWith('empty')),
  ).toBe(true);
  await game.press('undo');
  expect(cell(7)['aria-invalid']).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('resuming ignores a corrupt draft and replacing a draft takes confirmation', async () => {
  const saves = [];
  const game = renderGame({
    onResume: async () => ({
      data: session,
      marks: [null, ...solution.flat().slice(1)],
    }),
    onProgress: (id, marks) => saves.push([id, marks]),
  });
  await game.press('start');
  expect(game.button('confirm')).toBeDefined();
  await game.press('cancel');
  await game.press('resume');
  expect(saves.at(-1)).toEqual([17, Array(36).fill(0)]);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('keeps local exclusions out of submissions, locks uncertain results and resends the identical solution', async () => {
  const sent = [];
  const marks = solution.flat();
  marks[0] = -1;
  marks[1] = -1;
  const game = renderGame({
    onResume: async () => ({ data: session, marks }),
    onFinish: async (body) => {
      sent.push(body);
      if (sent.length === 1) return { network: true, error: 'offline' };
      if (sent.length === 2) return { limited: true, error: 'limited' };
      return { data: { session_id: 17, score: 1, reward: 0 } };
    },
  });
  await game.press('resume');
  expect(game.button('finish')).toBeUndefined();
  game.tap(1);
  await game.press('finish');
  for (const error of ['offline', 'limited']) {
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([error]);
    expect(game.button('undo').props.disabled).toBe(true);
    expect(game.cells().every((b) => b.props.disabled)).toBe(true);
    game.key('Backspace');
    await game.press('retry');
  }
  expect(sent).toEqual(Array(3).fill({ session_id: 17, grid: solution }));
  await game.press('again');
  expect(game.cells()).toHaveLength(0);
  game.unmount();
});

test('accepts only public boards and rejects a lone cell even when all colors remain connected', () => {
  expect(validSession(session)).toBe(true);
  for (const bad of [
    null,
    puzzle,
    { ...session, session_id: '17' },
    { ...session, session_id: 0 },
    { ...session, session_id: 2 ** 53 },
    { ...session, solution },
    { ...session, seed: 42 },
  ])
    expect(validSession(bad)).toBe(false);
  const regions = structuredClone(session.regions);
  regions[0][1] = 4;
  expect(validPuzzle({ ...session, regions })).toBe(false);
});

test('a corrupt draft cannot block progress and an older tab cannot silently replace newer marks', () => {
  const draft = { session_id: 17, marks: solution.flat() };
  const saved = parseDraft(draft);
  expect(saved).toEqual(draft);
  expect(sameDraft(saved, parseDraft(structuredClone(draft)))).toBe(true);
  expect(sameDraft(saved, null)).toBe(false);
  expect(sameDraft(saved, { ...draft, session_id: 18 })).toBe(false);
  expect(sameDraft(saved, { ...draft, marks: Array(36).fill(0) })).toBe(false);
  for (const value of [
    null,
    [],
    { ...draft, session_id: '17' },
    { ...draft, session_id: Number.MAX_VALUE },
    { ...draft, marks: Array(65).fill(0) },
    { ...draft, marks: Array(36) },
    ...[{}, null, 2, '1', false, -0].map((v) => ({
      ...draft,
      marks: [v, ...draft.marks.slice(1)],
    })),
  ])
    expect(parseDraft(value)).toBeNull();
});

test('pending storage cannot send an empty, malformed or partial grid', () => {
  const payload = { session_id: 17, grid: solution };
  expect(validReplay(payload)).toBe(true);
  expect(validReplay({ ...payload, crowns: [] })).toBe(false);
  for (const grid of [
    null,
    [],
    [null],
    board(),
    board(1),
    board(0, 9, 12, 22, 26, 35),
    board(0, 9, 13, 22, 29, 32),
    board(0, 9, 13, 22, 26, 35, 34),
  ]) {
    expect(validReplay({ ...payload, grid })).toBe(false);
  }
});

test('same-tick taps advance twice, but start and finish each send just once', async () => {
  let starts = 0;
  const sent = [];
  const game = renderGame({
    onStart: async () => {
      starts++;
      return { data: session };
    },
    onFinish: async (body) => {
      sent.push(body);
      return { data: { session_id: 17, score: 1, reward: 0 } };
    },
  });
  const twice = async (label) => {
    const click = game.button(label).props.onClick;
    await act(async () => {
      await Promise.all([click(), click()]);
    });
  };
  await twice('start');
  expect(starts).toBe(1);
  expect(game.button('finish')).toBeUndefined();
  for (const [i, mark] of solution.flat().entries()) {
    if (!mark) continue;
    const click = game.cells()[i].props.onClick;
    act(() => {
      click();
      click();
    });
  }
  await twice('finish');
  expect(sent).toEqual([{ session_id: 17, grid: solution }]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('late responses belong to the original mount and foreign receipts never win', async () => {
  let resolve;
  const delayed = new Promise((done) => {
    resolve = done;
  });
  const saves = [];
  const game = renderGame({
    onStart: () => delayed,
    onProgress: (...args) => saves.push(args),
  });
  let opening;
  act(() => {
    opening = game.button('start').props.onClick();
  });
  game.unmount();
  await act(async () => {
    resolve({ data: session });
    await opening;
  });
  expect(saves).toEqual([]);
  const ready = renderGame({
    onResume: async () => ({ data: session, marks: solution.flat() }),
    onFinish: async () => ({ data: { session_id: 18, score: 1, reward: 1 } }),
  });
  await ready.press('resume');
  await ready.press('finish');
  expect(ready.button('again')).toBeUndefined();
  expect(ready.button('retry')).toBeDefined();
  ready.unmount();
});

test('320px split-board zoom maps the tapped row and column, keeps one tab stop and navigates across the split', async () => {
  const { size, regions } = golden.boards[6].puzzle;
  const saved = [];
  const focused = [];
  const game = renderGame(
    {
      onStart: async () => ({ data: { session_id: 23, size, regions } }),
      onProgress: (_, marks) => saved.push(marks),
    },
    (element) => {
      if (element.props.className === 'queens-board')
        return { clientWidth: 308 };
      if (element.type === 'button')
        return { focus: () => focused.push(element.props['aria-label']) };
      return null;
    },
  );
  await game.press('hard');
  await game.press('start');
  expect(game.cells()).toHaveLength(32);
  const check = (r, c) => {
    const stops = game.cells().filter((b) => b.props.tabIndex === 0);
    expect(stops.length).toBe(1);
    const label = stops[0].props['aria-label'];
    expect(label).toStartWith(`${r + 1},${c + 1} #${regions[r][c] + 1} `);
    expect(focused.at(-1)).toBe(label);
  };
  const zoom = (x, y) =>
    act(() =>
      game.root.findByProps({ className: 'queens-zoom' }).props.onClick({
        detail: 1,
        clientX: 12 + x,
        clientY: 40 + y,
        currentTarget: {
          getBoundingClientRect: () => ({
            left: 12,
            top: 40,
            width: 132,
            height: 352,
          }),
        },
      }),
    );
  check(0, 0);
  zoom(131, 351);
  check(7, 7);
  expect(saved.at(-1)).toEqual(Array(64).fill(0));
  game.key(' ');
  expect(saved.at(-1)[63]).toBe(-1);
  zoom(116, 154);
  check(3, 3);
  game.key('ArrowRight');
  check(3, 4);
  game.key('Enter');
  game.key('Enter');
  expect(saved.at(-1)[28]).toBe(1);
  game.key('ArrowLeft');
  check(3, 3);
  game.key('z', { ctrlKey: true });
  check(3, 4);
  expect(saved.at(-1)[28]).toBe(-1);
  game.unmount();
});
