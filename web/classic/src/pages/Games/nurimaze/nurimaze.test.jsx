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
import { createHash } from 'node:crypto';
import axios from 'axios';
import React from 'react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import golden from '../../../../../../pkg/nurimaze/testdata/golden.json';
import {
  BLACK,
  DOT,
  LEVELS,
  analyze,
  blank,
  generate,
  initialMarks,
  parseDraft,
  validMarks,
  validPuzzle,
  validReceipt,
  validReplay,
  validSession,
  verify,
} from './engine';
import Board from './Board';
import NurimazeGame from './NurimazeGame';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import {
  gameContextUserId,
  strictPuzzle,
  readGameStorage,
} from '../common/gameStorage';
import { requestGame, useGameAccount } from './request';

const messages = createInstance();
beforeAll(() =>
  messages.init({ lng: 'en', resources: { en: { translation: {} } } }),
);

test('Nurimaze reproduces all Go golden puzzles and solutions', () => {
  expect(golden.boards).toHaveLength(24);
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
  }
});

for (const { level, size } of LEVELS) {
  test(`Nurimaze level ${level} generates 2048 legal boards matching the Go digest`, () => {
    const samples = 2048;
    const hash = createHash('sha256');
    let elapsed = 0;
    let verification = 0;
    for (let seed = 0; seed < samples; seed++) {
      const start = performance.now();
      const { puzzle, solution } = generate(level, seed);
      elapsed += performance.now() - start;
      expect(puzzle.size).toBe(size);
      expect(validPuzzle(puzzle)).toBe(true);
      const beforeVerify = performance.now();
      const valid = verify(puzzle, solution);
      verification += performance.now() - beforeVerify;
      expect(valid).toBe(true);
      const symbols = puzzle.symbols.flat();
      expect(symbols.filter((s) => s === 'O')).toHaveLength(level + 1);
      expect(symbols.filter((s) => s === 'T')).toHaveLength(level);
      const areas = analyze(puzzle, solution).areas;
      expect(areas.some((a) => a.cells.length > 1)).toBe(true);
      expect(areas.every((a) => a.cells.length <= (level === 1 ? 2 : 3))).toBe(
        true,
      );
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(hash.digest('hex')).toBe(golden.sha256[level - 1]);
    expect(elapsed / samples).toBeLessThanOrEqual(2);
    expect(verification / samples).toBeLessThanOrEqual(2);
  });
}

test('unreadable context, state or user ID cannot authorize a game', () => {
  const fail = () => {
    throw new Error('unavailable');
  };
  expect(
    gameContextUserId(Object.defineProperty([], 0, { get: fail })),
  ).toBeNull();
  expect(
    gameContextUserId([Object.defineProperty({}, 'user', { get: fail })]),
  ).toBeNull();
  const user = Object.defineProperty({}, 'id', { get: fail });
  expect(gameContextUserId([{ user }])).toBeNull();
  const { proxy, revoke } = Proxy.revocable([{ user: { id: 31 } }], {});
  revoke();
  expect(gameContextUserId(proxy)).toBeNull();
});

test('same-tab account events and direct storage changes retire the active owner', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );
  const previousStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage',
  );
  const windowTarget = new EventTarget();
  const documentTarget = new EventTarget();
  const observer = new EventTarget();
  let frame;
  documentTarget.createElement = () => ({
    contentWindow: observer,
    remove: () => {
      frame = null;
    },
  });
  documentTarget.body = {
    append: (node) => {
      frame = node;
    },
  };
  let raw = '{"id":31}';
  Object.defineProperty(globalThis, 'window', {
    value: windowTarget,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: documentTarget,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: () => raw },
    configurable: true,
  });
  let account;
  let tree;
  function Probe() {
    account = useGameAccount(31);
    return <output>{String(account.owner)}</output>;
  }
  try {
    act(() => {
      tree = create(<Probe />);
    });
    expect(account.owner).toBe(31);
    raw = '{"id":32}';
    act(() => windowTarget.dispatchEvent(new Event('user-data-change')));
    expect(account.owner).toBe(32);
    expect(tree.toJSON().children).toEqual(['32']);
    raw = '{"id":33}';
    act(() =>
      observer.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user' }),
      ),
    );
    expect(account.owner).toBe(33);
    raw = '{"id":31,"id":33}';
    act(() => windowTarget.dispatchEvent(new Event('focus')));
    expect(account.owner).toBeNull();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('storage unavailable');
      },
    });
    expect(account.getUserId()).toBeNull();
    act(() => tree.unmount());
    expect(frame).toBeNull();
  } finally {
    act(() => tree?.unmount());
    if (previousWindow)
      Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    if (previousDocument)
      Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousStorage)
      Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

