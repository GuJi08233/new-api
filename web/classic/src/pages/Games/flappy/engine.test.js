import { expect, test } from 'bun:test';
import {
  BIRD_HEIGHT,
  FlapRecorder,
  FlappyGame,
  GROUND_Y,
  SCALE,
} from './engine';

test('records the first flap at tick zero and advances one logical tick', () => {
  const game = new FlappyGame(1);
  const recorder = new FlapRecorder();

  recorder.record(game.ticks);
  game.tick(true);

  expect(recorder.flaps).toEqual([0]);
  expect(game.ticks).toBe(1);
  expect(game.flaps).toBe(1);
});

test('ends on the ground boundary during the same logical tick', () => {
  const game = new FlappyGame(1);
  game.tick(true);
  game.y = GROUND_Y * SCALE - BIRD_HEIGHT * SCALE + 1;
  game.vy = 1000;

  game.tick(false);

  expect(game.over).toBe(true);
});
