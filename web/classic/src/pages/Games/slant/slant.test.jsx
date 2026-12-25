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
import golden from '../../../../../../pkg/slant/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { SlantIcon } from '../common/GameIcons';
import { listUserPendingReplays, readGameStorage } from '../common/gameStorage';
import {
  analyze,
  blank,
  edit,
  generate,
  parseDraft,
  validReceipt,
  validReplay,
  validSession,
  verify,
} from './engine';
import SlantGame from './SlantGame';
import { useSlantStorage } from './useSlantStorage';

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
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

test('Slant is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.slant).toBeDefined();
  expect(GAME_ICONS.slant).toBe(SlantIcon);
  expect(GAME_ORDER.filter((key) => key === 'slant')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('slant')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).slant).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.slant.name',
  });
});

test('all boundary seeds and 2048 complete boards per level agree with Go', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(new Set(solution.flat()).size).toBe(2);
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (const [i, size] of [5, 7, 9].entries()) {
    const hash = createHash('sha256');
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const { puzzle, solution } = generate(i + 1, seed);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(2);
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
});

test('reject loops even when every vertex matches, and mark all and only cycle edges', () => {
  for (const [rows, edges] of [
    [
      ['12111', '21111', '11111', '11111', '11111'],
      [0, 1, 5, 6],
    ],
    // The two inner slashes split the eight-edge diamond into two loops.
    [
      ['11211', '11121', '21111', '12111', '11111'],
      [1, 2, 5, 7, 8, 10, 11, 13, 16, 17],
    ],
  ]) {
    const grid = rows.map((row) => [...row].map(Number));
    const clues = blank(6);
    grid.forEach((row, r) =>
      row.forEach((v, c) => {
        clues[r][c + (v === 1 ? 1 : 0)]++;
        clues[r + 1][c + (v === 2 ? 1 : 0)]++;
      }),
    );
    const result = analyze({ ...easy.puzzle, clues }, grid);
    expect(result.clueStates.flat().every((x) => x === 'met')).toBe(true);
    expect(result.cycleEdges).toEqual(new Set(edges));
    expect(result.solved).toBe(false);
    expect(validReplay({ session_id: 17, grid })).toBe(false);
  }
  const perimeter = ['01200', '10020', '20010', '02100', '00000'].map((row) =>
    [...row].map(Number),
  );
  expect(analyze(easy.puzzle, perimeter).cycleEdges).toEqual(
    new Set([1, 2, 5, 8, 10, 13, 16, 17]),
  );
  const { puzzle, solution } = generate(2, 0);
  const alternate = solution.map((row) => row.slice());
  alternate[4][6] = 3 - alternate[4][6];
  expect(verify(puzzle, alternate)).toBe(true);
  puzzle.clues[0][0] = 1 - puzzle.clues[0][0];
  expect(verify(puzzle, alternate)).toBe(false);
});

test('contract rejects sparse, malformed or incomplete records and mismatched receipts', () => {
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, size: 7 })).toBe(false);
  expect(validSession({ ...session, clues: Array(6) })).toBe(false);
  expect(validReplay(answer)).toBe(true);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { detail: {} },
    { session_id: 18 },
    { score: 2 },
    { progress: {} },
    { reward: -1 },
    { balance: NaN },
    { rule: null },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
  }
  for (const bad of [null, '/', -1, -0, 1.5, 3, false, undefined]) {
    const grid = easy.solution.map((row) => row.slice());
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [blank(6), Array(5), [[], ...blank(5).slice(1)]]) {
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  }
  expect(validReplay({ ...answer, grid: blank(5) })).toBe(false);
  expect(parseDraft({ session_id: 17, marks: blank(5) })).not.toBeNull();
});

