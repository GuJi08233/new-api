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
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { GAME_ORDER, getGameMetaMap } from '../../../constants/game.constants';
import { CreekIcon } from '../common/GameIcons';
import CreekGame from './CreekGame';
import { useCreekStorage } from './useCreekStorage';
import { listUserPendingReplays, readGameStorage } from '../common/gameStorage';
import golden from '../../../../../../pkg/creek/testdata/golden.json';
import {
  analyze,
  blankGrid,
  generate,
  verify,
  validReceipt,
  validReplay,
  validSession,
  parseDraft,
} from './engine';

test('Creek is registered as a puzzle with a dedicated icon', () => {
  expect(GAME_PAGES.creek).toBeDefined();
  expect(GAME_ICONS.creek).toBe(CreekIcon);
  expect(GAME_ORDER.filter((key) => key === 'creek')).toHaveLength(1);
  expect(getGameMetaMap((key) => key).creek).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.creek.name',
  });
});

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };

test('all levels agree with the Go golden clues and witnesses, including uint32 limits', () => {
  expect(golden.boards).toHaveLength(12);
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
  }
  expect(generate(1, -0)).toBeNull();
  expect(generate(1, 2 ** 32)).toBeNull();
  const { puzzle, solution } = generate(2, 0);
  const alternate = structuredClone(solution);
  alternate[3][4] ^= 1;
  expect(verify(puzzle, solution)).toBe(true);
  expect(verify(puzzle, alternate)).toBe(true);
});

test('2,000 seeds per size match the Go checksums and stay connected, varied and balanced', () => {
  for (const level of [1, 2, 3]) {
    const n = level + 4;
    let checksum = 0;
    let ms = 0;
    for (let seed = 0; seed < 2000; seed++) {
      const start = performance.now();
      const { puzzle, solution } = generate(level, seed);
      ms += performance.now() - start;
      const report = analyze(puzzle, solution);
      expect(report.solved).toBe(true);
      expect(report.white / (n * n)).toBeWithin(0.45, 0.65);
      expect(report.cluesTotal / (n + 1) ** 2).toBeWithin(0.45, 0.6);
      let kinds = 0;
      for (const row of puzzle.clues)
        for (const k of row) {
          if (k >= 0) kinds |= 1 << k;
          checksum = (checksum * 31 + k + 1) >>> 0;
        }
      expect(kinds & 15).toBe(15);
      for (const row of solution)
        for (const cell of row) checksum = (checksum * 31 + cell + 1) >>> 0;
    }
    expect(checksum).toBe(golden.checksums[level - 1]);
    console.info(
      'Creek ' +
        n +
        '×' +
        n +
        ' mean generation time ' +
        (ms / 2000).toFixed(4) +
        ' ms',
    );
  }
});

test('edge and corner counts, a legal solid block, and four-way connectivity are independent', () => {
  const clues = Array.from({ length: 6 }, () => Array(6).fill(-1));
  const puzzle = { level: 1, size: 5, clues };
  const grid = blankGrid(5);
  clues[0][0] = 0;
  expect(verify(puzzle, grid)).toBe(true);
  grid[0][1] = grid[1][0] = 1;
  const report = analyze(puzzle, grid);
  expect(report.solved).toBe(false);
  expect(report.cluesSatisfied).toBe(1);
  expect(report.islands).toEqual(new Set([0]));
  grid[0][0] = grid[1][1] = 1;
  expect(analyze(puzzle, grid).excess).toEqual(new Set([0]));
  clues[0][0] = 1;
  clues[0][1] = 2;
  clues[1][1] = 4;
  expect(verify(puzzle, grid)).toBe(true);
  clues[1][1] = 3;
  expect(verify(puzzle, grid)).toBe(false);
  clues[1][1] = 4;
  for (const row of grid) row.fill(1);
  expect(verify(puzzle, grid)).toBe(false);
  grid[4][4] = 0;
  expect(verify(puzzle, grid)).toBe(true);
  for (const [r, c, k] of [
    [0, 0, 2],
    [1, 0, 3],
    [2, 2, 5],
    [3, 3, -2],
    [1, 1, null],
    [1, 2, -0],
  ]) {
    const copy = structuredClone(clues);
    copy[r][c] = k;
    expect(validSession({ ...session, clues: copy })).toBe(false);
  }
  expect(validSession({ ...session, clues: clues.slice(1) })).toBe(false);
  expect(verify(puzzle, grid.slice(1))).toBe(false);
  delete grid[4][4];
  expect(verify(puzzle, grid)).toBe(false);
});