test('an account switch cancels Axios dispatch and ignores a delayed 401 without global logout', async () => {
  let owner = 31,
    header = 32,
    sends = 0,
    globalErrors = 0;
  const arrived = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const api = axios.create({
    adapter: async (config) => {
      sends++;
      arrived.resolve();
      await reply.promise;
      throw { config, response: { status: 401 } };
    },
  });
  api.interceptors.request.use((config) => {
    config.headers.set('New-API-User', header);
    return config;
  });
  api.interceptors.response.use(null, (error) => {
    if (!error.config?.skipErrorHandler) globalErrors++;
    throw error;
  });
  const send = (getUserId = () => owner) =>
    requestGame(api, 31, (key) => key, '/api/game/nurimaze/start', {
      body: { level: 1 },
      getUserId,
    });
  expect(
    (
      await send(() => {
        throw new Error('owner unavailable');
      })
    ).network,
  ).toBe(true);
  expect((await send()).network).toBe(true);
  header = 31;
  const queued = send();
  owner = 32;
  expect((await queued).network).toBe(true);
  expect(sends).toBe(0);
  owner = 31;
  const late = send();
  await arrived.promise;
  owner = 32;
  reply.resolve();
  expect(await late).toEqual({
    network: true,
    error: 'games.nurimaze.changed',
  });
  owner = 31;
  expect((await send()).auth).toBe(true);
  expect(globalErrors).toBe(0);
});

test('only a complete receipt for this board can clear its pending replay', () => {
  const { solution } = generate(2, 9);
  const payload = { session_id: 7, grid: solution };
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
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const patch of [
    { session_id: 8 },
    { score: 1 },
    { reward: -1 },
    { detail: {} },
    { progress: { ...receipt.progress, seconds_today: null } },
    { rule: { ...receipt.rule, tiers: [] } },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
  }
});

test('every solution is checked against the public clues and the entire white tree', () => {
  const { puzzle, solution } = golden.boards[0];
  const result = analyze(puzzle, solution);
  expect(result.path[0]).toBe(8);
  expect(result.path.at(-1)).toBe(1);
  expect(result.satisfied).toBe(2);
  expect(result.invalid.size).toBe(0);
  const alternative = structuredClone(solution);
  alternative[0][3] = BLACK;
  expect(verify(puzzle, alternative)).toBe(true);
  for (const [problem, indices] of [
    ['split region', [19]],
    ['black square', [26]],
    ['white square', [28, 35]],
    ['large loop', [20, 26]],
    ['disconnected with V-1 edges', [4, 10, 20]],
    ['covered clue', [5]],
  ]) {
    const grid = structuredClone(solution);
    for (const i of indices) grid[Math.floor(i / 6)][i % 6] ^= 1;
    const live = analyze(puzzle, grid);
    expect(verify(puzzle, grid), problem).toBe(false);
    expect(live.invalid.size, problem).toBeGreaterThan(0);
    if (problem.includes('square')) expect(live.blocks.size).toBeGreaterThan(0);
    if (problem === 'large loop') {
      expect(live.blocks.size).toBe(0);
      expect(live.loops.size).toBeGreaterThan(4);
      expect(live.disconnected).toBe(false);
    }
    if (problem.includes('V-1')) {
      expect(live.disconnected).toBe(true);
      expect(live.loops.size).toBeGreaterThan(0);
    }
  }
  for (const [r, c, symbol, problem] of [
    [0, 3, 'O', 'missed'],
    [5, 2, 'T', 'forbidden'],
  ]) {
    const changed = structuredClone(puzzle);
    changed.symbols[r][c] = symbol;
    const live = analyze(changed, solution);
    expect(live[problem]).toEqual(new Set([r * 6 + c]));
    expect(verify(changed, solution)).toBe(false);
  }
});

