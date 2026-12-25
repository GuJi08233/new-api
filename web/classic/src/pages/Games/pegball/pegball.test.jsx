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
import { beforeAll, expect, mock, test } from 'bun:test';
import PegballStage from './PegballStage';
import vectors from '../../../../../../pkg/pegball/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { aimPath, createGame, launch, MAX_SHOTS, replay, step } from './engine';

for (const { seed, angles, shots } of vectors) {
  test(`Go parity on every shot for seed ${seed} over ${angles.length} launches`, () => {
    const g = createGame(seed);
    let ticks = 0,
      caught = 0;
    expect(angles).toHaveLength(shots.length);
    for (const [i, angle] of angles.entries()) {
      expect(launch(g, angle)).toBe(true);
      while (g.flying) step(g);
      const { score, balls, oranges, cleared, over, last } = g;
      expect({ ...last, score, balls, oranges, cleared, over }).toEqual(
        shots[i],
      );
      ticks += shots[i].ticks;
      caught += shots[i].caught;
      expect(g.ticks).toBe(ticks);
      expect(g.caught).toBe(caught);
    }
    expect(replay(seed, angles)).toEqual(g);
    if (g.over) expect(replay(seed, [...angles, 0])).toBeNull();
  });
}

test('invalid and overlapping launches cannot spend balls', () => {
  const g = createGame(7);
  for (const invalid of [
    [],
    null,
    [null],
    ['0'],
    [0.1],
    [76],
    [-76],
    [NaN],
    Array(MAX_SHOTS + 1).fill(0),
  ])
    expect(replay(7, invalid)).toBeNull();
  expect(launch(g, -76)).toBe(false);
  expect(launch(g, 0)).toBe(true);
  expect(launch(g, 42)).toBe(false);
  expect(g.balls).toBe(9);
});

test('all 151 angles give distinct launch velocities and mirror across the center', () => {
  const velocities = new Set();
  for (let angle = 0; angle <= 75; angle++) {
    const left = createGame(0);
    const right = createGame(0);
    expect(launch(left, -angle)).toBe(true);
    expect(launch(right, angle)).toBe(true);
    const [l] = left.flight;
    const [r] = right.flight;
    expect(l.vx + r.vx).toBe(0);
    expect(l.vy).toBe(r.vy);
    velocities.add([l.vx, l.vy].join(','));
    velocities.add([r.vx, r.vy].join(','));
  }
  expect(velocities.size).toBe(151);
});

test('a shallow chord rebounds, an exact tangent scores and a near miss stays clear', () => {
  for (const [offset, hits, vy] of [
    [1749, [0], 13],
    [1750, [0], 0],
    [1751, [], 0],
  ]) {
    const g = createGame(0);
    g.pegs = [{ x: 21000, y: 9400, kind: 1 }];
    launch(g, 0);
    Object.assign(g.flight[0], { x: 20900, y: 9400 + offset, vx: 200, vy: -1 });
    step(g);
    expect(g.last.hits).toEqual(hits);
    expect(g.score).toBe(10 * hits.length);
    expect(g.flight[0].vy).toBe(vy);
  }
});

test('the guide predicts a rebound without mutating the chart or advancing the cup', () => {
  const g = createGame(42);
  const path = aimPath(g, 0);
  expect(g).toEqual(createGame(42));
  launch(g, 0);
  const rebound = [];
  while (g.flying && !g.last.hits.length) step(g);
  const { x, y } = g.flight[0];
  expect(path).toContainEqual([x, y]);
  for (let tick = 1; tick <= 32; tick++) {
    step(g);
    rebound.push([g.flight[0].x, g.flight[0].y]);
  }
  expect(path.at(-1)).toEqual(rebound.at(-1));
  expect(path.at(-1)[1]).toBeLessThan(y);
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: {}, fallbackLng: false });
});

