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
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/reflectlink/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { ReflectlinkIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import { setUserData } from '../../../helpers/data';
import {
  publicBoard,
  parseDraft,
  restoreMarks,
  validReplay,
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
import ReflectlinkGame from './ReflectlinkGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'exact Go puzzle and answer, level ' + puzzle.level + ' seed ' + seed,
    () => {
      expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
      expect(analyze(puzzle, solution)).toMatchObject({
        solved: true,
        conflicts: new Set(),
        satisfied: puzzle.mirrors.flat().filter(Boolean).length,
        total: puzzle.mirrors.flat().filter(Boolean).length,
      });
    },
  );
}

function emptyPuzzle() {
  const matrix = (value) =>
    Array.from({ length: 5 }, () => Array(5).fill(value));
  return { size: 5, level: 1, mirrors: matrix(0), clues: matrix(-1) };
}

// Consecutive entries are the endpoints of horizontal or vertical runs.
function drawn(...paths) {
  const e = { size: 5, ...emptyEdges(5) };
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        step = Math.floor(a / 5) === Math.floor(b / 5) ? 1 : 5;
      for (let v = Math.min(a, b); v < Math.max(a, b); v += step)
        e[step === 1 ? 'hEdges' : 'vEdges'][Math.floor(v / 5)][v % 5] = 1;
    }
  }
  return e;
}
const session = { session_id: 18, ...emptyPuzzle() };
session.mirrors[2][0] = 1;
session.mirrors[2][1] = 4;
session.mirrors[3][1] = 1;
session.mirrors[0][0] = 3;
session.clues[2][0] = 4;
const solution = drawn([0, 3, 18, 16, 11, 10, 0]);
const alternate = drawn([0, 4, 19, 16, 11, 10, 0]);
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
const blank = { board: publicBoard(session), ...emptyEdges(5) };
const solved = {
  board: blank.board,
  hEdges: structuredClone(solution.hEdges),
  vEdges: structuredClone(solution.vEdges),
};
solved.hEdges[4][1] = 2;

test('a mirror counts one right + two up + itself = 4 in both solutions', () => {
  for (const edges of [solution, alternate]) {
    expect(verify(session, edges)).toBe(true);
    expect(analyze(session, edges).satisfied).toBe(4);
    for (const wrong of [3, 5]) {
      const p = structuredClone(session);
      p.clues[2][0] = wrong;
      expect(analyze(p, edges)).toMatchObject({
        solved: false,
        lengthError: true,
      });
    }
  }
});

test('crossings preserve rays and pair opposite edges even between connected loops', () => {
  const p = emptyPuzzle();
  const eight = drawn([10, 14, 24, 22, 2, 0, 10]);
  p.mirrors[2][0] = 1;
  p.clues[2][0] = 7;
  expect(verify(p, eight)).toBe(true);
  expect(validReplay({ session_id: 1, ...eight })).toBe(true);
  p.clues[2][0] = 5;
  expect(verify(p, eight)).toBe(false);
  p.clues[2][0] = -1;
  p.mirrors[2][2] = 3;
  expect(analyze(p, eight).direction).toBe(true);
  for (const loops of [
    // These rectangles meet twice. Turning at just one junction would
    // splice the two circuits together into a spurious single loop.
    drawn([0, 3, 13, 10, 0], [6, 9, 24, 21, 6]),
    drawn([5, 9, 19, 15, 5], [1, 3, 23, 21, 1]),
    drawn([0, 1, 6, 5, 0], [18, 19, 24, 23, 18]),
  ]) {
    const analysis = analyze(emptyPuzzle(), loops);
    expect(analysis.split).toBe(true);
    expect(analysis.solved).toBe(false);
    expect(analysis.badEdges.size).toBeGreaterThan(0);
    expect(validReplay({ session_id: 1, ...loops })).toBe(false);
  }
});

