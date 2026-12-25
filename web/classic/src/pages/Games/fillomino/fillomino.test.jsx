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
import golden from '../../../../../../pkg/fillomino/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
  getGameLevelNames,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { FillominoIcon } from '../common/GameIcons';
import {
  createReplayStore,
  readGameStorage,
  PUZZLE_STORAGE_LIMIT,
} from '../common/gameStorage';
import {
  generate,
  verify,
  validPuzzle,
  validSession,
  validMarks,
  parseDraft,
  validReplay,
  matchesReceipt,
} from './engine';
import FillominoGame from './FillominoGame';
import {
  accountMatches,
  useFillominoAccount,
  useFillominoDraft,
} from './useFillominoDraft';

const { puzzle, solution } = golden.boards[0];
const session = { ...puzzle, session_id: 15 };
const payload = { session_id: 15, grid: solution };
const receipt = {
  session_id: 15,
  score: 1,
  reward: 0,
  balance: 3,
  best_score: 1,
  limited_by: '',
  free_daily_limit: 10,
  progress: { plays_today: 1 },
  rule: { tiers: [{ score: 2, coins: 1 }] },
};

test('one puzzle entry, three difficulty labels, lazy page and custom icon', () => {
  expect(GAME_ORDER.filter((k) => k === 'fillomino')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('fillomino')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).fillomino).toMatchObject({
    name: 'games.fillomino.name',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).fillomino).toEqual([
    'games.fillomino.easy',
    'games.fillomino.medium',
    'games.fillomino.hard',
  ]);
  expect(GAME_PAGES.fillomino).toBeDefined();
  expect(GAME_ICONS.fillomino).toBe(FillominoIcon);
});

test('Go and JS agree on complete public and private boards at uint32 boundaries', () => {
  expect(golden.boards).toHaveLength(21);
  for (const fixture of golden.boards) {
    const actual = generate(fixture.puzzle.level, fixture.seed);
    expect(actual).toEqual({
      puzzle: fixture.puzzle,
      solution: fixture.solution,
    });
    expect(verify(actual.puzzle, actual.solution)).toBe(true);
  }
});

for (const [index, size] of [5, 7, 9].entries()) {
  test(`${size}×${size} matches the Go digest for 2000 spread-out seeds`, () => {
    const hash = createHash('sha256');
    for (let i = 0; i < 2000; i++) {
      const seed = Math.imul(i, 2654435761) >>> 0;
      const { puzzle, solution } = generate(index + 1, seed);
      expect(puzzle.size).toBe(size);
      expect(verify(puzzle, solution)).toBe(true);
      hash.update(JSON.stringify([puzzle, solution]));
    }
    expect(hash.digest('hex')).toBe(golden.sha256[index]);
  });
}

test('validates fixed clues, multi-solution grids, saved marks and final receipts', () => {
  const alternate = structuredClone(solution);
  [alternate[3][2], alternate[4][0]] = [alternate[4][0], alternate[3][2]];
  expect(verify(puzzle, alternate)).toBe(true);
  const wrong = structuredClone(puzzle);
  wrong.clues[0][1] = 4;
  expect(verify(wrong, solution)).toBe(false);
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, seed: 7 })).toBe(false);
  expect(validPuzzle({ ...puzzle, level: '1' })).toBe(false);
  for (const args of [
    [1, -0],
    [1, 2 ** 32],
    [3, -1],
    ['1', 1],
    [0, 1],
    [4, 0],
    [1, 2.1],
  ])
    expect(() => generate(...args)).toThrow();
  for (const invalid of [null, false, '1', -0, -1, 1.5, 6, undefined]) {
    const marks = structuredClone(solution);
    marks[1][0] = invalid;
    expect(validMarks(marks)).toBe(false);
    expect(validPuzzle({ ...puzzle, clues: marks })).toBe(false);
    expect(validReplay({ ...payload, grid: marks })).toBe(false);
  }
  for (const grid of [
    [],
    Array(5),
    solution.slice(1),
    [null, ...solution.slice(1)],
    Array(6).fill(Array(6).fill(1)),
  ]) {
    expect(verify(puzzle, grid)).toBe(false);
    expect(parseDraft({ session_id: 15, marks: grid })).toBeNull();
  }
  expect(validReplay(payload)).toBe(true);
  expect(validReplay({ ...payload, score: 1 })).toBe(false);
  expect(validReplay({ ...payload, grid: puzzle.clues })).toBe(false);
  expect(matchesReceipt(payload, receipt)).toBe(true);
  for (const change of [
    { session_id: 16 },
    { score: 2 },
    { reward: -1 },
    { balance: NaN },
    { progress: {} },
    { rule: null },
    { rule: { tiers: [null] } },
  ])
    expect(matchesReceipt(payload, { ...receipt, ...change })).toBe(false);
});

