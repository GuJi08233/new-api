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
import axios from 'axios';
import { createTracksClient } from './request';
import { useTracksAccount } from './useTracksAccount';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/tracks/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { TracksIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage, strictPuzzle } from '../common/gameStorage';
import {
  analyze,
  emptyLinks,
  initialLinks,
  generate,
  validPuzzle,
  validRewardView,
  verify,
} from './engine';
import {
  publicBoard,
  parseDraft,
  restoreMarks,
  storedUserId,
  validReplay,
} from './draft';
import TracksGame from './TracksGame';

for (const { seed, puzzle, solution } of vectors.boards) {
  test('Go fixture level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      satisfied: puzzle.size * 2,
      conflicts: new Set(),
    });
  });
}

test.each([1, 2, 3])(
  'level %i matches Go across 3072 seeds and both uint32 endpoints',
  (level) => {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (const base of vectors.ranges) {
      for (let seed = base; seed < base + 1024; seed++) {
        const start = performance.now();
        const { puzzle, solution } = generate(level, seed);
        elapsed += performance.now() - start;
        const n = puzzle.size;
        expect(n).toBe(4 + 2 * level);
        expect(puzzle.givens.length).toBeGreaterThanOrEqual(2);
        expect(puzzle.givens.length).toBeLessThanOrEqual(5);
        const result = analyze(puzzle, solution);
        expect(result.solved, 'seed ' + seed).toBe(true);
        expect(result.count / (n * n)).toBeGreaterThanOrEqual(0.38);
        expect(result.count / (n * n)).toBeLessThanOrEqual(0.68);
        let turns = 0;
        const { hLinks: h, vLinks: v } = solution;
        for (let r = 0; r < n; r++)
          for (let c = 0; c < n; c++) {
            if ((h[r][c] || h[r][c - 1]) && (v[r]?.[c] || v[r - 1]?.[c]))
              turns++;
          }
        expect(turns).toBeGreaterThanOrEqual(n);
        expect(
          result.masks.some(
            (m, i) => m && i >= n && i < n * (n - 1) && i % n && i % n < n - 1,
          ),
        ).toBe(true);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
    expect(elapsed / 3072).toBeLessThanOrEqual(2);
  },
  // The generator budget alone allows over six seconds for this batch.
  15000,
);

const session = {
  session_id: 18,
  level: 1,
  size: 6,
  start: { row: 0, col: 0, side: 'W' },
  end: { row: 2, col: 5, side: 'E' },
  rowClues: [3, 3, 6, 0, 0, 0],
  colClues: [3, 3, 3, 1, 1, 1],
  givens: [
    { row: 2, col: 3, mask: 10 },
    { row: 2, col: 4, mask: 10 },
  ],
};
function route(path) {
  const links = emptyLinks(6);
  for (let k = 1; k < path.length; k++) {
    const i = path[k - 1],
      j = path[k],
      a = Math.min(i, j);
    (Math.abs(i - j) === 1 ? links.hLinks : links.vLinks)[Math.floor(a / 6)][
      a % 6
    ] = 1;
  }
  return links;
}
const solution = {
  size: 6,
  ...route([0, 1, 2, 8, 7, 6, 12, 13, 14, 15, 16, 17]),
};
const alternate = {
  size: 6,
  ...route([0, 6, 12, 13, 7, 1, 2, 8, 14, 15, 16, 17]),
};
const blank = { board: publicBoard(session), ...initialLinks(session) };
const solved = { board: blank.board, ...structuredClone(solution) };
delete solved.size;
solved.hLinks[1][4] = 2;

test('both routes respect the same totals, but a fixed bend or straight must match exactly', () => {
  for (const links of [solution, alternate]) {
    expect(verify(session, links)).toBe(true);
    expect(validReplay({ session_id: 18, ...links })).toBe(true);
    expect(verify({ ...session, rowClues: [4, 2, 6, 0, 0, 0] }, links)).toBe(
      false,
    );
    expect(verify({ ...session, colClues: [3, 4, 2, 1, 1, 1] }, links)).toBe(
      false,
    );
  }
  const p = {
    ...session,
    givens: [...session.givens, { row: 1, col: 1, mask: 10 }],
  };
  expect(verify(p, solution)).toBe(true);
  expect(verify(p, alternate)).toBe(false);
  p.givens[2] = { row: 0, col: 0, mask: 12 };
  expect(verify(p, solution)).toBe(false);
  expect(verify(p, alternate)).toBe(true);
});

test('detached loop is marked even when every row and column is satisfied', () => {
  const links = structuredClone(solution);
  links.hLinks[4][1] =
    links.hLinks[5][1] =
    links.vLinks[4][1] =
    links.vLinks[4][2] =
      1;
  const p = {
    ...session,
    rowClues: [3, 3, 6, 0, 2, 2],
    colClues: [3, 5, 5, 1, 1, 1],
  };
  expect(analyze(p, links)).toMatchObject({
    solved: false,
    cycle: true,
    satisfied: 12,
    conflicts: new Set([25, 26, 31, 32]),
  });
  expect(validReplay({ session_id: 18, ...links })).toBe(false);
  expect(analyze(session, links).excess).toBe(true);
});

test('loose ends, forks, crossings and multiple internal links at a port are conflicts', () => {
  const a = structuredClone(solution);
  a.hLinks[0][0] = 0;
  expect(analyze(session, a)).toMatchObject({
    deadEnd: true,
    solved: false,
    conflicts: new Set([0, 1]),
  });
  a.hLinks[0][0] = a.vLinks[0][0] = 1;
  expect(analyze(session, a)).toMatchObject({ branch: true, solved: false });
  a.vLinks[0][0] = 0;
  a.vLinks[1][5] = 1;
  expect(analyze(session, a).conflicts.has(17)).toBe(true);
  a.vLinks[1][5] = 0;
  a.vLinks[0][1] = a.vLinks[1][1] = 1;
  expect(analyze(session, a).conflicts.has(7)).toBe(true);
  expect(verify(session, a)).toBe(false);
});

test('malformed clues, ports, masks, seeds and nonbinary or sparse links are rejected', () => {
  for (const change of [
    (p) => p.rowClues.pop(),
    (p) => delete p.rowClues[0],
    (p) => (p.colClues[0] = -0),
    (p) => (p.colClues[0] = 7),
    (p) => (p.start.side = 'S'),
    (p) => (p.start.row = -1),
    (p) => (p.start.side = ['N']),
    (p) => (p.end = p.start),
    (p) => (p.start.seed = 42),
    (p) => delete p.end.col,
    (p) => (p.givens = [{ row: 0, col: 1, mask: 3 }]),
    (p) => (p.givens[0].mask = 7),
    (p) => (p.givens[0].mask = 5),
    (p) => (p.givens[0].mask = null),
    (p) => (p.givens[1] = p.givens[0]),
    (p) => delete p.givens[1],
    (p) => (p.givens[0].extra = true),
    (p) => (p.level = 3),
  ]) {
    const p = structuredClone(session);
    change(p);
    expect(validPuzzle(p)).toBe(false);
    expect(verify(p, solution)).toBe(false);
  }
  for (const change of [
    (a) => a.vLinks[0].pop(),
    (a) => a.hLinks.push([]),
    (a) => a.hLinks[0].push(0),
    (a) => delete a.vLinks[1][0],
    (a) => (a.hLinks[5][0] = null),
    (a) => (a.hLinks[5][0] = -0),
    (a) => (a.hLinks[5][0] = 2),
    (a) => (a.hLinks[5][0] = '0'),
    (a) => (a.vLinks[1][0] = 0),
    (a) => (a.hLinks[2][2] = 0.5),
  ]) {
    const a = structuredClone(solution);
    change(a);
    expect(verify(session, a)).toBe(false);
    expect(validReplay({ session_id: 18, ...a })).toBe(false);
  }
  for (const seed of [null, -0, -1, 1.5, '0', 2 ** 32])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, '1', null]) expect(generate(level, 42)).toBeNull();
});

