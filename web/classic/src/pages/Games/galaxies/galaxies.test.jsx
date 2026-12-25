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
import golden from '../../../../../../pkg/galaxies/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GalaxiesIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
} from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import GalaxiesGame from './GalaxiesGame';
import {
  analyze,
  edgesFor,
  generate,
  initialMarks,
  parseDraft,
  restoreMarks,
  validPuzzle,
  validReplay,
  validSession,
  verify,
} from './engine';

function walls(puzzle, grid) {
  const cells = grid.flat();
  return edgesFor(puzzle).map(({ a, b }) => Number(cells[a] !== cells[b]));
}

for (const { seed, puzzle, solution } of golden.boards) {
  test(`level ${puzzle.level} seed ${seed} matches Go and reconstructs the same regions from walls`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    const marks = walls(puzzle, solution);
    expect(analyze(puzzle, marks)).toMatchObject({
      solved: true,
      lit: puzzle.centers.length,
      regions: solution,
    });
    expect(validReplay({ session_id: 18, regions: solution })).toBe(true);
    const start = analyze(puzzle, initialMarks(puzzle));
    expect(start.solved).toBe(false);
    expect(start.violations).toEqual(new Set(['multiple']));
    expect(start.regions).toBeNull();
    for (const { i, fixed } of edgesFor(puzzle)) {
      if (fixed) expect(marks[i]).toBe(0);
      else if (!marks[i]) marks[i] = -1;
    }
    expect(analyze(puzzle, marks).regions).toEqual(solution);
  });
}

const { puzzle, solution } = generate(3, 21);
const master = { session_id: 18, ...puzzle };
const easy = { session_id: 17, ...golden.boards[0].puzzle };
const blank = initialMarks(master);
const alternate = structuredClone(solution);
for (const r of [0, 2]) alternate[r][4] = alternate[r][6] = 3;

test('a different symmetric partition is valid but a half change breaks symmetry', () => {
  expect(alternate).not.toEqual(solution);
  expect(verify(master, alternate)).toBe(true);
  const half = [alternate[0], ...solution.slice(1)];
  expect(verify(master, half)).toBe(false);
  const stats = analyze(master, walls(master, half));
  expect(stats.regions).toBeNull();
  expect(stats.violations).toEqual(new Set(['asymmetric']));
  expect(stats.cells[5].status).toBe('asymmetric');
  const notes = [...blank];
  notes[0] = notes[42] = 1;
  const incomplete = analyze(master, notes);
  expect(incomplete.cells[0].status).toBe('missing');
  expect(incomplete.violations).toEqual(new Set(['missing', 'multiple']));
  // Relabelling the same geometric shapes violates anchor ownership.
  const switched = solution.map((row) =>
    row.map((k) => (k === 1 ? 0 : k === 0 ? 1 : k)),
  );
  expect(verify(master, switched)).toBe(false);
});

test('diagonal islands cannot claim a shared star even if all owners are symmetric', () => {
  const grid = [
    [1, 1, 1, 1, 1],
    [2, 0, 3, 3, 3],
    [4, 4, 0, 5, 5],
    [6, 6, 6, 0, 7],
    [8, 8, 8, 8, 8],
  ];
  const clues = {
    level: 1,
    size: 5,
    centers: [
      [4, 4],
      [0, 4],
      [2, 0],
      [2, 6],
      [4, 1],
      [4, 7],
      [6, 2],
      [6, 8],
      [8, 4],
    ],
  };
  expect(validPuzzle(clues)).toBe(true);
  expect(verify(clues, grid)).toBe(false);
  expect(validReplay({ session_id: 1, regions: grid })).toBe(false);
});

test('invalid public clues, overlapping stars, wrong board sizes and edited anchors are discarded', () => {
  expect(validSession(master)).toBe(true);
  for (const bad of [
    null,
    [],
    [
      [1, 1],
      [2, 2],
    ],
    [
      [4, 3],
      [4, 2],
    ],
    [
      [2, 2],
      [2, 2],
    ],
    [[0]],
    [[0, 0, 0]],
    [[0, 13]],
    [[0, -0]],
    [[0, 1.5]],
    [[null, 2]],
    Array(4),
  ]) {
    expect(validPuzzle({ ...master, centers: bad })).toBe(false);
  }
  for (const bad of [
    { solution },
    { seed: 42 },
    { level: 2 },
    { level: 0 },
    { level: '3' },
    { size: 8 },
    { session_id: -1 },
    { detail: {} },
  ])
    expect(validSession({ ...master, ...bad })).toBe(false);
  for (const { i, fixed } of edgesFor(master)) {
    if (!fixed) continue;
    const marks = walls(master, solution);
    marks[i] = 1;
    expect(analyze(master, marks).solved).toBe(false);
    expect(restoreMarks(master, marks)).toEqual(blank);
  }
  expect(restoreMarks(master, initialMarks(easy))).toEqual(blank);
});