test('only bounded sessions, drafts, binary grids and matching complete receipts are accepted', () => {
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, seed: 0 })).toBe(false);
  expect(validSession({ ...session, session_id: 0 })).toBe(false);
  expect(
    parseDraft({ session_id: 17, marks: blankGrid(5), extra: 0 }),
  ).toBeNull();
  expect(validReplay({ ...answer, level: 1 })).toBe(false);
  for (const cell of [2, -0, null, 0.25, '0', false]) {
    const grid = structuredClone(answer.grid);
    grid[0][0] = cell;
    expect(verify(session, grid)).toBe(false);
    expect(validReplay({ ...answer, grid })).toBe(false);
  }
  const receipt = {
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
      seconds_today: 25,
      pending_reward: 0,
    },
  };
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const bad of [
    { session_id: 18 },
    { score: 2 },
    { score: undefined },
    { best_score: 0 },
    { reward: -1 },
    { reward: -0 },
    { rule: { ...receipt.rule, daily_rewards: 1.5 } },
    {
      rule: {
        ...receipt.rule,
        tiers: [...receipt.rule.tiers, ...receipt.rule.tiers],
      },
    },
    { balance: NaN },
    { limited_by: 'other' },
    { progress: {} },
    { rule: null },
    { detail: {} },
    { seed: 1 },
  ])
    expect(validReceipt({ ...receipt, ...bad }, answer)).toBe(false);
});

async function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: { en: { translation: {} } },
  });
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <CreekGame ready onStart={async () => ({ data: session })} {...props} />
      </I18nextProvider>,
    );
  });
  return {
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find(
          (b) =>
            b.children.includes('games.creek.' + key) ||
            b.props['aria-label'] === 'games.creek.' + key,
        ),
    cell: (i) => tree.root.findByProps({ 'data-cell': i }),
    vertex: (i) => tree.root.findByProps({ 'data-vertex': i }),
    board: () => tree.root.findByProps({ className: 'creek-board' }),
    grid: () => tree.root.findByProps({ role: 'grid' }),
    close: () => act(() => tree.unmount()),
  };
}

test('pointer taps cycle once, right-click only marks white, and drags undo as one stroke', async () => {
  const clues = Array.from({ length: 6 }, () => Array(6).fill(-1));
  clues[0][0] = 0;
  clues[0][1] = 1;
  clues[1][1] = 4;
  const g = await renderGame({
    onStart: async () => ({ data: { ...session, clues } }),
  });
  await act(async () => g.button('start').props.onClick());
  expect(g.vertex(0).props['data-state']).toBe('met');
  expect(g.vertex(1).props['data-state']).toBe('open');
  expect(g.vertex(7).children).toEqual(['4']);
  expect(g.cell(0).props['aria-describedby'].split(' ')).toHaveLength(3);
  act(() => g.cell(1).props.onClick());
  act(() => g.cell(5).props.onClick());
  expect(g.vertex(1).props['data-state']).toBe('met');
  expect(g.cell(0).props['aria-invalid']).toBe(true);
  expect(g.button('submit').props.disabled).toBe(true);
  act(() => g.cell(0).props.onClick());
  expect(g.vertex(0).props['data-state']).toBe('over');
  expect(g.cell(0).props['aria-invalid']).toBe(false);
  act(() => g.button('reset').props.onClick());
  const pointer = {
    button: 0,
    pointerId: 7,
    currentTarget: { setPointerCapture() {} },
  };
  const tap = (i) =>
    act(() => {
      g.cell(i).props.onPointerDown(pointer);
      g.board().props.onPointerUp(pointer);
      g.cell(i).props.onClick({ detail: 1 });
    });
  tap(6);
  expect(g.cell(6).props.className).toContain('creek-black');
  tap(6);
  expect(g.cell(6).props.className).toContain('creek-white');
  tap(6);
  expect(g.cell(6).props.className).toBe('creek-cell');
  act(() => {
    g.cell(6).props.onPointerDown({ ...pointer, button: 2 });
    g.cell(6).props.onContextMenu({ preventDefault() {} });
  });
  expect(g.cell(6).props.className).toContain('creek-white');
  act(() => g.button('undo').props.onClick());
  expect(g.cell(6).props.className).toBe('creek-cell');
  act(() => {
    g.cell(6).props.onPointerDown(pointer);
    for (const cell of [8, 9])
      g.board().props.onPointerMove({
        ...pointer,
        currentTarget: {
          contains: () => true,
          ownerDocument: {
            elementFromPoint: () => ({
              closest: () => ({ dataset: { cell } }),
            }),
          },
        },
      });
    g.board().props.onPointerUp(pointer);
    g.cell(6).props.onClick({ detail: 1 });
  });
  for (let i = 6; i <= 9; i++)
    expect(g.cell(i).props.className).toContain('creek-black');
  act(() => g.button('undo').props.onClick());
  for (let i = 6; i <= 9; i++)
    expect(g.cell(i).props.className).toBe('creek-cell');
  act(() => g.button('redo').props.onClick());
  expect(g.cell(9).props.className).toContain('creek-black');
  act(() => g.button('reset').props.onClick());
  expect(g.cell(9).props.className).toBe('creek-cell');
  const press = (key) =>
    act(() => g.grid().props.onKeyDown({ key, preventDefault() {} }));
  act(() => g.cell(9).props.onFocus());
  press('ArrowUp');
  press('ArrowUp');
  expect(g.cell(4).props['aria-selected']).toBe(true);
  press(' ');
  expect(g.cell(4).props.className).toContain('creek-black');
  press('ArrowDown');
  press('x');
  expect(g.cell(9).props.className).toContain('creek-white');
  press('0');
  expect(g.cell(9).props.className).toBe('creek-cell');
  g.close();
});

