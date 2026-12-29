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

import { beforeAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parse } from 'postcss';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/sashigane/testdata/golden.json';
import {
  analyze,
  initialMarks,
  parseDraft,
  validInfo,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
  LEVELS,
} from './engine';
import {
  accountId,
  requestGame,
  storedUserId,
  useGameAccount,
} from './request';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import Board, { hitEdge } from './Board';
import SashiganeGame from './SashiganeGame';

const i18n = i18next.createInstance();
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en: { translation: {} } } }),
);
const { puzzle, solution } = golden.boards[8];
const session = { session_id: 7, ...puzzle };
const payload = { session_id: 7, ...solution };
const receipt = {
  session_id: 7,
  score: 2,
  best_score: 2,
  reward: 1,
  balance: 3,
  limited_by: '',
  free_daily_limit: 10,
  progress: {
    plays_today: 1,
    rewards_today: 1,
    ip_rewards_today: 1,
    seconds_today: 180,
    earned_today: 1,
    free_earned_today: 1,
    ip_free_earned_today: 1,
    pending_reward: 0,
  },
  rule: {
    daily_rewards: 1,
    min_seconds_per_coin: 180,
    tiers: [{ score: 2, coins: 1 }],
  },
};

test('all 24 Go witnesses satisfy the independent wall and clue analysis', () => {
  expect(golden.boards).toHaveLength(24);
  let elapsed = 0;
  let checks = 0;
  for (const { puzzle, solution } of golden.boards) {
    expect(verify(puzzle, solution)).toBe(true);
    expect(validSession({ ...puzzle, session_id: 9 })).toBe(true);
    expect(validReplay({ session_id: 9, ...solution })).toBe(true);
    const changed = structuredClone(solution);
    // Removing a wall joins two bends. Adding one splits off a straight
    // segment. Neither is a legal cover, even without the original clues.
    const blank = { ...puzzle, clues: [] };
    for (const rows of [changed.hEdges, changed.vEdges]) {
      for (const row of rows) {
        for (let col = 0; col < row.length; col++) {
          row[col] ^= 1;
          const start = performance.now();
          const valid = verify(blank, changed);
          elapsed += performance.now() - start;
          checks++;
          expect(valid).toBe(false);
          row[col] ^= 1;
        }
      }
    }
  }
  expect(elapsed / checks).toBeLessThanOrEqual(2);
});

test('alternative covers, exact bend, interior arrows, area and direction', () => {
  const other = golden.boards[10].solution;
  const corner = { type: 'circle', r: 4, c: 1, number: 4 };
  const board = { ...puzzle, clues: [corner] };
  expect(solution).not.toEqual(other);
  expect(verify(board, solution)).toBe(true);
  expect(verify(board, other)).toBe(true);
  const check = (q, error) => {
    const result = analyze({ ...puzzle, clues: [q] }, solution);
    expect(result.solved).toBe(false);
    expect(result.badClues.get(q.r * puzzle.size + q.c)).toBe(error);
  };
  check({ ...corner, number: 3 }, 'area');
  check({ type: 'circle', r: 0, c: 4 }, 'corner');
  check({ type: 'arrow', r: 0, c: 6, dir: 'L' }, 'arrow');
  check({ type: 'arrow', r: 0, c: 4, dir: 'L' }, 'arrow');
  expect(
    verify(
      { ...puzzle, clues: [{ type: 'arrow', r: 0, c: 4, dir: 'R' }] },
      solution,
    ),
  ).toBe(true);
});

test('dangling walls and non-L components remain invalid without clues', () => {
  const board = { ...puzzle, clues: [] };
  const marks = initialMarks(board);
  expect(verify(board, marks)).toBe(false);
  marks.hEdges[0][0] = 1;
  marks.vEdges[2][2] = 1;
  const result = analyze(board, marks);
  expect(result.regions).toHaveLength(1);
  expect(result.loose).toEqual(new Set([0, 33]));
  expect(result.owner[0].errors).toEqual(new Set(['shape', 'wall']));
  expect(result.solved).toBe(false);
  for (const shape of [
    ['111', '010'],
    ['010', '111', '010'],
    ['111'],
    ['11', '11'],
    ['110', '011'],
  ]) {
    const e = initialMarks(puzzle);
    const inside = (r, c) => shape[r]?.[c] === '1';
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 7; c++) {
        if (r < 6) e.hEdges[r][c] = Number(inside(r, c) !== inside(r + 1, c));
        if (c < 6) e.vEdges[r][c] = Number(inside(r, c) !== inside(r, c + 1));
      }
    const region = analyze(board, e).owner[shape[0].indexOf('1')];
    expect(region.errors.has('shape')).toBe(true);
  }
});

