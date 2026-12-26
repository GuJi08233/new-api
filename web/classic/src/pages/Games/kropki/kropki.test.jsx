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
import golden from '../../../../../../pkg/kropki/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { KropkiIcon } from '../common/GameIcons';
import { listUserPendingReplays, readGameStorage } from '../common/gameStorage';
import {
  analyze,
  blank,
  blankMarks,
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
import KropkiGame from './KropkiGame';
import { usePuzzleStorage } from '../common/usePuzzleStorage';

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

test('Kropki is registered as a lightweight puzzle with its own icon', () => {
  expect(GAME_PAGES.kropki).toBeDefined();
  expect(GAME_ICONS.kropki).toBe(KropkiIcon);
  expect(GAME_ORDER.filter((key) => key === 'kropki')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('kropki')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).kropki).toMatchObject({
    kind: 'skill',
    name: 'games.kropki.name',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).kropki).toEqual([
    'games.kropki.easy',
    'games.kropki.medium',
    'games.kropki.hard',
  ]);
});

test('Go golden boards and 2,048 seeds per level are deterministic and legal', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
  }
  for (let level = 1; level <= 3; level++) {
    const size = level + 3;
    let duration = 0;
    const hash = createHash('sha256');
    for (let i = 0; i < 2048; i++) {
      const seed = Math.imul(i, 0x9e3779b9) >>> 0;
      const start = performance.now();
      const result = generate(level, seed);
      duration += performance.now() - start;
      const { hDots, vDots } = result.puzzle;
      const h = hDots.flat();
      const v = vDots.flat();
      for (const dot of [0, 1, 2]) {
        expect(h.includes(dot) && v.includes(dot)).toBe(true);
        expect(
          h.concat(v).filter((x) => x === dot).length,
        ).toBeGreaterThanOrEqual(size);
      }
      hash.update(JSON.stringify({ seed, ...result }));
      expect(result.puzzle.size).toBe(size);
      expect(validPuzzle(result.puzzle)).toBe(true);
      expect(validGrid(result.solution, size, true)).toBe(true);
      expect(verify(result.puzzle, result.solution)).toBe(true);
    }
    console.info(
      `Kropki ${size}×${size} · 2048 boards · ${((duration * 1000) / 2048).toFixed(2)} µs/board`,
    );
    expect(duration / 2048).toBeLessThan(0.02);
    expect(hash.digest('hex')).toBe(golden.sha256[level - 1]);
  }
  for (const seed of [-1, -0, 0x100000000, 0.1, '1', Number.NaN])
    expect(generate(1, seed)).toBeNull();
  for (const level of [0, 4, '1', 1.5]) expect(generate(level, 42)).toBeNull();
});

const multi = {
  session_id: 17,
  level: 1,
  size: 4,
  hDots: [
    [0, 1, 2],
    [1, 2, 1],
    [2, 1, 0],
    [1, 0, 1],
  ],
  vDots: [
    [0, 1, 2, 1],
    [1, 2, 1, 0],
    [2, 1, 0, 1],
  ],
};
const alternative = [
  [3, 1, 2, 4],
  [1, 2, 4, 3],
  [2, 4, 3, 1],
  [4, 3, 1, 2],
];
const saved = (grid) => ({ grid, notes: blank(grid.length) });

test('both completions work, but every individual edge is mandatory in both directions', () => {
  const first = [
    [1, 3, 4, 2],
    [3, 4, 2, 1],
    [4, 2, 1, 3],
    [2, 1, 3, 4],
  ];
  for (const grid of [first, alternative]) {
    expect(verify(multi, grid)).toBe(true);
    expect(analyze(multi, grid).solved).toBe(true);
    for (const key of ['hDots', 'vDots']) {
      const dots = multi[key].map((row) => row.slice());
      for (const [r, row] of dots.entries()) {
        for (const [c, original] of row.entries()) {
          const a = grid[r][c];
          const b = key === 'hDots' ? grid[r][c + 1] : grid[r + 1][c];
          for (const dot of [0, 1, 2]) {
            row[c] = dot;
            const allowed = dot === original || (a + b === 3 && dot !== 0);
            expect(verify({ ...multi, [key]: dots }, grid)).toBe(allowed);
          }
          row[c] = original;
        }
      }
    }
  }
  const duplicate = first.map((row) => row.slice());
  duplicate[0][0] = 3;
  expect(analyze(multi, duplicate).duplicates).toEqual(new Set([0, 1, 4]));
  expect(validReplay({ ...answer, grid: duplicate })).toBe(false);
  expect(verify(multi, duplicate)).toBe(false);
});