test('restored drops become white cells and double submit sends one binary board', async () => {
  const marks = structuredClone(answer.grid);
  for (const row of marks)
    for (let c = 0; c < row.length; c++) if (!row[c]) row[c] = 2;
  const calls = [],
    reply = Promise.withResolvers();
  const g = await renderGame({
    onResume: async () => ({ data: session, marks }),
    onFinish: (payload) => {
      calls.push(payload);
      return reply.promise;
    },
  });
  await act(async () => g.button('resume').props.onClick());
  const submit = g.button('submit');
  expect(submit.props.disabled).toBe(false);
  act(() => {
    submit.props.onClick();
    submit.props.onClick();
  });
  expect(calls).toEqual([answer]);
  expect(g.button('leave').props.disabled).toBe(true);
  g.close();
  await act(async () => reply.resolve({ data: { session_id: 17, reward: 0 } }));
});

test('a double start is sent only once even before React commits', async () => {
  const request = Promise.withResolvers();
  let calls = 0;
  const g = await renderGame({
    onStart: () => {
      calls++;
      return request.promise;
    },
  });
  const start = g.button('start');
  act(() => {
    start.props.onClick();
    start.props.onClick();
  });
  expect(calls).toBe(1);
  g.close();
  await act(async () => request.resolve({ data: session }));
});

test('an unconfirmed submission freezes the exact grid until a retry gets its receipt', async () => {
  const calls = [];
  const g = await renderGame({
    onResume: async () => ({ data: session, marks: answer.grid }),
    onFinish: async (payload, mode) => {
      calls.push([mode, payload]);
      if (mode === 'submit') return { network: true, error: 'offline' };
      return { data: { session_id: 17, reward: 0 } };
    },
  });
  await act(async () => g.button('resume').props.onClick());
  await act(async () => g.button('submit').props.onClick());
  expect(g.cell(0).props['aria-disabled']).toBe(true);
  act(() => g.cell(0).props.onClick());
  await act(async () => g.button('retrySubmit').props.onClick());
  expect(calls).toEqual([
    ['submit', answer],
    ['retry', answer],
  ]);
  expect(g.button('submit').props.disabled).toBe(true);
  g.close();
});

test('replacing a resumable session requires confirmation and malformed drafts are discarded', async () => {
  const calls = [];
  const saved = blankGrid(5);
  saved[0][0] = -0;
  saved[0][1] = 1;
  const g = await renderGame({
    onResume: async () => ({ data: session, marks: saved }),
    onStart: async (level) => {
      calls.push(level);
      return { data: session };
    },
  });
  await act(async () => g.button('start').props.onClick());
  expect(calls).toEqual([]);
  act(() => g.button('cancel').props.onClick());
  await act(async () => g.button('resume').props.onClick());
  expect(g.cell(1).props.className).toBe('creek-cell');
  act(() => g.button('leave').props.onClick());
  await act(async () => g.button('start').props.onClick());
  await act(async () => g.button('confirm').props.onClick());
  expect(calls).toEqual([1]);
  g.close();
});

