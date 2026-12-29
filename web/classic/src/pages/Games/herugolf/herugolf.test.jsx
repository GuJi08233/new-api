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
import { parse } from 'postcss';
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
import vectors from '../../../../../../pkg/herugolf/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { HerugolfIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { readGameStorage } from '../common/gameStorage';
import { setUserData } from '../../../helpers/data';
import {
  analyze,
  emptyGrid,
  emptyPaths,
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
import HerugolfGame from './HerugolfGame';

for (const { puzzle, seed, solution } of vectors.boards) {
  test('matches Go at level ' + puzzle.level + ' seed ' + seed, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(
      validReplay({ size: puzzle.size, session_id: 18, paths: solution }),
    ).toBe(true);
    const paths = emptyPaths(puzzle);
    for (const [i, path] of solution.entries()) {
      for (const point of path.slice(1)) {
        const choices = analyze(puzzle, paths).targets[i];
        expect(choices.size).toBeLessThanOrEqual(4);
        expect(choices.has(point[0] * puzzle.size + point[1])).toBe(true);
        paths[i].push(point);
      }
    }
    expect(analyze(puzzle, paths).conflicts.size).toBe(0);
  });
}

const session = {
  session_id: 18,
  level: 1,
  size: 5,
  balls: [
    { r: 0, c: 0, value: 2 },
    { r: 2, c: 2, value: 2 },
  ],
  holes: [
    { r: 0, c: 2 },
    { r: 2, c: 0 },
  ],
  water: emptyGrid(5),
};
session.water[0][1] = 1;
const solution = {
  size: 5,
  paths: [
    [
      [0, 0],
      [0, 2],
    ],
    [
      [2, 2],
      [2, 0],
    ],
  ],
};
const alternate = {
  size: 5,
  paths: [
    [
      [0, 0],
      [2, 0],
    ],
    [
      [2, 2],
      [0, 2],
    ],
  ],
};
const blank = { board: publicBoard(session), paths: emptyPaths(session) };
const solved = { board: blank.board, paths: solution.paths };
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

test('course markings stay legible on grass and water under cell highlights', async () => {
  const css = parse(
    await Bun.file(new URL('./herugolf.css', import.meta.url)).text(),
  );
  const themes = [];
  const overlays = ['#00000000'];
  css.walkRules(/\.herugolf-board$/, (rule) => {
    const palette = {};
    rule.walkDecls(/^--/, ({ prop, value }) => (palette[prop] = value));
    themes.push(palette);
  });
  css.walkRules(/^\.herugolf-board \[/, (rule) => {
    rule.walkDecls('background', ({ value }) => overlays.push(value));
  });
  expect(themes).toHaveLength(2);
  for (const overlay of overlays) {
    const [r, g, b, a] = Buffer.from(overlay.slice(1), 'hex');
    const luminance = (color) => {
      const channels = [...Buffer.from(color.slice(1), 'hex')];
      const linear = channels.map((base, i) => {
        const v = (base + ([r, g, b][i] - base) * (a / 255)) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    for (const theme of themes) {
      for (const surface of ['--grass', '--pool']) {
        const marks =
          surface === '--pool' ? ['--wave'] : ['--flag', '--target'];
        for (const mark of [...marks, '--stroke', '--active']) {
          const x = luminance(theme[mark]);
          const y = luminance(theme[surface]);
          const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
          expect(
            ratio,
            mark + ' on ' + surface + ' under ' + overlay,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  }
});

test('game center has one puzzle entry, three levels, custom badge and lazy page', () => {
  expect(GAME_ORDER.filter((k) => k === 'herugolf')).toHaveLength(1);
  expect(
    GAME_SECTIONS.flatMap((section) =>
      section.games.filter((k) => k === 'herugolf').map(() => section.key),
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).herugolf).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.herugolf.name',
  });
  expect(getGameLevelNames((k) => k).herugolf).toEqual([
    'games.herugolf.easy',
    'games.herugolf.medium',
    'games.herugolf.hard',
  ]);
  expect(GAME_ICONS.herugolf).toBe(HerugolfIcon);
  expect(GAME_PAGES.herugolf).toBeDefined();
});

function mountGame(props, options) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: {
      en: {
        translation: { 'games.herugolf.cell': '{{row}}, {{col}}, {{state}}' },
      },
    },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <HerugolfGame ready symbol='◈' {...props} />
      </I18nextProvider>,
      options,
    );
  });
  return {
    root: tree.root,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((node) => node.children.includes('games.herugolf.' + key)),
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
  if (initial !== undefined) disk.set('herugolf:v1:31', initial);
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
      'herugolf',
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
  const key = 'herugolf:v1:31';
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
  const key = 'herugolf:v1:31';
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
      paths: alternate.paths,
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
  h.sync('herugolf:v1:10');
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
  const key = 'game-replay:v1:31:herugolf:24';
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
    JSON.stringify({ session_id: 18, marks: { ...blank, paths: [[-2]] } }),
  ]) {
    const h = storageHarness({ initial });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(18)).toBeNull();
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('herugolf:v1:31'))).toEqual({
      session_id: 18,
      marks: blank,
    });
    h.close();
  }
});

