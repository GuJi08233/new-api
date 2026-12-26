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
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/corral/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { CorralIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import {
  analyze,
  emptyEdges,
  validSession,
  validInfo,
  validState,
  validReplay,
  generate,
  validPuzzle,
  validReceipt,
  validRewardView,
  verify,
} from './engine';
import { nextEdge, pageStart, visibleOrigin } from './Board';
import { openSession, publicBoard, parseDraft, restoreMarks } from './draft';
import CorralGame from './CorralGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'exact Go puzzle and answer, level ' + puzzle.level + ' seed ' + seed,
    () => {
      expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
      expect(analyze(puzzle, solution)).toMatchObject({
        solved: true,
        conflicts: new Set(),
        satisfied: puzzle.clues.flat().filter(Boolean).length,
        total: puzzle.clues.flat().filter(Boolean).length,
      });
    },
  );
}
test.each([1, 2, 3])(
  'level %i matches Go over 2048 seeds including uint32 boundaries',
  (level) => {
    const hash = createHash('sha256');
    // Time generation separately from validation and hashing. The CPU budget
    // excludes descheduling on shared runners. Wall time still includes it.
    const boards = [];
    const cpu = process.cpuUsage();
    const start = performance.now();
    for (const base of vectors.ranges) {
      for (let seed = base; seed < base + 512; seed++) {
        boards.push({ seed, ...generate(level, seed) });
      }
    }
    const elapsed = performance.now() - start;
    const used = process.cpuUsage(cpu);
    expect(boards).toHaveLength(2048);
    for (const { seed, puzzle, solution } of boards) {
      const n = puzzle.size;
      expect(n).toBe(level * 2 + 4);
      const a = analyze(puzzle, solution);
      expect(a.solved, 'seed ' + seed).toBe(true);
      const area = a.inside.flat().filter(Boolean).length;
      expect(area).toBeGreaterThanOrEqual(0.4 * n * n);
      expect(area).toBeLessThanOrEqual(0.65 * n * n);
      expect(a.total).toBeGreaterThanOrEqual(area * 0.3);
      expect(a.total).toBeLessThanOrEqual(area * 0.45);
      let turns = 0;
      for (let r = 0; r <= n; r++)
        for (let c = 0; c <= n; c++) {
          if (
            (solution.hEdges[r][c] || solution.hEdges[r][c - 1]) &&
            (solution.vEdges[r]?.[c] || solution.vEdges[r - 1]?.[c])
          )
            turns++;
        }
      expect(turns).toBeGreaterThanOrEqual(8);
      hash.update(JSON.stringify([puzzle, solution]));
    }
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
    expect((used.user + used.system) / boards.length).toBeLessThan(100);
    expect(elapsed / boards.length).toBeLessThan(1);
  },
);

const clues = () => Array.from({ length: 6 }, () => Array(6).fill(0));
const session = { session_id: 18, level: 1, size: 6, clues: clues() };
session.clues[0][0] = session.clues[1][1] = session.clues[2][3] = 7;

function rectangle(height, width) {
  const edges = emptyEdges(6);
  for (let c = 0; c < width; c++)
    edges.hEdges[0][c] = edges.hEdges[height][c] = 1;
  for (let r = 0; r < height; r++)
    edges.vEdges[r][0] = edges.vEdges[r][width] = 1;
  return edges;
}

const solution = rectangle(4, 4);
const alternate = rectangle(4, 4);
alternate.hEdges[4][2] = 0;
alternate.hEdges[5][2] = alternate.vEdges[4][2] = alternate.vEdges[4][3] = 1;
const blank = { board: publicBoard(session), ...emptyEdges(6) };
const solved = { board: blank.board, ...rectangle(4, 4) };
solved.hEdges[5][4] = 2;