function storageFixture(initial, locks) {
  const disk = new Map();
  if (initial !== undefined) disk.set('creek:v1:31', initial);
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
    hook = useCreekStorage(id, config);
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
    JSON.stringify({ session_id: 17, marks: answer.grid }).replace(
      '"marks":',
      '"marks":[],"marks":',
    ),
    JSON.stringify({ session_id: 17, marks: answer.grid }).replace('0', '-0'),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blankGrid(8) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, blankGrid(5)));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(blankGrid(5));
    expect(
      h.hook().beginReplay({ session_id: 17, grid: blankGrid(5) }),
    ).toBeNull();
    h.close();
  }
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'creek:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, blankGrid(5)));
  const next = JSON.stringify({ session_id: 17, marks: easy.solution });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, blankGrid(5));
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)).toEqual(easy.solution);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, blankGrid(5)));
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
  const key = 'game-replay:v1:31:creek:17';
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

test('stale recovery and in-flight cleanup cannot remove a newer same-answer replay or draft', () => {
  const h = storageFixture();
  const key = 'game-replay:v1:31:creek:17';
  const draftKey = 'creek:v1:31';
  const draft = { session_id: 17, marks: easy.solution };
  h.hook().open(17);
  act(() => h.hook().save(17, draft.marks));
  h.hook().beginReplay(answer);
  act(() => h.hook().leave());
  const pending = h.hook().pending[0];
  const replacement = JSON.stringify({
    ...pending,
    startedAt: pending.startedAt - 2,
    expiresAt: pending.expiresAt - 2,
  });
  h.disk.set(key, replacement);
  act(() => expect(h.hook().beginReplay(answer, true)).toBeNull());
  expect(h.disk.get(key)).toBe(replacement);
  const resolve = h.hook().beginReplay(answer, true);
  const newer = JSON.stringify({ ...draft, marks: blankGrid(5) });
  h.disk.set(draftKey, newer);
  act(() => expect(resolve({ clearDraft: true })).toBe(true));
  expect(h.disk.get(draftKey)).toBe(newer);
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('oversize, duplicate keys, invalid grids and invalid timestamps cannot be recovered', () => {
  const h = storageFixture();
  const key = 'game-replay:v1:31:creek:17';
  h.hook().beginReplay(answer);
  const saved = h.disk.get(key);
  const record = JSON.parse(saved);
  for (const raw of [
    '{',
    ' '.repeat(4096) + saved,
    saved.replace('"grid":', '"grid":[],"grid":'),
    JSON.stringify({ ...record, savedAt: record.startedAt - 1 }),
    JSON.stringify({ ...record, payload: { ...answer, grid: blankGrid(5) } }),
    JSON.stringify({
      ...record,
      payload: { ...answer, solution: answer.grid },
    }),
  ]) {
    h.disk.set(key, raw);
    act(() => h.hook().refresh());
    expect(h.hook().pending).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  h.close();
});

test('a first submit cannot overwrite another tab’s same-answer replay while waiting for a lock', async () => {
  const peer = storageFixture();
  const key = 'game-replay:v1:31:creek:17';
  peer.hook().beginReplay(answer);
  const lock = Promise.withResolvers();
  const h = storageFixture(undefined, {
    request: (_, commit) => lock.promise.then(commit),
  });
  h.hook().open(17);
  const queued = h.hook().beginReplay(answer);
  const other = peer.disk.get(key);
  h.disk.set(key, other);
  await act(async () => {
    lock.resolve();
    expect(await queued).toBeNull();
  });
  expect(h.disk.get(key)).toBe(other);
  expect(h.hook().pending).toHaveLength(1);
  h.close();
  peer.close();
});

test('failed storage writes keep the exact answer available in memory until recovery', () => {
  const h = storageFixture();
  h.storage.setItem = () => {
    throw new Error('quota');
  };
  h.hook().open(17);
  act(() => {
    h.hook().beginReplay(answer);
    h.hook().leave();
  });
  expect(h.hook().warning).toBe(true);
  expect(h.hook().pending[0].payload).toEqual(answer);
  act(() => {
    const resolve = h.hook().beginReplay(answer, true);
    expect(resolve({ clearDraft: true })).toBe(true);
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(0);
  h.close();
});
