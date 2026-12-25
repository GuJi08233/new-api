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

import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/bubble/testdata/golden.json';
import { createGame, MAX_SHOTS, replay, shoot, trace } from './engine';
import { createRenderer } from './canvas';

for (const { seed, turns } of vectors) {
  test('matches every Go state for seed ' + seed, () => {
    const g = createGame(seed);
    const shots = [];
    for (const { shot, board, ...expected } of turns) {
      shots.push(shot);
      expect(shoot(g, shot)).not.toBeNull();
      expect(g).toEqual({ ...expected, board: board.split('').map(Number) });
    }
    expect(replay(seed, shots)).toEqual(g);
    if (g.over) expect(replay(seed, [...shots, 90])).toBeNull();
  });
}

test('only signed integer angles with a valid swap flag can be replayed', () => {
  for (const shots of [
    null,
    [],
    [0],
    [null],
    ['90'],
    [91.5],
    [14],
    [-14],
    [-166],
    [166],
    [NaN],
    Array(MAX_SHOTS + 1).fill(90),
  ]) {
    expect(replay(39, shots)).toBeNull();
  }
  const g = createGame(39);
  const { current, next } = g;
  const shot = shoot(g, -90);
  expect(shot.color).toBe(next);
  expect(g.current).toBe(current);
});

test('one reflection predicts the exact contact and socket without changing the game', () => {
  const g = createGame(39);
  const preview = trace(g, 45);
  expect(preview.guide).toEqual([
    [4000, 11200],
    [7500, 7700],
    [3758, 3958],
  ]);
  expect(preview.visible).toBe(true);
  expect(preview.cell).toBe(35);
  const shallow = trace(g, 165);
  expect(shallow.visible).toBe(false);
  expect(shallow.guide).toEqual([
    [4000, 11200],
    [500, 10261],
    [7500, 8385],
  ]);
  expect(g).toEqual(createGame(39));
  const actual = shoot(g, 45);
  expect(actual.path.slice(-2)).toEqual(preview.guide.at(-1));
  expect(g.board[preview.cell]).toBe(actual.color);
});

test('islands fall for double points and a five-shot combo clears into the next round', () => {
  const g = replay(39, [90, -101]);
  const hit = shoot(g, 102);
  expect(hit.popped).toHaveLength(10);
  expect(hit.dropped).toHaveLength(11);
  expect(g.score).toBe(30 + 2 * (10 * 10 + 20 * 11));
  expect(g.misses).toBe(1);
  for (const code of [-105, 86, 75]) shoot(g, code);
  expect(g).toMatchObject({
    score: 1650,
    round: 2,
    misses: 0,
    combo: 5,
    over: false,
  });
  expect(g.board.filter(Boolean)).toHaveLength(30);
});

const motion = Object.assign(new EventTarget(), { matches: false });
function canvasNode() {
  const ctx = {
    setTransform() {},
    clearRect() {},
    drawImage() {},
    strokeText() {},
    fillText() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    rect() {},
    stroke() {},
    fill() {},
    setLineDash() {},
    save() {},
    restore() {},
    rotate() {},
    translate() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  return {
    ownerDocument: {
      defaultView: { matchMedia: () => motion },
      createElement: () => ({ getContext: () => ({ ...ctx }) }),
    },
    getContext: () => ctx,
    focus() {},
  };
}

test('oversized bursts reuse a bounded pool, expire and respect reduced motion', () => {
  const canvas = canvasNode();
  const { impact, draw } = createRenderer(canvas);
  const before = replay(39, [90, -101]);
  const next = { ...before, board: before.board.slice() };
  const result = shoot(next, 102);
  const control = { angle: 90, swapped: false };
  let drawings = 0;
  const count = () => drawings++;
  const ctx = canvas.getContext('2d');
  ctx.arc = count;
  ctx.drawImage = count;
  draw(next, control, null, 0, true);
  const base = drawings;
  for (let n = 0; n < 5; n++) impact(before, { result, next }, 0);
  drawings = 0;
  expect(draw(next, control, null, 40, true)).toBe(true);
  expect(drawings - base).toBe(144);
  expect(draw(next, control, null, 1000, true)).toBe(false);
  impact(before, { result, next }, 1000);
  motion.matches = true;
  try {
    drawings = 0;
    expect(draw(next, control, null, 1100, true)).toBe(false);
    expect(drawings).toBe(base);
  } finally {
    motion.matches = false;
  }
});

const i18n = i18next.createInstance();
const post = mock(async () => ({ data: { session_id: 77, seed: 39 } }));
const beginSession = mock();
const send = mock(async (body) => ({
  data: { score: body.score, balance: 0, best_score: body.score },
}));
let Bubble,
  registry,
  constants,
  frame = null,
  snapshot;
const originalFrame = globalThis.requestAnimationFrame;
const originalCancel = globalThis.cancelAnimationFrame;

beforeAll(async () => {
  // Import the page and registry only after isolating all browser/Semi dependencies.
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Banner: () => null,
  }));
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <>{children}</>,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: {}, patch: () => {} }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    PlayTurnstile: () => null,
    usePlayTurnstile: () => ({ ready: true, take: () => '' }),
  }));
  mock.module('../common/usePendingReplay', () => ({
    usePendingReplay: (game, options) => {
      snapshot = options.snapshot;
      return { pending: [], hasPending: () => false, beginSession, send };
    },
  }));
  mock.module('../common/skill', () => ({
    SkillSide: () => null,
    playSkillFeedback: () => {},
    skillResultMessage: () => null,
  }));
  mock.module('../common/api', () => ({
    gamePost: post,
    withTurnstile: (url) => url,
  }));
  mock.module('../common/sound', () => ({ playSound: () => {} }));
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  globalThis.requestAnimationFrame = (callback) => {
    frame = (now) => {
      frame = null;
      callback(now);
    };
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    frame = null;
  };
  ({ default: Bubble } = await import('./index'));
  registry = await import('../registry');
  constants = await import('../../../constants/game.constants');
});
afterAll(() => {
  globalThis.requestAnimationFrame = originalFrame;
  globalThis.cancelAnimationFrame = originalCancel;
  mock.restore();
});