test('a draft must preserve all prelaid links and be bound to this exact board', () => {
  expect(strictPuzzle('tracks')).toBe(true);
  expect(validReplay({ session_id: 18, ...solved })).toBe(false);
  for (const change of [
    (m) => (m.hLinks[2][2] = 0),
    (m) => (m.vLinks[1][3] = 2),
    (m) => (m.vLinks[2][4] = 1),
    (m) => (m.board.seed = 42),
  ]) {
    const marks = structuredClone(solved);
    change(marks);
    expect(parseDraft({ session_id: 18, marks })).toBeNull();
    expect(restoreMarks(session, marks)).toEqual(initialLinks(session));
  }
  const p = { ...session, start: { ...session.start, side: 'N' } };
  expect(restoreMarks(p, solved)).toEqual(initialLinks(p));
});

test('reward views accept disabled payouts and fractional coins but reject incomplete or unusable rules', () => {
  const rule = {
    daily_rewards: 0,
    min_seconds_per_coin: 0,
    tiers: [{ score: 2, coins: 0.01 }],
  };
  const progress = {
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
  for (const tiers of [null, [], [null], 'bad', [{ score: 4, coins: 1 }]]) {
    expect(validRewardView({ ...view, rule: { ...rule, tiers } })).toBe(false);
  }
  expect(validRewardView({ ...view, progress: {} })).toBe(false);
  expect(validRewardView({ ...view, balance: null })).toBe(false);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'tracks')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'tracks').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).tracks).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.tracks.name',
  });
  expect(getGameLevelNames((k) => k).tracks).toEqual([
    'games.tracks.easy',
    'games.tracks.medium',
    'games.tracks.hard',
  ]);
  expect(GAME_ICONS.tracks).toBe(TracksIcon);
  expect(GAME_PAGES.tracks).toBeDefined();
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
        <TracksGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.tracks.' + key)),
    board: () => tree.root.findByProps({ role: 'application' }).props,
    unmount: () => act(() => tree.unmount()),
  };
}

