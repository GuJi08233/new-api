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
import axios from 'axios';
import {
  accountId,
  contextUserId,
  requestGame,
  storedUserId,
  useGameAccount,
} from './request';
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/midloop/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { MidLoopIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import { setUserData } from '../../../helpers/data';
import {
  analyze,
  emptyEdges,
  validSession,
  validInfo,
  validState,
  generate,
  validPuzzle,
  validReceipt,
  validRewardView,
  verify,
} from './engine';
import { nextEdge, pageStart, visibleOrigin } from './Board';
import { publicBoard, parseDraft, restoreMarks, validReplay } from './draft';
import MidLoopGame from './MidLoopGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'exact Go puzzle and answer, level ' + puzzle.level + ' seed ' + seed,
    () => {
      expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
      expect(analyze(puzzle, solution)).toMatchObject({
        solved: true,
        conflicts: new Set(),
        satisfied: puzzle.dots.length,
        total: puzzle.dots.length,
      });
    },
  );
}
test.each([1, 2, 3])(
  'level %i matches Go over 4096 seeds including uint32 boundaries',
  (level) => {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (const base of vectors.ranges) {
      for (let seed = base; seed < base + 1024; seed++) {
        const start = performance.now();
        const { puzzle, solution } = generate(level, seed);
        elapsed += performance.now() - start;
        expect(verify(puzzle, solution), 'seed ' + seed).toBe(true);
        const n = puzzle.size;

        expect(n).toBe(2 * level + 4);
        const length = [...solution.hEdges, ...solution.vEdges]
          .flat()
          .reduce((total, v) => total + v, 0);
        expect(length / n ** 2).toBeGreaterThanOrEqual(0.5);
        expect(length / n ** 2).toBeLessThanOrEqual(0.78);
        const total = puzzle.dots.length;
        expect(total).toBeGreaterThanOrEqual([6, 10, 16][level - 1]);
        expect(
          new Set(puzzle.dots.map(({ dr, dc }) => (dr + dc) % 2)).size,
        ).toBe(2);
        let turns = 0;
        for (let r = 0; r < n; r++)
          for (let c = 0; c < n; c++) {
            if (
              (solution.hEdges[r][c] || solution.hEdges[r][c - 1]) &&
              (solution.vEdges[r]?.[c] || solution.vEdges[r - 1]?.[c])
            )
              turns++;
          }
        expect(turns).toBeGreaterThanOrEqual(n + 2);
        expect(total / turns).toBeGreaterThanOrEqual(0.55);
        expect(total / turns).toBeLessThanOrEqual(0.75);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(elapsed / 4096).toBeLessThanOrEqual(2);
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  },
);

const session = {
  session_id: 18,
  level: 1,
  size: 6,
  dots: [
    { dr: 0, dc: 4 },
    { dr: 4, dc: 0 },
    { dr: 4, dc: 8 },
  ],
};
function rectangle(height, width) {
  const edges = emptyEdges(6);
  for (let c = 0; c < width; c++)
    edges.hEdges[0][c] = edges.hEdges[height][c] = 1;
  for (let r = 0; r < height; r++)
    edges.vEdges[r][0] = edges.vEdges[r][width] = 1;
  return edges;
}
const solution = { size: 6, ...rectangle(4, 4) };
const alternate = { size: 6, ...rectangle(4, 4) };
alternate.hEdges[4][2] = 0;
alternate.hEdges[5][2] = alternate.vEdges[4][2] = alternate.vEdges[4][3] = 1;
const receipt = {
  session_id: 18,
  score: 1,
  best_score: 1,
  reward: 0,
  balance: 3,
  limited_by: '',
  free_daily_limit: 10,
  progress: {
    plays_today: 1,
    rewards_today: 0,
    ip_rewards_today: 0,
    earned_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    seconds_today: 25,
    pending_reward: 0,
  },
  rule: {
    daily_rewards: 1,
    tiers: [{ score: 2, coins: 1 }],
    min_seconds_per_coin: 180,
  },
};

const answer = { session_id: 18, ...solution };
const blank = { board: publicBoard(session), ...emptyEdges(6) };
const solved = { board: blank.board, ...rectangle(4, 4) };
solved.hEdges[5][4] = 2;

test('turns delimit maximal runs for either solution and for unit edges', () => {
  expect(verify(session, solution)).toBe(true);
  expect(verify(session, alternate)).toBe(true);
  for (const [dr, dc, valid] of [
    [8, 2, true],
    [10, 5, true],
    [9, 4, true],
    [8, 7, true],
    [0, 2, false],
    [0, 3, false],
    [8, 4, false],
    [4, 4, false],
    [8, 5, false],
  ]) {
    const board = { ...session, dots: [...session.dots, { dr, dc }] };
    expect(verify(board, alternate), JSON.stringify({ dr, dc })).toBe(valid);
  }
  expect(
    analyze({ ...session, dots: [{ dr: 0, dc: 2 }] }, solution),
  ).toMatchObject({
    premature: false,
    violated: true,
    status: ['violated'],
    solved: false,
  });
  const mixed = {
    ...session,
    dots: [
      { dr: 0, dc: 3 },
      { dr: 4, dc: 6 },
      { dr: 8, dc: 3 },
    ],
  };
  expect(verify(mixed, rectangle(4, 3))).toBe(true);
  expect(verify({ ...mixed, dots: [{ dr: 1, dc: 0 }] }, rectangle(3, 4))).toBe(
    false,
  );
  expect(verify({ ...mixed, dots: [{ dr: 3, dc: 0 }] }, rectangle(3, 4))).toBe(
    true,
  );
});

test('open arms can catch up, turns lock lengths and edge dots require the actual edge', () => {
  const p = { ...session, dots: [{ dr: 2, dc: 5 }] };
  const e = emptyEdges(6);
  const status = () => analyze(p, e).status[0];
  e.hEdges[1][1] = e.hEdges[1][2] = e.vEdges[0][1] = 1;
  expect(status()).toBe('pending');
  e.vEdges[1][3] = 1;
  expect(status()).toBe('violated');
  e.vEdges[1][3] = 0;
  e.hEdges[1][3] = e.vEdges[1][4] = 1;
  expect(status()).toBe('satisfied');
  e.hEdges[1][2] = 0;
  expect(status()).toBe('pending');
  expect(analyze(p, rectangle(1, 1))).toMatchObject({
    premature: true,
    violated: true,
    solved: false,
  });
});

test('an unfinished run turns red as soon as its mirror would leave the board', () => {
  const e = emptyEdges(6);
  const status = (dr, dc) =>
    analyze({ ...session, dots: [{ dr, dc }] }, e).status[0];
  // At column 2 the left arm can still grow from one to two edges.
  e.hEdges[1][1] = e.hEdges[1][2] = e.hEdges[1][3] = 1;
  expect(status(2, 4)).toBe('pending');
  e.hEdges[1][4] = 1;
  expect(status(2, 4)).toBe('violated');
  // A straight continuation is mandatory even with only one edge drawn.
  e.hEdges[1][1] = 0;
  expect(status(2, 4)).toBe('violated');
  e.hEdges[1][4] = 0;
  expect(status(2, 4)).toBe('pending');
  // A vertical edge dot has one possible extension below it.
  e.vEdges[3][5] = e.vEdges[2][5] = 1;
  expect(status(7, 10)).toBe('pending');
  e.vEdges[1][5] = 1;
  expect(status(7, 10)).toBe('violated');
});

test('an open end, a second loop, a crossing or a fork disqualifies a closed answer', () => {
  const p = {
    ...session,
    dots: [{ dr: 0, dc: 2 }],
  };
  const e = rectangle(2, 2);
  expect(verify(p, e)).toBe(true);
  e.hEdges[4][4] = 1;
  // A dot on the loose end is still missing from the closed component.
  expect(analyze({ ...p, dots: [{ dr: 8, dc: 8 }] }, e)).toMatchObject({
    premature: true,
    status: ['violated'],
  });
  expect(analyze(p, e)).toMatchObject({
    split: true,
    open: true,
    solved: false,
  });
  e.hEdges[5][4] = e.vEdges[4][4] = e.vEdges[4][5] = 1;
  expect(analyze(p, e)).toMatchObject({
    split: true,
    open: false,
    solved: false,
  });
  expect(analyze(p, e).conflicts.size).toBe(12);
  const crossing = rectangle(2, 2);
  crossing.hEdges[2][2] =
    crossing.hEdges[3][2] =
    crossing.vEdges[2][2] =
    crossing.vEdges[2][3] =
      1;
  expect(analyze(p, crossing)).toMatchObject({
    solved: false,
    branch: true,
    conflicts: new Set([14]),
  });
  const fork = rectangle(2, 2);
  fork.vEdges[0][1] = fork.vEdges[1][1] = 1;
  expect(analyze(p, fork)).toMatchObject({
    solved: false,
    branch: true,
    conflicts: new Set([1, 13]),
  });
  const broken = rectangle(2, 2);
  broken.vEdges[0][2] = 0;
  expect(analyze(p, broken)).toMatchObject({ solved: false, open: true });
});

test('malformed matrices, dots and seeds cannot be verified or replayed', () => {
  for (const seed of [-0, -1, 2 ** 32, NaN, 1.2, '2'])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, '1', 1.5]) expect(generate(level, 0)).toBeNull();
  const dot = session.dots[0];
  for (const bad of [
    { size: 8 },
    { level: '1' },
    { dots: [] },
    { dots: [dot, dot] },
    { dots: [null] },
    ...[
      { dr: -0 },
      { dr: 11 },
      { dc: -1 },
      { dc: 11 },
      { dr: 1, dc: 1 },
      { dr: 0.5 },
      { dc: '2' },
      { dc: undefined },
      { seed: 2 },
    ].map((patch) => ({ dots: [{ ...dot, ...patch }] })),
  ])
    expect(validPuzzle({ ...session, ...bad })).toBe(false);
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, solution })).toBe(false);
  for (const key of ['hEdges', 'vEdges']) {
    const rows = solution[key];
    for (const matrix of [
      null,
      [],
      rows.slice(1),
      [...rows, []],
      [rows[0].slice(1), ...rows.slice(1)],
      [[...rows[0], 0], ...rows.slice(1)],
      [null, ...rows.slice(1)],
    ]) {
      expect(verify(session, { ...solution, [key]: matrix })).toBe(false);
    }
    for (const v of [
      -1,
      -0,
      0.5,
      2,
      Infinity,
      NaN,
      null,
      '0',
      false,
      undefined,
    ]) {
      const edges = rectangle(4, 4);
      edges[key][1][1] = v;
      expect(verify(session, edges)).toBe(false);
      expect(validReplay({ session_id: 18, size: 6, ...edges })).toBe(false);
    }
  }
});

