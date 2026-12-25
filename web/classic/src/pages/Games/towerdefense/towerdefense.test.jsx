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
import vectors from '../../../../../../pkg/towerdefense/testdata/golden.json';
import {
  applyAction,
  createGame,
  MAX_ACTIONS,
  MAX_TICKS,
  replay,
  step,
} from './engine';
import { createRenderer } from './canvas';

// Fold all mutable combat state after every tick, including entity order.
// A compact trace catches intermediate divergence even on identical wins.
function trace(g, sum) {
  const add = (...values) => {
    for (const v of values) sum = (Math.imul(sum, 31) + v) >>> 0;
  };
  add(
    g.tick,
    g.wave,
    g.lives,
    g.gold,
    g.kills,
    g.score,
    g.wait,
    g.spawned,
    g.nextSpawn,
    g.towers.length,
    g.enemies.length,
  );
  for (const t of g.towers)
    add(t.x, t.y, t.kind.charCodeAt(0), t.level, t.spent, t.cooldown);
  for (const e of g.enemies)
    add(
      e.x,
      e.y,
      e.hp,
      e.speed,
      e.distance,
      e.slow,
      e.bounty,
      e.points,
      e.leak,
    );
  return sum;
}

for (const { seed, actions, ticks, expected, trace: checksum } of vectors) {
  test(`Go/JS tick parity for seed ${seed} over ${ticks} ticks`, () => {
    const g = createGame(seed);
    let sum = 0,
      index = 0;
    while (g.tick < ticks) {
      while (actions[index]?.tick === g.tick)
        expect(applyAction(g, actions[index++])).toBe(true);
      if (!step(g)) throw Error(`stopped on tick ${g.tick}`);
      sum = trace(g, sum);
    }
    expect(sum).toBe(checksum);
    expect(g).toMatchObject(expected);
    expect(replay(seed, actions, ticks)).toEqual(g);
    if (!expected.over) return;
    expect(replay(seed, actions, ticks + 1)).toBeNull();
    expect(
      replay(
        seed,
        [...actions, { tick: ticks, op: 'sell', x: 4, y: 2 }],
        ticks,
      ),
    ).toBeNull();
  });
}

const call = { tick: 0, op: 'call_wave' };
const sword = { tick: 0, op: 'build', kind: 'sword', x: 0, y: 0 };
test('rejects invalid cells, overspending, malformed commands, time travel and padding', () => {
  for (const actions of [
    [],
    [null],
    [sword],
    [call, call],
    [sword, sword, call],
    [{ ...sword, x: 12 }, call],
    [{ ...sword, y: 1 }, call],
    [{ ...sword, x: null }, call],
    [{ ...sword, kind: 'constructor' }, call],
    [{ ...sword, kind: 'cannon' }, { ...sword, kind: 'frost', x: 2 }, call],
    [call, { ...sword, tick: 2 }, sword],
    [{ ...call, tick: 0.25 }],
    [{ op: 'call_wave' }],
    [{ ...call, tick: -1 }],
    [{ ...call, tick: 3 }],
    [{ ...call, x: 0 }],
    [{ ...call, x: null }],
    [sword, { tick: 0, op: 'sell', x: 0, y: 0, kind: null }, call],
    Array(MAX_ACTIONS + 1).fill(call),
  ])
    expect(replay(0, actions, 2)).toBeNull();
  for (const ticks of [0, 1.5, MAX_TICKS + 1, Infinity])
    expect(replay(0, [call], ticks)).toBeNull();
});

test('selling refunds 70% of all levels and a max-level tower cannot upgrade', () => {
  const g = createGame(0);
  g.gold = 500;
  const upgrade = { tick: 0, op: 'upgrade', x: 0, y: 0 };
  for (const a of [sword, upgrade, upgrade])
    expect(applyAction(g, a)).toBe(true);
  expect(g.gold).toBe(230);
  expect(applyAction(g, upgrade)).toBe(false);
  expect(applyAction(g, { ...upgrade, op: 'sell' })).toBe(true);
  expect(g.gold).toBe(419);
  expect(g.towers).toHaveLength(0);
});

