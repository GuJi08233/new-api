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
import { readGameStorage, listUserPendingReplays } from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import SuguruGame, { SuguruControls } from './SuguruGame';
import { useSuguruAccount, useSuguruRequest } from './useSuguruAccount';
import { createHash } from 'node:crypto';
import golden from '../../../../../../pkg/suguru/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { SuguruIcon } from '../common/GameIcons';
import {
  analyze,
  parseDraft,
  validInfo,
  validReceipt,
  validState,
  generate,
  validMarks,
  validPuzzle,
  validReplay,
  validSession,
  verify,
  blank,
} from './engine';

test('Suguru is registered as a lazy skill puzzle with its own icon', () => {
  expect(GAME_PAGES.suguru).toBeDefined();
  expect(GAME_ICONS.suguru).toBe(SuguruIcon);
  expect(GAME_ORDER.filter((key) => key === 'suguru')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('suguru')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).suguru).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.suguru.name',
  });
});

test('Go golden boards and the JS generator agree for every level', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(validPuzzle(puzzle)).toBe(true);
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (const [level, size] of [6, 8, 10].entries()) {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const start = performance.now();
      const board = generate(level + 1, seed);
      elapsed += performance.now() - start;
      hash.update(JSON.stringify({ seed, ...board }));
      expect(board.puzzle.size).toBe(size);
      expect(validPuzzle(board.puzzle)).toBe(true);
      expect(verify(board.puzzle, board.solution)).toBe(true);
      const regions = new Map();
      for (let r = 0; r < size; r++)
        for (let c = 0; c < size; c++) {
          const id = board.puzzle.regions[r][c];
          regions.set(id, [...(regions.get(id) || []), board.solution[r][c]]);
        }
      for (const values of regions.values())
        expect([...values].sort((a, b) => a - b)).toEqual(
          Array.from({ length: values.length }, (_, i) => i + 1),
        );
    }
    expect(hash.digest('hex')).toBe(golden.sha256[level]);
    console.info(
      `${size}×${size} mean generation ${(elapsed / 2048).toFixed(3)} ms`,
    );
    expect(elapsed / 2048).toBeLessThanOrEqual(2);
  }
});

test('Suguru verifier accepts only complete legal boards and keeps notes bounded', () => {
  const board = generate(1, 42),
    session = { session_id: 9, ...board.puzzle };
  expect(validSession(session)).toBe(true);
  expect(validReplay({ session_id: 9, grid: board.solution })).toBe(true);
  const bad = board.solution.map((row) => row.slice());
  bad[0][1] = bad[0][0];
  expect(verify(board.puzzle, bad)).toBe(false);
  expect(validReplay({ session_id: 9, grid: board.puzzle.clues })).toBe(false);
  expect(
    validMarks(board.puzzle, {
      grid: board.puzzle.clues,
      notes: blank(board.puzzle.size),
    }),
  ).toBe(true);
  const analysis = analyze(board.puzzle, board.puzzle.clues);
  expect(analysis.filled).toBeGreaterThan(0);
});

test('generator rejects unsafe seed and level values', () => {
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, '1', 1.5, 4]) expect(generate(level, 0)).toBeNull();
});

