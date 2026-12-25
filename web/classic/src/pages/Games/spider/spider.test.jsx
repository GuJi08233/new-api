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
import { expect, test } from 'bun:test';
import golden from '../../../../../../pkg/spider/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import {
  applyAction,
  canDeal,
  canMove,
  canUndo,
  createGame,
  hint,
  isWon,
  points,
  runLength,
} from './engine';
import Board from './Board';

for (const { difficulty, seed, actions, checkpoints } of golden) {
  test(
    'Go and JS replay a complete win with reveals, deals, collections and undos · ' +
      difficulty,
    () => {
      let game = createGame(difficulty, seed);
      let step = 0;
      for (const checkpoint of checkpoints) {
        while (step < checkpoint.step) {
          expect(isWon(game)).toBe(false);
          const next = applyAction(game, actions[step]);
          expect(next).not.toBe(game);
          if (actions[step].type === 'undo') expect(next).toBe(game.previous);
          game = next;
          step++;
        }
        const { previous, ...position } = game;
        expect(position, 'step ' + step).toEqual(checkpoint.position);
        expect(points(game)).toBe(position.completed.length * 100);
      }
      expect(step).toBe(actions.length);
      expect(points(game)).toBe(800);
      expect(isWon(game)).toBe(true);
      expect(canUndo(game)).toBe(false);
      expect(hint(game)).toBeNull();
      expect(applyAction(game, { type: 'undo' })).toBe(game);
    },
  );
}

test('each deal uses the correct deck and five stock rows in column order', () => {
  expect(() => createGame(0, 42)).toThrow();
  expect(() => createGame(3, 42)).toThrow();
  for (const seed of [-1, 1.5, 0x100000000, null]) {
    expect(() => createGame(1, seed)).toThrow();
  }
  for (const difficulty of [1, 2]) {
    let game = createGame(difficulty, 42);
    expect(game.tableau.map((pile) => pile.length)).toEqual([
      6, 6, 6, 6, 5, 5, 5, 5, 5, 5,
    ]);
    expect(game.hidden).toEqual([5, 5, 5, 5, 4, 4, 4, 4, 4, 4]);
    const cards = [...game.tableau.flat(), ...game.stock];
    expect(cards).toHaveLength(104);
    for (let card = 1; card <= difficulty * 13; card++) {
      expect(cards.filter((n) => n === card)).toHaveLength(8 / difficulty);
    }
    for (let i = 0; i < 5; i++) {
      expect(canDeal(game)).toBe(true);
      const next = applyAction(game, { type: 'deal' });
      expect(next.tableau.map((pile) => pile.at(-1))).toEqual(
        game.stock.slice(0, 10),
      );
      expect(next.stock).toEqual(game.stock.slice(10));
      game = next;
    }
    expect(canDeal(game)).toBe(false);
    expect(applyAction(game, { type: 'deal' })).toBe(game);
  }
});

test('only a face-up single-suit run moves together, even onto a different suit', () => {
  const game = createGame(2, 0);
  game.tableau = [
    [10, 9, 21, 20],
    [9],
    [],
    [14, 13],
    [6, 5, 4],
    [5, 3],
    [],
    [],
    [],
    [],
  ];
  game.hidden = [1, 0, 0, 0, 1, 0, 0, 0, 0, 0];
  expect(runLength(game, -1)).toBe(0);
  expect(runLength(game, 10)).toBe(0);
  expect(runLength(game, 0)).toBe(2);
  expect(runLength(game, 3)).toBe(1);
  expect(runLength(game, 4)).toBe(2);
  expect(runLength(game, 5)).toBe(1);
  expect(canMove(game, 0, 2, 2)).toBe(true);
  expect(canMove(game, 0, 2, 3)).toBe(false);
  expect(canMove(game, 4, 2, 3)).toBe(false);
  expect(canDeal(game)).toBe(false);
  expect(applyAction(game, { type: 'deal' })).toBe(game);
  const next = applyAction(game, { type: 'move', from: 0, to: 1, count: 2 });
  expect(next.tableau[1]).toEqual([9, 21, 20]);
  expect(next.tableau[0]).toEqual([10, 9]);
  expect(game.tableau[0]).toEqual([10, 9, 21, 20]);
  expect(applyAction(next, { type: 'undo' })).toBe(game);
});