test('different fences pass, exterior clues and short or long views fail', () => {
  expect(verify(session, solution)).toBe(true);
  expect(verify(session, alternate)).toBe(true);
  const p = { ...session, clues: clues() };
  p.clues[4][2] = 5;
  expect(analyze(p, solution).status[4][2]).toBe('outside');
  expect(verify(p, solution)).toBe(false);
  expect(verify(p, alternate)).toBe(true);
  for (const [k, state] of [
    [4, 'long'],
    [6, 'short'],
  ]) {
    p.clues[4][2] = k;
    const a = analyze(p, alternate);
    expect(a.visible[4][2]).toBe(5);
    expect(a.status[4][2]).toBe(state);
    expect(a.solved).toBe(false);
  }
  p.clues[4][2] = 5;
  const broken = structuredClone(alternate);
  broken.hEdges[0][2] = 0;
  expect(analyze(p, broken).inside.flat().some(Boolean)).toBe(false);
  broken.hEdges[2][2] = 1;
  expect(analyze(p, broken).status[4][2]).toBe('short');
});

test('four blocked rays preview the sight count before closing the fence', () => {
  const p = { ...session, clues: clues() };
  p.clues[2][2] = 5;
  const e = emptyEdges(6);
  expect(analyze(p, e).status[2][2]).toBe('pending');
  e.hEdges[1][2] = e.hEdges[4][2] = 1;
  e.vEdges[2][1] = e.vEdges[2][4] = 1;
  for (const [k, status] of [
    [4, 'long'],
    [5, 'satisfied'],
    [6, 'short'],
  ]) {
    p.clues[2][2] = k;
    const a = analyze(p, e);
    expect(a.status[2][2]).toBe(status);
    expect(a.solved).toBe(false);
    expect(a.inside.flat().some(Boolean)).toBe(false);
  }
});

test('a sightline stops at the first fence even if the ray reenters the corral', () => {
  const u = rectangle(6, 6);
  for (let i = 1; i < 5; i++) {
    u.hEdges[0][i] = 0;
    u.hEdges[5][i] = 1;
  }
  for (let r = 0; r < 5; r++) u.vEdges[r][1] = u.vEdges[r][5] = 1;
  const p = { ...session, clues: clues() };
  p.clues[0][0] = 6;
  p.clues[5][5] = 11;
  expect(verify(p, u)).toBe(true);
  p.clues[0][0] = 7;
  expect(verify(p, u)).toBe(false);
  p.clues[0][0] = 6;
  p.clues[1][1] = 8;
  const a = analyze(p, u);
  expect(a.visible[1][1]).toBe(8);
  expect(a.status[1][1]).toBe('outside');
  expect(a.solved).toBe(false);
});

test('an open end, a second loop, a crossing or a fork disqualifies a closed answer', () => {
  const p = { ...session, clues: clues() };
  p.clues[0][0] = 3;
  const e = rectangle(2, 2);
  expect(verify(p, e)).toBe(true);
  e.hEdges[4][4] = 1;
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
    conflicts: new Set([16]),
  });
  const fork = rectangle(2, 2);
  fork.vEdges[0][1] = fork.vEdges[1][1] = 1;
  expect(analyze(p, fork)).toMatchObject({
    solved: false,
    branch: true,
    conflicts: new Set([1, 15]),
  });
  const broken = rectangle(2, 2);
  broken.vEdges[0][2] = 0;
  expect(analyze(p, broken)).toMatchObject({ solved: false, open: true });
});

test('a hole invalidates a fence even when it leaves every sightline intact', () => {
  const p = { ...session, clues: clues() };
  p.clues[0][0] = 11;
  const e = rectangle(6, 6);
  expect(verify(p, e)).toBe(true);
  e.hEdges[2][2] = e.hEdges[3][2] = e.vEdges[2][2] = e.vEdges[2][3] = 1;
  expect(analyze(p, e)).toMatchObject({
    split: true,
    branch: false,
    open: false,
    solved: false,
  });
  expect(validReplay({ session_id: 18, ...e })).toBe(false);
});

