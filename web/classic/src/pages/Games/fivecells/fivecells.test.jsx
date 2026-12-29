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

import { afterEach, expect, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/fivecells/testdata/golden.json';
import partitions from '../../../../../../pkg/fivecells/testdata/partitions.json';
import {
  analyze,
  initialMarks,
  LEVELS,
  parseDraft,
  validInfo,
  validMarks,
  validPuzzle,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import { accountId, requestGame, useGameAccount } from './request';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import {
  gameContextUserId,
  readGameStorage,
  strictPuzzle,
} from '../common/gameStorage';
import FivecellsGame from './FivecellsGame';

const { puzzle, solution } = golden.boards[8];
const deal = { ...puzzle, session_id: 7 };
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

test('all Go fixtures agree on rectangular dimensions, partition and clue counts', () => {
  expect(golden.boards).toHaveLength(24);
  for (const { puzzle: p, solution: e } of golden.boards) {
    expect(validPuzzle(p)).toBe(true);
    expect(verify(p, e)).toBe(true);
    const result = analyze(p, e);
    expect(result.areas).toEqual(Array(p.cols).fill(5));
    expect(result.invalid.size).toBe(0);
    expect(result.redundant.size).toBe(0);
    expect(result.satisfied).toBe(result.total);
    expect(validReplay({ session_id: 1, ...e })).toBe(true);
    for (const axis of ['hEdges', 'vEdges']) {
      const broken = structuredClone(e);
      broken[axis][0][0] ^= 1;
      expect(verify(p, broken)).toBe(false);
    }
  }
});

test('labelled partitions accept alternative solutions and detect every single edge and clue error', () => {
  let elapsed = 0,
    checks = 0;
  function accepts(p, e) {
    const start = performance.now();
    const accepted = verify(p, e);
    elapsed += performance.now() - start;
    checks++;
    return accepted;
  }
  expect(partitions).toHaveLength(LEVELS.length);
  for (const [i, labels] of partitions.entries()) {
    const spec = LEVELS[i];
    const edges = initialMarks(spec);
    const clues = labels.map((row, r) =>
      [...row].map((id, c) => {
        if (r + 1 < spec.rows && labels[r + 1][c] !== id)
          edges.hEdges[r][c] = 1;
        if (c + 1 < spec.cols && row[c + 1] !== id) edges.vEdges[r][c] = 1;
        return [
          labels[r - 1]?.[c],
          labels[r + 1]?.[c],
          row[c - 1],
          row[c + 1],
        ].filter((other) => other !== id).length;
      }),
    );
    const p = { ...spec, clues };
    expect(accepts(p, edges)).toBe(true);
    expect(analyze(p, edges).counts).toEqual(clues.flat());
    for (const row of clues) {
      for (const [c, expected] of row.entries()) {
        for (let n = 0; n <= 4; n++) {
          row[c] = n;
          expect(accepts(p, edges)).toBe(n === expected);
        }
        row[c] = -1;
      }
    }
    for (const matrix of Object.values(edges)) {
      for (const row of matrix) {
        for (let c = 0; c < row.length; c++) {
          row[c] ^= 1;
          expect(accepts(p, edges)).toBe(false);
          row[c] ^= 1;
        }
      }
    }
    clues[0][0] = 3;
    const strips = initialMarks(spec);
    strips.vEdges.forEach((row) => row.fill(1));
    expect(accepts(p, edges)).toBe(true);
    expect(accepts(p, strips)).toBe(true);
  }
  expect(elapsed / checks).toBeLessThanOrEqual(2);
});

test('a clue counts frame sides, allows multiple solutions and rejects a spur inside a five-cell region', () => {
  const { puzzle: p, solution: e } = structuredClone(golden.boards[0]);
  p.clues.forEach((row) => row.fill(-1));
  p.clues[0][0] = 3;
  expect(verify(p, e)).toBe(true);
  expect(verify(p, golden.boards[1].solution)).toBe(true);
  expect(analyze(p, initialMarks(p)).counts[0]).toBe(2);
  p.clues[0][0] = 2;
  expect(analyze(p, e).invalid.has(0)).toBe(true);
  expect(verify(p, e)).toBe(false);
  p.clues[0][0] = 3;
  e.vEdges[1][0] = 1;
  const extra = analyze(p, e);
  expect(extra.areas).toEqual([5, 5, 5, 5, 5]);
  expect(extra.redundant.has('vEdges-1-0')).toBe(true);
  expect(extra.invalid.has(5)).toBe(true);
  expect(verify(p, e)).toBe(false);
  expect(validReplay({ session_id: 2, ...e })).toBe(false);
});

test('zero clues are binding and an isolated corner cannot be repaired by adding walls', () => {
  const p = structuredClone(puzzle);
  p.clues[1][1] = 0;
  const edges = initialMarks(p);
  expect(analyze(p, edges).invalid.size).toBe(0);
  edges.vEdges[1][1] = 1;
  expect(analyze(p, edges).invalid.has(7)).toBe(true);
  edges.hEdges[0][0] = 1;
  edges.vEdges[0][0] = 1;
  const isolated = analyze(p, edges);
  expect(isolated.areas).toEqual([1, 29]);
  expect(isolated.invalid.has(0)).toBe(true);
  expect(isolated.solved).toBe(false);
});

test('reject corrupt, sparse or oversized drafts, private data and mismatched responses', () => {
  expect(validSession(deal)).toBe(true);
  expect(validState({ session: deal })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  expect(validSession({ ...deal, solution })).toBe(false);
  expect(validState({ session: deal, seed: 3 })).toBe(false);
  expect(validSession({ ...deal, level: 1 })).toBe(false);
  expect(validSession({ ...deal, session_id: 0 })).toBe(false);
  const draft = { session_id: 7, marks: initialMarks(puzzle) };
  expect(parseDraft(draft)).toEqual(draft);
  expect(parseDraft({ ...draft, seed: 1 })).toBeNull();
  expect(parseDraft({ ...draft, marks: { ...solution, seed: 1 } })).toBeNull();
  expect(validReplay({ session_id: 7, ...draft.marks })).toBe(false);
  for (const v of [
    null,
    NaN,
    Infinity,
    undefined,
    -0,
    -1,
    0.2,
    2,
    true,
    '1',
    {},
  ]) {
    const marks = structuredClone(solution);
    marks.hEdges[1][1] = v;
    expect(validMarks(puzzle, marks)).toBe(false);
    expect(parseDraft({ ...draft, marks })).toBeNull();
    expect(validReplay({ session_id: 7, ...marks })).toBe(false);
  }
  const sparse = structuredClone(solution);
  delete sparse.vEdges[0][1];
  expect(validMarks(puzzle, sparse)).toBe(false);
  for (const bad of [
    { ...receipt, session_id: 6 },
    { ...receipt, score: 1 },
    { ...receipt, detail: {} },
    { ...receipt, progress: {} },
    { ...receipt, rule: null },
    { ...receipt, reward: -1 },
  ])
    expect(validReceipt(bad, payload)).toBe(false);
  expect(validReceipt(receipt, payload)).toBe(true);
  const { balance, best_score, free_daily_limit, rule, progress } = receipt;
  const info = {
    balance,
    best_score,
    free_daily_limit,
    rule,
    progress,
    key: 'fivecells',
    kind: 'skill',
    enabled: true,
    symbol: '◈',
    game_day: '2026-12-29',
    server_time: 2,
    day_ends_at: 3,
    play_turnstile: { required: false, site_key: '' },
    levels: LEVELS,
  };
  expect(validInfo(info)).toBe(true);
  expect(validInfo({ ...info, levels: [...LEVELS].reverse() })).toBe(false);
});

const i18n = i18next.createInstance();
i18n.init({
  lng: 'en',
  resources: { en: { translation: {} } },
  initImmediate: false,
});
let tree;
const restore = [];
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  for (const reset of restore.splice(0)) reset();
});

function browser() {
  const host = new EventTarget(),
    disk = new Map([['user', '{"id":31}']]);
  const local = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i] ?? null,
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => disk.set(k, v),
    removeItem: (k) => disk.delete(k),
  };
  for (const [key, value] of Object.entries({
    window: host,
    document: new EventTarget(),
    localStorage: local,
  })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    restore.push(() =>
      before
        ? Object.defineProperty(globalThis, key, before)
        : delete globalThis[key],
    );
  }
  return { host, disk };
}

