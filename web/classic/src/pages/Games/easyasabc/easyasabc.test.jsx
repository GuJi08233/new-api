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
import golden from '../../../../../../pkg/easyasabc/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { EasyAsABCIcon } from '../common/GameIcons';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  accountId,
  analyze,
  CROSS,
  submission,
  blank,
  generate,
  parseDraft,
  validInfo,
  validPuzzle,
  validMarks,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import EasyAsABCGame from './EasyAsABCGame';
import { usePuzzleStorage } from '../common/usePuzzleStorage';

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
const empty = blank(5);
const solved = easy.solution.map((row) => row.map((v) => v || CROSS));
const receipt = {
  session_id: 17,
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

test('EasyAsABC is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.easyasabc).toBeDefined();
  expect(GAME_ICONS.easyasabc).toBe(EasyAsABCIcon);
  expect(GAME_ORDER.filter((key) => key === 'easyasabc')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('easyasabc')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).easyasabc).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.easyasabc.name',
  });
});

test('boundary seeds match Go and invalid inputs are rejected', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, '1', 1.5, 4]) expect(generate(level, 0)).toBeNull();
});

for (const [i, size] of [5, 6, 7].entries()) {
  test(
    size +
      '×' +
      size +
      ' generates 2048 balanced boards and matches the Go digest',
    () => {
      const hash = createHash('sha256');
      const seeds = Array.from(
        { length: 2048 },
        (_, j) => Math.imul(j, 0x9e3779b9) >>> 0,
      );
      // Measure the entire batch in CPU microseconds, excluding time spent
      // waiting for other processes on a shared runner and the rule assertions.
      const before = process.cpuUsage();
      const boards = seeds.map((seed) => generate(i + 1, seed));
      const { user, system } = process.cpuUsage(before);
      expect((user + system) / seeds.length).toBeLessThan(1000);
      const publicBoards = new Set();
      for (const [j, { puzzle, solution }] of boards.entries()) {
        const seed = seeds[j];
        publicBoards.add(JSON.stringify(puzzle));
        expect(puzzle.size).toBe(size);
        expect(validPuzzle(puzzle)).toBe(true);
        expect(verify(puzzle, solution)).toBe(true);
        expect(validReplay({ session_id: 17, grid: solution })).toBe(true);
        const sides = [puzzle.top, puzzle.bottom, puzzle.left, puzzle.right];
        const counts = sides.map((side) => side.filter(Boolean).length);
        expect(Math.min(...counts)).toBeGreaterThan(0);
        expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(
          1,
        );
        const fraction = counts.reduce((a, b) => a + b) / (size * 4);
        expect(fraction).toBeGreaterThanOrEqual(0.65);
        expect(fraction).toBeLessThanOrEqual(0.8);
        for (let k = 0; k < size; k++) {
          const row = solution[k],
            col = solution.map((line) => line[k]);
          for (const [line, near, far] of [
            [row, puzzle.left[k], puzzle.right[k]],
            [col, puzzle.top[k], puzzle.bottom[k]],
          ]) {
            expect(near || far).toBeTruthy();
            const letters = line.filter(Boolean);
            expect(near || letters[0]).toBe(letters[0]);
            expect(far || letters.at(-1)).toBe(letters.at(-1));
            expect(letters.sort().join('')).toBe('12345'.slice(0, size - 2));
          }
        }
        hash.update(JSON.stringify({ seed, puzzle, solution }));
      }
      expect(publicBoards.size).toBe(seeds.length);
      expect(hash.digest('hex')).toBe(golden.sha256[i]);
    },
  );
}