test('malformed clues, partial matrices and non-binary answers cannot enter a round', () => {
  const { puzzle, solution } = generate(1, 0);
  for (const damage of [
    (p) => p.symbols.pop(),
    (p) => p.regions[0].pop(),
    (p) => (p.symbols[0][0] = 'S'),
    (p) => (p.symbols[0][1] = '.'),
    (p) => (p.symbols[0][2] = '?'),
    (p) => (p.regions[0][0] = -0),
    (p) => (p.regions[0][0] = 35),
    (p) => (p.regions[0][0] = p.regions[5][4]),
    (p) => (p.size = 7),
    (p) => (p.level = 4),
  ]) {
    const changed = structuredClone(puzzle);
    damage(changed);
    expect(validPuzzle(changed)).toBe(false);
    expect(verify(changed, solution)).toBe(false);
  }
  for (const value of [null, undefined, -0, 0.1, '0', false, DOT, -1]) {
    const grid = structuredClone(solution);
    grid[0][0] = value;
    expect(verify(puzzle, grid)).toBe(false);
    expect(validReplay({ session_id: 1, grid })).toBe(false);
  }
  for (const grid of [
    null,
    [],
    solution.slice(1),
    solution.map((r) => r.slice(1)),
    blank(6),
  ]) {
    expect(verify(puzzle, grid)).toBe(false);
    expect(validReplay({ session_id: 1, grid })).toBe(false);
  }
  expect(generate(4, 0)).toBeNull();
  expect(generate(1, 0x100000000)).toBeNull();
});

test('draft notes must cover whole rooms and locked rooms stay white', () => {
  const { puzzle, solution } = generate(1, 0);
  const session = { ...puzzle, session_id: 31 };
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, solution })).toBe(false);
  const marks = initialMarks(puzzle);
  marks[3][0] = DOT;
  expect(validMarks(puzzle, marks)).toBe(false);
  marks[3][1] = DOT;
  expect(validMarks(puzzle, marks)).toBe(true);
  const draft = { session_id: 31, marks };
  expect(parseDraft(draft)).toEqual(draft);
  expect(parseDraft({ ...draft, seed: 1 })).toBeNull();
  expect(parseDraft({ ...draft, marks: [, ...marks.slice(1)] })).toBeNull();
  marks[0][0] = marks[0][1] = BLACK;
  expect(validMarks(puzzle, marks)).toBe(false);
  solution[3][0] = solution[3][1] = DOT;
  expect(analyze(puzzle, solution).solved).toBe(true);
  expect(validReplay({ session_id: 31, grid: solution })).toBe(false);
});

test('a lost route clue invalidates an issued session even if the original tree still solves it', () => {
  const { puzzle, solution } = generate(2, 0);
  for (const mark of ['O', 'T']) {
    const session = { ...structuredClone(puzzle), session_id: 31 };
    const row = session.symbols.find((cells) => cells.includes(mark));
    row[row.indexOf(mark)] = '.';
    expect(verify(session, solution)).toBe(true);
    expect(validSession(session)).toBe(false);
  }
});