function renderGame(props = {}) {
  const edits = [],
    captures = [],
    releases = [];
  const node = {
    focus() {},
    getBoundingClientRect: () => ({ left: 5, top: 6, width: 300, height: 250 }),
    setPointerCapture: (id) => captures.push(id),
    releasePointerCapture: (id) => releases.push(id),
  };
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <FivecellsGame
          ready
          symbol='◈'
          onProgress={(id, marks) => edits.push(marks)}
          onStart={async () => ({ data: deal })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock: () => node },
    );
  });
  const button = (name) =>
    tree.root
      .findAllByType('button')
      .find((b) => b.children.includes('games.fivecells.' + name));
  const board = () =>
    tree.root.findByProps({ className: 'fivecells-board' }).props;
  return {
    button,
    board,
    edits,
    captures,
    releases,
    click: (name) => act(async () => button(name).props.onClick()),
    point: (type, x, y, pointerId = 7, props = {}) =>
      act(() =>
        board()['onPointer' + type]({
          currentTarget: node,
          button: 0,
          pointerId,
          isPrimary: true,
          preventDefault() {},
          clientX: 5 + x * 50,
          clientY: 6 + y * 50,
          ...props,
        }),
      ),
    key: (key, props = {}) =>
      act(() => board().onKeyDown({ key, preventDefault() {}, ...props })),
  };
}

