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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import vectors from '../../../../../../pkg/ballz/testdata/golden.json';
import {
  aimPath,
  createGame,
  launch,
  MAX_TURNS,
  recall,
  replay,
  step,
} from './engine';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';

for (const { seed, angles, board, ...expected } of vectors) {
  test(`Go replay parity for seed ${seed} over ${angles.length} volleys`, () => {
    const g = replay(seed, angles);
    expect(g).toMatchObject(expected);
    expect([...g.board]).toEqual(board);
    if (expected.over) expect(replay(seed, [...angles, 0])).toBeNull();
  });
}

test('rejects invalid angle lists and a second launch during flight', () => {
  for (const invalid of [
    [],
    [null],
    [1.5],
    ['0'],
    [-79],
    [79],
    Array(MAX_TURNS + 1).fill(0),
  ]) {
    expect(replay(1, invalid)).toBeNull();
  }
  const g = createGame(1);
  expect(launch(g, 0)).toBe(true);
  expect(launch(g, 1)).toBe(false);
  expect(g.ticks).toBe(0);
});

test('staggered launch and bonus balls take effect on separate turns', () => {
  const g = createGame(0);
  g.board.fill(0);
  g.board[45] = -1;
  g.board[38] = 3;
  g.balls = 2;
  launch(g, 0);
  const hits = [];
  const onHit = (i, hp) => hits.push([i, hp]);
  for (let i = 0; i < 7; i++) step(g, onHit);
  expect(g.active).toBe(1);
  step(g, onHit);
  expect(g.active).toBe(2);
  while (g.flying) step(g, onHit);
  expect(hits).toEqual([
    [45, -1],
    [38, 3],
    [38, 2],
  ]);
  expect(g.ticks).toBe(66);
  expect(g.board[45]).toBe(1);
  expect(g.balls).toBe(3);
});

test('a grazing shot collects an orb exactly once, including at tangency', () => {
  for (const [x, balls, cell] of [
    [48999, 2, 0],
    [49000, 2, 0],
    [49001, 1, -1],
  ]) {
    const g = createGame(0);
    g.board.fill(0);
    g.board[0] = -1;
    g.balls = 1;
    g.launchX = x;
    launch(g, 0);
    recall(g);
    expect([g.balls, g.board[7]]).toEqual([balls, cell]);
  }
});

test('the guide follows the first brick or wall rebound without collecting or dealing damage', () => {
  const g = createGame(42);
  const before = Array.from(g.board);
  const [start, hit, end] = aimPath(g, 0);
  expect(start).toEqual([210000, 535000]);
  expect(hit).toEqual([210000, 60000]);
  expect(end[1]).toBeGreaterThan(hit[1]);
  const [, wall, reflected] = aimPath(g, -78);
  expect(wall[0]).toBeCloseTo(5000);
  expect(reflected[0]).toBeGreaterThan(wall[0]);
  expect([...g.board]).toEqual(before);
  expect(g.score).toBe(0);
  expect(g.ticks).toBe(0);
});

test('recall after a partial volley preserves the first landing and subsequent replay', () => {
  const { seed, angles } = vectors.find((v) => v.balls > 30);
  const g = createGame(seed);
  for (const angle of angles) {
    launch(g, angle);
    for (let i = 0; i < 90 && g.flying; i++) step(g);
    recall(g);
  }
  expect(g).toEqual(replay(seed, angles));
});

test('safety recall terminates a trapped volley without moving the launcher', () => {
  const g = createGame(1);
  g.board.fill(0);
  g.board.fill(100, 49, 56);
  g.board[52] = 0;
  g.balls = 1;
  launch(g, 18);
  recall(g);
  expect(g).toMatchObject({
    launchX: 210000,
    over: true,
    flying: false,
    ticks: 2400,
  });
});

const i18n = i18next.createInstance();
const post = mock(async () => ({ data: { seed: 42, session_id: 77 } }));
const send = mock(async () => ({
  data: { score: 3, balance: 0, best_score: 3 },
}));
const beginSession = mock();
let Ballz, registry, createRenderer, frame;
const motion = Object.assign(new EventTarget(), { matches: false });

// Exercise the real canvas renderer with a drawing context, without a DOM.
function canvasNode() {
  const ctx = {
    setTransform() {},
    clearRect() {},
    fillRect() {},
    roundRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    fillText() {},
    strokeText() {},
    setLineDash() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
  };
  return {
    ownerDocument: { defaultView: { matchMedia: () => motion } },
    getContext: () => ctx,
    focus() {},
  };
}

const originalFrame = globalThis.requestAnimationFrame;
const originalCancel = globalThis.cancelAnimationFrame;

beforeAll(async () => {
  // Keep Semi and the shared browser shell out of Bun's DOM-free runtime.
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Banner: () => null,
  }));
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <>{children}</>,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: {}, patch: () => {} }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => '' }),
    PlayTurnstile: () => null,
  }));
  mock.module('../common/usePendingReplay', () => ({
    usePendingReplay: () => ({
      pending: [],
      hasPending: () => false,
      beginSession,
      send,
    }),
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
  ({ createRenderer } = await import('./canvas'));
  globalThis.requestAnimationFrame = (cb) => {
    frame = (now) => {
      frame = null;
      cb(now);
    };
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    frame = null;
  };
  ({ default: Ballz } = await import('./index'));
  registry = await import('../registry');
});

afterAll(() => {
  globalThis.requestAnimationFrame = originalFrame;
  globalThis.cancelAnimationFrame = originalCancel;
  mock.restore();
});

test('arcade has one localized skill entry with a lazy page and a bespoke icon', () => {
  expect(GAME_ORDER.filter((k) => k === 'ballz')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('ballz')).map((s) => s.key),
  ).toEqual(['arcade']);
  expect(getGameMetaMap((k) => k).ballz).toMatchObject({
    name: 'games.ballz.name',
    kind: 'skill',
    score: 'points',
  });
  expect(registry.GAME_PAGES.ballz).toBeDefined();
  expect(registry.GAME_ICONS.ballz.displayName).toBe('BallzIcon');
});