test('drafts are bound to the full public board and crosses cannot enter replays', () => {
  const restored = restoreMarks(session, solved);
  expect(restored.hEdges[5][4]).toBe(2);
  expect(restored.vEdges).toEqual(solution.vEdges);
  for (const patch of [
    { seed: 1 },
    { vEdges: [] },
    { board: { ...blank.board, detail: {} } },
    { board: generate(1, 0).puzzle },
  ])
    expect(restoreMarks(session, { ...solved, ...patch })).toEqual(
      emptyEdges(6),
    );
  const payload = { session_id: 18, ...solution };
  expect(validReplay(payload)).toBe(true);
  for (const patch of [
    { session_id: 0 },
    { session_id: '18' },
    { size: 8 },
    { score: 3 },
    { level: 1 },
    { ...emptyEdges(6) },
    { hEdges: solved.hEdges },
  ])
    expect(validReplay({ ...payload, ...patch })).toBe(false);
});
test('all edges are reachable by keyboard and stay visible across section boundaries', () => {
  for (const n of [6, 8, 10]) {
    const visited = new Map([['1,0', { x: 1, y: 0 }]]);
    for (const point of visited.values()) {
      for (const key of ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) {
        const next = nextEdge(point, key, n);
        const { x, y } = next;
        expect((x + y) % 2).toBe(1);
        visited.set([x, y].join(','), next);
        for (const span of [4, 5, n]) {
          const start = visibleOrigin({ x: n - 4, y: 0 }, next, span, n);
          expect(
            start.x <= x / 2 &&
              x / 2 <= start.x + span - 1 &&
              start.x + span <= n,
          ).toBe(true);
          expect(
            start.y <= y / 2 &&
              y / 2 <= start.y + span - 1 &&
              start.y + span <= n,
          ).toBe(true);
        }
      }
    }
    expect(visited.size).toBe(2 * n * (n - 1));
  }
});