test('invalid degrees, missing mirrors, direction errors and malformed input never pass', () => {
  expect(analyze(session, emptyEdges(5))).toMatchObject({
    missing: true,
    solved: false,
  });
  expect(analyze(emptyPuzzle(), drawn([0, 2]))).toMatchObject({
    open: true,
    solved: false,
  });
  expect(
    analyze(emptyPuzzle(), drawn([0, 2, 12, 10, 0], [11, 16])),
  ).toMatchObject({ branch: true, solved: false });
  const wrong = structuredClone(session);
  wrong.mirrors[2][1] = 2;
  expect(analyze(wrong, solution).direction).toBe(true);
  for (const [field, value] of [
    ['clues', -2],
    ['clues', 0],
    ['clues', 2],
    ['clues', 8],
    ['mirrors', 5],
    ['mirrors', 2],
    ['mirrors', -0],
    ['mirrors', null],
  ]) {
    const board = structuredClone(session);
    board[field][2][0] = value;
    expect(validPuzzle(board)).toBe(false);
    expect(validSession(board)).toBe(false);
  }
  for (const field of ['clues', 'mirrors']) {
    const board = structuredClone(session);
    board[field][0].pop();
    expect(validPuzzle(board)).toBe(false);
  }
  for (const value of [-0, null, 2, -1, '1', true, 1.5, NaN]) {
    const e = structuredClone(solution);
    e.hEdges[4][0] = value;
    expect(verify(session, e)).toBe(false);
  }
  for (const seed of [-1, 2 ** 32, Infinity, '0', -0])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, 1.1, '2']) expect(generate(level, 1)).toBeNull();
});
test('drafts are bound to the full public board and crosses cannot enter replays', () => {
  const restored = restoreMarks(session, solved);
  expect(restored.hEdges[4][1]).toBe(2);
  expect(restored.vEdges).toEqual(solution.vEdges);
  for (const patch of [
    { seed: 1 },
    { vEdges: [] },
    { board: { ...blank.board, detail: {} } },
    { board: generate(1, 17).puzzle },
    { board: { ...blank.board, mirrors: emptyPuzzle().mirrors } },
  ])
    expect(restoreMarks(session, { ...solved, ...patch })).toEqual(
      emptyEdges(5),
    );
  const payload = { session_id: 18, ...solution };
  expect(validReplay(payload)).toBe(true);
  for (const patch of [
    { session_id: 0 },
    { session_id: '18' },
    { size: 8 },
    { score: 3 },
    { level: 1 },
    { ...emptyEdges(5) },
    { hEdges: solved.hEdges },
  ])
    expect(validReplay({ ...payload, ...patch })).toBe(false);
});
test('all edges are reachable by keyboard and stay visible across section boundaries', () => {
  for (const n of [5, 6, 7]) {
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
    [7, 4, [0, 3]],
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
  expect(GAME_ORDER.filter((k) => k === 'reflectlink')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'reflectlink').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).reflectlink).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.reflectlink.name',
  });
  expect(getGameLevelNames((k) => k).reflectlink).toEqual([
    'games.reflectlink.easy',
    'games.reflectlink.medium',
    'games.reflectlink.hard',
  ]);
  expect(GAME_ICONS.reflectlink).toBe(ReflectlinkIcon);
  expect(GAME_PAGES.reflectlink).toBeDefined();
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
        <ReflectlinkGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.reflectlink.' + key)),
    edge: (x, y) => tree.root.findByProps({ 'data-x': x, 'data-y': y }),
    unmount: () => act(() => tree.unmount()),
  };
}
test('tap toggles, right-click excludes, focus moves, and undo and redo span resets', async () => {
  const game = mountGame({ onStart: async () => ({ data: session }) });
  await act(async () => game.button('start').props.onClick());
  const tap = () => act(() => game.edge(1, 0).props.onClick({ detail: 0 }));
  const mark = () => game.edge(1, 0).props['data-mark'];
  const key = (k) => ({ key: k, preventDefault() {} });
  for (const next of [1, 0]) {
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
      .findByProps({ className: 'reflectlink-stage' })
      .props.onKeyDown({ ...key('z'), ctrlKey: true }),
  );
  expect(mark()).toBe(2);
  tap();
  expect(game.button('redo').props.disabled).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('keyboard solution accepts an alternate path and sends only binary edges', async () => {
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
  key(3, 8, 'X');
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
    game.root.findByProps({ className: 'reflectlink-status' }).props[
      'data-state'
    ],
  ).toBe('good');
  expect(game.root.findAllByProps({ 'data-state': 'satisfied' })).toHaveLength(
    4,
  );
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
  const board = game.root.findByProps({ className: 'reflectlink-board' });
  const rect = { left: 100, top: 200, width: 160, height: 160 };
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
  // A distant diagonal sample has no unique corner. It must not join
  // an unrelated segment to the first edge or fall back to a tap.
  act(() => {
    board.props.onPointerDown(down);
    board.props.onPointerMove(pointer(6, 4));
    board.props.onPointerUp(pointer(8, 4));
  });
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(0);
  // Mouse and touch can each be primary. An ignored right press must
  // not become an edit when the mouse menu arrives after touch release.
  act(() => {
    board.props.onPointerDown({ ...pointer(0, 0), pointerType: 'touch' });
    board.props.onPointerDown({
      ...down,
      pointerId: 4,
      pointerType: 'mouse',
      button: 2,
    });
    board.props.onPointerUp(pointer(0, 0));
    game.edge(1, 0).props.onContextMenu({
      preventDefault() {},
      nativeEvent: { pointerId: 4, pointerType: 'mouse' },
    });
  });
  expect(game.edge(1, 0).props['data-mark']).toBe(0);
  game.unmount();
});

test('a stroke keeps its initial coordinates and releases capture when the viewport shrinks', async () => {
  const previous = globalThis.ResizeObserver;
  let resize, captured;
  const host = { clientWidth: 320, querySelector: () => null };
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
        props.className === 'reflectlink-frame' ? host : null,
    },
  );
  try {
    await act(async () => game.button('start').props.onClick());
    const board = game.root.findByProps({ className: 'reflectlink-board' });
    let top = 100;
    const target = {
      getBoundingClientRect: () => ({ top, left: 0, width: 320, height: 320 }),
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
        props.className === 'reflectlink-frame'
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
  expect(focus).toBe('reflectlink-edge');
  expect(reveals).toContainEqual(['reflectlink-stage', 'start']);
  expect(reveals).toContainEqual(['reflectlink-primary', 'nearest']);
  reveals.length = 0;
  await act(async () => game.button('finish').props.onClick());
  expect(focus).toBe('games.reflectlink.again');
  expect(reveals).toContainEqual(['reflectlink-stage', 'start']);
  game.unmount();
});

test.each([6, 7])(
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
    const data = { ...generate(n - 4, 42).puzzle, session_id: n };
    const game = mountGame(
      { onResume: async () => ({ data }) },
      {
        createNodeMock: ({ props }) => {
          if (props.className === 'reflectlink-frame') return host;
          if (props.className === 'reflectlink-edge')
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
      game.root.findByProps({ 'aria-label': 'games.reflectlink.' + key });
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
        game.root.findAllByProps({ className: 'reflectlink-edge' }),
      ).toHaveLength(0);
      act(() => nav('back').props.onClick());
      expect(focused).toEqual([x - 1, y + 1]);
      act(() => nav('overview').props.onClick());
      act(() => {
        host.clientWidth = 640;
        resize();
      });
      expect(
        game.root.findAllByProps({ className: 'reflectlink-edge' }),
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
  if (initial !== undefined) disk.set('reflectlink:v1:31', initial);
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
    hook = usePuzzleStorage(
      userId,
      'reflectlink',
      parseDraft,
      validReplay,
      config,
    );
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
  const key = 'reflectlink:v1:31';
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
  const key = 'reflectlink:v1:31';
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
  h.sync('reflectlink:v1:10');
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
  const key = 'game-replay:v1:31:reflectlink:24';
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
    expect(JSON.parse(h.disk.get('reflectlink:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'reflectlink:v1:31';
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
  const key = 'game-replay:v1:31:reflectlink:18';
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
  h.disk.set('reflectlink:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('reflectlink:v1:31')).toBe(false);
  expect(h.disk.get('reflectlink:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:reflectlink:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('reflectlink:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:reflectlink:';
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

test('a receipt clears a resumed draft when its unchanged autosave was queued before submit', async () => {
  const gate = Promise.withResolvers();
  const h = storageHarness({
    initial: JSON.stringify({ session_id: 18, marks: solved }),
    locks: { request: (_, run) => gate.promise.then(run) },
  });
  try {
    const marks = h.hook().open(18);
    act(() => h.hook().save(18, marks));
    const submit = h.hook().beginReplay(answer, false);
    gate.resolve();
    const resolve = await submit;
    expect(await resolve({ clearDraft: true })).toBe(true);
    expect(h.disk.has('game-replay:v1:31:reflectlink:18')).toBe(false);
    expect(h.disk.has('reflectlink:v1:31')).toBe(false);
    expect(h.hook().open(18)).toBeNull();
  } finally {
    h.close();
  }
});

test('a confirmed memory-only submission retires its saved draft even at storage quota', () => {
  const h = storageHarness({
    initial: JSON.stringify({ session_id: 18, marks: solved }),
  });
  try {
    h.hook().open(18);
    h.fillQuota();
    let resolve;
    act(() => {
      resolve = h.hook().beginReplay(answer, false);
    });
    expect(h.hook().warning).toBe(true);
    expect(h.disk.has('game-replay:v1:31:reflectlink:18')).toBe(false);
    expect(resolve({ clearDraft: true })).toBe(true);
    expect(h.disk.has('reflectlink:v1:31')).toBe(false);
    expect(h.hook().open(18)).toBeNull();
  } finally {
    h.close();
  }
});

test('a receipt retires the last persisted draft if saving the final move failed', () => {
  const h = storageHarness({
    initial: JSON.stringify({ session_id: 18, marks: blank }),
  });
  try {
    h.hook().open(18);
    h.fail();
    act(() => h.hook().save(18, solved));
    expect(h.hook().warning).toBe(true);
    const resolve = h.hook().beginReplay(answer, false);
    expect(resolve({ clearDraft: true })).toBe(true);
    expect(h.disk.has('reflectlink:v1:31')).toBe(false);
    expect(h.hook().open(18)).toBeNull();
  } finally {
    h.close();
  }
});

test('a confirmed round retires memory-only notes even when storage reads fail', () => {
  const h = storageHarness();
  try {
    h.hook().open(18);
    h.blockReads();
    let resolve;
    act(() => {
      h.hook().save(18, solved);
      resolve = h.hook().beginReplay(answer, false);
    });
    act(() => {
      expect(resolve({ clearDraft: true })).toBe(true);
    });
    expect(h.hook().open(18)).toBeNull();
  } finally {
    h.close();
  }
});

test('a delayed receipt keeps newer notes adopted on the menu after a failed save', () => {
  const key = 'reflectlink:v1:31';
  const h = storageHarness({
    initial: JSON.stringify({ session_id: 18, marks: blank }),
  });
  try {
    h.hook().open(18);
    h.fail();
    act(() => h.hook().save(18, solved));
    const resolve = h.hook().beginReplay(answer, false);
    act(() => h.hook().leave());
    const newer = JSON.stringify({
      session_id: 18,
      marks: {
        board: blank.board,
        hEdges: alternate.hEdges,
        vEdges: alternate.vEdges,
      },
    });
    h.disk.set(key, newer);
    h.sync(key);
    expect(resolve({ clearDraft: true })).toBe(true);
    expect(h.disk.get(key)).toBe(newer);
  } finally {
    h.close();
  }
});

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:reflectlink:18';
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

test('a submit, memory-only retry or late receipt cannot take over another tab’s matching replay', () => {
  const key = 'game-replay:v1:31:reflectlink:18';
  const payload = { session_id: 18, ...solution };
  for (const action of ['submit', 'retry', 'receipt']) {
    const h = storageHarness();
    h.hook().open(18);
    let resolve;
    if (action !== 'submit') {
      h.fillQuota();
      act(() => {
        resolve = h.hook().beginReplay(payload, false);
      });
      expect(resolve).toBeFunction();
      expect(h.disk.has(key)).toBe(false);
    }
    // Another tab persisted the same answer before the storage event arrived.
    const startedAt = Date.now() - 100;
    const record = JSON.stringify({
      version: 1,
      userId: 31,
      game: 'reflectlink',
      sessionId: 18,
      startedAt,
      expiresAt: startedAt + 7200000,
      savedAt: startedAt,
      payload,
    });
    h.disk.set(key, record);
    act(() => {
      if (action === 'receipt')
        expect(resolve({ clearDraft: true })).toBe(false);
      else expect(h.hook().beginReplay(payload, action === 'retry')).toBeNull();
    });
    expect(h.disk.get(key)).toBe(record);
    expect(h.hook().pending).toEqual([JSON.parse(record)]);
    act(() => {
      const recover = h.hook().beginReplay(payload, true);
      expect(recover()).toBe(true);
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
  for (const key of ['reflectlink:v1:31', 'game-replay:v1:31:reflectlink:18']) {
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
      requestGame(api, 31, (k) => k, '/api/game/reflectlink/submit', {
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
      error: 'games.reflectlink.changed',
    });
    expect(storedUserId()).toBe(32);
    user = '{"id":31}';
    expect((await submit()).auth).toBe(true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('an owner reader that throws retires the request without sending it', async () => {
  let dispatched = false;
  const api = axios.create({
    adapter: async () => {
      dispatched = true;
      return { data: { success: true, data: {} }, status: 200, headers: {} };
    },
  });
  const result = await requestGame(api, 31, (key) => key, '/submit', {
    body: answer,
    getUserId: () => {
      throw new Error('storage revoked');
    },
  });
  expect(result).toEqual({
    error: 'games.reflectlink.changed',
    network: true,
  });
  expect(dispatched).toBe(false);
});

test('only a definite refusal can retire a pending submission', async () => {
  for (const [status, message, network] of [
    [400, 'invalid edges', false],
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
    draft = usePuzzleStorage(31, 'reflectlink', parseDraft, validReplay, {
      getUserId,
    });
    return <section />;
  }
  function Page({ userId = 31 }) {
    account = useGameAccount(userId);
    return account.owner === userId ? (
      <Board key={account.epoch} getUserId={account.getUserId} />
    ) : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    // React context can change before the corresponding storage update.
    // Returning to A must not re-enable A's first request callbacks.
    const beforeContextChange = account.getUserId;
    act(() => tree.update(<Page userId={32} />));
    expect(tree.toJSON()).toBeNull();
    act(() => tree.update(<Page />));
    expect(beforeContextChange()).toBeNull();
    const firstLogin = account.getUserId;
    const sessionStorage = memoryStorage(new Map());
    act(() => {
      for (const key of ['user', null]) {
        window.dispatchEvent(
          Object.assign(new Event('storage'), {
            key,
            newValue: null,
            storageArea: sessionStorage,
          }),
        );
      }
    });
    expect(firstLogin()).toBe(31);
    // A delayed storage event still retires the old login even though the
    // following write has already restored the original numeric ID.
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'user',
          newValue: '{"id":32}',
          storageArea: globals.localStorage,
        }),
      );
    });
    expect(firstLogin()).toBeNull();
    // The interceptor can observe B while the subsequent storage read
    // already sees A again. The old board must stay retired in that case.
    const beforeHeaderChange = account.getUserId;
    let sentWithWrongOwner = false;
    const switchedApi = axios.create({
      adapter: async () => {
        sentWithWrongOwner = true;
        throw Error('unexpected dispatch');
      },
    });
    switchedApi.interceptors.request.use((config) => {
      disk.set('user', '{"id":32}');
      config.headers.set('New-API-User', storedUserId());
      disk.set('user', '{"id":31}');
      return config;
    });
    await act(async () => {
      const result = await requestGame(
        switchedApi,
        31,
        (key) => key,
        '/submit',
        {
          body: answer,
          getUserId: beforeHeaderChange,
        },
      );
      expect(result.network).toBe(true);
    });
    expect(sentWithWrongOwner).toBe(false);
    expect(beforeHeaderChange()).toBeNull();
    const originalLogin = account.getUserId;
    expect(originalLogin()).toBe(31);
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(account.getUserId()).toBe(31);
    expect(originalLogin()).toBeNull();
    // The app's own same-tab login event must work without a frame or
    // a later focus, input or network event to reveal the account change.
    act(() => setUserData({ id: 32 }));
    expect(tree.toJSON()).toBeNull();
    act(() => setUserData({ id: 31 }));
    expect(tree.toJSON()).not.toBeNull();
    draft.open(18);
    act(() => draft.save(18, solved));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:reflectlink:18';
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
    expect(JSON.parse(disk.get('reflectlink:v1:31')).marks).toEqual(solved);
    expect(disk.has('reflectlink:v1:32')).toBe(false);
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
    key: 'reflectlink',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [5, 6, 7].map((size, i) => ({ level: i + 1, size })),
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
        .findByProps({ className: 'reflectlink-stage' })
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
  const board = game.root.findByProps({ className: 'reflectlink-board' });
  const pointer = (x, id = 1) => ({
    pointerId: id,
    button: 0,
    currentTarget: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 320,
        height: 320,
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

test('a throwing Web Locks getter preserves notes and settlement via snapshot checks', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      get locks() {
        throw Error('denied');
      },
    },
  });
  const h = storageHarness();
  try {
    h.hook().open(18);
    act(() => h.hook().save(18, solved));
    expect(h.hook().warning).toBe(true);
    expect(JSON.parse(h.disk.get('reflectlink:v1:31')).marks).toEqual(solved);
    let resolve;
    act(() => {
      resolve = h.hook().beginReplay(answer, false);
    });
    expect(typeof resolve).toBe('function');
    act(() => {
      expect(resolve({ clearDraft: true })).toBe(true);
    });
    expect(h.disk.size).toBe(0);
  } finally {
    h.close();
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
});

test.each([0, 2])(
  'chord keeps button %i brush until its release and ignores the late menu',
  async (button) => {
    const game = mountGame({ onStart: async () => ({ data: session }) });
    await act(async () => game.button('start').props.onClick());
    const board = game.root.findByProps({ className: 'reflectlink-board' });
    let captured = null;
    const node = {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 320,
        height: 320,
      }),
      setPointerCapture: (id) => {
        captured = id;
      },
      hasPointerCapture: (id) => id === captured,
      releasePointerCapture: () => {
        captured = null;
      },
    };
    const event = (x, buttons) => ({
      button,
      buttons,
      pointerId: 13,
      currentTarget: node,
      target: { dataset: {} },
      clientX: 32 + 64 * x,
      clientY: 32,
    });
    const first = button === 2 ? 2 : 1;
    act(() => board.props.onPointerDown(event(0, first)));
    act(() => board.props.onPointerMove(event(1, first)));
    act(() =>
      board.props.onPointerMove({ ...event(2, 3), button: 2 - button }),
    );
    expect(captured).toBe(13);
    act(() => board.props.onPointerMove(event(3, 3 - first)));
    expect(captured).toBeNull();
    act(() => board.props.onPointerUp({ ...event(4, 0), button: 2 - button }));
    act(() =>
      game.edge(5, 0).props.onContextMenu({
        preventDefault() {},
        nativeEvent: { pointerId: 13 },
      }),
    );
    expect([1, 3, 5, 7].map((x) => game.edge(x, 0).props['data-mark'])).toEqual(
      [first, first, 0, 0],
    );
    act(() => game.button('undo').props.onClick());
    expect(game.button('undo').props.disabled).toBe(true);
    // A new right click still works. Native contextmenu and click must not toggle twice.
    const right = {
      ...event(0.5, 2),
      button: 2,
      target: { dataset: { x: '1', y: '0' } },
    };
    act(() => board.props.onPointerDown(right));
    act(() => board.props.onPointerUp({ ...right, buttons: 0 }));
    act(() => game.edge(1, 0).props.onContextMenu({ preventDefault() {} }));
    act(() =>
      game
        .edge(1, 0)
        .props.onClick({ detail: 0, nativeEvent: { pointerType: 'mouse' } }),
    );
    expect(game.edge(1, 0).props['data-mark']).toBe(2);
    game.unmount();
  },
);

test('a numbered mirror and its edges show invalid direction and length while editing', async () => {
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
  });
  await act(async () => game.button('resume').props.onClick());
  const mirror = () =>
    game.root.findByProps({ 'data-mirror': 10 }).props['data-state'];
  const tap = (x, y) => act(() => game.edge(x, y).props.onClick({ detail: 0 }));
  expect(mirror()).toBe('satisfied');
  tap(0, 3);
  expect(mirror()).toBe('violated');
  expect(
    game.root.findByProps({ className: 'reflectlink-error-line' }).props.d,
  ).toBeTruthy();
  tap(0, 3);
  tap(3, 4);
  expect(mirror()).toBe('violated');
  tap(3, 4);
  expect(mirror()).toBe('satisfied');
  game.unmount();
});