function renderGame(props = {}, width) {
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
        <FillominoGame
          ready
          symbol='✦'
          onStart={async () => ({ data: session })}
          {...props}
        />
      </I18nextProvider>,
      {
        createNodeMock({ props }) {
          return width && props.className === 'fillomino-window'
            ? { clientWidth: width }
            : null;
        },
      },
    );
  });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (node) =>
          node.children.includes('games.fillomino.' + key) ||
          node.props['aria-label'] === 'games.fillomino.' + key,
      );
  const cells = () => tree.root.findAllByProps({ role: 'gridcell' });
  const cell = (index) => cells().find((el) => el.props['data-cell'] === index);
  const grid = () => tree.root.findByProps({ role: 'grid' });
  return {
    button,
    cell,
    cells,
    grid,
    click: (key) =>
      act(() => {
        button(key).props.onClick();
      }),
    start: async (key = 'start') => {
      await act(async () => {
        await button(key).props.onClick();
      });
    },
    tool: (n) =>
      act(() =>
        tree.root
          .findByProps({ role: 'toolbar' })
          .findAllByType('button')
          [n - 1].props.onClick(),
      ),
    tap: (i) => act(() => cell(i).props.onClick({ detail: 0 })),
    key: (key) =>
      act(() => grid().props.onKeyDown({ key, preventDefault() {} })),
    alerts: () =>
      tree.root
        .findAllByProps({ role: 'alert' })
        .map((node) => node.children[0]),
    unmount: () => act(() => tree.unmount()),
  };
}

test('tap and drag include clues in merge feedback, undo a whole stroke, erase and reset', async () => {
  const saves = [];
  const game = renderGame({ onProgress: (id, g) => saves.push([id, g]) });
  await game.start();
  expect(saves.at(-1)).toEqual([15, puzzle.clues]);
  expect(game.cell(1).props.disabled).toBe(true);
  game.tap(1);
  expect(game.cell(1).children).toEqual(['5']);
  game.tool(2);
  game.tap(0);
  expect(game.cell(5).props.className).toContain('complete');
  game.click('undo');
  expect(game.cell(0).children).toEqual([]);
  const pointer = {
    button: 0,
    pointerId: 3,
    preventDefault() {},
    currentTarget: { closest: () => ({ focus() {} }), setPointerCapture() {} },
  };
  game.tool(1);
  act(() => game.cell(7).props.onPointerDown(pointer));
  // Captured touch moves arrive on the original target.
  const hit = { dataset: { cell: '8' } };
  act(() =>
    game.grid().props.onPointerMove({
      ...pointer,
      currentTarget: {
        ownerDocument: { elementFromPoint: () => hit },
        contains: () => true,
      },
    }),
  );
  act(() => game.grid().props.onPointerUp(pointer));
  act(() => game.cell(3).props.onPointerEnter(pointer));
  expect(game.cell(3).children).toEqual([]);
  expect(game.alerts()).toContain('games.fillomino.conflict');
  for (const id of [7, 8])
    expect(game.cell(id).props['aria-invalid']).toBe(true);
  game.click('undo');
  expect(saves.at(-1)[1]).toEqual(puzzle.clues);
  expect(game.alerts()).toEqual([]);
  act(() => game.cell(7).props.onPointerDown(pointer));
  act(() => game.cell(8).props.onPointerEnter(pointer));
  act(() => game.grid().props.onPointerCancel(pointer));
  act(() => game.cell(8).props.onContextMenu({ preventDefault() {} }));
  expect(game.cell(8).children).toEqual([]);
  game.click('erase');
  game.tap(7);
  expect(game.cell(7).children).toEqual([]);
  game.tool(5);
  game.tap(3);
  game.click('reset');
  expect(saves.at(-1)[1]).toEqual(puzzle.clues);
  game.click('undo');
  expect(game.cell(3).children).toEqual(['5']);
  game.unmount();
});