test('paging is reversible with no gaps between adjacent endpoints', () => {
  for (const [n, span, starts] of [
    [6, 4, [0, 2]],
    [8, 4, [0, 2, 4]],
    [10, 4, [0, 3, 6]],
    [8, 5, [0, 3]],
  ]) {
    for (let i = 1; i < starts.length; i++) {
      expect(pageStart(starts[i - 1], 1, span, n)).toBe(starts[i]);
      expect(pageStart(starts[i], -1, span, n)).toBe(starts[i - 1]);
      expect(starts[i] - starts[i - 1]).toBeLessThan(span);
    }
  }
});

test('reward views accept disabled payouts and fractional coins but reject incomplete or unusable rules', () => {
  const rule = {
    daily_rewards: 0,
    min_seconds_per_coin: 0,
    tiers: [{ score: 2, coins: 0.01 }],
  };
  const progress = {
    earned_today: 0,
    plays_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    seconds_today: 0,
    rewards_today: 0,
    ip_rewards_today: 0,
    pending_reward: 0,
  };
  const view = {
    balance: 0,
    best_score: 0,
    free_daily_limit: 0,
    rule,
    progress,
  };
  expect(validRewardView(view)).toBe(true);
  for (const tiers of [null, [], [null], 'bad', [{ score: 4, coins: 1 }]]) {
    expect(validRewardView({ ...view, rule: { ...rule, tiers } })).toBe(false);
  }
  expect(validRewardView({ ...view, progress: {} })).toBe(false);
  expect(validRewardView({ ...view, balance: null })).toBe(false);
  for (const malformed of [
    null,
    { ...view, rule: null },
    { ...view, progress: null },
    { ...view, rule: undefined },
    { ...view, progress: undefined },
  ])
    expect(validRewardView(malformed)).toBe(false);
  const receipt = {
    ...view,
    session_id: 18,
    score: 1,
    best_score: 1,
    reward: 0,
    limited_by: '',
    progress: {
      ...progress,
      plays_today: 1,
      free_earned_today: 0,
      ip_free_earned_today: 0,
    },
  };
  const payload = { session_id: 18, ...solution };
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const patch of [
    { session_id: 19 },
    { score: 2, best_score: 2 },
    { best_score: 0 },
    { balance: -1 },
    { reward: -0 },
    { limited_by: 'unknown' },
    { detail: {} },
    { progress: { ...progress, seconds_today: undefined } },
    { progress: { ...receipt.progress, pending_reward: -0.5 } },
    { rule: { ...rule, tiers: [...rule.tiers, ...rule.tiers] } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'midloop')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'midloop').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).midloop).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.midloop.name',
  });
  expect(getGameLevelNames((k) => k).midloop).toEqual([
    'games.midloop.easy',
    'games.midloop.medium',
    'games.midloop.hard',
  ]);
  expect(GAME_ICONS.midloop).toBe(MidLoopIcon);
  expect(GAME_PAGES.midloop).toBeDefined();
});

