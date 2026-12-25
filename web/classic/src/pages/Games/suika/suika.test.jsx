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
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { Suika, replay } from './engine';
import vectors from '../../../../../../pkg/suika/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';

test('the arcade entry links to the localized skill game and its own icon', async () => {
  const { GAME_ICONS, GAME_PAGES } = await import('../registry');
  expect(GAME_ORDER.filter((key) => key === 'suika')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('suika')).map((s) => s.key),
  ).toEqual(['arcade']);
  expect(getGameMetaMap((k) => k).suika).toMatchObject({
    name: 'games.suika.name',
    kind: 'skill',
    score: 'points',
  });
  expect(GAME_PAGES.suika).toBeDefined();
  expect(GAME_ICONS.suika.displayName).toBe('SuikaIcon');
});

for (const vector of vectors) {
  test('Go / JS replay · ' + vector.name, () => {
    const {
      seed,
      drops,
      scores,
      score,
      maxTier,
      current,
      next,
      combo,
      over,
      fruits,
    } = vector;
    const game = new Suika(seed);
    for (const [i, x] of drops.entries()) {
      expect(game.drop(x)).toBe(true);
      for (let step = 0; step < 48; step++) game.step();
      expect(game.remaining).toBe(0);
      expect(game.score).toBe(scores[i]);
    }
    expect(game).toMatchObject({
      score,
      maxTier,
      current,
      next,
      combo,
      over,
      drops: drops.length,
    });
    expect(game.fruits).toEqual(fruits);
    expect(replay(seed, drops)).toEqual(game);
  });
}

test('fixed steps, edge clamping, gravity and collision impulse', () => {
  const game = new Suika(0);
  expect(game.drop(0)).toBe(true);
  expect(game.drop(360)).toBe(false);
  game.step();
  expect(game.fruits).toEqual([
    { tier: 0, x: 12000, y: 36640, vx: 0, vy: 640 },
  ]);
  expect(game.over).toBe(false);
  game.fruits = [
    { tier: 0, x: 100000, y: 300000, vx: 2000, vy: 0 },
    { tier: 1, x: 126000, y: 300000, vx: -2000, vy: 0 },
  ];
  game.contacts();
  expect(game.fruits.map((f) => [f.x, f.vx])).toEqual([
    [99000, -400],
    [127000, 400],
  ]);
  game.fruits = [{ tier: 1, x: 16000, y: 484000, vx: -4000, vy: 4000 }];
  game.step();
  expect(game.fruits[0]).toEqual({
    tier: 1,
    x: 16000,
    y: 484000,
    vx: 986,
    vy: -1160,
  });
});

test('a single chain scores 1×, 1.5×, then 2× capped, with a flat watermelon bonus', () => {
  const game = new Suika(1);
  game.fruits = [6, 6, 7, 8, 9].map((tier) => ({
    tier,
    x: 180000,
    y: 300000,
    vx: 0,
    vy: 0,
  }));
  game.contacts();
  expect(game.merges.map((m) => [m.tier, m.multiplier, m.points])).toEqual([
    [7, 1, 56],
    [8, 1.5, 108],
    [9, 2, 180],
    [10, 2, 1220],
  ]);
  expect(game.score).toBe(1564);
  game.fruits.push({ ...game.fruits[0] });
  game.contacts();
  expect(game.score).toBe(1564);
  expect(game.fruits[1].x - game.fruits[0].x).toBe(168000);
  game.drop(0);
  expect(game.combo).toBe(0);
});

test('overflow ends play and malformed or extra drops are rejected', () => {
  const tower = Array(16).fill(180);
  const game = replay(0xffffffff, tower.slice(1));
  expect(game.over).toBe(false);
  game.drop(180);
  while (game.remaining) game.step();
  expect(game.over).toBe(true);
  expect(game.drop(12)).toBe(false);
  for (const invalid of [
    null,
    [],
    [null],
    [-1],
    [361],
    [1.5],
    ['20'],
    Array(2001).fill(0),
    [...tower, 12],
  ]) {
    expect(() => replay(0xffffffff, invalid)).toThrow();
  }
});