test('red board markers follow solid squares, long loops, isolated cells and route clues', () => {
  const { puzzle, solution } = generate(1, 0);
  let tree;
  try {
    for (const [flip, clue, indices, marker] of [
      [[26], null, [27], 'block'],
      [[28, 35], null, [29], 'block'],
      [[20, 26], null, [14, 20, 32, 35], 'data-loop'],
      [[4, 10, 20], null, [3, 5], 'data-warning'],
      [[], [0, 3, 'O'], [3], 'data-warning'],
      [[], [5, 2, 'T'], [32], 'data-warning'],
    ]) {
      const marks = structuredClone(solution);
      const board = structuredClone(puzzle);
      for (const i of flip) marks[Math.floor(i / 6)][i % 6] ^= 1;
      if (clue) board.symbols[clue[0]][clue[1]] = clue[2];
      const view = (
        <I18nextProvider i18n={messages}>
          <Board puzzle={board} marks={marks} result={analyze(board, marks)} />
        </I18nextProvider>
      );
      act(() => {
        if (tree) tree.update(view);
        else tree = create(view);
      });
      const cells = tree.root.findAllByProps({ className: 'nurimaze-cell' });
      for (const i of indices) {
        expect(cells[i].props['aria-invalid']).toBe(true);
        if (marker === 'block')
          expect(
            cells[i].findAllByProps({ className: 'nurimaze-block' }),
          ).toHaveLength(1);
        else expect(cells[i].props[marker]).toBe(true);
      }
    }
  } finally {
    act(() => tree?.unmount());
  }
});

test('one pointer owns the frozen stroke, including skipped rooms, until resize', () => {
  const { puzzle } = generate(1, 0);
  const marks = initialMarks(puzzle);
  const edits = [],
    captures = [],
    releases = [];
  const frame = { clientWidth: 320 };
  let reads = 0,
    measure;
  const board = {
    getBoundingClientRect: () => ({
      left: reads++ ? 800 : 0,
      top: 0,
      width: 264,
      height: 264,
    }),
    setPointerCapture: (id) => captures.push(id),
    hasPointerCapture: () => true,
    releasePointerCapture: (id) => releases.push(id),
  };
  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(callback) {
      measure = callback;
    }
    observe() {}
    disconnect() {}
  };
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={messages}>
          <Board
            puzzle={puzzle}
            marks={marks}
            result={analyze(puzzle, marks)}
            change={(a) => edits.push(a)}
            locked={false}
            tool={BLACK}
          />
        </I18nextProvider>,
        {
          createNodeMock: ({ props }) =>
            props.className === 'nurimaze-frame' ? frame : { focus() {} },
        },
      );
    });
    const cells = () =>
      tree.root.findAllByProps({ className: 'nurimaze-cell' });
    const surface = tree.root.findByProps({ className: 'nurimaze-board' });
    const pointer = {
      pointerId: 7,
      isPrimary: true,
      button: 0,
      currentTarget: { parentElement: board },
      preventDefault() {},
    };
    act(() => cells()[18].props.onPointerDown(pointer));
    expect(edits[0].cells).toEqual([18, 19]);
    act(() =>
      cells()[20].props.onPointerDown({
        ...pointer,
        pointerId: 8,
        isPrimary: false,
      }),
    );
    act(() =>
      surface.props.onPointerMove({ pointerId: 8, clientX: 200, clientY: 154 }),
    );
    act(() => surface.props.onPointerCancel({ pointerId: 8 }));
    expect(edits).toHaveLength(1);
    act(() =>
      surface.props.onPointerMove({ pointerId: 7, clientX: 154, clientY: 154 }),
    );
    expect(edits[1]).toMatchObject({
      cells: [20, 21, 27],
      continueStroke: true,
      value: BLACK,
    });
    expect(reads).toBe(1);
    frame.clientWidth = 220;
    act(() => measure());
    expect(releases).toEqual([7]);
    act(() =>
      surface.props.onPointerMove({ pointerId: 7, clientX: 10, clientY: 10 }),
    );
    expect(edits).toHaveLength(2);
    act(() => cells()[0].props.onPointerDown({ ...pointer, pointerId: 9 }));
    act(() => surface.props.onLostPointerCapture({ pointerId: 9 }));
    expect(captures).toEqual([7, 9]);
    expect(edits).toHaveLength(2);
    const cell = cells()[15];
    act(() =>
      cell.props.onKeyDown({ key: 'b', nativeEvent: { isComposing: true } }),
    );
    act(() => cell.props.onKeyDown({ key: 'x', keyCode: 229 }));
    expect(edits).toHaveLength(2);
    act(() => cell.props.onContextMenu({ preventDefault() {} }));
    expect(edits.at(-1)).toMatchObject({ cells: [18, 19], value: DOT });
    act(() => cell.props.onKeyDown({ key: 'b', preventDefault() {} }));
    expect(edits.at(-1)).toMatchObject({ cells: [18, 19], value: BLACK });
    // A quick swipe can arrive as just down/up. The last sample still
    // belongs to this stroke, while cancellation must not extend it.
    act(() => cell.props.onPointerDown(pointer));
    const end = { pointerId: 7, clientX: 960, clientY: 154 };
    act(() => surface.props.onPointerUp({ ...end, type: 'pointerup' }));
    expect(edits.at(-1)).toMatchObject({
      cells: [20, 21, 27],
      continueStroke: true,
    });
    act(() => cell.props.onPointerDown(pointer));
    const before = edits.length;
    act(() => surface.props.onPointerCancel({ ...end, type: 'pointercancel' }));
    expect(edits).toHaveLength(before);
  } finally {
    act(() => tree?.unmount());
    if (previous) globalThis.ResizeObserver = previous;
    else delete globalThis.ResizeObserver;
  }
});

