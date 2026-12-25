import { expect, test } from 'bun:test';
import { DIRECTION, SnakeGame, isTurn } from './engine';

test('accepts perpendicular turns and rejects an immediate reversal', () => {
  expect(isTurn(DIRECTION.RIGHT, DIRECTION.UP)).toBe(true);
  expect(isTurn(DIRECTION.RIGHT, DIRECTION.LEFT)).toBe(false);
});

test('marks the wall collision on the final step', () => {
  const game = new SnakeGame(1);

  for (let i = 0; i < 16; i++) game.step();

  expect(game.steps).toBe(16);
  expect(game.over).toBe(true);
});
