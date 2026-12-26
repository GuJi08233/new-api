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
import golden from '../../../../../../pkg/hidato/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { HidatoIcon } from '../common/GameIcons';
import { listUserPendingReplays, readGameStorage } from '../common/gameStorage';
import {
  analyze,
  blank,
  edit,
  generate,
  parseDraft,
  validReceipt,
  validReplay,
  validGrid,
  validPuzzle,
  validSession,
  verify,
} from './engine';
import HidatoGame from './HidatoGame';
import { useHidatoStorage } from './useHidatoStorage';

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

test('Hidato is registered as a lightweight puzzle with its own icon', () => {
  expect(GAME_PAGES.hidato).toBeDefined();
  expect(GAME_ICONS.hidato).toBe(HidatoIcon);
  expect(GAME_ORDER.filter((key) => key === 'hidato')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('hidato')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).hidato).toMatchObject({
    kind: 'skill',
    name: 'games.hidato.name',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).hidato).toEqual([
    'games.hidato.easy',
    'games.hidato.medium',
    'games.hidato.hard',
  ]);
});

test('Go golden boards and 2,048 seeds per level are deterministic and legal', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (let level = 1; level <= 3; level++) {
    const size = level + 4;
    const hash = createHash('sha256');
    for (let i = 0; i < 2048; i++) {
      const seed = Math.imul(i, 0x9e3779b9) >>> 0;
      const result = generate(level, seed);
      hash.update(JSON.stringify({ seed, ...result }));
      expect(result.puzzle.size).toBe(size);
      expect(validPuzzle(result.puzzle)).toBe(true);
      expect(validGrid(result.solution, size, true)).toBe(true);
      expect(verify(result.puzzle, result.solution)).toBe(true);
    }
    expect(hash.digest('hex')).toBe(golden.sha256[level - 1]);
  }
  for (const seed of [-1, -0, 0x100000000, 0.1, '1', Number.NaN])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, '1', 1.5]) expect(generate(level, 42)).toBeNull();
});

test('two paths for the same clues work, but a changed clue, a duplicate or a gap fails', () => {
  const grid = easy.solution.map((row) => row.slice());
  [grid[0][0], grid[0][1]] = [grid[0][1], grid[0][0]];
  expect(grid).not.toEqual(easy.solution);
  expect(verify(session, grid)).toBe(true);
  expect(validReplay({ session_id: 17, grid })).toBe(true);
  const clues = edit(session.clues, 0, 0, easy.solution[0][0]);
  expect(verify({ ...session, clues }, grid)).toBe(false);
  const duplicate = edit(grid, 0, 0, grid[0][1]);
  expect([...analyze(session, duplicate).duplicate].sort()).toEqual([0, 1]);
  expect(validReplay({ session_id: 17, grid: duplicate })).toBe(false);
  const broken = easy.solution.map((row) => row.slice());
  [broken[0][0], broken[1][1]] = [broken[1][1], broken[0][0]];
  expect(analyze(session, broken).broken.size).toBeGreaterThan(0);
  expect(verify(session, broken)).toBe(false);
  expect(validReplay({ session_id: 17, grid: broken })).toBe(false);
});