let Page;
let snapshot;
let frame;
let confirmation;
const i18n = i18next.createInstance();
const send = mock(async () => ({
  data: {
    score: 0,
    best_score: 0,
    balance: 0,
    reward: 0,
    detail: { over: false },
  },
}));
const patch = mock();
const paintPoster = mock();
const release = mock();
const motion = Object.assign(new EventTarget(), { matches: false });
const nativeWindow = globalThis.window;
const nativeRAF = globalThis.requestAnimationFrame;
const nativeCancel = globalThis.cancelAnimationFrame;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  const Stub = ({ children }) => <>{children}</>;
  const Modal = Object.assign(Stub, {
    confirm: (options) => {
      confirmation = options;
    },
  });
  mock.module('@douyinfe/semi-ui', () => ({
    Button: ({ children, disabled, onClick }) => (
      <button disabled={disabled} onClick={onClick}>
        {children}
      </button>
    ),
    Modal,
    Banner: Stub,
    Spin: Stub,
    Tooltip: Stub,
    Empty: Stub,
    Toast: { info: mock(), error: mock(), success: mock(), warning: mock() },
  }));
  mock.module('../common/GameLayout', () => ({ default: Stub }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: { best_score: 0 }, patch, reload: mock() }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => '' }),
    PlayTurnstile: () => null,
  }));
  mock.module('../common/usePendingReplay', () => ({
    usePendingReplay: (_, options) => {
      snapshot = options.snapshot;
      return {
        pending: [],
        hasPending: () => false,
        beginSession: mock(),
        release,
        send,
      };
    },
  }));
  mock.module('../../../helpers', () => ({
    API: {
      post: async () => ({
        data: { success: true, data: { session_id: 7, seed: 0 } },
      }),
    },
    showError: mock(),
  }));
  mock.module('../common/sound', () => ({
    playSound: mock(),
    useGameSound: () => [false, mock()],
  }));
  // Exercise the real warning, floating score and particle renderer. Omit only
  // the sprite layer, which needs a document to create its offscreen canvases.
  const { paintBoard } = await import('./art');
  mock.module('./art', () => ({
    drawFruit: mock(),
    paintPoster,
    paintValley: mock(),
    paintBoard: (ctx, run, ...args) =>
      paintBoard(ctx, { ...run, game: { fruits: [], over: true } }, ...args),
  }));
  Page = (await import('./index')).default;
  globalThis.window = new EventTarget();
  window.matchMedia = (query) =>
    query === '(prefers-reduced-motion: reduce)' ? motion : null;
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
});

afterAll(() => {
  globalThis.window = nativeWindow;
  globalThis.requestAnimationFrame = nativeRAF;
  globalThis.cancelAnimationFrame = nativeCancel;
  mock.restore();
});

async function startPage() {
  send.mockClear();
  patch.mockClear();
  release.mockClear();
  paintPoster.mockClear();
  motion.matches = false;
  let view;
  const noop = () => {};
  const ctx = {
    clearRect: noop,
    setTransform: noop,
    save: noop,
    restore: noop,
    beginPath: noop,
    setLineDash: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    ellipse: mock(),
    measureText: () => ({ width: 64 }),
    strokeText: noop,
    fillText: mock(),
  };
  const surface = {
    getContext: () => ctx,
    focus: mock(),
    setPointerCapture: mock(),
    getBoundingClientRect: () => ({ left: 20, width: 720 }),
  };
  await act(async () => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <Page />
      </I18nextProvider>,
      { createNodeMock: () => surface },
    );
  });
  const button = () => view.root.findByType('button');
  await act(async () => {
    await button().props.onClick();
  });
  return { view, surface, ctx };
}