test('draft and replay schemas accept only bounded canonical arrays without private or scoring fields', () => {
  const draft = { session_id: 18, marks: blank };
  const replay = { session_id: 18, regions: solution };
  expect(parseDraft(draft)).toEqual(draft);
  expect(validReplay(replay)).toBe(true);
  for (const change of [
    { session_id: 0 },
    { session_id: 1.5 },
    { session_id: 2 ** 53 },
    { session_id: '18' },
    { seed: 42 },
    { centers: puzzle.centers },
    { score: 3 },
    { detail: {} },
    { solution },
  ]) {
    expect(parseDraft({ ...draft, ...change })).toBeNull();
    expect(validReplay({ ...replay, ...change })).toBe(false);
  }
  for (const v of [null, undefined, '1', false, {}, -0, 1.5, -2, 49]) {
    const regions = structuredClone(solution);
    regions[0][0] = v;
    expect(verify(master, regions)).toBe(false);
    expect(validReplay({ ...replay, regions })).toBe(false);
    expect(parseDraft({ ...draft, marks: [v, ...blank.slice(1)] })).toBeNull();
  }
  for (const regions of [
    [],
    solution.slice(1),
    [...solution, solution[0]],
    solution.flat(),
    Array(7),
    [solution[0].slice(1), ...solution.slice(1)],
  ]) {
    expect(verify(master, regions)).toBe(false);
    expect(validReplay({ ...replay, regions })).toBe(false);
  }
  expect(parseDraft({ ...draft, marks: Array(blank.length) })).toBeNull();
  expect(parseDraft({ ...draft, marks: blank.slice(1) })).toBeNull();
});

