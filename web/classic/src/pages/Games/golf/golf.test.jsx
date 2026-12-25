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
import { act, create } from 'react-test-renderer';
import { expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/golf/testdata/golden.json';
import en from '../../../i18n/locales/en.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { GolfIcon } from '../common/GameIcons';
import GolfGame from './GolfGame';
import {
  availablePlays,
  createGame,
  deal,
  draw,
  perfect,
  play,
  replay,
  undo,
  won,
} from './engine';

test('Go and JS agree on deals, play order, draws, bonuses and final state', () => {
  expect(golden.map((r) => r.difficulty)).toEqual([
    1, 2, 3, 1, 2, 3, 1, 2, 3, 3,
  ]);
  for (const round of golden) {
    const { seed, difficulty, board, waste, stock, opening, actions } = round;
    const generated = deal(seed, difficulty);
    expect(generated.board).toEqual(board);
    expect([...board.flat(), waste, ...stock].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 52 }, (_, i) => i + 1),
    );
    expect(generated.stock).toEqual(stock);
    expect(generated.waste).toBe(waste);
    expect(generated.solution).toEqual(actions);
    expect(availablePlays(generated)).toEqual(opening);
    let game = createGame(round);
    for (const action of actions) {
      const next = action.type === 'draw' ? draw(game) : play(game, action.col);
      expect(next).not.toBe(game);
      expect(undo(next)).toBe(game);
      if (action.type === 'draw') {
        expect(availablePlays(game)).toEqual([]);
        expect(next.streak).toBe(0);
        expect(next.waste).toBe(game.stock[0]);
        expect(next.points).toBe(game.points);
      } else {
        expect(next.waste).toBe(game.board[action.col].at(-1));
        expect(next.streak).toBe(game.streak + 1);
        expect(next.board[action.col]).toEqual(
          game.board[action.col].slice(0, -1),
        );
        if (!next.board[action.col].length)
          expect(play(next, action.col)).toBe(next);
      }
      game = next;
    }
    expect(won(game)).toBe(true);
    expect(perfect(game)).toBe(round.perfect);
    expect(game.points).toBe(round.points);
    expect(game.bestStreak).toBe(round.best_streak);
    expect(game.stock.length).toBe(round.stock_left);
    expect(game.waste).toBe(round.final_waste);
    expect(game.actions).toEqual(actions);
    expect(draw(game)).toBe(game);
    expect(replay(seed, difficulty, actions)).toEqual(game);
  }
});

test('consecutive seeds vary rank layouts and winning sequences at every difficulty', () => {
  for (const difficulty of [1, 2, 3]) {
    const boards = new Set();
    const paths = new Set();
    for (let seed = 0; seed < 96; seed++) {
      const game = deal(seed, difficulty);
      boards.add(
        game.board
          .flat()
          .map((card) => card % 13)
          .join(','),
      );
      paths.add(JSON.stringify(game.solution));
      let state = game;
      for (const step of game.solution) {
        state = step.type === 'draw' ? draw(state) : play(state, step.col);
      }
      expect(won(state)).toBe(true);
    }
    expect(boards.size).toBe(96);
    expect(paths.size).toBe(96);
  }
  expect(replay(1, 1, golden[0].actions)).toBeNull();
});

test('only exposed ranks can play and the hard level stops at both ends', () => {
  for (const difficulty of [1, 2, 3]) {
    const game = {
      ...createGame(golden[difficulty - 1]),
      waste: 14,
      board: [[2, 6], [13], [28], [1], [3], [], [39]],
    };
    expect(availablePlays(game)).toEqual(difficulty === 3 ? [2] : [1, 2, 6]);
    expect(play(game, 0)).toBe(game);
    expect(play(game, 5)).toBe(game);
    expect(draw(game)).toBe(game);
    const king = {
      ...game,
      waste: 26,
      board: [[12], [14], [39], [], [], [], []],
    };
    expect(availablePlays(king)).toEqual(difficulty === 3 ? [0] : [0, 1]);
  }
});