test('multiple legal completions skip both blanks and respect all four sides and givens', () => {
  const p = {
    ...session,
    top: [1, 2, 3, 1, 1],
    bottom: [3, 1, 0, 0, 3],
    left: [1, 2, 3, 1, 1],
    right: [3, 1, 2, 3, 3],
  };
  const a = [
    [1, 2, 3, 0, 0],
    [2, 3, 0, 0, 1],
    [3, 0, 0, 1, 2],
    [0, 0, 1, 2, 3],
    [0, 1, 2, 3, 0],
  ];
  const b = [...a.slice(0, 3), a[4], a[3]];
  for (const grid of [a, b]) {
    expect(verify(p, grid)).toBe(true);
    for (const side of ['top', 'bottom', 'left', 'right']) {
      const bad = structuredClone(p);
      bad[side][0] = 2;
      expect(verify(bad, grid)).toBe(false);
      bad[side][0] = 4;
      expect(validPuzzle(bad)).toBe(false);
      expect(validPuzzle({ ...p, [side]: Array(5) })).toBe(false);
    }
  }
  const givens = blank(5);
  givens[3][2] = 1;
  expect(verify({ ...p, givens }, a)).toBe(true);
  expect(verify({ ...p, givens }, b)).toBe(false);
  givens[1][2] = 1;
  expect(validPuzzle({ ...p, givens })).toBe(false);
  expect(validPuzzle({ ...p, givens: null })).toBe(false);
});

test('row and column rules still apply when every sight clue is hidden', () => {
  const side = Array(5).fill(0);
  const puzzle = {
    ...session,
    top: side,
    bottom: side,
    left: side,
    right: side,
  };
  const grid = easy.solution;
  expect(verify(puzzle, grid)).toBe(true);
  for (const bad of [
    [side, ...grid.slice(1)],
    grid.map((row) => [0, ...row.slice(1)]),
    [grid[1], ...grid.slice(1)],
    grid.map((row) => [row[1], ...row.slice(1)]),
  ]) {
    expect(verify(puzzle, bad)).toBe(false);
    expect(validReplay({ ...answer, grid: bad })).toBe(false);
  }
});

