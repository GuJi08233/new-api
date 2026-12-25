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
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/dominosa/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { DominosaIcon } from '../common/GameIcons';
import { listUserPendingReplays, readGameStorage } from '../common/gameStorage';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import DominosaGame from './DominosaGame';
import {
  analyze,
  deck,
  edgeIndex,
  pairsFrom,
  validMarks,
  generate,
  parseDraft,
  validPuzzle,
  validSession,
  validReceipt,
  validReplay,
  verify,
} from './engine';
import { useDominosaStorage } from './useDominosaStorage';

const easy = { session_id: 17, ...golden.boards[0].puzzle };
const master = { session_id: 18, ...golden.boards[8].puzzle };
const solution = golden.boards[0].solution;
const blank = Array(40).fill(0);

function marksFor({ rows, cols }, pairs) {
  const marks = Array(2 * rows * cols).fill(0);
  for (const [r, c, y, x] of pairs)
    marks[edgeIndex(r * cols + c, y * cols + x, cols)] = 1;
  return marks;
}

for (const { seed, puzzle, solution: pairs } of golden.boards) {
  test(`level ${puzzle.level} with seed ${seed} matches the Go grid and tiling`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution: pairs });
    expect(verify(puzzle, pairs)).toBe(true);
    expect(puzzle.rows).toBe(puzzle.level + 3);
    expect(puzzle.cols).toBe(puzzle.level + 4);
    expect(puzzle.n).toBe(puzzle.level + 2);
    const marks = marksFor(puzzle, pairs);
    expect(validMarks(marks, puzzle)).toBe(true);
    expect(pairsFrom(marks, puzzle.cols)).toEqual(pairs);
    const { counts, conflicts, mates } = analyze(puzzle, pairs);
    expect(conflicts.size).toBe(0);
    for (const [i, j] of mates.entries()) expect(mates[j]).toBe(i);
    for (const [a, b] of deck(puzzle.n))
      expect(counts.get(a + '-' + b)).toBe(1);
    expect(validReplay({ session_id: 8, pairs })).toBe(true);
  });
}

test('unordered values permit another tiling, but flag every duplicate in a perfect cover', () => {
  const { puzzle, solution } = golden.boards[4];
  const alternate = structuredClone(solution);
  alternate.splice(4, 2, [1, 1, 1, 0], [2, 0, 2, 1]);
  expect(verify(puzzle, alternate.reverse())).toBe(true);
  const wrong = structuredClone(solution);
  wrong.splice(7, 2, [2, 2, 2, 3], [3, 2, 3, 3]);
  expect(verify(puzzle, wrong)).toBe(false);
  const { counts, conflicts } = analyze(puzzle, wrong);
  expect(counts.get('1-1')).toBe(2);
  expect(counts.get('3-4')).toBe(2);
  expect(conflicts).toEqual(new Set([2, 8, 7, 13, 14, 15, 20, 21]));
});

test('untrusted clues, drafts and replays cannot introduce private data, score or illegal edges', () => {
  for (const args of [
    [0, 1],
    [4, 0],
    [1, -1],
    [1, -0],
    [2, 2 ** 32],
    [1, 0.1],
    ['1', 42],
  ])
    expect(() => generate(...args)).toThrow();
  const replay = { session_id: 17, pairs: solution };
  const draft = { session_id: 17, marks: blank };
  expect(parseDraft(draft)).toEqual(draft);
  expect(validSession(easy)).toBe(true);
  for (const change of [
    { seed: 1 },
    { solution },
    { score: 3 },
    { detail: {} },
    { session_id: -1 },
    { session_id: 2 ** 53 },
    { session_id: '17' },
    { session_id: 1.2 },
  ]) {
    expect(validSession({ ...easy, ...change })).toBe(false);
    expect(parseDraft({ ...draft, ...change })).toBeNull();
    expect(validReplay({ ...replay, ...change })).toBe(false);
  }
  for (const change of [
    { grid: null },
    { grid: easy.grid.slice(1) },
    { rows: 5 },
    { cols: 6 },
    { n: 5 },
    { level: 2 },
  ]) {
    expect(validPuzzle({ ...easy, ...change })).toBe(false);
  }
  for (const value of [-1, -0, 4, 0.1, null, true, '0', 2]) {
    const grid = structuredClone(easy.grid);
    grid[0][0] = value;
    expect(validPuzzle({ ...easy, grid })).toBe(false);
  }
  for (const value of [null, -0, '1', 0.1, -2, 2, false, undefined]) {
    expect(
      parseDraft({ ...draft, marks: [value, ...blank.slice(1)] }),
    ).toBeNull();
  }
  for (const k of [8, 31]) {
    const invalid = blank.slice();
    invalid[k] = -1;
    expect(parseDraft({ ...draft, marks: invalid })).toBeNull();
  }
  expect(parseDraft({ ...draft, marks: [1, 1, ...blank.slice(2)] })).toBeNull();
  expect(parseDraft({ ...draft, marks: blank.slice(1) })).toBeNull();
  for (const edge of [
    null,
    [],
    [0, 0, 0],
    [0, 0, 0, 1, 0],
    [0, 0, 0, 0],
    [0, 0, 1, 1],
    [0, 0, 0, 2],
    [0, 4, 1, 0],
    [0, 4, 0, 5],
    [3, 4, 4, 4],
    solution[1],
    ...[null, '0', false, -1, -0, 0.1, undefined].map((v) => [v, 0, 0, 1]),
  ]) {
    const pairs = [edge, ...solution.slice(1)];
    expect(verify(easy, pairs)).toBe(false);
    expect(validReplay({ ...replay, pairs })).toBe(false);
  }
  expect(verify(easy, solution.slice(1))).toBe(false);
  expect(validReplay({ ...replay, pairs: solution.slice(1) })).toBe(false);
  expect(edgeIndex(4, 5, 5)).toBe(-1);
});