test('a detour around a loose wall cannot satisfy a blocked arrow or bend', () => {
  const board = {
    ...puzzle,
    clues: [
      { type: 'arrow', r: 0, c: 0, dir: 'R' },
      { type: 'circle', r: 0, c: 6 },
      { type: 'circle', r: 6, c: 0, number: 5 },
      { type: 'arrow', r: 6, c: 6, dir: 'U' },
    ],
  };
  const marks = initialMarks(board);
  expect(analyze(board, marks).badClues.size).toBe(0);
  marks.vEdges[0][0] = 1;
  marks.hEdges[0][6] = 1;
  marks.vEdges[6][1] = 1;
  marks.hEdges[4][0] = 1;
  marks.hEdges[4][6] = 1;
  marks.vEdges[5][5] = 1;
  const result = analyze(board, marks);
  expect(result.total).toBe(1);
  expect(result.badClues).toEqual(
    new Map([
      [0, 'arrow'],
      [6, 'corner'],
      [42, 'area'],
      [48, 'arrow'],
    ]),
  );
  expect(result.solved).toBe(false);
});

test('strict session, storage, info and receipt shapes', () => {
  const info = {
    key: 'sashigane',
    kind: 'skill',
    symbol: 'coin',
    enabled: true,
    levels: LEVELS,
    game_day: '2026-12-29',
    server_time: 1,
    day_ends_at: 2,
    play_turnstile: { required: false, site_key: '' },
    progress: receipt.progress,
    rule: receipt.rule,
    balance: 2,
    best_score: 2,
    free_daily_limit: 10,
  };
  expect(validInfo(info)).toBe(true);
  expect(validInfo({ ...info, seed: 0 })).toBe(false);
  expect(validState({ session })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  for (const patch of [
    { solution },
    { seed: 0 },
    { level: 1 },
    { size: 6 },
    { session_id: -0 },
    { clues: [] },
    { clues: [...puzzle.clues, puzzle.clues[0]] },
    ...[
      { type: 'arrow', dir: 'U', r: 0, c: 1 },
      { type: 'arrow', dir: 'D', number: 3, r: 1, c: 1 },
      { type: 'circle', number: 0, r: 0, c: 0 },
      { type: 'circle', number: 2, r: 0, c: 0 },
      { type: 'circle', number: 8, r: 3, c: 3 },
      { type: 'circle', r: 2, c: -0 },
      { type: 'circle', r: 1, c: 1, detail: {} },
    ].map((q) => ({ clues: [q] })),
  ])
    expect(validSession({ ...session, ...patch })).toBe(false);
  const draft = { session_id: 7, marks: initialMarks(puzzle) };
  expect(parseDraft(draft)).toEqual(draft);
  expect(validReplay({ ...draft.marks, session_id: 7 })).toBe(false);
  expect(parseDraft({ ...draft, extra: 1 })).toBeNull();
  for (const bad of [-0, -1, 2, 0.5, '0', false, undefined, null]) {
    const e = structuredClone(solution);
    e.vEdges[0][0] = bad;
    expect(parseDraft({ ...draft, marks: e })).toBeNull();
    expect(validReplay({ session_id: 7, ...e })).toBe(false);
  }
  expect(validReplay({ ...payload, hEdges: payload.hEdges.slice(1) })).toBe(
    false,
  );
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const patch of [
    { session_id: 8 },
    { score: 1 },
    { reward: -1 },
    { detail: {} },
    { progress: { ...receipt.progress, seconds_today: null } },
    { rule: { ...receipt.rule, tiers: [] } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
});

function luminance(hex) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((channel) => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('grid, walls, preview, clues and keyboard cursor contrast with every cell fill', () => {
  const css = parse(
    readFileSync(new URL('./sashigane.css', import.meta.url), 'utf8'),
  );
  const backgrounds = new Set();
  const foregrounds = new Set();
  css.walkRules(/^\.sashigane-(cell|wall|clue|cursor)\b/, (rule) => {
    rule.walkDecls(/^(fill|stroke|color)$/, ({ prop, value }) => {
      if (prop === 'fill' && value === 'none') return;
      (prop === 'fill' ? backgrounds : foregrounds).add(value);
    });
  });
  expect(backgrounds.size).toBeGreaterThan(0);
  expect(foregrounds.size).toBeGreaterThan(0);
  for (const fg of foregrounds) {
    for (const bg of backgrounds) {
      const ratio = (luminance(bg) + 0.05) / (luminance(fg) + 0.05);
      expect(ratio, fg + ' on ' + bg).toBeGreaterThanOrEqual(4.5);
    }
  }
});

function mount(element, node) {
  let tree;
  act(() => {
    tree = create(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>, {
      createNodeMock: () => node,
    });
  });
  return tree;
}
function button(tree, key) {
  const found = tree.root
    .findAllByType('button')
    .find((b) => b.children.includes('games.sashigane.' + key));
  expect(found).toBeDefined();
  return found.props;
}
function testBoardNode() {
  const captures = [];
  return {
    captures,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 350, height: 350 }),
    focus() {},
    setPointerCapture(id) {
      captures.push(id);
    },
    releasePointerCapture(id) {
      captures.push(-id);
    },
  };
}
function pointer(node, x, y, id = 1, type = 'pointerdown') {
  return {
    type,
    currentTarget: node,
    pointerId: id,
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
    preventDefault() {},
  };
}
test('single-stroke paint, erase, endpoint interpolation, undo, redo, reset and IME', async () => {
  const node = testBoardNode();
  const marks = initialMarks(puzzle);
  marks.hEdges[0][2] = 1;
  let saved;
  const tree = mount(
    <SashiganeGame
      ready
      onResume={async () => ({ data: session, marks })}
      onProgress={(id, m) => {
        saved = m;
      }}
    />,
    node,
  );
  try {
    await act(async () => {
      await button(tree, 'resume').onClick();
    });
    const board = () => tree.root.findByType(Board).findByType('svg').props;
    expect(hitEdge({ x: 0, y: 0.5 }, 7)).toBeNull();
    expect(hitEdge({ x: 1.5, y: 1.5 }, 7)).toBeNull();
    act(() => board().onPointerDown(pointer(node, 25, 57)));
    act(() => {
      board().onPointerDown(pointer(node, 100, 25, 2));
      board().onPointerMove(pointer(node, 100, 200, 2));
      board().onPointerUp(pointer(node, 100, 200, 2, 'pointerup'));
      board().onPointerUp(pointer(node, 325, 57, 1, 'pointerup'));
    });
    expect(saved.hEdges[0]).toEqual(Array(7).fill(1));
    expect(saved.vEdges).toEqual(marks.vEdges);
    expect(node.captures).toEqual([1, -1]);
    act(() => button(tree, 'undo').onClick());
    expect(saved).toEqual(marks);
    act(() => button(tree, 'redo').onClick());
    expect(saved.hEdges[0]).toEqual(Array(7).fill(1));
    act(() => board().onPointerDown(pointer(node, 25, 57)));
    act(() => board().onPointerUp(pointer(node, 325, 57, 1, 'pointerup')));
    expect(saved).toEqual(initialMarks(puzzle));
    const key = { key: 'ArrowRight', preventDefault() {} };
    act(() => {
      board().onKeyDown({
        ...key,
        shiftKey: true,
        nativeEvent: { isComposing: true },
      });
      board().onKeyDown({ ...key, shiftKey: true, keyCode: 229 });
    });
    expect(saved).toEqual(initialMarks(puzzle));
    act(() => board().onKeyDown(key));
    act(() => board().onKeyDown({ ...key, shiftKey: true }));
    expect(saved.vEdges[1][1]).toBe(1);
    act(() => button(tree, 'reset').onClick());
    expect(saved).toEqual(initialMarks(puzzle));
    act(() => board().onKeyDown({ ...key, ctrlKey: true, key: 'z' }));
    expect(saved.vEdges[1][1]).toBe(1);
  } finally {
    act(() => tree.unmount());
  }
});

test('finishing on a vertex stops at the vertex in either stroke direction', () => {
  const node = testBoardNode();
  const marks = initialMarks(puzzle);
  const edges = [];
  const tree = mount(
    <Board
      puzzle={puzzle}
      marks={marks}
      result={analyze(puzzle, marks)}
      change={(action) => edges.push(...action.edges)}
    />,
    node,
  );
  try {
    const b = () => tree.root.findByType('svg').props;
    for (const [x, y, toX, toY, expected] of [
      [25, 50, 100, 50, [0, 2]],
      [75, 50, 0, 50, [2, 0]],
      [50, 25, 50, 100, [1, 15]],
      [50, 75, 50, 0, [15, 1]],
    ]) {
      edges.length = 0;
      act(() => b().onPointerDown(pointer(node, x, y)));
      act(() => b().onPointerUp(pointer(node, toX, toY, 1, 'pointerup')));
      expect(edges).toEqual(expected);
    }
    edges.length = 0;
    act(() => b().onPointerDown(pointer(node, 25, 50)));
    act(() => b().onPointerMove(pointer(node, 100, 50)));
    act(() => b().onPointerUp(pointer(node, 100, 150, 1, 'pointerup')));
    expect(edges).toEqual([0, 2, 17, 31]);
  } finally {
    act(() => tree.unmount());
  }
});

test('shrink, cancellation and unmount release only the captured pointer', () => {
  const node = testBoardNode();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const events = new EventTarget();
  Object.defineProperty(globalThis, 'window', {
    value: events,
    configurable: true,
  });
  let tree;
  try {
    const marks = initialMarks(puzzle);
    const changes = [];
    tree = mount(
      <Board
        puzzle={puzzle}
        marks={marks}
        result={analyze(puzzle, marks)}
        change={(action) => changes.push(action)}
      />,
      node,
    );
    const b = () => tree.root.findByType('svg').props;
    act(() => b().onPointerDown(pointer(node, 50, 25, 4)));
    act(() => events.dispatchEvent(new Event('resize')));
    act(() => b().onPointerMove(pointer(node, 50, 325, 4)));
    expect(changes).toHaveLength(1);
    act(() => b().onPointerDown(pointer(node, 50, 25, 5)));
    act(() => b().onPointerCancel({ pointerId: 5, type: 'pointercancel' }));
    act(() => b().onPointerDown(pointer(node, 50, 25, 6)));
    // The final pointerup may precede delivery of the ResizeObserver event.
    node.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 210,
      height: 210,
    });
    act(() => b().onPointerUp(pointer(node, 50, 200, 6, 'pointerup')));
    expect(changes).toHaveLength(3);
    act(() => b().onPointerDown(pointer(node, 30, 15, 7)));
  } finally {
    act(() => tree?.unmount());
    if (old) Object.defineProperty(globalThis, 'window', old);
    else delete globalThis.window;
  }
  expect(node.captures).toEqual([4, -4, 5, -5, 6, -6, 7, -7]);
});

