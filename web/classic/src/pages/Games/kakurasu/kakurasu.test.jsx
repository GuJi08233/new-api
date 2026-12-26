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
import { createHash } from 'node:crypto';
import { expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/kakurasu/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { KakurasuIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
} from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import KakurasuGame from './KakurasuGame';
import {
  analyze,
  generate,
  initialMarks,
  parseDraft,
  restoreMarks,
  validPuzzle,
  validReceipt,
  validReplay,
  validRewardView,
  validSession,
  validState,
  verify,
} from './engine';

for (const { puzzle, seed, solution } of golden.boards) {
  test(`Go parity at level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const checked = analyze(
      puzzle,
      solution.flat().map((v) => v || 2),
    );
    expect(checked.solved).toBe(true);
    expect(checked.grid).toEqual(solution);
  });
}
for (const [i, n] of [5, 6, 7].entries()) {
  test(`${n}×${n} generates 2000 valid nondegenerate puzzles matching Go`, () => {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (let seed = 0; seed < 2000; seed++) {
      const start = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - start;
      expect(puzzle.size).toBe(n);
      const total = solution.flat().reduce((a, b) => a + b);
      expect(100 * total).toBeGreaterThanOrEqual(35 * n * n);
      expect(100 * total).toBeLessThanOrEqual(65 * n * n);
      for (let j = 0; j < n; j++) {
        const row = solution[j],
          col = solution.map((line) => line[j]);
        for (const line of [row, col]) {
          expect(line.includes(0)).toBe(true);
          expect(line.includes(1)).toBe(true);
        }
        const weighted = (sum, v, i) => sum + (i + 1) * v;
        expect(row.reduce(weighted, 0)).toBe(puzzle.rowTargets[j]);
        expect(col.reduce(weighted, 0)).toBe(puzzle.colTargets[j]);
      }
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify([seed, puzzle, solution]));
    }
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
    console.info(`${n}×${n}: ${(elapsed / 2).toFixed(2)} µs/board`);
    expect(elapsed / 2000).toBeLessThan(0.05);
  });
}
const { puzzle, solution } = generate(3, 3);
const master = { session_id: 18, ...puzzle };
const easy = { session_id: 17, ...golden.boards[0].puzzle };
const blank = initialMarks(master);
const alternate = structuredClone(solution);
// Both sets of weights balance, since 2+5=7 and 1+2=3.
for (const row of [1, 4, 6]) {
  for (const col of [0, 1, 2]) alternate[row][col] ^= 1;
}

test('weighted sums accept different solutions and reject one-axis matches', () => {
  expect(alternate.flat().filter(Boolean).length).not.toBe(
    solution.flat().filter(Boolean).length,
  );
  expect(verify(puzzle, solution)).toBe(true);
  expect(verify(puzzle, alternate)).toBe(true);
  const rowsOnly = structuredClone(solution);
  rowsOnly[1] = alternate[1];
  const colsOnly = structuredClone(solution);
  for (const r of [1, 4, 6]) colsOnly[r][0] ^= 1;
  expect(analyze(puzzle, rowsOnly.flat()).rows).toEqual(puzzle.rowTargets);
  expect(analyze(puzzle, colsOnly.flat()).cols).toEqual(puzzle.colTargets);
  for (const wrong of [rowsOnly, colsOnly]) {
    expect(verify(puzzle, wrong)).toBe(false);
    expect(analyze(puzzle, wrong.flat()).solved).toBe(false);
  }
});

test('reject invalid clues, levels, malformed answers, drafts and receipts', () => {
  for (const level of [0, 4, -1, '1', 1.5])
    expect(generate(level, 0)).toBeNull();
  for (const seed of [-1, -0, 2 ** 32, Infinity, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(validSession(master)).toBe(true);
  for (const bad of [
    { session_id: 0 },
    { size: 8 },
    { level: 1 },
    { rowTargets: [] },
    { colTargets: [null, ...master.colTargets.slice(1)] },
    { rowTargets: Array(7).fill(0), colTargets: Array(7).fill(0) },
    { rowTargets: Array(7).fill(28), colTargets: Array(7).fill(28) },
    { rowTargets: [master.rowTargets[0] + 1, ...master.rowTargets.slice(1)] },
    { solution },
    { detail: {} },
    { seed: 0 },
  ]) {
    expect(validSession({ ...master, ...bad })).toBe(false);
  }
  for (const v of [-1, -0, 0, 28, 2.5, true, NaN, Infinity, undefined, '3']) {
    const targets = [v, ...master.rowTargets.slice(1)];
    expect(
      validPuzzle({ ...master, rowTargets: targets, colTargets: targets }),
    ).toBe(false);
  }
  for (const grid of [
    [],
    null,
    solution.flat(),
    solution.slice(1),
    [solution[0].slice(1), ...solution.slice(1)],
    ...[-1, -0, 2, 0.5, true, null, '0', '.', undefined].map((v) => [
      [v, ...solution[0].slice(1)],
      ...solution.slice(1),
    ]),
  ]) {
    expect(verify(master, grid)).toBe(false);
    expect(validReplay({ session_id: 18, grid })).toBe(false);
  }
  const draft = { session_id: 18, marks: solution.flat() };
  expect(parseDraft(draft)).toEqual(draft);
  for (const marks of [
    null,
    new Array(49),
    blank.slice(1),
    [3, ...blank.slice(1)],
    [-0, ...blank.slice(1)],
  ])
    expect(parseDraft({ ...draft, marks })).toBeNull();
  expect(restoreMarks(easy, draft.marks)).toEqual(initialMarks(easy));
  expect(
    validReplay({
      session_id: 18,
      grid: solution.map((row) => row.map(() => 0)),
    }),
  ).toBe(false);
  for (const extra of [
    { session_id: 0 },
    { score: 3 },
    { solution },
    { reward: 1 },
    { seed: 21 },
  ]) {
    expect(validReplay({ session_id: 18, grid: solution, ...extra })).toBe(
      false,
    );
    expect(parseDraft({ ...draft, ...extra })).toBeNull();
  }
});

test('malformed clues and rewards cannot retire the submitted grid', () => {
  expect(validState({ session: null })).toBe(true);
  expect(validState({ session: master })).toBe(true);
  expect(validState({ session: master, seed: 0 })).toBe(false);
  expect(validState({ session: { ...master, solution } })).toBe(false);
  const payload = { session_id: 18, grid: alternate };
  const view = {
    balance: 5,
    best_score: 3,
    free_daily_limit: 10,
    progress: { earned_today: 1 },
    rule: {
      daily_rewards: 1,
      min_seconds_per_coin: 180,
      tiers: [{ score: 2, coins: 1 }],
    },
  };
  const data = { ...view, session_id: 18, reward: 1, score: 3, limited_by: '' };
  expect(validRewardView(view)).toBe(true);
  expect(validReceipt(data, payload)).toBe(true);
  for (const bad of [
    { session_id: 19 },
    { score: 2 },
    { best_score: 2 },
    { reward: -1 },
    { limited_by: null },
    { detail: {} },
    { progress: null },
    { rule: { ...view.rule, tiers: [null] } },
    { rule: { ...view.rule, tiers: [{ score: 4, coins: 1 }] } },
    { rule: { ...view.rule, tiers: [{ score: 2, coins: {} }] } },
  ]) {
    expect(validReceipt({ ...data, ...bad }, payload)).toBe(false);
  }
});

test('the lobby offers one lazy level-based puzzle with a dedicated weighted grid icon', () => {
  expect(GAME_ORDER.filter((v) => v === 'kakurasu')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('kakurasu')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).kakurasu).toMatchObject({
    name: 'games.kakurasu.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).kakurasu).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.kakurasu.' + k),
  );
  expect(GAME_PAGES.kakurasu.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.kakurasu).toBe(KakurasuIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <KakurasuIcon />
        <KakurasuIcon />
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
          'games.kakurasu.cell': '{{row}},{{col}} {{mark}}',
          'games.kakurasu.row': 'row {{line}} {{count}} of {{target}}',
        },
      },
    },
  });
  const focus = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <KakurasuGame
          ready
          onStart={async (level) => ({ data: level === 3 ? master : easy })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          getBoundingClientRect: () => ({ left: 0, top: 0, width }),
          focus: () => focus.push(props['data-cell']),
        }),
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.kakurasu.' + key) ||
        b.props['aria-label'] === 'games.kakurasu.' + key,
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
    tap: (i) => act(() => cell(i).props.onClick({ detail: 0 })),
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

test('tap cycle, right click, arrow navigation, notes, undo, redo and reset', async () => {
  const g = renderGame();
  await g.press('start');
  expect(g.cells()).toHaveLength(25);
  const mark = (i) => g.cell(i).props['data-mark'];
  for (const value of [1, 2, 0]) {
    g.tap(0);
    expect(mark(0)).toBe(value);
  }
  act(() => g.cell(6).props.onContextMenu({ preventDefault() {} }));
  expect(mark(6)).toBe(2);
  g.key('ArrowRight');
  g.key('ArrowDown');
  expect(g.focus.at(-1)).toBe(12);
  g.key(' ');
  expect(mark(12)).toBe(1);
  g.key('x');
  expect(mark(12)).toBe(2);
  g.key('0');
  expect(mark(12)).toBe(0);
  g.key('z', { ctrlKey: true });
  expect(mark(12)).toBe(2);
  await g.press('redo');
  expect(mark(12)).toBe(0);
  await g.press('undo');
  g.key('ArrowUp');
  g.key('ArrowLeft');
  expect(g.focus.at(-1)).toBe(6);
  g.key('x');
  expect(mark(6)).toBe(0);
  expect(g.button('redo').props.disabled).toBe(true);
  await g.press('dotMode');
  g.tap(21);
  expect(mark(21)).toBe(2);
  await g.press('reset');
  expect(g.cells().map((b) => b.props['data-mark'])).toEqual(
    initialMarks(easy),
  );
  await g.press('undo');
  expect(mark(21)).toBe(2);
  expect(mark(12)).toBe(2);
  g.close();
});

test('hover and focus light the matching weights and live badges on both axes', async () => {
  const g = renderGame();
  await g.press('start');
  const rail = (name) => g.root.findByProps({ className: 'kakurasu-' + name });
  const weights = (name) => rail(name).findAllByType('span');
  const active = (name) => rail(name).findAllByProps({ 'data-active': true });
  const targets = (name) =>
    rail(name + '-targets').findAllByProps({ role: 'img' });
  for (const axis of ['columns', 'rows']) {
    expect(weights(axis).map((v) => v.children[0])).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
  }
  act(() => g.cell(7).props.onFocus());
  expect(active('rows')[0].children).toEqual(['2']);
  expect(active('columns')[0].children).toEqual(['3']);
  act(() => g.cell(1).props.onPointerEnter());
  expect(active('columns')[0].children).toEqual(['2']);
  expect(active('rows')[0].children).toEqual(['1']);
  expect(active('row-targets')[0]).toBe(targets('row')[0]);
  expect(active('col-targets')[0]).toBe(targets('col')[1]);
  act(() => rail('board').props.onPointerLeave());
  expect(active('columns')[0].children).toEqual(['3']);
  g.tap(1);
  expect(targets('row')[0].props['data-state']).toBe('met');
  expect(targets('row')[0].props['aria-label']).toBe('row 1 2 of 2');
  expect(targets('col')[1].props['data-state']).toBe('open');
  expect(targets('col')[1].findByType('b').children[0]).toBe('1');
  g.tap(4);
  expect(targets('row')[0].props['data-state']).toBe('over');
  expect(targets('row')[0].props['aria-label']).toBe('row 1 7 of 2');
  g.tap(4);
  expect(targets('row')[0].props['data-state']).toBe('met');
  g.close();
});

test('fast drags interpolate, ignore other pointers, and undo in one step', async () => {
  const g = renderGame({}, 500);
  await g.press('start');
  const board = () => g.root.findByProps({ className: 'kakurasu-board' }).props;
  const line = () =>
    g
      .cells()
      .slice(0, 5)
      .map((b) => b.props['data-mark']);
  for (const next of [1, 2, 0]) {
    act(() =>
      g.cell(0).props.onPointerDown({
        button: 0,
        pointerId: 42,
        preventDefault() {},
        currentTarget: {},
      }),
    );
    act(() =>
      board().onPointerMove({ clientX: 250, clientY: 250, pointerId: 43 }),
    );
    act(() =>
      board().onPointerMove({ clientX: 450, clientY: 50, pointerId: 42 }),
    );
    act(() => board().onPointerUp({ pointerId: 42 }));
    expect(line()).toEqual(Array(5).fill(next));
    expect(g.cell(12).props['data-mark']).toBe(0);
    expect(g.focus.at(-1)).toBe(4);
    await g.press('undo');
    expect(line()).toEqual(Array(5).fill((next + 2) % 3));
    await g.press('redo');
    expect(line()).toEqual(Array(5).fill(next));
  }
  g.close();
});

test('a definitive early rejection leaves the board editable', async () => {
  let sent;
  const game = renderGame({
    onFinish: async (payload) => {
      sent = payload;
      return { error: 'too early' };
    },
  });
  await game.press('start');
  expect(game.button('finish')).toBeUndefined();
  const grid = golden.boards[0].solution;
  for (const [i, v] of grid.flat().entries()) if (v) game.tap(i);
  await game.press('finish');
  expect(sent).toEqual({ session_id: 17, grid });
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'too early',
  ]);
  await game.press('reset');
  expect(game.button('finish')).toBeUndefined();
  game.close();
});

test('late start and settlement callbacks retire on unmount', async () => {
  for (const starting of [true, false]) {
    let resolve,
      calls = 0;
    const pending = () => {
      calls++;
      return new Promise((done) => {
        resolve = done;
      });
    };
    const game = renderGame(
      starting
        ? { onStart: pending }
        : {
            onResume: async () => ({ data: master, marks: solution.flat() }),
            onFinish: pending,
            onLeave: () => {
              throw Error('retired callback');
            },
          },
    );
    if (!starting) await game.press('resume');
    let first;
    act(() => {
      const send = game.button(starting ? 'start' : 'finish').props.onClick;
      first = send();
      send();
    });
    expect(calls).toBe(1);
    game.close();
    await act(async () => {
      resolve(starting ? { data: easy } : { expired: true });
      await first;
    });
  }
});
test('a solved alternative submits only session and grid, suppresses duplicate sends and freezes for retries', async () => {
  const sent = [];
  let release;
  const game = renderGame({
    onResume: async () => ({
      data: master,
      marks: alternate.flat().map((m) => m || 2),
    }),
    onFinish: (payload) => {
      sent.push(payload);
      if (sent.length === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return {
        data: {
          session_id: 18,
          score: 3,
          reward: 1,
          balance: 2,
          best_score: 3,
          limited_by: '',
          free_daily_limit: 10,
          progress: { earned_today: 1 },
          rule: {
            daily_rewards: 1,
            min_seconds_per_coin: 180,
            tiers: [{ score: 2, coins: 1 }],
          },
        },
      };
    },
  });
  await game.press('start');
  expect(game.button('confirm')).toBeDefined();
  await game.press('cancel');
  await game.press('resume');
  const finish = game.button('finish').props.onClick;
  act(() => {
    game.cell(0).props.onClick({ detail: 0 });
    finish();
  });
  expect(sent).toEqual([]);
  expect(game.button('finish')).toBeUndefined();
  await game.press('undo');
  let first;
  act(() => {
    const send = game.button('finish').props.onClick;
    first = send();
    send();
  });
  expect(sent).toEqual([{ session_id: 18, grid: alternate }]);
  await act(async () => {
    release({ network: true, error: 'offline' });
    await first;
  });
  expect(game.button('reset').props.disabled).toBe(true);
  expect(game.cell(0).props['aria-disabled']).toBe(true);
  await game.press('retry');
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(game.button('again')).toBeDefined();
  expect(game.button('finish')).toBeUndefined();
  game.close();
});

function storageHarness({ initial, locks, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('kakurasu:v1:31', initial);
  const events = new EventTarget();
  let hook,
    tree,
    readable = true,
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
      storage.setItem(key, JSON.stringify(value));
      return { ok: true };
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function TestDraft({ userId = 31 }) {
    hook = usePuzzleStorage(
      userId,
      'kakurasu',
      parseDraft,
      validReplay,
      config,
    );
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

test('a stale tab cannot overwrite new notes, clear a newer session or resurrect a deleted draft', () => {
  const h = storageHarness();
  const key = 'kakurasu:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set(key, other);
  act(() => old.save(18, [2, ...blank.slice(1)]));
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
  h.sync('kakurasu:v1:10');
  expect(h.hook().revision).toBe(rev);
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
    JSON.stringify({ session_id: 18, marks: [-2, ...blank.slice(1)] }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('kakurasu:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('delayed replay responses cannot replace or erase another tab’s solution', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:kakurasu:18';
  const first = { session_id: 18, grid: solution };
  const second = { session_id: 18, grid: alternate };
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
  old.store.current.save({ session_id: 42, grid: solution }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set('kakurasu:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)[0]).toBe(1);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('kakurasu:v1:31')).toBe(false);
  expect(h.disk.get('kakurasu:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:kakurasu:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(
    last.beginReplay({ session_id: 18, grid: solution }, false),
  ).toBeNull();
  last.clear(18);
  expect(h.disk.get('kakurasu:v1:32')).toBe(other);
});

test('read denial never authorizes overwriting or deleting another replay', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:kakurasu:18';
  const other = 'unreadable';
  h.disk.set(key, other);
  h.blockReads();
  let resolve;
  act(() => {
    resolve = h.hook().beginReplay({ session_id: 18, grid: solution }, false);
  });
  expect(h.disk.get(key)).toBe(other);
  act(() => {
    expect(resolve()).toBe(true);
  });
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().warning).toBe(true);
  h.close();
});

test('a login change in another tab retires writes before React updates the account', async () => {
  let userId = 31;
  const queue = [];
  const h = storageHarness({
    getUserId: () => userId,
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  h.hook().open(18);
  h.hook().save(18, solution.flat());
  const replay = h
    .hook()
    .beginReplay({ session_id: 18, grid: solution }, false);
  userId = 32;
  await act(async () => queue.forEach((run) => run()));
  expect(await replay).toBeNull();
  expect(h.hook().unchanged()).toBe(false);
  expect(h.disk.size).toBe(0);
  h.close();
});

test('the same answer saved by another tab cannot be claimed by a new or memory-only submission', () => {
  const key = 'game-replay:v1:31:kakurasu:18';
  const payload = { session_id: 18, grid: solution };
  for (const retry of [false, true]) {
    const h = storageHarness();
    h.hook().open(18);
    if (retry) {
      h.fillQuota();
      act(() => {
        h.hook().beginReplay(payload, false);
      });
    }
    const peer = storageHarness();
    peer.hook().store.current.save(payload, Date.now() - 1000);
    const raw = peer.disk.get(key);
    h.disk.set(key, raw);
    act(() => {
      expect(h.hook().beginReplay(payload, retry)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(raw);
    expect(h.hook().pending.map((r) => r.payload)).toEqual([payload]);
    peer.close();
    h.close();
  }
});

test('a cleared replay stays cleared while an unsaved submission can be recovered from memory', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:kakurasu:18';
  const payload = { session_id: 18, grid: solution };
  h.hook().beginReplay(payload, false);
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  h.disk.delete(key);
  act(() => {
    expect(h.hook().beginReplay(payload, true)).toBeNull();
  });
  expect(h.hook().pending).toEqual([]);
  h.fillQuota();
  act(() => {
    h.hook().beginReplay(payload, false);
    h.hook().refresh();
  });
  expect(h.disk.has(key)).toBe(false);
  expect(h.hook().pending).toHaveLength(1);
  h.sync('game-replay:v1:31:kakurasu:22');
  const resolve = h.hook().beginReplay(payload, true);
  act(() => {
    expect(resolve()).toBe(true);
    h.hook().refresh();
  });
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('noncanonical replay JSON cannot replace a valid pending grid', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:kakurasu:18';
  const payload = { session_id: 18, grid: solution };
  h.hook().store.current.save(payload, Date.now());
  const raw = h.disk.get(key);
  for (const tampered of [
    raw.replace('"grid":', '"grid":null,"grid":'),
    raw.replace(/([,\[])0,/, '$10e0,'),
  ]) {
    expect(tampered).not.toBe(raw);
    h.disk.set(key, tampered);
    h.sync(key);
    expect(h.hook().pending).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  h.close();
});

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:kakurasu:18';
  const payload = { session_id: 18, grid: solution };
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

test('a replaced or expired session cannot stay editable after the server refuses settlement', async () => {
  let left = 0;
  const game = renderGame({
    onResume: async () => ({ data: master, marks: solution.flat() }),
    onFinish: async () => ({ expired: true }),
    onLeave: () => left++,
  });
  await game.press('resume');
  await game.press('finish');
  expect(left).toBe(1);
  expect(game.cells()).toHaveLength(0);
  expect(game.button('start')).toBeDefined();
  game.close();
});

test('a manual retry cannot erase a replacement or recreate a replay resolved in another tab', () => {
  const key = 'game-replay:v1:31:kakurasu:18';
  const payload = { session_id: 18, grid: solution };
  for (const deleted of [false, true]) {
    const h = storageHarness();
    h.hook().open(18);
    h.hook().beginReplay(payload, false);
    const record = JSON.parse(h.disk.get(key));
    const newer = JSON.stringify({
      ...record,
      startedAt: record.startedAt - 1,
      expiresAt: record.expiresAt - 1,
    });
    if (deleted) h.disk.delete(key);
    else h.disk.set(key, newer);
    act(() => {
      expect(h.hook().beginReplay(payload, true)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(deleted ? undefined : newer);
    h.close();
  }
});

test('lobby and in-memory retries exclude oversized records and impossible save times', () => {
  const disk = new Map();
  const storage = () => ({
    length: disk.size,
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, value) => disk.set(k, value),
    key: (i) => [...disk.keys()][i],
    removeItem: (k) => disk.delete(k),
  });
  const now = () => 9000;
  const store = createReplayStore(storage, 31, 'kakurasu', now);
  expect(store.save({ session_id: 1, grid: solution }, 8900).ok).toBe(true);
  expect(store.save({ session_id: 2, grid: solution }, 9001, true).ok).toBe(
    false,
  );
  expect(
    store.save({ session_id: 3, grid: Array(10000).fill(1) }, 9000, true).ok,
  ).toBe(false);
  expect(store.list().value.map((r) => r.sessionId)).toEqual([1]);
  const prefix = 'game-replay:v1:31:kakurasu:';
  const record = JSON.parse(disk.get(prefix + 1));
  for (const [id, savedAt] of [
    [2, 8899],
    [3, 9001],
    [4, '9000'],
    [5, { valueOf: null }],
  ]) {
    disk.set(
      prefix + id,
      JSON.stringify({
        ...record,
        savedAt,
        sessionId: id,
        payload: { session_id: id, grid: solution },
      }),
    );
  }
  disk.set(prefix + 6, '['.repeat(100000));
  disk.set(prefix + 7, JSON.stringify({ value: 'x'.repeat(2048) }));
  expect(readGameStorage(prefix + 7, 4096, storage).ok).toBe(false);
  disk.set('game-replay:v1:32:kakurasu:1', 'untouched');
  expect(listUserPendingReplays(storage, 31, now)).toEqual({
    ok: true,
    value: [record],
  });
  expect([...disk.keys()]).toEqual([
    prefix + 1,
    'game-replay:v1:32:kakurasu:1',
  ]);
});

test('receipt cleanup waiting for a lock retires with its account or component', async () => {
  for (const switchUser of [false, true]) {
    const queue = [];
    const h = storageHarness({
      initial: JSON.stringify({
        session_id: 18,
        marks: solution.flat(),
      }),
      locks: {
        request: (_, run) =>
          new Promise((resolve) => queue.push(() => resolve(run()))),
      },
    });
    h.hook().open(18);
    const pending = h
      .hook()
      .beginReplay({ session_id: 18, grid: solution }, false);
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