test('keyboard follows arrows, protects clues and accepts 9 on the large board', async () => {
  const hard = generate(3, 42).puzzle;
  const game = renderGame({
    onStart: async (level) => ({ data: { ...hard, session_id: level } }),
  });
  game.click('hard');
  await game.start();
  game.key('ArrowLeft');
  game.key('ArrowUp');
  const at = hard.clues.flat().indexOf(0);
  for (let i = 0; i < Math.floor(at / 9); i++) game.key('ArrowDown');
  for (let i = 0; i < at % 9; i++) game.key('ArrowRight');
  game.key('9');
  expect(game.cell(at).children).toEqual(['9']);
  game.key('Backspace');
  expect(game.cell(at).children).toEqual([]);
  game.key('3');
  game.key('Delete');
  expect(game.cell(at).children).toEqual([]);
  game.unmount();
});

for (const viewport of [320, 375]) {
  test(`${viewport}px layout offers every column with 44px minimum cell width`, async () => {
    const width = viewport - 30;
    const hard = generate(3, 0).puzzle;
    const game = renderGame(
      { onResume: async () => ({ data: { ...hard, session_id: 9 } }) },
      width,
    );
    await game.start('resume');
    const visible = game.cells().length / 9;
    expect(visible).toBe(viewport === 320 ? 6 : 7);
    expect(visible * 44 + 6).toBeLessThanOrEqual(width);
    expect(game.cell(8)).toBeUndefined();
    for (let i = 0; i < 9 - visible; i++) game.click('next');
    expect(game.cell(8)).toBeDefined();
    expect(game.button('next').props.disabled).toBe(true);
    game.click('previous');
    for (let i = 0; i < 8; i++) game.key('ArrowRight');
    expect(game.cell(8).props['aria-selected']).toBe(true);
    game.unmount();
  });
}

test('submission sends the full board once and a settled board cannot be edited', async () => {
  const request = Promise.withResolvers();
  const sent = [];
  const game = renderGame({
    onFinish: (body) => {
      sent.push(body);
      return request.promise;
    },
  });
  await game.start();
  expect(game.button('submit').props.disabled).toBe(true);
  solution.flat().forEach((value, i) => {
    if (!puzzle.clues.flat()[i]) {
      game.tool(value);
      game.tap(i);
    }
  });
  const submit = game.button('submit').props;
  expect(submit.disabled).toBe(false);
  act(() => {
    submit.onClick();
    submit.onClick();
  });
  expect(sent).toEqual([payload]);
  expect(game.button('leave').props.disabled).toBe(true);
  expect(game.button('reset').props.disabled).toBe(true);
  await act(async () => request.resolve({ data: receipt }));
  expect(game.button('submit').props.disabled).toBe(true);
  expect(game.cell(0).props.disabled).toBe(true);
  game.click('leave');
  game.unmount();
});

test('resume ignores a corrupted clue and retry keeps the original submission', async () => {
  const saved = structuredClone(solution);
  saved[0][1] = 3;
  const invalid = renderGame({
    onResume: async () => ({ data: session, grid: saved }),
  });
  await invalid.start('resume');
  expect(invalid.cell(1).children).toEqual(['5']);
  expect(invalid.button('submit').props.disabled).toBe(true);
  invalid.unmount();

  const sent = [];
  const game = renderGame({
    onResume: async () => ({ data: session, grid: solution }),
    onFinish: async (body) => {
      sent.push(body);
      return sent.length === 1
        ? { network: true, error: 'offline' }
        : { data: receipt };
    },
  });
  await game.start('resume');
  await game.start('submit');
  expect(game.alerts()).toContain('offline');
  expect(game.cell(0).props.disabled).toBe(true);
  await game.start('retry');
  expect(sent).toEqual([payload, payload]);
  expect(game.alerts()).toEqual([]);
  game.unmount();
});