test('only bounded public boards, drafts, replays and matching receipts are accepted', () => {
  expect(validSession(session)).toBe(true);
  for (const patch of [
    { seed: 1 },
    { solution: easy.solution },
    { size: 5 },
    { hDots: Array(4) },
    { vDots: session.vDots.slice(1) },
    { hDots: blank(4) },
    { session_id: 0 },
  ]) {
    expect(validSession({ ...session, ...patch })).toBe(false);
  }
  for (const value of [-0, -1, 3, 1.5, null, undefined, '0', NaN]) {
    for (const key of ['hDots', 'vDots']) {
      const dots = session[key].map((row) => row.slice());
      dots[0][0] = value;
      expect(validPuzzle({ ...session, [key]: dots })).toBe(false);
    }
  }
  expect(validReplay(answer)).toBe(true);
  expect(validReplay({ ...answer, seed: 1 })).toBe(false);
  expect(validReplay({ session_id: 17, grid: [[1]] })).toBe(false);
  const draft = { session_id: 17, marks: blankMarks(4) };
  expect(parseDraft(draft)).toEqual(draft);
  expect(parseDraft({ ...draft, extra: 1 })).toBeNull();
  for (const notes of [blank(5), Array(4), [[], ...blank(4).slice(1)]]) {
    expect(
      parseDraft({ ...draft, marks: { grid: blank(4), notes } }),
    ).toBeNull();
  }
  draft.marks.notes[0][0] = 15;
  expect(parseDraft(draft)).toEqual(draft);
  draft.marks.grid[0][0] = 1;
  expect(parseDraft(draft)).toBeNull();
  draft.marks.grid[0][0] = 0;
  draft.marks.notes[0][0] = 16;
  expect(parseDraft(draft)).toBeNull();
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
  for (const bad of [null, '1', -1, -0, 1.5, 5, false, undefined]) {
    const grid = easy.solution.map((row) => row.slice());
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: saved(grid) })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [blankMarks(8), Array(5), [[], ...blank(5).slice(1)]]) {
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  }
  expect(validReplay({ ...answer, grid: blank(5) })).toBe(false);
  expect(validReplay({ ...answer, grid: Array(4) })).toBe(false);
});

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: { translation: { 'games.kropki.cell': '{{row}},{{col}} {{value}}' } },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <KropkiGame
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
  const cells = () => tree.root.findAllByProps({ className: 'kropki-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.kropki.' + key) ||
          b.props['aria-label'] === 'games.kropki.' + key,
      );
  return {
    tree,
    cells,
    button,
    press: (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),

    tap: (i) => act(() => cells()[i].props.onClick()),
    digit: (n) =>
      act(() =>
        tree.root
          .findByProps({ className: 'kropki-pad' })
          .findAllByType('button')
          [n - 1].props.onClick(),
      ),
    key: (key, options = {}) =>
      act(() =>
        tree.root
          .findByType('section')
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('keyboard, pad, pencil marks, history and a reset all persist the same draft', async () => {
  let latest;
  const g = renderGame({
    onProgress: (id, marks) => {
      latest = { id, marks };
    },
  });
  await g.press('hard');
  await g.press('start');
  expect(g.cells()).toHaveLength(36);
  expect(latest).toEqual({ id: 17, marks: blankMarks(6) });
  g.key('ArrowLeft');
  g.key('ArrowRight');
  g.key('ArrowDown');
  expect(g.cells()[7].props['aria-pressed']).toBe(true);
  await g.press('pencil');
  g.key('6');
  g.digit(2);
  expect(latest.marks.notes[1][1]).toBe(34);
  expect(
    g
      .cells()[7]
      .findAllByType('small')
      .flatMap((x) => x.children)
      .filter(Boolean),
  ).toEqual(['2', '6']);
  g.digit(2);
  expect(latest.marks.notes[1][1]).toBe(32);
  await g.press('pencil');
  g.key('7');
  g.key('1', { ctrlKey: true });
  expect(latest.marks.grid[1][1]).toBe(0);
  g.key('6');
  expect(latest.marks.grid[1][1]).toBe(6);
  expect(latest.marks.notes[1][1]).toBe(0);
  await g.press('undo');
  expect(latest.marks.notes[1][1]).toBe(32);
  await g.press('redo');
  expect(latest.marks.grid[1][1]).toBe(6);
  g.tap(1);
  g.digit(6);
  expect(g.cells().filter((c) => c.props['aria-invalid'])).toHaveLength(2);
  expect(g.cells()[7].props['aria-label']).toContain('games.kropki.duplicate');
  g.key('Delete');
  expect(g.cells()[1].props['data-value']).toBe(0);
  g.key('ArrowDown');
  g.key('Backspace');
  expect(latest.marks).toEqual(blankMarks(6));
  g.digit(4);
  await g.press('reset');
  expect(latest.marks).toEqual(blankMarks(6));
  await g.press('undo');
  expect(latest.marks.grid[1][1]).toBe(4);
  g.digit(2);
  expect(g.button('redo').props.disabled).toBe(true);
  g.close();
});

test('unmarked edges show a cross and both pearls have live conflict and satisfaction feedback', async () => {
  const g = renderGame({
    onResume: async () => ({ data: multi, marks: blankMarks(5) }),
  });
  await g.press('resume');
  const count = (dot, state) =>
    g.tree.root.findAllByProps({ 'data-dot': dot, 'data-state': state }).length;
  g.tap(0);
  g.digit(1);
  g.tap(1);
  g.digit(2);
  expect(count(0, 'violated')).toBe(1);
  expect(g.cells()[0].props['aria-invalid']).toBe(true);
  expect(g.cells()[1].props['aria-invalid']).toBe(true);
  g.digit(3);
  expect(count(0, 'violated')).toBe(0);
  g.tap(2);
  g.digit(1);
  expect(count(1, 'violated')).toBe(1);
  g.digit(4);
  expect(count(1, 'satisfied')).toBe(1);
  g.tap(3);
  g.digit(3);
  expect(count(2, 'violated')).toBe(1);
  g.digit(2);
  expect(count(2, 'satisfied')).toBe(1);
  expect(g.cells().some((c) => c.props['aria-invalid'])).toBe(false);
  expect(g.button('finish').props.disabled).toBe(true);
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
  expect(g.cells()).toHaveLength(25);
  g.close();
});

test('a solved alternative is submitted once and only a matching receipt unlocks play again', async () => {
  const grid = alternative;
  const sent = [];
  const request = Promise.withResolvers();
  const g = renderGame({
    onResume: async () => ({ data: multi, marks: saved(grid) }),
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
    onResume: async () => ({ data: session, marks: saved(easy.solution) }),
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
  if (initial !== undefined) disk.set('kropki:v1:31', initial);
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
    hook = usePuzzleStorage(id, 'kropki', parseDraft, validReplay, config);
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
      JSON.stringify(blankMarks(4)) +
      '}',
    JSON.stringify({ session_id: 17, marks: blankMarks(4) }).replace(
      '[[0',
      '[[0.0',
    ),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: blankMarks(8) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, blankMarks(4)));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(blankMarks(4));
    expect(h.hook().beginReplay({ session_id: 17, grid: blank(5) })).toBeNull();
    h.close();
  }
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'kropki:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, blankMarks(4)));
  const next = JSON.stringify({
    session_id: 17,
    marks: edit(blankMarks(4), 1, 1, 1),
  });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, blankMarks(4));
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17).grid[1][1]).toBe(1);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, saved(easy.solution)));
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
  const key = 'game-replay:v1:31:kropki:17';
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
  const key = 'game-replay:v1:31:kropki:17';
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

test('an unmounted board cannot send late callbacks or clear a newer draft', async () => {
  const request = Promise.withResolvers();
  const calls = [];
  const g = renderGame({
    onResume: async () => ({ data: session, marks: saved(easy.solution) }),
    onFinish: (payload) => {
      calls.push(payload);
      return request.promise;
    },
  });
  await g.press('resume');
  const submit = g.button('finish').props.onClick;
  act(() => {
    submit();
  });
  g.close();
  await act(async () => {
    request.resolve({ data: receipt });
  });
  await submit();
  expect(calls).toEqual([answer]);

  const h = storageFixture();
  h.hook().open(17);
  act(() => h.hook().save(17, saved(easy.solution)));
  const resolve = h.hook().beginReplay(answer);
  h.close();
  expect(resolve({ clearDraft: true })).toBeNull();
  expect(h.disk.has('kropki:v1:31')).toBe(true);
  expect(h.disk.has('game-replay:v1:31:kropki:17')).toBe(true);
});