test('double clicks send only one start or submission, retries preserve the exact answer', async () => {
  let starts = 0;
  const calls = [];
  const tree = mount(
    <SashiganeGame
      ready
      symbol='coin'
      onStart={async () => {
        starts++;
        return { data: { ...golden.boards[0].puzzle, session_id: 1 } };
      }}
    />,
  );
  try {
    const start = button(tree, 'start').onClick;
    await act(async () => {
      await Promise.all([start(), start()]);
    });
    expect(starts).toBe(1);
  } finally {
    act(() => tree.unmount());
  }
  const resume = mount(
    <SashiganeGame
      ready
      symbol='coin'
      onResume={async () => ({ data: session, marks: solution })}
      onFinish={async (body, retry) => {
        calls.push([body, retry]);
        return retry ? { data: receipt } : { network: true };
      }}
    />,
  );
  try {
    await act(async () => {
      await button(resume, 'resume').onClick();
    });
    const submit = button(resume, 'finish').onClick;
    await act(async () => {
      await Promise.all([submit(), submit()]);
    });
    expect(calls).toEqual([[payload, false]]);
    expect(button(resume, 'reset').disabled).toBe(true);
    await act(async () => {
      await button(resume, 'retry').onClick();
    });
    expect(calls).toEqual([
      [payload, false],
      [payload, true],
    ]);
    expect(button(resume, 'again').disabled).toBe(false);
  } finally {
    act(() => resume.unmount());
  }
});