test('the last draw can still win, and a no-draw clear receives the perfect bonus', () => {
  const final = replay(7, 1, golden[3].actions);
  expect(final.stock).toHaveLength(0);
  expect(won(undo(final))).toBe(false);
  expect(draw(undo(final))).toBe(undo(final));
  expect(final.points).toBe(300);
  const fallback = replay(59, 3, golden[5].actions);
  expect(perfect(fallback)).toBe(false);
  expect(fallback.stock).toHaveLength(11);
  const clean = replay(473, 3, golden[9].actions);
  expect(perfect(clean)).toBe(true);
  expect(clean.streak).toBe(35);
  expect(clean.points).toBe(350 + 34 * 5 + 16 * 20 + 100);
});

test('replay accepts an alternative clear and rejects mutations, nulls and unfinished games', () => {
  const alt = golden[2].actions.slice();
  [5, 4, 5, 2, 0].forEach((col, i) => {
    alt[i] = { type: 'play', col };
  });
  expect(won(replay(0, 3, alt))).toBe(true);
  // These two difficulties have identical cards but only one allows K ↔ A.
  expect(golden[7].board).toEqual(golden[8].board);
  expect(replay(golden[8].seed, 3, golden[7].actions)).toBeNull();
  const { actions } = golden[0];
  for (const bad of [
    null,
    {},
    [],
    { type: 'undo' },
    { type: 'draw' },
    { type: 'play' },
    { type: 'play', col: 0, extra: true },
    { __proto__: { col: 0 }, type: 'play', extra: 1 },
    ...[-1, 7, 1, 0.2, null, '0', false].map((col) => ({ type: 'play', col })),
  ]) {
    expect(replay(0, 1, [bad, ...actions.slice(1)])).toBeNull();
  }
  for (const bad of [
    null,
    [],
    actions.slice(0, -1),
    [...actions, { type: 'draw' }],
    Array(52).fill(actions[0]),
    [actions[0], { type: 'draw', col: null }, ...actions.slice(2)],
  ])
    expect(replay(0, 1, bad)).toBeNull();
  for (const seed of [-1, null, 0x100000000, 1.5])
    expect(deal(seed, 1)).toBeNull();
  expect(deal(0, 4)).toBeNull();
  expect(createGame(null)).toBeNull();
  for (const invalid of [
    { waste: golden[0].stock[0] },
    { difficulty: 3 },
    { board: golden[0].board.flat() },
    { stock: golden[0].stock.slice(1) },
    { waste: 53 },
    { waste: 1.5 },
  ])
    expect(createGame({ ...golden[0], ...invalid })).toBeNull();
});

test('the cards section registers one skill game, its icon and all level names', () => {
  expect(GAME_PAGES.golf).toBeDefined();
  expect(GAME_ICONS.golf).toBe(GolfIcon);
  expect(GAME_ORDER.filter((key) => key === 'golf')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('golf')).map((s) => s.key),
  ).toEqual(['cards']);
  const t = (key) => en.translation[key];
  expect(getGameMetaMap(t).golf).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'Golf Solitaire',
  });
  expect(getGameLevelNames(t).golf).toEqual(['Easy', 'Medium', 'Hard']);
});