test('partial, mismatched and private receipts cannot consume a pending solution', () => {
  const payload = { session_id: 17, pairs: solution };
  const result = {
    session_id: 17,
    score: 1,
    reward: 0,
    balance: 0,
    best_score: 1,
    limited_by: '',
    free_daily_limit: 10,
    rule: {
      daily_rewards: 1,
      min_seconds_per_coin: 180,
      tiers: [{ score: 2, coins: 1 }],
    },
    progress: {
      plays_today: 1,
      rewards_today: 0,
      ip_rewards_today: 0,
      earned_today: 0,
      free_earned_today: 0,
      ip_free_earned_today: 0,
      seconds_today: 10,
      pending_reward: 0,
    },
  };
  expect(validReceipt(result, payload)).toBe(true);
  for (const change of [
    { session_id: 19 },
    { score: 2 },
    { reward: -1 },
    { balance: Infinity },
    { detail: {} },
    { progress: {} },
    { rule: { ...result.rule, tiers: 'invalid' } },
    { rule: { ...result.rule, tiers: [null] } },
  ])
    expect(validReceipt({ ...result, ...change }, payload)).toBe(false);
});

test('the lobby offers one lazy level-based puzzle with a distinct domino emblem', () => {
  expect(GAME_ORDER.filter((v) => v === 'dominosa')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('dominosa')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).dominosa).toMatchObject({
    name: 'games.dominosa.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).dominosa).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.dominosa.' + k),
  );
  expect(GAME_PAGES.dominosa.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.dominosa).toBe(DominosaIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <DominosaIcon />
        <DominosaIcon />
      </>,
    );
  });
  const ids = tree.root.findAllByType('linearGradient').map((g) => g.props.id);
  expect(ids.length).toBeGreaterThan(1);
  expect(new Set(ids).size).toBe(ids.length);
  act(() => tree.unmount());
});