function browser() {
  const events = new EventTarget(),
    disk = new Map([['user', '{"id":31}']]);
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, val) => disk.set(key, val),
    removeItem: (key) => disk.delete(key),
  };
  const restore = [];
  for (const [key, value] of Object.entries({
    window: events,
    document: new EventTarget(),
    localStorage: storage,
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    restore.push(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  return {
    events,
    disk,
    storage,
    restore: () => restore.forEach((fn) => fn()),
  };
}

test('bad drafts warn and recover, tab edits retire stale saves, replaced replay survives a late receipt', async () => {
  const env = browser();
  const key = 'sashigane:v1:31',
    replayKey = 'game-replay:v1:31:sashigane:7';
  const draft = { session_id: 7, marks: initialMarks(puzzle) };
  env.disk.set(key, '{"marks":null');
  let store, tree;
  function Probe() {
    store = usePuzzleStorage(31, 'sashigane', parseDraft, validReplay, {
      getUserId: storedUserId,
      locks: null,
    });
    return null;
  }
  try {
    tree = mount(<Probe />);
    expect(store.warning).toBe(true);
    expect(store.open(7)).toBeNull();
    act(() => store.save(7, draft.marks));
    expect(JSON.parse(env.disk.get(key))).toEqual(draft);
    const stale = store;
    const update = JSON.stringify({ ...draft, marks: solution });
    env.disk.set(key, update);
    act(() => {
      env.events.dispatchEvent(
        Object.assign(new Event('storage'), { key, storageArea: env.storage }),
      );
    });
    expect(store.revision).toBe(1);
    act(() => stale.save(7, draft.marks));
    expect(env.disk.get(key)).toBe(update);
    expect(store.open(7)).toEqual(solution);
    let resolve;
    await act(async () => {
      resolve = await store.beginReplay(payload, false);
    });
    const newRecord = JSON.parse(env.disk.get(replayKey));
    newRecord.payload = { session_id: 7, ...golden.boards[10].solution };
    env.disk.set(replayKey, JSON.stringify(newRecord));
    await act(async () =>
      expect(await resolve({ clearDraft: true })).toBe(false),
    );
    expect(env.disk.get(key)).toBe(update);
    expect(JSON.parse(env.disk.get(replayKey))).toEqual(newRecord);
    expect(store.pending[0].payload).toEqual(newRecord.payload);
    const oldSave = store.save;
    act(() => tree.unmount());
    tree = null;
    oldSave(7, draft.marks);
    expect(env.disk.get(key)).toBe(update);
    for (const raw of [
      update.replace('"session_id":', '"session_id":7,"session_id":'),
      update + ' '.repeat(2049),
      update.replace('[0', '[-0'),
    ]) {
      env.disk.set(key, raw);
      expect(readGameStorage(key).ok).toBe(false);
    }
  } finally {
    act(() => tree?.unmount());
    env.restore();
  }
});

test('a denied Web Locks getter falls back to checked draft and replay writes', async () => {
  const env = browser();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const key = 'sashigane:v1:31';
  const replayKey = 'game-replay:v1:31:sashigane:7';
  let store, tree;
  function Probe() {
    store = usePuzzleStorage(31, 'sashigane', parseDraft, validReplay, {
      getUserId: storedUserId,
    });
    return null;
  }
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        get locks() {
          throw new DOMException('Blocked', 'SecurityError');
        },
      },
    });
    tree = mount(<Probe />);
    store.open(7);
    act(() => store.save(7, solution));
    expect(store.warning).toBe(true);
    expect(JSON.parse(env.disk.get(key)).marks).toEqual(solution);
    let resolve;
    await act(async () => {
      resolve = await store.beginReplay(payload, false);
    });
    expect(JSON.parse(env.disk.get(replayKey)).payload).toEqual(payload);
    const newer = JSON.stringify({
      session_id: 8,
      marks: initialMarks(puzzle),
    });
    env.disk.set(key, newer);
    await act(async () => {
      expect(await resolve({ clearDraft: true })).toBe(false);
    });
    expect(env.disk.get(key)).toBe(newer);
    expect(env.disk.has(replayKey)).toBe(true);
  } finally {
    act(() => tree?.unmount());
    if (old) Object.defineProperty(globalThis, 'navigator', old);
    else delete globalThis.navigator;
    env.restore();
  }
});

