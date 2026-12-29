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
import axios from 'axios';
import {
  accountId,
  contextUserId,
  requestGame,
  storedUserId,
  useGameAccount,
} from './request';
import { expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/fourwinds/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { FourwindsIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import { setUserData } from '../../../helpers/data';
import {
  analyze,
  emptyEdges,
  editDraft,
  rayTargets,
  parseDraft,
  validReplay,
  restoreMarks,
  publicBoard,
  validSession,
  validInfo,
  validState,
  generate,
  validPuzzle,
  validReceipt,
  validRewardView,
  verify,
} from './engine';
import FourwindsGame from './FourwindsGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test('matches Go at level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(validReplay({ session_id: 1, size: puzzle.size, ...solution })).toBe(
      true,
    );
    const total = puzzle.clues.flat().filter((v) => v >= 0).length;
    const analysis = analyze(puzzle, solution);
    expect(analysis).toMatchObject({
      solved: true,
      conflicts: new Set(),
      total,
      satisfied: total,
    });
    // Every server ray must also be drawable using the board's endpoint
    // selection, including arms that run beside another completed ray.
    let draft = { marks: emptyEdges(puzzle.size), history: [], future: [] };
    for (const { source, tip } of analysis.rays) {
      const current = analyze(puzzle, draft.marks);
      const target = rayTargets(puzzle, current, source).get(tip);
      expect(target).toBeDefined();
      draft = editDraft(draft, { type: 'ray', target });
    }
    expect(draft.marks).toEqual(solution);
  });
}