test('malformed matrices, clues and seeds cannot be verified or replayed', () => {
  for (const seed of [-0, -1, 2 ** 32, NaN, 1.2, '2'])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, '1', 1.5]) expect(generate(level, 0)).toBeNull();
  for (const patch of [
    { size: 5 },
    { level: 2 },
    { clues: [] },
    { clues: clues() },
    { clues: [null] },
    { clues: [...clues(), []] },
    { clues: new Array(6) },
  ]) {
    expect(validPuzzle({ ...session, ...patch })).toBe(false);
  }
  for (const k of [null, -0, -1, 1, 12, NaN, 2.5, false, '7']) {
    const p = structuredClone(session);
    p.clues[0][0] = k;
    expect(validPuzzle(p)).toBe(false);
  }
  expect(validSession(session)).toBe(true);
  expect(validState({ session })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  expect(validState({ session, solution })).toBe(false);
  expect(validState({ session: { ...session, seed: 1 } })).toBe(false);
  for (const patch of [
    { session_id: 0 },
    { seed: 1 },
    { solution },
    { detail: {} },
    { session_id: '18' },
  ]) {
    expect(validSession({ ...session, ...patch })).toBe(false);
  }
  for (const axis of ['hEdges', 'vEdges']) {
    for (const invalid of [
      [],
      null,
      [null],
      new Array(6),
      solution[axis].slice(1),
      [...solution[axis], []],
    ]) {
      expect(verify(session, { ...solution, [axis]: invalid })).toBe(false);
    }
    for (const value of [null, -0, -1, 2, NaN, 0.5, true, '0', undefined]) {
      const edges = structuredClone(solution);
      edges[axis][1][1] = value;
      expect(verify(session, edges)).toBe(false);
      expect(validReplay({ session_id: 18, ...edges })).toBe(false);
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
    { size: 6 },
    { score: 3 },
    { level: 1 },
    { ...emptyEdges(6) },
    { hEdges: solved.hEdges },
  ])
    expect(validReplay({ ...payload, ...patch })).toBe(false);
});
test('all edges are reachable by keyboard and stay visible across section boundaries', () => {
  for (const n of [7, 9, 11]) {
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
    plays_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    earned_today: 0,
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
  const info = {
    ...view,
    key: 'corral',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    game_day: '2026-12-25',
    server_time: 1798156800,
    day_ends_at: 1798243200,
    play_turnstile: { required: false, site_key: '' },
    levels: [6, 8, 10].map((size, i) => ({ size, level: i + 1 })),
  };
  expect(validInfo(info)).toBe(true);
  expect(validInfo({ ...info, seed: 1 })).toBe(false);
  expect(validInfo({ ...info, levels: info.levels.slice(1) })).toBe(false);
  expect(validInfo({ ...info, play_turnstile: null })).toBe(false);
  for (const tiers of [null, [], [null], 'bad', [{ score: 4, coins: 1 }]]) {
    expect(validRewardView({ ...view, rule: { ...rule, tiers } })).toBe(false);
  }
  expect(validRewardView({ ...view, progress: {} })).toBe(false);
  expect(validRewardView({ ...view, balance: null })).toBe(false);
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
  expect(validReceipt(receipt, { ...payload, hEdges: [] })).toBe(false);
  for (const patch of [
    { session_id: 19 },
    { score: 2, best_score: 2 },
    { best_score: 0 },
    { balance: -1 },
    { reward: -0 },
    { limited_by: 'unknown' },
    { detail: {} },
    { progress: { ...progress, plays_today: undefined } },
    { progress: { ...receipt.progress, pending_reward: -0.5 } },
    { rule: { ...rule, tiers: [...rule.tiers, ...rule.tiers] } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'corral')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'corral').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).corral).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.corral.name',
  });
  expect(getGameLevelNames((k) => k).corral).toEqual([
    'games.corral.easy',
    'games.corral.medium',
    'games.corral.hard',
  ]);
  expect(GAME_ICONS.corral).toBe(CorralIcon);
  expect(GAME_PAGES.corral).toBeDefined();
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
        <CorralGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.corral.' + key)),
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
      .findByProps({ className: 'corral-stage' })
      .props.onKeyDown({ ...key('z'), ctrlKey: true }),
  );
  expect(mark()).toBe(2);
  tap();
  expect(game.button('redo').props.disabled).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('undo, redo and reset return focus to the selected edge when their buttons disable', async () => {
  let focused;
  const game = mountGame(
    { onStart: async () => ({ data: session }) },
    {
      createNodeMock: ({ props }) =>
        props.className === 'corral-edge'
          ? {
              focus() {
                focused = [props['data-x'], props['data-y']];
              },
            }
          : null,
    },
  );
  await act(async () => game.button('start').props.onClick());
  act(() => game.edge(2, 3).props.onClick({ detail: 0 }));
  for (const key of ['undo', 'redo', 'reset']) {
    focused = key;
    act(() => game.button(key).props.onClick());
    expect(game.button(key).props.disabled).toBe(true);
    expect(focused).toEqual([2, 3]);
  }
  game.unmount();
});