test('a Web Lock queued before A → B → A or unmount cannot write a draft', async () => {
  const env = browser();
  const queued = [];
  const locks = {
    request: (_, commit) =>
      new Promise((resolve) => {
        queued.push(() => resolve(commit()));
      }),
  };
  let store, tree;
  function Probe() {
    const { getUserId } = useGameAccount(31);
    store = usePuzzleStorage(31, 'sashigane', parseDraft, validReplay, {
      getUserId,
      locks,
    });
    return null;
  }
  try {
    tree = mount(<Probe />);
    store.open(7);
    act(() => store.save(7, solution));
    act(() => {
      // Storage notifications can arrive after the user is back on A.
      env.events.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'user',
          oldValue: '{"id":31}',
          newValue: '{"id":32}',
        }),
      );
    });
    await act(async () => {
      queued.shift()();
    });
    expect(env.disk.has('sashigane:v1:31')).toBe(false);
    store.open(7);
    act(() => store.save(7, solution));
    act(() => tree.unmount());
    tree = null;
    await act(async () => {
      queued.shift()();
    });
    expect([...env.disk.keys()]).toEqual(['user']);
  } finally {
    act(() => tree?.unmount());
    env.restore();
  }
});

test('same-batch A to B to A retires callbacks and a late 401 cannot log out the new session', async () => {
  const env = browser();
  let account, tree, config, reject;
  function Probe() {
    account = useGameAccount(31);
    return null;
  }
  try {
    tree = mount(<Probe />);
    expect(account.owner).toBe(31);
    const before = account.getUserId;
    const api = {
      defaults: { transformRequest: [] },
      request: (options) =>
        new Promise((_, fail) => {
          config = options;
          reject = fail;
        }),
    };
    const pending = requestGame(api, 31, (k) => k, '/state', {
      getUserId: before,
    });
    expect(config.skipErrorHandler).toBe(true);
    const transform = config.transformRequest.at(-1);
    expect(transform('body', { get: () => '31' })).toBe('body');
    expect(() => transform('body', { get: () => '32' })).toThrow();
    act(() => {
      for (const id of [32, 31]) {
        env.disk.set('user', JSON.stringify({ id }));
        env.events.dispatchEvent(new Event('user-data-change'));
      }
    });
    expect(account.getUserId()).toBe(31);
    expect(before()).toBeNull();
    expect(() => transform('body', { get: () => '31' })).toThrow();
    reject({ response: { status: 401 } });
    expect(await pending).toEqual({
      error: 'games.sashigane.changed',
      network: true,
    });
    expect(env.disk.get('user')).toBe('{"id":31}');
    const controller = new AbortController();
    const aborted = requestGame(api, 31, (k) => k, '/start', {
      signal: controller.signal,
      getUserId: account.getUserId,
    });
    controller.abort();
    reject({ response: { status: 401 } });
    expect((await aborted).auth).toBeUndefined();
  } finally {
    act(() => tree?.unmount());
    env.restore();
  }
});

