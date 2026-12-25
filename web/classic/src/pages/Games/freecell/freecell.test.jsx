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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import vectors from '../../../../../../pkg/freecell/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import {
  AUTO,
  UNDO,
  MAX_ACTIONS,
  applyAction,
  canMove,
  hint,
  legalTargets,
  moveCode,
  newGame,
  replay,
  safeSource,
  smartTarget,
  supermoveLimit,
} from './engine';

const i18n = i18next.createInstance();
const patch = mock();
const start = mock();
const send = mock();
let page;
let FreeCell;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
  // Load the page only after replacing the shared application shell. The
  // engine, registry and golden vectors above have no browser dependencies.
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <main>{children}</main>,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: { balance: 0, symbol: '✦' }, patch }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => '' }),
    PlayTurnstile: () => null,
  }));
  mock.module('../common/usePendingReplay', () => ({
    usePendingReplay: () => ({
      pending: [],
      hasPending: () => false,
      beginSession: mock(),
      send,
    }),
  }));
  mock.module('../common/skill', () => ({
    SkillSide: () => null,
    GameClock: () => '00:00',
    skillResultMessage: () => ({ text: 'Paid' }),
    playSkillFeedback: mock(),
  }));
  mock.module('../common/sound', () => ({ playSound: mock() }));
  mock.module('../common/api', () => ({
    gamePost: start,
    withTurnstile: (path) => path,
  }));
  ({ default: FreeCell } = await import('./index'));
});

afterEach(() => {
  if (page) act(() => page.unmount());
  page = null;
  patch.mockClear();
  start.mockClear();
  send.mockClear();
});

test('FreeCell appears once in cards, with its icon, lazy page and level score', () => {
  expect(GAME_ORDER.filter((key) => key === 'freecell')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('freecell')).map((s) => s.key),
  ).toEqual(['cards']);
  expect(GAME_ICONS.freecell.displayName).toBe('FreeCellIcon');
  expect(GAME_PAGES.freecell).toBeDefined();
  const t = i18n.t.bind(i18n);
  expect(getGameMetaMap(t).freecell).toMatchObject({
    name: 'FreeCell Solitaire',
    score: 'level',
    kind: 'skill',
  });
  expect(getGameLevelNames(t).freecell).toEqual(['Relaxed', 'Classic']);
});

test('all certified shuffles and high-bit variants win with the server action log', () => {
  const checked = [new Set(), new Set()];
  for (const { seed, difficulty, actions, moves } of vectors.deals) {
    const game = replay(seed, difficulty, actions);
    expect(game?.won, difficulty + ' / ' + seed).toBe(true);
    expect(game.moves).toBe(moves);
    expect(game.actions).toBe(moves + 2 * (actions.match(/-/g)?.length ?? 0));
    expect(game.foundations).toEqual([13, 13, 13, 13]);
    expect(game.piles.flat()).toHaveLength(0);
    expect(applyAction(game, UNDO)).toBeNull();
    if (seed < 128) checked[difficulty - 1].add(seed);
  }
  expect(checked.map((seeds) => seeds.size)).toEqual([128, 128]);
});

test('opening decks, intermediate runs, safe cascades and undo match the shared checkpoints', () => {
  for (const {
    seed,
    difficulty,
    actions,
    piles,
    foundations,
    moves,
    won,
  } of vectors.positions) {
    const game = actions
      ? replay(seed, difficulty, actions)
      : newGame(seed, difficulty);
    expect(game.piles).toEqual(piles);
    expect(game.foundations).toEqual(foundations);
    expect(game.moves).toBe(moves);
    expect(game.won).toBe(won);
    if (!actions) {
      expect(piles.map((p) => p.length)).toEqual([
        7, 7, 7, 7, 6, 6, 6, 6, 0, 0, 0, 0,
      ]);
      expect(piles.flat().sort((a, b) => a - b)).toEqual(
        Array.from({ length: 52 }, (_, i) => i + 1),
      );
    }
  }
});

test('an empty destination cannot double its own supermove capacity', () => {
  const game = {
    ...newGame(0, 1),
    piles: [
      [8, 20, 6, 18, 4, 16, 2, 14],
      [22],
      [],
      [],
      [11],
      [12],
      [13],
      [10],
      [9],
      [7],
      [5],
      [],
    ],
  };
  expect(supermoveLimit(game, 1)).toBe(8);
  expect(supermoveLimit(game, 2)).toBe(4);
  expect(canMove(game, 0, 1, 8)).toBe(true);
  expect(canMove(game, 0, 2, 4)).toBe(true);
  expect(canMove(game, 0, 2, 5)).toBe(false);
  expect(applyAction(game, '024').piles[2]).toEqual([4, 16, 2, 14]);
  for (const { seed, difficulty, actions, move, empty } of vectors.overLimit) {
    const initial = replay(seed, difficulty, actions);
    const to = Number(move[1]);
    expect(!initial.piles[to].length).toBe(empty);
    expect(supermoveLimit(initial, to) + 1).toBe(Number(move[2]));
    expect(replay(seed, difficulty, actions + move)).toBeNull();
  }
});

