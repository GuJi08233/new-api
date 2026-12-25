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
import { act, create } from 'react-test-renderer';
import { expect, test, mock } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import cases from '../../../../../../pkg/colorlines/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import Board from './Board';
import {
  MAX_MOVES,
  newGame,
  place,
  reachable,
  replay,
  scoreForLine,
  SIZE,
} from './engine';

for (const vector of cases) {
  test('shared replay · ' + vector.name, () => {
    let game = newGame(vector.seed);
    const scores = [];
    for (const [from, to] of vector.moves || []) {
      game = place(game, from, to);
      expect(game).not.toBeNull();
      scores.push(game.score);
    }
    expect(scores).toEqual(vector.scores);
    expect(game.board).toEqual(vector.board);
    expect(game.next).toEqual(vector.next);
    expect(game.score).toBe(vector.score);
    expect(game.moves).toBe(vector.moves?.length || 0);
    expect(game.combo).toBe(vector.combo);
    expect(game.bestCombo).toBe(vector.best_combo);
    expect(game.lines).toBe(vector.lines);
    expect(game.over).toBe(vector.over);
    expect(replay(vector.seed, vector.moves || [])).toEqual(game);
  });
}

test('BFS paths and line scoring agree with the public rules', () => {
  const board = Array(81).fill(0);
  board[0] = board[1] = board[2] = board[3] = board[4] = 1;
  board[8] = 1;
  expect(reachable(board, 8, 5)).toBe(true);
  const blocked = board.slice();
  blocked[7] = blocked[17] = 2;
  expect(reachable(blocked, 8, 6)).toBe(false);
  expect(scoreForLine(5)).toBe(10);
  expect(scoreForLine(6)).toBe(18);
  expect(scoreForLine(7)).toBe(28);
  expect(scoreForLine(8)).toBe(40);
  expect(place({ ...newGame(1), board, next: [1, 1, 1] }, 8, 5).score).toBe(18);
});

test('all four line directions clear five gems without consuming the preview', () => {
  for (const [dr, dc] of [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ]) {
    const board = Array(SIZE * SIZE).fill(0);
    for (let offset = -2; offset <= 2; offset++) {
      const row = 4 + dr * offset;
      const col = 4 + dc * offset;
      board[row * SIZE + col] = 1;
    }
    board[4 * SIZE + 4] = 0;
    board[8] = 1;
    const game = place(
      { ...newGame(1), board, next: [2, 3, 4] },
      8,
      4 * SIZE + 4,
    );
    expect(game.score).toBe(10);
    expect(game.lines).toBe(1);
    expect(game.last.cleared).toHaveLength(5);
    expect(game.last.spawned).toEqual([]);
    expect(game.next).toEqual([2, 3, 4]);
  }
});

test('invalid moves do not mutate a game and replay caps the move count', () => {
  const game = newGame(42);
  expect(place(game, -1, 0)).toBeNull();
  expect(place(game, 0, 0)).toBeNull();
  expect(game.moves).toBe(0);
  expect(reachable(Array(80).fill(0), 0, 1)).toBe(false);
  expect(replay(42, [[0, 1, 2]])).toBeNull();
  expect(replay(42, [{ from: 0, to: 1 }])).toBeNull();
  expect(
    replay(
      42,
      Array.from({ length: MAX_MOVES + 1 }, () => [0, 1]),
    ),
  ).toBeNull();
});

test('Board is a standalone React component with reachable-cell feedback', () => {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: {
      en: {
        translation: {
          'games.colorlines.board': 'board',
          'games.colorlines.gemCell': 'gem {{color}} {{row}} {{col}}',
          'games.colorlines.emptyCell': 'empty {{row}} {{col}}',
        },
      },
    },
  });
  const board = Array(81).fill(0);
  board[0] = 1;
  const onMove = mock();
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Board board={board} onMove={onMove} />
      </I18nextProvider>,
    );
  });
  const buttons = tree.root.findAllByType('button');
  act(() => buttons[0].props.onClick());
  expect(buttons[1].props.className).toContain('is-reachable');
  act(() => buttons[1].props.onClick());
  expect(onMove).toHaveBeenCalledWith(0, 1);
  act(() => tree.unmount());
});

test('registry exposes Color Lines in puzzles with a bespoke icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'colorlines')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('colorlines')).map(
      ({ key }) => key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).colorlines).toMatchObject({
    kind: 'skill',
    score: 'points',
  });
  expect(GAME_PAGES.colorlines).toBeDefined();
  const Icon = GAME_ICONS.colorlines;
  let tree;
  act(() => {
    tree = create(<Icon size={32} />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});