test('sight lines wait for undecided cells and ignore confirmed crosses', () => {
  const marks = blank(5);
  marks[0][2] = 3;
  expect(analyze(session, marks).edges.left[0]).toBe('pending');
  marks[0][0] = marks[0][1] = CROSS;
  const wrong = analyze(session, marks);
  expect(wrong.edges.left[0]).toBe('conflict');
  expect(wrong.conflicts.has(2)).toBe(true);
  marks[0][2] = 2;
  expect(analyze(session, marks).edges.left[0]).toBe('satisfied');
  marks[1][2] = 2;
  expect(analyze(session, marks).conflicts).toEqual(new Set([2, 7]));
  marks[1][0] = marks[2][0] = CROSS;
  expect(analyze(session, marks).overflow).toBe(true);
  expect(analyze(session, marks).conflicts).toContain(10);
  expect(analyze(session, easy.solution).solved).toBe(false);
  expect(analyze(session, solved).solved).toBe(true);
  expect(submission(solved)).toEqual(answer.grid);
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'easyasabc',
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

test('contract rejects sparse, malformed or incomplete records and mismatched receipts', () => {
  expect(validSession(session)).toBe(true);
  const one = blank(6);
  one[0][0] = one[0][1] = 1;
  expect(validReplay({ ...answer, grid: one })).toBe(false);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, size: 7 })).toBe(false);
  expect(validSession({ ...session, top: Array(6) })).toBe(false);
  expect(validReplay(answer)).toBe(true);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { detail: {} },
    { session_id: 18 },
    { score: 2 },
    { progress: {} },
    { progress: { ...receipt.progress, plays_today: 0.5 } },
    { reward: -1 },
    { balance: NaN },
    { rule: null },
    { rule: { ...receipt.rule, tiers: [] } },
    { rule: { ...receipt.rule, tiers: Array(1) } },
    { rule: { ...receipt.rule, extra: true } },
    { progress: { ...receipt.progress, detail: {} } },
    { best_score: 0 },
    { limited_by: 'corrupt' },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
  }
  for (const bad of [null, '/', -2, -0, 1.5, 4, false, undefined]) {
    const grid = structuredClone(easy.solution);
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const grid of [
    null,
    blank(6),
    Array(5),
    [[], ...blank(5).slice(1)],
    blank(5),
  ]) {
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [
    null,
    blank(4),
    Array(5),
    [[], ...empty.slice(1)],
    { grid: empty },
  ])
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  expect(parseDraft({ session_id: 17, marks: empty }).marks).toEqual(empty);
});

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.easyasabc.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree, focus;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <EasyAsABCGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          focus() {
            focus = props['aria-label'];
          },
        }),
      },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'easyasabc-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.easyasabc.' + key) ||
          b.props['aria-label'] === 'games.easyasabc.' + key,
      );
  return {
    tree,
    cells,
    button,
    focused: () => focus,
    press: (key) =>
      act(async () => {
        focus = key;
        await button(key).props.onClick();
      }),
    tap: (i) =>
      act(() =>
        cells()[i].props.onClick({
          preventDefault() {},
        }),
      ),
    key: (key, options = {}) =>
      act(() =>
        cells()
          .find((c) => c.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('keyboard, soft pad and history preserve undecided cells and confirmed blanks', async () => {
  let latest;
  const g = renderGame({
    onProgress: (id, marks) => {
      expect(id).toBe(17);
      latest = marks;
    },
  });
  await g.press('start');
  expect(g.cells()).toHaveLength(25);
  expect(g.button('finish').props.disabled).toBe(true);
  g.key('D');
  g.key('a', { ctrlKey: true });
  g.key('a', { nativeEvent: { isComposing: true } });
  expect(latest).toEqual(empty);
  g.key('b');
  g.key('ArrowRight');
  g.key('X');
  g.key('ArrowDown');
  g.key(' ');
  expect(latest[0]).toEqual([2, CROSS, 0, 0, 0]);
  expect(latest[1][1]).toBe(CROSS);
  g.key('Backspace');
  expect(latest[1][1]).toBe(0);
  g.key('3');
  await g.press('undo');
  expect(g.focused()).toStartWith('2,2 ');
  expect(latest[1][1]).toBe(0);
  await g.press('redo');
  expect(g.focused()).toStartWith('2,2 ');
  expect(latest[1][1]).toBe(3);
  g.key('ArrowUp');
  g.key('ArrowLeft');
  await g.press('cross');
  expect(g.focused()).toStartWith('1,1 ');
  expect(latest[0][0]).toBe(CROSS);
  await g.press('clear');
  const pad = g.tree.root.findByProps({ className: 'easyasabc-pad' });
  expect(pad.findAllByType('button')).toHaveLength(5);
  act(() => pad.findAllByType('button')[0].props.onClick());
  expect(latest[0][0]).toBe(1);
  const before = latest;
  await g.press('reset');
  expect(g.focused()).toStartWith('1,1 ');
  expect(latest).toEqual(empty);
  await g.press('undo');
  expect(latest).toEqual(before);
  g.close();
});

test('four clue badges respond to sight lines and cells flag duplicates and excess crosses', async () => {
  const g = renderGame();
  await g.press('start');
  const badges = () =>
    g.tree.root.findAllByProps({ className: 'easyasabc-clue' });
  const badge = (side) =>
    badges().find((b) => b.props['data-side'] === side).props['data-status'];
  expect(badges()).toHaveLength(16);
  for (const side of ['top', 'bottom', 'left', 'right'])
    expect(badge(side)).toBe('pending');
  g.key('A');
  expect(badge('top')).toBe('conflict');
  expect(badge('left')).toBe('conflict');
  expect(g.cells()[0].props['aria-invalid']).toBe(true);
  g.key('2');
  expect(badge('top')).toBe('satisfied');
  g.tap(1);
  g.key('2');
  expect(g.cells()[0].props['aria-invalid']).toBe(true);
  for (const i of [1, 2, 3]) {
    g.tap(i);
    g.key('x');
  }
  for (const i of [1, 2, 3])
    expect(g.cells()[i].props['aria-invalid']).toBe(true);
  expect(g.cells()[0].props['aria-invalid']).toBe(false);
  g.tap(20);
  g.key('C');
  expect(badge('bottom')).toBe('satisfied');
  g.tap(4);
  g.key('A');
  expect(badge('right')).toBe('satisfied');
  g.close();
});

test('a fixed letter survives a corrupt draft, edits and resets on the master board', async () => {
  const { puzzle, solution } = generate(3, 42);
  const givens = blank(7);
  givens[0][0] = solution[0][0] || 1;
  const board = { ...puzzle, givens, session_id: 17 };
  expect(validMarks(board, blank(7))).toBe(false);
  let saved;
  const g = renderGame({
    onResume: async () => ({ data: board, marks: blank(7) }),
    onProgress: (_, m) => {
      saved = m;
    },
  });
  await g.press('resume');
  g.key('X');
  expect(saved).toEqual(givens);
  g.key('ArrowRight');
  g.key('E');
  expect(saved[0][1]).toBe(5);
  await g.press('reset');
  expect(saved).toEqual(givens);
  g.close();
});

test('replacing an existing board requires confirmation', async () => {
  let calls = 0;
  const g = renderGame({
    onResume: async () => ({ data: session }),
    onStart: async () => {
      calls++;
      return { data: session };
    },
  });
  await g.press('start');
  expect(calls).toBe(0);
  await g.press('cancel');
  await g.press('start');
  await g.press('confirm');
  expect(calls).toBe(1);
  g.close();
});

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = solved;
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onFinish: (payload) => {
      expect(payload).toEqual(answer);
      calls++;
      return calls === 1 ? deferred.promise : { data: receipt };
    },
  });
  await g.press('resume');
  await g.press('reset');
  await g.press('undo');
  const submit = g.button('finish').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(calls).toBe(1);
  expect(g.button('leave').props.disabled).toBe(true);
  await act(async () => {
    deferred.resolve({ network: true, error: 'offline' });
  });
  g.tap(2);
  expect(g.cells()[2].props['data-value']).toBe(solved[0][2]);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(2);
  expect(g.cells()[2].props['data-value']).toBe(solved[0][2]);
  g.close();
  const start = Promise.withResolvers();
  let starts = 0;
  const h = renderGame({
    onStart: () => {
      starts++;
      return start.promise;
    },
    onProgress: () => {
      throw Error('retired board');
    },
  });
  const begin = h.button('start').props.onClick;
  act(() => {
    begin();
    begin();
  });
  h.close();
  await act(async () => {
    start.resolve({ data: session });
  });
  expect(starts).toBe(1);
});