test('a drag locks its tool, fills the release segment and undoes in one step', async () => {
  const { point, edits, captures, releases, click } = renderGame();
  await click('medium');
  await click('start');
  point('Down', 0, 0.5);
  point('Down', 0.5, 0.5);
  expect(captures).toEqual([]);
  point('Down', 0.5, 1);
  point('Down', 1, 1.5, 8);
  point('Up', 1, 3.5, 8);
  point('Move', 2.5, 1);
  point('Move', 1.5, 1);
  point('Up', 5.5, 1);
  expect(captures).toEqual([7]);
  expect(releases).toEqual([7]);
  expect(edits.at(-1).hEdges[0]).toEqual([1, 1, 1, 1, 1, 1]);
  expect(edits.at(-1).vEdges.flat().some(Boolean)).toBe(false);
  await click('undo');
  expect(edits.at(-1)).toEqual(initialMarks(puzzle));
  await click('redo');
  point('Down', 1.5, 1);
  point('Move', 2, 1.5);
  point('Up', 3.5, 1);
  expect(edits.at(-1).hEdges[0]).toEqual([1, 0, 1, 0, 1, 1]);
  expect(edits.at(-1).vEdges[1][1]).toBe(0);
  await click('reset');
  expect(edits.at(-1)).toEqual(initialMarks(puzzle));
  await click('undo');
  expect(edits.at(-1).hEdges[0]).toEqual([1, 0, 1, 0, 1, 1]);
});

test('a straight stroke through grid vertices ends at the frame with no perpendicular spurs', async () => {
  const { point, edits, click } = renderGame();
  await click('medium');
  await click('start');
  point('Down', 2, 0.5);
  point('Move', 2, 1);
  point('Move', 2.08, 2);
  point('Up', 2, 5);
  expect(edits.at(-1).vEdges.map((row) => row[1])).toEqual([1, 1, 1, 1, 1]);
  expect(edits.at(-1).hEdges.flat().some(Boolean)).toBe(false);
  point('Down', 5.5, 2);
  point('Up', 0, 2);
  expect(edits.at(-1).hEdges[1]).toEqual([1, 1, 1, 1, 1, 1]);
});

test('a straight stroke released beyond the frame includes the last segment in either direction', async () => {
  const { point, edits, click } = renderGame();
  await click('medium');
  await click('start');
  point('Down', 0.5, 2);
  point('Up', 6.6, 2.05);
  expect(edits.at(-1).hEdges[1]).toEqual([1, 1, 1, 1, 1, 1]);
  point('Down', 5.5, 2);
  point('Up', -0.5, 2);
  expect(edits.at(-1)).toEqual(initialMarks(puzzle));
  point('Down', 5, 4.5);
  point('Up', 5, -1);
  expect(edits.at(-1).vEdges.map((row) => row[4])).toEqual([1, 1, 1, 1, 1]);
  point('Down', 5, 0.5);
  point('Up', 5, 5.7);
  expect(edits.at(-1)).toEqual(initialMarks(puzzle));
});

