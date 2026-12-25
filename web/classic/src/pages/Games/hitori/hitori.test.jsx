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
import vectors from '../../../../../../pkg/hitori/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { HitoriIcon } from '../common/GameIcons';
import { createReplayStore } from '../common/gameStorage';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import HitoriGame from './HitoriGame';
import { analyze, generate, validPuzzle, verify } from './engine';
import { submitHitori, validReceipt } from './session';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Hitori level ${puzzle.difficulty}, seed ${seed} matches the Go generator`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(verify(puzzle, solution.map(Boolean))).toBe(false);
    const start = analyze(
      puzzle,
      solution.map(() => 0),
    );
    expect(start.solved).toBe(false);
    const solved = analyze(
      puzzle,
      solution.map((v) => v || 2),
    );
    expect(solved.solved).toBe(true);
    expect(solved.regions).toBe(1);
    const { size: n, grid } = puzzle;
    const lines = Array.from({ length: n }, (_, i) => i);
    expect(
      lines.some((i) => new Set(grid.slice(i * n, (i + 1) * n)).size < n),
    ).toBe(true);
    expect(
      lines.some((i) => new Set(lines.map((j) => grid[j * n + i])).size < n),
    ).toBe(true);
    for (const [i, black] of solution.entries()) {
      if (!black) continue;
      expect(start.duplicates.has(i)).toBe(true);
      expect(
        grid.some(
          (digit, j) =>
            digit === grid[i] &&
            !solution[j] &&
            (Math.floor(i / n) === Math.floor(j / n) || i % n === j % n),
        ),
      ).toBe(true);
    }
  });
}

const puzzle = {
  size: 5,
  grid: [
    2, 2, 3, 4, 5, 2, 3, 4, 5, 1, 3, 4, 5, 1, 2, 4, 5, 1, 2, 3, 5, 1, 2, 3, 4,
  ],
};
const mask = (...black) => puzzle.grid.map((_, i) => Number(black.includes(i)));
const receipt = {
  session_id: 8,
  score: 1,
  best_score: 2,
  balance: 3.5,
  reward: 0,
  limited_by: '',
  free_daily_limit: 10,
  rule: {
    daily_rewards: 1,
    min_seconds_per_coin: 180,
    tiers: [{ score: 2, coins: 1 }],
  },
  detail: { won: true, difficulty: 1, size: 5 },
  progress: {
    plays_today: 1,
    rewards_today: 0,
    ip_rewards_today: 0,
    seconds_today: 7,
    earned_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    pending_reward: 0,
  },
};

test('three independent checks accept alternative shadings, circles stay white', () => {
  expect(analyze(puzzle, mask()).duplicates).toEqual(new Set([0, 1, 5]));
  expect(analyze(puzzle, mask(5)).duplicates).toEqual(new Set([0, 1]));
  expect(analyze(puzzle, mask(1)).duplicates).toEqual(new Set([0, 5]));
  expect(analyze(puzzle, mask(0, 1, 5)).adjacent).toEqual(new Set([0, 1, 5]));
  expect(analyze(puzzle, mask(1, 5))).toMatchObject({
    duplicates: new Set(),
    adjacent: new Set(),
    isolated: new Set([0]),
    regions: 2,
    solved: false,
  });
  expect(analyze(puzzle, [2, ...mask(1, 5).slice(1)]).isolated).toEqual(
    new Set([0]),
  );
  expect(verify(puzzle, mask(0))).toBe(true);
  expect(verify(puzzle, mask(0, 6))).toBe(true);
  expect(verify(puzzle, mask(0, 9, 10))).toBe(true);
  for (const invalid of [
    mask(5),
    mask(1),
    mask(0, 1),
    mask(0, 5),
    mask(1, 5),
    Array(25).fill(1),
  ])
    expect(verify(puzzle, invalid)).toBe(false);
});

test('invalid dimensions, sparse cells, marks and digits are rejected', () => {
  for (const [level, seed] of [
    [0, 1],
    [4, 1],
    [1.2, 1],
    [1, -1],
    [1, 2 ** 32],
    [1, null],
  ])
    expect(generate(level, seed)).toBeNull();
  const cells = mask(0);
  for (const invalid of [
    null,
    [],
    Array(25),
    cells.slice(1),
    [...cells, 1],
    [cells],
  ]) {
    expect(verify(puzzle, invalid)).toBe(false);
    expect(validPuzzle({ size: 5, grid: invalid })).toBe(false);
  }
  for (const change of [{ size: 6 }, { difficulty: 2 }, { size: '5' }])
    expect(verify({ ...puzzle, ...change }, cells)).toBe(false);
  for (const digit of [6, 0, -1, 1.5, '1', null, false, [1]]) {
    const grid = [digit, ...puzzle.grid.slice(1)];
    expect(verify({ size: 5, grid }, cells)).toBe(false);
  }
  for (const v of [2, -1, 1.5, '1', true, null, undefined, [1]]) {
    expect(verify(puzzle, [v, ...cells.slice(1)])).toBe(false);
  }
  expect(verify(puzzle, [...cells.slice(0, -1), false])).toBe(false);
  expect(verify(puzzle, [...cells.slice(0, -1), -0])).toBe(false);
});

test('registered once as a free puzzle with a level score and a custom icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'hitori')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('hitori')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).hitori).toMatchObject({
    name: 'games.hitori.name',
    description: 'games.hitori.description',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((k) => k).hitori).toEqual([
    'games.hitori.easy',
    'games.hitori.medium',
    'games.hitori.hard',
  ]);
  expect(GAME_PAGES.hitori).toBeDefined();
  expect(GAME_ICONS.hitori).toBe(HitoriIcon);
  let tree;
  act(() => {
    tree = create(<HitoriIcon />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  const view = (extra) => (
    <I18nextProvider i18n={i18n}>
      <HitoriGame
        ready
        symbol='✦'
        onStart={async () => ({ data: { ...puzzle, session_id: 12 } })}
        {...props}
        {...extra}
      />
    </I18nextProvider>
  );
  let tree;
  act(() => {
    tree = create(view());
  });
  const button = (name) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes('games.hitori.' + name));
  const cells = () =>
    tree.root
      .findAllByType('button')
      .filter((node) => node.props.className?.includes('hitori-cell'));
  return {
    root: tree.root,
    update: (props) => act(() => tree.update(view(props))),
    button,
    cells,
    click: async (name) => act(async () => button(name).props.onClick()),
    tap: (i) => act(() => cells()[i].props.onClick()),
    key: (key, props = {}) =>
      act(() =>
        tree.root.findByProps({ className: 'hitori-board' }).props.onKeyDown({
          key,
          preventDefault() {},
          ...props,
        }),
      ),
    unmount: () => act(() => tree.unmount()),
  };
}

test('start validates difficulty and only needs the public grid, size and id', async () => {
  const levels = [];
  const { grid, size } = vectors.boards.find((b) => b.puzzle.size === 7).puzzle;
  const game = renderGame({
    onStart: async (level) => {
      levels.push(level);
      return {
        data: {
          ...(levels.length === 1 ? puzzle : { size, grid }),
          session_id: 9,
        },
      };
    },
  });
  await game.click('hard');
  await game.click('start');
  expect(game.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.hitori.invalid',
  ]);
  expect(game.cells()).toHaveLength(0);
  await game.click('start');
  expect(levels).toEqual([3, 3]);
  expect(game.cells()).toHaveLength(49);
  expect(game.cells().map((node) => Number(node.children[0]))).toEqual(grid);
  game.unmount();
});

test('three-state edits, context menu, undo and reset update live rule hints', async () => {
  const game = renderGame();
  await game.click('start');
  const cell = (i) => game.cells()[i].props;
  expect(game.button('finish').props.disabled).toBe(true);
  expect(cell(0)['aria-label']).toContain('games.hitori.duplicate');
  game.tap(0);
  expect(cell(0).className).toContain('is-black');
  expect(game.button('finish').props.disabled).toBe(false);
  game.tap(0);
  expect(cell(0).className).toContain('is-circle');
  expect(cell(0)['aria-invalid']).toBe(true);
  game.tap(0);
  expect(cell(0)['aria-label']).toContain('games.hitori.undecided');
  act(() => cell(0).onContextMenu({ preventDefault() {} }));
  expect(cell(0)['aria-label']).toContain('games.hitori.circled');
  game.tap(1);
  game.tap(5);
  expect(cell(0).className).toContain('is-isolated');
  expect(cell(0)['aria-label']).toContain('games.hitori.isolated');
  expect(game.button('finish').props.disabled).toBe(true);
  game.tap(2);
  for (const i of [1, 2]) {
    expect(cell(i).className).toContain('is-adjacent');
    expect(cell(i)['aria-invalid']).toBe(true);
  }
  await game.click('reset');
  expect(cell(1)['aria-label']).toContain('games.hitori.undecided');
  await game.click('undo');
  expect(cell(2).className).toContain('is-adjacent');
  await game.click('undo');
  expect(cell(1).className).not.toContain('is-adjacent');
  game.unmount();
});

test('keyboard focus stays on the grid, editing shortcuts and undo preserve notes', async () => {
  const game = renderGame();
  await game.click('start');
  game.key('ArrowLeft');
  game.key('ArrowRight');
  game.key('ArrowDown');
  const focused = () => game.cells().findIndex((c) => c.props.tabIndex === 0);
  expect(focused()).toBe(6);
  game.key('B');
  expect(game.cells()[6].props.className).toContain('is-black');
  game.key(' ');
  expect(game.cells()[6].props.className).toContain('is-circle');
  game.key('Enter');
  expect(game.cells()[6].props['aria-label']).toContain(
    'games.hitori.undecided',
  );
  game.key('o');
  game.key('Delete');
  game.key('ArrowUp');
  game.key('z', { ctrlKey: true });
  expect(focused()).toBe(6);
  expect(game.cells()[6].props.className).toContain('is-circle');
  game.unmount();
});

test('new games require confirmation, invalid drafts cannot replace the puzzle', async () => {
  const saved = [];
  const game = renderGame({
    onResume: async () => ({
      data: { ...puzzle, session_id: 10 },
      marks: [3, ...mask().slice(1)],
    }),
    onProgress: (id, marks) => saved.push({ id, marks }),
  });
  await game.click('start');
  expect(game.button('confirm')).toBeDefined();
  await game.click('cancel');
  await game.click('resume');
  expect(saved).toEqual([{ id: 10, marks: mask() }]);
  game.tap(3);
  expect(saved.at(-1)).toEqual({ id: 10, marks: mask(3) });
  game.unmount();
});

test('resume strips circles on submit and freezes the same payload for retries', async () => {
  const sent = [];
  const marks = mask(0);
  marks[6] = 2;
  const game = renderGame({
    onResume: async () => ({ data: { ...puzzle, session_id: 8 }, marks }),
    onFinish: async (body) => {
      sent.push(body);
      if (sent.length === 1) return { network: true, error: 'offline' };
      if (sent.length === 2) return { limited: true, error: 'limited' };
      return { data: receipt };
    },
  });
  await game.click('resume');
  expect(game.cells()[6].props.className).toContain('is-circle');
  await game.click('finish');
  for (const error of ['offline', 'limited']) {
    expect(game.root.findByProps({ role: 'alert' }).children).toEqual([error]);
    expect(game.button('reset').props.disabled).toBe(true);
    game.tap(0);
    game.key('Delete');
    expect(game.cells()[0].props.className).toContain('is-black');
    await game.click('retry');
  }
  const expected = { session_id: 8, difficulty: 1, cells: mask(0) };
  expect(sent).toEqual([expected, expected, expected]);
  await game.click('again');
  expect(game.cells()).toHaveLength(0);
  game.unmount();
});

test('a same-turn double click starts and settles only once, including retries', async () => {
  let starts = 0;
  let finishes = 0;
  const game = renderGame({
    onStart: async () => {
      starts++;
      return { data: { session_id: 8, ...puzzle } };
    },
    onFinish: async () => {
      finishes++;
      if (finishes === 1) throw new Error('lost response');
      if (finishes === 2) return { data: { ...receipt, session_id: 7 } };
      return { data: receipt };
    },
  });
  const double = async (name) => {
    const click = game.button(name).props.onClick;
    await act(async () => {
      await Promise.all([click(), click()]);
    });
  };
  await double('start');
  expect(starts).toBe(1);
  game.tap(0);
  await double('finish');
  expect(finishes).toBe(1);
  await double('retry');
  expect(finishes).toBe(2);
  expect(game.button('again')).toBeUndefined();
  expect(game.cells()[0].props.disabled).toBe(true);
  await double('retry');
  expect(finishes).toBe(3);
  expect(game.button('again')).toBeDefined();
  game.unmount();
});

test('malformed deals cannot replace a draft or supply private fields', async () => {
  let progress = 0;
  const game = renderGame({
    onProgress: () => progress++,
  });
  for (const data of [
    null,
    { ...puzzle, session_id: 0 },
    { ...puzzle, session_id: '9' },
    { ...puzzle, session_id: 9, seed: 0 },
    { ...puzzle, session_id: 9, solution: mask(0) },
  ]) {
    game.update({ onStart: async () => ({ data }) });
    await game.click('start');
    expect(game.cells()).toHaveLength(0);
    expect(progress).toBe(0);
  }
  game.unmount();
});

test('remote changes sync without echo, reset undo, and close a superseded board', async () => {
  const saved = [];
  let leaves = 0;
  const game = renderGame({
    onLeave: () => leaves++,
    onProgress: (_, marks) => saved.push(marks),
  });
  await game.click('start');
  game.tap(1);
  const sync = (id, marks) =>
    game.update({
      snapshot: { value: { session_id: id, marks } },
    });
  sync(12, [null, ...mask().slice(1)]);
  expect(game.cells()[1].props.className).toContain('is-black');
  sync(12, mask(0));
  expect(game.cells()[0].props.className).toContain('is-black');
  expect(game.button('undo').props.disabled).toBe(true);
  expect(saved).toEqual([mask(), mask(1)]);
  sync(13, mask(5));
  expect(game.cells()).toHaveLength(0);
  expect(leaves).toBe(1);
  game.unmount();
});

test('a pending board stays frozen until another tab clears the settled session', async () => {
  const game = renderGame({
    onFinish: async () => ({ network: true, error: 'offline' }),
  });
  await game.click('start');
  game.tap(0);
  await game.click('finish');
  game.update({ snapshot: { value: { session_id: 12, marks: mask(1) } } });
  expect(game.cells()[0].props.className).toContain('is-black');
  expect(game.button('retry')).toBeDefined();
  game.update({ snapshot: { value: null } });
  expect(game.cells()).toHaveLength(0);
  expect(game.button('start')).toBeDefined();
  game.unmount();
});

test('invalid and mismatched receipts cannot change a win or wallet', () => {
  const payload = { session_id: 8, difficulty: 1 };
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const change of [
    { session_id: 7 },
    { session_id: '8' },
    { score: 2 },
    { detail: null },
    { detail: { ...receipt.detail, won: false } },
    { detail: { ...receipt.detail, size: 7 } },
    { detail: { ...receipt.detail, difficulty: 2 } },
    { reward: -1 },
    { reward: '1' },
    { balance: Infinity },
    { best_score: 0 },
    { free_daily_limit: null },
    { limited_by: 'other' },
    { progress: {} },
    { progress: { ...receipt.progress, seconds_today: -1 } },
    { rule: null },
    { rule: { ...receipt.rule, tiers: {} } },
    { rule: { ...receipt.rule, tiers: [null] } },
  ]) {
    expect(validReceipt({ ...receipt, ...change }, payload)).toBe(false);
  }
});

test('an uncertain settlement survives a tab change until a matching receipt arrives', async () => {
  const data = new Map();
  const storage = {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i],
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const tab = (user = 1) => createReplayStore(() => storage, user, 'hitori');
  const payload = { session_id: 8, difficulty: 1, cells: mask(0) };
  tab().save(payload, Date.now());
  expect(tab(2).list().value).toHaveLength(0);
  for (const reply of [
    null,
    {},
    { success: 'true', data: receipt },
    { success: true, data: null },
    { success: true, data: { ...receipt, score: 3 } },
    { success: true, data: { ...receipt, balance: '10' } },
    { success: false, message: {} },
  ]) {
    const response = await submitHitori(tab(), payload, async () => ({
      data: reply,
    }));
    expect(response.network).toBe(true);
    expect(tab().list().value[0].payload).toEqual(payload);
  }
  const restored = tab().list().value[0];
  const result = await submitHitori(
    tab(),
    restored.payload,
    async (url, body) => {
      expect(url).toBe('/api/game/hitori/finish');
      expect(body).toEqual(payload);
      return { data: { success: true, data: receipt } };
    },
  );
  expect(result.data).toEqual(receipt);
  expect(tab().list().value).toHaveLength(0);
});
