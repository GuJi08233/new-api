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
import { createHash } from 'node:crypto';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, expect, mock, test } from 'bun:test';
import vectors from '../../../../../../pkg/survivor/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import Arena from './Arena';
import { createRenderer } from './canvas';
import {
  choose,
  createGame,
  expandMoves,
  MAX_TICKS,
  replay,
  step,
} from './engine';

function summary(g) {
  return {
    tick: g.tick,
    x: g.x,
    y: g.y,
    hp: g.hp,
    max_hp: g.maxHp,
    xp: g.xp,
    xp_next: g.xpNext,
    level: g.level,
    score: g.score,
    kills: g.kills,
    weapon_levels: g.weaponLevels,
    passive_levels: g.passiveLevels,
    over: g.over,
    won: g.won,
    elite: g.elite,
    boss: g.boss,
  };
}

// Same field order and names as the Go Game and Enemy JSON.
function traceState(g) {
  const enemies = g.enemies.map(
    ({ kind, x, y, hp, maxHp, speed, radius, value }) => ({
      kind,
      x,
      y,
      hp,
      max_hp: maxHp,
      speed,
      radius,
      value,
    }),
  );
  return JSON.stringify([
    { ...summary(g), enemies, orbs: g.orbs },
    g.seed,
    g.attackTick,
    g.damageTick,
    g.pending,
    g.offer,
    g.pickCount,
  ]);
}

for (const { seed, moves, picks, ticks, expected, trace } of vectors) {
  test(`Go/JS full state after each tick and card choice for seed ${seed}`, () => {
    const g = createGame(seed);
    const hash = createHash('sha256');
    for (const dir of expandMoves(moves, ticks)) {
      expect(step(g, dir)).toBe(true);
      hash.update(traceState(g));
      if (g.pending) {
        expect(choose(g, picks[g.pickCount])).toBe(true);
        hash.update(traceState(g));
      }
    }
    expect(summary(g)).toEqual(expected);
    expect(hash.digest('hex')).toBe(trace);
    expect(replay(seed, moves, picks, ticks)).toEqual(g);
  });
}

test('survivor rejects malformed RLE, excessive duration and illegal choices', () => {
  for (const dir of [-1, 9, null, 1.5, '2']) {
    expect(replay(1, [{ dir, ticks: 1 }], [], 1)).toBeNull();
  }
  for (const ticks of [0, -1, 0.5, MAX_TICKS + 1]) {
    expect(replay(1, [{ dir: 0, ticks }], [], ticks)).toBeNull();
  }
  expect(replay(1, [], [], 1)).toBeNull();
  expect(replay(1, [{ dir: 0, ticks: 2 }], [], 1)).toBeNull();
  for (const picks of [[], [-1], [3], [null], ['0'], [0.5], [0, 1]]) {
    expect(replay(1, [{ dir: 0, ticks: 2400 }], picks, 2400)).toBeNull();
  }
});

test('level-up offers only useful cards and never stalls the final tick', () => {
  const g = createGame(2);
  g.weaponLevels[0] = 5;
  g.passiveLevels[3] = 5;
  g.xp = g.xpNext;
  expect(step(g, 0)).toBe(true);
  expect(g.pending).toBe(true);
  expect(new Set(g.offer).size).toBe(3);
  expect(g.offer).not.toContain(0);
  expect(g.offer).not.toContain(7);
  expect(step(g, 0)).toBe(false);
  expect(choose(g, 3)).toBe(false);
  expect(choose(g, 0)).toBe(true);
  g.tick = MAX_TICKS - 1;
  g.xp = g.xpNext;
  expect(step(g, 0)).toBe(true);
  expect(g.won).toBe(true);
  expect(g.pending).toBe(false);
  expect(choose(g, 0)).toBe(false);
});

test('survivor is listed once in the arcade with its own icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'survivor')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('survivor')).map(
      (section) => section.key,
    ),
  ).toEqual(['arcade']);
  expect(getGameMetaMap((key) => key).survivor).toMatchObject({
    kind: 'skill',
    name: 'games.survivor.name',
    score: 'points',
  });
  expect(GAME_PAGES.survivor).toBeDefined();
  expect(GAME_ICONS.survivor.displayName).toBe('SurvivorIcon');
});

// A private canvas window avoids replacing any DOM globals or shared modules.
function canvasFixture() {
  let now = 0;
  let id = 0;
  const frames = new Map();
  const motion = { matches: false };
  const view = Object.assign(new EventTarget(), {
    matchMedia: (query) => {
      expect(query).toBe('(prefers-reduced-motion: reduce)');
      return motion;
    },
    performance: { now: () => now },
    requestAnimationFrame: (callback) => {
      frames.set(++id, callback);
      return id;
    },
    cancelAnimationFrame: (handle) => frames.delete(handle),
  });
  const ctx = {
    setTransform() {},
    clearRect() {},
    fillRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
  };
  const canvas = {
    ownerDocument: { defaultView: view },
    getContext: () => ctx,
    focus() {},
  };
  const advance = (count) => {
    for (let i = 0; i < count && frames.size; i++) {
      const callbacks = [...frames.values()];
      frames.clear();
      now += 250;
      for (const callback of callbacks) callback(now);
    }
  };
  return { canvas, ctx, frames, motion, advance };
}

