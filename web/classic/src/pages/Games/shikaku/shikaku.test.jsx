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
import vectors from '../../../../../../pkg/shikaku/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { ShikakuIcon } from '../common/GameIcons';
import { analyze, generate, validPuzzle, verify } from './engine';
import { initialDraft, readShikakuRecord } from './draft';
import ShikakuGame from './ShikakuGame';
import { useShikakuSessions } from './useShikakuSessions';
import { REPLAY_TTL_MS, listUserPendingReplays } from '../common/gameStorage';

for (const { puzzle, solution, seed } of vectors.boards) {
  test(`Go and JS agree on level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      covered: puzzle.size ** 2,
      conflicts: 0,
    });
  });
}

test.each([1, 2, 3])(
  'level %i matches 4096 Go tilings across uint32 boundaries',
  (level) => {
    const hash = createHash('sha256');
    let elapsed = 0;
    expect(vectors.ranges).toEqual([0, 2147482624, 2147483648, 4294966272]);
    for (const base of vectors.ranges) {
      for (let seed = base; seed < base + 1024; seed++) {
        const start = performance.now();
        const { puzzle, solution } = generate(level, seed);
        elapsed += performance.now() - start;
        expect(verify(puzzle, solution), `seed ${seed}`).toBe(true);
        const areas = new Set();
        let solid = 0;
        for (const { w, h } of solution) {
          const area = w * h;
          areas.add(area);
          expect(
            area >= 2 && area <= 12 && Math.max(w, h) <= 4 * Math.min(w, h),
          ).toBe(true);
          if (w > 1 && h > 1) solid += area;
        }
        expect(areas.size).toBeGreaterThanOrEqual(3);
        expect(solid).toBeGreaterThanOrEqual(puzzle.size ** 2 / 2);
        expect(solid).toBeLessThan(puzzle.size ** 2);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(elapsed / 4096).toBeLessThan(0.2);
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  },
);

const clues = Array.from({ length: 6 }, (_, i) => Array(6).fill(0).with(i, 6));
const session = { session_id: 15, level: 1, size: 6, clues };
const rows = clues.map((_, r) => ({ r, c: 0, h: 1, w: 6 }));
const columns = clues.map((_, c) => ({ r: 0, c, h: 6, w: 1 }));
const answer = { session_id: 15, level: 1, rects: rows };
const draftValue = { board: JSON.stringify(clues), rects: rows };

test('any exact cover works, and the parser rejects invalid numbers, shapes and coverage', () => {
  expect(verify(session, rows)).toBe(true);
  expect(verify(session, columns.toReversed())).toBe(true);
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
  for (const change of [
    { size: 8 },
    { level: 0 },
    { clues: null },
    { clues: Array(6) },
    { clues: clues.with(0, []) },
    { clues: clues.with(0, [1, 5, 0, 0, 0, 0]) },
    { clues: clues.with(0, [6, -0, 0, 0, 0, 0]) },
    { clues: clues.with(0, [6, null, 0, 0, 0, 0]) },
  ])
    expect(validPuzzle({ ...session, ...change })).toBe(false);
  for (const rects of [
    null,
    [],
    Array(6),
    [null],
    rows.slice(1),
    [...rows, rows[0]],
    rows.with(0, columns[0]),
    rows.with(0, rows[1]),
    Array(51).fill(rows[0]),
  ])
    expect(verify(session, rects)).toBe(false);
  for (const change of [
    { c: -0 },
    { c: 1 },
    { r: null },
    { r: false },
    { r: '0' },
    { r: 0.1 },
    { r: NaN },
    { r: -1 },
    { r: undefined },
    { width: 6 },
    { w: 0 },
    { h: -1 },
    { w: 2 ** 53 },
    { w: 5 },
    { r: Infinity },
  ])
    expect(verify(session, rows.with(0, { ...rows[0], ...change }))).toBe(
      false,
    );
  const twice = clues.with(0, [6, 6, 0, 0, 0, 0]).with(1, Array(6).fill(0));
  expect(analyze({ ...session, clues: twice }, rows)).toMatchObject({
    solved: false,
    covered: 36,
    conflicts: 2,
    states: ['multiple', 'empty', 'match', 'match', 'match', 'match'],
  });
  expect(analyze(session, [{ r: 0, c: 0, h: 1, w: 4 }]).states).toEqual([
    'mismatch',
  ]);
});

test('a draft must match both session and multi-digit clue locations', () => {
  const { puzzle, solution } = vectors.boards[0];
  const p = { session_id: 9, ...puzzle };
  const saved = {
    session_id: 9,
    board: JSON.stringify(p.clues),
    rects: solution,
  };
  expect(initialDraft(p, saved)).toEqual(solution);
  for (const bad of [
    null,
    { session_id: 10 },
    { board: JSON.stringify(p.clues.toReversed()) },
    { rects: [solution[0], solution[0]] },
    { rects: [{ ...solution[0], reward: 42 }] },
  ])
    expect(initialDraft(p, bad && { ...saved, ...bad })).toEqual([]);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'shikaku')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'shikaku').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).shikaku).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.shikaku.name',
  });
  expect(getGameLevelNames((k) => k).shikaku).toEqual([
    'games.shikaku.easy',
    'games.shikaku.medium',
    'games.shikaku.hard',
  ]);
  expect(GAME_ICONS.shikaku).toBe(ShikakuIcon);
  expect(GAME_PAGES.shikaku).toBeDefined();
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
        <ShikakuGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.shikaku.' + key)),
    cell: (i) => tree.root.findByProps({ 'data-cell': i }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('keyboard, two taps, undo, redo, reset and deleting an existing rectangle', async () => {
  const game = mountGame({ onStart: async () => ({ data: session }) });
  await act(async () => game.button('start').props.onClick());
  const key = (k) =>
    act(() =>
      game.root
        .findByProps({ tabIndex: 0 })
        .props.onKeyDown({ key: k, preventDefault() {} }),
    );
  const tap = (i) => act(() => game.cell(i).props.onClick({ detail: 0 }));
  const boxes = () => game.root.findAllByProps({ className: 'shikaku-rect' });
  expect(game.root.findAllByProps({ role: 'gridcell' })).toHaveLength(36);
  expect(game.cell(0).props['aria-label']).toContain('games.shikaku.clue');
  key(' ');
  key('ArrowRight');
  expect(game.cell(1).props.tabIndex).toBe(0);
  expect(
    game.root.findByProps({ className: 'shikaku-preview' }).props['data-state'],
  ).toBe('mismatch');
  key('Enter');
  expect(game.cell(0).props['aria-invalid']).toBe(true);
  key('Delete');
  expect(boxes()).toHaveLength(0);
  key('Home');
  key('Enter');
  key('End');
  key(' ');
  expect(boxes()[0].props['data-state']).toBe('match');
  key('ArrowDown');
  key('Enter');
  key('Escape');
  expect(game.cell(11).props['aria-selected']).toBe(false);
  tap(6);
  tap(13);
  expect(boxes()[1].props['data-state']).toBe('mismatch');
  tap(14);
  tap(22);
  expect(boxes()[2].props['data-state']).toBe('multiple');
  tap(6);
  expect(boxes()).toHaveLength(2);
  act(() => game.button('undo').props.onClick());
  expect(boxes()).toHaveLength(3);
  act(() => game.button('redo').props.onClick());
  act(() => game.button('reset').props.onClick());
  expect(boxes()).toHaveLength(0);
  act(() => game.button('undo').props.onClick());
  expect(boxes()).toHaveLength(2);
  tap(30);
  tap(31);
  expect(game.button('redo').props.disabled).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  game.unmount();
});

test('captured single-pointer drag previews the area, supports redraw and never overwrites another box', async () => {
  const host = {
    getBoundingClientRect: () => ({
      left: 20,
      top: 40,
      width: 300,
      height: 300,
    }),
  };
  let captured;
  const game = mountGame(
    { onStart: async () => ({ data: session }) },
    { createNodeMock: ({ props }) => (props.role === 'grid' ? host : null) },
  );
  await act(async () => game.button('start').props.onClick());
  const board = game.root.findByProps({ role: 'grid' });
  const event = (i, id = 11) => ({
    button: 0,
    pointerId: id,
    clientX: 45 + (i % 6) * 50,
    clientY: 65 + Math.floor(i / 6) * 50,
    preventDefault() {},
    currentTarget: {
      focus() {},
      setPointerCapture(id) {
        captured = id;
      },
    },
  });
  const start = (i, id) =>
    act(() => game.cell(i).props.onPointerDown(event(i, id)));
  const end = (i, id) => act(() => board.props.onPointerUp(event(i, id)));
  const boxes = () => game.root.findAllByProps({ className: 'shikaku-rect' });
  start(5);
  start(3, 22);
  expect(captured).toBe(11);
  act(() => board.props.onPointerMove(event(0)));
  expect(
    game.root.findByProps({ className: 'shikaku-readout' }).findByType('b')
      .children,
  ).toEqual(['6 × 1 = 6']);
  expect(
    game.root.findByProps({ className: 'shikaku-preview' }).props['data-state'],
  ).toBe('match');
  end(0, 22);
  end(0);
  expect(boxes()).toHaveLength(1);
  start(0);
  end(30);
  expect(boxes()[0].props.style.gridRow).toBe('1 / span 6');
  start(1);
  end(6);
  expect(
    game.root.findByProps({ className: 'shikaku-readout' }).props['data-state'],
  ).toBe('overlap');
  expect(boxes()).toHaveLength(1);
  start(1);
  act(() => board.props.onPointerCancel(event(4)));
  end(5);
  expect(boxes()).toHaveLength(1);
  act(() => game.button('undo').props.onClick());
  expect(boxes()[0].props.style.gridColumn).toBe('1 / span 6');
  start(2);
  end(2);
  expect(boxes()).toHaveLength(0);
  game.unmount();
});

test('a resumed solved board submits once and freezes editing until a confirmed retry', async () => {
  const sent = [];
  const game = mountGame({
    onResume: async () => ({
      data: session,
      draft: { session_id: 15, ...draftValue },
    }),
    onFinish: async (payload) => {
      sent.push(payload);
      return sent.length === 1 ? { network: true } : { data: receipt };
    },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => {
    const click = game.button('finish').props.onClick;
    await Promise.all([click(), click()]);
  });
  expect(sent).toEqual([answer]);
  expect(game.cell(1).props.disabled).toBe(true);
  expect(game.button('reset').props.disabled).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(sent).toEqual([answer, answer]);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

const draftKey = 'shikaku:v1:7';
const replayKey = 'game-replay:v1:7:shikaku:15';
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
function replayValue(now) {
  return {
    version: 1,
    userId: 7,
    game: 'shikaku',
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
    expect(readShikakuRecord(host, key, 7, now).value).toEqual(value);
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
      expect(readShikakuRecord(host, key, 7, now).invalid).toBe(true);
    }
  }
  for (const change of [
    { savedAt: undefined },
    { savedAt: now - 101 },
    { userId: 8 },
    { game: 'akari' },
    { sessionId: 5 },
    { payload: { ...answer, seed: 1 } },
    { payload: { ...answer, level: 2 } },
    { payload: { ...answer, rects: rows.with(0, { ...rows[0], detail: 1 }) } },
    { payload: { ...answer, rects: rows.with(0, rows[1]) } },
    { payload: { ...answer, rects: rows.slice(1) } },
    { payload: { ...answer, session_id: 16 } },
  ]) {
    host.localStorage.setItem(
      replayKey,
      JSON.stringify({ ...replay, ...change }),
    );
    expect(readShikakuRecord(host, replayKey, 7, now).invalid).toBe(true);
  }
  host.localStorage.setItem(replayKey, JSON.stringify(replay));
  expect(readShikakuRecord(host, replayKey, 7, replay.expiresAt).invalid).toBe(
    true,
  );
});

async function mountSessions(host, opts = {}, userId = 7) {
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
    latest = useShikakuSessions(userId, requests, host);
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
    JSON.stringify({ session_id: 15, ...draftValue, rects: [] }),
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
  act(() => host.notify('shikaku:v1:8'));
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
        JSON.stringify({ session_id: 15, ...draftValue, rects: [] }),
      );
    if (mode === 'replay')
      disk.setItem(
        replayKey,
        JSON.stringify({
          ...replayValue(Date.now()),
          payload: { ...answer, rects: columns },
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
    rects: [],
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
  const rects = [];
  act(() => game.hook.saveDraft(15, { ...draftValue, rects }));
  expect(JSON.parse(host.localStorage.getItem(draftKey)).rects).toEqual(rects);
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
      payload: { ...answer, rects: columns },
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

test('an account switch retires the previous submit and isolates the same session id', async () => {
  const host = browserStore();
  const response = Promise.withResolvers();
  const previous = await mountSessions(host, {
    finish: () => response.promise,
  });
  await act(async () => {
    await previous.hook.open();
  });
  act(() => previous.hook.saveDraft(15, draftValue));
  let inflight;
  await act(async () => {
    inflight = previous.hook.submit(answer);
  });
  previous.unmount();
  const disk = host.localStorage;
  const oldDraft = disk.getItem(draftKey);
  const oldReplay = disk.getItem(replayKey);
  expect(oldReplay).not.toBeNull();
  const next = await mountSessions(host, {}, 8);
  expect(next.hook.pending).toHaveLength(0);
  await act(async () => {
    const current = await next.hook.open();
    expect(current.draft).toBeNull();
  });
  act(() => next.hook.saveDraft(15, { ...draftValue, rects: columns }));
  await act(async () => {
    response.resolve({ data: receipt });
    await inflight;
    previous.hook.saveDraft(15, { ...draftValue, rects: [] });
  });
  expect(previous.settled).toHaveLength(0);
  expect(next.settled).toHaveLength(0);
  expect(disk.getItem(draftKey)).toBe(oldDraft);
  expect(disk.getItem(replayKey)).toBe(oldReplay);
  expect(JSON.parse(disk.getItem('shikaku:v1:8')).rects).toEqual(columns);
  next.unmount();
});

test('the largest legal draft and replay fit the lobby limit, oversized records are ignored', () => {
  const host = browserStore();
  const now = Date.now();
  const clues = Array.from({ length: 10 }, () => [
    2, 0, 2, 0, 2, 0, 2, 0, 2, 0,
  ]);
  const rects = Array.from({ length: 50 }, (_, i) => ({
    r: Math.floor(i / 5),
    c: 2 * (i % 5),
    h: 1,
    w: 2,
  }));
  const draft = {
    session_id: 15,
    board: JSON.stringify(clues),
    rects,
    savedAt: now,
  };
  const replay = {
    ...replayValue(now),
    payload: { session_id: 15, level: 3, rects },
  };
  host.localStorage.setItem(draftKey, JSON.stringify(draft));
  host.localStorage.setItem(replayKey, JSON.stringify(replay));
  expect(readShikakuRecord(host, draftKey, 7, now).value).toEqual(draft);
  expect(readShikakuRecord(host, replayKey, 7, now).value).toEqual(replay);
  expect(
    listUserPendingReplays(
      () => host.localStorage,
      7,
      () => now,
    ).value,
  ).toEqual([replay]);
  host.localStorage.setItem(
    replayKey,
    JSON.stringify(replay) + ' '.repeat(4096),
  );
  expect(
    listUserPendingReplays(
      () => host.localStorage,
      7,
      () => now,
    ).value,
  ).toEqual([]);
});