test('keyboard solution accepts an alternate loop and sends only binary edges', async () => {
  const sent = [];
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (payload) => {
      sent.push(payload);
      return { data: { session_id: 18, score: 1, reward: 0 } };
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
    game.root.findByProps({ className: 'corral-status' }).props['data-state'],
  ).toBe('good');
  expect(
    game.root.findAllByProps({ className: 'corral-pasture' }),
  ).toHaveLength(1);
  expect(game.root.findAllByProps({ className: 'corral-good' })).toHaveLength(
    3,
  );
  expect(
    game.root
      .findAllByProps({ className: 'corral-digit' })
      .map((node) => node.children[0]),
  ).toEqual(['7', '7', '7']);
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
  const board = game.root.findByProps({ className: 'corral-board' });
  const rect = { left: 100, top: 200, width: 224, height: 224 };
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
    board.props.onPointerDown({ ...pointer(4, 4), pointerId: 4 });
    board.props.onPointerMove({ ...pointer(4, 6), pointerId: 4 });
    game.edge(4, 5).props.onContextMenu({ preventDefault() {} });
    board.props.onPointerUp({ ...pointer(4, 6), pointerId: 4 });
    board.props.onPointerCancel({ pointerId: 4 });
    board.props.onPointerUp(pointer(6, 4));
  });
  expect(captured).toBe(3);
  expect(game.edge(4, 5).props['data-mark']).toBe(0);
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
  // A sweep across cell centers cannot paint disconnected parallel bars
  // or turn the next sample into a new disconnected stroke.
  act(() => {
    board.props.onPointerDown(down);
    board.props.onPointerMove(pointer(1, 4));
    board.props.onPointerUp(pointer(5, 4));
  });
  expect(game.root.findAllByProps({ 'data-mark': 1 })).toHaveLength(0);
  expect(game.edge(1, 0).props['data-mark']).toBe(2);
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