const motion = Object.assign(new EventTarget(), { matches: false });
const doc = Object.assign(new EventTarget(), {
  defaultView: { matchMedia: () => motion },
  createElement: () => canvasNode(),
});
function canvasNode() {
  const noop = () => {};
  const ctx = {
    fillRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    arc: noop,
    stroke: noop,
    fill: noop,
    roundRect: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    drawImage: noop,
    setLineDash: noop,
    strokeRect: noop,
  };
  return { ownerDocument: doc, getContext: () => ctx, focus: noop };
}

test('the renderer bounds concurrent hits and clears all particles in reduced motion', () => {
  const canvas = canvasNode();
  const ctx = canvas.getContext('2d');
  const view = createRenderer(canvas, createGame(2));
  const from = { x: 0, y: 0 },
    to = { x: 1000, y: 0 };
  const strokes = mock(() => {});
  ctx.stroke = strokes;
  for (let i = 0; i < 120; i++) view.impact('thunder', from, to, 0);
  view.draw();
  expect(strokes).toHaveBeenCalledTimes(96 * 2);
  strokes.mockClear();
  motion.matches = true;
  try {
    view.impact('cannon', from, to, 1350);
    view.draw();
    expect(strokes).not.toHaveBeenCalled();
  } finally {
    motion.matches = false;
  }
  view.draw();
  expect(strokes).not.toHaveBeenCalled();
});

const i18n = i18next.createInstance();
const beginSession = mock();
const send = mock(async () => ({ data: { score: 0, balance: 0 } }));
const originalFrame = globalThis.requestAnimationFrame;
const originalCancel = globalThis.cancelAnimationFrame;
const originalNow = performance.now;
let TowerDefense,
  registry,
  constants,
  frame = null,
  now = 0;

beforeAll(async () => {
  // No static import of the game shell or any Semi dependency. Install
  // browser boundaries before loading the page in Bun's isolated runtime.
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <>{children}</>,
  }));
  mock.module('../common/PendingReplay', () => ({ default: () => null }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: {}, patch: () => {} }),
  }));
  mock.module('../common/usePendingReplay', () => ({
    usePendingReplay: () => ({
      pending: [],
      hasPending: () => false,
      beginSession,
      send,
    }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    PlayTurnstile: () => null,
    usePlayTurnstile: () => ({ ready: true, take: () => '' }),
  }));
  mock.module('../common/skill', () => ({
    SkillSide: () => null,
    playSkillFeedback: () => {},
    skillResultMessage: () => null,
  }));
  mock.module('../common/api', () => ({
    gamePost: async () => ({ data: { seed: 0, session_id: 77 } }),
    withTurnstile: (url) => url,
  }));
  mock.module('../common/sound', () => ({ playSound: () => {} }));
  ({ default: TowerDefense } = await import('./index'));
  registry = await import('../registry');
  constants = await import('../../../constants/game.constants');
  performance.now = () => now;
  globalThis.requestAnimationFrame = (cb) => {
    frame = (ms) => {
      frame = null;
      now += ms;
      cb(now);
    };
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    frame = null;
  };
});

afterAll(() => {
  globalThis.requestAnimationFrame = originalFrame;
  globalThis.cancelAnimationFrame = originalCancel;
  performance.now = originalNow;
  mock.restore();
});

test('the arcade lists one localized skill game, lazy page and original badge', () => {
  const { GAME_ORDER, GAME_SECTIONS, getGameMetaMap } = constants;
  expect(GAME_ORDER.filter((k) => k === 'towerdefense')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('towerdefense')).map(
      (s) => s.key,
    ),
  ).toEqual(['arcade']);
  expect(getGameMetaMap((k) => k).towerdefense).toMatchObject({
    kind: 'skill',
    name: 'games.towerdefense.name',
    score: 'points',
  });
  expect(registry.GAME_PAGES.towerdefense).toBeDefined();
  expect(registry.GAME_ICONS.towerdefense.displayName).toBe('TowerDefenseIcon');
});