test('contract rejects sparse, malformed or incomplete records and mismatched receipts', () => {
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, size: 7 })).toBe(false);
  expect(validSession({ ...session, clues: Array(6) })).toBe(false);
  for (const clues of [
    [...session.clues, Array(5).fill(0)],
    session.clues.slice(1),
    edit(session.clues, 0, 4, 0),
    edit(session.clues, 4, 0, 0),
    edit(session.clues, 0, 0, 1),
    edit(session.clues, 0, 0, 1.5),
  ])
    expect(validPuzzle({ ...session, clues })).toBe(false);
  expect(validReplay(answer)).toBe(true);
  expect(validReplay({ ...answer, seed: 1 })).toBe(false);
  expect(validReplay({ session_id: 17, grid: [[1]] })).toBe(false);
  expect(
    parseDraft({ session_id: 17, marks: blank(5), extra: true }),
  ).toBeNull();
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { detail: {} },
    { session_id: 18 },
    { score: 2 },
    { progress: {} },
    { progress: { ...receipt.progress, seconds_today: 0.5 } },
    { rule: { ...receipt.rule, tiers: [] } },
    {
      rule: {
        ...receipt.rule,
        tiers: [
          { score: 2, coins: 1 },
          { score: 1, coins: 1 },
        ],
      },
    },
    { rule: { ...receipt.rule, tiers: [{ score: 2, coins: 1, seed: 4 }] } },
    { limited_by: 'unknown' },
    { reward: -1 },
    { balance: NaN },
    { rule: null },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
  }
  for (const bad of [null, '1', -1, -0, 1.5, 26, false, undefined]) {
    const grid = easy.solution.map((row) => row.slice());
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [blank(8), Array(5), [[], ...blank(5).slice(1)]]) {
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  }
  expect(validReplay({ ...answer, grid: blank(5) })).toBe(false);
  expect(parseDraft({ session_id: 17, marks: blank(5) })).not.toBeNull();
});

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: { translation: { 'games.hidato.cell': '{{row}},{{col}} {{value}}' } },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <HidatoGame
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
  const cells = () => tree.root.findAllByProps({ className: 'hidato-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.hidato.' + key) ||
          b.props['aria-label'] === 'games.hidato.' + key,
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

test('fixed clues, tap, reverse, keyboard, conflicts, undo, redo and reset share one board', async () => {
  let saved;
  const edits = [];
  const g = renderGame({
    onEdit: () => edits.push(true),
    onProgress: (id, marks) => {
      saved = { id, marks };
    },
  });
  await g.press('start');
  expect(saved).toEqual({ id: 17, marks: session.clues });
  expect(g.cells()).toHaveLength(25);
  g.tap(4);
  g.key('Delete');
  expect(g.cells()[4].props['data-value']).toBe(1);
  expect(g.button('erase').props.disabled).toBe(true);
  g.tap(9);
  expect(saved.marks[1][4]).toBe(2);
  expect(edits).toHaveLength(1);
  await g.press('undo');
  expect(saved.marks[1][4]).toBe(0);
  await g.press('redo');
  expect(saved.marks[1][4]).toBe(2);
  await g.press('erase');
  g.tap(14);
  g.tap(9, true);
  expect(saved.marks[1][4]).toBe(2);
  g.key('ArrowLeft');
  g.key('1');
  g.key('4');
  expect(saved.marks[1][3]).toBe(14);
  expect(g.cells()[8].props['aria-invalid']).toBe(true);
  expect(g.cells()[17].props['aria-invalid']).toBe(true);
  expect(g.button('finish').props.disabled).toBe(true);
  g.key('Backspace');
  expect(saved.marks[1][3]).toBe(0);
  expect(g.cells()[17].props['aria-invalid']).toBe(false);
  await g.press('reverse');
  g.tap(2);
  g.tap(7);
  expect(saved.marks[1][2]).toBe(10);
  await g.press('reset');
  expect(saved.marks).toEqual(session.clues);
  await g.press('undo');
  expect(saved.marks[1][2]).toBe(10);
  g.close();
});

test('all 49 values can be entered from the pad, and saved marks never replace clues', async () => {
  const hard = generate(3, 0);
  const g = renderGame({
    onResume: async () => ({
      data: { session_id: 27, ...hard.puzzle },
      marks: blank(7),
    }),
  });
  await g.press('resume');
  expect(g.cells().map((c) => c.props['data-value'])).toEqual(
    hard.puzzle.clues.flat(),
  );
  const index = hard.puzzle.clues.flat().indexOf(0);
  g.tap(index);
  for (let i = 0; i < 4; i++) await g.press('right');
  expect(g.button('right').props.disabled).toBe(true);
  const pad = () =>
    g.tree.root
      .findByProps({ className: 'hidato-number-pad' })
      .findAllByType('button');
  act(() => pad().at(-1).props.onClick());
  expect(g.cells()[index].props['data-value']).toBe(49);
  await g.press('overview');
  expect(pad().map((b) => Number(b.children[0]))).toEqual(
    Array.from({ length: 49 }, (_, i) => i + 1),
  );
  await g.press('back');
  await g.press('left');
  expect(pad()[0].children[0]).toBe('31');
  g.close();
});

test('resume requires confirmation before replacement and rapid clicks create just one session', async () => {
  const request = Promise.withResolvers();
  const starts = [];
  const g = renderGame({
    onResume: async () => ({ data: session }),
    onStart: (level) => {
      starts.push(level);
      return request.promise;
    },
  });
  await g.press('start');
  expect(starts).toEqual([]);
  await g.press('cancel');
  await g.press('medium');
  await g.press('start');
  const confirm = g.button('confirm').props.onClick;
  act(() => {
    confirm();
    confirm();
  });
  expect(starts).toEqual([2]);
  await act(async () => {
    request.resolve({ data: { ...generate(2, 1).puzzle, session_id: 18 } });
  });
  expect(g.cells()).toHaveLength(36);
  g.close();
});

test('a solved alternative is submitted once and only a matching receipt unlocks play again', async () => {
  const grid = easy.solution.map((row) => row.slice());
  [grid[0][0], grid[0][1]] = [grid[0][1], grid[0][0]];
  const sent = [];
  const request = Promise.withResolvers();
  const g = renderGame({
    onResume: async () => ({ data: session, marks: grid }),
    onFinish: (payload, retry) => {
      sent.push({ payload, retry });
      if (sent.length === 1) return request.promise;
      return {
        data: sent.length === 2 ? { ...receipt, session_id: 18 } : receipt,
      };
    },
  });
  await g.press('resume');
  const submit = g.button('finish').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(sent).toEqual([{ payload: { session_id: 17, grid }, retry: false }]);
  expect(g.button('leave').props.disabled).toBe(true);
  await act(async () => {
    request.resolve({ network: true, error: 'offline' });
  });
  expect(g.cells().every((c) => c.props.disabled)).toBe(true);
  await g.press('retry');
  expect(g.button('again')).toBeUndefined();
  await g.press('retry');
  expect(sent.slice(1)).toEqual(
    Array(2).fill({ payload: { session_id: 17, grid }, retry: true }),
  );
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.close();
});

test('a definitive rejection allows corrections without discarding the draft', async () => {
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
    onFinish: async () => ({ error: 'rejected' }),
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('retry')).toBeUndefined();
  g.tap(0);
  await g.press('erase');
  expect(g.cells()[0].props['data-value']).toBe(0);
  expect(g.button('finish').props.disabled).toBe(true);
  g.close();
});

