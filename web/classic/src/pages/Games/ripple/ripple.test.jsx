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
import golden from '../../../../../../pkg/ripple/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { RippleIcon } from '../common/GameIcons';
import {
  createReplayStore,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  analyze,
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
import RippleGame from './RippleGame';
import { usePuzzleStorage } from '../common/usePuzzleStorage';

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
const empty = { grid: session.clues, notes: blank(5) };
const solved = { grid: easy.solution, notes: blank(5) };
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

test('Ripple is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.ripple).toBeDefined();
  expect(GAME_ICONS.ripple).toBe(RippleIcon);
  expect(GAME_ORDER.filter((key) => key === 'ripple')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('ripple')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).ripple).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.ripple.name',
  });
});

test('all boundary seeds and 2048 complete boards per level agree with Go', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (const [i, size] of [5, 6, 7].entries()) {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const start = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - start;
      expect(puzzle.size).toBe(size);
      expect(validPuzzle(puzzle)).toBe(true);
      expect(verify(puzzle, solution)).toBe(true);
      expect(validReplay({ session_id: 17, grid: solution })).toBe(true);
      const groups = [],
        blanks = [];
      let given = 0;
      for (let r = 0; r < size; r++)
        for (let c = 0; c < size; c++) {
          const id = puzzle.regions[r][c],
            v = solution[r][c];
          (groups[id] ??= []).push(v);
          if (puzzle.clues[r][c]) {
            expect(puzzle.clues[r][c]).toBe(v);
            given++;
          } else {
            blanks[id] = (blanks[id] ?? 0) + 1;
          }
          for (let d = 1; d <= v; d++) {
            if (solution[r + d]?.[c] === v || solution[r][c + d] === v)
              throw Error('distance ' + seed);
          }
        }
      expect(blanks).toContain(1);
      for (const group of groups) {
        expect(group.length).toBeLessThanOrEqual(5);
        expect(group.sort()).toEqual(
          Array.from({ length: group.length }, (_, k) => k + 1),
        );
      }
      expect(
        groups.filter((g) => g.length >= 2).length / groups.length,
      ).toBeGreaterThanOrEqual(0.85);
      expect(given / (size * size)).toBeGreaterThanOrEqual(0.25);
      expect(given / (size * size)).toBeLessThanOrEqual(0.38);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(elapsed / 2048).toBeLessThan(0.3);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, '1', 1.5, 4]) expect(generate(level, 0)).toBeNull();
});

const stripes = {
  ...session,
  regions: blank(5).map((row, r) => row.fill(r)),
  clues: blank(5),
};
stripes.clues[0][0] = 1;

test('two legal completions of one puzzle work, changing a clue does not', async () => {
  const a = blank(5).map((row, r) => row.map((_, c) => 1 + ((r + c) % 5)));
  const b = blank(5).map((row, r) => row.map((_, c) => 1 + ((r + 2 * c) % 5)));
  for (const grid of [a, b]) {
    expect(verify(stripes, grid)).toBe(true);
    let sent;
    const g = renderGame({
      onResume: async () => ({
        data: stripes,
        marks: { grid, notes: blank(5) },
      }),
      onFinish: async (payload) => {
        sent = payload;
        return { data: receipt };
      },
    });
    await g.press('resume');
    await g.press('finish');
    expect(sent).toEqual({ session_id: 17, grid });
    expect(g.button('again')).toBeDefined();
    g.close();
  }
  const clues = structuredClone(stripes.clues);
  clues[0][1] = 2;
  expect(verify({ ...stripes, clues }, a)).toBe(true);
  expect(verify({ ...stripes, clues }, b)).toBe(false);

  const duplicate = structuredClone(a);
  duplicate[0][3] = 1;
  expect(analyze(stripes, duplicate).ripples.size).toBe(0);
  expect(verify(stripes, duplicate)).toBe(false);
  const regions = structuredClone(stripes.regions);
  regions[4][0] = 5;
  expect(validPuzzle({ ...stripes, regions })).toBe(true);
  expect(verify({ ...stripes, regions }, a)).toBe(false);
});

test('complete solutions allow diagonal 2s and a gap of two cells, but not one', () => {
  const grid = [
    [5, 2, 1, 3, 4],
    [2, 3, 4, 5, 1],
    [3, 4, 5, 1, 2],
    [1, 2, 3, 4, 5],
    [4, 5, 1, 2, 3],
  ];
  const clues = blank(5);
  clues[0][0] = 5;
  const puzzle = { ...stripes, clues };
  const transpose = (rows) => rows.map((_, c) => rows.map((row) => row[c]));
  const columns = { ...puzzle, regions: transpose(puzzle.regions) };
  expect(verify(puzzle, grid)).toBe(true);
  expect(verify(columns, transpose(grid))).toBe(true);
  // Swapping whole regions preserves each permutation. Only the two 2s
  // in the second column (second row after transposition) are too close.
  [grid[2], grid[3]] = [grid[3], grid[2]];
  expect(verify(puzzle, grid)).toBe(false);
  expect(verify(columns, transpose(grid))).toBe(false);
  expect(analyze(puzzle, grid).ripples).toEqual(new Set([1, 11]));
  expect(analyze(columns, transpose(grid)).ripples).toEqual(new Set([5, 7]));
});