// Keep all state local to this renderer, including translation and replay transport.
async function mount(round, overrides = {}) {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, keySeparator: false });
  const { board, stock, waste, difficulty } = round;
  const props = {
    ready: true,
    symbol: 'coin',
    startRound: mock(async () => ({
      data: { session_id: 81, difficulty, board, stock, waste },
    })),
    replay: {
      hasPending: mock(() => false),
      release: mock(() => {}),
      beginSession: mock(() => {}),
      send: mock(async () => ({
        data: {
          session_id: 81,
          score: difficulty,
          reward: 1,
          detail: {
            difficulty,
            won: true,
            points: round.points,
            best_streak: round.best_streak,
            stock_left: round.stock_left,
            perfect: round.perfect,
          },
        },
      })),
    },
    onSettled: mock(() => {}),
    ...overrides,
  };
  const keyboard = new EventTarget();
  function press(key, modifiers = {}) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), {
      key,
      ...modifiers,
    });
    act(() => {
      keyboard.dispatchEvent(event);
    });
    return event.defaultPrevented;
  }
  let view;
  act(() => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <GolfGame {...props} />
      </I18nextProvider>,
      { createNodeMock: () => ({ ownerDocument: { defaultView: keyboard } }) },
    );
  });
  const find = (className) => view.root.findByProps({ className });
  const button = (label) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.includes(label));
  const card = (col) => view.root.findByProps({ 'data-col': col });
  const click = (node) =>
    act(() => {
      node.props.onClick();
    });
  async function start() {
    click(find('golf-levels').findAllByType('button')[difficulty - 1]);
    await act(async () => {
      await find('golf-start').props.onClick();
    });
  }
  function move(action) {
    const node = action.type === 'draw' ? find('golf-stock') : card(action.col);
    expect(node.props.disabled).toBe(false);
    click(node);
  }
  return {
    props,
    view,
    find,
    button,
    card,
    click,
    start,
    move,
    press,
    keyboard,
  };
}

test('keyboard shortcuts, undo and restart restore highlights, streak and stock without a new session', async () => {
  const round = golden[0];
  const { props, view, find, button, card, click, start, press, keyboard } =
    await mount(round);
  try {
    await start();
    expect(props.startRound).toHaveBeenCalledWith(1);
    expect(props.replay.beginSession).toHaveBeenCalledWith(81);
    const highlighted = () =>
      view.root
        .findAllByProps({ 'data-playable': true })
        .map((n) => n.props['data-col']);
    expect(highlighted()).toEqual([0]);
    expect(card(0).props['aria-label']).toBe('Column 1, 7 of spades');
    expect(card(1).props.disabled).toBe(true);
    expect(find('golf-stock').props.disabled).toBe(true);
    expect(button('Undo').props.disabled).toBe(true);
    expect(press('1', { ctrlKey: true })).toBe(false);
    expect(press('1', { isComposing: true })).toBe(false);
    press('1', { repeat: true });
    press('2');
    press(' ');
    expect(highlighted()).toEqual([0]);
    expect(press('1')).toBe(true);
    expect(find('golf-streak').findByType('b').children.at(-1)).toBe('1');
    expect(find('golf-stock').props.disabled).toBe(false);
    keyboard.closest = (selector) =>
      selector.startsWith('button') ? {} : null;
    expect(press(' ')).toBe(false);
    expect(find('golf-stock').findByType('b').children).toEqual(['23']);
    delete keyboard.closest;
    expect(press(' ')).toBe(true);
    expect(highlighted()).toEqual([2, 6]);
    expect(find('golf-streak').findByType('b').children.at(-1)).toBe('0');
    expect(find('golf-stock').findByType('b').children).toEqual(['22']);
    expect(press('z')).toBe(true);
    expect(find('golf-stock').findByType('b').children).toEqual(['23']);
    expect(find('golf-streak').findByType('b').children.at(-1)).toBe('1');
    press(' ');
    press('7');
    click(button('Restart'));
    expect(press('Z')).toBe(false);
    click(button('Restart'));
    expect(highlighted()).toEqual(round.opening);
    expect(button('Undo').props.disabled).toBe(true);
    expect(props.startRound).toHaveBeenCalledTimes(1);
    click(button('Leave'));
    click(button('Leave'));
    expect(press('1')).toBe(false);
    expect(props.replay.release).toHaveBeenCalledTimes(1);
    expect(props.replay.send).not.toHaveBeenCalled();
  } finally {
    act(() => view.unmount());
  }
});