test('arcade exposes a single lazy skill page with its own icon', () => {
  const { GAME_ORDER, GAME_SECTIONS, getGameMetaMap } = constants;
  expect(GAME_ORDER.filter((k) => k === 'bubble')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('bubble')).map((s) => s.key),
  ).toEqual(['arcade']);
  expect(getGameMetaMap((k) => k).bubble).toMatchObject({
    kind: 'skill',
    score: 'points',
    name: 'games.bubble.name',
  });
  expect(registry.GAME_PAGES.bubble).toBeDefined();
  expect(registry.GAME_ICONS.bubble.displayName).toBe('BubbleIcon');
});

async function startGame() {
  send.mockClear();
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Bubble />
      </I18nextProvider>,
      { createNodeMock: canvasNode },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  await act(async () => buttons()[0].props.onClick());
  const canvas = () => tree.root.findByType('canvas').props;
  const key = (code) => canvas().onKeyDown({ code, preventDefault() {} });
  return { canvas, buttons, key, close: () => act(() => tree.unmount()) };
}

test('stationary aim sleeps, preference changes cancel motion and unmount releases the pending shot', async () => {
  const { key, close } = await startGame();
  try {
    expect(frame).toBeNull();
    act(() => key('ArrowRight'));
    act(() => frame(performance.now()));
    expect(frame).toBeNull();
    const start = performance.now();
    act(() => key('Enter'));
    act(() => frame(start));
    expect(typeof frame).toBe('function');
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    act(() => frame(start + 16));
    expect(frame).toBeNull();
    expect(snapshot()).toBeNull();
  } finally {
    close();
    motion.matches = false;
  }
  motion.dispatchEvent(new Event('change'));
  expect(frame).toBeNull();
});

test('keyboard and button swaps submit parity once, reject double fire and retry the identical log', async () => {
  const { key, buttons, close } = await startGame();
  try {
    expect(post.mock.calls.at(-1)[0]).toBe('/api/game/bubble/start');
    expect(beginSession).toHaveBeenCalledWith(77);
    act(() => {
      key('Space');
      key('KeyS');
      key('Enter');
      key('Enter');
    });
    expect(buttons()[1].props.disabled).toBe(true);
    act(() => frame(performance.now() + 500));
    expect(snapshot()).toEqual({ session_id: 77, shots: [90], score: 0 });
    act(() => {
      for (let i = 0; i < 11; i++) key('ArrowLeft');
      buttons()[0].props.onClick();
      key('ArrowUp');
    });
    act(() => frame(performance.now() + 500));
    expect(typeof frame).toBe('function');
    act(() => frame(performance.now() + 1500));
    expect(frame).toBeNull();
    const body = { session_id: 77, shots: [90, -101], score: 30 };
    expect(snapshot()).toEqual(body);
    send.mockResolvedValueOnce({ network: true, error: 'offline' });
    await act(async () => buttons()[1].props.onClick());
    await act(async () => buttons()[0].props.onClick());
    expect(send.mock.calls).toEqual([[body], [body]]);
  } finally {
    close();
  }
});

test('touch drag uses the release angle, while pointer cancellation never shoots', async () => {
  const { canvas, key, close } = await startGame();
  const target = {
    focus() {},
    setPointerCapture: mock(),
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 400, height: 600 }),
  };
  const event = {
    pointerId: 5,
    button: 0,
    pointerType: 'touch',
    currentTarget: target,
    clientX: 200,
    clientY: 250,
  };
  const down = { ...event, type: 'pointerdown' };
  const up = { ...event, type: 'pointerup', clientX: 340, clientY: 420 };
  try {
    act(() => {
      canvas().onPointerDown(down);
      canvas().onPointerCancel(event);
      canvas().onPointerUp(up);
    });
    expect(frame).toBeNull();
    act(() => {
      key('KeyS');
      canvas().onPointerDown(down);
      canvas().onPointerMove({ ...event, type: 'pointermove', clientX: 300 });
      canvas().onPointerUp(up);
    });
    expect(target.setPointerCapture).toHaveBeenCalledWith(5);
    act(() => frame(performance.now() + 600));
    expect(snapshot()).toEqual({ session_id: 77, shots: [-45], score: 0 });
  } finally {
    close();
  }
});

test('crossing the warning line auto-settles and stops rendering', async () => {
  post.mockResolvedValueOnce({ data: { session_id: 52, seed: 0 } });
  const { key, close } = await startGame();
  try {
    for (let i = 0; i < 7; i++) {
      act(() => key('Enter'));
      await act(async () => frame(performance.now() + 500));
    }
    expect(send.mock.calls).toEqual([
      [{ session_id: 52, shots: Array(7).fill(90), score: 0 }],
    ]);
    expect(frame).toBeNull();
  } finally {
    close();
  }
});