test('the lobby offers one lazy level-based puzzle with a distinct spiral emblem', () => {
  expect(GAME_ORDER.filter((v) => v === 'galaxies')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('galaxies')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).galaxies).toMatchObject({
    name: 'games.galaxies.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).galaxies).toEqual(
    ['easy', 'medium', 'hard'].map((k) => 'games.galaxies.' + k),
  );
  expect(GAME_PAGES.galaxies.$$typeof).toBe(Symbol.for('react.lazy'));
  expect(GAME_ICONS.galaxies).toBe(GalaxiesIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <GalaxiesIcon />
        <GalaxiesIcon />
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
          'games.galaxies.vertical': '{{row}},{{col}} right {{mark}}',
          'games.galaxies.horizontal': '{{row}},{{col}} bottom {{mark}}',
        },
      },
    },
  });
  const focus = [];
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <GalaxiesGame
          ready
          onStart={async (level) => ({ data: level === 3 ? master : easy })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          clientWidth: width,
          getBoundingClientRect: () => ({ left: 0, top: 0, width }),
          focus: () => focus.push(props['data-edge']),
        }),
      },
    );
  });
  const buttons = () => tree.root.findAllByType('button');
  const button = (key) =>
    buttons().find(
      (b) =>
        b.children.includes('games.galaxies.' + key) ||
        b.props['aria-label'] === 'games.galaxies.' + key,
    );
  const edges = () =>
    buttons().filter((b) => b.props['data-edge'] !== undefined);
  const edge = (i) => edges().find((b) => b.props['data-edge'] === i);
  return {
    button,
    edges,
    edge,
    focus,
    root: tree.root,
    tap: (i) => act(() => edge(i).props.onClick()),
    press: async (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    key: (key, options = {}) =>
      act(() =>
        edges()
          .find((b) => b.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('touch, right click and keyboard respect fixed anchors, undo and reversible reset', async () => {
  let last;
  const game = renderGame({
    onProgress: (session_id, marks) => {
      last = { session_id, marks };
    },
  });
  await game.press('hard');
  await game.press('start');
  expect(last).toEqual({ session_id: 18, marks: blank });
  expect(game.edges()).toHaveLength(84);
  for (const e of edgesFor(master).filter((e) => e.fixed)) {
    expect(game.edge(e.i).props['aria-disabled']).toBe(true);
    game.tap(e.i);
    act(() => game.edge(e.i).props.onContextMenu({ preventDefault() {} }));
  }
  expect(last.marks).toEqual(blank);
  expect(game.button('undo').props.disabled).toBe(true);
  game.tap(0);
  game.tap(42);
  expect(game.root.findAllByProps({ 'data-status': 'missing' })).toHaveLength(
    1,
  );
  await game.press('undo');
  act(() => game.edge(42).props.onContextMenu({ preventDefault() {} }));
  expect(last.marks[42]).toBe(-1);
  await game.press('dot');
  game.tap(42);
  expect(last.marks[42]).toBe(0);
  game.key(' ');
  expect(last.marks[0]).toBe(-1);
  game.key('x');
  expect(last.marks[0]).toBe(0);
  game.key('z', { ctrlKey: true });
  expect(last.marks[0]).toBe(-1);
  await game.press('reset');
  expect(last.marks).toEqual(blank);
  await game.press('undo');
  expect(last.marks[0]).toBe(-1);
  game.close();
});

for (const width of [270, 325]) {
  test(`compact viewport at ${width}px preserves global edge indices during paging and keyboard moves`, async () => {
    let last;
    const game = renderGame(
      {
        onProgress: (_, marks) => {
          last = marks;
        },
      },
      width,
    );
    await game.press('hard');
    await game.press('start');
    expect(game.focus.at(-1)).toBe(0);
    expect(game.edges().length).toBe(width === 270 ? 45 : 58);
    for (let i = 1; i <= 5; i++) {
      game.key('ArrowRight');
      expect(game.focus.at(-1)).toBe(i);
      expect(game.edge(i).props['aria-label']).toContain(
        '1,' + (i + 1) + ' right',
      );
      expect(game.edges().filter((e) => e.props.tabIndex === 0)).toHaveLength(
        1,
      );
    }
    game.key('r');
    game.key('ArrowRight');
    expect(game.focus.at(-1)).toBe(48);
    expect(game.edge(48).props['aria-label']).toContain('1,7 bottom');
    game.key('x');
    expect(last[48]).toBe(-1);
    await game.press('left');
    expect(game.edge(48)).toBeUndefined();
    expect(game.edge(game.focus.at(-1)).props.tabIndex).toBe(0);
    await game.press('right');
    expect(game.edge(48).props['data-mark']).toBe(-1);
    game.close();
  });
}

test('a fast drag crosses several edges and undoes as one stroke; lost capture ends editing', async () => {
  let last;
  const game = renderGame(
    {
      onProgress: (_, marks) => {
        last = marks;
      },
    },
    448,
  );
  await game.press('hard');
  await game.press('start');
  const board = game.root.findByProps({ className: 'gx-board' });
  const event = {
    button: 0,
    clientX: 64,
    clientY: 32,
    pointerId: 4,
    preventDefault() {},
    currentTarget: { focus() {}, setPointerCapture() {} },
  };
  act(() => game.edge(0).props.onPointerDown(event));
  act(() =>
    board.props.onPointerMove({ ...event, pointerId: 5, clientY: 224 }),
  );
  expect(last.filter(Boolean)).toHaveLength(1);
  act(() => board.props.onPointerMove({ ...event, clientY: 224 }));
  expect(last.flatMap((v, i) => (v ? [i] : []))).toEqual([0, 6, 12, 18]);
  act(() => board.props.onLostPointerCapture(event));
  act(() => board.props.onPointerMove({ ...event, clientY: 340 }));
  expect(last.filter(Boolean)).toHaveLength(4);
  await game.press('undo');
  expect(last).toEqual(blank);
  game.close();
});

test('a solved alternative submits only session and regions, suppresses duplicate sends and freezes for retries', async () => {
  const sent = [];
  let release;
  const game = renderGame({
    onResume: async () => ({ data: master, marks: walls(master, alternate) }),
    onFinish: (payload) => {
      sent.push(payload);
      if (sent.length === 1)
        return new Promise((resolve) => {
          release = resolve;
        });
      return { data: { session_id: 18, score: 3, reward: 1 } };
    },
  });
  await game.press('start');
  expect(game.button('confirm')).toBeDefined();
  await game.press('cancel');
  await game.press('resume');
  const finish = game.button('finish').props.onClick;
  act(() => {
    game.edge(0).props.onClick();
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
  expect(sent).toEqual([{ session_id: 18, regions: alternate }]);
  await act(async () => {
    release({ network: true, error: 'offline' });
    await first;
  });
  expect(game.button('reset').props.disabled).toBe(true);
  expect(game.edge(0).props.disabled).toBe(true);
  await game.press('retry');
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(game.button('again')).toBeDefined();
  expect(game.button('finish')).toBeUndefined();
  game.close();
});

test('drawing every boundary enables submission, a rejected answer leaves the board editable', async () => {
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
  walls(easy, grid).forEach((mark, i) => {
    if (mark) game.tap(i);
  });
  expect(game.root.findAllByProps({ 'data-status': 'lit' })).toHaveLength(25);
  await game.press('finish');
  expect(sent).toEqual({ session_id: 17, regions: grid });
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'too early',
  ]);
  expect(game.button('undo').props.disabled).toBe(false);
  await game.press('reset');
  expect(game.button('finish')).toBeUndefined();
  game.close();
});

function storageHarness({ initial, locks, afterWrite } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('galaxies:v1:31', initial);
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
    hook = usePuzzleStorage(
      userId,
      'galaxies',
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
  const key = 'galaxies:v1:31';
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
  const key = 'galaxies:v1:31';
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
  h.sync('galaxies:v1:10');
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
  store.save({ session_id: 23, regions: solution, score: 3 }, Date.now());
  store.save({ session_id: 24, regions: solution }, Date.now());
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending.map((item) => item.sessionId)).toEqual([24]);
  const key = 'game-replay:v1:31:galaxies:24';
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
    JSON.stringify({ session_id: 18, marks: [-2, ...blank.slice(1)] }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('galaxies:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'galaxies:v1:31';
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
  const key = 'game-replay:v1:31:galaxies:18';
  const first = { session_id: 18, regions: solution };
  const second = { session_id: 18, regions: alternate };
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
  old.store.current.save({ session_id: 42, regions: solution }, Date.now());
  act(() => {
    old.refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  const other = JSON.stringify({
    session_id: 18,
    marks: [1, ...blank.slice(1)],
  });
  h.disk.set('galaxies:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)[0]).toBe(1);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('galaxies:v1:31')).toBe(false);
  expect(h.disk.get('galaxies:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:galaxies:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(
    last.beginReplay({ session_id: 18, regions: solution }, false),
  ).toBeNull();
  last.clear(18);
  expect(h.disk.get('galaxies:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:galaxies:';
  const store = h.hook().store.current;
  store.save({ session_id: 18, regions: solution }, Date.now());
  const record = JSON.parse(h.disk.get(prefix + 18));
  const replacement = {
    ...record,
    payload: { session_id: 18, regions: alternate },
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
        payload: { session_id: id, regions: solution },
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

test('a Web Lock protects both replay creation and delayed receipt cleanup', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) =>
        new Promise((resolve) => queue.push(() => resolve(run()))),
    },
  });
  const key = 'game-replay:v1:31:galaxies:18';
  const create = h
    .hook()
    .beginReplay({ session_id: 18, regions: solution }, false);
  expect(h.disk.has(key)).toBe(false);
  await act(async () => queue.shift()());
  const resolve = await create;
  const done = resolve();
  const newer = JSON.stringify({
    ...JSON.parse(h.disk.get(key)),
    payload: { session_id: 18, regions: alternate },
  });
  h.disk.set(key, newer);
  await act(async () => queue.shift()());
  expect(await done).toBe(false);
  expect(h.disk.get(key)).toBe(newer);
  expect(h.hook().pending[0].payload.regions).toEqual(alternate);
  h.close();
});

test('read denial never authorizes overwriting or deleting another replay', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:galaxies:18';
  const other = 'unreadable';
  h.disk.set(key, other);
  h.blockReads();
  let resolve;
  act(() => {
    resolve = h
      .hook()
      .beginReplay({ session_id: 18, regions: solution }, false);
  });
  expect(h.disk.get(key)).toBe(other);
  act(() => {
    expect(resolve()).toBe(true);
  });
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().warning).toBe(true);
  h.close();
});

test('a cleared replay stays cleared while an unsaved submission can be recovered from memory', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:galaxies:18';
  const payload = { session_id: 18, regions: solution };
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
  h.sync('game-replay:v1:31:galaxies:22');
  const resolve = h.hook().beginReplay(payload, true);
  act(() => {
    expect(resolve()).toBe(true);
    h.hook().refresh();
  });
  expect(h.hook().pending).toEqual([]);
  h.close();
});

test('noncanonical replay JSON cannot replace a valid pending partition', () => {
  const h = storageHarness();
  const key = 'game-replay:v1:31:galaxies:18';
  const payload = { session_id: 18, regions: solution };
  h.hook().store.current.save(payload, Date.now());
  const raw = h.disk.get(key);
  for (const tampered of [
    raw.replace('"regions":', '"regions":null,"regions":'),
    raw.replace('[[0,', '[[0e0,'),
  ]) {
    expect(tampered).not.toBe(raw);
    h.disk.set(key, tampered);
    h.sync(key);
    expect(h.hook().pending).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  h.close();
});

test('a write followed immediately by a different tab’s write cannot claim its bytes', () => {
  const key = 'game-replay:v1:31:galaxies:18';
  const payload = { session_id: 18, regions: solution };
  const other = { session_id: 18, regions: alternate };
  const h = storageHarness({
    afterWrite: (disk, k, value) => {
      if (k === key)
        disk.set(k, JSON.stringify({ ...JSON.parse(value), payload: other }));
    },
  });
  const resolve = h.hook().beginReplay(payload, false);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(JSON.parse(h.disk.get(key)).payload).toEqual(other);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([other]);
  h.close();
});

test('a recovery queued behind a lock cannot consume a newer copy of the same answer', async () => {
  const queue = [];
  const h = storageHarness({
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  const key = 'game-replay:v1:31:galaxies:18';
  const payload = { session_id: 18, regions: solution };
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

test('a pending receipt clears only the draft present at submission, even on the menu', () => {
  const initial = JSON.stringify({ session_id: 18, marks: blank });
  const key = 'galaxies:v1:31';
  const h = storageHarness({ initial });
  const payload = { session_id: 18, regions: solution };
  h.hook().store.current.save(payload, Date.now());
  act(() => {
    h.hook().refresh();
  });
  const resolve = h.hook().beginReplay(payload, true);
  const newer = JSON.stringify({
    session_id: 18,
    marks: walls(master, alternate),
  });
  h.disk.set(key, newer);
  h.sync(key);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.get(key)).toBe(newer);
  expect(h.disk.has('game-replay:v1:31:galaxies:18')).toBe(false);
  h.hook().open(18);
  const accepted = h
    .hook()
    .beginReplay({ session_id: 18, regions: alternate }, false);
  act(() => {
    expect(accepted({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('a replaced or expired session cannot stay editable after the server refuses settlement', async () => {
  let left = 0;
  const game = renderGame({
    onResume: async () => ({ data: master, marks: walls(master, solution) }),
    onFinish: async () => ({ expired: true }),
    onLeave: () => left++,
  });
  await game.press('resume');
  await game.press('finish');
  expect(left).toBe(1);
  expect(game.edges()).toHaveLength(0);
  expect(game.button('start')).toBeDefined();
  game.close();
});

test('a manual retry cannot erase a replacement or recreate a replay resolved in another tab', () => {
  const key = 'game-replay:v1:31:galaxies:18';
  const payload = { session_id: 18, regions: solution };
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
  const store = createReplayStore(storage, 31, 'galaxies', now);
  expect(store.save({ session_id: 1, regions: solution }, 8900).ok).toBe(true);
  expect(store.save({ session_id: 2, regions: solution }, 9001, true).ok).toBe(
    false,
  );
  expect(
    store.save({ session_id: 3, regions: Array(10000).fill(1) }, 9000, true).ok,
  ).toBe(false);
  expect(store.list().value.map((r) => r.sessionId)).toEqual([1]);
  const prefix = 'game-replay:v1:31:galaxies:';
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
        payload: { session_id: id, regions: solution },
      }),
    );
  }
  disk.set(prefix + 6, '['.repeat(100000));
  disk.set('game-replay:v1:32:galaxies:1', 'untouched');
  expect(listUserPendingReplays(storage, 31, now)).toEqual({
    ok: true,
    value: [record],
  });
  expect([...disk.keys()]).toEqual([
    prefix + 1,
    'game-replay:v1:32:galaxies:1',
  ]);
});

test('receipt cleanup waiting for a lock retires with its account or component', async () => {
  for (const switchUser of [false, true]) {
    const queue = [];
    const h = storageHarness({
      initial: JSON.stringify({
        session_id: 18,
        marks: walls(master, solution),
      }),
      locks: {
        request: (_, run) =>
          new Promise((resolve) => queue.push(() => resolve(run()))),
      },
    });
    h.hook().open(18);
    const pending = h
      .hook()
      .beginReplay({ session_id: 18, regions: solution }, false);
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