function renderGame(props = {}, width = 600) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: { translation: { 'games.slant.cell': '{{row}},{{col}} {{value}}' } },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SlantGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock: () => ({ clientWidth: width, focus() {} }) },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'slant-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.slant.' + key) ||
          b.props['aria-label'] === 'games.slant.' + key,
      );
  return {
    tree,
    cells,
    button,
    press: (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    tap: (i, right = false) =>
      act(() =>
        cells()[i].props[right ? 'onContextMenu' : 'onClick']({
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

test('click, reverse click, keyboard, undo, reset and live diagnostics operate on the same board', async () => {
  let saved;
  const g = renderGame({
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('start');
  for (const [right, values] of [
    [false, [1, 2, 0]],
    [true, [2, 1, 0]],
  ]) {
    for (const value of values) {
      g.tap(0, right);
      expect(saved[0][0]).toBe(value);
      expect(
        g.tree.root.findAllByProps({ className: 'slant-clue' })[0].props[
          'data-state'
        ],
      ).toBe(value === 2 ? 'warning' : 'met');
    }
  }
  g.key('/');
  g.key('ArrowRight');
  g.key('\\');
  g.key('ArrowDown');
  g.key('/');
  g.key('ArrowLeft');
  g.key('\\');
  expect(g.cells().filter((c) => c.props['data-cycle'])).toHaveLength(4);
  g.key('Backspace');
  expect(g.cells().filter((c) => c.props['data-cycle'])).toHaveLength(0);
  g.key('z', { ctrlKey: true });
  expect(g.cells().filter((c) => c.props['data-cycle'])).toHaveLength(4);
  await g.press('reset');
  expect(saved).toEqual(blank(5));
  await g.press('undo');
  expect(saved[1][0]).toBe(2);
  g.key('ArrowUp');
  g.key('Enter');
  expect(saved[0][0]).toBe(2);
  expect(g.button('finish').props.disabled).toBe(true);
  g.close();
});

for (const [width, shown] of [
  [306, 6],
  [361, 7],
]) {
  test(`9×9 board fits ${width}px and keyboard movement reaches the rightmost column`, async () => {
    let saved;
    const g = renderGame(
      {
        onProgress: (_, grid) => {
          saved = grid;
        },
      },
      width,
    );
    await g.press('hard');
    await g.press('start');
    expect(g.cells()).toHaveLength(9 * shown);
    await g.press('next');
    expect(g.cells().at(-1).props['aria-label']).toStartWith('9,9 ');
    await g.press('previous');
    for (let i = 0; i < 8; i++) g.key('ArrowRight');
    g.key('/');
    expect(saved[0]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(g.cells().filter((c) => c.props.tabIndex === 0)).toHaveLength(1);
    g.close();
  });
}

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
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
  g.tap(0);
  expect(g.cells()[0].props['data-value']).toBe(easy.solution[0][0]);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(0, true);
  expect(g.cells()[0].props['data-value']).toBe(easy.solution[0][0]);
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

function storageFixture(initial, locks) {
  const disk = new Map();
  if (initial !== undefined) disk.set('slant:v1:31', initial);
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
    storage: () => storage,
    read: (key, max) => readGameStorage(key, max, () => storage),
    write: (key, value) => {
      storage.setItem(key, JSON.stringify(value));
      return { ok: true };
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function Draft({ id }) {
    hook = useSlantStorage(id, config);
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
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blank(6) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, blank(5)));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(blank(5));
    expect(h.hook().beginReplay({ session_id: 17, grid: blank(5) })).toBeNull();
    h.close();
  }
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'slant:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, blank(5)));
  const next = JSON.stringify({ session_id: 17, marks: edit(blank(5), 1, 1) });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, blank(5));
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)[1][1]).toBe(1);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, easy.solution));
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
  const key = 'game-replay:v1:31:slant:17';
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const saved = h.disk.get(key);
  expect(listUserPendingReplays(() => h.storage, 32).value).toHaveLength(0);
  expect(listUserPendingReplays(() => h.storage, 31).value).toHaveLength(1);
  const replacement = JSON.stringify({
    ...JSON.parse(saved),
    savedAt: JSON.parse(saved).savedAt - 1,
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
