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
import golden from '../../../../../../pkg/tripeaks/testdata/golden.json';
import en from '../../../i18n/locales/en.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { TriPeaksIcon } from '../common/GameIcons';
import TriPeaksGame from './TriPeaksGame';
import {
  availablePlays,
  createGame,
  deal,
  draw,
  exposed,
  hint,
  play,
  replay,
  undo,
  won,
} from './engine';

test('the Go and JS deals, opening moves, full clears and scores agree for every tier', () => {
  expect(golden.map((r) => r.difficulty)).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 3]);
  for (const round of golden) {
    const { seed, difficulty, board, stock, waste, actions, opening } = round;
    const generated = deal(seed, difficulty);
    expect(generated.board).toEqual(board);
    expect(generated.stock).toEqual(stock);
    expect(generated.waste).toBe(waste);
    expect(generated.solution).toEqual(actions);
    expect(availablePlays(generated)).toEqual(opening);
    let game = createGame(round);
    for (const action of actions) {
      const next = action.type === 'draw' ? draw(game) : play(game, action.pos);
      expect(next).not.toBe(game);
      expect(undo(next)).toBe(game);
      if (action.type === 'draw') {
        expect(availablePlays(game)).toEqual([]);
        expect(next.streak).toBe(0);
        expect(next.waste).toBe(game.stock[0]);
      } else {
        expect(next.points - game.points).toBe(
          game.streak + 1 + (action.pos < 3 ? 10 : 0),
        );
        expect(play(next, action.pos)).toBe(next);
      }
      game = next;
    }
    expect(won(game)).toBe(true);
    expect(game.points).toBe(round.points);
    expect(game.bestStreak).toBe(round.best_streak);
    expect(game.peaks).toBe(3);
    expect(game.waste).toBe(round.final_waste);
    expect(game.actions).toEqual(actions);
    expect(draw(game)).toBe(game);
    expect(replay(seed, difficulty, actions)).toEqual(game);
  }
});

test('different seeds do not share a deck or a fixed winning action sequence', () => {
  const seeds = [0, 3, 179, 319, 355, 0x9e3779b9, 0x3c6ef372, 0xffffffff];
  for (const difficulty of [1, 2, 3]) {
    const games = seeds.map((seed) => deal(seed, difficulty));
    const boards = games.map(({ board }) => board.join(','));
    const routes = games.map(({ solution }) => JSON.stringify(solution));
    expect(new Set(boards).size).toBe(seeds.length);
    expect(new Set(routes).size).toBe(seeds.length);
  }
  expect(replay(179, 1, golden[0].actions)).toBeNull();
});

test('a clear on the very last stock card replays', () => {
  const { solution } = deal(18, 3);
  expect(solution).toHaveLength(51);
  const end = replay(18, 3, solution);
  expect(end.stock).toEqual([]);
  expect(end.points).toBe(101);
  expect(won(end)).toBe(true);
});

test('neighbors wrap in both directions, but only after both supporting cards leave', () => {
  const game = createGame(golden[0]);
  expect(availablePlays(game)).toEqual([20]);
  expect(play(game, 0)).toBe(game); // Covered king on an ace
  expect(play(game, 23)).toBe(game); // Another ace
  expect(play(game, 21)).toBe(game); // Three is two ranks away
  expect(draw(game)).toBe(game);
  expect(exposed(1 << 21, 11)).toBe(false);
  expect(exposed(1 << 21, 12)).toBe(false);
  expect(exposed((1 << 20) | (1 << 21), 11)).toBe(true);
  expect(exposed((1 << 21) | (1 << 22), 12)).toBe(true);
  const position = { ...game, removed: (1 << 3) | (1 << 4) };
  const king = play(position, 0);
  expect(king.waste).toBe(26);
  expect(king.points).toBe(11);
  const ace = play(king, 23);
  expect(ace.waste).toBe(40);
  expect(ace.points).toBe(13);
  expect(ace.streak).toBe(2);
  expect(undo(undo(ace))).toBe(position);
});

test('replay accepts another real solution and rejects malformed actions, illegal draws, short and overlong logs', () => {
  const { seed, difficulty, actions } = golden[0];
  const alt = actions.slice();
  [alt[1], alt[3]] = [alt[3], alt[1]];
  expect(won(replay(seed, difficulty, alt))).toBe(true);
  for (const bad of [
    null,
    {},
    { type: 'undo' },
    { type: 'draw' },
    { type: 'play' },
    { type: 'play', pos: '20' },
    { type: 'play', pos: 20, extra: 1 },
    { __proto__: { pos: 20 }, type: 'play', extra: true },
    { __proto__: { type: 'play' }, pos: 20, extra: true },
    ...[-1, 28, 18, 0, null, 20.1].map((pos) => ({ type: 'play', pos })),
  ]) {
    expect(replay(seed, difficulty, [bad, ...actions.slice(1)])).toBeNull();
  }
  const invalidDraw = actions.slice();
  invalidDraw[4] = { type: 'draw', pos: null };
  for (const bad of [
    null,
    [],
    actions.slice(0, -1),
    [...actions, actions[0]],
    Array(52).fill(actions[0]),
    invalidDraw,
  ]) {
    expect(replay(seed, difficulty, bad)).toBeNull();
  }
  for (const seed of [-1, null, 0x100000000, 1.5])
    expect(deal(seed, 1)).toBeNull();
  expect(deal(0, 4)).toBeNull();
  expect(createGame(null)).toBeNull();
  expect(createGame({ ...golden[0], waste: golden[0].stock[0] })).toBeNull();
});