test('resume and settlement reveal the new stage and focus a usable control', async () => {
  let focus;
  const reveals = [];
  const game = mountGame(
    {
      onResume: async () => ({ data: session, marks: solved }),
      onFinish: async () => ({
        data: { session_id: 18, score: 1, reward: 0 },
      }),
    },
    {
      createNodeMock: ({ props }) =>
        props.className === 'corral-frame'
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
  expect(focus).toBe('corral-edge');
  expect(reveals).toContainEqual(['corral-stage', 'start']);
  expect(reveals).toContainEqual(['corral-primary', 'nearest']);
  reveals.length = 0;
  await act(async () => game.button('finish').props.onClick());
  expect(focus).toBe('games.corral.again');
  expect(reveals).toContainEqual(['corral-stage', 'start']);
  game.unmount();
});

test.each([7, 9, 11])(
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
    const data = { ...generate((n - 5) / 2, 42).puzzle, session_id: n };
    const game = mountGame(
      { onResume: async () => ({ data }) },
      {
        createNodeMock: ({ props }) => {
          if (props.className === 'corral-frame') return host;
          if (props.className === 'corral-edge')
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
      game.root.findByProps({ 'aria-label': 'games.corral.' + key });
    const press = (key) =>
      game.root
        .findByProps({ tabIndex: 0 })
        .props.onKeyDown({ key, preventDefault() {} });
    try {
      await act(async () => game.button('resume').props.onClick());
      const renderedClues = () =>
        game.root
          .findAllByProps({ className: 'corral-digit' })
          .map((node) => Number(node.children[0]));
      expect(renderedClues()).toEqual(
        data.clues
          .slice(0, 3)
          .flatMap((row) => row.slice(0, 3))
          .filter(Boolean),
      );
      for (const key of Array(Math.ceil((n - 4) / 3))
        .fill(['right', 'down'])
        .flat())
        act(() => nav(key).props.onClick());
      expect(renderedClues()).toEqual(
        data.clues
          .slice(-3)
          .flatMap((row) => row.slice(-3))
          .filter(Boolean),
      );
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
        game.root.findAllByProps({ className: 'corral-edge' }),
      ).toHaveLength(0);
      expect(renderedClues()).toEqual(data.clues.flat().filter(Boolean));
      act(() => nav('back').props.onClick());
      expect(focused).toEqual([x - 1, y + 1]);
      act(() => nav('overview').props.onClick());
      act(() => {
        host.clientWidth = 768;
        resize();
      });
      expect(
        game.root.findAllByProps({ className: 'corral-edge' }),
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
      return { data: { session_id: 18, score: 1, reward: 0 } };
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
  if (initial !== undefined) disk.set('corral:v1:31', initial);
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
    hook = usePuzzleStorage(userId, 'corral', parseDraft, validReplay, config);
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

test('a pending replay arriving during start or resume keeps the new board inactive', () => {
  for (const id of [18, 19]) {
    const h = storageHarness();
    const response = { ...session, session_id: id };
    const draft = h.hook();
    expect(draft.pending).toEqual([]);
    const payload = { session_id: 18, ...solution };
    draft.store.current.save(payload, Date.now());
    act(() => {
      expect(openSession(draft, response)).toBeNull();
      draft.save(id, blank);
    });
    expect(h.disk.has('corral:v1:31')).toBe(false);
    expect(h.hook().pending.map((entry) => entry.payload)).toEqual([payload]);
    act(() => {
      const resolve = h.hook().beginReplay(payload, true);
      expect(resolve()).toBe(true);
      expect(openSession(h.hook(), response)?.data).toEqual(response);
    });
    h.close();
  }
});

test('a menu observes new notes without reloading and unreadable storage is never overwritten', () => {
  const h = storageHarness();
  const key = 'corral:v1:31';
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
  const key = 'corral:v1:31';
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
  h.sync('corral:v1:10');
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
  const key = 'game-replay:v1:31:corral:24';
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
    expect(JSON.parse(h.disk.get('corral:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'corral:v1:31';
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
  const key = 'game-replay:v1:31:corral:18';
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
  h.disk.set('corral:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('corral:v1:31')).toBe(false);
  expect(h.disk.get('corral:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:corral:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('corral:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:corral:';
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
  const key = 'game-replay:v1:31:corral:18';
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
  const key = 'game-replay:v1:31:corral:18';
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
      game: 'corral',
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
  for (const key of ['corral:v1:31', 'game-replay:v1:31:corral:18']) {
    expect(readGameStorage(key, 4096, storage).ok).toBe(false);
  }
  expect(readGameStorage('user', 4096, storage).ok).toBe(true);
});
