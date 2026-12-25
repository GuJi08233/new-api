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
import vectors from '../../../../../../pkg/futoshiki/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { FutoshikiIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import FutoshikiGame from './FutoshikiGame';
import { analyze, generate, validPuzzle, verify } from './engine';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Futoshiki level ${puzzle.difficulty}, seed ${seed} matches the Go fixture`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const { filled, total, solved, edges } = analyze(puzzle, puzzle.givens);
    expect(filled).toBe(0);
    const { size: n, givens } = puzzle;
    expect(total).toBeGreaterThanOrEqual(Math.ceil((2 * n * n) / 3));
    for (let i = 0; i < n; i++) {
      expect(givens.slice(i * n, (i + 1) * n)).toContain(0);
      expect(givens.filter((_, j) => j % n === i)).toContain(0);
    }
    expect(solved).toBe(false);
    expect(edges.every((edge) => edge.status === 'pending')).toBe(true);
    expect(
      analyze(puzzle, solution).edges.every((e) => e.status === 'satisfied'),
    ).toBe(true);
  });
}

const clues = {
  difficulty: 1,
  size: 4,
  givens: [...Array(15).fill(0), 3],
  inequalities: [
    { cell: 0, op: '<' },
    { cell: 0, op: '^' },
    { cell: 6, op: '>' },
    { cell: 6, op: 'v' },
  ],
};
const square = [1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3];

test('validates the public clues independently and marks both ends of each bad comparison', () => {
  expect(verify(clues, square)).toBe(true);
  expect(verify(clues, [1, 4, 3, 2, 4, 3, 2, 1, 3, 2, 1, 4, 2, 1, 4, 3])).toBe(
    true,
  );
  expect(verify(clues, [1, 3, 2, 4, 3, 2, 4, 1, 2, 4, 1, 3, 4, 1, 3, 2])).toBe(
    false,
  );
  for (const [cell, op, other] of [
    [0, '>', 1],
    [0, 'v', 4],
    [6, '<', 7],
    [6, '^', 10],
  ]) {
    const invalid = analyze({ ...clues, inequalities: [{ cell, op }] }, square);
    expect(invalid.solved).toBe(false);
    expect(invalid.edges[0].status).toBe('violated');
    expect(invalid.conflicts).toEqual(new Set([cell, other]));
  }
  const grid = clues.givens.slice();
  for (const i of [3, 7, 12, 13]) grid[i] = 3;
  const partial = analyze(clues, grid);
  expect(partial.duplicates).toEqual(new Set([3, 7, 12, 13, 15]));
  expect(partial.conflicts).toEqual(partial.duplicates);
  expect(partial.solved).toBe(false);
  const twoSigns = { ...clues, inequalities: clues.inequalities.slice(0, 2) };
  expect(
    verify(twoSigns, [1, 2, 2, 4, 2, 3, 3, 1, 3, 4, 4, 2, 4, 1, 1, 3]),
  ).toBe(false);
  expect(
    verify(twoSigns, [1, 2, 3, 4, 2, 3, 4, 1, 2, 3, 4, 1, 4, 1, 2, 3]),
  ).toBe(false);
});

test('malformed levels, edge coordinates, dimensions and digits cannot solve a puzzle', () => {
  for (const [d, seed] of [
    [0, 42],
    [4, 42],
    [1.5, 42],
    [1, -1],
    [2, 2 ** 32],
  ])
    expect(generate(d, seed)).toBeNull();
  for (const inequalities of [
    [],
    [null],
    [{ cell: -1, op: '<' }],
    [{ cell: 3, op: '>' }],
    [{ cell: 12, op: '^' }],
    [{ cell: 1, op: '=' }],
    [
      { cell: 1, op: 'v' },
      { cell: 1, op: '^' },
    ],
  ])
    expect(validPuzzle({ ...clues, inequalities })).toBe(false);
  for (const change of [
    { size: 5 },
    { difficulty: 2 },
    { givens: [] },
    { givens: square },
  ])
    expect(verify({ ...clues, ...change }, square)).toBe(false);
  for (const digit of [0, -1, 5, 1.5, '1', null, undefined, false, [1]]) {
    const grid = square.slice();
    grid[0] = digit;
    expect(verify(clues, grid)).toBe(false);
  }
  expect(verify(clues, null)).toBe(false);
  expect(
    verify(clues, [
      square.slice(0, 4),
      null,
      square.slice(8, 12),
      square.slice(12),
    ]),
  ).toBe(false);
  expect(verify(clues, square.slice(1))).toBe(false);
  expect(verify(clues, [...square, 1])).toBe(false);
});

test('contradictory fixed digits cannot open an unplayable puzzle', () => {
  for (const prefix of [
    [2, 0, 2],
    [2, 0, 0, 0, 2],
    [3, 2],
    [3, 0, 0, 0, 2],
    [4],
    [0, 1],
    [-1],
    [0, 5],
  ]) {
    const givens = [...prefix, ...clues.givens.slice(prefix.length)];
    expect(validPuzzle({ ...clues, givens })).toBe(false);
  }
});

test('registered once in puzzles with three level labels, lazy page and custom SVG', () => {
  expect(GAME_ORDER.filter((key) => key === 'futoshiki')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('futoshiki')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).futoshiki).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).futoshiki).toEqual([
    'games.futoshiki.easy',
    'games.futoshiki.medium',
    'games.futoshiki.hard',
  ]);
  expect(GAME_PAGES.futoshiki).toBeDefined();
  expect(GAME_ICONS.futoshiki).toBe(FutoshikiIcon);
  let tree;
  act(() => {
    tree = create(<FutoshikiIcon />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function renderGame(props) {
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
        <FutoshikiGame ready symbol='✦' {...props} />
      </I18nextProvider>,
    );
  });
  const button = (label) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes('games.futoshiki.' + label));
  const cells = () =>
    tree.root
      .findAllByType('button')
      .filter((node) => node.props.className?.includes('futo-cell'));
  return {
    root: tree.root,
    button,
    cells,
    click: async (label) => act(async () => button(label).props.onClick()),
    select: (i) => act(() => cells()[i].props.onClick()),
    digit: (d) =>
      act(() =>
        tree.root
          .findByProps({ className: 'futo-keypad' })
          .findAllByType('button')
          [d - 1].props.onClick(),
      ),
    key: (key, props = {}) =>
      act(() =>
        tree.root
          .findByType('section')
          .props.onKeyDown({ key, preventDefault() {}, ...props }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('selects a difficulty, rejects mismatched responses and starts with locked givens', async () => {
  const seen = [];
  const game = renderGame({
    onStart: async (d) => {
      seen.push(d);
      return {
        data: {
          ...(seen.length === 1 ? clues : vectors.boards[6].puzzle),
          session_id: 17,
        },
      };
    },
  });
  await game.click('hard');
  await game.click('start');
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.futoshiki.invalid',
  ]);
  expect(game.cells()).toHaveLength(0);
  await game.click('start');
  expect(seen).toEqual([3, 3]);
  expect(game.cells()).toHaveLength(36);
  expect(game.cells()[0].props.disabled).toBe(true);
  expect(game.cells()[0].children).toEqual(['6']);
  game.select(0);
  game.digit(2);
  expect(game.cells()[0].children).toEqual(['6']);
  expect(game.cells()[1].children).toEqual(['2']);
  game.unmount();
});

test('keyboard and keypad edits update comparisons, duplicate highlights, notes, and undo together', async () => {
  const game = renderGame({
    onStart: async () => ({ data: { ...clues, session_id: 24 } }),
  });
  await game.click('start');
  const signs = () =>
    game.root
      .findAllByType('span')
      .filter((node) => node.props.className?.startsWith('futo-sign'));
  expect(signs().map((sign) => sign.children[0])).toEqual(['<', '∧', '>', '∨']);
  game.key('p');
  game.digit(3);
  game.key('2');
  expect(game.cells()[0].props['aria-label']).toContain('2 3');
  game.digit(3);
  game.key('ArrowRight');
  await game.click('pencil');
  game.key('2');
  expect(game.cells()[0].children).toEqual([]);
  game.key('z', { ctrlKey: true });
  expect(game.cells()[0].props['aria-label']).toContain(
    'games.futoshiki.notes 2',
  );
  game.key('2');
  game.key('ArrowLeft');
  game.digit(4);
  expect(signs()[0].props.className).toContain('is-violated');
  expect(game.cells()[0].props['aria-invalid']).toBe(true);
  expect(game.cells()[1].props['aria-invalid']).toBe(true);
  game.key('1');
  expect(signs()[0].props.className).toContain('is-satisfied');
  game.key('ArrowDown');
  game.digit(1);
  expect(game.cells()[0].props['aria-label']).toContain(
    'games.futoshiki.duplicate',
  );
  expect(game.cells()[4].props['aria-invalid']).toBe(true);
  game.key('3');
  expect(signs()[1].props.className).toContain('is-satisfied');
  expect(game.cells().every((cell) => !cell.props['aria-invalid'])).toBe(true);
  await game.click('reset');
  expect(game.cells()[0].children).toEqual([]);
  expect(game.cells()[15].children).toEqual(['3']);
  await game.click('undo');
  expect(game.cells()[4].children).toEqual(['3']);
  game.key('Backspace');
  expect(game.cells()[4].children).toEqual([]);
  expect(signs()[1].props.className).toContain('is-pending');
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('starting over needs confirmation and a corrupted draft cannot overwrite a given', async () => {
  const saved = [];
  const game = renderGame({
    onStart: async () => {
      throw Error('unconfirmed start');
    },
    onResume: async () => ({
      data: { ...clues, session_id: 27 },
      marks: { grid: Array(16).fill(1), notes: [7], selected: 15 },
    }),
    onProgress: (id, draft) => saved.push({ id, ...draft }),
  });
  await game.click('start');
  expect(game.button('confirm')).toBeDefined();
  await game.click('cancel');
  await game.click('resume');
  expect(saved.at(-1)).toEqual({
    id: 27,
    grid: clues.givens,
    notes: Array(16).fill(0),
    selected: 0,
  });
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('restores valid notes, submits only a complete legal grid and freezes retries', async () => {
  const sent = [];
  const game = renderGame({
    onResume: async () => ({
      data: { ...clues, session_id: 28 },
      marks: { grid: [0, ...square.slice(1)], notes: [5], selected: 0 },
    }),
    onFinish: async (body) => {
      sent.push(body);
      if (sent.length === 1) return { network: true, error: 'offline' };
      if (sent.length === 2) return { limited: true, error: 'limited' };
      return { data: { session_id: 28, score: 1, reward: 0 } };
    },
  });
  await game.click('resume');
  expect(game.cells()[0].props['aria-label']).toContain('1 3');
  game.key('4');
  expect(game.button('finish')).toBeUndefined();
  game.key('1');
  await game.click('finish');
  for (const error of ['offline', 'limited']) {
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([error]);
    expect(game.button('undo').props.disabled).toBe(true);
    game.key('Delete');
    expect(game.cells()[0].children).toEqual(['1']);
    await game.click('retry');
  }
  const body = { session_id: 28, difficulty: 1, grid: square };
  expect(sent).toEqual([body, body, body]);
  expect(game.button('retry')).toBeUndefined();
  expect(game.button('again')).toBeDefined();
  await game.click('again');
  expect(game.cells()).toHaveLength(0);
  game.unmount();
});