test('unmount retires in-flight start and submit callbacks', async () => {
  const start = Promise.withResolvers();
  const opened = [];
  let game = renderGame({
    onStart: () => start.promise,
    onOpen: (id) => opened.push(id),
  });
  game.click('start');
  game.unmount();
  await act(async () => start.resolve({ data: session }));
  expect(opened).toEqual([]);
  const finish = Promise.withResolvers();
  let reads = 0;
  game = renderGame({
    onResume: async () => ({ data: session, grid: solution }),
    onFinish: () => finish.promise,
  });
  await game.start('resume');
  game.click('submit');
  game.unmount();
  await act(async () =>
    finish.resolve({
      get data() {
        reads++;
        return receipt;
      },
    }),
  );
  expect(reads).toBe(0);
});

// Each renderer owns a real hook and event subscription. Tabs share only
// this in-memory Storage implementation, never globals or module mocks.
function browserStore() {
  const items = new Map();
  const disk = {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i],
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, raw) => items.set(key, raw),
    removeItem: (key) => items.delete(key),
  };
  const storage = () => disk;
  const options = {
    locks: null,
    storage,
    read: (key, limit) => readGameStorage(key, limit, storage),
    write: (key, value) => {
      disk.setItem(key, JSON.stringify(value));
      return { ok: true };
    },
    remove: (key) => {
      disk.removeItem(key);
      return { ok: true };
    },
  };
  return { disk, options };
}

function renderTab(options, user = 7) {
  const events = new EventTarget();
  let draft, tree;
  function Tab({ user }) {
    draft = useFillominoDraft(user, { ...options, events });
    return null;
  }
  act(() => {
    tree = create(<Tab user={user} />);
  });
  return {
    get draft() {
      return draft;
    },
    update: (user) => act(() => tree.update(<Tab user={user} />)),
    sync: (key) =>
      act(() => {
        events.dispatchEvent(Object.assign(new Event('storage'), { key }));
      }),
    unmount: () => act(() => tree.unmount()),
  };
}
const draftKey = 'fillomino:v1:7';
const replayKey = 'game-replay:v1:7:fillomino:15';

test('a stale tab cannot overwrite, delete or restore edits even before the storage event', () => {
  const { disk, options } = browserStore();
  const a = renderTab(options);
  a.draft.open(15);
  act(() => a.draft.save(15, puzzle.clues));
  const b = renderTab(options);
  expect(b.draft.open(15)).toEqual(puzzle.clues);
  const old = b.draft;
  act(() => a.draft.save(15, solution));
  act(() => old.save(15, puzzle.clues));
  expect(b.draft.revision).toBe(1);
  act(() => old.clear(15));
  expect(b.draft.open(15)).toEqual(solution);
  b.sync('fillomino:v1:8');
  expect(b.draft.revision).toBe(1);
  act(() => a.draft.clear(15));
  const stale = b.draft;
  b.sync(draftKey);
  act(() => stale.save(15, solution));
  expect(disk.getItem(draftKey)).toBeNull();
  expect(b.draft.open(15)).toBeNull();
  a.unmount();
  b.unmount();
});