test('a deal clears both suits in column order but leaves a mixed K–A run and undo restores the whole turn', () => {
  const game = createGame(2, 42);
  game.tableau = Array.from({ length: 10 }, () => [7]);
  game.tableau[0] = [9, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  game.tableau[1] = [26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15];
  game.tableau[2] = [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  game.hidden.fill(0);
  game.hidden[0] = 1;
  game.stock = [1, 14, 14, 6, 7, 8, 9, 10, 11, 12];
  const before = structuredClone(game);
  const next = applyAction(game, { type: 'deal' });
  expect(next.completed).toEqual([0, 1]);
  expect(next.tableau[0]).toEqual([9]);
  expect(next.tableau[1]).toEqual([]);
  expect(next.tableau[2]).toEqual([...before.tableau[2], 14]);
  expect(next.hidden[0]).toBe(0);
  expect(points(next)).toBe(200);
  expect(applyAction(next, { type: 'undo' })).toEqual(before);
});

test('invalid actions do not advance play or consume undo history', () => {
  const game = createGame(1, 0);
  const move = { type: 'move', from: 1, to: 2, count: 1 };
  for (const action of [
    null,
    {},
    { type: 'undo' },
    { type: 'finish' },
    { type: 'deal', count: 0 },
    { ...move, from: -1 },
    { ...move, from: null },
    { ...move, to: 10 },
    { ...move, to: 1 },
    { ...move, to: 0 },
    { ...move, count: 0 },
    { ...move, count: 1.5 },
    { ...move, count: 2 },
    { ...move, score: 2 },
  ])
    expect(applyAction(game, action)).toBe(game);
  expect(canUndo(game)).toBe(false);
  expect(game.moves).toBe(0);
});

test('hint prioritizes clearing a suit and ignores hidden cards and the stock order', () => {
  const game = createGame(2, 45);
  game.tableau[0] = [22, 1];
  game.hidden[0] = 1;
  game.tableau[1] = [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  game.hidden[1] = 0;
  const move = { type: 'move', from: 0, to: 1, count: 1 };
  expect(hint(game)).toEqual(move);
  game.stock.reverse();
  game.tableau[0][0] = 24;
  expect(hint(game)).toEqual(move);
  expect(hint(game, { from: 0, count: 1 })).toEqual(move);
  const next = applyAction(game, move);
  expect(next.tableau[1]).toEqual([]);
  expect(next.hidden[0]).toBe(0);
  expect(points(next)).toBe(100);
  expect(applyAction(next, { type: 'undo' })).toBe(game);
  const blocked = createGame(1, 0);
  blocked.tableau = Array.from({ length: 10 }, () => [13]);
  blocked.hidden.fill(0);
  expect(hint(blocked)).toEqual({ type: 'deal' });
  blocked.stock = [];
  expect(hint(blocked)).toBeNull();
});

test('hint prefers a deal to immediately emptying the column just filled', () => {
  const game = createGame(1, 0);
  game.tableau = [
    [9, 8, 7],
    [],
    [13],
    [13],
    [13],
    [13],
    [13],
    [13],
    [13],
    [13],
  ];
  game.hidden.fill(0);
  const filled = applyAction(game, { type: 'move', from: 0, to: 1, count: 2 });
  expect(hint(filled)).toEqual({ type: 'deal' });
});

test('Spider is registered once in cards with both difficulty tiers', async () => {
  const { GAME_PAGES, GAME_ICONS } = await import('../registry');
  const t = (key) => key;
  expect(GAME_ORDER.filter((key) => key === 'spider')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('spider')).map(
      (section) => section.key,
    ),
  ).toEqual(['cards']);
  expect(getGameLevelNames(t).spider).toEqual([
    'games.spider.oneSuit',
    'games.spider.twoSuits',
  ]);
  expect(getGameMetaMap(t).spider).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.spider.name',
  });
  expect(GAME_PAGES.spider).toBeDefined();
  expect(GAME_ICONS.spider.displayName).toBe('SpiderIcon');
});