test('resize, lost capture, cancel and unmount release the original pointer', async () => {
  const { host } = browser();
  const { board, point, click, releases, edits } = renderGame();
  await click('medium');
  await click('start');
  point('Down', 1, 0.5);
  act(() => host.dispatchEvent(new Event('resize')));
  point('Up', 1, 4.5);
  expect(edits.at(-1).vEdges.map((row) => row[0])).toEqual([1, 0, 0, 0, 0]);
  point('Down', 1, 1.5, 8);
  act(() => board().onLostPointerCapture({ pointerId: 8 }));
  point('Down', 1, 2.5, 9);
  point('Cancel', 1, 2.5, 9);
  point('Down', 2, 2.5, 10);
  act(() => tree.unmount());
  expect(releases).toEqual([7, 8, 9, 10]);
});

test('arrow navigation and keyboard edits respect composition and the outer frame', async () => {
  const { key, click, edits } = renderGame();
  await click('medium');
  await click('start');
  for (const extra of [
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { isComposing: true },
    { repeat: true },
  ])
    key('ArrowDown', { shiftKey: true, ...extra });
  key('ArrowLeft', { shiftKey: true });
  expect(edits).toHaveLength(1);
  key('ArrowDown');
  key('ArrowRight', { shiftKey: true });
  expect(edits.at(-1).vEdges[1][0]).toBe(1);
  key('z', { ctrlKey: true });
  expect(edits.at(-1)).toEqual(initialMarks(puzzle));
  key('z', { shiftKey: true, metaKey: true });
  expect(edits.at(-1).vEdges[1][0]).toBe(1);
});

test('double clicks submit only one immutable replay, even after an ambiguous failure', async () => {
  const sent = [];
  const { click, button, board } = renderGame({
    onResume: async () => ({ data: deal, marks: solution }),
    onFinish: async (body, retry) => {
      sent.push([body, retry]);
      return retry ? { data: receipt } : { network: true };
    },
  });
  await click('start');
  expect(button('confirm')).toBeDefined();
  await click('cancel');
  await click('resume');
  const finish = button('finish').props.onClick;
  await act(async () => {
    await Promise.all([finish(), finish()]);
  });
  expect(sent).toEqual([[payload, false]]);
  expect(board()['aria-disabled']).toBe(true);
  expect(button('undo').props.disabled).toBe(true);
  await click('retry');
  expect(sent).toEqual([
    [payload, false],
    [payload, true],
  ]);
  expect(button('again')).toBeDefined();
});

test('a pending start locks the menu and ignores an answer after unmount', async () => {
  const pending = Promise.withResolvers();
  let calls = 0;
  const { button, click, edits } = renderGame({
    onStart: () => {
      calls++;
      return pending.promise;
    },
  });
  await click('medium');
  const start = button('start').props.onClick;
  let task;
  act(() => {
    task = start();
    start();
  });
  expect(calls).toBe(1);
  act(() => tree.unmount());
  pending.resolve({ data: deal });
  await task;
  expect(edits).toHaveLength(0);
});

test('bad drafts fall back, another tab invalidates the active board and a stale save cannot replace its work', () => {
  const { host, disk } = browser();
  const key = 'fivecells:v1:31';
  expect(strictPuzzle('fivecells')).toBe(true);
  disk.set(key, '{"session_id":1,"session_id":7}');
  expect(readGameStorage(key).ok).toBe(false);
  let draft;
  function Probe() {
    draft = usePuzzleStorage(31, 'fivecells', parseDraft, validReplay, {
      events: host,
      locks: null,
    });
    return null;
  }
  act(() => {
    tree = create(<Probe />);
  });
  expect(draft.warning).toBe(true);
  expect(draft.open(7)).toBeNull();
  act(() => draft.save(7, initialMarks(puzzle)));
  const stale = draft;
  const changed = JSON.stringify({ session_id: 7, marks: solution });
  disk.set(key, changed);
  act(() => host.dispatchEvent(Object.assign(new Event('storage'), { key })));
  expect(draft.revision).toBeGreaterThan(stale.revision);
  act(() => stale.save(7, initialMarks(puzzle)));
  expect(disk.get(key)).toBe(changed);
  expect(draft.open(7)).toEqual(solution);
  const ack = draft.beginReplay(payload, false);
  const replay = 'game-replay:v1:31:fivecells:7';
  const newer = JSON.parse(disk.get(replay));
  // Keep the replacement valid even when both writes share the same millisecond.
  newer.startedAt--;
  newer.expiresAt--;
  disk.set(replay, JSON.stringify(newer));
  let cleared;
  act(() => {
    cleared = ack({ clearDraft: true });
  });
  expect(cleared).toBe(false);
  expect(disk.has(replay)).toBe(true);
  expect(disk.get(key)).toBe(changed);
});