test('hints detect a losing branch and undo restores the previous winning choices', () => {
  let game = createGame(golden[4]);
  for (const action of golden[4].actions.slice(0, 11)) {
    game = action.type === 'draw' ? draw(game) : play(game, action.pos);
  }
  expect(availablePlays(game)).toContain(10);
  const branch = play(game, 10);
  expect(hint(branch)).toBeNull();
  expect(hint(undo(branch))).toEqual({ type: 'play', pos: 21 });
  let stuck = branch;
  for (let i = branch.actions.length; i < 51; i++) {
    const moves = availablePlays(stuck);
    if (!moves.length && !stuck.stock.length) break;
    stuck = moves.length ? play(stuck, moves[0]) : draw(stuck);
  }
  expect(availablePlays(stuck)).toEqual([]);
  expect(stuck.stock).toEqual([]);
  expect(won(stuck)).toBe(false);
  expect(draw(stuck)).toBe(stuck);
  expect(undo(stuck)).not.toBe(stuck);
});

test('the cards section registers one skill game, its icon and all level names', () => {
  expect(GAME_PAGES.tripeaks).toBeDefined();
  expect(GAME_ICONS.tripeaks).toBe(TriPeaksIcon);
  expect(GAME_ORDER.filter((key) => key === 'tripeaks')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('tripeaks')).map((s) => s.key),
  ).toEqual(['cards']);
  const t = (key) => en.translation[key];
  expect(getGameMetaMap(t).tripeaks).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'TriPeaks Solitaire',
  });
  expect(getGameLevelNames(t).tripeaks).toEqual(['Easy', 'Standard', 'Hard']);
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
            won: true,
            points: round.points,
            best_streak: round.best_streak,
          },
        },
      })),
    },
    onSettled: mock(() => {}),
    ...overrides,
  };
  let view;
  act(() => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <TriPeaksGame {...props} />
      </I18nextProvider>,
    );
  });
  const find = (className) => view.root.findByProps({ className });
  const button = (label) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.includes(label));
  const card = (pos) => view.root.findByProps({ 'data-pos': pos });
  const click = (node) =>
    act(() => {
      node.props.onClick();
    });
  async function start() {
    click(find('tp-levels').findAllByType('button')[difficulty - 1]);
    await act(async () => {
      await find('tp-start').props.onClick();
    });
  }
  function move(action) {
    const node = action.type === 'draw' ? find('tp-stock') : card(action.pos);
    expect(node.props.disabled).toBe(false);
    click(node);
  }
  return { props, view, find, button, card, click, start, move };
}

test('the table highlights all legal moves, suggests a win and undoes a draw without submitting an unfinished round', async () => {
  const round = golden[4];
  const { props, view, find, button, card, click, start, move } =
    await mount(round);
  try {
    await start();
    expect(props.startRound).toHaveBeenCalledWith(2);
    expect(props.replay.beginSession).toHaveBeenCalledWith(81);
    const highlighted = () =>
      view.root
        .findAllByProps({ 'data-playable': true })
        .map((node) => node.props['data-pos']);
    expect(highlighted()).toEqual([23, 24]);
    expect(view.root.findAllByProps({ className: 'tp-crown' })).toHaveLength(3);
    expect(card(0).props.disabled).toBe(true);
    expect(find('tp-stock').props.disabled).toBe(true);
    expect(button('Undo').props.disabled).toBe(true);
    click(button('Hint'));
    expect(card(23).props['data-hint']).toBe(true);
    round.actions.slice(0, 4).forEach(move);
    expect(find('tp-streak').findByType('b').children.at(-1)).toBe('4');
    click(button('Hint'));
    expect(find('tp-stock').props['data-hint']).toBe(true);
    move(round.actions[4]);
    expect(find('tp-streak').findByType('b').children.at(-1)).toBe('0');
    click(button('Undo'));
    expect(find('tp-streak').findByType('b').children.at(-1)).toBe('4');
    expect(find('tp-stock').findByType('b').children).toEqual(['23']);
    click(button('Restart'));
    click(button('Restart'));
    expect(highlighted()).toEqual(round.opening);
    expect(props.startRound).toHaveBeenCalledTimes(1);
    click(button('Leave'));
    click(button('Leave'));
    expect(props.replay.release).toHaveBeenCalledTimes(1);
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
      'All three peaks cleared!',
    ]);
    expect(
      view.root
        .findByProps({ role: 'status' })
        .findByType('strong')
        .children.join(''),
    ).toContain('94 points');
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

test('invalid deals and a settlement for a different session never replace this round', async () => {
  const round = golden[0];
  const { view, props, start, move, button } = await mount(round);
  try {
    for (const bad of [
      { session_id: 0 },
      { difficulty: 3 },
      { stock: round.stock.slice(1) },
      { waste: round.board[0] },
    ]) {
      props.startRound.mockResolvedValueOnce({
        data: { ...round, session_id: 81, ...bad },
      });
      await start();
      expect(props.replay.beginSession).not.toHaveBeenCalled();
    }
    await start();
    props.replay.send.mockResolvedValueOnce({
      data: {
        session_id: 80,
        score: 1,
        detail: {
          won: true,
          points: round.points,
          best_streak: round.best_streak,
        },
      },
    });
    round.actions.forEach(move);
    await act(async () => {});
    expect(props.onSettled).not.toHaveBeenCalled();
    await act(async () => {
      await button(en.translation['重新提交']).props.onClick();
    });
    expect(props.onSettled).toHaveBeenCalledTimes(1);
    expect(props.onSettled.mock.calls[0][0].session_id).toBe(81);
  } finally {
    act(() => view.unmount());
  }
});