test('a split-room draft resumes on a clean editable board with a warning', async () => {
  const { puzzle } = generate(1, 0);
  const marks = blank(6);
  marks[3][0] = BLACK;
  let tree, saved;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={messages}>
          <NurimazeGame
            ready
            onResume={async () => ({
              data: { ...puzzle, session_id: 7 },
              marks,
            })}
            onProgress={(id, grid) => {
              saved = { id, grid };
            }}
          />
        </I18nextProvider>,
      );
    });
    const resume = tree.root
      .findByProps({ className: 'nurimaze-actions' })
      .findAllByType('button')[0];
    await act(async () => {
      await resume.props.onClick();
    });
    expect(saved).toEqual({ id: 7, grid: blank(6) });
    expect(tree.root.findByProps({ role: 'alert' }).children).toEqual([
      'games.nurimaze.storage',
    ]);
    const cells = tree.root.findAllByProps({ className: 'nurimaze-cell' });
    act(() => cells[18].props.onClick({ detail: 0 }));
    expect(saved.grid[3].slice(0, 2)).toEqual([BLACK, BLACK]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('when the Web Locks getter throws, broken drafts can be replaced but a newer tab wins', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const key = 'nurimaze:v1:7';
  let raw = '{',
    draft,
    tree;
  const storage = () => ({
    length: 1,
    key: () => key,
    getItem: () => raw,
  });
  const options = {
    storage,
    read: (name, max) => readGameStorage(name, max, storage),
    write: (_, value) => {
      raw = JSON.stringify(value);
      return { ok: true };
    },
  };
  function Probe() {
    draft = usePuzzleStorage(7, 'nurimaze', parseDraft, validReplay, options);
    return null;
  }
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        get locks() {
          throw new Error('denied');
        },
      },
    });
    act(() => {
      tree = create(<Probe />);
    });
    expect(draft.warning).toBe(true);
    expect(draft.open(9)).toBeNull();
    act(() => draft.save(9, blank(6)));
    expect(JSON.parse(raw)).toEqual({ session_id: 9, marks: blank(6) });
    const newer = JSON.stringify({
      session_id: 9,
      marks: generate(1, 0).solution,
    });
    raw = newer;
    act(() => draft.save(9, blank(6)));
    expect(raw).toBe(newer);
    expect(draft.revision).toBe(1);
    expect(draft.open(9)).toEqual(JSON.parse(newer).marks);
  } finally {
    act(() => tree?.unmount());
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  }
});