function canvasNode(view) {
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    scale() {},
    setTransform() {},
    translate() {},
    rotate() {},
    save() {},
    restore() {},
    arc() {},
    ellipse() {},
    moveTo() {},
    lineTo() {},
    fill() {},
    stroke() {},
    roundRect() {},
    beginPath() {},
    closePath() {},
    fillRect() {},
    setLineDash() {},
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    drawImage: mock(),
    fillText: mock(),
  };
  return {
    ownerDocument: {
      defaultView: view,
      createElement: () => canvasNode(view),
    },
    getContext: () => ctx,
    focus() {},
    setPointerCapture: mock(),
    getBoundingClientRect: () => ({
      left: 10,
      top: 12,
      width: 210,
      height: 270,
    }),
  };
}

test('the arcade links one lazy skill page with its own icon', async () => {
  const registry = await import('../registry');
  expect(GAME_ORDER.filter((key) => key === 'pegball')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('pegball')).map((s) => s.key),
  ).toEqual(['arcade']);
  expect(getGameMetaMap((k) => k).pegball).toMatchObject({
    kind: 'skill',
    name: 'games.pegball.name',
    score: 'points',
    scoreName: 'games.pegball.score',
  });
  expect(registry.GAME_PAGES.pegball).toBeDefined();
  expect(registry.GAME_ICONS.pegball.displayName).toBe('PegballIcon');
});

// Only this canvas owns its virtual clock. No changes to browser globals or
// the module cache are needed to exercise the live stage and retry flow.
async function startGame(seed = 42, reducedMotion = false) {
  const frames = new Map();
  let now = 0;
  let frameId = 0;
  const node = canvasNode({
    matchMedia: () => ({ matches: reducedMotion }),
    performance: { now: () => now },
    requestAnimationFrame: mock((callback) => {
      frames.set(++frameId, callback);
      return frameId;
    }),
    cancelAnimationFrame: (id) => frames.delete(id),
  });
  const record = { current: null };
  const beginSession = mock();
  const send = mock(async () => ({
    data: { score: 200, balance: 0, best_score: 200, session_id: 77 },
  }));
  const startSession = mock(async () => ({ data: { seed, session_id: 77 } }));
  const onSettled = mock();
  const pending = { pending: [], hasPending: () => false, beginSession, send };
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <PegballStage
          ready
          startSession={startSession}
          record={record}
          pending={pending}
          onSettled={onSettled}
        />
      </I18nextProvider>,
      { createNodeMock: () => node },
    );
  });
  const button = () => tree.root.findByType('button').props;
  const canvas = () => tree.root.findByType('canvas').props;
  const key = (code, props = {}) =>
    canvas().onKeyDown({ code, preventDefault() {}, ...props });
  expect(frames.size).toBe(0);
  await act(async () => button().onClick());
  expect(startSession).toHaveBeenCalledTimes(1);
  expect(beginSession).toHaveBeenCalledWith(77);
  expect(
    node.ownerDocument.defaultView.requestAnimationFrame,
  ).not.toHaveBeenCalled();
  expect(frames.size).toBe(0);
  const land = async () => {
    expect(frames.size).toBe(1);
    await act(async () => {
      for (let i = 0; i < 82 && frames.size; i++) {
        const [id, callback] = frames.entries().next().value;
        frames.delete(id);
        now += 100;
        callback(now);
      }
    });
    expect(frames.size).toBe(0);
  };
  return {
    button,
    canvas,
    key,
    node,
    tree,
    frames,
    land,
    send,
    onSettled,
    record,
  };
}