test('reduced motion stops glow, rotating weapons and particles', () => {
  const { canvas, ctx, motion } = canvasFixture();
  const scene = createRenderer(canvas);
  const g = createGame(1);
  const shapes = [];
  ctx.arc = ctx.lineTo = (...args) => shapes.push(args);
  scene.impact(0, g.x, g.y);
  scene.draw(g);
  const animated = shapes.splice(0);
  motion.matches = true;
  scene.age(50);
  scene.draw(g);
  const reduced = shapes.splice(0);
  expect(reduced.length).toBeLessThan(animated.length);
  scene.impact(0, g.x, g.y);
  scene.age(300);
  scene.draw(g);
  expect(shapes).toEqual(reduced);
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
});

function mountArena(seed, send) {
  const { canvas, frames, advance } = canvasFixture();
  const record = { current: null };
  const beginSession = mock();
  const onSettled = mock();
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Arena
          ready
          symbol='✦'
          record={record}
          pendingReplay={{ hasPending: () => false, beginSession, send }}
          startSession={async () => ({ data: { seed, session_id: 77 } })}
          onSettled={onSettled}
        />
      </I18nextProvider>,
      { createNodeMock: () => canvas },
    );
  });
  const clickPrimary = () =>
    act(async () => {
      await tree.root
        .findByProps({ className: 'survivor-primary' })
        .props.onClick();
    });
  return {
    tree,
    frames,
    advance,
    clickPrimary,
    record,
    beginSession,
    onSettled,
  };
}

test('idle, paused, upgrading and settled arenas have no scheduled frame', async () => {
  const result = { score: 3094, reward: 1, balance: 1, best_score: 3094 };
  const send = mock(async () => ({ data: result }));
  const {
    tree,
    frames,
    advance,
    clickPrimary,
    record,
    beginSession,
    onSettled,
  } = mountArena(1, send);
  try {
    expect(frames.size).toBe(0);
    await clickPrimary();
    expect(beginSession).toHaveBeenCalledWith(77);
    expect(frames.size).toBe(1);
    act(() =>
      tree.root
        .findAllByProps({ className: 'survivor-end' })[0]
        .props.onClick(),
    );
    expect(frames.size).toBe(0);
    await clickPrimary();
    act(() => advance(480));
    expect(frames.size).toBe(0);
    const cards = tree.root.findAllByProps({ className: 'survivor-card' });
    expect(cards).toHaveLength(3);
    // Leaving on the upgrade screen saves the last fully playable tick.
    const { moves, ticks, picks, score } = record.current;
    expect(moves).toEqual([[0, ticks]]);
    expect(replay(1, [{ dir: 0, ticks }], picks, ticks)?.score).toBe(score);
    act(() => cards[0].props.onClick());
    expect(frames.size).toBe(1);
    await act(async () => advance(480));
    expect(frames.size).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({
      session_id: 77,
      ticks: 2400,
      moves: [[0, 2400]],
      picks: [0],
      score: 3094,
    });
    expect(onSettled).toHaveBeenCalledWith(result, true);
    expect(
      tree.root.findByProps({ role: 'status' }).children.join(''),
    ).toContain('1');
    await clickPrimary();
    expect(frames.size).toBe(1);
  } finally {
    act(() => tree.unmount());
  }
  expect(frames.size).toBe(0);
});

test('manual finish retries the same RLE payload without resuming the clock', async () => {
  const send = mock(async () => ({ data: { score: 0 } }));
  send.mockResolvedValueOnce({ network: true, error: 'offline' });
  const { tree, frames, advance, clickPrimary } = mountArena(42, send);
  try {
    await clickPrimary();
    tree.root
      .findByProps({ 'aria-label': 'games.survivor.ne' })
      .props.onPointerDown();
    act(() => advance(2));
    tree.root.findByProps({ role: 'group' }).props.onPointerUp();
    act(() => advance(1));
    await act(async () =>
      tree.root
        .findAllByProps({ className: 'survivor-end' })[1]
        .props.onClick(),
    );
    expect(frames.size).toBe(0);
    expect(tree.root.findByProps({ role: 'alert' }).children).toEqual([
      'offline',
    ]);
    const payload = {
      session_id: 77,
      ticks: 15,
      moves: [
        [2, 10],
        [0, 5],
      ],
      picks: [],
      score: 0,
    };
    expect(send.mock.calls[0][0]).toEqual(payload);
    await clickPrimary();
    expect(send.mock.calls[1][0]).toEqual(payload);
    expect(frames.size).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});