test('a queued cross-tab write rechecks the latest notes and cannot revive a cleared game', () => {
  const queue = [];
  const key = 'herugolf:v1:31';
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
  const key = 'game-replay:v1:31:herugolf:18';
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
  h.disk.set('herugolf:v1:32', other);
  h.account(32);
  expect(h.hook().pending).toEqual([]);
  expect(h.hook().open(18)).toEqual(solved);
  expect(old.open(18)).toBeNull();
  expect(old.unchanged()).toBe(false);
  act(() => {
    queued.shift()();
    old.clear(18);
  });
  expect(h.disk.has('herugolf:v1:31')).toBe(false);
  expect(h.disk.get('herugolf:v1:32')).toBe(other);
  h.sync('game-replay:v1:32:starbattle:18');
  h.sync('game-replay:v1:31:herugolf:18');
  expect(h.hook().revision).toBe(0);
  const last = h.hook();
  h.close();
  expect(last.beginReplay({ session_id: 18, ...solution }, false)).toBeNull();
  last.clear(18);
  expect(h.disk.get('herugolf:v1:32')).toBe(other);
});

test('replay events replace equal timestamps and oversized or hostile metadata cannot block recovery', () => {
  const h = storageHarness();
  const prefix = 'game-replay:v1:31:herugolf:';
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
  const key = 'game-replay:v1:31:herugolf:18';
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
  const key = 'game-replay:v1:31:herugolf:18';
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
      game: 'herugolf',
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

test('a confirmed retry clears the last disk draft and unsaved moves after quota failure', () => {
  const h = storageHarness({
    initial: JSON.stringify({ session_id: 18, marks: blank }),
  });
  try {
    h.hook().open(18);
    h.fail();
    h.fillQuota();
    act(() => {
      h.hook().save(18, solved);
      expect(h.hook().beginReplay(answer, false)).toBeFunction();
      h.hook().leave();
    });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
    expect(h.disk.has('game-replay:v1:31:herugolf:18')).toBe(false);
    expect(JSON.parse(h.disk.get('herugolf:v1:31')).marks).toEqual(blank);
    act(() => {
      const resolve = h.hook().beginReplay(answer, true);
      expect(resolve({ clearDraft: true })).toBe(true);
      h.hook().refresh();
    });
    expect(h.hook().pending).toHaveLength(0);
    expect(h.disk.has('herugolf:v1:31')).toBe(false);
    expect(h.hook().open(18)).toBeNull();
  } finally {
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
  for (const key of ['herugolf:v1:31', 'game-replay:v1:31:herugolf:18']) {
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
      requestGame(api, 31, (k) => k, '/api/game/herugolf/submit', {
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
      error: 'games.herugolf.changed',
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
    error: 'games.herugolf.changed',
    network: true,
  });
  expect(dispatched).toBe(false);
});

test('only a definite refusal can retire a pending submission', async () => {
  for (const [status, message, network] of [
    [400, 'invalid paths', false],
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
    draft = usePuzzleStorage(31, 'herugolf', parseDraft, validReplay, {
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
    const key = 'game-replay:v1:31:herugolf:18';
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
    expect(JSON.parse(disk.get('herugolf:v1:31')).marks).toEqual(solved);
    expect(disk.has('herugolf:v1:32')).toBe(false);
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
    // The shared interceptor skips injection if storage is inaccessible.
    // Its one failed read must not be masked by a prefilled account header.
    const beforeDenial = account.getUserId;
    const denied = axios.create({
      adapter: async () => {
        dispatched = true;
        return { data: { success: true } };
      },
    });
    denied.interceptors.request.use((config) => {
      const uid = storedUserId({
        getItem() {
          throw new Error('storage unavailable');
        },
      });
      if (uid) config.headers.set('New-API-User', uid);
      return config;
    });
    await act(async () => {
      const result = await requestGame(denied, 31, (k) => k, '/submit', {
        body: answer,
        getUserId: beforeDenial,
      });
      expect(result.error).toBe('games.herugolf.changed');
    });
    expect(dispatched).toBe(false);
    expect(beforeDenial()).toBeNull();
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
    key: 'herugolf',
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

test('a throwing Web Locks getter falls back to checked writes and warns', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      get locks() {
        throw Error('denied');
      },
    },
  });
  let h;
  try {
    h = storageHarness();
    h.hook().open(18);
    act(() => h.hook().save(18, solved));
    expect(h.hook().warning).toBe(true);
    expect(JSON.parse(h.disk.get('herugolf:v1:31')).marks).toEqual(solved);
    h.disk.set(
      'herugolf:v1:31',
      JSON.stringify({ session_id: 22, marks: blank }),
    );
    act(() => h.hook().save(18, blank));
    expect(JSON.parse(h.disk.get('herugolf:v1:31')).session_id).toBe(22);
  } finally {
    h?.close();
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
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

test('any one-to-one pairing works, including early finishes over water', () => {
  expect(verify(session, solution.paths)).toBe(true);
  expect(verify(session, alternate.paths)).toBe(true);
  expect(verify(session, blank.paths)).toBe(false);
  expect(verify(session, solution.paths.toReversed())).toBe(false);
  expect(verify(session, [solution.paths[0], alternate.paths[1]])).toBe(false);
  expect(verify(session, [solution.paths[0]])).toBe(false);
  const wet = structuredClone(session);
  wet.water[0][2] = 1;
  expect(validPuzzle(wet)).toBe(false);
});

const bend = {
  ...session,
  balls: [{ r: 0, c: 0, value: 3 }],
  holes: [{ r: 2, c: 2 }],
};
const bentPath = [
  [0, 0],
  [0, 3],
  [2, 3],
  [2, 2],
];
test('only exact diminishing orthogonal strokes, no stopping on water or reversing along a flight', () => {
  expect(verify(bend, [bentPath])).toBe(true);
  expect(
    verify({ ...bend, water: emptyGrid(5), holes: [{ r: 1, c: 1 }] }, [
      [
        [0, 0],
        [0, 3],
        [0, 1],
        [1, 1],
      ],
    ]),
  ).toBe(false);
  const wet = structuredClone(bend);
  wet.water[0][3] = 1;
  expect(verify(wet, [bentPath])).toBe(false);
  expect(analyze(wet, emptyPaths(wet)).targets[0].has(3)).toBe(false);
  for (const path of [
    [[0, 0]],
    [
      [0, 0],
      [0, 3],
    ],
    [
      [0, 0],
      [1, 2],
      [3, 2],
      [2, 2],
    ],
    [
      [0, 0],
      [0, 2],
      [2, 2],
    ],
    [
      [0, 0],
      [0, 3],
      [1, 3],
      [2, 2],
    ],
    [...bentPath, [2, 2]],
    [
      [0, 0],
      [0, 3],
      [2, 3],
      [2, 4],
    ],
  ])
    expect(verify(bend, [path])).toBe(false);
  expect(
    verify({ ...bend, holes: [{ r: 0, c: 1 }], water: emptyGrid(5) }, [
      [
        [0, 0],
        [0, 3],
        [0, 1],
      ],
    ]),
  ).toBe(false);
  expect(
    verify({ ...bend, holes: [{ r: 0, c: 4 }] }, [
      [
        [0, 0],
        [0, 3],
        [0, 4],
      ],
    ]),
  ).toBe(false);
  expect(
    verify(
      { ...bend, balls: [{ r: 0, c: 0, value: 2 }], holes: [{ r: 0, c: 3 }] },
      [
        [
          [0, 0],
          [0, 2],
          [0, 3],
        ],
      ],
    ),
  ).toBe(true);
});

test('paths cannot pass tees, prior flights or holes, or stop at a hole and continue', () => {
  for (const [r, c, value, y, x] of [
    [0, 1, 3, 3, 1],
    [1, 1, 2, 3, 1],
    [3, 1, 2, 1, 1],
    [0, 3, 1, 1, 3],
  ]) {
    const puzzle = {
      ...session,
      water: emptyGrid(5),
      balls: [
        { r: 1, c: 0, value: 3 },
        { r, c, value },
      ],
      holes: [
        { r: 3, c: 3 },
        { r: y, c: x },
      ],
    };
    expect(validPuzzle(puzzle)).toBe(true);
    const paths = [
      [
        [1, 0],
        [1, 3],
        [3, 3],
      ],
      [
        [r, c],
        [y, x],
      ],
    ];
    expect(verify(puzzle, paths)).toBe(false);
    expect(
      verify(
        { ...puzzle, balls: puzzle.balls.toReversed() },
        paths.toReversed(),
      ),
    ).toBe(false);
  }
});

test('strict boards, bounded replays and partial drafts bound to the original course', () => {
  expect(validSession(session)).toBe(true);
  expect(restoreMarks(session, solved)).toEqual(solution.paths);
  expect(restoreMarks({ ...session, water: emptyGrid(5) }, solved)).toEqual(
    blank.paths,
  );
  expect(validReplay({ ...answer, extra: true })).toBe(false);
  expect(validReplay({ ...answer, paths: blank.paths })).toBe(false);
  const partial = [
    [
      [0, 0],
      [0, 3],
    ],
  ];
  expect(
    restoreMarks(bend, { board: publicBoard(bend), paths: partial }),
  ).toEqual(partial);
  for (const id of [0, -1, '18', 0.5, 2 ** 53]) {
    expect(validSession({ ...session, session_id: id })).toBe(false);
    expect(validReplay({ ...answer, session_id: id })).toBe(false);
  }
  for (const bad of [
    null,
    -0,
    0.5,
    '0',
    NaN,
    Infinity,
    -1,
    5,
    false,
    undefined,
  ]) {
    const paths = structuredClone(solution.paths);
    paths[0][0][0] = bad;
    expect(verify(session, paths)).toBe(false);
    expect(validReplay({ ...answer, paths })).toBe(false);
    expect(restoreMarks(session, { ...solved, paths })).toEqual(blank.paths);
    const puzzle = structuredClone(session);
    puzzle.balls[0].value = bad;
    expect(validPuzzle(puzzle)).toBe(false);
  }
  for (const paths of [
    null,
    [],
    Array(2),
    [null, null],
    Array(100000),
    [Array(100000)],
    [
      [
        [0, 0, 0],
        [0, 2],
      ],
      solution.paths[1],
    ],
    [[[0], [0, 2]], solution.paths[1]],
  ]) {
    expect(verify(session, paths)).toBe(false);
    expect(validReplay({ ...answer, paths })).toBe(false);
    expect(
      parseDraft({ session_id: 18, marks: { ...blank, paths } }),
    ).toBeNull();
  }
  for (const patch of [
    { size: 7 },
    { level: 0 },
    { level: '1' },
    { level: 2 },
    { water: [] },
    { water: Array(5) },
    { water: [[], ...emptyGrid(5).slice(1)] },
    { balls: [] },
    { balls: Array(2) },
    { holes: null },
    { holes: [] },
    { balls: [session.balls[0], session.balls[0]] },
    { holes: [session.holes[0], session.holes[0]] },
    { holes: [{ r: 0, c: 0 }, session.holes[0]] },
    { holes: [{ r: 0, c: 2, extra: true }, session.holes[1]] },
  ]) {
    expect(validPuzzle({ ...session, ...patch })).toBe(false);
  }
});

test('tap, keyboard, IME, back one stroke, invalid highlights and undo/redo/reset', async () => {
  let saved;
  const game = mountGame({
    onStart: async () => ({ data: bend }),
    onProgress: (_, marks) => {
      saved = marks.paths;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const click = (id) => act(() => game.cell(id).props.onClick({ detail: 0 }));
  const key = (id, key, extra = {}) =>
    act(() =>
      game.cell(id).props.onKeyDown({ key, preventDefault() {}, ...extra }),
    );
  const press = (name) => act(() => game.button(name).props.onClick());
  click(0);
  expect(game.cell(3).props['data-target']).toBe(true);
  expect(game.cell(15).props['data-target']).toBe(true);
  expect(game.cell(1).props['data-target']).toBeUndefined();
  click(1);
  expect(game.cell(1).props['aria-invalid']).toBe(true);
  expect(saved).toEqual([[[0, 0]]]);
  key(0, 'ArrowRight', { nativeEvent: { isComposing: true } });
  expect(saved).toEqual([[[0, 0]]]);
  key(0, 'ArrowRight');
  expect(game.cell(1).props['aria-invalid']).toBe(false);
  expect(game.cell(1).props['aria-label']).toContain('games.herugolf.water');
  expect(game.cell(1).props['aria-label']).toContain('games.herugolf.flight');
  expect(game.cell(0).props['aria-selected']).toBe(false);
  expect(game.cell(3).props['aria-selected']).toBe(true);
  expect(saved).toEqual([bentPath.slice(0, 2)]);
  key(3, 'ArrowLeft');
  expect(game.cell(1).props['aria-invalid']).toBe(true);
  click(13);
  expect(game.cell(12).props['data-target']).toBe(true);
  expect(game.root.findAllByType('polyline')).toHaveLength(1);
  expect(
    game.root.findAllByType('text').map((node) => node.children[0]),
  ).toEqual(['3', '1', '2']);
  key(13, 'Backspace');
  expect(saved).toEqual([bentPath.slice(0, 2)]);
  press('back');
  expect(saved).toEqual([[[0, 0]]]);
  press('undo');
  press('undo');
  expect(saved).toEqual([bentPath.slice(0, 3)]);
  press('redo');
  expect(saved).toEqual([bentPath.slice(0, 2)]);
  press('reset');
  expect(saved).toEqual([[[0, 0]]]);
  press('undo');
  click(3);
  click(0);
  expect(saved).toEqual([[[0, 0]]]);
  click(15);
  expect(game.cell(15).props['aria-invalid']).toBe(false);
  click(17);
  expect(game.cell(17).props['data-target']).toBeUndefined();
  key(17, 'Delete');
  expect(saved).toEqual([[[0, 0]]]);
  game.unmount();
});

test('an alternate keyboard pairing submits exactly the public paths', async () => {
  let sent;
  const game = mountGame({
    onStart: async () => ({ data: session }),
    onFinish: async (payload) => {
      sent = payload;
      return { data: receipt };
    },
  });
  await act(async () => game.button('start').props.onClick());
  for (const [id, key] of [
    [0, 'Enter'],
    [0, 'ArrowDown'],
    [12, ' '],
    [12, 'ArrowUp'],
  ]) {
    act(() => game.cell(id).props.onKeyDown({ key, preventDefault() {} }));
  }
  await act(async () => game.button('finish').props.onClick());
  expect(sent).toEqual({ session_id: 18, ...alternate });
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('secondary pointers, compatibility clicks and late context menus cannot edit twice', async () => {
  let paths;
  const game = mountGame({
    onStart: async () => ({ data: bend }),
    onProgress: (_, marks) => {
      paths = marks.paths;
    },
  });
  await act(async () => game.button('start').props.onClick());
  const down = (id, pointerId, button = 0, isPrimary = true) =>
    act(() =>
      game.cell(id).props.onPointerDown({
        pointerId,
        button,
        isPrimary,
        preventDefault() {},
      }),
    );
  const up = (pointerId) =>
    act(() => game.board().props.onPointerUp({ pointerId }));
  down(0, 1);
  down(3, 2, 0, false);
  up(2);
  down(3, 3);
  expect(paths).toEqual([[[0, 0]]]);
  up(1);
  down(3, 4);
  up(4);
  down(13, 5);
  up(5);
  expect(paths).toEqual([bentPath.slice(0, 3)]);
  down(1, 6, 2);
  up(6);
  expect(paths).toEqual([[[0, 0]]]);
  act(() => game.button('undo').props.onClick());
  act(() => game.board().props.onContextMenu({ preventDefault() {} }));
  act(() => game.cell(3).props.onClick({ detail: 1 }));
  act(() =>
    game
      .cell(3)
      .props.onClick({ detail: 0, nativeEvent: { pointerType: 'touch' } }),
  );
  expect(paths).toEqual([bentPath.slice(0, 3)]);
  act(() =>
    game.cell(13).props.onKeyDown({ key: 'ContextMenu', preventDefault() {} }),
  );
  expect(paths).toEqual([[[0, 0]]]);
  game.unmount();
});

test('a blocked continuation turns red and undo reopens the course', async () => {
  const puzzle = { ...bend, holes: [{ r: 2, c: 3 }] };
  const game = mountGame({ onStart: async () => ({ data: puzzle }) });
  await act(async () => game.button('start').props.onClick());
  const click = (id) => act(() => game.cell(id).props.onClick({ detail: 0 }));
  click(0);
  click(15);
  click(17);
  expect(game.cell(17).props['aria-invalid']).toBe(true);
  expect(game.root.findByProps({ role: 'status' }).props['data-state']).toBe(
    'bad',
  );
  act(() => game.button('undo').props.onClick());
  expect(game.cell(17).props['aria-invalid']).toBe(false);
  expect(game.cell(17).props['data-target']).toBe(true);
  game.unmount();
});

test('two simultaneous taps cannot append two shots using the same targets', async () => {
  let paths;
  const game = mountGame({
    onStart: async () => ({ data: bend }),
    onProgress: (_, marks) => {
      paths = marks.paths;
    },
  });
  await act(async () => game.button('start').props.onClick());
  act(() => game.cell(0).props.onClick({ detail: 0 }));
  act(() => {
    game.cell(3).props.onClick({ detail: 0 });
    game.cell(15).props.onClick({ detail: 0 });
  });
  expect(paths).toEqual([bentPath.slice(0, 2)]);
  expect(game.cell(13).props['data-target']).toBe(true);
  game.unmount();
});
