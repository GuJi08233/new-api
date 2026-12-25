import { expect, test } from 'bun:test';
import { HEIGHT, PADDLE_Y, RADIUS, WIDTH, createGame, step } from './engine';

test('clamps the paddle target and bounces a ball crossing the paddle edge', () => {
  const game = createGame(1);
  game.wait = 0;
  game.balls = [{ x: 36, y: PADDLE_Y - RADIUS - 1, vx: 0, vy: 4 }];

  step(game, -100);

  expect(game.paddle).toBe(36);
  expect(game.balls[0].vy).toBe(-4);
});

test('ends immediately when the last ball is lost', () => {
  const game = createGame(1);
  game.wait = 0;
  game.lives = 1;
  game.balls = [{ x: 100, y: HEIGHT + RADIUS, vx: 0, vy: 1 }];

  step(game, 100);

  expect(game.lives).toBe(0);
  expect(game.over).toBe(true);
});