test('the ripple radius includes exactly v cells on both axes, through walls', () => {
  for (const vertical of [false, true])
    for (let v = 1; v <= 5; v++) {
      const regions = blank(7).map((row, r) =>
        row.map((_, c) =>
          vertical ? 2 * r + Math.floor(c / 5) : 2 * c + Math.floor(r / 5),
        ),
      );
      const puzzle = { level: 3, size: 7, regions, clues: blank(7) };
      const grid = blank(7);
      grid[0][0] = v;
      for (const d of [v, v + 1]) {
        const r = vertical ? d : 0,
          c = vertical ? 0 : d;
        grid[r][c] = v;
        const { ripples, blocked, duplicates } = analyze(puzzle, grid);
        expect([...duplicates]).toEqual([]);
        expect(ripples).toEqual(new Set(d === v ? [0, 7 * r + c] : []));
        expect(blocked).toEqual(
          new Set(
            d === v
              ? Array.from(
                  { length: v - 1 },
                  (_, i) => (i + 1) * (vertical ? 7 : 1),
                )
              : [],
          ),
        );
        grid[r][c] = 0;
      }
    }
  const grid = structuredClone(stripes.clues);
  grid[0][4] = 1;
  expect(analyze(stripes, grid).duplicates).toEqual(new Set([0, 4]));
  expect(analyze(stripes, grid).ripples.size).toBe(0);
});