test('same-color pairs, gaps within runs and incorrect foundations stay blocked', () => {
  const game = {
    ...newGame(0, 1),
    piles: [[7], [19, 5], [6, 44], [20, 4], [], [], [], [], [14], [], [], []],
  };
  expect(canMove(game, 1, 0, 2)).toBe(true);
  for (const code of ['242', '342', '101', '8c1', '1c1']) {
    expect(applyAction(game, code)).toBeNull();
  }
  expect(applyAction(game, '8d1').foundations).toEqual([0, 1, 0, 0]);
});

test('capacity matches the available cells and usable columns for every space count', () => {
  for (let free = 0; free <= 4; free++) {
    for (let empty = 0; empty < 8; empty++) {
      const piles = Array.from({ length: 12 }, (_, i) =>
        (i < 8 ? i < 8 - empty : i < 12 - free) ? [i + 1] : [],
      );
      expect(supermoveLimit({ piles }, 0)).toBe((free + 1) * 2 ** empty);
      if (empty)
        expect(supermoveLimit({ piles }, 7)).toBe(
          (free + 1) * 2 ** (empty - 1),
        );
    }
  }
  const boundary = replay(0, 2, '081-'.repeat(MAX_ACTIONS / 2));
  expect(boundary.actions).toBe(MAX_ACTIONS);
  expect(boundary.moves).toBe(0);
  expect(applyAction(boundary, '081')).toBeNull();
  expect(hint(boundary)).toBeNull();
});

test('only safe foundation moves are automatic, and undo restores the full batch', () => {
  const game = {
    ...newGame(0, 1),
    piles: [[3], [], [], [], [], [], [], [], [15], [], [], []],
    foundations: [2, 1, 1, 0],
  };
  expect(safeSource(game)).toBe(8);
  expect(smartTarget(game, 8, 1)).toBe(13);
  const next = applyAction(game, AUTO);
  expect(next.foundations).toEqual([2, 2, 1, 0]);
  expect(applyAction(next, AUTO)).toBeNull();
  expect(legalTargets(next, 0, 1)).toContain(12);
  expect(applyAction(next, UNDO)).toEqual({ ...game, actions: 2 });
  const ready = {
    ...game,
    piles: game.piles.map((p, i) => (i === 1 ? [28] : p)),
  };
  const batch = applyAction(ready, AUTO);
  expect(batch.foundations).toEqual([3, 2, 2, 0]);
  expect(batch.moves).toBe(1);
  expect(applyAction(batch, UNDO)).toEqual({ ...ready, actions: 2 });
});

test('hints are playable and malformed, excessive or impossible actions fail', () => {
  for (const level of [1, 2]) {
    const game = newGame(0, level);
    const { from, to, count } = hint(game);
    expect(canMove(game, from, to, count)).toBe(true);
    expect(applyAction(game, moveCode(from, to, count)).moves).toBe(1);
    expect(game.moves).toBe(0);
  }
  for (const bad of [0, 3, null, 1.5]) expect(newGame(1, bad)).toBeNull();
  for (const log of [
    null,
    1,
    [],
    '',
    '-',
    '++',
    '081--',
    '08',
    '0810',
    '080',
    '082',
    '081181',
    'c01',
    '801',
    '00a',
    '0C1',
    '0f1',
    '0?1',
    '081-'.repeat(MAX_ACTIONS / 2 + 1),
  ]) {
    expect(replay(0, 1, log)).toBeNull();
  }
});

function button(text) {
  return page.root
    .findAllByType('button')
    .find((b) => b.children.includes(text));
}
function slot(pile, count) {
  return page.root
    .findAllByType('button')
    .find(
      (b) =>
        b.props['data-pile'] === pile &&
        (count === undefined
          ? b.props['data-count'] <= 1
          : b.props['data-count'] === count),
    );
}
async function deal(difficulty) {
  start.mockResolvedValueOnce({
    data: { session_id: 50, seed: 0, difficulty },
  });
  act(() => {
    page = create(
      <I18nextProvider i18n={i18n}>
        <FreeCell />
      </I18nextProvider>,
    );
  });
  if (difficulty === 2) act(() => button('Classic').props.onClick());
  await act(async () => {
    await button('Deal cards').props.onClick();
  });
  expect(start).toHaveBeenCalledWith(
    '/api/game/freecell/start',
    { difficulty },
    expect.any(Function),
  );
}
function shortcut(key) {
  const table = page.root.findByProps({ className: 'fc-table' });
  act(() => table.props.onKeyDown({ key, preventDefault: mock() }));
}