test('click, right-click, multi-edge drag, undo, redo, reset and read-only overview', async () => {
  let marks;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onProgress: (_, v) => {
      marks = v;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const event = (x, y) => ({
    clientX: x + 85,
    clientY: y + 95,
    button: 0,
    pointerId: 3,
    preventDefault() {},
    currentTarget: {
      focus() {},
      getBoundingClientRect: () => ({
        left: 10,
        top: 20,
        width: 750,
        height: 750,
      }),
    },
  });
  const click = () =>
    act(() => {
      game.board().onPointerDown(event(100, 50));
      game.board().onPointerUp(event(100, 50));
    });
  const tap = (x, y) =>
    act(() => {
      game.board().onPointerDown(event(x, y));
      game.board().onPointerUp(event(x, y));
    });
  // The primary finger may have landed outside the SVG. A secondary
  // contact still must not start a stroke or mark a border.
  act(() => {
    const second = { ...event(100, 50), pointerId: 4, isPrimary: false };
    game.board().onPointerDown(second);
    game.board().onPointerUp(second);
    game.board().onContextMenu(second);
  });
  expect(marks).toEqual(blank);
  // A diagonal swipe is neither an orthogonal drag nor a tap.
  act(() => {
    game.board().onPointerDown(event(100, 50));
    game.board().onPointerUp(event(250, 150));
  });
  expect(marks).toEqual(blank);
  tap(300, 250);
  tap(350, 150);
  tap(350, 250);
  expect(marks).toEqual(blank);
  tap(50, 50);
  tap(150, 50);
  expect(marks.hLinks[0][0]).toBe(1);
  click();
  expect(marks.hLinks[0][0]).toBe(0);
  act(() => game.board().onContextMenu(event(100, 50)));
  expect(marks.hLinks[0][0]).toBe(2);
  for (const ime of [
    { isComposing: true },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    act(() =>
      game.root.findByType('section').props.onKeyDown({
        key: 'z',
        ctrlKey: true,
        ...ime,
      }),
    );
    expect(marks.hLinks[0][0]).toBe(2);
  }
  act(() => {
    game.board().onPointerDown(event(50, 50));
    game.board().onPointerMove(event(50, 550));
    // A second touch ending on the SVG must not interrupt the first stroke.
    game.board().onLostPointerCapture({ pointerId: 4 });
    game.board().onPointerCancel({ pointerId: 5 });
    game.board().onPointerUp(event(250, 550));
  });
  expect(marks.vLinks.every((row) => row[0] === 1)).toBe(true);
  expect(marks.hLinks[5].slice(0, 2)).toEqual([1, 1]);
  expect(
    game.root.findAllByProps({ 'data-state': 'bad' }).length,
  ).toBeGreaterThan(0);
  expect(game.root.findAllByProps({ 'data-fixed': true })).toHaveLength(2);
  expect(game.root.findByProps({ 'data-station': 'A' })).toBeDefined();
  act(() => game.button('undo').props.onClick());
  expect(marks.vLinks).toEqual(blank.vLinks);
  expect(marks.hLinks[0][0]).toBe(2);
  act(() => game.button('redo').props.onClick());
  expect(marks.hLinks[5][1]).toBe(1);
  act(() => {
    game.board().onPointerDown(event(50, 50));
    game.board().onPointerMove({ ...event(350, 50), pointerId: 4 });
    game.board().onPointerUp(event(50, 550));
  });
  expect(marks.vLinks).toEqual(blank.vLinks);
  expect(marks.hLinks[0]).toEqual([2, 0, 0, 0, 0]);
  act(() => game.button('reset').props.onClick());
  expect(marks).toEqual(blank);
  act(() => {
    game.board().onPointerDown(event(50, 50));
    game.board().onPointerCancel({ pointerId: 3 });
    game.board().onPointerUp(event(250, 50));
  });
  expect(marks).toEqual(blank);
  act(() => game.button('fit').props.onClick());
  expect(game.board()['aria-disabled']).toBe(true);
  click();
  expect(marks).toEqual(blank);
  act(() => game.button('edit').props.onClick());
  act(() => game.button('cross').props.onClick());
  click();
  expect(marks.hLinks[0][0]).toBe(2);
  game.unmount();
});

test('editing restores board focus and the win action comes into view after submission', async () => {
  let focused = null;
  let revealed = null;
  const game = mountGame(
    {
      onResume: async () => ({ data: session, marks: solved }),
      onFinish: async () => ({ data: { session_id: 18, score: 1, reward: 0 } }),
    },
    {
      createNodeMock: ({ type }) => ({
        focus: () => {
          focused = type;
        },
        scrollIntoView: () => {
          revealed = type;
        },
      }),
    },
  );
  await act(async () => game.button('resume').props.onClick());
  expect(focused).toBe('svg');
  for (const key of [
    'reset',
    'undo',
    'redo',
    'undo',
    'cross',
    'draw',
    'fit',
    'edit',
  ]) {
    focused = 'button';
    act(() => game.button(key).props.onClick());
    if (key !== 'fit') expect(focused, key).toBe('svg');
  }
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('again')).toBeDefined();
  expect(focused).toBe('button');
  expect(revealed).toBe('button');
  game.unmount();
});

test('resizing and paging keep the keyboard cursor on a visible tile', async () => {
  const previous = globalThis.ResizeObserver;
  let resize, revealed;
  globalThis.ResizeObserver = class {
    constructor(callback) {
      resize = callback;
    }
    observe() {}
    disconnect() {}
  };
  const game = mountGame(
    { onStart: async () => ({ data: session }) },
    {
      createNodeMock: ({ props }) => ({
        focus() {},
        scrollIntoView() {
          revealed = props['data-cell'];
        },
      }),
    },
  );
  try {
    await act(async () => game.button('start').props.onClick());
    const press = (key) =>
      act(() =>
        game.board().onKeyDown({ key, currentTarget: {}, preventDefault() {} }),
      );
    for (let i = 0; i < 5; i++) press('ArrowRight');
    act(() => resize([{ contentRect: { width: 206 } }]));
    expect(game.root.findAllByProps({ 'data-cell': 5 })).toHaveLength(1);
    expect(game.button('right').props.disabled).toBe(true);
    act(() => game.button('left').props.onClick());
    expect(game.root.findAllByProps({ 'data-cell': 5 })).toHaveLength(0);
    press('ArrowRight');
    expect(revealed).toBe(4);
    press('ArrowRight');
    expect(revealed).toBe(5);
  } finally {
    game.unmount();
    if (previous === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = previous;
  }
});

test('keyboard-only alternate solution never sends pencil marks or clues', async () => {
  let sent;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (payload) => {
      sent = payload;
      return { data: { session_id: 18, score: 1, reward: 0 } };
    },
  });
  await act(async () => game.button('start').props.onClick());
  const press = (key, shiftKey = false) =>
    act(() =>
      game
        .board()
        .onKeyDown({ key, shiftKey, currentTarget: {}, preventDefault() {} }),
    );
  for (const attrs of [
    { isComposing: true },
    { keyCode: 229 },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    act(() => game.board().onKeyDown({ key: 'd', ...attrs }));
  }
  expect(game.button('undo').props.disabled).toBe(true);
  press('d');
  press('Backspace');
  press('ArrowLeft');
  press('ArrowDown', true);
  for (const key of 'sdwwdssddd') press(key);
  press('ArrowDown');
  press('x');
  press('ArrowLeft');
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual({ session_id: 18, ...alternate });
  game.unmount();
});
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
  expect(game.board()['aria-disabled']).toBe(true);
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
  expect(game.board()['aria-disabled']).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, afterWrite, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('tracks:v1:31', initial);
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
      afterWrite?.(disk, key, value);
    },
    removeItem: (key) => disk.delete(key),
  };
  const config = {
    storage: () => storage,
    events,
    getUserId,
    locks,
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
    hook = usePuzzleStorage(userId, 'tracks', parseDraft, validReplay, config);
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
  const key = 'tracks:v1:31';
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
  const key = 'tracks:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() => old.save(18, { ...blank, hLinks: alternate.hLinks }));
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
  h.sync('tracks:v1:10');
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
  const key = 'game-replay:v1:31:tracks:24';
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
    JSON.stringify({ session_id: 18, marks: { ...blank, hLinks: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('tracks:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'tracks:v1:31';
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
  const key = 'game-replay:v1:31:tracks:18';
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

test('a switched login cannot send a delayed start under the new account', async () => {
  let user = 31;
  const sent = [];
  const globalErrors = [];
  const api = axios.create({
    adapter: async (config) => {
      sent.push(config);
      return { data: { success: true, data: session } };
    },
  });
  api.interceptors.request.use((config) => {
    config.headers['New-API-User'] = user;
    return config;
  });
  api.interceptors.response.use(null, (error) => {
    if (!error.config?.skipErrorHandler) globalErrors.push(error);
    return Promise.reject(error);
  });
  const request = createTracksClient(
    api,
    31,
    (key) => key,
    null,
    () => user,
  );
  const { signal } = new AbortController();
  const pending = request('/start', signal, { level: 1 });
  user = 32;
  expect(await pending).toMatchObject({ network: true });
  expect(sent).toHaveLength(0);
  expect(globalErrors).toEqual([]);
  user = 31;
  expect(await request('/start', signal, { level: 1 })).toEqual({
    data: session,
  });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    url: '/api/game/tracks/start',
    method: 'post',
    data: '{"level":1}',
  });
});

test('a late 401 cannot log out a different player or a retired page', async () => {
  for (const action of ['switch', 'abort', 'current']) {
    let user = 31;
    const started = Promise.withResolvers();
    const reply = Promise.withResolvers();
    const api = axios.create({
      headers: { 'New-API-User': user },
      adapter: () => {
        started.resolve();
        return reply.promise;
      },
    });
    const expired = [];
    const request = createTracksClient(
      api,
      user,
      (key) => key,
      () => expired.push(user),
      () => user,
    );
    const controller = new AbortController();
    const pending = request('/submit', controller.signal, {
      session_id: 18,
      ...solution,
    });
    await started.promise;
    if (action === 'switch') user = 32;
    if (action === 'abort') controller.abort();
    reply.reject(
      new axios.AxiosError('expired', null, null, null, { status: 401 }),
    );
    const result = await pending;
    expect(expired).toEqual(action === 'current' ? [31] : []);
    expect(action === 'current' ? result.auth : result.network).toBe(true);
  }
});

test('unconfirmed settlement responses keep the original solution available to retry', async () => {
  const api = axios.create({
    headers: { 'New-API-User': 31 },
    adapter: async (config) => {
      const status = Number(config.url.split('/').at(-1));
      if (status === 200) return { data: { success: 'true', data: {} } };
      throw new axios.AxiosError('error', null, null, null, {
        status,
        data: { message: 'rejected' },
      });
    },
  });
  const request = createTracksClient(
    api,
    31,
    (key) => key,
    null,
    () => 31,
  );
  const { signal } = new AbortController();
  for (const status of [200, 503]) {
    expect(await request('/' + status, signal, solution)).toMatchObject({
      network: true,
    });
  }
  expect(await request('/429', signal, solution)).toMatchObject({
    limited: true,
  });
  expect(await request('/400', signal, solution)).toEqual({
    error: 'rejected',
  });
});

test('cross-tab account snapshots stay stable when the saved user is malformed', () => {
  let user = '{"id":31}';
  const storage = () => ({ getItem: (key) => (key === 'user' ? user : null) });
  expect(storedUserId(storage)).toBe(31);
  for (user of [
    '{"id":{}}',
    '{"id":[31]}',
    '{"id":"31"}',
    '{"id":0}',
    '{',
    null,
  ]) {
    const first = storedUserId(storage);
    expect(first).toBeNull();
    expect(storedUserId(storage)).toBe(first);
  }
  user = '{"id":32}';
  expect(storedUserId(storage)).toBe(32);
});

test('the first account mismatch retires the board and preserves the pending answer', async () => {
  for (const reason of [
    'storage',
    'same-tab',
    'blocked frame',
    'late 401',
    'late receipt',
    'bad account',
  ]) {
    let user = '{"id":31}';
    const read = () => storedUserId(() => ({ getItem: () => user }));
    const events = new EventTarget();
    const frame = new EventTarget();
    let attached = false;
    events.document = {
      createElement: () => ({
        contentWindow: reason === 'blocked frame' ? null : frame,
        remove: () => {
          attached = false;
        },
      }),
      body: {
        append: () => {
          attached = true;
        },
      },
    };
    let getUserId;
    function Page() {
      const account = useTracksAccount(read, events);
      getUserId = account.getUserId;
      return account.owner === 31 ? <svg role='application' /> : null;
    }
    let tree;
    act(() => {
      tree = create(<Page />);
    });
    expect(tree.toJSON()).not.toBeNull();
    const h = storageHarness({ getUserId });
    const payload = { session_id: 18, ...solution };
    const resolve = h.hook().beginReplay(payload, false);
    const key = 'game-replay:v1:31:tracks:18';
    const saved = h.disk.get(key);
    expect(JSON.parse(saved).payload).toEqual(payload);
    let logouts = 0;
    const response = Promise.withResolvers();
    const request = createTracksClient(
      { defaults: { transformRequest: [] }, request: () => response.promise },
      31,
      (key) => key,
      () => {
        logouts++;
      },
      getUserId,
    );
    const pending = request('/submit', new AbortController().signal, payload);
    user = reason === 'bad account' ? '{"id":{}}' : '{"id":32}';
    if (reason === 'storage' || reason === 'same-tab') {
      const target = reason === 'storage' ? events : frame;
      act(() => {
        target.dispatchEvent(
          Object.assign(new Event('storage'), { key: 'user' }),
        );
      });
      expect(tree.toJSON()).toBeNull();
    } else if (reason === 'blocked frame') {
      act(() => {
        events.dispatchEvent(new Event('keydown'));
      });
      expect(tree.toJSON()).toBeNull();
    }
    await act(async () => {
      if (reason === 'late receipt')
        response.resolve({ data: { success: true, data: { session_id: 18 } } });
      else response.reject({ response: { status: 401 } });
      expect(await pending).toMatchObject({ network: true });
    });
    expect(tree.toJSON()).toBeNull();
    expect(logouts).toBe(0);
    expect(resolve({ clearDraft: true })).toBeFalsy();
    expect(h.disk.get(key)).toBe(saved);
    expect(h.disk.has('game-replay:v1:32:tracks:18')).toBe(false);
    h.close();
    act(() => tree.unmount());
    expect(attached).toBe(false);
  }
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
  h.disk.set('tracks:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('tracks:v1:31')).toBe(false);
  expect(h.disk.get('tracks:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:tracks:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('tracks:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:tracks:';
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
  const key = 'game-replay:v1:31:tracks:18';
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
  const key = 'game-replay:v1:31:tracks:18';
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
      game: 'tracks',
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

test('same-tab account changes retire queued writes even without a storage event', async () => {
  let user = 31;
  const queue = [];
  const h = storageHarness({
    getUserId: () => user,
    locks: {
      request: (_, run) =>
        new Promise((resolve) => queue.push(() => resolve(run()))),
    },
  });
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  const replay = h.hook().beginReplay({ session_id: 18, ...solution }, false);
  user = 32;
  await act(async () => {
    for (const run of queue) run();
  });
  expect(await replay).toBeNull();
  expect(h.disk.size).toBe(0);
  expect(h.hook().unchanged()).toBe(false);
  h.close();
});
