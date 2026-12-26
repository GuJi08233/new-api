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
import vectors from '../../../../../../pkg/countryroad/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { CountryRoadIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage, strictPuzzle } from '../common/gameStorage';
import {
  analyze,
  emptyLinks,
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
import CountryRoadGame from './CountryRoadGame';

for (const { seed, puzzle, solution } of vectors.boards) {
  test('Go fixture level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      satisfied: puzzle.clues.length,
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
        const rooms = puzzle.clues.length;
        expect(rooms).toBeGreaterThanOrEqual(3 * (level + 1));
        const visible = puzzle.clues.filter(Boolean).length / rooms;
        expect(visible).toBeGreaterThanOrEqual(0.55);
        expect(visible).toBeLessThanOrEqual(0.7);
        const result = analyze(puzzle, solution);
        expect(result.solved, 'seed ' + seed).toBe(true);
        expect(result.count / (n * n)).toBeGreaterThanOrEqual(0.6);
        expect(result.count / (n * n)).toBeLessThanOrEqual(0.8);
        let turns = 0;
        const { hLinks: h, vLinks: v } = solution;
        for (let r = 0; r < n; r++)
          for (let c = 0; c < n; c++) {
            if ((h[r][c] || h[r][c - 1]) && (v[r]?.[c] || v[r - 1]?.[c]))
              turns++;
          }
        expect(turns).toBeGreaterThanOrEqual(2 * n);
        hash.update(JSON.stringify([puzzle, solution]));
      }
    }
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
    expect(elapsed / 3072).toBeLessThan(0.2);
  },
);

const session = {
  session_id: 18,
  level: 1,
  size: 6,
  regions: Array.from({ length: 6 }, () => [0, 1, 1, 1, 1, 1]),
  clues: [6, 0],
};
function rectangle(width) {
  const a = emptyLinks(6);
  for (let c = 0; c < width; c++) a.hLinks[0][c] = a.hLinks[5][c] = 1;
  for (let r = 0; r < 5; r++) a.vLinks[r][0] = a.vLinks[r][width] = 1;
  return a;
}
const solution = { size: 6, ...rectangle(2) };
const alternate = { size: 6, ...rectangle(5) };
const blank = { board: publicBoard(session), ...emptyLinks(6) };
const solved = { board: blank.board, ...rectangle(2) };
solved.hLinks[1][4] = 2;

test('two distinct valid loops and independent failures of each village rule', () => {
  expect(verify(session, solution)).toBe(true);
  expect(verify(session, alternate)).toBe(true);
  expect(verify(session, solved)).toBe(false);
  expect(analyze({ ...session, clues: [5, 0] }, solution)).toMatchObject({
    solved: false,
    excess: true,
  });
  const wide = {
    ...session,
    regions: session.regions.map(() => [0, 0, 1, 1, 1, 1]),
    clues: [8, 0],
  };
  expect(verify(wide, solution)).toBe(true);
  const blanks = analyze(wide, alternate);
  expect(blanks).toMatchObject({ solved: false, emptyPair: true });
  expect(blanks.conflicts.has(7) && blanks.conflicts.has(8)).toBe(true);
  expect(analyze(wide, blank).conflicts.size).toBe(0);
  const excluded = emptyLinks(6);
  excluded.hLinks[0].fill(2);
  expect(analyze(wide, excluded, true).emptyPair).toBe(true);
  const several = rectangle(2);
  several.hLinks[2][0] = 1;
  expect(analyze(session, several)).toMatchObject({
    branch: true,
    reentry: true,
    solved: false,
  });
  const missed = {
    ...session,
    regions: Array.from({ length: 6 }, () => Array(6).fill(0)),
    clues: [0, 0],
  };
  missed.regions[2][2] = 1;
  expect(analyze(missed, alternate).badRooms.has(1)).toBe(true);
  const two = rectangle(2);
  two.hLinks[1][4] = two.hLinks[2][4] = two.vLinks[1][4] = two.vLinks[1][5] = 1;
  expect(analyze(session, two)).toMatchObject({
    multiple: true,
    solved: false,
  });
  expect(validReplay({ session_id: 18, size: 6, ...two })).toBe(false);
});

test('village progress requires a connected path between both crossings', () => {
  const links = emptyLinks(6);
  links.hLinks[0][0] = links.hLinks[5][0] = 1;
  expect(analyze(session, links)).toMatchObject({
    crossings: [2, 2],
    satisfied: 0,
    solved: false,
    conflicts: new Set(),
  });
  for (const row of links.vLinks) row[0] = 1;
  expect(analyze(session, links).satisfied).toBe(1);
  for (const row of links.vLinks) row[1] = 1;
  expect(analyze(session, links)).toMatchObject({ satisfied: 2, solved: true });
  // Removing an interior edge keeps the visit and crossing counts unchanged.
  links.vLinks[2][0] = 0;
  expect(analyze(session, links)).toMatchObject({
    visits: [6, 6],
    crossings: [2, 2],
    satisfied: 1,
    solved: false,
  });
  links.vLinks[2][0] = 1;
  links.hLinks[2][3] = links.hLinks[3][3] = 1;
  links.vLinks[2][3] = links.vLinks[2][4] = 1;
  expect(analyze(session, links)).toMatchObject({
    multiple: true,
    satisfied: 0,
    solved: false,
  });
});