test('account changes and unmount invalidate old draft writers and replay completion', async () => {
  const { disk, options } = browserStore();
  const tab = renderTab(options);
  const old = tab.draft;
  old.open(15);
  act(() => old.save(15, solution));
  const resolve = await old.beginReplay(payload, false);
  const before = disk.getItem(replayKey);
  expect(before).toBeTruthy();
  tab.update(8);
  expect(tab.draft.open(15)).toBeNull();
  expect(tab.draft.pending).toEqual([]);
  act(() => tab.draft.save(15, puzzle.clues));
  expect(await resolve()).toBeFalsy();
  act(() => {
    old.clear(15);
    old.save(15, puzzle.clues);
  });
  expect(disk.getItem(replayKey)).toBe(before);
  expect(JSON.parse(disk.getItem(draftKey)).marks).toEqual(solution);
  expect(JSON.parse(disk.getItem('fillomino:v1:8')).marks).toEqual(
    puzzle.clues,
  );
  tab.update(7);
  expect(tab.draft.pending[0].payload).toEqual(payload);
  const finish = await tab.draft.beginReplay(payload, true);
  tab.unmount();
  expect(await finish()).toBeFalsy();
  expect(disk.getItem(replayKey)).toBe(before);
});

test('broken and oversized records degrade to a clean board, memory saves survive write failure', () => {
  for (const raw of [
    '{bad',
    JSON.stringify({ session_id: 15, marks: [1] }),
    JSON.stringify({ session_id: 15, marks: solution }) +
      ' '.repeat(PUZZLE_STORAGE_LIMIT),
  ]) {
    const { disk, options } = browserStore();
    disk.setItem(draftKey, raw);
    const tab = renderTab(options);
    expect(tab.draft.open(15)).toBeNull();
    expect(tab.draft.warning).toBe(true);
    act(() => tab.draft.save(15, puzzle.clues));
    expect(JSON.parse(disk.getItem(draftKey)).marks).toEqual(puzzle.clues);
    tab.unmount();
  }
  const { disk, options } = browserStore();
  const tab = renderTab({ ...options, write: () => ({ ok: false }) });
  tab.draft.open(15);
  act(() => tab.draft.save(15, solution));
  expect(tab.draft.warning).toBe(true);
  expect(disk.getItem(draftKey)).toBeNull();
  act(() => tab.draft.leave());
  expect(tab.draft.open(15)).toEqual(solution);
  act(() => tab.draft.clear(15));
  expect(tab.draft.open(15)).toBeNull();
  tab.unmount();
});

test('malformed and oversized replays cannot block new sessions or replace a pending receipt', async () => {
  const { disk, options } = browserStore();
  const store = createReplayStore(options.storage, 7, 'fillomino');
  store.save(payload, Date.now());
  disk.setItem(
    replayKey,
    disk.getItem(replayKey) + ' '.repeat(PUZZLE_STORAGE_LIMIT),
  );
  const tab = renderTab(options);
  expect(tab.draft.pending).toEqual([]);
  expect(disk.getItem(replayKey)).toBeNull();
  store.save({ ...payload, grid: puzzle.clues }, Date.now());
  tab.sync(replayKey);
  expect(tab.draft.pending).toEqual([]);
  expect(disk.getItem(replayKey)).toBeNull();
  tab.draft.open(15);
  const resolve = await tab.draft.beginReplay(payload, false);
  const alternate = structuredClone(payload);
  [alternate.grid[3][2], alternate.grid[4][0]] = [
    alternate.grid[4][0],
    alternate.grid[3][2],
  ];
  store.save(alternate, Date.now());
  await act(async () => {
    expect(await resolve()).toBe(false);
  });
  expect(JSON.parse(disk.getItem(replayKey)).payload).toEqual(alternate);
  expect(tab.draft.revision).toBe(1);
  tab.unmount();
});

test('the request account follows cross-tab login and logout even while React still has the old ID', () => {
  const { disk, options } = browserStore();
  const events = new EventTarget();
  let tree, active;
  function Account() {
    active = useFillominoAccount(7, events, options.read);
    return null;
  }
  disk.setItem('user', '{"id":7}');
  act(() => {
    tree = create(<Account />);
  });
  expect(active).toBe(true);
  disk.setItem('user', '{"id":8}');
  expect(accountMatches(7, options.read)).toBe(false);
  const notify = () =>
    act(() => {
      events.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user' }),
      );
    });
  notify();
  expect(active).toBe(false);
  disk.setItem('user', '{"id":7}');
  notify();
  expect(active).toBe(true);
  disk.removeItem('user');
  notify();
  expect(active).toBe(false);
  act(() => tree.unmount());
});