test('board supports selection, target hints, smart moves and shortcuts without a DOM', () => {
  const previous = globalThis.window;
  const keyboard = new EventTarget();
  globalThis.window = keyboard;
  const actions = [];
  const press = (key, props = {}) => {
    act(() => {
      keyboard.dispatchEvent(
        Object.assign(new Event('keydown'), { key, ...props }),
      );
    });
  };
  const move = { type: 'move', from: 1, to: 2, count: 1 };
  let tree;
  try {
    const board = (game) => (
      <Board game={game} onAction={(a) => actions.push(a)} t={(key) => key} />
    );
    const game = createGame(1, 0);
    act(() => {
      tree = create(board(game));
    });
    const column = (index) => tree.root.findByProps({ 'data-column': index });
    const click = (index) =>
      act(() =>
        column(index)
          .findByProps({ className: 'spider-card spider-top' })
          .props.onClick(),
      );
    expect(
      tree.root.findAllByProps({ className: 'spider-column' }),
    ).toHaveLength(10);
    expect(
      tree.root.findAllByProps({ className: 'spider-card spider-top' }),
    ).toHaveLength(10);
    click(1);
    expect(actions).toHaveLength(0);
    expect(column(2).props['data-target']).toBe(true);
    expect(column(0).props['data-target']).toBeUndefined();
    click(2);
    expect(actions).toEqual([move]);
    press('h');
    expect(column(2).props['data-hint']).toBe(true);
    press('Escape');
    expect(column(2).props['data-target']).toBeUndefined();
    press('2');
    press('3');
    press('d', { repeat: true });
    press('d', { ctrlKey: true });
    press('u');
    press('D');
    act(() =>
      tree.root
        .findByProps({ className: 'spider-tools' })
        .findAllByType('button')[2]
        .props.onClick(),
    );
    click(1);
    act(() => tree.update(board(applyAction(game, move))));
    press('z', { ctrlKey: true, shiftKey: true });
    press('z', { ctrlKey: true });
    expect(actions).toEqual([
      move,
      move,
      { type: 'deal' },
      move,
      { type: 'undo' },
    ]);
  } finally {
    if (tree) act(() => tree.unmount());
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('dragging a visible run to an empty column logs one move, while cancel and stray pointers do nothing', () => {
  const { difficulty, seed, actions } = golden[0];
  const game = actions
    .slice(0, 19)
    .reduce(applyAction, createGame(difficulty, seed));
  const log = [];
  let tree;
  try {
    act(() => {
      tree = create(
        <Board game={game} onAction={(a) => log.push(a)} t={(key) => key} />,
      );
    });
    const grid = tree.root.findByProps({ className: 'spider-columns' });
    const source = tree.root
      .findByProps({ 'data-column': 0 })
      .findAllByType('button')
      .at(-4);
    const dest = tree.root.findByProps({ 'data-column': 5 });
    expect(
      tree.root.findByProps({ className: 'spider-stock' }).props.disabled,
    ).toBe(true);
    expect(dest.findByType('button').props.disabled).toBe(true);
    const hit = { dataset: { column: '5' } };
    const surface = {
      style: { setProperty() {} },
      contains: (element) => element === hit,
      ownerDocument: { elementFromPoint: () => ({ closest: () => hit }) },
    };
    const start = {
      button: 0,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
      currentTarget: { setPointerCapture() {} },
    };
    const drag = {
      pointerId: 1,
      clientX: 160,
      clientY: 50,
      currentTarget: surface,
    };
    act(() => source.props.onPointerDown(start));
    act(() => grid.props.onPointerMove(drag));
    expect(dest.props['data-target']).toBe(true);
    act(() => grid.props.onPointerCancel({ ...drag, type: 'pointercancel' }));
    expect(log).toHaveLength(0);
    expect(dest.props['data-target']).toBeUndefined();
    act(() => source.props.onPointerDown(start));
    act(() => grid.props.onPointerMove(drag));
    act(() =>
      grid.props.onPointerUp({ ...drag, type: 'pointerup', pointerId: 2 }),
    );
    expect(log).toHaveLength(0);
    act(() => grid.props.onPointerUp({ ...drag, type: 'pointerup' }));
    let suppressed = false;
    grid.props.onClickCapture({
      detail: 1,
      stopPropagation: () => {
        suppressed = true;
      },
    });
    expect(suppressed).toBe(true);
    expect(log).toEqual([{ type: 'move', from: 0, to: 5, count: 4 }]);
  } finally {
    if (tree) act(() => tree.unmount());
  }
});