function storageFixture(initial, locks, getUserId) {
  const disk = new Map();
  if (initial !== undefined) disk.set('easyasabc:v1:31', initial);
  const events = new EventTarget();
  const storage = {
    get length() {
      return disk.size;
    },
    getItem: (key) => disk.get(key) ?? null,
    key: (i) => [...disk.keys()][i],
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
  let hook, tree;
  const config = {
    events,
    locks,
    getUserId,
    storage: () => storage,
    read: (key, max) => readGameStorage(key, max, () => storage),
    write: (key, value) => {
      try {
        storage.setItem(key, JSON.stringify(value));
        return { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function Draft({ id }) {
    hook = usePuzzleStorage(id, 'easyasabc', parseDraft, validReplay, config);
    return null;
  }
  act(() => {
    tree = create(<Draft id={31} />);
  });
  return {
    disk,
    storage,
    hook: () => hook,
    sync: (key) =>
      act(() => {
        events.dispatchEvent(Object.assign(new Event('storage'), { key }));
      }),
    switchAccount: () => act(() => tree.update(<Draft id={32} />)),
    close: () => act(() => tree.unmount()),
  };
}

test('oversized and corrupt drafts are replaceable and never become submissions', () => {
  for (const initial of [
    '{',
    JSON.stringify({ session_id: 17, marks: empty }).replace('[[0', '[[-0'),
    JSON.stringify({ session_id: 17, marks: empty }).replace(
      '{',
      '{\"session_id\":17,',
    ),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blank(8) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, empty));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(empty);
    expect(h.hook().beginReplay({ session_id: 17, grid: blank(6) })).toBeNull();
    h.close();
  }
});

test('re-reading a corrupt account gives a stable signed-out snapshot', () => {
  for (const id of [{}, [31], '31', null, 0, -1, 1.5, 2 ** 53]) {
    const raw = JSON.stringify({ id });
    const snapshot = accountId(JSON.parse(raw));
    expect(snapshot).toBeNull();
    expect(accountId(JSON.parse(raw))).toBe(snapshot);
  }
  expect(accountId(null)).toBeNull();
  expect(accountId({ id: 31 })).toBe(31);
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'easyasabc:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, empty));
  const next = JSON.stringify({ session_id: 17, marks: solved });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, empty);
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)).toEqual(solved);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, solved));
  queued.switchAccount();
  await act(async () => {
    lock.resolve();
  });
  expect(queued.disk.get(key)).toBe(next);
  expect(queued.hook().open(17)).toBeNull();
  expect(stale.beginReplay(answer)).toBeNull();
  queued.close();
});