async function startGame() {
  send.mockClear();
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Ballz />
      </I18nextProvider>,
      { createNodeMock: canvasNode },
    );
  });
  await act(async () => tree.root.findByType('button').props.onClick());
  return tree;
}

test('bursts reuse a bounded pool and reduced motion suppresses decorative drawing', () => {
  const canvas = canvasNode();
  const ctx = canvas.getContext('2d');
  const { draw, impact } = createRenderer(canvas);
  const g = createGame(42);
  let shards = 0;
  ctx.fillRect = (_x, _y, width, height) => {
    if (width === 4 && height === 5) shards++;
  };
  const now = performance.now();
  for (let i = 0; i < 12; i++) impact(i, 1);
  draw(g, 0, now);
  expect(shards).toBe(128);
  motion.matches = true;
  try {
    shards = 0;
    impact(0, -1);
    draw(g, 0, now);
    expect(shards).toBe(0);
    expect(ctx.lineDashOffset).toBe(0);
  } finally {
    motion.matches = false;
  }
});

test('idle canvas sleeps, redraws on input and animates only flight in reduced motion', async () => {
  const tree = await startGame();
  const key = (code) =>
    tree.root
      .findByType('canvas')
      .props.onKeyDown({ code, preventDefault() {} });
  try {
    act(() => frame(performance.now() + 5000));
    expect(frame).toBeNull();
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    act(() => frame(performance.now()));
    expect(frame).toBeNull();
    act(() => key('ArrowRight'));
    act(() => frame(performance.now()));
    expect(frame).toBeNull();
    act(() => key('Space'));
    act(() => frame(performance.now() + 20));
    expect(typeof frame).toBe('function');
  } finally {
    act(() => tree.unmount());
    motion.matches = false;
  }
  motion.dispatchEvent(new Event('change'));
  expect(frame).toBeNull();
});

test('keyboard aim, double speed and recall submit only one signed angle and allow an identical retry', async () => {
  const tree = await startGame();
  expect(post.mock.calls.at(-1)[0]).toBe('/api/game/ballz/start');
  expect(beginSession).toHaveBeenCalledWith(77);
  const buttons = () => tree.root.findAllByType('button');
  const key = (code) =>
    tree.root
      .findByType('canvas')
      .props.onKeyDown({ code, preventDefault: () => {} });
  act(() => {
    for (let i = 0; i < 7; i++) key('ArrowLeft');
    key('Space');
    key('Space');
    buttons()[0].props.onClick();
  });
  expect(buttons()[0].props['aria-pressed']).toBe(true);
  expect(buttons()[2].props.disabled).toBe(true);
  act(() => {
    buttons()[1].props.onClick();
    frame(performance.now() + 300);
  });
  expect(buttons()[2].props.disabled).toBe(false);
  send.mockResolvedValueOnce({ network: true, error: 'offline' });
  await act(async () => buttons()[2].props.onClick());
  await act(async () => buttons()[0].props.onClick());
  expect(send.mock.calls).toEqual([
    [{ session_id: 77, angles: [-7] }],
    [{ session_id: 77, angles: [-7] }],
  ]);
  act(() => tree.unmount());
});

test('touch cancellation never fires and a downward pull shoots opposite the drag', async () => {
  const tree = await startGame();
  const canvas = () => tree.root.findByType('canvas').props;
  const target = {
    focus: () => {},
    setPointerCapture: mock(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 420, height: 540 }),
  };
  const touch = {
    currentTarget: target,
    pointerId: 3,
    pointerType: 'touch',
    button: 0,
    clientX: 200,
    clientY: 150,
  };
  const down = { ...touch, type: 'pointerdown' };
  const up = { ...touch, type: 'pointerup', clientX: 250, clientY: 200 };
  act(() => {
    canvas().onPointerDown(down);
    canvas().onPointerCancel(touch);
    canvas().onPointerUp(up);
  });
  const buttons = () => tree.root.findAllByType('button');
  expect(buttons()[1].props.disabled).toBe(true);
  act(() => {
    canvas().onPointerDown(down);
    canvas().onPointerUp(up);
  });
  expect(target.setPointerCapture).toHaveBeenCalledWith(3);
  act(() => {
    buttons()[1].props.onClick();
    frame(performance.now() + 300);
  });
  await act(async () => buttons()[2].props.onClick());
  expect(send.mock.calls).toEqual([[{ session_id: 77, angles: [-45] }]]);
  act(() => tree.unmount());
});

test('the first brick crossing the baseline submits automatically and stops the animation', async () => {
  const tree = await startGame();
  // An unbroken column reaches the bottom on turn eight. Drive the same
  // clock for input and animation without sleeps or an actual window.
  const clock = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  let now = performance.now();
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: { now: () => now },
  });
  try {
    for (let i = 0; i < 8; i++) {
      act(() =>
        tree.root
          .findByType('canvas')
          .props.onKeyDown({ code: 'Space', preventDefault: () => {} }),
      );
      await act(async () => {
        tree.root.findAllByType('button')[1].props.onClick();
        now += 300;
        frame(now);
      });
    }
    expect(send.mock.calls).toEqual([
      [{ session_id: 77, angles: Array(8).fill(0) }],
    ]);
    expect(frame).toBeNull();
  } finally {
    if (clock) Object.defineProperty(globalThis, 'performance', clock);
    else delete globalThis.performance;
    act(() => tree.unmount());
  }
});