// The two diagonal ones can both reach either blank. All other cells
// are zero clues, so the choice of axis is the entire solution.
const session = {
  session_id: 18,
  level: 1,
  size: 5,
  clues: [
    [1, -1, 0, 0, 0],
    [-1, 1, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ],
};
const solution = { size: 5, ...emptyEdges(5) };
solution.hEdges[0][0] = solution.hEdges[1][0] = 1;
const alternate = { size: 5, ...emptyEdges(5) };
alternate.vEdges[0][0] = alternate.vEdges[0][1] = 1;
const blank = { board: publicBoard(session), ...emptyEdges(5) };
const solved = {
  board: blank.board,
  hEdges: solution.hEdges,
  vEdges: solution.vEdges,
};
const receipt = {
  session_id: 18,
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

const answer = { session_id: 18, ...solution };

test('both solutions pass without a witness, and both axes must respect each clue', () => {
  const puzzle = {
    ...session,
    get solution() {
      throw new Error('private witness');
    },
  };
  expect(verify(puzzle, solution)).toBe(true);
  expect(verify(puzzle, alternate)).toBe(true);
  expect(verify(puzzle, emptyEdges(5))).toBe(false);
  const over = emptyEdges(5);
  over.hEdges[0][0] = over.vEdges[0][0] = 1;
  expect(analyze(session, over)).toMatchObject({
    solved: false,
    valid: true,
    covered: 2,
    conflicts: new Set([0]),
  });
  const overlap = emptyEdges(5);
  overlap.hEdges[0][0] = overlap.vEdges[0][1] = 1;
  expect(verify(puzzle, overlap)).toBe(false);
  expect(analyze(puzzle, overlap).valid).toBe(false);
  const zero = structuredClone(solution);
  zero.hEdges[2][2] = 1;
  expect(verify(puzzle, zero)).toBe(false);
});

const lanes = {
  ...session,
  clues: Array.from({ length: 5 }, () => [4, -1, -1, -1, -1]),
};

test('rejects turns, disconnected segments, branches and extra links even with matching counts', () => {
  const rows = emptyEdges(5);
  rows.hEdges.forEach((row) => row.fill(1));
  expect(verify(lanes, rows)).toBe(true);
  const extra = structuredClone(rows);
  extra.vEdges[0][2] = 1;
  expect(analyze(lanes, extra)).toMatchObject({
    satisfied: 5,
    covered: 20,
    solved: false,
    valid: false,
  });
  const orphan = structuredClone(rows);
  orphan.hEdges[0][1] = 0;
  expect(analyze(lanes, orphan).valid).toBe(false);
  for (const y of [1, 2]) {
    const bend = emptyEdges(5);
    bend.hEdges[0].fill(1, 0, y);
    bend.vEdges[0][1] = 1;
    expect(analyze(lanes, bend).valid).toBe(false);
    expect(
      parseDraft({
        session_id: 18,
        marks: { board: publicBoard(lanes), ...bend },
      }),
    ).toBeNull();
  }
  const corner = emptyEdges(5);
  corner.hEdges[0][0] = corner.vEdges[0][0] = 1;
  expect(analyze(session, corner).valid).toBe(true);
});

test('a through cell can belong to one ray only, including at a crossing', () => {
  const p = structuredClone(lanes);
  p.clues[0] = [0, -1, 4, -1, -1];
  p.clues[1][0] = 3;
  expect(validPuzzle(p)).toBe(true);
  const lines = emptyEdges(5);
  lines.vEdges[0][2] = lines.vEdges[1][2] = 1;
  const vertical = analyze(p, lines);
  expect(vertical.valid).toBe(true);
  expect([...rayTargets(p, vertical, 5).keys()]).toEqual([6]);
  lines.hEdges[1].fill(1, 0, 3);
  expect(analyze(p, lines).valid).toBe(false);
});

test('four independent arms can meet at the same clue and cover the full row and column', () => {
  const p = structuredClone(lanes);
  p.clues = p.clues.map((_, y) =>
    y === 2 ? [-1, -1, 8, -1, -1] : [0, 0, -1, 0, 0],
  );
  const cross = emptyEdges(5);
  cross.hEdges[2].fill(1);
  cross.vEdges.forEach((row) => (row[2] = 1));
  expect(verify(p, cross)).toBe(true);
  expect(analyze(p, cross).rays.map((r) => r.tip)).toEqual([2, 14, 22, 10]);
  expect(validReplay({ session_id: 18, size: 5, ...cross })).toBe(true);
  cross.hEdges[0][1] = 1;
  expect(validReplay({ session_id: 18, size: 5, ...cross })).toBe(false);
});

test('only bounded integer clues and exact binary edge shapes enter drafts or submissions', () => {
  for (const patch of [
    { level: 2 },
    { level: '1' },
    { level: 0 },
    { size: 4 },
    { clues: [] },
    { clues: lanes.clues.slice(1) },
  ])
    expect(validPuzzle({ ...session, ...patch })).toBe(false);
  for (const value of [-2, -0, 1.5, 9, 0, NaN, true, null, '1', undefined]) {
    const puzzle = structuredClone(session);
    puzzle.clues[0][0] = value;
    expect(validPuzzle(puzzle)).toBe(false);
  }
  for (const id of [
    0,
    -1,
    '18',
    true,
    0.1,
    null,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(validSession({ ...session, session_id: id })).toBe(false);
    expect(validReplay({ ...answer, session_id: id })).toBe(false);
  }
  for (const axis of ['hEdges', 'vEdges']) {
    for (const value of [undefined, -1, -0, 2, 0.5, NaN, '1', true, null]) {
      const payload = structuredClone(answer);
      payload[axis][0][0] = value;
      expect(verify(session, payload)).toBe(false);
      expect(validReplay(payload)).toBe(false);
    }
    for (const bad of [
      null,
      [],
      solution[axis].slice(1),
      solution[axis].map((row) => [...row, 0]),
    ]) {
      expect(validReplay({ ...answer, [axis]: bad })).toBe(false);
      expect(verify(session, { ...solution, [axis]: bad })).toBe(false);
    }
  }
  expect(validReplay({ ...answer, solution })).toBe(false);
  expect(validReplay({ ...answer, ...emptyEdges(5) })).toBe(false);
  expect(
    parseDraft({ session_id: 18, marks: { ...solved, seed: 1 } }),
  ).toBeNull();
  expect(restoreMarks(session, solved)).toEqual({
    hEdges: solution.hEdges,
    vEdges: solution.vEdges,
  });
  expect(restoreMarks(lanes, solved)).toEqual(emptyEdges(5));
});

test('reward views accept disabled payouts and fractional coins but reject incomplete or unusable rules', () => {
  const rule = {
    daily_rewards: 0,
    min_seconds_per_coin: 0,
    tiers: [{ score: 2, coins: 0.01 }],
  };
  const progress = {
    earned_today: 0,
    plays_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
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
  for (const malformed of [
    null,
    { ...view, rule: null },
    { ...view, progress: null },
    { ...view, rule: undefined },
    { ...view, progress: undefined },
  ])
    expect(validRewardView(malformed)).toBe(false);
  const receipt = {
    ...view,
    session_id: 18,
    score: 1,
    best_score: 1,
    reward: 0,
    limited_by: '',
    progress: {
      ...progress,
      plays_today: 1,
      free_earned_today: 0,
      ip_free_earned_today: 0,
    },
  };
  const payload = { session_id: 18, ...solution };
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const patch of [
    { session_id: 19 },
    { score: 2, best_score: 2 },
    { best_score: 0 },
    { balance: -1 },
    { reward: -0 },
    { limited_by: 'unknown' },
    { detail: {} },
    { progress: { ...progress, seconds_today: undefined } },
    { progress: { ...receipt.progress, pending_reward: -0.5 } },
    { rule: { ...rule, tiers: [...rule.tiers, ...rule.tiers] } },
  ])
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'fourwinds')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'fourwinds').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).fourwinds).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.fourwinds.name',
  });
  expect(getGameLevelNames((k) => k).fourwinds).toEqual([
    'games.fourwinds.easy',
    'games.fourwinds.medium',
    'games.fourwinds.hard',
  ]);
  expect(GAME_ICONS.fourwinds).toBe(FourwindsIcon);
  expect(GAME_PAGES.fourwinds).toBeDefined();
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
        <FourwindsGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.fourwinds.' + key)),
    cell: (n) => tree.root.findByProps({ 'data-cell': n }),
    board: () => tree.root.findByProps({ role: 'grid' }),
    unmount: () => act(() => tree.unmount()),
  };
}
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
      return { data: receipt };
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
  expect(game.cell(1).props['aria-disabled']).toBe(true);
  expect(game.button('undo').props.disabled).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(sent).toEqual(Array(2).fill({ session_id: 18, ...solution }));
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('keyboard focus follows a restored answer through an offline retry and receipt', async () => {
  const doc = { body: {} };
  const game = mountGame(
    {
      onResume: async () => ({ data: session, marks: solved }),
      onFinish: async (_, { retry }) => {
        // Browsers blur the focused button when submission disables it.
        doc.activeElement = doc.body;
        return retry ? { data: receipt } : { network: true };
      },
    },
    {
      createNodeMock: ({ type, props }) =>
        type === 'button'
          ? {
              ownerDocument: doc,
              focus() {
                doc.activeElement = this;
              },
              label: props.children.at(-1),
            }
          : null,
    },
  );
  await act(async () => game.button('resume').props.onClick());
  const submit = doc.activeElement;
  expect(submit.label).toBe('games.fourwinds.finish');
  await act(async () => game.button('finish').props.onClick());
  expect(doc.activeElement).toBe(submit);
  await act(async () => game.button('retry').props.onClick());
  expect(doc.activeElement.label).toBe('games.fourwinds.again');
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
  expect(game.cell(1).props['aria-disabled']).toBe(false);
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual(['early']);
  await act(async () => game.button('finish').props.onClick());
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

function storageHarness({ initial, locks, getUserId } = {}) {
  const disk = new Map();
  if (initial !== undefined) disk.set('fourwinds:v1:31', initial);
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
    setItem: (key, value) => {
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
      'fourwinds',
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
  const key = 'fourwinds:v1:31';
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
  const key = 'fourwinds:v1:31';
  const old = h.hook();
  old.open(18);
  act(() => old.save(18, blank));
  const other = JSON.stringify({
    session_id: 18,
    marks: solved,
  });
  h.disk.set(key, other);
  act(() =>
    old.save(18, {
      ...blank,
      hEdges: alternate.hEdges,
      vEdges: alternate.vEdges,
    }),
  );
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
  h.sync('fourwinds:v1:10');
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
  const key = 'game-replay:v1:31:fourwinds:24';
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
    JSON.stringify({ session_id: 18, marks: { ...blank, vEdges: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('fourwinds:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'fourwinds:v1:31';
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
  const key = 'game-replay:v1:31:fourwinds:18';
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
  h.disk.set('fourwinds:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('fourwinds:v1:31')).toBe(false);
  expect(h.disk.get('fourwinds:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:fourwinds:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('fourwinds:v1:32')).toBe(other);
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

test('a changed HTTP account retires queued writes before React receives the storage event', async () => {
  let owner = 31;
  const queue = [];
  const h = storageHarness({
    getUserId: () => owner,
    locks: {
      request: (_, run) => new Promise((done) => queue.push(() => done(run()))),
    },
  });
  h.hook().open(18);
  h.hook().save(18, solved);
  const queued = h.hook().beginReplay({ session_id: 18, ...solution }, false);
  owner = 32;
  await act(async () => {
    for (const run of queue) run();
  });
  expect(await queued).toBeNull();
  expect(h.hook().unchanged()).toBe(false);
  expect(h.disk.size).toBe(0);
  h.close();
});

test('an explicit read limit cannot relax the puzzle record limit', () => {
  const storage = () => ({
    getItem: () => JSON.stringify({ data: 'x'.repeat(2048) }),
  });
  for (const key of ['fourwinds:v1:31', 'game-replay:v1:31:fourwinds:18']) {
    expect(readGameStorage(key, 4096, storage).ok).toBe(false);
  }
  expect(readGameStorage('user', 4096, storage).ok).toBe(true);
});

test('invalid contexts and throwing or revoked account objects cannot open a session', () => {
  const broken = {
    get id() {
      throw new Error('getter');
    },
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const user of [
    undefined,
    null,
    '31',
    [],
    { id: '31' },
    Object.create({ id: 31 }),
    {
      get id() {
        return 31;
      },
    },
    new Proxy({ id: 32 }, { get: () => 31 }),
    broken,
    revoked.proxy,
    new Proxy(
      { id: 31 },
      {
        get() {
          throw Error();
        },
      },
    ),
  ]) {
    expect(accountId(user)).toBeNull();
    expect(contextUserId([{ user }])).toBeNull();
  }
  expect(
    contextUserId([
      {
        get user() {
          throw new Error('retired');
        },
      },
    ]),
  ).toBeNull();
  expect(contextUserId(revoked.proxy)).toBeNull();
  expect(contextUserId([{ user: { id: 31 } }])).toBe(31);
});
test('invalid owners and late 401 responses cannot submit or clear another login', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let user = null;
  const storage = {
    getItem: () => user,
    removeItem: () => {
      user = null;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
  try {
    let dispatches = 0;
    const gate = Promise.withResolvers();
    const api = axios.create({
      adapter: async (config) => {
        dispatches++;
        expect(config.skipErrorHandler).toBe(true);
        expect(config.headers.get('New-API-User')).toBe('31');
        await gate.promise;
        throw { response: { status: 401 } };
      },
    });
    api.interceptors.request.use((config) => {
      config.headers.set('New-API-User', storedUserId());
      return config;
    });
    const submit = () =>
      requestGame(api, 31, (k) => k, '/api/game/fourwinds/submit', {
        body: answer,
      });
    for (const id of [null, {}, [31], '31', -1, 0, 1.1, 2 ** 53]) {
      user = JSON.stringify({ id });
      expect(storedUserId()).toBeNull();
      expect((await submit()).network).toBe(true);
    }
    user = '{"id":31}';
    const switched = submit();
    user = '{"id":32}';
    expect((await switched).network).toBe(true);
    expect(dispatches).toBe(0);
    user = '{"id":31}';
    const delayed = submit();
    await Promise.resolve();
    await Promise.resolve();
    expect(dispatches).toBe(1);
    user = '{"id":32}';
    gate.resolve();
    expect(await delayed).toEqual({
      network: true,
      error: 'games.fourwinds.changed',
    });
    expect(storedUserId()).toBe(32);
    user = '{"id":31}';
    expect((await submit()).auth).toBe(true);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('an owner reader that throws retires the request without sending it', async () => {
  let dispatched = false;
  const api = axios.create({
    adapter: async () => {
      dispatched = true;
      return { data: { success: true, data: {} }, status: 200, headers: {} };
    },
  });
  const result = await requestGame(api, 31, (key) => key, '/submit', {
    body: answer,
    getUserId: () => {
      throw new Error('storage revoked');
    },
  });
  expect(result).toEqual({
    error: 'games.fourwinds.changed',
    network: true,
  });
  expect(dispatched).toBe(false);
});

test('only a definite refusal can retire a pending submission', async () => {
  for (const [status, message, network] of [
    [400, 'invalid edges', false],
    [400, {}, true],
    [403, '  ', true],
    [408, 'timeout', true],
    [503, 'retry', true],
  ]) {
    const api = axios.create({
      headers: { 'New-API-User': '31' },
      adapter: async () => {
        throw { response: { status, data: { message } } };
      },
    });
    const result = await requestGame(api, 31, (key) => key, '/submit', {
      body: answer,
      getUserId: () => 31,
    });
    expect(result.network).toBe(network);
    expect(typeof result.error).toBe('string');
  }
});

test('offline starts and submissions offer a retry without claiming a spin occurred', async () => {
  const api = axios.create({
    adapter: async () => {
      throw new Error('offline');
    },
  });
  for (const [path, body] of [
    ['state', undefined],
    ['start', { level: 1 }],
    ['submit', answer],
    ['finish', answer],
  ]) {
    const result = await requestGame(
      api,
      31,
      (key) => key,
      '/api/game/fourwinds/' + path,
      {
        body,
        getUserId: () => 31,
      },
    );
    expect(result).toEqual({ error: '网络异常，请稍后重试', network: true });
  }
});

function memoryStorage(disk) {
  return {
    get length() {
      return disk.size;
    },
    key: (index) => [...disk.keys()][index],
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
}

test('the first mismatched account read retires a live board and preserves the original pending result', async () => {
  const disk = new Map([['user', '{"id":31}']]);
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: memoryStorage(disk),
  };
  const original = {};
  for (const [key, value] of Object.entries(globals)) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let tree, draft, account;
  function Board({ getUserId }) {
    draft = usePuzzleStorage(31, 'fourwinds', parseDraft, validReplay, {
      getUserId,
    });
    return <section />;
  }
  function Page() {
    account = useGameAccount(31);
    return account.owner === 31 ? (
      <Board key={account.epoch} getUserId={account.getUserId} />
    ) : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    const firstLogin = account.getUserId;
    const sessionStorage = memoryStorage(new Map());
    act(() => {
      for (const key of ['user', null]) {
        window.dispatchEvent(
          Object.assign(new Event('storage'), {
            key,
            newValue: null,
            storageArea: sessionStorage,
          }),
        );
      }
    });
    expect(firstLogin()).toBe(31);
    // A delayed storage event still retires the old login even though the
    // following write has already restored the original numeric ID.
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'user',
          newValue: '{"id":32}',
          storageArea: globals.localStorage,
        }),
      );
    });
    expect(firstLogin()).toBeNull();
    const originalLogin = account.getUserId;
    expect(originalLogin()).toBe(31);
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(account.getUserId()).toBe(31);
    expect(originalLogin()).toBeNull();
    // The app's own same-tab login event must work without a frame or
    // a later focus, input or network event to reveal the account change.
    act(() => setUserData({ id: 32 }));
    expect(tree.toJSON()).toBeNull();
    act(() => setUserData({ id: 31 }));
    expect(tree.toJSON()).not.toBeNull();
    draft.open(18);
    act(() => draft.save(18, solved));
    const resolve = await draft.beginReplay(answer, false);
    const key = 'game-replay:v1:31:fourwinds:18';
    const pending = disk.get(key);
    expect(JSON.parse(pending).payload).toEqual(answer);
    const sent = Promise.withResolvers();
    const response = Promise.withResolvers();
    const api = axios.create({
      headers: { 'New-API-User': '31' },
      adapter: () => {
        sent.resolve();
        return response.promise;
      },
    });
    const submit = requestGame(api, 31, (key) => key, '/submit', {
      body: answer,
      getUserId: account.getUserId,
    });
    await sent.promise;
    disk.set('user', '{"id":32}');
    await act(async () => {
      response.reject({ response: { status: 401 } });
      expect((await submit).network).toBe(true);
    });
    expect(tree.toJSON()).toBeNull();
    expect(await resolve({ clearDraft: true })).toBeNull();
    expect(disk.get('user')).toBe('{"id":32}');
    expect(disk.get(key)).toBe(pending);
    expect(JSON.parse(disk.get('fourwinds:v1:31')).marks).toEqual(solved);
    expect(disk.has('fourwinds:v1:32')).toBe(false);
    for (const raw of [
      '{"id":{}}',
      '{"id":[31]}',
      '{',
      '{"id":32}',
      '{"id":32,"id":31}',
      '{"id":31.0000000000000001}',
    ]) {
      disk.set('user', '{"id":31}');
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      expect(tree.toJSON()).not.toBeNull();
      disk.set('user', raw);
      act(() => {
        draft.unchanged();
      });
      expect(tree.toJSON()).toBeNull();
      expect(disk.get(key)).toBe(pending);
    }
    disk.set('user', '{"id":31}');
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user' }),
      );
    });
    expect(draft.pending.map((r) => r.payload)).toEqual([answer]);
    // Only the asynchronous HTTP interceptor observes B. By the time the
    // request transform runs, storage already contains A again.
    const preInterceptor = account.getUserId;
    let dispatched = false;
    const intercepted = axios.create({
      adapter: async () => {
        dispatched = true;
        throw { response: { status: 401 } };
      },
    });
    intercepted.interceptors.request.use((config) => {
      disk.set('user', '{"id":32}');
      config.headers.set('New-API-User', storedUserId());
      disk.set('user', '{"id":31}');
      return config;
    });
    await act(async () => {
      const result = await requestGame(intercepted, 31, (k) => k, '/submit', {
        body: answer,
        getUserId: preInterceptor,
      });
      expect(result.network).toBe(true);
    });
    expect(dispatched).toBe(false);
    expect(preInterceptor()).toBeNull();
    expect(account.getUserId()).toBe(31);
    expect(disk.get(key)).toBe(pending);
    disk.delete('user');
    act(() => {
      window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
    });
    expect(tree.toJSON()).toBeNull();
  } finally {
    act(() => tree?.unmount());
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'fourwinds',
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

test('an incomplete receipt keeps the original answer locked until a verified retry', async () => {
  const sent = [];
  const game = mountGame({
    onResume: async () => ({ data: session, marks: solved }),
    onFinish: async (payload) => {
      sent.push(payload);
      return {
        data: sent.length === 1 ? { ...receipt, progress: null } : receipt,
      };
    },
  });
  await act(async () => game.button('resume').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  expect(game.cell(1).props['aria-disabled']).toBe(true);
  expect(game.button('again')).toBeUndefined();
  await act(async () => game.button('retry').props.onClick());
  expect(game.button('again')).toBeDefined();
  expect(sent).toEqual([answer, answer]);
  game.unmount();
});

test('a same-tab A to B to A switch retires the first account epoch', () => {
  const disk = new Map([['user', '{"id":31}']]);
  const globals = {
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: memoryStorage(disk),
  };
  const original = {};
  for (const [key, value] of Object.entries(globals)) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let tree, account;
  function Page({ userId = 31 }) {
    account = useGameAccount(userId);
    return account.owner === userId ? <section /> : null;
  }
  try {
    act(() => {
      tree = create(<Page />);
    });
    const stale = account.getUserId;
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(stale()).toBeNull();
    const secondLogin = account.getUserId;
    expect(secondLogin()).toBe(31);
    // A fresh login with the same numeric ID also retires pending work.
    act(() => setUserData({ id: 31 }));
    expect(secondLogin()).toBeNull();
    expect(account.getUserId()).toBe(31);
    expect(tree.toJSON()).not.toBeNull();
    // React can see the new context before storage catches up. Returning
    // to the previous ID must not make callbacks from that login valid.
    const beforeContextChange = account.getUserId;
    act(() => tree.update(<Page userId={32} />));
    expect(tree.toJSON()).toBeNull();
    act(() => tree.update(<Page userId={31} />));
    expect(beforeContextChange()).toBeNull();
    expect(account.getUserId()).toBe(31);
  } finally {
    act(() => tree?.unmount());
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('keyboard can solve the alternate board, undo, redo and submit just the public edges', async () => {
  const sent = [];
  const game = mountGame({
    onStart: async (level) => ({ data: { ...session, level } }),
    onFinish: async (payload) => {
      sent.push(payload);
      return { data: receipt };
    },
  });
  await act(async () => game.button('start').props.onClick());
  const press = (i, key, extra = {}) =>
    act(() =>
      game.cell(i).props.onKeyDown({ key, preventDefault() {}, ...extra }),
    );
  expect(game.cell(0).props.tabIndex).toBe(0);
  press(0, ' ', { isComposing: true });
  press(0, 'Enter', { nativeEvent: { keyCode: 229 } });
  expect(game.cell(0).props['aria-selected']).toBe(false);
  press(0, 'Enter');
  expect(game.cell(1).props['data-target']).toBe(true);
  press(0, 'ArrowDown');
  expect(game.cell(5).props.tabIndex).toBe(0);
  press(5, ' ');
  expect(game.cell(0).props['data-done']).toBe(true);
  press(5, 'Delete');
  expect(game.cell(0).props['data-done']).toBeUndefined();
  act(() => game.button('undo').props.onClick());
  press(5, 'd');
  press(6, 'Enter');
  press(6, 'ArrowUp');
  press(1, ' ');
  expect(game.button('finish')).toBeDefined();
  act(() => game.button('reset').props.onClick());
  expect(game.button('finish')).toBeUndefined();
  act(() => game.button('undo').props.onClick());
  expect(game.button('finish')).toBeDefined();
  act(() => game.button('redo').props.onClick());
  expect(game.button('finish')).toBeUndefined();
  act(() => game.button('undo').props.onClick());
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual([{ session_id: 18, ...alternate }]);
  expect(game.cell(0).props['aria-disabled']).toBe(true);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('zero clues have no targets and excess coverage must be corrected before submission', async () => {
  let marks;
  const game = mountGame({
    onResume: async () => ({ data: session }),
    onProgress: (_, next) => {
      marks = next;
    },
  });
  await act(async () => game.button('resume').props.onClick());
  const click = (i) => act(() => game.cell(i).props.onClick({ detail: 0 }));
  click(2);
  expect(game.root.findAllByProps({ 'data-target': true })).toHaveLength(0);
  click(0);
  click(1);
  click(5);
  expect(game.cell(0).props['aria-invalid']).toBe(true);
  expect(game.button('finish')).toBeUndefined();
  click(1);
  expect(game.cell(0).props['aria-invalid']).toBe(false);
  click(6);
  click(1);
  expect(verify(session, marks)).toBe(true);
  expect(game.button('finish')).toBeDefined();
  game.unmount();
});

test('one pointer gesture sets a whole arm and late context menus never erase the next stroke', async () => {
  let marks;
  const released = [];
  const rect = { left: 25, top: 15, width: 250, height: 250 };
  const game = mountGame(
    {
      onResume: async () => ({ data: lanes }),
      onProgress: (_, next) => {
        marks = next;
      },
    },
    {
      createNodeMock: ({ props }) =>
        props.role === 'grid'
          ? {
              getBoundingClientRect: () => ({ ...rect }),
              setPointerCapture: (id) => {
                if (id === 9) throw new Error('capture lost');
              },
              releasePointerCapture: (id) => released.push(id),
            }
          : null,
    },
  );
  await act(async () => game.button('resume').props.onClick());
  const down = (cell, id, button = 0) =>
    act(() =>
      game
        .cell(cell)
        .props.onPointerDown({ pointerId: id, button, preventDefault() {} }),
    );
  const up = (id, x, y = 0) =>
    act(() =>
      game.board().props.onPointerUp({
        pointerId: id,
        button: 0,
        clientX: rect.left + x * 50 + 25,
        clientY: rect.top + y * 50 + 25,
      }),
    );
  const menu = () =>
    act(() => game.board().props.onContextMenu({ preventDefault() {} }));
  down(0, 1);
  down(10, 2);
  up(2, 4, 2);
  rect.left += 80;
  up(1, 4);
  expect(marks.hEdges[0]).toEqual([1, 1, 1, 1]);
  expect(marks.hEdges[2]).toEqual([0, 0, 0, 0]);
  act(() => game.button('undo').props.onClick());
  expect(marks).toEqual({ ...blank, board: publicBoard(lanes) });
  act(() => game.button('redo').props.onClick());
  down(2, 2);
  up(2, 2);
  expect(marks.hEdges[0]).toEqual([1, 1, 0, 0]);
  down(1, 3, 2);
  expect(marks.hEdges[0]).toEqual([0, 0, 0, 0]);
  down(0, 4);
  up(4, 3);
  menu();
  menu();
  expect(marks.hEdges[0]).toEqual([1, 1, 1, 0]);
  down(0, 5);
  act(() => game.board().props.onPointerCancel({ pointerId: 5 }));
  up(5, 4);
  down(0, 6);
  act(() => game.board().props.onLostPointerCapture({ pointerId: 6 }));
  up(6, 4);
  down(0, 7);
  act(() => game.board().props.onPointerMove({ pointerId: 7, buttons: 0 }));
  up(7, 4);
  down(0, 8);
  rect.width = 245;
  up(8, 4);
  down(0, 9);
  up(9, 4);
  act(() => game.cell(3).props.onClick({ detail: 1 }));
  expect(marks.hEdges[0]).toEqual([1, 1, 1, 0]);
  expect(released).toEqual([1, 2, 4, 5, 6, 7, 8]);
  down(0, 10);
  act(() => game.button('undo').props.onClick());
  up(10, 4);
  expect(marks.hEdges[0]).toEqual([0, 0, 0, 0]);
  game.unmount();
});