test('aiming repaints once with no frame loop, flight sleeps on landing and retry sends the identical angle', async () => {
  const { button, key, node, tree, frames, land, send, onSettled, record } =
    await startGame();
  try {
    const ctx = node.getContext('2d');
    ctx.drawImage.mockClear();
    act(() => {
      key('ArrowLeft');
      key('ArrowRight', { ctrlKey: true });
      key('Space', { repeat: true });
    });
    expect(ctx.drawImage).toHaveBeenCalled();
    const requestFrame = node.ownerDocument.defaultView.requestAnimationFrame;
    expect(requestFrame).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
    act(() => {
      key('Space');
      key('Space');
      key('ArrowRight');
    });
    expect(button().disabled).toBe(true);
    expect(record.current).toBeNull();
    await land();
    expect(
      ctx.fillText.mock.calls.some(([label]) => label.startsWith('+')),
    ).toBe(true);
    const payload = { session_id: 77, angles: [-1] };
    expect(record.current).toEqual(payload);
    expect(button().disabled).toBe(false);
    const flightFrames = requestFrame.mock.calls.length;
    send.mockResolvedValueOnce({ error: 'offline', network: true });
    await act(async () => button().onClick());
    expect(frames.size).toBe(0);
    await act(async () => button().onClick());
    expect(send.mock.calls).toEqual([[payload], [payload]]);
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(requestFrame).toHaveBeenCalledTimes(flightFrames);
    expect(frames.size).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});

test('touch cancel and stray releases do not fire, scaled drags and mouse shots record signed angles', async () => {
  const { canvas, node, tree, frames, land, record } = await startGame();
  const pointer = (type, x, props = {}) => ({
    type,
    pointerId: 3,
    pointerType: 'touch',
    button: 0,
    currentTarget: node,
    clientX: x,
    clientY: 78,
    ...props,
  });
  try {
    act(() => {
      canvas().onPointerDown(pointer('pointerdown', 115));
      canvas().onPointerCancel(pointer('pointercancel', 115));
      canvas().onPointerUp(pointer('pointerup', 165));
      canvas().onPointerDown(pointer('pointerdown', 115));
      canvas().onPointerMove(pointer('pointermove', 165));
      canvas().onPointerUp(pointer('pointerup', 65, { pointerId: 9 }));
    });
    expect(frames.size).toBe(0);
    expect(node.setPointerCapture).toHaveBeenCalledWith(3);
    act(() => canvas().onPointerUp(pointer('pointerup', 165)));
    await land();
    expect(record.current).toEqual({ session_id: 77, angles: [45] });
    act(() => {
      canvas().onPointerDown(
        pointer('pointerdown', 65, { pointerType: 'mouse' }),
      );
      canvas().onPointerUp(pointer('pointerup', 65, { pointerType: 'mouse' }));
    });
    await land();
    expect(record.current).toEqual({ session_id: 77, angles: [45, -45] });
  } finally {
    act(() => tree.unmount());
  }
});

test('reduced motion suppresses particles, unmount cancels the pending flight frame', async () => {
  const { key, node, tree, frames, land, record } = await startGame(42, true);
  try {
    act(() => key('Space'));
    await land();
    const ctx = node.getContext('2d');
    expect(ctx.fillText.mock.calls.some(([text]) => /^\+\d+$/.test(text))).toBe(
      false,
    );
    act(() => key('Space'));
    expect(frames.size).toBe(1);
    expect(record.current.angles).toEqual([0]);
  } finally {
    act(() => tree.unmount());
  }
  expect(frames.size).toBe(0);
});

test('clearing three charts auto-submits once and leaves no frame during settlement', async () => {
  const { key, tree, frames, land, send, record } = await startGame();
  let angle = 0;
  let resolve;
  send.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  try {
    const angles = [-34, 18, 53, 55];
    for (const next of angles) {
      act(() => {
        while (angle !== next) {
          key(angle < next ? 'ArrowRight' : 'ArrowLeft');
          angle += Math.sign(next - angle);
        }
        key('Space');
      });
      await land();
    }
    expect(send.mock.calls).toEqual([[{ session_id: 77, angles }]]);
    expect(frames.size).toBe(0);
    await act(async () => resolve({ data: { score: 113290, session_id: 77 } }));
    expect(frames.size).toBe(0);
    expect(record.current).toBeNull();
  } finally {
    act(() => tree.unmount());
  }
});

test('catching both split balls shows the bonus without keeping the canvas awake', async () => {
  const { key, node, tree, frames, land, record } = await startGame(2123);
  try {
    act(() => {
      for (let i = 0; i < 17; i++) key('ArrowRight');
      key('Space');
    });
    await land();
    const ctx = node.getContext('2d');
    expect(ctx.fillText.mock.calls.some(([label]) => label === '+2')).toBe(
      true,
    );
    const balls = tree.root
      .findByProps({ className: 'pegball-hud' })
      .findAllByType('strong')
      .at(-1);
    expect(balls.children).toEqual(['11']);
    expect(record.current).toEqual({ session_id: 77, angles: [17] });
    expect(frames.size).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});