test('only matching bounded pending replays survive reload and another tab cannot lose its replacement', () => {
  const key = 'game-replay:v1:31:easyasabc:17';
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const saved = h.disk.get(key);
  expect(listUserPendingReplays(() => h.storage, 32).value).toHaveLength(0);
  expect(listUserPendingReplays(() => h.storage, 31).value).toHaveLength(1);
  const replacement = JSON.stringify({
    ...JSON.parse(saved),
    startedAt: JSON.parse(saved).startedAt - 1,
    expiresAt: JSON.parse(saved).expiresAt - 1,
  });
  h.disk.set(key, replacement);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(h.disk.get(key)).toBe(replacement);
  h.disk.set(key, ' '.repeat(4096) + saved);
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(0);
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('a stale pending recovery cannot consume a replaced record or draft after waiting for a lock', async () => {
  const key = 'game-replay:v1:31:easyasabc:17';
  const lock = Promise.withResolvers();
  let wait = false;
  const h = storageFixture(undefined, {
    request: (_, commit) =>
      wait ? lock.promise.then(commit) : Promise.resolve(commit()),
  });
  await act(async () => {
    await h.hook().beginReplay(answer);
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  wait = true;
  const recover = h.hook().beginReplay(answer, true);
  const record = JSON.parse(h.disk.get(key));
  const newer = JSON.stringify({
    ...record,
    startedAt: record.startedAt - 1,
    expiresAt: record.expiresAt - 1,
  });
  h.disk.set(key, newer);
  await act(async () => {
    lock.resolve();
    expect(await recover).toBeNull();
  });
  expect(h.disk.get(key)).toBe(newer);
  h.close();
});

test('a malformed receipt keeps the submitted marks locked until the matching retry', async () => {
  let calls = 0;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async (payload, retry) => {
      expect(payload).toEqual(answer);
      expect(retry).toBe(calls > 0);
      return { data: calls++ ? receipt : { ...receipt, session_id: 18 } };
    },
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(true);
  g.tap(4);
  await g.press('retry');
  expect(g.button('again')).toBeDefined();
  g.close();
});

test('a full storage quota keeps a retry in memory without erasing another tab’s draft', async () => {
  const h = storageFixture();
  h.storage.setItem = () => {
    throw new Error('quota exceeded');
  };
  const store = h.hook();
  store.open(17);
  await act(async () => {
    store.save(17, solved);
    await store.beginReplay(answer, false);
    store.leave();
  });
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(17)).toEqual(solved);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
  const resolve = h.hook().beginReplay(answer, true);
  const other = JSON.stringify({ session_id: 18, marks: empty });
  h.disk.set('easyasabc:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('easyasabc:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:easyasabc:17';
  const before = h.disk.get(key);
  expect(before).toBeDefined();
  h.close();
  expect(await resolve({ clearDraft: true })).toBeNull();
  expect(h.disk.get(key)).toBe(before);
});

test('a rejected early answer stays editable but an expired round returns to the menu', async () => {
  let leaves = 0;
  let expired = false;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: solved }),
    onLeave: () => leaves++,
    onFinish: async () => ({ error: 'rejected', expired }),
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(false);
  expect(leaves).toBe(0);
  expired = true;
  await g.press('finish');
  expect(leaves).toBe(1);
  expect(g.cells()).toHaveLength(0);
  g.close();
});

test('the lobby and the retry queue reject oversized records and invalid save times', () => {
  const h = storageFixture();
  const storage = () => h.storage;
  let now = 5000;
  const store = createReplayStore(storage, 31, 'easyasabc', () => now);
  const key = 'game-replay:v1:31:easyasabc:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:easyasabc:17';
  h.disk.set(foreign, 'other account');
  for (const savedAt of [null, 4899, 5001, 4999.5, '5000', { valueOf: null }]) {
    h.disk.set(key, JSON.stringify({ ...record, savedAt }));
    expect(store.list().value).toEqual([]);
    h.disk.set(key, JSON.stringify({ ...record, savedAt }));
    expect(listUserPendingReplays(storage, 31, () => now).value).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  for (const raw of [
    '['.repeat(100000),
    JSON.stringify(record).replace('{', '{"savedAt":4999,'),
    JSON.stringify(record).replace(/\[\[\d/, '[[-0'),
  ]) {
    h.disk.set(key, raw);
    expect(readGameStorage(key, 200000, storage).ok).toBe(false);
    expect(store.list().value).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  expect(store.save({ ...answer, grid: blank(50) }, 4900, true).ok).toBe(false);
  expect(store.save(answer, 5001, true).ok).toBe(false);
  expect(store.list().value).toEqual([]);
  expect(store.save(answer, 4900).ok).toBe(true);
  now = 4900 + REPLAY_TTL_MS;
  expect(store.list().value).toEqual([]);
  expect(h.disk.get(foreign)).toBe('other account');
  h.close();
});

test('neither a fresh submit nor a memory-only retry can claim a concurrent copy on disk', () => {
  for (const quota of [false, true]) {
    const h = storageFixture();
    h.hook().open(17);
    if (quota) {
      const write = h.storage.setItem;
      h.storage.setItem = () => {
        throw new Error('full');
      };
      act(() => {
        h.hook().beginReplay(answer, false);
      });
      h.storage.setItem = write;
    }
    const other = createReplayStore(() => h.storage, 31, 'easyasabc');
    const key = 'game-replay:v1:31:easyasabc:17';
    expect(other.save(answer, Date.now() - 1000).ok).toBe(true);
    const newer = h.disk.get(key);
    act(() => {
      expect(h.hook().beginReplay(answer, quota)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(newer);
    expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
    const recover = h.hook().beginReplay(answer, true);
    act(() => {
      expect(recover()).toBe(true);
    });
    expect(h.disk.has(key)).toBe(false);
    h.close();
  }
});

test('a deleted draft and a deleted retry cannot be recreated by a stale tab', () => {
  const key = 'easyasabc:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: empty }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, solved));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:easyasabc:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer marks or a replaced replay while waiting for a lock', async () => {
  const key = 'easyasabc:v1:31';
  const replay = 'game-replay:v1:31:easyasabc:17';
  for (const change of ['draft', 'replay', 'user', 'context', 'unmount']) {
    const lock = Promise.withResolvers();
    let user = 31;
    let wait = false;
    const h = storageFixture(
      JSON.stringify({ session_id: 17, marks: solved }),
      {
        request: (_, run) =>
          wait ? lock.promise.then(run) : Promise.resolve(run()),
      },
      () => user,
    );
    h.hook().open(17);
    const resolve = await h.hook().beginReplay(answer);
    wait = true;
    const pending = resolve({ clearDraft: true });
    if (change === 'draft')
      h.disk.set(key, JSON.stringify({ session_id: 17, marks: empty }));
    if (change === 'replay') {
      const newer = createReplayStore(() => h.storage, 31, 'easyasabc');
      expect(newer.save(answer, Date.now() - 1000).ok).toBe(true);
    }
    if (change === 'user') user = 32;
    if (change === 'context') h.switchAccount();
    if (change === 'unmount') h.close();
    const snapshot = new Map(h.disk);
    await act(async () => {
      lock.resolve();
      expect(await pending).toBeFalsy();
    });
    expect(h.disk).toEqual(snapshot);
    expect(h.disk.has(replay)).toBe(true);
    if (change !== 'unmount') h.close();
  }
});