function renderGame(props = {}, width = 496) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: {
          'games.dominosa.cell': '{{row}},{{col}} {{value}}',
          'games.dominosa.joined': 'paired {{row}},{{col}}',
        },
      },
    },
  });
  const focus = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <DominosaGame
          ready
          onStart={async (level) => ({ data: level === 3 ? master : easy })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          focus: () => focus.push(props['data-cell']),
        }),
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.dominosa.' + key) ||
        b.props['aria-label'] === 'games.dominosa.' + key,
    );
  const cells = () =>
    buttons().filter((b) => b.props['data-cell'] !== undefined);
  const cell = (i) => cells().find((b) => b.props['data-cell'] === i);
  return {
    button,
    cells,
    cell,
    focus,
    root: tree.root,
    tap: (i, event) => act(() => cell(i).props.onClick(event)),
    tile: (name) => tree.root.findByProps({ 'data-tile': name }).props,
    seam: (i, x, y, right = false) =>
      act(() => {
        const event = {
          clientX: 100 + x,
          clientY: 150 + y,
          preventDefault() {},
          currentTarget: {
            getBoundingClientRect: () => ({
              left: 100,
              top: 150,
              width: 50,
              height: 50,
            }),
          },
        };
        cell(i).props[right ? 'onContextMenu' : 'onClick'](event);
      }),
    press: async (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    key: (key, options = {}) =>
      act(() =>
        cells()
          .find((b) => b.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('seams, two taps, right-click marks, and the live matrix agree after undo and reset', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, marks) => {
      saved = marks;
    },
  });
  await g.press('start');
  expect(saved).toEqual(blank);
  expect(g.root.findAllByProps({ role: 'img' })).toHaveLength(10);
  g.seam(0, 49, 25);
  expect(g.tile('1-3')['data-count']).toBe(1);
  expect(g.cell(0).props['aria-label']).toContain('paired 1,2');
  g.seam(1, 1, 25);
  expect(g.tile('1-3')['data-count']).toBe(0);
  g.tap(0);
  g.tap(1);
  g.tap(0);
  g.tap(5);
  expect(saved[0]).toBe(1);
  expect(saved[1]).toBe(0);
  expect(g.root.findByProps({ role: 'alert' }).children).toContain(
    'games.dominosa.occupied',
  );
  act(() => {
    g.cell(12).props.onClick();
    g.cell(11).props.onClick();
  });
  expect(g.tile('1-3')['data-count']).toBe(2);
  expect(g.tile('1-3').className).toBe('dm-duplicate');
  for (const i of [0, 1, 11, 12])
    expect(g.cell(i).props['aria-invalid']).toBe(true);
  expect(g.button('finish')).toBeUndefined();
  await g.press('undo');
  expect(g.tile('1-3').className).toBe('dm-used');
  g.seam(0, 49, 25, true);
  expect(saved[0]).toBe(-1);
  expect(g.tile('1-3')['data-count']).toBe(0);
  await g.press('undo');
  expect(saved[0]).toBe(1);
  expect(g.cell(1).props['aria-invalid']).toBe(false);
  g.seam(2, 25, 49, true);
  expect(saved[5]).toBe(-1);
  expect(g.cell(2).props['aria-label']).toContain('games.dominosa.barDown');
  g.seam(7, 25, 1, true);
  expect(saved[5]).toBe(0);
  await g.press('pen');
  g.tap(7);
  g.tap(2);
  expect(saved[5]).toBe(-1);
  await g.press('reset');
  expect(saved).toEqual(blank);
  await g.press('undo');
  expect(saved[5]).toBe(-1);
  expect(saved[0]).toBe(1);
  g.close();
});

for (const [width, columns] of [
  [278, 6],
  [333, 7],
]) {
  test(`mobile field ${width}px keeps absolute coordinates and a single keyboard focus`, async () => {
    let saved;
    const g = renderGame(
      {
        onProgress: (_, marks) => {
          saved = marks;
        },
      },
      width,
    );
    await g.press('hard');
    await g.press('start');
    expect(g.cells()).toHaveLength(6 * columns);
    expect(g.root.findAllByProps({ role: 'img' })).toHaveLength(21);
    for (let i = 1; i <= 6; i++) {
      g.key('ArrowRight');
      expect(g.focus.at(-1)).toBe(i);
      expect(g.cell(i).props.tabIndex).toBe(0);
    }
    g.key(' ');
    g.key('ArrowDown');
    g.key('Enter');
    expect(saved[13]).toBe(1);
    expect(g.cell(13).props['aria-label']).toContain('2,7 4');
    expect(g.cell(13).props['aria-label']).toContain('paired 1,7');
    g.key('z', { ctrlKey: true });
    expect(saved[13]).toBe(0);
    g.key(' ');
    g.key('ArrowLeft');
    g.key('X');
    expect(saved[24]).toBe(-1);
    g.key(' ');
    g.key('Escape');
    expect(g.cell(12).props['data-selected']).toBe(false);
    if (columns < 7) {
      await g.press('left');
      expect(g.cell(13)).toBeUndefined();
      expect(g.focus.at(-1)).toBe(12);
      await g.press('right');
      expect(g.focus.at(-1)).toBe(12);
      expect(g.cell(0)).toBeUndefined();
      g.seam(13, 1, 25);
      expect(saved[24]).toBe(0);
      g.seam(13, 1, 25);
      expect(saved[24]).toBe(1);
    }
    expect(g.cells().filter((b) => b.props.tabIndex === 0)).toHaveLength(1);
    g.close();
  });
}