test('drag release, cancelled touch, mouse click and keyboard record only valid drops; finishing sends the snapshot', async () => {
  const { view, surface } = await startPage();
  const button = () => view.root.findByType('button');
  const board = view.root.findByProps({ className: 'suika-board is-playing' });
  const pointer = {
    currentTarget: surface,
    pointerId: 5,
    pointerType: 'touch',
    button: 0,
    clientX: 80,
  };
  const key = (code) =>
    window.dispatchEvent(Object.assign(new Event('keydown'), { code }));
  act(() => {
    board.props.onPointerDown(pointer);
    board.props.onPointerCancel({ ...pointer, type: 'pointercancel' });
    board.props.onPointerUp({ ...pointer, type: 'pointerup' });
  });
  expect(snapshot()).toBeNull();
  act(() => {
    board.props.onPointerDown(pointer);
    board.props.onPointerMove({ ...pointer, clientX: 310 });
    board.props.onPointerUp({ ...pointer, type: 'pointerup', clientX: 420 });
    key('Space');
  });
  expect(snapshot()).toEqual({ session_id: 7, drops: [200] });
  expect(button().props.disabled).toBe(true);
  act(() => frame(performance.now() + 900));
  act(() => {
    key('ArrowLeft');
    key('Space');
  });
  act(() => frame(performance.now() + 900));
  act(() => {
    const mouse = { ...pointer, pointerType: 'mouse', clientX: 60 };
    board.props.onPointerMove(mouse);
    board.props.onPointerDown(mouse);
    board.props.onPointerUp({ ...mouse, type: 'pointerup' });
  });
  act(() => frame(performance.now() + 900));
  expect(snapshot()).toEqual({ session_id: 7, drops: [200, 192, 20] });
  act(() => button().props.onClick());
  await act(async () => {
    confirmation.onOk();
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toEqual({
    session_id: 7,
    drops: [200, 192, 20],
  });
  expect(patch).toHaveBeenCalledTimes(1);
  expect(snapshot()).toBeNull();
  act(() => view.unmount());
  expect(frame).toBeNull();
});

test('idle frames stop, effects expire, and reduced motion takes effect during play', async () => {
  const { view, ctx } = await startPage();
  let now = performance.now();
  act(() => frame(now));
  expect(frame).toBeNull();
  const dropAtCenter = () => {
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('keydown'), { code: 'Space' }),
      );
    });
    now = Math.max(now, performance.now()) + 1000;
    act(() => frame(now));
  };
  // In the seed-zero tower, turns 6 and 7 merge. Turn 19 reaches the warning.
  for (let i = 0; i < 6; i++) dropAtCenter();
  expect(ctx.ellipse).toHaveBeenCalledTimes(10);
  expect(ctx.fillText).toHaveBeenCalledTimes(1);
  expect(frame).not.toBeNull();
  act(() => frame(now + 950));
  expect(frame).toBeNull();
  dropAtCenter();
  expect(frame).not.toBeNull();
  ctx.ellipse.mockClear();
  ctx.fillText.mockClear();
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  act(() => frame(now + 16));
  expect(frame).toBeNull();
  for (let i = 8; i <= 19; i++) dropAtCenter();
  expect(ctx.ellipse).not.toHaveBeenCalled();
  expect(ctx.fillText).not.toHaveBeenCalled();
  expect(ctx.lineWidth).toBe(3);
  expect(frame).toBeNull();
  motion.matches = false;
  motion.dispatchEvent(new Event('change'));
  act(() => frame(now + 20));
  dropAtCenter();
  expect(frame).not.toBeNull();
  act(() => frame(now + 2000));
  expect(frame).toBeNull();
  act(() => view.unmount());
  motion.dispatchEvent(new Event('change'));
  expect(frame).toBeNull();
});

test('overflow automatically settles and a network retry resends the same replay once', async () => {
  send.mockImplementationOnce(async () => ({ network: true }));
  const { view, ctx } = await startPage();
  for (let i = 0; i < 22; i++) {
    ctx.ellipse.mockClear();
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('keydown'), { code: 'Space' }),
      );
    });
    await act(async () => {
      frame(performance.now() + 900);
    });
    // This tower only creates regular bursts, each with ten particles.
    expect(ctx.ellipse.mock.calls.length).toBeLessThanOrEqual(60);
  }
  expect(frame).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  const payload = { session_id: 7, drops: Array(22).fill(180) };
  expect(send.mock.calls[0][0]).toEqual(payload);
  expect(snapshot()).toEqual(payload);
  expect(patch).not.toHaveBeenCalled();
  const retry = view.root
    .findAllByType('button')
    .find((b) => b.children.includes('重新提交'));
  await act(async () => {
    await retry.props.onClick();
  });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][0]).toEqual(payload);
  expect(snapshot()).toBeNull();
  expect(patch).toHaveBeenCalledTimes(1);
  act(() => view.unmount());
});

test('deferring settlement releases the replay and restores the idle artwork', async () => {
  send.mockImplementationOnce(async () => ({ network: true }));
  const { view } = await startPage();
  act(() => {
    window.dispatchEvent(
      Object.assign(new Event('keydown'), { code: 'Space' }),
    );
  });
  act(() => frame(performance.now() + 900));
  act(() => view.root.findByType('button').props.onClick());
  await act(async () => {
    confirmation.onOk();
  });
  const defer = view.root
    .findAllByType('button')
    .find((b) => b.children.includes('稍后恢复提交'));
  paintPoster.mockClear();
  act(() => defer.props.onClick());
  expect(release).toHaveBeenCalledTimes(1);
  expect(paintPoster).toHaveBeenCalledTimes(1);
  expect(frame).toBeNull();
  act(() => view.unmount());
});