test('an exhausted stock with no match prompts undo instead of submitting a loss', async () => {
  const round = golden[0];
  const { view, props, find, start, move, button, click } = await mount(round);
  try {
    await start();
    let game = createGame(round);
    while (!won(game)) {
      const col = availablePlays(game).at(-1);
      const next = col === undefined ? draw(game) : play(game, col);
      if (next === game) break;
      move(next.actions.at(-1));
      game = next;
    }
    expect(game.stock.length).toBe(0);
    expect(won(game)).toBe(false);
    expect(find('golf-status').children).toEqual([
      en.translation['games.golf.deadlock'],
    ]);
    expect(find('golf-stock').props.disabled).toBe(true);
    click(button('Undo'));
    expect(find('golf-status').props['data-stuck']).toBeUndefined();
    expect(props.replay.send).not.toHaveBeenCalled();
  } finally {
    act(() => view.unmount());
  }
});

test('a winning replay omits undone actions and retries the exact same log once after a lost response', async () => {
  const round = golden[2];
  const { view, props, start, move, button, click } = await mount(round);
  props.replay.send.mockImplementationOnce(async () => {
    throw new Error('offline');
  });
  try {
    await start();
    move(round.actions[0]);
    click(button('Undo'));
    round.actions.forEach(move);
    await act(async () => {});
    expect(props.onSettled).not.toHaveBeenCalled();
    const retry = button(en.translation['重新提交']);
    await act(async () => {
      await Promise.all([retry.props.onClick(), retry.props.onClick()]);
    });
    const payload = { session_id: 81, actions: round.actions };
    expect(props.replay.send.mock.calls).toEqual([[payload], [payload]]);
    expect(props.onSettled).toHaveBeenCalledTimes(1);
    expect(view.root.findByType('h2').children).toEqual([
      'All seven columns cleared!',
    ]);
    expect(
      view.root
        .findByProps({ role: 'status' })
        .findByType('strong')
        .children.join(''),
    ).toContain('440 points');
  } finally {
    act(() => view.unmount());
  }
});

test('verification and previous pending logs block new deals', async () => {
  for (const ready of [false, true]) {
    const { view, props, start } = await mount(golden[0], { ready });
    try {
      props.replay.hasPending.mockReturnValue(true);
      await start();
      expect(props.startRound).not.toHaveBeenCalled();
      expect(props.replay.release).toHaveBeenCalledTimes(ready ? 1 : 0);
    } finally {
      act(() => view.unmount());
    }
  }
});

test('invalid deals and inconsistent receipts never replace this round', async () => {
  const round = golden[0];
  const { view, props, start, move, button } = await mount(round);
  try {
    for (const bad of [
      { session_id: 0 },
      { difficulty: 3 },
      { stock: round.stock.slice(1) },
      { waste: round.board[0][0] },
    ]) {
      props.startRound.mockResolvedValueOnce({
        data: { ...round, session_id: 81, ...bad },
      });
      await start();
      expect(props.replay.beginSession).not.toHaveBeenCalled();
    }
    await start();
    const detail = {
      difficulty: round.difficulty,
      won: true,
      points: round.points,
      best_streak: round.best_streak,
      stock_left: round.stock_left,
      perfect: round.perfect,
    };
    const badReceipts = [
      { session_id: 80 },
      { reward: -1 },
      { detail: { ...detail, difficulty: 2 } },
      { detail: { ...detail, points: 9999 } },
      { detail: { ...detail, stock_left: 99 } },
    ];
    for (const bad of badReceipts) {
      props.replay.send.mockResolvedValueOnce({
        data: { session_id: 81, score: 1, reward: 0, detail, ...bad },
      });
    }
    round.actions.forEach(move);
    await act(async () => {});
    for (let i = 0; i < badReceipts.length; i++) {
      expect(props.onSettled).not.toHaveBeenCalled();
      await act(async () => {
        await button(en.translation['重新提交']).props.onClick();
      });
    }
    expect(props.onSettled).toHaveBeenCalledTimes(1);
    expect(props.onSettled.mock.calls[0][0].session_id).toBe(81);
  } finally {
    act(() => view.unmount());
  }
});