test('resume checks the session and drops stale marks of another size', async () => {
  let saved,
    starts = 0;
  const g = renderGame({
    onResume: async () => ({
      data: easy,
      marks: marksFor(master, golden.boards[8].solution),
    }),
    onStart: async () => {
      starts++;
      return { data: { ...easy, seed: 4 } };
    },
    onProgress: (_, marks) => {
      saved = marks;
    },
  });
  await g.press('start');
  expect(starts).toBe(0);
  await g.press('confirm');
  expect(starts).toBe(1);
  expect(g.cells()).toHaveLength(0);
  await g.press('resume');
  expect(saved).toEqual(blank);
  g.close();
});

test('only complete solutions are submitted and a retry sends the same edges without notes', async () => {
  const sent = [];
  let release;
  const marks = marksFor(easy, solution);
  marks[1] = -1;
  const g = renderGame({
    onResume: async () => ({ data: easy, marks }),
    onFinish: async (payload) => {
      sent.push(payload);
      if (sent.length === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return { data: { session_id: 17, score: 1, reward: 0 } };
    },
  });
  await g.press('resume');
  expect(sent).toHaveLength(0);
  const stale = g.button('finish').props.onClick;
  act(() => {
    g.cell(0).props.onClick();
    g.cell(1).props.onClick();
    stale();
  });
  expect(sent).toHaveLength(0);
  expect(g.button('finish')).toBeUndefined();
  await g.press('undo');
  const submit = g.button('finish').props.onClick;
  let request;
  act(() => {
    request = submit();
    submit();
  });
  expect(sent).toEqual([{ session_id: 17, pairs: solution }]);
  expect(g.cell(1).props.disabled).toBe(true);
  await act(async () => {
    release({ network: true, error: 'offline' });
    await request;
  });
  g.seam(0, 49, 25);
  expect(g.cell(0).props['aria-pressed']).toBe(true);
  await g.press('retry');
  expect(sent).toEqual([sent[0], sent[0]]);
  expect(g.button('again')).toBeDefined();
  await g.press('again');
  expect(g.button('start')).toBeDefined();
  g.close();
});

function storageHarness({ initial, locks } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('dominosa:v1:31', initial);
  const events = new EventTarget();
  let hook,
    tree,
    readable = true,
    fail = false;
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
  const config = {
    storage: () => storage,
    events,
    locks,
    read: (key) => {
      if (!readable) return { ok: false, value: null };
      return readGameStorage(key, () => storage);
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
    hook = useDominosaStorage(userId, config);
    return null;
  }
  act(() => {
    tree = create(<TestDraft />);
  });
  return {
    disk,
    storage,
    switchUser: (userId) =>
      act(() => tree.update(<TestDraft userId={userId} />)),
    hook: () => hook,
    blockReads: () => {
      readable = false;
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
  const key = 'dominosa:v1:31';
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  act(() => h.hook().leave());
  const next = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set(key, next);
  h.sync(key);
  expect(h.hook().revision).toBe(0);
  expect(h.hook().open(18)[0]).toBe(1);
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
  const key = 'dominosa:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set(key, other);
  act(() => old.save(18, [-1, ...blank.slice(1)]));
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().revision).toBe(1);
  expect(h.hook().open(18)[0]).toBe(1);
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
  h.sync('dominosa:v1:10');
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
  store.save({ session_id: 23, pairs: solution, score: 3 }, Date.now());
  store.save({ session_id: 24, pairs: solution }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:dominosa:24';
  h.disk.delete(key);
  h.sync(key);
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});

test('truncated and structurally invalid drafts recover using only the new board', () => {
  for (const initial of [
    '{"session_id":18,"marks":[',
    '{"session_id":1,"session_id":18,"marks":' + JSON.stringify(blank) + '}',
    ' '.repeat(1000000) + JSON.stringify({ session_id: 18, marks: blank }),
    JSON.stringify({ session_id: 18, marks: blank }).replace('[0,', '[-0,'),
    JSON.stringify({ session_id: 18, marks: [-2, ...blank.slice(1)] }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('dominosa:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'dominosa:v1:31';
  const locks = {
    request: async (name, callback) => {
      queue.push([name, callback]);
    },
  };
  const h = storageHarness({ locks });
  const latest = [1, ...blank.slice(1)];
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
  const key = 'game-replay:v1:31:dominosa:18';
  const first = { session_id: 18, pairs: solution };
  const second = { session_id: 18, pairs: golden.boards[1].solution };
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

test('the game and lobby ignore corrupt replay metadata without losing a valid neighbor', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:dominosa:';
  const valid = { session_id: 18, pairs: solution };
  h.hook().store.current.save(valid, Date.now());
  const original = JSON.parse(h.disk.get(prefix + 18));
  for (const [i, change] of [
    { savedAt: { toString: false } },
    { savedAt: '0' },
    { detail: true },
    { game: 'starbattle' },
    { userId: 32 },
    {
      startedAt: original.startedAt + 86400000,
      expiresAt: original.expiresAt + 86400000,
    },
  ].entries()) {
    const id = i + 20;
    h.disk.set(
      prefix + id,
      JSON.stringify({
        ...original,
        sessionId: id,
        payload: { ...valid, session_id: id },
        ...change,
      }),
    );
  }
  h.disk.set(prefix + 40, '['.repeat(50000) + ']'.repeat(50000));
  expect(listUserPendingReplays(() => h.storage, 31)).toEqual({
    ok: true,
    value: [original],
  });
  h.disk.set(prefix + 18, '{bad json');
  h.sync(prefix + 18);
  expect(h.hook().pending).toHaveLength(0);
  expect(h.disk.has(prefix + 18)).toBe(false);
  h.close();
});

test('equal timestamps, late storage events and account changes never reuse a stale replay', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:dominosa:18';
  const first = { session_id: 18, pairs: solution };
  const other = { session_id: 18, pairs: golden.boards[1].solution };
  const old = h.hook();
  const resolve = old.beginReplay(first, false);
  act(() => {
    old.refresh();
  });
  const replacement = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: other,
  });
  h.disk.set(key, replacement);
  h.sync(key);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([other]);
  act(() => {
    expect(resolve()).toBe(false);
  });
  h.switchUser(32);
  expect(h.hook().pending).toEqual([]);
  expect(old.beginReplay(first, false)).toBeNull();
  expect(h.disk.get(key)).toBe(replacement);
  h.hook().open(18);
  act(() => h.hook().save(18, blank));
  expect(h.disk.has('dominosa:v1:31')).toBe(false);
  expect(h.disk.has('dominosa:v1:32')).toBe(true);
  h.switchUser(31);
  h.disk.delete(key);
  act(() => {
    expect(h.hook().beginReplay(other, true)).toBeNull();
  });
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('a lock waiting for a receipt never removes a replacement or runs after unmount', async () => {
  const queue = [];
  const locks = {
    request: (key, commit) =>
      new Promise((done) => queue.push(() => done(commit()))),
  };
  const h = storageHarness({ locks });
  const key = 'game-replay:v1:31:dominosa:18';
  const payload = { session_id: 18, pairs: solution };
  const pending = h.hook().beginReplay(payload, false);
  expect(h.disk.has(key)).toBe(false);
  act(() => queue.shift()());
  const resolve = await pending;
  const receipt = resolve();
  const replacement = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    savedAt: 1,
  });
  h.disk.set(key, replacement);
  act(() => queue.shift()());
  expect(await receipt).toBe(false);
  expect(h.disk.get(key)).toBe(replacement);
  const queued = h.hook().beginReplay(payload, true);
  h.close();
  queue.shift()();
  expect(await queued).toBeNull();
  expect(h.disk.get(key)).toBe(replacement);
});

test('an unreadable replay key cannot be overwritten or removed by the active board', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:dominosa:18';
  const payload = { session_id: 18, pairs: solution };
  h.hook().store.current.save(
    { ...payload, pairs: golden.boards[1].solution },
    Date.now(),
  );
  const other = h.disk.get(key);
  h.blockReads();
  let resolve;
  act(() => {
    resolve = h.hook().beginReplay(payload, false);
  });
  expect(h.hook().warning).toBe(true);
  expect(h.disk.get(key)).toBe(other);
  act(() => {
    expect(resolve()).toBe(true);
  });
  expect(h.disk.get(key)).toBe(other);
  h.close();
});

test('a response after leaving a mounted game cannot open a board or clear a pending solution', async () => {
  let release;
  const g = renderGame({
    onStart: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  let starting;
  act(() => {
    starting = g.button('start').props.onClick();
  });
  g.close();
  await act(async () => {
    release({ data: easy });
    await starting;
  });
  expect(g.focus).toHaveLength(0);
  const h = storageHarness();
  const key = 'game-replay:v1:31:dominosa:18';
  const stale = h.hook();
  const resolve = stale.beginReplay({ session_id: 18, pairs: solution }, false);
  h.close();
  expect(resolve()).toBeFalsy();
  expect(h.disk.has(key)).toBe(true);
  expect(stale.open(18)).toBeNull();
  stale.save(18, blank);
  expect(h.disk.has('dominosa:v1:31')).toBe(false);
});
