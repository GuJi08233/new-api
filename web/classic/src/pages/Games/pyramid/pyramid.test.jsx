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

import { expect, test } from 'bun:test';
import golden from '../../../../../../pkg/pyramid/testdata/golden.json';
import {
  HARD,
  MAX_ACTIONS,
  PYRAMID_CARDS,
  STOCK,
  WASTE,
  applyAction,
  canPair,
  createGame,
  exposed,
  isWon,
  legalTargets,
  replay,
  hint,
} from './engine';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';

for (const [index, deal] of golden.deals.entries()) {
  test(`Go and JS replay certified ${deal.difficulty} deal ${deal.seed}`, () => {
    const game = createGame(deal.seed, deal.difficulty);
    const { seed, difficulty, ...initial } = golden.positions[index];
    expect([seed, difficulty]).toEqual([deal.seed, deal.difficulty]);
    expect(game).toMatchObject(initial);
    let current = game;
    for (const action of deal.actions) {
      const next = applyAction(current, action);
      expect(next).not.toBe(current);
      current = next;
    }
    expect(isWon(current)).toBe(true);
    expect(current.pyramid.filter(Boolean)).toHaveLength(0);
    expect(current.actions).toBe(deal.moves);
    expect(current).toMatchObject(deal.final);
    expect(replay(deal.seed, deal.difficulty, deal.actions)).toMatchObject({
      ...deal.final,
      won: true,
    });
    expect(
      replay(seed, difficulty, [...deal.actions, { type: 'draw' }]),
    ).toBeNull();
  });
}

test('uses one standard deck and protects covered cards', () => {
  const game = createGame(0x12345678, HARD);
  expect(game.pyramid).toHaveLength(PYRAMID_CARDS);
  expect(game.stock).toHaveLength(24);
  expect(new Set([...game.pyramid, ...game.stock]).size).toBe(52);
  expect(exposed(game, 21)).toBe(true);
  expect(exposed(game, 0)).toBe(false);
  expect(canPair(game, 0, 1)).toBe(false);
  expect(legalTargets(game, 0)).toEqual([]);
});

test('rejects invalid actions without changing the game', () => {
  const game = createGame(7, HARD);
  for (const action of [
    { type: 'pair', a: 0, b: 1 },
    { type: 'remove_king', a: 0 },
    { type: 'draw', a: 0 },
    { type: 'remove_king' },
    { type: 'remove_king', a: null },
    { type: 'pair', a: 21, b: 21 },
    { type: 'pair', a: 21, b: WASTE },
    { type: 'pair', a: 23.1, b: STOCK },
    { type: 'pair', a: -3, b: 25 },
    { type: 'pair', a: 22, b: 24, extra: 1 },
    null,
    { type: 'recycle' },
  ]) {
    expect(applyAction(game, action)).toBe(game);
  }
  expect(game.actions).toBe(0);
  expect(replay(7, HARD, [])).toBeNull();
  expect(
    replay(7, HARD, Array(MAX_ACTIONS + 1).fill({ type: 'draw' })),
  ).toBeNull();
});

test('both children must be gone before a matching card can be paired', () => {
  const game = createGame(0, HARD);
  game.pyramid.fill(0);
  Object.assign(game.pyramid, { 15: 1, 21: 13, 22: 7, 23: 6, 24: 12 });
  expect(canPair(game, 22, 24)).toBe(false);
  expect(canPair(game, 15, 24)).toBe(false);
  expect(hint(game, 21)).toEqual({ type: 'remove_king', a: 21 });
  expect(legalTargets(game, 21)).toEqual([]);
  const first = applyAction(game, { type: 'remove_king', a: 21 });
  expect(canPair(first, 15, 24)).toBe(false);
  const second = applyAction(first, { type: 'pair', a: 22, b: 23 });
  expect(canPair(second, 15, 24)).toBe(true);
  expect(applyAction(second, { type: 'pair', a: 24, b: 15 }).won).toBe(true);
});

test('undo restores the board locally and cannot enter a server replay', () => {
  const game = createGame(0, HARD);
  const draw = { type: 'draw' };
  const undo = { type: 'undo' };
  const drawn = applyAction(game, draw);
  expect(drawn.waste).toEqual([game.stock.at(-1)]);
  expect(applyAction(drawn, undo)).toEqual({ ...game, actions: 2 });
  expect(replay(0, HARD, [draw, undo])).toBeNull();
});

test('recycles restore stock order and stop after 2, 1 or 0 passes', () => {
  for (const [level, limit] of [
    [1, 2],
    [2, 1],
    [3, 0],
  ]) {
    const game = createGame(7, level);
    let current = game;
    for (let pass = 0; pass <= limit; pass += 1) {
      expect(current.stock).toEqual(game.stock);
      expect(current.waste).toEqual([]);
      for (let i = 0; i < game.stock.length; i += 1) {
        current = applyAction(current, { type: 'draw' });
      }
      expect(applyAction(current, { type: 'draw' })).toBe(current);
      const next = applyAction(current, { type: 'recycle' });
      if (pass === limit) expect(next).toBe(current);
      else expect(next.recycles).toBe(pass + 1);
      current = next;
    }
  }
});

test('registers the skill page, card section and custom icon', () => {
  expect(GAME_PAGES.pyramid).toBeDefined();
  expect(GAME_ICONS.pyramid.displayName).toBe('PyramidIcon');
  expect(GAME_ORDER.filter((key) => key === 'pyramid')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('pyramid')).map(
      ({ key }) => key,
    ),
  ).toEqual(['cards']);
  expect(getGameMetaMap((key) => key).pyramid).toMatchObject({
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).pyramid).toHaveLength(3);
  expect(STOCK).toBe(-1);
  expect(WASTE).toBe(-2);
});