test('a new tab replacing a replay invalidates the old receipt without erasing the replacement', async () => {
  expect(strictPuzzle('nurimaze')).toBe(true);
  const store = new Map();
  const storage = () => disk;
  const disk = {
    get length() {
      return store.size;
    },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  const { solution } = generate(1, 0);
  const events = new EventTarget();
  const options = {
    events,
    storage,
    read: (key, max) => readGameStorage(key, max, storage),
    locks: null,
  };
  const key = 'game-replay:v1:7:nurimaze:3';
  let draft, tree;
  function Probe() {
    draft = usePuzzleStorage(7, 'nurimaze', parseDraft, validReplay, options);
    return null;
  }
  try {
    act(() => {
      tree = create(<Probe />);
    });
    draft.open(3);
    const resolve = await draft.beginReplay(
      { session_id: 3, grid: solution },
      false,
    );
    const record = JSON.parse(store.get(key));
    record.payload.grid[0][3] = BLACK;
    const replacement = JSON.stringify(record);
    store.set(key, replacement);
    await act(async () => {
      expect(await resolve({ clearDraft: true })).toBe(false);
    });
    expect(store.get(key)).toBe(replacement);
    expect(draft.revision).toBe(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('a late response cannot update a switched account or an unmounted game', async () => {
  for (const reason of ['switch', 'unmount']) {
    const controller = new AbortController();
    let owner = 17,
      finish;
    const api = {
      defaults: {},
      request: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    };
    const call = requestGame(
      api,
      17,
      (key) => key,
      '/api/game/nurimaze/state',
      { getUserId: () => owner, signal: controller.signal },
    );
    if (reason === 'switch') owner = 19;
    else controller.abort();
    finish({ data: { success: true, data: { session_id: 1 } } });
    expect(await call).toEqual({
      network: true,
      error: 'games.nurimaze.changed',
    });
  }
});

test('duplicate resume and submit actions are locked while pending, with undo and redo across reset', async () => {
  const { puzzle, solution } = generate(1, 0);
  let starts = 0,
    submits = 0,
    finish,
    tree;
  const resume = async () => {
    starts++;
    return { data: { ...puzzle, session_id: 9 }, marks: solution };
  };
  const submit = (payload) => {
    submits++;
    expect(payload).toEqual({ session_id: 9, grid: solution });
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={messages}>
          <NurimazeGame ready onResume={resume} onFinish={submit} />
        </I18nextProvider>,
      );
    });
    const resumeButton = tree.root
      .findByProps({ className: 'nurimaze-actions' })
      .findAllByType('button')[0];
    await act(async () => {
      await Promise.all([
        resumeButton.props.onClick(),
        resumeButton.props.onClick(),
      ]);
    });
    expect(starts).toBe(1);
    const buttons = () =>
      tree.root
        .findByProps({ className: 'nurimaze-toolbar' })
        .findAllByType('button');
    act(() => buttons()[2].props.onClick());
    expect(buttons()[3].props.disabled).toBe(true);
    act(() => buttons()[0].props.onClick());
    expect(buttons()[3].props.disabled).toBe(false);
    act(() => buttons()[1].props.onClick());
    expect(buttons()[3].props.disabled).toBe(true);
    act(() => buttons()[0].props.onClick());
    let first;
    act(() => {
      first = buttons()[3].props.onClick();
      buttons()[3].props.onClick();
    });
    expect(submits).toBe(1);
    act(() => tree.unmount());
    finish({ network: true });
    await first;
  } finally {
    act(() => tree?.unmount());
  }
});
