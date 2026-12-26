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
import vectors from '../../../../../../pkg/yajilin/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { YajilinIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import {
  analyze,
  emptyAnswer,
  generate,
  validPuzzle,
  validRewardView,
  verify,
} from './engine';
import { boardKey, parseDraft, restoreMarks, validReplay } from './draft';
import YajilinGame from './YajilinGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'exact Go puzzle and answer, level ' + puzzle.level + ' seed ' + seed,
    () => {
      expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
      expect(analyze(puzzle, solution)).toMatchObject({
        solved: true,
        closed: true,
        remaining: 0,
        conflicts: new Set(),
        satisfied: puzzle.clues.length,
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
        const blacks = solution.black.flat().filter(Boolean).length;
        expect(blacks).toBeGreaterThanOrEqual(n / 2);
        expect(n * n - blacks - puzzle.clues.length).toBeGreaterThanOrEqual(
          (2 * n * n) / 3,
        );
        let turns = 0;
        for (let r = 0; r < n; r++)
          for (let c = 0; c < n; c++) {
            if (
              (solution.h[r][c] || solution.h[r][c - 1]) &&
              (solution.v[r]?.[c] || solution.v[r - 1]?.[c])
            )
              turns++;
          }
        expect(turns).toBeGreaterThanOrEqual(2 * n);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(elapsed / 4096).toBeLessThan(1);
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  },
);

const session = { level: 1, size: 6, session_id: 18, clues: [] };
for (let i = 0; i < 35; i++) {
  const row = Math.floor(i / 6),
    col = i % 6;
  if (row < 4 && col < 4) continue;
  session.clues.push({
    row,
    col,
    dir: i === 30 ? 'E' : 'N',
    count: i === 30 ? 1 : 0,
  });
}
function cycles(...paths) {
  const answer = emptyAnswer(6);
  answer.black[5][5] = 1;
  for (const path of paths) {
    path.forEach((v, i) => {
      const w = path[(i + 1) % path.length],
        j = Math.min(v, w);
      answer[Math.abs(v - w) === 1 ? 'h' : 'v'][Math.floor(j / 6)][j % 6] = 1;
    });
  }
  return answer;
}
const path = [0, 1, 2, 3, 9, 8, 7, 13, 14, 15, 21, 20, 19, 18, 12, 6];
const solution = cycles(path);
const alternate = cycles(path.map((v) => (v % 6) * 6 + Math.floor(v / 6)));
const blank = { board: boardKey(session), ...emptyAnswer(6) };
const solved = { board: boardKey(session), ...solution };

test('different loops satisfy the same arrows, including an arrow behind four clues', () => {
  expect(alternate).not.toEqual(solution);
  expect(verify(session, solution)).toBe(true);
  expect(verify(session, alternate)).toBe(true);
  const wrong = structuredClone(session);
  wrong.clues.at(-5).count = 2;
  expect(verify(wrong, solution)).toBe(false);
  wrong.clues.at(-5).count = 0;
  expect(analyze(wrong, solution).conflicts.has(30)).toBe(true);
  expect(
    verify({ ...session, clues: session.clues.slice(0, -1) }, solution),
  ).toBe(false);
  expect(
    verify(
      {
        ...session,
        clues: [...session.clues, { row: 1, col: 1, dir: 'W', count: 0 }],
      },
      solution,
    ),
  ).toBe(false);
  for (const [r, c] of [
    [0, 4],
    [0, 1],
    [5, 4],
    [4, 5],
    [5, 5],
  ]) {
    const next = structuredClone(solution);
    next.black[r][c] ^= 1;
    expect(verify(session, next)).toBe(false);
  }
});

test('the same arrows can permit different shaded cells', () => {
  const puzzle = { level: 1, size: 6, clues: [] };
  for (let i = 0; i < 36; i++) {
    const row = Math.floor(i / 6),
      col = i % 6;
    if (row >= 3 || col >= 3)
      puzzle.clues.push({ row, col, dir: 'E', count: 0 });
  }
  const first = cycles([1, 2, 8, 14, 13, 12, 6, 7]);
  first.black[5][5] = 0;
  first.black[0][0] = 1;
  const second = cycles([0, 1, 2, 8, 7, 13, 12, 6]);
  second.black[5][5] = 0;
  second.black[2][2] = 1;
  expect(verify(puzzle, first)).toBe(true);
  expect(verify(puzzle, second)).toBe(true);
  // The last empty cell can still be shaded, unless a zero forbids it.
  second.black[2][2] = 0;
  expect(analyze(puzzle, second)).toMatchObject({
    solved: false,
    split: false,
  });
  puzzle.clues.find((c) => c.row === 2 && c.col === 3).dir = 'W';
  expect(analyze(puzzle, second).split).toBe(true);
});

test('partial paths, branches and isolated cycles have distinct feedback', () => {
  const a = emptyAnswer(6);
  a.h[0][0] = 1;
  expect(analyze(session, a)).toMatchObject({
    solved: false,
    split: false,
    conflicts: new Set(),
  });
  a.h[0][1] = a.v[0][1] = 1;
  expect(analyze(session, a)).toMatchObject({
    branch: true,
    conflicts: new Set([1]),
  });
  const loop = [0, 1, 2, 3, 9, 8, 7, 6];
  expect(analyze(session, cycles(loop)).split).toBe(true);
  const pair = analyze(session, cycles(loop, [12, 13, 14, 15, 21, 20, 19, 18]));
  expect(pair).toMatchObject({ remaining: 0, split: true, solved: false });
  expect(pair.conflicts.size).toBe(16);
  const crossing = structuredClone(solution);
  crossing.v[0][2] = crossing.v[1][2] = 1;
  expect(analyze(session, crossing).conflicts.has(8)).toBe(true);
});

test('reject malformed clues, seeds, nonbinary marks, mismatched drafts and replay extras', () => {
  for (const [l, s] of [
    [0, 1],
    [4, 1],
    ['1', 1],
    [1, '42'],
    [1, -1],
    [1, -0],
    [1, null],
    [1, 2 ** 32],
    [1, 1.5],
  ])
    expect(generate(l, s)).toBeNull();
  for (const bad of [
    null,
    [],
    [null],
    [{ row: 0, col: 0, dir: 'W', count: 1 }],
    [{ row: 6, col: 1, dir: 'S', count: 0 }],
    [{ row: 1, col: 1, dir: 'n', count: 0 }],
    [{ row: 1, col: 1, dir: 'E', count: -0 }],
    [...session.clues, session.clues[0]],
  ]) {
    expect(validPuzzle({ ...session, clues: bad })).toBe(false);
  }
  expect(restoreMarks(session, solved)).toEqual(solution);
  expect(restoreMarks(session, { ...solved, board: '00N0' })).toEqual(
    emptyAnswer(6),
  );
  const corrupt = structuredClone(solved);
  corrupt.black[0][4] = 1;
  expect(restoreMarks(session, corrupt)).toEqual(emptyAnswer(6));
  expect(
    parseDraft({ session_id: 18, marks: { ...solved, score: 3 } }),
  ).toBeNull();
  const payload = { session_id: 18, ...solution };
  expect(validReplay(payload)).toBe(true);
  for (const change of [
    { score: 3 },
    { seed: 0 },
    { session_id: 0 },
    { session_id: '18' },
    { black: null },
    { v: solution.h },
    { h: solution.v },
    { black: solution.black.slice(1) },
  ]) {
    expect(validReplay({ ...payload, ...change })).toBe(false);
  }
  for (const axis of ['black', 'h', 'v']) {
    for (const value of [null, -0, 2, -1, 0.1, true, '1', NaN, undefined]) {
      const bad = structuredClone(solution);
      bad[axis][0][0] = value;
      expect(verify(session, bad)).toBe(false);
      expect(validReplay({ session_id: 18, ...bad })).toBe(false);
      expect(
        parseDraft({ session_id: 18, marks: { ...bad, board: blank.board } }),
      ).toBeNull();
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
  expect(GAME_ORDER.filter((k) => k === 'yajilin')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'yajilin').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).yajilin).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.yajilin.name',
  });
  expect(getGameLevelNames((k) => k).yajilin).toEqual([
    'games.yajilin.easy',
    'games.yajilin.medium',
    'games.yajilin.hard',
  ]);
  expect(GAME_ICONS.yajilin).toBe(YajilinIcon);
  expect(GAME_PAGES.yajilin).toBeDefined();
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
        <YajilinGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.yajilin.' + key)),
    cell: (i) => tree.root.findByProps({ 'data-cell': i }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('tap, right click, X and WASD respect clues, highlight conflicts and support undo/redo', async () => {
  let saved;
  const game = mountGame({
    onStart: async () => ({
      data: { ...session, clues: [{ row: 0, col: 4, dir: 'W', count: 0 }] },
    }),
    onProgress: (_, marks) => {
      saved = marks;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const press = (i, key) =>
    act(() => game.cell(i).props.onKeyDown({ key, preventDefault() {} }));
  act(() => game.cell(4).props.onClick({ detail: 0 }));
  expect(saved).toEqual({ ...emptyAnswer(6), board: '04W0' });
  act(() => game.cell(0).props.onClick({ detail: 0 }));
  expect(game.cell(4).props['data-status']).toBe('conflict');
  act(() => game.cell(1).props.onContextMenu({ preventDefault() {} }));
  expect(game.cell(0).props['aria-invalid']).toBe(true);
  expect(game.cell(1).props['aria-invalid']).toBe(true);
  press(1, 'X');
  press(0, 'x');
  press(0, 'ArrowRight');
  expect(game.cell(1).props.tabIndex).toBe(0);
  press(1, 's');
  press(7, 'D');
  expect(saved.v[0][1]).toBe(1);
  expect(saved.h[1][1]).toBe(1);
  press(7, 'x');
  expect(saved.black[1][1]).toBe(0);
  press(3, 'd');
  expect(saved.h[0][3]).toBe(0);
  act(() => game.button('reset').props.onClick());
  expect(saved.v[0][1]).toBe(0);
  act(() => game.button('undo').props.onClick());
  expect(saved.v[0][1]).toBe(1);
  act(() => game.button('redo').props.onClick());
  expect(saved.v[0][1]).toBe(0);
  act(() => game.button('undo').props.onClick());
  press(6, 'd');
  expect(game.button('redo').props.disabled).toBe(true);
  expect(game.cell(7).props['aria-invalid']).toBe(true);
  game.unmount();
});

test('one drag fills skipped cells, turns, ignores other pointers and erases in one undo step', async () => {
  let saved;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onProgress: (_, marks) => {
      saved = marks;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const board = game.root.findByProps({ className: 'yajilin-board' });
  const pointer = (x, y, pointerId = 12) => ({
    button: 0,
    pointerId,
    clientX: x * 50 + 25,
    clientY: y * 50 + 25,
    currentTarget: {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 300,
      }),
      setPointerCapture(id) {
        expect(id).toBe(12);
      },
    },
  });
  const draw = () =>
    act(() => {
      board.props.onPointerDown(pointer(0, 0));
      board.props.onPointerMove(pointer(3, 0));
      board.props.onPointerMove(pointer(0, 0, 13));
      board.props.onPointerCancel(pointer(0, 0, 13));
      board.props.onPointerUp(pointer(3, 2));
    });
  draw();
  expect(saved.h[0]).toEqual([1, 1, 1, 0, 0]);
  expect(saved.v.map((row) => row[3])).toEqual([1, 1, 0, 0, 0]);
  draw();
  expect(saved).toEqual(blank);
  act(() => game.button('undo').props.onClick());
  expect(saved.h[0][2]).toBe(1);
  act(() => game.button('undo').props.onClick());
  expect(saved).toEqual(blank);
  act(() => {
    board.props.onPointerDown(pointer(3, 0));
    board.props.onPointerMove(pointer(5, 0));
    board.props.onLostPointerCapture(pointer(5, 0));
    board.props.onPointerUp(pointer(3, 3));
  });
  expect(saved).toEqual(blank);
  act(() => {
    board.props.onPointerDown(pointer(0, 0));
    board.props.onPointerUp(pointer(0, 0));
  });
  expect(saved.black[0][0]).toBe(1);
  game.unmount();
});

test('small screens keep editable cells reachable through paging, preview and keyboard navigation', async () => {
  const original = globalThis.ResizeObserver;
  let disconnected = false;
  let measure;
  globalThis.ResizeObserver = class {
    constructor(fn) {
      measure = fn;
    }
    observe() {}
    disconnect() {
      disconnected = true;
    }
  };
  const paper = { clientWidth: 222 };
  const game = mountGame(
    {
      onResume: async () => ({
        data: { session_id: 18, ...generate(3, 42).puzzle },
      }),
    },
    {
      createNodeMock: (node) =>
        node.props.className === 'yajilin-paper' ? paper : null,
    },
  );
  try {
    await act(async () => game.button('resume').props.onClick());
    const cells = () => game.root.findAllByProps({ className: 'yajilin-cell' });
    expect(cells()).toHaveLength(25);
    for (let i = 0; i < 9; i++)
      act(() =>
        game
          .cell(i)
          .props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }),
      );
    expect(game.cell(9).props.tabIndex).toBe(0);
    const pan = () =>
      act(() =>
        game.root
          .findByProps({ 'aria-label': 'games.yajilin.down' })
          .props.onClick(),
      );
    pan();
    pan();
    expect(game.cell(59).props.tabIndex).toBe(0);
    const free = cells().find((c) => c.props['data-kind'] === 'open');
    const selected = free.props['data-cell'];
    act(() => free.props.onClick({ detail: 0 }));
    expect(game.button('undo').props.disabled).toBe(false);
    act(() => game.button('overview').props.onClick());
    expect(game.button('undo').props.disabled).toBe(true);
    expect(game.button('reset').props.disabled).toBe(true);
    expect(cells()).toHaveLength(100);
    expect(cells().some((c) => c.type === 'button')).toBe(false);
    act(() => game.button('back').props.onClick());
    expect(game.cell(selected).props.tabIndex).toBe(0);
    paper.clientWidth = 480;
    act(() => measure());
    expect(cells()).toHaveLength(100);
    expect(game.cell(99).type).toBe('button');
  } finally {
    game.unmount();
    if (!original) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = original;
  }
  expect(disconnected).toBe(true);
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
  expect(game.cell(0).props.disabled).toBe(true);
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
  expect(game.cell(0).props.disabled).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, afterWrite } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('yajilin:v1:31', initial);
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
    hook = usePuzzleStorage(userId, 'yajilin', parseDraft, validReplay, config);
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
  const key = 'yajilin:v1:31';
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
  const key = 'yajilin:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() => old.save(18, { ...blank, ...alternate }));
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
  h.sync('yajilin:v1:10');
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
  const key = 'game-replay:v1:31:yajilin:24';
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
    JSON.stringify({ session_id: 18, marks: { ...blank, black: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('yajilin:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'yajilin:v1:31';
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
  const key = 'game-replay:v1:31:yajilin:18';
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
  h.disk.set('yajilin:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('yajilin:v1:31')).toBe(false);
  expect(h.disk.get('yajilin:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:yajilin:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('yajilin:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:yajilin:';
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
  const key = 'game-replay:v1:31:yajilin:18';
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
  const key = 'game-replay:v1:31:yajilin:18';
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
      game: 'yajilin',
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