test('select, highlight, smart move, keyboard hints, undo and cancelled redeal stay local', async () => {
  await deal(2);
  act(() => slot(0).props.onClick({}));
  expect(slot(0).props['aria-pressed']).toBe(true);
  expect(slot(8).props['data-target']).toBe(true);
  act(() => slot(8).props.onClick({}));
  expect(slot(8).props['data-count']).toBe(1);
  shortcut('u');
  expect(slot(8).props['data-count']).toBe(0);
  shortcut('h');
  expect(page.root.findAllByProps({ 'data-hint': true })).toHaveLength(1);
  shortcut('Escape');
  shortcut('1');
  shortcut('1');
  expect(button('Undo').props.disabled).toBe(false);
  act(() => button('New deal').props.onClick());
  act(() => button(en.translation['取消']).props.onClick());
  expect(button('Undo').props.disabled).toBe(false);
  expect(start).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});

test('only the highlighted end of a receiving column accepts the selected card', async () => {
  await deal(2);
  act(() => slot(0).props.onClick({}));
  expect(slot(4).props['data-target']).toBe(true);
  expect(slot(4, 2).props['data-target']).toBe(false);
  act(() => slot(4, 2).props.onClick({}));
  expect(button('Undo').props.disabled).toBe(true);
  expect(slot(4, 2).props['aria-pressed']).toBe(true);
  shortcut('Escape');
  act(() => slot(0).props.onClick({}));
  act(() => slot(4).props.onClick({}));
  expect(button('Undo').props.disabled).toBe(false);
});

test('a malformed or mismatched deal is rejected without losing the current game', async () => {
  await deal(1);
  shortcut('a');
  const collected = slot(13).props['aria-label'];
  act(() => button('New deal').props.onClick());
  for (const data of [
    { session_id: 0, seed: 0, difficulty: 1 },
    { session_id: 51, seed: 4294967296, difficulty: 1 },
    { session_id: 51, seed: 0, difficulty: 2 },
  ]) {
    start.mockResolvedValueOnce({ data });
    await act(async () => {
      await button('Deal cards').props.onClick();
    });
    expect(page.root.findByProps({ role: 'alert' }).children).toContain(
      en.translation['加载失败，请刷新重试'],
    );
  }
  act(() => button(en.translation['取消']).props.onClick());
  expect(slot(13).props['aria-label']).toBe(collected);
  expect(button('Undo').props.disabled).toBe(false);
  expect(send).not.toHaveBeenCalled();
});

test('touch collects an exposed ace and the clock limits all actions including undo', async () => {
  const clock = spyOn(Date, 'now');
  try {
    clock.mockReturnValue(1000);
    await deal(1);
    const { from, to } = hint(newGame(0, 1));
    act(() =>
      slot(from).props.onClick({ nativeEvent: { pointerType: 'touch' } }),
    );
    expect(slot(to).props['data-count']).toBe(1);
    shortcut('u');
    for (let i = 0; i < 3; i++) {
      shortcut('a');
      shortcut('u');
    }
    shortcut('a');
    expect(slot(to).props['data-count']).toBe(0);
    expect(page.root.findByProps({ role: 'alert' }).children).toContain(
      en.translation['操作太快了，请稍后再试'],
    );
    clock.mockReturnValue(2000);
    shortcut('a');
    expect(slot(to).props['data-count']).toBe(1);
  } finally {
    clock.mockRestore();
  }
});

test('play a winning deal from the buttons, retry exactly the same log and apply the reward once', async () => {
  const clock = spyOn(Date, 'now');
  try {
    clock.mockReturnValue(1000);
    await deal(1);
    clock.mockReturnValue(181000);
    send
      .mockResolvedValueOnce({ network: true })
      .mockResolvedValueOnce({ data: { score: 1, balance: 1, reward: 1 } });
    const { actions } = vectors.deals.find(
      (v) => v.seed === 0 && v.difficulty === 1,
    );
    for (const code of actions.match(/[+-]|.../g)) {
      if (code === AUTO) shortcut('a');
      else {
        const [from, to, count] = [...code].map((s) => parseInt(s, 16));
        act(() => slot(from, count).props.onClick({}));
        expect(slot(to).props['data-target'], code).toBe(true);
        act(() => slot(to).props.onClick({}));
      }
    }
    await act(async () => {});
    expect(send).toHaveBeenCalledWith({ session_id: 50, actions });
    expect(patch).not.toHaveBeenCalled();
    await act(async () => {
      const retry = button('Retry submission').props.onClick;
      await Promise.all([retry(), retry()]);
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toEqual({ session_id: 50, actions });
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith({ score: 1, balance: 1, reward: 1 });
  } finally {
    clock.mockRestore();
  }
});