// A saved puzzle from before the generator update. Keep the input tests
// independent of future changes to the random layout and clue positions.
const easy = {
  puzzle: {
    level: 1,
    size: 6,
    regions: [
      [0, 0, 1, 1, 2, 2],
      [0, 0, 1, 1, 2, 2],
      [3, 3, 4, 4, 5, 5],
      [3, 3, 4, 4, 5, 5],
      [6, 6, 7, 7, 7, 8],
      [6, 6, 7, 7, 8, 8],
    ],
    clues: blank(6),
  },
  solution: [
    [1, 2, 1, 2, 1, 2],
    [3, 4, 3, 4, 3, 4],
    [1, 2, 1, 2, 1, 2],
    [3, 4, 3, 4, 3, 4],
    [1, 2, 1, 2, 5, 1],
    [3, 4, 3, 4, 3, 2],
  ],
};
easy.puzzle.clues[0][1] = 2;
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
const empty = { grid: session.clues, notes: blank(6) };
const solved = { grid: easy.solution, notes: blank(6) };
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

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'suguru',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [6, 8, 10].map((size, i) => ({ level: i + 1, size })),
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

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.suguru.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SuguruControls>
          <SuguruGame
            ready
            onStart={async (level) => ({
              data:
                level === 1
                  ? session
                  : { session_id: 17, ...generate(level, 0).puzzle },
            })}
            {...props}
          />
        </SuguruControls>
      </I18nextProvider>,
      { createNodeMock: () => ({ focus() {} }) },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'suguru-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.suguru.' + key) ||
          b.props['aria-label'] === 'games.suguru.' + key,
      );
  return {
    tree,
    cells,
    button,
    press: (key) =>
      act(async () => {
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

test('keyboard, IME, pencil marks and clear use the same history and preserve clues', async () => {
  let latest;
  const g = renderGame({
    onProgress: (_, marks) => {
      latest = marks;
    },
  });
  await g.press('start');
  expect(g.cells()).toHaveLength(36);
  expect(latest).toEqual(empty);
  for (const options of [
    { isComposing: true },
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { nativeEvent: { keyCode: 229 } },
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { repeat: true },
  ])
    g.key('2', options);
  expect(latest).toEqual(empty);
  g.key('2');
  expect(g.cells()[0].props['aria-invalid']).toBe(true);
  expect(g.cells()[1].props['aria-invalid']).toBe(true);
  g.key('ArrowRight');
  g.key('Backspace');
  expect(latest.grid[0][1]).toBe(2);
  g.key('ArrowLeft');
  g.key('z', { ctrlKey: true });
  expect(latest).toEqual(empty);
  g.key('z', { metaKey: true, shiftKey: true });
  expect(latest.grid[0][0]).toBe(2);
  await g.press('clear');
  await g.press('notes');
  g.key('1');
  g.key('4');
  g.key('5');
  expect(latest.notes[0][0]).toBe(9);
  expect(latest.grid[0][0]).toBe(0);
  await g.press('reset');
  expect(latest).toEqual(empty);
  await g.press('undo');
  expect(latest.notes[0][0]).toBe(9);
  g.close();
});

test('independent verifier accepts alternative completions and checks clues, regions and both diagonals', () => {
  const puzzle = structuredClone(session);
  const other = structuredClone(easy.solution);
  other[4][5] = 2;
  other[5][4] = 1;
  other[5][5] = 3;
  expect(verify(puzzle, easy.solution)).toBe(true);
  expect(verify(puzzle, other)).toBe(true);
  puzzle.clues[4][5] = 1;
  expect(verify(puzzle, easy.solution)).toBe(true);
  expect(verify(puzzle, other)).toBe(false);
  for (const c of [0, 5]) {
    const grid = structuredClone(easy.solution);
    [grid[0][c], grid[1][c ^ 1]] = [grid[1][c ^ 1], grid[0][c]];
    const result = analyze(puzzle, grid);
    expect(result.duplicates.size).toBe(0);
    expect(result.collisions.size).toBeGreaterThan(0);
    expect(result.solved).toBe(false);
  }
  const grid = structuredClone(easy.solution);
  grid[4][2] = 5;
  expect(analyze(puzzle, grid).collisions.size).toBe(0);
  expect(verify(puzzle, grid)).toBe(false);
  for (const value of [0, -0, 5, 1.5, null]) {
    const bad = structuredClone(easy.solution);
    bad[0][0] = value;
    expect(verify(puzzle, bad)).toBe(false);
  }
});

test('diagonal neighbours across walls and distant region duplicates are separate conflicts', () => {
  const puzzle = { ...session, clues: blank(6) };
  const grid = blank(6);
  grid[1][1] = grid[2][2] = 1;
  grid[4][2] = grid[4][4] = 3;
  const { collisions, duplicates } = analyze(puzzle, grid);
  expect(collisions).toEqual(new Set([7, 14]));
  expect(duplicates).toEqual(new Set([26, 28]));
  expect(validPuzzle({ ...puzzle, clues: grid })).toBe(false);
  const shifted = puzzle.regions.map((row) => row.map((v) => v + 1));
  expect(validPuzzle({ ...puzzle, regions: shifted })).toBe(false);
  expect(validSession({ ...session, clues: Array(6) })).toBe(false);
  expect(validReplay({ ...answer, grid: Array(6) })).toBe(false);
  expect(
    validReceipt(
      { ...receipt, rule: { ...receipt.rule, tiers: Array(1) } },
      answer,
    ),
  ).toBe(false);
});

test('draft recovery rejects changes to clues, out-of-range entries and pencil masks', async () => {
  for (const [field, r, c, value] of [
    ['grid', 0, 1, 1],
    ['grid', 0, 0, 5],
    ['notes', 0, 0, 16],
    ['notes', 0, 1, 1],
  ]) {
    const marks = structuredClone(empty);
    marks[field][r][c] = value;
    expect(validMarks(session, marks)).toBe(false);
    let saved;
    const g = renderGame({
      onResume: async () => ({ data: session, marks }),
      onProgress: (_, m) => {
        saved = m;
      },
    });
    await g.press('resume');
    expect(saved).toEqual(empty);
    g.close();
  }
});

test('secondary touches and their compatibility events cannot edit or activate actions', async () => {
  let latest;
  const g = renderGame({
    onProgress: (_, marks) => {
      latest = marks;
    },
  });
  await g.press('start');
  const controls = g.tree.root.findByType('main').props;
  const events = [];
  const pointer = {
    preventDefault() {
      events.push('prevent');
    },
    stopPropagation() {
      events.push('stop');
    },
  };
  controls.onPointerDownCapture({ ...pointer, isPrimary: true });
  controls.onPointerDownCapture({ ...pointer, isPrimary: false });
  controls.onMouseDownCapture({ ...pointer, detail: 1 });
  controls.onClickCapture({ ...pointer, type: 'click', detail: 1 });
  controls.onContextMenuCapture({ ...pointer, detail: 0 });
  expect(events).toEqual(Array(4).fill(['prevent', 'stop']).flat());
  events.length = 0;
  controls.onClickCapture({ ...pointer, type: 'click', detail: 0 });
  controls.onPointerDownCapture({ ...pointer, isPrimary: true });
  controls.onClickCapture({ ...pointer, type: 'click', detail: 1 });
  expect(events).toEqual([]);
  controls.onTouchStartCapture({ touches: [{}, {}] });
  controls.onClickCapture({
    ...pointer,
    type: 'click',
    detail: 0,
    nativeEvent: { pointerType: 'touch' },
  });
  expect(events).toEqual(['prevent', 'stop']);
  controls.onTouchStartCapture({ touches: [{}] });
  g.key('1');
  g.key('ArrowDown');
  g.key('3');
  const clear = (i, pointerType = 'mouse') =>
    act(() => {
      g.cells()[i].props.onContextMenu({
        preventDefault() {},
        nativeEvent: { pointerType },
      });
    });
  clear(0, 'touch');
  clear(1);
  expect(latest.grid[0].slice(0, 2)).toEqual([1, 2]);
  clear(0);
  expect(latest.grid[0][0]).toBe(0);
  expect(latest.grid[1][0]).toBe(3);
  expect(g.cells()[0].props.tabIndex).toBe(0);
  await g.press('undo');
  expect(latest.grid[0][0]).toBe(1);
  await g.press('redo');
  expect(latest.grid[0][0]).toBe(0);
  g.close();
});

test('double starts and submissions share a single in-flight action and ignore late completion', async () => {
  const starting = Promise.withResolvers(),
    finishing = Promise.withResolvers();
  let starts = 0,
    finishes = 0;
  const g = renderGame({
    onResume: () => {
      starts++;
      return starting.promise;
    },
    onFinish: () => {
      finishes++;
      return finishing.promise;
    },
  });
  const resume = g.button('resume').props.onClick;
  await act(async () => {
    const first = resume();
    await resume();
    starting.resolve({ data: session, marks: solved });
    await first;
  });
  expect(starts).toBe(1);
  const finish = g.button('finish').props.onClick;
  let first;
  act(() => {
    first = finish();
    finish();
  });
  expect(finishes).toBe(1);
  g.close();
  await act(async () => {
    finishing.resolve({ data: receipt });
    await first;
  });
  expect(g.tree.toJSON()).toBeNull();
});

test('an uncertain response locks the submitted board until a matching receipt arrives', async () => {
  const posts = [];
  const g = renderGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async (payload, retry) => {
      posts.push([payload, retry]);
      return { data: retry ? receipt : { ...receipt, detail: {} } };
    },
  });
  await g.press('resume');
  await g.press('finish');
  g.key('Backspace');
  await g.press('retry');
  expect(posts).toEqual([
    [answer, false],
    [answer, true],
  ]);
  expect(g.button('again')).toBeDefined();
  g.close();
});

function storageFixture(initial, locks, getUserId) {
  const disk = new Map();
  if (initial !== undefined) disk.set('suguru:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'suguru', parseDraft, validReplay, config);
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
    JSON.stringify({ session_id: 17, marks: blank(7) }),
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

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'suguru:v1:31';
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
  act(() => stale.save(17, empty));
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
  const key = 'game-replay:v1:31:suguru:17';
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

test('canonical storage is bounded before parsing for both drafts and pending payloads', () => {
  for (const key of ['suguru:v1:31', 'game-replay:v1:31:suguru:17']) {
    for (const raw of [
      '{"id":17,"id":17}',
      '{"v":-0}',
      JSON.stringify({ v: 'x'.repeat(2048) }),
    ]) {
      expect(readGameStorage(key, () => ({ getItem: () => raw })).ok).toBe(
        false,
      );
    }
  }
});

function accountFixture() {
  const events = new EventTarget();
  const disk = new Map([['user', '{"id":31}']]);
  const storage = () => ({ getItem: (key) => disk.get(key) ?? null });
  const response = Promise.withResolvers();
  const requests = [],
    errors = [];
  const api = {
    defaults: { transformRequest: [] },
    request(config) {
      requests.push(config);
      return response.promise;
    },
  };
  let tree, getUserId, send;
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: { en: { translation: {} } },
  });
  function Panel() {
    send = useSuguruRequest(31, getUserId, api, (error) => errors.push(error));
    return <main />;
  }
  function Page() {
    const account = useSuguruAccount(31, events, storage);
    getUserId = account.getUserId;
    return account.owner === 31 ? <Panel /> : null;
  }
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Page />
      </I18nextProvider>,
    );
  });
  return {
    disk,
    response,
    requests,
    errors,
    getUserId,
    send,
    active: () => tree.toJSON() !== null,
    sync: () =>
      act(() => {
        events.dispatchEvent(
          Object.assign(new Event('storage'), { key: 'user' }),
        );
      }),
    close: () => act(() => tree.unmount()),
  };
}