async function startGame() {
  send.mockClear();
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TowerDefense />
      </I18nextProvider>,
      { createNodeMock: canvasNode },
    );
  });
  expect(frame).toBeNull();
  await act(async () => tree.root.findByType('button').props.onClick());
  expect(beginSession).toHaveBeenCalledWith(77);
  return tree;
}

test('tap placement, 2x, pause and retry submit a single verifiable replay', async () => {
  const tree = await startGame();
  const tap = (x, y) =>
    act(() =>
      tree.root.findByType('canvas').props.onClick({
        clientX: 10 + x * 30 + 15,
        clientY: 10 + y * 30 + 15,
        currentTarget: {
          getBoundingClientRect: () => ({
            left: 10,
            top: 10,
            width: 360,
            height: 240,
          }),
        },
      }),
    );
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find((b) => b.props['aria-label'] === key || b.children.includes(key));
  try {
    expect(frame).toBeNull();
    tap(0, 1);
    expect(button('games.towerdefense.build')).toBeUndefined();
    tap(0, 0);
    tap(0, 0);
    tap(0, 0);
    act(() => button('games.towerdefense.upgrade').props.onClick());
    expect(frame).toBeNull();
    act(() => button('games.towerdefense.speed').props.onClick());
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    act(() => button('games.towerdefense.call').props.onClick());
    act(() => frame(200));
    act(() => button('games.towerdefense.pause').props.onClick());
    expect(frame).toBeNull();
    send.mockResolvedValueOnce({ network: true, error: 'offline' });
    await act(async () => button('结束并结算').props.onClick());
    const payload = send.mock.calls[0][0];
    expect(payload).toEqual({
      session_id: 77,
      actions: [sword, { tick: 0, op: 'upgrade', x: 0, y: 0 }, call],
      ticks: 8,
      score: 0,
    });
    expect(replay(0, payload.actions, payload.ticks).score).toBe(payload.score);
    await act(async () => button('提交成绩').props.onClick());
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toEqual(payload);
  } finally {
    act(() => tree.unmount());
    motion.matches = false;
  }
  expect(frame).toBeNull();
});

test('speed changes and pause preserve partial ticks without crediting paused time', async () => {
  const tree = await startGame();
  const control = (key) =>
    tree.root.findByProps({ 'aria-label': 'games.towerdefense.' + key });
  try {
    act(() =>
      tree.root.findByProps({ className: 'td-primary' }).props.onClick(),
    );
    act(() => frame(30));
    act(() => control('speed').props.onClick());
    act(() => frame(25));
    act(() => control('pause').props.onClick());
    expect(frame).toBeNull();
    now += 5000;
    act(() => control('resume').props.onClick());
    act(() => frame(10));
    act(() => control('pause').props.onClick());
    await act(async () =>
      tree.root
        .findAllByType('button')
        .find((b) => b.children.includes('结束并结算'))
        .props.onClick(),
    );
    // 30 ms at 1x + (25 + 10) ms at 2x = 100 ms = two ticks.
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ ticks: 2, actions: [call] });
  } finally {
    act(() => tree.unmount());
  }
});

test('wave preparation cancels animation frames and backgrounding pauses the countdown', async () => {
  const tree = await startGame();
  try {
    const callButton = tree.root.findByProps({ className: 'td-primary' });
    act(() => callButton.props.onClick());
    act(() => {
      for (let i = 0; i < 150 && frame; i++) frame(250);
    });
    expect(frame).toBeNull();
    expect(
      tree.root.findByProps({ className: 'td-primary' }).children,
    ).toContain('games.towerdefense.early');
    doc.hidden = true;
    act(() => doc.dispatchEvent(new Event('visibilitychange')));
    const resume = tree.root.findByProps({
      'aria-label': 'games.towerdefense.resume',
    });
    expect(frame).toBeNull();
    doc.hidden = false;
    act(() => resume.props.onClick());
    expect(frame).toBeNull();
    // Calling early must wake combat immediately, without waiting for
    // the old countdown timer or applying its elapsed time to the wave.
    act(() =>
      tree.root.findByProps({ className: 'td-primary' }).props.onClick(),
    );
    expect(typeof frame).toBe('function');
  } finally {
    doc.hidden = false;
    act(() => tree.unmount());
  }
});