test('reject malformed inputs and stale boards, including sparse arrays, negative zero and invalid component labels', () => {
  for (const seed of [null, -1, -0, 2 ** 32, 1.5, NaN])
    expect(generate(1, seed)).toBeNull();
  for (const level of [null, 0, '2', 4]) expect(generate(level, 0)).toBeNull();
  for (const mutate of [
    (p) => (p.clues = [7, 0]),
    (p) => (p.clues = [6, 0, 0]),
    (p) => (p.clues[1] = -0),
    (p) => (p.regions[2][3] = 0),
    (p) => (p.regions[1][0] = -1),
    (p) => (p.regions[4][2] = 2),
    (p) => delete p.regions[2][2],
    (p) => p.regions[0].pop(),
    (p) => (p.size = 8),
  ]) {
    const p = structuredClone(session);
    mutate(p);
    expect(validPuzzle(p)).toBe(false);
    expect(verify(p, solution)).toBe(false);
  }
  for (const mutate of [
    (a) => a.vLinks[0].pop(),
    (a) => a.vLinks.push([]),
    (a) => a.hLinks[0].push(0),
    (a) => delete a.hLinks[1][0],
    (a) => (a.hLinks[2][0] = null),
    (a) => (a.hLinks[2][0] = -0),
    (a) => (a.hLinks[2][1] = 2),
    (a) => (a.vLinks[3][1] = '0'),
    (a) => (a.vLinks[0][0] = 0),
  ]) {
    const a = structuredClone(solution);
    mutate(a);
    expect(verify(session, a)).toBe(false);
    expect(validReplay({ session_id: 18, ...a })).toBe(false);
  }
  expect(strictPuzzle('countryroad')).toBe(true);
  expect(parseDraft({ session_id: 18, marks: solved })).toBeTruthy();
  expect(
    parseDraft({ session_id: 18, marks: { ...solved, seed: 9 } }),
  ).toBeNull();
  expect(restoreMarks({ ...session, clues: [4, 0] }, solved)).toEqual(
    emptyLinks(6),
  );
  expect(validReplay({ session_id: 18, ...solution, detail: {} })).toBe(false);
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
  expect(GAME_ORDER.filter((k) => k === 'countryroad')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'countryroad').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).countryroad).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.countryroad.name',
  });
  expect(getGameLevelNames((k) => k).countryroad).toEqual([
    'games.countryroad.easy',
    'games.countryroad.medium',
    'games.countryroad.hard',
  ]);
  expect(GAME_ICONS.countryroad).toBe(CountryRoadIcon);
  expect(GAME_PAGES.countryroad).toBeDefined();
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
        <CountryRoadGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.countryroad.' + key)),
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
    clientX: x + 10,
    clientY: y + 20,
    button: 0,
    pointerId: 3,
    preventDefault() {},
    currentTarget: {
      focus() {},
      getBoundingClientRect: () => ({
        left: 10,
        top: 20,
        width: 600,
        height: 600,
      }),
    },
  });
  const click = () =>
    act(() => {
      game.board().onPointerDown(event(100, 50));
      game.board().onPointerUp(event(100, 50));
    });
  click();
  expect(marks.hLinks[0][0]).toBe(1);
  click();
  expect(marks.hLinks[0][0]).toBe(0);
  act(() => game.board().onContextMenu(event(100, 50)));
  expect(marks.hLinks[0][0]).toBe(2);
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
  expect(game.root.findByProps({ 'data-clue': 0 }).props['data-state']).toBe(
    'good',
  );
  act(() => game.button('undo').props.onClick());
  expect(marks.vLinks).toEqual(blank.vLinks);
  expect(marks.hLinks[0][0]).toBe(2);
  act(() => game.button('redo').props.onClick());
  expect(marks.hLinks[5][1]).toBe(1);
  act(() => game.button('reset').props.onClick());
  expect(marks).toEqual(blank);
  act(() => {
    game.board().onPointerDown(event(50, 50));
    game.board().onPointerCancel({ pointerId: 3 });
    game.board().onPointerUp(event(250, 50));
  });
  expect(marks).toEqual(blank);
  act(() => game.button('fit').props.onClick());
  expect(game.board().style.minWidth).toBe(0);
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
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'])
    for (let i = 0; i < 5; i++) press(key, true);
  press('ArrowDown');
  press('x');
  press('ArrowRight');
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

function storageHarness({ initial, locks, afterWrite } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('countryroad:v1:31', initial);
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
      'countryroad',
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
  const key = 'countryroad:v1:31';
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
  const key = 'countryroad:v1:31';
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
  h.sync('countryroad:v1:10');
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
  const key = 'game-replay:v1:31:countryroad:24';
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
    expect(JSON.parse(h.disk.get('countryroad:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'countryroad:v1:31';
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
  const key = 'game-replay:v1:31:countryroad:18';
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
  h.disk.set('countryroad:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('countryroad:v1:31')).toBe(false);
  expect(h.disk.get('countryroad:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:countryroad:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('countryroad:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:countryroad:';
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
  const key = 'game-replay:v1:31:countryroad:18';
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
  const key = 'game-replay:v1:31:countryroad:18';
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
      game: 'countryroad',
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