test('account accessors, unreadable storage and malformed IDs fail closed', async () => {
  let calls = 0;
  const throwing = () => {
    throw new Error('unavailable');
  };
  for (const user of [
    {
      get id() {
        calls++;
        return 31;
      },
    },
    {
      get id() {
        throwing();
      },
    },
    new Proxy({ id: 31 }, { get: throwing }),
    Object.create({ id: 31 }),
    { id: '31' },
    { id: -0 },
  ]) {
    expect(accountId(user)).toBeNull();
  }
  expect(calls).toBe(0);
  expect(storedUserId({ getItem: throwing })).toBeNull();
  expect(storedUserId({ getItem: () => '{"id":32,"id":31}' })).toBeNull();
  const api = {
    request: () => {
      calls++;
    },
  };
  expect(
    (await requestGame(api, 31, (k) => k, '/state', { getUserId: throwing }))
      .network,
  ).toBe(true);
  expect(calls).toBe(0);
});

test('a temporary receipt read failure preserves the retry and never exposes database details', async () => {
  const api = {
    request: async () => {
      throw {
        response: {
          status: 503,
          data: { message: 'Try again', detail: 'private' },
        },
      };
    },
  };
  const result = await requestGame(api, 31, (key) => key, '/submit', {
    body: payload,
    getUserId: () => 31,
  });
  expect(result).toEqual({ error: 'Try again', network: true });
});

test('an unmounted game ignores a late start response', async () => {
  let resolve,
    progress = 0;
  const tree = mount(
    <SashiganeGame
      ready
      onStart={() =>
        new Promise((r) => {
          resolve = r;
        })
      }
      onProgress={() => progress++}
    />,
  );
  let pending;
  act(() => {
    pending = button(tree, 'start').onClick();
  });
  act(() => tree.unmount());
  await act(async () => {
    resolve({ data: { session_id: 1, ...golden.boards[0].puzzle } });
    await pending;
  });
  expect(progress).toBe(0);
});