test('disconnected, missing, oversized regions and malformed clues fail closed', () => {
  for (const v of [null, '0', 0.5, -0, -1, 1, 4, 12, 25]) {
    const regions = structuredClone(stripes.regions);
    regions[0][0] = v;
    expect(validSession({ ...stripes, regions })).toBe(false);
  }
  for (const regions of [
    blank(5),
    null,
    [],
    Array(5),
    [[], ...blank(5).slice(1)],
    stripes.regions.map((row) => row.map((v) => v + 1)),
  ])
    expect(validSession({ ...stripes, regions })).toBe(false);
  for (const clues of [
    undefined,
    [],
    blank(5),
    easy.solution,
    [[1, 0, 1, 0, 0], ...blank(4)],
  ])
    expect(validSession({ ...session, clues })).toBe(false);
  for (const v of [-0, null, 1.5, 6, -1]) {
    const clues = structuredClone(session.clues);
    clues[0][0] = v;
    expect(verify({ ...session, clues }, easy.solution)).toBe(false);
  }
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'ripple',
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
  expect(validSession({ ...session, regions: Array(6) })).toBe(false);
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
  for (const bad of [null, '/', -1, -0, 1.5, 6, false, undefined]) {
    const grid = structuredClone(easy.solution);
    grid[3][3] = bad;
    expect(
      parseDraft({ session_id: 17, marks: { grid, notes: blank(5) } }),
    ).toBeNull();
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
    { ...empty, notes: blank(7) },
    { ...solved, notes: blank(5).map((row) => row.fill(1)) },
    { ...empty, extra: 1 },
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
        translation: { 'games.ripple.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <RippleGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock: () => ({ focus() {} }) },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'ripple-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.ripple.' + key) ||
          b.props['aria-label'] === 'games.ripple.' + key,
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

test('selection, number pad, pencil masks, clear and history share one draft', async () => {
  let latest;
  const g = renderGame({
    onProgress: (id, marks) => {
      expect(id).toBe(17);
      latest = marks;
    },
  });
  await g.press('start');
  const pad = () =>
    g.tree.root
      .findByProps({ className: 'ripple-pad' })
      .findAllByType('button');
  expect(g.cells()).toHaveLength(25);
  for (const [i, cell] of g.cells().entries()) {
    for (const [j, side] of [
      [i - 5, 'top'],
      [i % 5 ? i - 1 : -1, 'left'],
    ]) {
      const adjacent = g.cells()[j];
      const border =
        !!adjacent &&
        adjacent.props['data-region'] !== cell.props['data-region'];
      expect(cell.props['data-' + side]).toBe(border);
      if (border)
        expect(cell.props['data-color']).not.toBe(adjacent.props['data-color']);
    }
  }
  g.tap(session.clues.flat().findIndex(Boolean));
  expect(pad().every((b) => b.props.disabled)).toBe(true);
  g.key('Backspace');
  g.key('3');
  expect(latest).toEqual(empty);
  g.tap(1);
  g.key('ArrowDown');
  g.key('ArrowUp');
  expect(g.cells()[1].props.tabIndex).toBe(0);
  g.key('ArrowLeft');
  expect(g.cells()[0].props.tabIndex).toBe(0);
  await g.press('notes');
  g.key('2');
  g.key('5');
  expect(latest.notes[0][0]).toBe(18);
  expect(latest.grid[0][0]).toBe(0);
  g.key('2');
  expect(latest.notes[0][0]).toBe(16);
  await g.press('undo');
  expect(latest.notes[0][0]).toBe(18);
  await g.press('redo');
  await g.press('notes');
  act(() => pad()[3].props.onClick());
  expect(latest.grid[0][0]).toBe(4);
  expect(latest.notes[0][0]).toBe(0);
  g.key('Backspace');
  expect(latest).toEqual(empty);
  g.key('z', { ctrlKey: true });
  expect(latest.grid[0][0]).toBe(4);
  await g.press('clear');
  expect(g.button('redo').props.disabled).toBe(true);
  g.key('1');
  await g.press('reset');
  expect(latest).toEqual(empty);
  await g.press('undo');
  expect(latest.grid[0][0]).toBe(1);
  g.close();
});

test('each region has the correct pad and both fixed and entered conflicts light up', async () => {
  const { puzzle } = generate(2, 0);
  const g = renderGame({
    onResume: async () => ({ data: { session_id: 17, ...puzzle } }),
  });
  await g.press('resume');
  const id = puzzle.regions[0][2];
  const k = puzzle.regions.flat().filter((v) => v === id).length;
  g.tap(2);
  const pad = g.tree.root
    .findByProps({ className: 'ripple-pad' })
    .findAllByType('button');
  expect(pad.length).toBe(k + 1);
  g.key(String(k + 1));
  expect(g.cells()[2].props['data-value']).toBe(0);
  g.close();
  const clues = blank(5);
  clues[0][0] = 3;
  const h = renderGame({
    onResume: async () => ({ data: { ...stripes, clues } }),
  });
  await h.press('resume');
  h.tap(15);
  h.key('3');
  for (const i of [0, 15])
    expect(h.cells()[i].props['aria-invalid']).toBe(true);
  for (const i of [5, 10])
    expect(h.cells()[i].props['data-blocked']).toBe(true);
  h.key('Backspace');
  expect(
    h
      .cells()
      .some((cell) => cell.props['data-blocked'] || cell.props['aria-invalid']),
  ).toBe(false);
  h.close();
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
  expect(g.cells()[2].props['data-value']).toBe(easy.solution[0][2]);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(2);
  expect(g.cells()[2].props['data-value']).toBe(easy.solution[0][2]);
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
  if (initial !== undefined) disk.set('ripple:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'ripple', parseDraft, validReplay, config);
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
  const key = 'ripple:v1:31';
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
  const key = 'game-replay:v1:31:ripple:17';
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

test('a draft with an illegal cell is discarded on resume', async () => {
  const marks = structuredClone(empty);
  const fixed = session.clues.flat().findIndex(Boolean);
  marks.grid[Math.floor(fixed / 5)][fixed % 5] = 0;
  expect(validMarks(session, marks)).toBe(false);
  const { puzzle } = generate(2, 0);
  const invalid = { grid: puzzle.clues, notes: blank(6) };
  invalid.notes[0][2] = 16;
  expect(validMarks(puzzle, invalid)).toBe(false);
  let saved;
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onProgress: (_, grid) => {
      saved = grid;
    },
  });
  await g.press('resume');
  expect(saved).toEqual(empty);
  g.close();
});

test('a stale pending recovery cannot consume a replaced record or draft after waiting for a lock', async () => {
  const key = 'game-replay:v1:31:ripple:17';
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
  h.disk.set('ripple:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('ripple:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:ripple:17';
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
  const store = createReplayStore(storage, 31, 'ripple', () => now);
  const key = 'game-replay:v1:31:ripple:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:ripple:17';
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
    const other = createReplayStore(() => h.storage, 31, 'ripple');
    const key = 'game-replay:v1:31:ripple:17';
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
  const key = 'ripple:v1:31';
  const h = storageFixture(JSON.stringify({ session_id: 17, marks: empty }));
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, solved));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:ripple:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'ripple:v1:31';
  const replay = 'game-replay:v1:31:ripple:17';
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
      const newer = createReplayStore(() => h.storage, 31, 'ripple');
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
