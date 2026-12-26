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
import vectors from '../../../../../../pkg/stitches/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { StitchesIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import {
  analyze,
  generate,
  validPuzzle,
  validRewardView,
  verify,
} from './engine';
import { publicBoard, parseDraft, restoreMarks, validReplay } from './draft';
import StitchesGame from './StitchesGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test(
    'exact Go puzzle and answer, level ' + puzzle.level + ' seed ' + seed,
    () => {
      expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
      expect(analyze(puzzle, solution)).toMatchObject({
        solved: true,
        conflicts: new Set(),
        satisfied: solution.length,
        total: solution.length,
        rows: puzzle.rowCounts,
        cols: puzzle.colCounts,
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
        expect(solution.length * 5).toBeGreaterThanOrEqual(n * n);
        expect(solution.length * 2).toBeLessThan(n * n);
        const horizontal = solution.filter(([r, , y]) => r === y).length;
        expect(
          Math.min(horizontal, solution.length - horizontal),
        ).toBeGreaterThanOrEqual(2);
        const seams = new Map();
        for (const [r, row] of puzzle.regions.entries()) {
          for (const [c, u] of row.entries()) {
            for (const v of [row[c + 1], puzzle.regions[r + 1]?.[c]]) {
              if (v === undefined || u === v) continue;
              const key = [Math.min(u, v), Math.max(u, v)].join(',');
              seams.set(key, (seams.get(key) || 0) + 1);
            }
          }
        }
        expect(seams.size).toBe(solution.length);
        expect(
          [...seams.values()].filter((v) => v >= 2).length * 2,
        ).toBeGreaterThanOrEqual(seams.size);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(elapsed / 4096).toBeLessThan(0.3);
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  },
);

const session = {
  session_id: 18,
  level: 1,
  size: 5,
  regions: Array.from({ length: 5 }, () => [0, 1, 2, 3, 4]),
  rowCounts: [2, 2, 2, 2, 0],
  colCounts: [1, 2, 2, 2, 1],
};
const solution = {
  size: 5,
  stitches: [
    [0, 0, 0, 1],
    [1, 1, 1, 2],
    [2, 2, 2, 3],
    [3, 3, 3, 4],
  ],
};
const alternate = {
  size: 5,
  stitches: [
    [3, 0, 3, 1],
    [2, 1, 2, 2],
    [1, 2, 1, 3],
    [0, 4, 0, 3],
  ],
};
const blank = { board: publicBoard(session), stitches: [], dots: [] };
const solved = { ...blank, stitches: solution.stitches, dots: [24] };

test('any matching works, including reversed endpoints, but arithmetic cannot hide a repeated patch pair or hole', () => {
  const [a, b, c, d] = solution.stitches;
  expect(verify(session, solution.stitches)).toBe(true);
  expect(verify(session, alternate.stitches)).toBe(true);
  const repeated = analyze({ ...session, colCounts: [2, 2, 1, 2, 1] }, [
    a,
    [1, 0, 1, 1],
    c,
    d,
  ]);
  expect(repeated).toMatchObject({
    solved: false,
    duplicate: true,
    overlap: false,
    excess: false,
    satisfied: 2,
    total: 4,
    conflicts: new Set([0, 1, 5, 6]),
  });
  expect(analyze(session, [a, [0, 1, 0, 2]])).toMatchObject({
    solved: false,
    overlap: true,
    duplicate: false,
    excess: true,
    rows: [3, 0, 0, 0, 0],
    cols: [1, 1, 1, 0, 0],
    conflicts: new Set([0, 1, 2]),
  });
  for (const bad of [
    null,
    [],
    [a, b, c],
    [a, a, c, d],
    [a, [0, 1, 0, 0], c, d],
    ...[
      [0, 0, 1, 0],
      [0, 0, 0, 2],
      [0, 0, 1, 1],
      [0, 0, 0, 0],
      [0, 0, 0, 5],
      [0, 0, 0],
      [0, 0, 0, 1, 0],
      [4, 0, 4, 1],
      ...[-1, -0, 0.5, Infinity, NaN, null, '0', false, undefined].map((v) => [
        v,
        0,
        0,
        1,
      ]),
    ].map((edge) => [edge, b, c, d]),
  ])
    expect(verify(session, bad)).toBe(false);
});

test('disconnected patches, bad counts, stale notes and forged receipts are discarded', () => {
  for (const bad of [
    { size: 7 },
    { level: '1' },
    { regions: [] },
    { regions: [[], ...session.regions.slice(1)] },
    { regions: session.regions.map(() => [0, 1, 2, 3, 0]) },
    { regions: session.regions.map(() => [0, 1, 2, 3, -0]) },
    { rowCounts: [2, 2, 2, 2] },
    { colCounts: [1, 2, 2, 2, 2] },
    { rowCounts: [1, 6, 1, 0, 0] },
  ]) {
    expect(validPuzzle({ ...session, ...bad })).toBe(false);
  }
  for (const seed of [-0, -1, 2 ** 32, NaN, 1.2, '2'])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, '1', 1.5]) expect(generate(level, 0)).toBeNull();
  expect(restoreMarks(session, solved)).toEqual({
    stitches: solution.stitches,
    dots: [24],
  });
  for (const bad of [
    { dots: [0] },
    { dots: [24, 24] },
    { dots: [25] },
    { dots: [null] },
    { stitches: [[0, 0, 1, 0]] },
    {
      stitches: [
        [0, 0, 0, 1],
        [0, 1, 0, 0],
      ],
    },
    { seed: 1 },
    { board: { ...blank.board, detail: {} } },
    { board: generate(1, 0).puzzle },
  ]) {
    expect(restoreMarks(session, { ...solved, ...bad })).toEqual({
      stitches: [],
      dots: [],
    });
  }
  expect(validReplay({ session_id: 18, ...solution })).toBe(true);
  for (const bad of [
    { session_id: 0 },
    { session_id: '18' },
    { size: 6 },
    { stitches: [] },
    {
      stitches: [
        [0, 0, 0, 1],
        [0, 1, 0, 2],
      ],
    },
    { dots: [] },
    { level: 1 },
    { score: 2 },
  ]) {
    expect(validReplay({ session_id: 18, ...solution, ...bad })).toBe(false);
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
  expect(GAME_ORDER.filter((k) => k === 'stitches')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'stitches').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).stitches).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.stitches.name',
  });
  expect(getGameLevelNames((k) => k).stitches).toEqual([
    'games.stitches.easy',
    'games.stitches.medium',
    'games.stitches.hard',
  ]);
  expect(GAME_ICONS.stitches).toBe(StitchesIcon);
  expect(GAME_PAGES.stitches).toBeDefined();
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
        <StitchesGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.stitches.' + key)),
    edge: (a, b) => tree.root.findByProps({ 'data-edge': a + '-' + b }),
    cell: (i) => tree.root.findByProps({ 'data-cell': i }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('clicking a boundary and choosing its endpoints share one reversible stitch, with live row and pair feedback', async () => {
  let marks;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onProgress: (_, v) => {
      marks = v;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const click = (i) => act(() => game.cell(i).props.onClick());
  const edge = (a, b) => act(() => game.edge(a, b).props.onClick());
  const key = (i, key, shiftKey = false) =>
    act(() =>
      game.cell(i).props.onKeyDown({ key, shiftKey, preventDefault() {} }),
    );
  const command = (cmd) => act(() => game.button(cmd).props.onClick());
  const row = (i) =>
    game.root.findAllByProps({ className: 'stitches-count stitches-row' })[i]
      .props;
  expect(marks).toEqual(blank);
  act(() => game.cell(0).props.onContextMenu({ preventDefault() {} }));
  expect(marks.dots).toEqual([0]);
  edge(0, 1);
  expect(marks.stitches).toEqual([[0, 0, 0, 1]]);
  expect(marks.dots).toEqual([]);
  expect(row(0)['data-state']).toBe('met');
  expect(
    game.root
      .findByProps({ className: 'stitches-board' })
      .findAllByType('circle'),
  ).toHaveLength(2);
  command('undo');
  expect(marks.dots).toEqual([0]);
  command('redo');
  click(1);
  click(0);
  expect(marks.stitches).toEqual([]);
  click(0);
  click(5);
  expect(marks.stitches).toEqual([]);
  key(5, 'Escape');
  click(0);
  click(1);
  expect(marks.stitches).toEqual([[0, 0, 0, 1]]);
  edge(5, 6);
  expect(game.cell(0).props['data-conflict']).toBe(true);
  expect(game.cell(5).props['data-conflict']).toBe(true);
  expect(
    game.root.findByProps({ className: 'stitches-status' }).children[0]
      .children,
  ).toContain('games.stitches.duplicate');
  edge(5, 6);
  key(1, 'ArrowRight', true);
  expect(row(0)['data-count']).toBe(3);
  expect(row(0)['data-state']).toBe('excess');
  expect(game.cell(2).props.tabIndex).toBe(0);
  expect(
    game.root.findByProps({ className: 'stitches-status' }).children[0]
      .children,
  ).toContain('games.stitches.overlap');
  key(2, 'x');
  expect(marks.dots).toEqual([]);
  act(() =>
    game.root
      .findByProps({ className: 'stitches-stage' })
      .props.onKeyDown({ ctrlKey: true, key: 'z', preventDefault() {} }),
  );
  expect(game.cell(1).props['data-conflict']).toBe(false);
  key(2, 'x');
  expect(marks.dots).toEqual([2]);
  expect(game.button('redo').props.disabled).toBe(true);
  click(3);
  expect(game.cell(3).props['aria-pressed']).toBe(true);
  command('undo');
  expect(game.cell(3).props['aria-pressed']).toBe(false);
  command('redo');
  command('markMode');
  click(24);
  expect(marks.dots).toEqual([2, 24]);
  command('reset');
  expect(marks).toEqual(blank);
  command('undo');
  expect(marks.dots).toEqual([2, 24]);
  game.unmount();
});

test('a narrow board keeps the whole grid reachable and the overview read-only', async () => {
  const { puzzle, solution } = generate(3, 42);
  let saved;
  const game = mountGame(
    {
      onResume: async () => ({ data: { ...puzzle, session_id: 18 } }),
      onProgress: (_, marks) => {
        saved = marks;
      },
    },
    {
      createNodeMock: (node) =>
        node.props.className === 'stitches-scroll'
          ? { clientWidth: 320 }
          : null,
    },
  );
  await act(async () => game.button('resume').props.onClick());
  const cloth = () => game.root.findByProps({ className: 'stitches-cloth' });
  expect(cloth().props.style['--min']).toBe('440px');
  const [r, c, y, x] = solution[0];
  const edge = () => game.edge(r * 9 + c, y * 9 + x);
  act(() => game.button('overview').props.onClick());
  expect(game.cell(80).props.disabled).toBe(true);
  expect(edge().props.pointerEvents).toBe('none');
  act(() => edge().props.onClick());
  expect(saved.stitches).toEqual([]);
  act(() => game.button('back').props.onClick());
  expect(game.cell(80).props.disabled).toBe(false);
  act(() => edge().props.onClick());
  expect(saved.stitches).toEqual([solution[0]]);
  game.unmount();
});

test('keyboard-only solving accepts an alternate placement and never submits local dots or the full board', async () => {
  const sent = [];
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (payload) => {
      sent.push(payload);
      return { data: { session_id: 18, score: 1, reward: 0 } };
    },
  });
  await act(async () => game.button('start').props.onClick());
  const key = (i, key) =>
    act(() => game.cell(i).props.onKeyDown({ key, preventDefault() {} }));
  key(24, 'x');
  for (const [r, c, y, x] of alternate.stitches) {
    key(r * 5 + c, ' ');
    key(r * 5 + c, x > c ? 'ArrowRight' : 'ArrowLeft');
    key(y * 5 + x, 'Enter');
  }
  expect(
    game.root.findByProps({ className: 'stitches-status' }).props['data-state'],
  ).toBe('good');
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual([{ session_id: 18, ...alternate }]);
  expect(game.button('again')).toBeDefined();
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
  if (initial !== undefined) disk.set('stitches:v1:31', initial);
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
      'stitches',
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
  const key = 'stitches:v1:31';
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
  const key = 'stitches:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() => old.save(18, { ...blank, stitches: alternate.stitches }));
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
  h.sync('stitches:v1:10');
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
  const key = 'game-replay:v1:31:stitches:24';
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
    JSON.stringify({ session_id: 18, marks: { ...blank, stitches: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('stitches:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'stitches:v1:31';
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
  const key = 'game-replay:v1:31:stitches:18';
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
  h.disk.set('stitches:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('stitches:v1:31')).toBe(false);
  expect(h.disk.get('stitches:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:stitches:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('stitches:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:stitches:';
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
  const key = 'game-replay:v1:31:stitches:18';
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
  const key = 'game-replay:v1:31:stitches:18';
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
      game: 'stitches',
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