function storageFixture(initial, locks) {
  const disk = new Map();
  if (initial !== undefined) disk.set('hidato:v1:31', initial);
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
    hook = useHidatoStorage(id, config);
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
    '{"session_id":17,"session_id":17,"marks":' +
      JSON.stringify(blank(5)) +
      '}',
    JSON.stringify({ session_id: 17, marks: blank(5) }).replace('[[0', '[[0.0'),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blank(8) }),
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
  const key = 'hidato:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, blank(5)));
  const next = JSON.stringify({
    session_id: 17,
    marks: edit(blank(5), 1, 1, 1),
  });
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
  const key = 'game-replay:v1:31:hidato:17';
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

test('recovery cannot consume a newer attempt with the identical answer', async () => {
  const h = storageFixture();
  const key = 'game-replay:v1:31:hidato:17';
  h.hook().beginReplay(answer);
  act(() => {
    h.hook().refresh();
  });
  const previous = h.hook();
  expect(previous.pending).toHaveLength(1);
  const record = JSON.parse(h.disk.get(key));
  const next = JSON.stringify({
    ...record,
    startedAt: record.startedAt - 5,
    expiresAt: record.expiresAt - 5,
  });
  h.disk.set(key, next);
  act(() => {
    expect(previous.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.get(key)).toEqual(next);
  expect(h.hook().pending).toHaveLength(1);
  const resolve = h.hook().beginReplay(answer, true);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(true);
  });
  expect(h.disk.has(key)).toBe(false);
  h.close();
});