test('a malformed stored identity is stable and immediately retires the panel', () => {
  for (const raw of [
    '{',
    'null',
    '[]',
    '{"id":[]}',
    '{"id":{"value":31}}',
    '{"id":"31"}',
    '{"id":-1}',
    '{"id":9007199254740992}',
  ]) {
    const h = accountFixture();
    expect(h.active()).toBe(true);
    h.disk.set('user', raw);
    h.sync();
    expect(h.active()).toBe(false);
    expect(h.getUserId()).toBeNull();
    h.close();
  }
});

test('same-tab replacement stops a queued dispatch and immediately withdraws the old panel', async () => {
  const h = accountFixture();
  const request = h.send('/api/game/suguru/start', { level: 1 });
  h.disk.set('user', '{"id":32}');
  act(() => {
    expect(() => h.requests[0].transformRequest[0]({ level: 1 })).toThrow();
  });
  expect(h.active()).toBe(false);
  expect(h.requests[0].signal.aborted).toBe(true);
  h.response.resolve({ data: { success: true, data: session } });
  expect(await request).toMatchObject({ network: true });
  expect(await h.send('/api/game/suguru/state')).toMatchObject({
    network: true,
  });
  expect(h.requests).toHaveLength(1);
  h.close();
});

test('late 401 cannot log out the next user or discard the original pending submission', async () => {
  for (const mode of ['same-tab', 'storage', 'unmount']) {
    const h = accountFixture();
    const storage = storageFixture(undefined, undefined, h.getUserId);
    const resolve = storage.hook().beginReplay(answer);
    const key = 'game-replay:v1:31:suguru:17';
    const saved = storage.disk.get(key);
    expect(saved).toBeDefined();
    const request = h.send('/api/game/suguru/submit', answer);
    expect(h.requests[0].skipErrorHandler).toBe(true);
    if (mode === 'unmount') h.close();
    else h.disk.set('user', '{"id":32}');
    if (mode === 'storage') h.sync();
    await act(async () => {
      h.response.reject({ response: { status: 401 } });
      expect(await request).toMatchObject({ network: true });
    });
    expect(h.active()).toBe(false);
    expect(h.errors).toEqual([]);
    if (mode !== 'unmount') expect(resolve({ clearDraft: true })).toBeNull();
    expect(storage.disk.get(key)).toBe(saved);
    storage.close();
    if (mode !== 'unmount') h.close();
  }
  const current = accountFixture();
  const request = current.send('/api/game/suguru/state');
  current.response.reject({ response: { status: 401 } });
  expect(await request).toMatchObject({ auth: true });
  expect(current.errors).toHaveLength(1);
  current.close();
});
