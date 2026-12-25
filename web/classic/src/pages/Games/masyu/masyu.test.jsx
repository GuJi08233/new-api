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
import vectors from '../../../../../../pkg/masyu/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { MasyuIcon } from '../common/GameIcons';
import { analyze, generate, validPuzzle, verify, emptyEdges } from './engine';
import {
  initialDraft,
  readMasyuRecord,
  editDraft,
  draftSession,
  linesOnly,
} from './draft';
import { nextEdge, pageStart, visibleOrigin, traceEdges } from './Board';
import MasyuGame from './MasyuGame';
import { useMasyuSessions } from './useMasyuSessions';
import { REPLAY_TTL_MS, listUserPendingReplays } from '../common/gameStorage';

for (const { puzzle, solution, seed } of vectors.boards) {
  test(`Go and JS agree on level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const total = puzzle.pearls.flat().filter(Boolean).length;
    expect(analyze(puzzle, solution)).toMatchObject({
      closed: true,
      solved: true,
      satisfied: total,
      total,
      conflicts: new Set(),
    });
  });
}

test.each([1, 2, 3])(
  'level %i matches Go over 4096 seeds including both uint32 boundaries',
  (level) => {
    const hash = createHash('sha256');
    for (const base of vectors.ranges) {
      for (let seed = base; seed < base + 1024; seed++) {
        const { puzzle, solution } = generate(level, seed);
        expect(verify(puzzle, solution), `seed ${seed}`).toBe(true);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  },
);

test('only in-range boards, seeds and binary rectangular edge matrices are accepted', () => {
  for (const [level, seed] of [
    [0, 1],
    [4, 0],
    [1, -1],
    [1, -0],
    [1, 2 ** 32],
    [2, 1.5],
    ['1', 42],
  ])
    expect(generate(level, seed)).toBeNull();
  const { puzzle, solution } = vectors.boards[0];
  const { h_edges: h, v_edges: v } = solution;
  for (const change of [
    { size: 8 },
    { level: 0 },
    { pearls: [] },
    { pearls: Array(6) },
    { pearls: Array.from({ length: 6 }, () => Array(6).fill(0)) },
    { pearls: puzzle.pearls.with(0, [0, 0, 0, 0, 3, 0]) },
  ]) {
    expect(validPuzzle({ ...puzzle, ...change })).toBe(false);
  }
  for (const change of [
    { h_edges: h.slice(1) },
    { v_edges: v.with(1, null) },
    { h_edges: h.with(2, h[2].slice(1)) },
    { v_edges: [...v, v[0]] },
  ]) {
    expect(verify(puzzle, { ...solution, ...change })).toBe(false);
  }
  for (const value of [-0, null, false, '0', -1, 2, 0.1, NaN, undefined]) {
    expect(
      verify(puzzle, { ...solution, h_edges: h.with(0, h[0].with(0, value)) }),
    ).toBe(false);
  }
});

function rectangle(height, width) {
  const edges = emptyEdges(6);
  for (let c = 0; c < width; c++)
    edges.h_edges[0][c] = edges.h_edges[height][c] = 1;
  for (let r = 0; r < height; r++)
    edges.v_edges[r][0] = edges.v_edges[r][width] = 1;
  return edges;
}
function cornerBoard() {
  const pearls = Array.from({ length: 6 }, () => Array(6).fill(0));
  pearls[0][0] = 2;
  pearls[0][1] = 1;
  return { level: 1, size: 6, pearls };
}

test('alternate single loops, missing pearls and both immediate-neighbor constraints', () => {
  const puzzle = cornerBoard();
  expect(verify(puzzle, rectangle(4, 4))).toBe(true);
  expect(verify(puzzle, rectangle(3, 5))).toBe(true);
  expect(analyze(puzzle, rectangle(1, 4)).status[0]).toBe('violated');
  expect(analyze(puzzle, rectangle(4, 1)).status[0]).toBe('violated');
  const edges = rectangle(4, 4);
  puzzle.pearls[0][2] = 1;
  puzzle.pearls[0][3] = 2;
  puzzle.pearls[3][3] = 1;
  puzzle.pearls[4][4] = 1;
  const a = analyze(puzzle, edges);
  expect(a.solved).toBe(false);
  expect(a.conflicts).toEqual(new Set([2, 3, 21, 28]));
  expect(a.satisfied).toBe(2);
});

test('partial paths stay pending, forks and disconnected cycles are highlighted', () => {
  const puzzle = cornerBoard();
  const edges = emptyEdges(6);
  expect(verify(puzzle, edges)).toBe(false);
  edges.h_edges[0][0] = edges.h_edges[0][1] = 1;
  edges.v_edges[0][0] = 1;
  const partial = analyze(puzzle, edges);
  expect(partial.status.slice(0, 2)).toEqual(['pending', 'satisfied']);
  expect(partial.closed).toBe(false);
  edges.v_edges[0][1] = 1;
  const fork = analyze(puzzle, edges);
  expect(fork.branch).toBe(true);
  expect(fork.conflicts.has(1)).toBe(true);
  const two = rectangle(2, 2);
  two.h_edges[4][4] = two.h_edges[5][4] = two.v_edges[4][4] = 1;
  expect(analyze(puzzle, two).split).toBe(true);
  two.v_edges[4][5] = 1;
  const a = analyze(puzzle, two);
  expect(a.conflicts.size).toBe(12);
  expect(a.solved).toBe(false);
  expect(a.closed).toBe(false);
});

test('a missing black pearl, open end or four-way crossing invalidates an otherwise legal loop', () => {
  const puzzle = cornerBoard();
  const missing = cornerBoard();
  missing.pearls[3][3] = 2;
  expect(analyze(missing, rectangle(2, 2)).conflicts).toEqual(new Set([21]));
  const broken = rectangle(2, 2);
  broken.h_edges[2][1] = 0;
  expect(verify(puzzle, broken)).toBe(false);
  const crossing = rectangle(2, 2);
  crossing.h_edges[2][2] =
    crossing.h_edges[3][2] =
    crossing.v_edges[2][2] =
    crossing.v_edges[2][3] =
      1;
  const analysis = analyze(puzzle, crossing);
  expect(analysis.solved).toBe(false);
  expect(analysis.branch).toBe(true);
  expect(analysis.conflicts).toEqual(new Set([14]));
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
    [10, 5, [0, 3, 5]],
  ]) {
    for (let i = 1; i < starts.length; i++) {
      expect(pageStart(starts[i - 1], 1, span, n)).toBe(starts[i]);
      expect(pageStart(starts[i], -1, span, n)).toBe(starts[i - 1]);
      expect(starts[i] - starts[i - 1]).toBeLessThan(span);
    }
  }
});

test('a fast drag interpolates skipped edges, turns, and undoes as one stroke', () => {
  const start = { marks: emptyEdges(6), history: [] };
  const stroke = Symbol();
  const across = editDraft(start, {
    stroke,
    tool: 1,
    points: traceEdges({ x: 0, y: 0 }, { x: 6, y: 0 }),
  });
  const down = editDraft(across, {
    stroke,
    tool: 1,
    points: traceEdges({ x: 6, y: 0 }, { x: 6, y: 4 }),
  });
  expect(down.marks.h_edges[0]).toEqual([1, 1, 1, 0, 0]);
  expect(down.marks.v_edges.map((row) => row[3])).toEqual([1, 1, 0, 0, 0]);
  expect(editDraft(down, { type: 'undo' })).toEqual(start);
  const erase = editDraft(down, {
    stroke: Symbol(),
    tool: 1,
    points: traceEdges({ x: 6, y: 4 }, { x: 6, y: 0 }),
  });
  expect(erase.marks).toEqual(across.marks);
});

test('draft restores only matching session and board with well-formed marks, never local rewards or clues', () => {
  const puzzle = { ...cornerBoard(), session_id: 15 };
  const marks = rectangle(4, 4);
  marks.v_edges[4][4] = 2;
  const saved = {
    board: puzzle.pearls.flat().join(''),
    session_id: 15,
    marks,
    reward: 12,
    pearls: [],
    solution: true,
  };
  expect(linesOnly(initialDraft(puzzle, saved))).toEqual(rectangle(4, 4));
  expect(initialDraft(puzzle, saved).v_edges[4][4]).toBe(2);
  for (const change of [
    { session_id: 14 },
    { board: 'tampered' },
    { marks: {} },
    { marks: { ...marks, v_edges: Array(5) } },
    { marks: { ...marks, h_edges: marks.h_edges.with(1, [0, -1, 0, 0, 0]) } },
  ]) {
    expect(initialDraft(puzzle, { ...saved, ...change })).toEqual(
      emptyEdges(6),
    );
  }
  for (const id of [0, -1, 0.5, '15', 2 ** 53])
    expect(draftSession({ session_id: id })).toBeNull();
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'masyu')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'masyu').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).masyu).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.masyu.name',
  });
  expect(getGameLevelNames((k) => k).masyu).toEqual([
    'games.masyu.easy',
    'games.masyu.medium',
    'games.masyu.hard',
  ]);
  expect(GAME_ICONS.masyu).toBe(MasyuIcon);
  expect(GAME_PAGES.masyu).toBeDefined();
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
        <MasyuGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.masyu.' + key)),
    edge: (x, y) => tree.root.findByProps({ 'data-x': x, 'data-y': y }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('live controls toggle lines, right-click crosses, move focus, undo and reset', async () => {
  const data = { session_id: 8, ...cornerBoard() };
  const game = mountGame({ onStart: async () => ({ data }) });
  await act(async () => game.button('start').props.onClick());
  const key = (k) => ({ key: k, preventDefault() {} });
  act(() => game.edge(1, 0).props.onClick({ detail: 0 }));
  expect(game.edge(1, 0).props['data-mark']).toBe(1);
  act(() => game.edge(1, 0).props.onKeyDown(key('Enter')));
  expect(game.edge(1, 0).props['data-mark']).toBe(0);
  act(() => game.edge(1, 0).props.onContextMenu(key('')));
  expect(game.edge(1, 0).props['data-mark']).toBe(2);
  act(() => game.edge(1, 0).props.onKeyDown(key('ArrowDown')));
  expect(game.edge(0, 1).props.tabIndex).toBe(0);
  act(() => game.edge(0, 1).props.onKeyDown(key('Enter')));
  expect(game.edge(0, 1).props['data-mark']).toBe(1);
  act(() => game.button('reset').props.onClick());
  expect(game.edge(0, 1).props['data-mark']).toBe(0);
  act(() => game.button('undo').props.onClick());
  expect(game.edge(0, 1).props['data-mark']).toBe(1);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('a resumed solved loop submits binary edges only and freezes the exact answer through a retry', async () => {
  const data = { session_id: 12, ...cornerBoard() };
  const marks = rectangle(3, 4);
  marks.h_edges[5][4] = 2;
  const draft = { session_id: 12, marks, board: data.pearls.flat().join('') };
  const sent = [];
  const game = mountGame({
    onResume: async () => ({ data, draft }),
    onFinish: async (payload) => {
      sent.push(payload);
      return sent.length === 1
        ? { network: true }
        : { data: { session_id: 12, reward: 1, score: 1 } };
    },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => {
    const click = game.button('finish').props.onClick;
    await Promise.all([click(), click()]);
  });
  expect(sent).toHaveLength(1);
  expect(game.edge(1, 0).props.disabled).toBe(true);
  expect(game.button('undo').props.disabled).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(sent).toEqual(Array(2).fill({ session_id: 12, ...rectangle(3, 4) }));
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('pointer capture interpolates a missed corner, ignores other pointers and undoes the stroke once', async () => {
  const game = mountGame({
    onStart: async () => ({ data: { session_id: 8, ...cornerBoard() } }),
  });
  await act(async () => game.button('start').props.onClick());
  const board = game.root.findByProps({ className: 'masyu-board' });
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
    const data = { ...generate(n === 8 ? 2 : 3, 42).puzzle, session_id: n };
    const draft = {
      session_id: n,
      board: data.pearls.flat().join(''),
      marks: emptyEdges(n),
    };
    const game = mountGame(
      { onResume: async () => ({ data, draft }) },
      {
        createNodeMock: ({ props }) => {
          if (props.className === 'masyu-frame') return host;
          if (props.className === 'masyu-edge')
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
      game.root.findByProps({ 'aria-label': 'games.masyu.' + key });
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
        game.root.findAllByProps({ className: 'masyu-edge' }),
      ).toHaveLength(0);
      act(() => nav('back').props.onClick());
      expect(focused).toEqual([x - 1, y + 1]);
      act(() => nav('overview').props.onClick());
      act(() => {
        host.clientWidth = 640;
        resize();
      });
      expect(
        game.root.findAllByProps({ className: 'masyu-edge' }),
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

const draftKey = 'masyu:v1:7';
const replayKey = 'game-replay:v1:7:masyu:15';
const answer = { session_id: 15, ...rectangle(4, 4) };
const receipt = {
  session_id: 15,
  score: 1,
  reward: 0,
  balance: 2,
  progress: { seconds_today: 180 },
  best_score: 1,
  free_daily_limit: 10,
  rule: { tiers: [{ score: 2, coins: 1 }] },
};
const session = { session_id: 15, ...cornerBoard() };
const draftValue = {
  board: session.pearls.flat().join(''),
  marks: rectangle(4, 4),
};

function replayValue(now) {
  return {
    version: 1,
    userId: 7,
    game: 'masyu',
    sessionId: 15,
    startedAt: now - 100,
    savedAt: now,
    expiresAt: now - 100 + REPLAY_TTL_MS,
    payload: answer,
  };
}

function browserStore() {
  const entries = new Map();
  const events = new EventTarget();
  events.localStorage = {
    get length() {
      return entries.size;
    },
    key: (i) => [...entries.keys()][i],
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  events.notify = (key) =>
    events.dispatchEvent(Object.assign(new Event('storage'), { key }));
  return events;
}

test('corrupt, oversized, mismatched and ill-timed drafts or replays never enter recovery', () => {
  const host = browserStore();
  const now = 1750000000000;
  const replay = replayValue(now);
  const draft = { session_id: 15, savedAt: now, ...draftValue };
  for (const [key, value] of [
    [draftKey, draft],
    [replayKey, replay],
  ]) {
    host.localStorage.setItem(key, JSON.stringify(value));
    expect(readMasyuRecord(host, key, 7, now).value).toEqual(value);
    for (const raw of [
      '{',
      'null',
      '[]',
      JSON.stringify(value) + ' '.repeat(4096),
      ...[0, -1, 1.5, '123', null, {}, now + 1, 2 ** 53].map((savedAt) =>
        JSON.stringify({ ...value, savedAt }),
      ),
    ]) {
      host.localStorage.setItem(key, raw);
      expect(readMasyuRecord(host, key, 7, now).invalid).toBe(true);
    }
  }
  for (const change of [
    { savedAt: undefined },
    { savedAt: now - 101 },
    { userId: 8 },
    { game: 'akari' },
    { sessionId: 5 },
    { payload: { ...answer, seed: 1 } },
    { payload: { ...answer, h_edges: [[1]] } },
    { payload: { ...answer, session_id: 16 } },
  ]) {
    host.localStorage.setItem(
      replayKey,
      JSON.stringify({ ...replay, ...change }),
    );
    expect(readMasyuRecord(host, replayKey, 7, now).invalid).toBe(true);
  }
  host.localStorage.setItem(replayKey, JSON.stringify(replay));
  expect(readMasyuRecord(host, replayKey, 7, replay.expiresAt).invalid).toBe(
    true,
  );
});

async function mountSessions(host, opts = {}) {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  const settled = [];
  const requests = {
    readState: async () => ({ data: { session } }),
    start: async () => ({ data: session }),
    finish: async () => ({ data: receipt }),
    onSettled: (data) => settled.push(data),
    ...opts,
  };
  let latest, tree;
  function Harness() {
    latest = useMasyuSessions(7, requests, host);
    return null;
  }
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Harness />
      </I18nextProvider>,
    );
  });
  return {
    get hook() {
      return latest;
    },
    settled,
    unmount: () => act(() => tree.unmount()),
  };
}

test('server resume survives corrupt storage, other tabs can replace or remove drafts before storage events arrive', async () => {
  for (const replacement of [
    null,
    JSON.stringify({ session_id: 15, ...draftValue, marks: emptyEdges(6) }),
    JSON.stringify({ session_id: 18, ...draftValue }),
  ]) {
    const host = browserStore();
    const disk = host.localStorage;
    disk.setItem(draftKey, '{');
    const game = await mountSessions(host);
    expect(game.hook.resumeId).toBe(15);
    await act(async () => {
      await game.hook.open();
    });
    act(() => game.hook.saveDraft(15, draftValue));
    expect(JSON.parse(disk.getItem(draftKey))).toMatchObject(draftValue);
    const stale = game.hook;
    if (replacement === null) disk.removeItem(draftKey);
    else disk.setItem(draftKey, replacement);
    await act(async () => stale.saveDraft(15, draftValue));
    expect(game.hook.revision).toBeGreaterThan(0);
    act(() => stale.saveDraft(15, draftValue));
    expect(disk.getItem(draftKey)).toBe(replacement);
    expect(game.hook.warning).toBe(true);
    game.unmount();
  }
});

test('storage events invalidate active handlers, ignore foreign owners and clear resolved replays', async () => {
  const host = browserStore();
  const game = await mountSessions(host);
  await act(async () => {
    await game.hook.open();
  });
  const stale = game.hook;
  act(() => host.notify('masyu:v1:8'));
  expect(game.hook.revision).toBe(0);
  host.localStorage.setItem(replayKey, JSON.stringify(replayValue(Date.now())));
  await act(async () => host.notify(replayKey));
  expect(game.hook.pending).toHaveLength(1);
  expect(game.hook.blocked).toBe(true);
  await act(async () => {
    await stale.submit(answer);
  });
  expect(game.settled).toEqual([]);
  host.localStorage.removeItem(replayKey);
  await act(async () => host.notify(null));
  expect(game.hook.pending).toHaveLength(0);
  expect(game.hook.blocked).toBe(false);
  game.unmount();
});

test('receipts after replacement or unmount leave both newer records intact', async () => {
  for (const mode of ['draft', 'replay', 'unmount']) {
    const host = browserStore();
    const disk = host.localStorage;
    const request = Promise.withResolvers();
    let calls = 0;
    const game = await mountSessions(host, {
      finish: () => {
        calls++;
        return request.promise;
      },
    });
    await act(async () => {
      await game.hook.open();
    });
    act(() => game.hook.saveDraft(15, draftValue));
    let result;
    await act(async () => {
      result = game.hook.submit(answer);
      await game.hook.submit(answer);
    });
    expect(calls).toBe(1);
    expect(listUserPendingReplays(() => disk, 7).value[0].payload).toEqual(
      answer,
    );
    if (mode === 'draft')
      disk.setItem(
        draftKey,
        JSON.stringify({ session_id: 15, ...draftValue, marks: emptyEdges(6) }),
      );
    if (mode === 'replay')
      disk.setItem(
        replayKey,
        JSON.stringify({
          ...replayValue(Date.now()),
          payload: { session_id: 15, ...rectangle(3, 5) },
        }),
      );
    if (mode === 'unmount') game.unmount();
    const snapshot = [disk.getItem(draftKey), disk.getItem(replayKey)];
    await act(async () => {
      request.resolve({ data: receipt });
      await result;
    });
    expect([disk.getItem(draftKey), disk.getItem(replayKey)]).toEqual(snapshot);
    expect(game.settled).toEqual([]);
    if (mode !== 'unmount') game.unmount();
  }
});

test('retry preserves the original payload until an authoritative matching receipt', async () => {
  const host = browserStore();
  const sent = [];
  const responses = [
    { network: true },
    { limited: true },
    { auth: true },
    { data: { ...receipt, session_id: 22 } },
    { data: { ...receipt, score: 3 } },
    { data: receipt },
  ];
  const game = await mountSessions(host, {
    finish: async (payload) => {
      sent.push(payload);
      return responses.shift();
    },
  });
  await act(async () => {
    await game.hook.open();
  });
  act(() => game.hook.saveDraft(15, draftValue));
  await act(async () => {
    await game.hook.submit(answer);
    await game.hook.leave();
  });
  const saved = host.localStorage.getItem(replayKey);
  for (const _ of [...responses]) {
    expect(game.hook.pending).toHaveLength(1);
    expect(host.localStorage.getItem(replayKey)).toBe(saved);
    await act(async () => {
      const { retry, pending } = game.hook;
      await Promise.all([retry(pending[0]), retry(pending[0])]);
    });
  }
  expect(sent).toEqual(Array(6).fill(answer));
  expect(game.settled).toEqual([receipt]);
  expect(game.hook.pending).toHaveLength(0);
  expect(host.localStorage.length).toBe(0);
  game.unmount();
});

test('a recovery cannot discard a draft saved after the pending submission', async () => {
  const host = browserStore();
  const now = Date.now();
  const saved = JSON.stringify({
    ...draftValue,
    session_id: 15,
    savedAt: now,
    marks: emptyEdges(6),
  });
  host.localStorage.setItem(draftKey, saved);
  host.localStorage.setItem(replayKey, JSON.stringify(replayValue(now - 100)));
  const game = await mountSessions(host);
  await act(async () => {
    await game.hook.retry(game.hook.pending[0]);
  });
  expect(game.settled).toEqual([receipt]);
  expect(host.localStorage.getItem(draftKey)).toBe(saved);
  expect(host.localStorage.getItem(replayKey)).toBeNull();
  game.unmount();
});

test('denied storage and locks still allow in-memory retry and a confirmed result', async () => {
  const host = browserStore();
  Object.defineProperty(host, 'localStorage', {
    get() {
      throw new Error('access denied');
    },
  });
  host.navigator = {
    locks: {
      request: async () => {
        throw new Error('locks unavailable');
      },
    },
  };
  const responses = [{ network: true }, { data: receipt }];
  const game = await mountSessions(host, {
    finish: async () => responses.shift(),
  });
  await act(async () => {
    await game.hook.open();
  });
  await act(async () => {
    game.hook.saveDraft(15, draftValue);
    await game.hook.submit(answer);
    await game.hook.leave();
  });
  expect(game.hook.warning).toBe(true);
  expect(game.hook.pending).toHaveLength(1);
  await act(async () => {
    await game.hook.retry(game.hook.pending[0]);
  });
  expect(game.settled).toEqual([receipt]);
  expect(game.hook.pending).toHaveLength(0);
  game.unmount();
});

test('a delayed Web Lock cannot resurrect a draft after unmount', async () => {
  const host = browserStore();
  const queue = [];
  host.navigator = { locks: { request: (_, run) => queue.push(run) } };
  const game = await mountSessions(host);
  await act(async () => {
    await game.hook.open();
  });
  act(() => game.hook.saveDraft(15, draftValue));
  expect(queue).toHaveLength(1);
  game.unmount();
  await queue[0]();
  expect(host.localStorage.getItem(draftKey)).toBeNull();
});

test('a changed server round or late state response cannot silently start a replacement', async () => {
  for (const unmount of [false, true]) {
    const host = browserStore();
    let reads = 0,
      starts = 0;
    const response = Promise.withResolvers();
    const game = await mountSessions(host, {
      readState: async () =>
        ++reads === 1 ? { data: { session: null } } : response.promise,
      start: async () => {
        starts++;
        return { data: session };
      },
    });
    let result;
    await act(async () => {
      result = game.hook.open(1);
    });
    if (unmount) game.unmount();
    await act(async () => {
      response.resolve({ data: { session: unmount ? null : session } });
      await result;
    });
    expect(starts).toBe(0);
    if (!unmount) {
      expect(game.hook.resumeId).toBe(15);
      game.unmount();
    }
  }
});

test('a definitive rejection unfreezes the board and retains the editable draft', async () => {
  const host = browserStore();
  const game = await mountSessions(host, {
    finish: async () => ({ error: 'invalid' }),
  });
  await act(async () => {
    await game.hook.open();
  });
  act(() => game.hook.saveDraft(15, draftValue));
  await act(async () => {
    expect(await game.hook.submit(answer)).toEqual({ error: 'invalid' });
  });
  expect(host.localStorage.getItem(replayKey)).toBeNull();
  const marks = emptyEdges(6);
  act(() => game.hook.saveDraft(15, { ...draftValue, marks }));
  expect(JSON.parse(host.localStorage.getItem(draftKey)).marks).toEqual(marks);
  expect(game.settled).toHaveLength(0);
  game.unmount();
});

test('memory-only retries proceed when storage returns, but preserve another tab’s replacement', async () => {
  for (const replaced of [false, true]) {
    const host = browserStore();
    const disk = host.localStorage;
    let denied = true;
    Object.defineProperty(host, 'localStorage', {
      get() {
        if (denied) throw new Error('access denied');
        return disk;
      },
    });
    const responses = [{ network: true }, { data: receipt }];
    const game = await mountSessions(host, {
      finish: async () => responses.shift(),
    });
    await act(async () => {
      await game.hook.open();
    });
    await act(async () => {
      await game.hook.submit(answer);
      await game.hook.leave();
    });
    expect(game.hook.pending).toHaveLength(1);
    denied = false;
    const replacement = JSON.stringify({
      ...replayValue(Date.now()),
      payload: { session_id: 15, ...rectangle(3, 5) },
    });
    if (replaced) disk.setItem(replayKey, replacement);
    await act(async () => {
      await game.hook.retry(game.hook.pending[0]);
    });
    expect(game.settled).toEqual(replaced ? [] : [receipt]);
    expect(disk.getItem(replayKey)).toBe(replaced ? replacement : null);
    expect(game.hook.pending).toHaveLength(replaced ? 1 : 0);
    if (replaced) {
      disk.removeItem(replayKey);
      act(() => host.notify(replayKey));
      expect(game.hook.pending).toHaveLength(0);
    }
    game.unmount();
  }
});