function mountGame(props, options) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <MidLoopGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.midloop.' + key)),
    edge: (x, y) => tree.root.findByProps({ 'data-x': x, 'data-y': y }),
    unmount: () => act(() => tree.unmount()),
  };
}
test('tap cycles, right-click excludes, focus moves, and undo and redo span resets', async () => {
  const game = mountGame({ onStart: async () => ({ data: session }) });
  await act(async () => game.button('start').props.onClick());
  const tap = () => act(() => game.edge(1, 0).props.onClick({ detail: 0 }));
  const mark = () => game.edge(1, 0).props['data-mark'];
  const key = (k) => ({ key: k, preventDefault() {} });
  for (const next of [1, 2, 0]) {
    tap();
    expect(mark()).toBe(next);
  }
  act(() => game.edge(1, 0).props.onContextMenu(key('')));
  expect(mark()).toBe(2);
  act(() => game.edge(1, 0).props.onKeyDown(key('ArrowDown')));
  expect(game.edge(0, 1).props.tabIndex).toBe(0);
  act(() => game.edge(0, 1).props.onKeyDown(key('Enter')));
  expect(game.edge(0, 1).props['data-mark']).toBe(1);
  act(() => game.button('reset').props.onClick());
  expect(mark()).toBe(0);
  act(() => game.button('undo').props.onClick());
  expect(mark()).toBe(2);
  act(() => game.button('redo').props.onClick());
  expect(mark()).toBe(0);
  act(() =>
    game.root
      .findByProps({ className: 'midloop-stage' })
      .props.onKeyDown({ ...key('z'), ctrlKey: true }),
  );
  expect(mark()).toBe(2);
  tap();
  expect(game.button('redo').props.disabled).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('keyboard solution accepts an alternate loop and sends only binary edges', async () => {
  const sent = [];
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (payload) => {
      sent.push(payload);
      return { data: receipt };
    },
  });
  await act(async () => game.button('start').props.onClick());
  const key = (x, y, key) =>
    act(() => game.edge(x, y).props.onKeyDown({ key, preventDefault() {} }));
  key(9, 10, 'X');
  for (const [axis, dx, dy] of [
    ['hEdges', 1, 0],
    ['vEdges', 0, 1],
  ]) {
    alternate[axis].forEach((row, r) =>
      row.forEach((v, c) => {
        if (v) key(2 * c + dx, 2 * r + dy, ' ');
      }),
    );
  }
  expect(
    game.root.findByProps({ className: 'midloop-status' }).props['data-state'],
  ).toBe('good');
  expect(game.root.findAllByProps({ className: 'midloop-good' })).toHaveLength(
    3,
  );
  expect(game.root.findAllByProps({ 'data-dot': 'center' })).toHaveLength(3);
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual([{ session_id: 18, ...alternate }]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});
test('pointer capture interpolates a missed corner, ignores other pointers and undoes the stroke once', async () => {
  const game = mountGame({
    onStart: async () => ({ data: session }),
  });
  await act(async () => game.button('start').props.onClick());
  const board = game.root.findByProps({ className: 'midloop-board' });
  const rect = { left: 100, top: 200, width: 192, height: 192 };
  let captured;
  const pointer = (x, y) => ({
    button: 0,
    pointerId: 3,
    clientX: 100 + (x + 1) * 16,
    clientY: 200 + (y + 1) * 16,
    currentTarget: {
      getBoundingClientRect: () => rect,
      setPointerCapture: (id) => {
        captured = id;
      },
    },
    target: { dataset: {} },
  });
  act(() => {
    board.props.onPointerDown(pointer(0, 0));
    board.props.onPointerMove(pointer(5, 0));
    board.props.onPointerCancel({ pointerId: 4 });
    board.props.onPointerUp(pointer(6, 4));
  });
  expect(captured).toBe(3);
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(5);
  expect(game.edge(6, 3).props['data-mark']).toBe(1);
  act(() => game.button('undo').props.onClick());
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(0);
  expect(game.button('undo').props.disabled).toBe(true);

  // A stroke may start on a crossed edge and end at the very next
  // vertex. It paints a line, while tapping the same cross clears it.
  act(() => game.edge(1, 0).props.onContextMenu({ preventDefault() {} }));
  const down = pointer(1, 0);
  down.target.dataset = { x: '1', y: '0' };
  act(() => {
    board.props.onPointerDown(down);
    board.props.onPointerUp(pointer(2, 0));
  });
  expect(game.edge(1, 0).props['data-mark']).toBe(1);
  act(() => game.button('undo').props.onClick());
  expect(game.edge(1, 0).props['data-mark']).toBe(2);
  act(() => {
    board.props.onPointerDown(down);
    board.props.onPointerUp(pointer(1, 0));
  });
  expect(game.edge(1, 0).props['data-mark']).toBe(0);
  game.unmount();
});

test('a stroke keeps its initial coordinates and releases capture when the viewport shrinks', async () => {
  const previous = globalThis.ResizeObserver;
  let resize, captured;
  const host = { clientWidth: 384, querySelector: () => null };
  globalThis.ResizeObserver = class {
    constructor(fn) {
      resize = fn;
    }
    observe() {}
    disconnect() {}
  };
  const game = mountGame(
    { onStart: async () => ({ data: session }) },
    {
      createNodeMock: ({ props }) =>
        props.className === 'midloop-frame' ? host : null,
    },
  );
  try {
    await act(async () => game.button('start').props.onClick());
    const board = game.root.findByProps({ className: 'midloop-board' });
    let top = 100;
    const target = {
      getBoundingClientRect: () => ({ top, left: 0, width: 384, height: 384 }),
      setPointerCapture(id) {
        captured = id;
      },
      hasPointerCapture: (id) => captured === id,
      releasePointerCapture(id) {
        expect(id).toBe(captured);
        captured = null;
      },
    };
    const pointer = (x) => ({
      pointerId: 7,
      button: 0,
      target: { dataset: {} },
      currentTarget: target,
      clientX: x,
      clientY: 132,
    });
    act(() => board.props.onPointerDown(pointer(32)));
    expect(captured).toBe(7);
    act(() => board.props.onPointerMove(pointer(96)));
    top = 36; // A status message above the board changed height.
    act(() => board.props.onPointerMove(pointer(160)));
    expect(game.edge(3, 0).props['data-mark']).toBe(1);
    act(() => {
      host.clientWidth = 192;
      resize();
    });
    expect(captured).toBeNull();
    act(() => board.props.onPointerUp(pointer(32)));
    act(() => game.button('undo').props.onClick());
    expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(0);
  } finally {
    game.unmount();
    if (previous === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = previous;
  }
});

test('resume and settlement reveal the new stage and focus a usable control', async () => {
  let focus;
  const reveals = [];
  const game = mountGame(
    {
      onResume: async () => ({ data: session, marks: solved }),
      onFinish: async () => ({
        data: receipt,
      }),
    },
    {
      createNodeMock: ({ props }) =>
        props.className === 'midloop-frame'
          ? null
          : {
              focus() {
                focus = props.className || props.children.at(-1);
              },
              scrollIntoView({ block }) {
                reveals.push([props.className, block]);
              },
            },
    },
  );
  await act(async () => game.button('resume').props.onClick());
  expect(focus).toBe('midloop-edge');
  expect(reveals).toContainEqual(['midloop-stage', 'start']);
  expect(reveals).toContainEqual(['midloop-primary', 'nearest']);
  reveals.length = 0;
  await act(async () => game.button('finish').props.onClick());
  expect(focus).toBe('games.midloop.again');
  expect(reveals).toContainEqual(['midloop-stage', 'start']);
  game.unmount();
});

test.each([8, 10])(
  'editing, paging and zoom restore focus to absolute edges on boards of size %i',
  async (n) => {
    const previous = globalThis.ResizeObserver;
    let resize, focused;
    const host = { clientWidth: 256, querySelector: () => null };
    globalThis.ResizeObserver = class {
      constructor(fn) {
        resize = fn;
      }
      observe() {}
      disconnect() {}
    };
    const data = { ...generate((n - 4) / 2, 42).puzzle, session_id: n };
    const game = mountGame(
      { onResume: async () => ({ data }) },
      {
        createNodeMock: ({ props }) => {
          if (props.className === 'midloop-frame') return host;
          if (props.className === 'midloop-edge')
            return {
              focus() {
                focused = [props['data-x'], props['data-y']];
              },
            };
          return null;
        },
      },
    );
    const nav = (key) =>
      game.root.findByProps({ 'aria-label': 'games.midloop.' + key });
    const press = (key) =>
      game.root
        .findByProps({ tabIndex: 0 })
        .props.onKeyDown({ key, preventDefault() {} });
    try {
      await act(async () => game.button('resume').props.onClick());
      for (const key of ['right', 'right', 'down', 'down'])
        act(() => nav(key).props.onClick());
      const x = 2 * (n - 4) + 1,
        y = 2 * (n - 4);
      expect(focused).toEqual([x, y]);
      act(() => press('ArrowDown'));
      expect(focused).toEqual([x - 1, y + 1]);
      act(() => press('X'));
      expect(game.edge(x - 1, y + 1).props['data-mark']).toBe(2);
      act(() => nav('overview').props.onClick());
      expect(game.button('undo').props.disabled).toBe(true);
      expect(game.button('reset').props.disabled).toBe(true);
      expect(
        game.root.findAllByProps({ className: 'midloop-edge' }),
      ).toHaveLength(0);
      act(() => nav('back').props.onClick());
      expect(focused).toEqual([x - 1, y + 1]);
      act(() => nav('overview').props.onClick());
      act(() => {
        host.clientWidth = 640;
        resize();
      });
      expect(
        game.root.findAllByProps({ className: 'midloop-edge' }),
      ).toHaveLength(2 * n * (n - 1));
      act(() => {
        host.clientWidth = 192;
        resize();
      });
      expect(game.edge(x - 1, y + 1).props.tabIndex).toBe(0);
      expect(game.edge(x - 1, y + 1).props['data-mark']).toBe(2);
      act(() => press('ArrowLeft'));
      expect(focused).toEqual([x - 2, y + 2]);
      act(() => press('Enter'));
      expect(game.edge(x - 2, y + 2).props['data-mark']).toBe(1);
    } finally {
      game.unmount();
      if (previous === undefined) delete globalThis.ResizeObserver;
      else globalThis.ResizeObserver = previous;
    }
  },
);

test('unmounting retires a delayed start or finish before it can save or leave a round', async () => {
  for (const finish of [false, true]) {
    let release,
      writes = 0,
      leaves = 0;
    const delayed = new Promise((done) => {
      release = done;
    });
    const game = mountGame({
      onResume: async () =>
        finish ? { data: session, marks: solved } : delayed,
      onFinish: async () => delayed,
      onProgress: () => {
        writes++;
      },
      onLeave: () => {
        leaves++;
      },
    });
    if (finish) await act(async () => game.button('resume').props.onClick());
    let response;
    act(() => {
      response = game.button(finish ? 'finish' : 'resume').props.onClick();
    });
    game.unmount();
    release(finish ? { expired: true } : { data: session });
    await response;
    expect(writes).toBe(finish ? 1 : 0);
    expect(leaves).toBe(0);
  }
});

test('double start and submit are locked, uncertain retries send only the exact original answer', async () => {
  const sent = [];
  let starts = 0;
  const game = mountGame({
    onResume: async () => {
      starts++;
      return { data: session, marks: solved };
    },
    onFinish: async (payload) => {
      sent.push(payload);
      if (sent.length === 1) return { network: true };
      return { data: receipt };
    },
  });
  for (const key of ['resume', 'finish']) {
    const click = game.button(key).props.onClick;
    await act(async () => {
      await Promise.all([click(), click()]);
    });
  }
  expect(starts).toBe(1);
  expect(sent).toEqual([{ session_id: 18, ...solution }]);
  expect(game.edge(1, 0).props.disabled).toBe(true);
  expect(game.button('undo').props.disabled).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(sent).toEqual(Array(2).fill({ session_id: 18, ...solution }));
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('a definitive refusal leaves the answer editable and expiry retires the board', async () => {
  let count = 0;
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async () =>
      ++count === 1 ? { error: 'early' } : { expired: true },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  expect(game.edge(1, 0).props.disabled).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('midloop:v1:31', initial);
  const events = new EventTarget();
  let hook,
    tree,
    readable = true,
    fail = false,
    full = false;
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => {
      if (full) throw new Error('QuotaExceededError');
      disk.set(key, value);
    },
    removeItem: (key) => disk.delete(key),
  };
  const config = {
    storage: () => storage,
    events,
    locks,
    getUserId,
    read: (key, limit) => {
      if (!readable) return { ok: false, value: null };
      return readGameStorage(key, limit, () => storage);
    },
    write: (key, value) => {
      if (fail) return { ok: false };
      storage.setItem(key, JSON.stringify(value));
      return { ok: true };
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function TestDraft({ userId = 31 }) {
    hook = usePuzzleStorage(userId, 'midloop', parseDraft, validReplay, config);
    return null;
  }
  act(() => {
    tree = create(<TestDraft />);
  });
  return {
    disk,
    hook: () => hook,
    account: (userId) => act(() => tree.update(<TestDraft userId={userId} />)),
    blockReads: () => {
      readable = false;
    },
    fillQuota: () => {
      full = true;
    },
    fail: () => {
      fail = true;
    },
    sync: (key) =>
      act(() => {
        events.dispatchEvent(
          Object.assign(new Event('storage'), {
            key,
            newValue: storage.getItem(key),
          }),
        );
      }),
    close: () => act(() => tree.unmount()),
  };
}

test('a menu observes new notes without reloading and unreadable storage is never overwritten', () => {
  const h = storageHarness();
  const key = 'midloop:v1:31';
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  act(() => h.hook().leave());
  const next = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, next);
  h.sync(key);
  expect(h.hook().revision).toBe(0);
  expect(h.hook().open(18)).toEqual(solved);
  h.blockReads();
  act(() => h.hook().save(18, blank));
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(18)).toEqual(blank);
  act(() => h.hook().clear(18));
  expect(h.disk.get(key)).toBe(next);
  h.close();
});

test('a stale tab cannot overwrite new notes, clear a newer session or resurrect a deleted draft', () => {
  const h = storageHarness();
  const key = 'midloop:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() =>
    old.save(18, {
      ...blank,
      hEdges: alternate.hEdges,
      vEdges: alternate.vEdges,
    }),
  );
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().revision).toBe(1);
  expect(h.hook().open(18)).toEqual(solved);
  h.disk.delete(key);
  h.sync(key);
  act(() => old.save(18, blank));
  expect(h.disk.has(key)).toBe(false);
  h.disk.set(key, JSON.stringify({ session_id: 22, marks: blank }));
  h.sync(key);
  act(() => old.clear(18));
  expect(h.hook().open(18)).toBeNull();
  expect(h.hook().open(22)).toEqual(blank);
  const rev = h.hook().revision;
  h.sync('midloop:v1:10');
  expect(h.hook().revision).toBe(rev);
  h.close();
});

test('failed persistence keeps unsaved edits and recovered replays reject extra fields', () => {
  const h = storageHarness();
  h.fail();
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  expect(h.hook().warning).toBe(true);
  act(() => h.hook().leave());
  expect(h.hook().open(18)).toEqual(blank);
  const store = h.hook().store.current;
  store.save({ session_id: 23, ...solution, score: 3 }, Date.now());
  store.save({ session_id: 24, ...solution }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:midloop:24';
  h.disk.delete(key);
  h.sync(key);
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});

test('truncated and structurally invalid drafts recover using only the new board', () => {
  for (const initial of [
    '{"session_id":18,"marks":[',
    '{"session_id":17,"session_id":18,"marks":' + JSON.stringify(blank) + '}',
    JSON.stringify({ session_id: 18, marks: blank }).replace('[0,', '[-0,'),
    JSON.stringify({ session_id: 18, marks: blank }) + ' '.repeat(100000),
    '{"session_id":18,"marks":' +
      '['.repeat(10000) +
      '0' +
      ']'.repeat(10000) +
      '}',
    JSON.stringify({ session_id: 18, marks: { ...blank, hEdges: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('midloop:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'midloop:v1:31';
  const locks = {
    request: async (name, callback) => {
      queue.push([name, callback]);
    },
  };
  const h = storageHarness({ locks });
  const latest = solved;
  h.hook().open(18);
  act(() => {
    h.hook().save(18, blank);
    h.hook().save(18, latest);
  });
  expect(queue[0][0]).toBe(key);
  act(() => queue.shift()[1]());
  expect(h.disk.has(key)).toBe(false);
  act(() => queue.shift()[1]());
  expect(JSON.parse(h.disk.get(key)).marks).toEqual(latest);
  act(() => h.hook().save(18, blank));
  h.disk.delete(key);
  act(() => queue.shift()[1]());
  expect(h.disk.has(key)).toBe(false);
  expect(h.hook().revision).toBe(1);
  h.hook().open(19);
  act(() => h.hook().save(19, latest));
  h.close();
  act(() => queue.shift()[1]());
  expect(h.disk.has(key)).toBe(false);
});

test('delayed replay responses cannot replace or erase another tab’s solution', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:midloop:18';
  const first = { session_id: 18, ...solution };
  const second = { session_id: 18, ...alternate };
  const resolve = h.hook().beginReplay(first, false);
  const other = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: second,
  });
  h.disk.set(key, other);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([second]);
  act(() => {
    expect(h.hook().beginReplay(first, false)).toBeNull();
  });
  expect(h.disk.get(key)).toBe(other);
  const recover = h.hook().beginReplay(second, true);
  act(() => {
    expect(recover()).toBe(true);
    h.hook().refresh();
  });
  expect(h.disk.has(key)).toBe(false);
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('switching users retires pending, active and queued writes even with matching session IDs', () => {
  const queued = [];
  const h = storageHarness({
    locks: { request: async (_, run) => queued.push(run) },
  });
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  old.store.current.save({ session_id: 42, ...solution }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set('midloop:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('midloop:v1:31')).toBe(false);
  expect(h.disk.get('midloop:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:midloop:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('midloop:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:midloop:';
  const store = h.hook().store.current;
  store.save({ session_id: 18, ...solution }, Date.now());
  const record = JSON.parse(h.disk.get(prefix + 18));
  const replacement = {
    ...record,
    payload: { session_id: 18, ...alternate },
  };
  h.disk.set(prefix + 18, JSON.stringify(replacement));
  h.sync(prefix + 18);
  expect(h.hook().pending).toEqual([replacement]);
  for (const [id, override] of [
    [19, { savedAt: { toString: null, valueOf: null } }],
    [25, { savedAt: -1 }],
    [26, { savedAt: record.startedAt - 1 }],
    [27, { savedAt: 0.5 }],
    [28, { savedAt: record.startedAt + 86400000 }],
    [20, { extra: 'x'.repeat(100000) }],
    [21, { startedAt: 1e100, expiresAt: 1e100 }],
    [22, { sessionId: 18 }],
  ]) {
    h.disk.set(
      prefix + id,
      JSON.stringify({
        ...record,
        sessionId: id,
        payload: { session_id: id, ...solution },
        ...override,
      }),
    );
    h.sync(prefix + id);
    expect(h.hook().pending).toEqual([replacement]);
    expect(h.disk.has(prefix + id)).toBe(false);
  }
  h.hook().open(30);
  h.disk.clear();
  h.sync(null);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().revision).toBe(1);
  h.close();
});

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:midloop:18';
  const payload = { session_id: 18, ...solution };
  h.hook().store.current.save(payload, Date.now() - 100);
  act(() => {
    h.hook().refresh();
  });
  const queued = h.hook().beginReplay(h.hook().pending[0].payload, true);
  const record = JSON.parse(h.disk.get(key));
  const newer = JSON.stringify({
    ...record,
    startedAt: record.startedAt - 1,
    expiresAt: record.expiresAt - 1,
  });
  h.disk.set(key, newer);
  await act(async () => queue.shift()());
  expect(await queued).toBeNull();
  expect(h.disk.get(key)).toBe(newer);
  h.close();
});

test('a first submit or memory-only retry cannot take over a matching replay from another tab', () => {
  const key = 'game-replay:v1:31:midloop:18';
  const payload = { session_id: 18, ...solution };
  for (const retry of [false, true]) {
    const h = storageHarness();
    h.hook().open(18);
    if (retry) {
      h.fillQuota();
      act(() => {
        expect(h.hook().beginReplay(payload, false)).toBeFunction();
      });
      expect(h.disk.has(key)).toBe(false);
    }
    // Another tab persisted the same answer before the storage event arrived.
    const startedAt = Date.now() - 100;
    const record = JSON.stringify({
      version: 1,
      userId: 31,
      game: 'midloop',
      sessionId: 18,
      startedAt,
      expiresAt: startedAt + 7200000,
      savedAt: startedAt,
      payload,
    });
    h.disk.set(key, record);
    act(() => {
      expect(h.hook().beginReplay(payload, retry)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(record);
    expect(h.hook().pending).toEqual([JSON.parse(record)]);
    act(() => {
      const resolve = h.hook().beginReplay(payload, true);
      expect(resolve()).toBe(true);
    });
    expect(h.disk.has(key)).toBe(false);
    h.close();
  }
});

test('receipt cleanup waiting for a lock retires with its account or component', async () => {
  for (const switchUser of [false, true]) {
    const queue = [];
    const h = storageHarness({
      initial: JSON.stringify({
        session_id: 18,
        marks: solved,
      }),
      locks: {
        request: (_, run) =>
          new Promise((resolve) => queue.push(() => resolve(run()))),
      },
    });
    h.hook().open(18);
    const pending = h
      .hook()
      .beginReplay({ session_id: 18, ...solution }, false);
    await act(async () => queue.shift()());
    const acknowledge = await pending;
    const saved = new Map(h.disk);
    const cleanup = acknowledge({ clearDraft: true });
    if (switchUser) h.account(32);
    else h.close();
    await act(async () => queue.shift()());
    expect(await cleanup).toBeNull();
    expect(h.disk).toEqual(saved);
    if (switchUser) h.close();
  }
});

test('a changed HTTP account retires queued writes before React receives the storage event', async () => {
  let owner = 31;
  const queue = [];
  const h = storageHarness({
    getUserId: () => owner,
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  h.hook().open(18);
  h.hook().save(18, solved);
  const queued = h.hook().beginReplay({ session_id: 18, ...solution }, false);
  owner = 32;
  await act(async () => {
    for (const run of queue) run();
  });
  expect(await queued).toBeNull();
  expect(h.hook().unchanged()).toBe(false);
  expect(h.disk.size).toBe(0);
  h.close();
});

test('an explicit read limit cannot relax the puzzle record limit', () => {
  const storage = () => ({
    getItem: () => JSON.stringify({ data: 'x'.repeat(2048) }),
  });
  for (const key of ['midloop:v1:31', 'game-replay:v1:31:midloop:18']) {
    expect(readGameStorage(key, 4096, storage).ok).toBe(false);
  }
  expect(readGameStorage('user', 4096, storage).ok).toBe(true);
});

test('invalid contexts and throwing or revoked account objects cannot open a session', () => {
  const broken = {
    get id() {
      throw new Error('getter');
    },
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const user of [
    undefined,
    null,
    '31',
    [],
    { id: '31' },
    Object.create({ id: 31 }),
    {
      get id() {
        return 31;
      },
    },
    new Proxy({ id: 32 }, { get: () => 31 }),
    broken,
    revoked.proxy,
    new Proxy(
      { id: 31 },
      {
        get() {
          throw Error();
        },
      },
    ),
  ]) {
    expect(accountId(user)).toBeNull();
    expect(contextUserId([{ user }])).toBeNull();
  }
  expect(
    contextUserId([
      {
        get user() {
          throw new Error('retired');
        },
      },
    ]),
  ).toBeNull();
  expect(contextUserId(revoked.proxy)).toBeNull();
  expect(contextUserId([{ user: { id: 31 } }])).toBe(31);
});
test('invalid owners and late 401 responses cannot submit or clear another login', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let user = null;
  const storage = {
    getItem: () => user,
    removeItem: () => {
      user = null;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
  try {
    let dispatches = 0;
    const gate = Promise.withResolvers();
    const api = axios.create({
      adapter: async (config) => {
        dispatches++;
        expect(config.skipErrorHandler).toBe(true);
        expect(config.headers.get('New-API-User')).toBe('31');
        await gate.promise;
        throw { response: { status: 401 } };
      },
    });
    api.interceptors.request.use((config) => {
      config.headers.set('New-API-User', storedUserId());
      return config;
    });
    const submit = () =>
      requestGame(api, 31, (k) => k, '/api/game/midloop/submit', {
        body: answer,
      });
    for (const id of [null, {}, [31], '31', -1, 0, 1.1, 2 ** 53]) {
      user = JSON.stringify({ id });
      expect(storedUserId()).toBeNull();
      expect((await submit()).network).toBe(true);
    }
    user = '{"id":31}';
    const switched = submit();
    user = '{"id":32}';
    expect((await switched).network).toBe(true);
    expect(dispatches).toBe(0);
    user = '{"id":31}';
    const delayed = submit();
    await Promise.resolve();
    await Promise.resolve();
    expect(dispatches).toBe(1);
    user = '{"id":32}';
    gate.resolve();
    expect(await delayed).toEqual({
      network: true,
      error: 'games.midloop.changed',
    });
    expect(storedUserId()).toBe(32);
    user = '{"id":31}';
    expect((await submit()).auth).toBe(true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('only a definite refusal can retire a pending submission', async () => {
  for (const [status, message, network] of [
    [400, 'invalid grid', false],
    [400, {}, true],
    [403, '  ', true],
    [408, 'timeout', true],
    [503, 'retry', true],
  ]) {
    const api = axios.create({
      headers: { 'New-API-User': '31' },
      adapter: async () => {
        throw { response: { status, data: { message } } };
      },
    });
    const result = await requestGame(api, 31, (key) => key, '/submit', {
      body: answer,
      getUserId: () => 31,
    });
    expect(result.network).toBe(network);
    expect(typeof result.error).toBe('string');
  }
});

function memoryStorage(disk) {
  return {
    get length() {
      return disk.size;
    },
    key: (index) => [...disk.keys()][index],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
}

test('the first mismatched account read retires a live board and preserves the original pending result', async () => {
  const disk = new Map([['user', '{"id":31}']]);
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: memoryStorage(disk),
  };
  const original = {};
  for (const [key, value] of Object.entries(globals)) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let tree, draft, account;
  function Board({ getUserId }) {
    draft = usePuzzleStorage(31, 'midloop', parseDraft, validReplay, {
      getUserId,
    });
    return <section />;
  }
  function Page() {
    account = useGameAccount(31);
    return account.owner === 31 ? (
      <Board getUserId={account.getUserId} />
    ) : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    // The app's own same-tab login event must work without a frame or
    // a later focus, input or network event to reveal the account change.
    act(() => setUserData({ id: 32 }));
    expect(tree.toJSON()).toBeNull();
    act(() => setUserData({ id: 31 }));
    expect(tree.toJSON()).not.toBeNull();
    draft.open(18);
    act(() => draft.save(18, solved));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:midloop:18';
    const pending = disk.get(key);
    expect(JSON.parse(pending).payload).toEqual(answer);
    const sent = Promise.withResolvers();
    const response = Promise.withResolvers();
    const api = axios.create({
      headers: { 'New-API-User': '31' },
      adapter: () => {
        sent.resolve();
        return response.promise;
      },
    });
    const submit = requestGame(api, 31, (key) => key, '/submit', {
      body: answer,
      getUserId: account.getUserId,
    });
    await sent.promise;
    disk.set('user', '{"id":32}');
    await act(async () => {
      response.reject({ response: { status: 401 } });
      expect((await submit).network).toBe(true);
    });
    expect(tree.toJSON()).toBeNull();
    expect(await resolve({ clearDraft: true })).toBeNull();
    expect(disk.get('user')).toBe('{"id":32}');
    expect(disk.get(key)).toBe(pending);
    expect(JSON.parse(disk.get('midloop:v1:31')).marks).toEqual(solved);
    expect(disk.has('midloop:v1:32')).toBe(false);
    for (const raw of [
      '{"id":{}}',
      '{"id":[31]}',
      '{',
      '{"id":32}',
      '{"id":32,"id":31}',
      '{"id":31.0000000000000001}',
    ]) {
      disk.set('user', '{"id":31}');
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(tree.toJSON()).not.toBeNull();
      disk.set('user', raw);
      act(() => {
        draft.unchanged();
      });
      expect(tree.toJSON()).toBeNull();
      expect(disk.get(key)).toBe(pending);
    }
    disk.set('user', '{"id":31}');
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user' }),
      );
    });
    expect(draft.pending.map((r) => r.payload)).toEqual([answer]);
    disk.delete('user');
    act(() => {
      window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
    });
    expect(tree.toJSON()).toBeNull();
  } finally {
    act(() => tree?.unmount());
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'midloop',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [6, 8, 10].map((size, i) => ({ level: i + 1, size })),
    play_turnstile: { required: false, site_key: '' },
    game_day: '2026-12-25',
    server_time: 1798156800,
    day_ends_at: 1798243200,
  };
  expect(validInfo(info)).toBe(true);
  expect(validState({ session })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  expect(validState({})).toBe(false);
  for (const field of ['detail', 'solution', 'seed']) {
    expect(validInfo({ ...info, [field]: 1 })).toBe(false);
    expect(validState({ session, [field]: 1 })).toBe(false);
    expect(validState({ session: { ...session, [field]: 1 } })).toBe(false);
    expect(validReceipt({ ...receipt, [field]: 1 }, answer)).toBe(false);
  }
  expect(validInfo({ ...info, levels: info.levels.toReversed() })).toBe(false);
  expect(validInfo({ ...info, play_turnstile: null })).toBe(false);
});

test('IME composition cannot move the keyboard cursor or undo. WASD and X work afterwards', async () => {
  const game = mountGame({ onStart: async () => ({ data: session }) });
  await act(async () => game.button('start').props.onClick());
  const press = (key, extra = {}) =>
    act(() =>
      game.edge(1, 0).props.onKeyDown({ key, preventDefault() {}, ...extra }),
    );
  press(' ');
  for (const extra of [
    { isComposing: true },
    { keyCode: 229 },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    press('D', extra);
    press('x', extra);
    act(() =>
      game.root
        .findByProps({ className: 'midloop-stage' })
        .props.onKeyDown({ key: 'z', ctrlKey: true, ...extra }),
    );
    expect(game.edge(1, 0).props.tabIndex).toBe(0);
    expect(game.edge(1, 0).props['data-mark']).toBe(1);
  }
  press('D');
  expect(game.edge(3, 0).props.tabIndex).toBe(0);
  press('x');
  expect(game.edge(1, 0).props['data-mark']).toBe(2);
  game.unmount();
});

test('dragging across a line erases one stroke and the cross tool paints exclusions', async () => {
  const game = mountGame({ onStart: async () => ({ data: session }) });
  await act(async () => game.button('start').props.onClick());
  const board = game.root.findByProps({ className: 'midloop-board' });
  const pointer = (x, id = 1) => ({
    pointerId: id,
    button: 0,
    currentTarget: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 384,
        height: 384,
      }),
      setPointerCapture() {},
    },
    target: { dataset: {} },
    clientX: 32 + x * 64,
    clientY: 32,
  });
  const stroke = () =>
    act(() => {
      board.props.onPointerDown(pointer(0));
      board.props.onPointerDown(pointer(5, 2));
      board.props.onPointerMove(pointer(1));
      board.props.onPointerMove(pointer(5, 2));
      board.props.onPointerUp(pointer(5, 2));
      board.props.onPointerUp(pointer(3));
    });
  stroke();
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(3);
  stroke();
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(0);
  act(() => game.button('undo').props.onClick());
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(3);
  act(() => game.button('cross').props.onClick());
  stroke();
  expect(game.root.findAllByProps({ 'data-mark': 2 })).toHaveLength(3);
  stroke();
  expect(game.root.findAllByProps({ 'data-mark': 2 })).toHaveLength(0);
  game.unmount();
});

test('premature loops stay visibly red when the omitted dot is out of view', async () => {
  const data = {
    ...session,
    dots: [{ dr: 10, dc: 9 }],
  };
  const game = mountGame({ onStart: async () => ({ data }) });
  await act(async () => game.button('start').props.onClick());
  const track = () =>
    game.root.findByProps({ className: 'midloop-rails' }).props.d;
  const errors = () =>
    game.root.findByProps({ className: 'midloop-error-line' }).props.d;
  for (const [x, y] of [
    [1, 0],
    [2, 1],
    [1, 2],
    [0, 1],
  ]) {
    act(() => game.edge(x, y).props.onClick({ detail: 0 }));
  }
  expect(track()).not.toBe('');
  expect(errors()).toBe(track());
  expect(game.root.findAllByProps({ className: 'midloop-bad' })).toHaveLength(
    1,
  );
  act(() => game.button('undo').props.onClick());
  expect(errors()).toBe('');
  expect(game.root.findAllByProps({ className: 'midloop-bad' })).toHaveLength(
    0,
  );
  game.unmount();
});

test('red rings mark a turn at a center, an asymmetric sealed run and a fork', async () => {
  const data = {
    ...session,
    dots: [
      { dr: 2, dc: 2 },
      { dr: 2, dc: 5 },
    ],
  };
  const game = mountGame({ onStart: async () => ({ data }) });
  await act(async () => game.button('start').props.onClick());
  const tap = (x, y) => act(() => game.edge(x, y).props.onClick({ detail: 0 }));
  const rings = () =>
    game.root.findAllByProps({ className: 'midloop-bad' }).length;
  const status = (kind) =>
    game.root.findByProps({ 'data-dot': kind }).props['data-state'];
  expect(game.edge(5, 2).props['aria-label']).toContain('games.midloop.edgeAt');
  expect(game.edge(3, 2).props['aria-label']).toContain(
    'games.midloop.centerAt',
  );
  tap(3, 2);
  tap(2, 1);
  expect(status('center')).toBe('violated');
  expect(rings()).toBe(1);
  tap(5, 2);
  tap(6, 3);
  expect(status('edge')).toBe('violated');
  expect(rings()).toBe(2);
  tap(4, 1);
  expect(rings()).toBe(3);
  expect(
    game.root.findByProps({ className: 'midloop-error-line' }).props.d,
  ).not.toBe('');
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('an incomplete receipt keeps the original answer locked until a verified retry', async () => {
  const sent = [];
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async (payload) => {
      sent.push(payload);
      return {
        data: sent.length === 1 ? { ...receipt, progress: null } : receipt,
      };
    },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  expect(game.edge(1, 0).props.disabled).toBe(true);
  expect(game.button('again')).toBeUndefined();
  await act(async () => game.button('retry').props.onClick());
  expect(game.button('again')).toBeDefined();
  expect(sent).toEqual([answer, answer]);
  game.unmount();
});