test('a batched A → B → A change permanently retires requests and queued account callbacks', async () => {
  const { disk, host } = browser();
  const gate = Promise.withResolvers();
  const locks = { request: (_, commit) => gate.promise.then(commit) };
  let account, draft;
  function Probe() {
    account = useGameAccount(31);
    draft = usePuzzleStorage(31, 'fivecells', parseDraft, validReplay, {
      getUserId: account.getUserId,
      locks,
    });
    return null;
  }
  act(() => {
    tree = create(<Probe />);
  });
  const old = account.getUserId;
  draft.open(7);
  draft.save(7, solution);
  const queuedReplay = draft.beginReplay(payload, false);
  const pending = Promise.withResolvers();
  let config;
  const api = {
    defaults: { transformRequest: [] },
    request: (opts) => {
      config = opts;
      return pending.promise;
    },
  };
  const task = requestGame(api, 31, (k) => k, '/state', { getUserId: old });
  expect(config.skipErrorHandler).toBe(true);
  expect(config.disableDuplicate).toBe(true);
  const check = config.transformRequest.at(-1);
  expect(() => check('', { get: () => 32 })).toThrow();
  act(() => {
    for (const id of [32, 31]) {
      disk.set('user', JSON.stringify({ id }));
      host.dispatchEvent(new Event('user-data-change'));
    }
  });
  expect(old()).toBeNull();
  expect(account.getUserId()).toBe(31);
  gate.resolve();
  expect(await queuedReplay).toBeNull();
  expect(disk.has('fivecells:v1:31')).toBe(false);
  expect(disk.has('game-replay:v1:31:fivecells:7')).toBe(false);
  expect(() => check('', { get: () => 31 })).toThrow();
  pending.reject({ response: { status: 401 } });
  expect(await task).toEqual({
    error: 'games.fivecells.changed',
    network: true,
  });
  expect(disk.get('user')).toBe('{"id":31}');
});

test('denied Web Locks access falls back to comparing drafts and replay receipts', async () => {
  const { disk } = browser();
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    get() {
      throw new Error('Web Locks unavailable');
    },
  });
  restore.push(() =>
    previous
      ? Object.defineProperty(navigator, 'locks', previous)
      : delete navigator.locks,
  );
  let draft;
  function Probe() {
    draft = usePuzzleStorage(31, 'fivecells', parseDraft, validReplay);
    return null;
  }
  act(() => {
    tree = create(<Probe />);
  });
  draft.open(7);
  act(() => draft.save(7, solution));
  expect(draft.warning).toBe(true);
  const key = 'fivecells:v1:31';
  expect(JSON.parse(disk.get(key))).toEqual({ session_id: 7, marks: solution });
  await act(async () => {
    const ack = await draft.beginReplay(payload, false);
    expect(disk.has('game-replay:v1:31:fivecells:7')).toBe(true);
    expect(await ack({ clearDraft: true })).toBe(true);
  });
  expect(disk.has('game-replay:v1:31:fivecells:7')).toBe(false);
  expect(disk.has(key)).toBe(false);
  draft.open(8);
  const newer = JSON.stringify({ session_id: 8, marks: solution });
  disk.set(key, newer);
  act(() => draft.save(8, initialMarks(puzzle)));
  expect(disk.get(key)).toBe(newer);
});

test('exceptional getters, invalid identities and aborted requests fail closed', async () => {
  const broken = {
    get id() {
      throw new Error('invalid account');
    },
  };
  const { proxy, revoke } = Proxy.revocable({ id: 3 }, {});
  revoke();
  for (const user of [
    broken,
    proxy,
    Object.create({ id: 3 }),
    { id: '3' },
    null,
    [],
  ])
    expect(accountId(user)).toBeNull();
  expect(
    gameContextUserId([
      {
        get user() {
          throw new Error('invalid context');
        },
      },
    ]),
  ).toBeNull();
  const controller = new AbortController();
  controller.abort();
  let called = false;
  const api = {
    defaults: { transformRequest: [] },
    request: () => {
      called = true;
    },
  };
  for (const options of [
    { getUserId: () => broken.id },
    { getUserId: () => 31, signal: controller.signal },
  ])
    expect(
      (await requestGame(api, 31, (k) => k, '/start', options)).network,
    ).toBe(true);
  expect(called).toBe(false);
});
