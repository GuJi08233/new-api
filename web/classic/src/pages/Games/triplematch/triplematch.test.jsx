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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterAll, beforeAll, expect, mock, test } from 'bun:test';
import round from '../../../../../../pkg/triplematch/testdata/round.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { applyAction, canUse, createGame, isCovered, isOver } from './engine';

const pick = (id) => ({ type: 'pick', tile_id: id });
const replay = (ids) => ids.map(pick).reduce(applyAction, createGame(round));

test('the Go deal clears in the browser with the same score and no tools', () => {
  const game = replay(round.solution);
  expect(game.remaining).toBe(0);
  expect(game.tray).toEqual([]);
  expect(game.score).toBe(10500);
  expect(game.combo).toBe(14);
  expect(game.actions).toEqual(round.solution.map(pick));
  expect(applyAction(game, { type: 'shuffle' })).toBe(game);
});

test('the same full tool replay wins with the server combo and score', () => {
  let game = createGame(round);
  for (const action of round.tool_actions) {
    if (action.type !== 'pick') {
      expect(canUse(game, action.type)).toBe(true);
      expect(applyAction(game, { ...action, tile_id: 0 })).toBe(game);
    }
    game = applyAction(game, action);
  }
  expect(game.actions).toEqual(round.tool_actions);
  expect(game.picks).toBe(46);
  expect(game.used).toEqual({ stash: true, shuffle: true, undo: true });
  expect(game.remaining).toBe(0);
  expect(game.score).toBe(3000);
  expect(game.combo).toBe(4);
});

test('malformed actions cannot change the board or enter the recording', () => {
  const game = createGame(round);
  for (const action of [
    null,
    {},
    { type: 'pick' },
    pick(0),
    pick('4'),
    pick(43),
    { type: 'clear' },
  ]) {
    expect(applyAction(game, action)).toBe(game);
  }
  expect(game.actions).toEqual([]);
});

test('diagonal overlap across layers blocks picks, touching edges do not', () => {
  const initial = createGame({
    tiles: [
      { id: 1, kind: 0, layer: 0, x: 1, y: 1 },
      { id: 2, kind: 0, layer: 2, x: 2, y: 2 },
      { id: 3, kind: 0, layer: 3, x: 4, y: 2 },
    ],
  });
  expect(applyAction(initial, pick(1))).toBe(initial);
  const moved = applyAction(initial, pick(2));
  expect(moved.tray).toEqual([2]);
  expect(applyAction(moved, pick(2))).toBe(moved);
  expect(isCovered(moved, moved.tiles[0])).toBe(false);
  expect(isCovered(initial, initial.tiles[0])).toBe(true);
  const undo = applyAction(moved, { type: 'undo' });
  expect(isCovered(undo, undo.tiles[0])).toBe(true);
  expect(canUse(applyAction(undo, pick(2)), 'undo')).toBe(false);
});

test('grouped picks undo by time, stash returns to its original slot and shuffle matches Go', () => {
  const game = replay([4, 8, 35, 9]);
  expect(game.tray).toEqual([4, 35, 8, 9]);
  expect(applyAction(replay([4, 8, 35]), { type: 'undo' }).tray).toEqual([
    4, 8,
  ]);
  const stashed = applyAction(game, { type: 'stash' });
  expect(stashed.stash).toEqual([4, 35, 8]);
  expect(stashed.tray).toEqual([9]);
  const shuffled = applyAction(stashed, { type: 'shuffle' });
  expect(shuffled.tiles.map((tile) => tile.kind)).toEqual(round.shuffled);
  expect(applyAction(shuffled, { type: 'shuffle' })).toBe(shuffled);
  const returned = applyAction(shuffled, pick(35));
  expect(returned.tray).toEqual([9, 35]);
  expect(applyAction(returned, { type: 'undo' }).stash).toEqual([4, 35, 8]);
  const full = applyAction(returned, pick(4));
  expect(applyAction(full, { type: 'stash' })).toBe(full);
});

test('a triple on the seventh slot clears before loss and scores chained matches', () => {
  const six = replay([4, 8, 9, 10, 15, 16]);
  const lost = applyAction(six, pick(35));
  expect(isOver(lost)).toBe(true);
  expect(lost.remaining).toBe(42);
  expect(applyAction(lost, { type: 'stash' })).toBe(lost);
  const cleared = applyAction(six, pick(14));
  expect(cleared.tray).toEqual([4, 9, 15, 16]);
  const combo = applyAction(cleared, pick(20));
  expect(combo.score).toBe(300);
  expect(combo.combo).toBe(2);
  expect(applyAction(combo, { type: 'undo' }).tray).toEqual([4]);
  expect([37, 38, 42].map(pick).reduce(applyAction, combo).combo).toBe(0);
});

const i18n = i18next.createInstance();
const post = mock(async () => ({
  data: {
    success: true,
    data: { ...round, session_id: 17, max_actions_per_second: 10 },
  },
}));
const send = mock();
const patch = mock();
let TripleMatch;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Banner: () => null,
    Modal: { confirm: mock() },
  }));
  mock.module('../../../helpers', () => ({ API: { post }, showError: mock() }));
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <>{children}</>,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: {}, patch }),
  }));
  mock.module('../common/usePendingReplay', () => ({
    usePendingReplay: () => ({
      pending: [],
      hasPending: () => false,
      beginSession: mock(),
      send,
    }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => 'test token' }),
    PlayTurnstile: () => null,
  }));
  mock.module('../common/effects', () => ({
    announceWin: mock(),
    celebrate: mock(),
    spawnBurst: mock(),
  }));
  mock.module('../common/sound', () => ({ playSound: mock() }));
  mock.module('../common/gameAchievements', () => ({
    recordGameResult: mock(),
    resultEventId: mock(),
  }));
  ({ default: TripleMatch } = await import('./index.jsx'));
});
afterAll(() => mock.restore());

test('the hub registers a dedicated icon and three difficulty tiers under puzzles', async () => {
  const { GAME_PAGES, GAME_ICONS } = await import('../registry');
  expect(GAME_PAGES.triplematch).toBeDefined();
  expect(GAME_ICONS.triplematch.displayName).toBe('TripleMatchIcon');
  expect(GAME_ORDER.filter((key) => key === 'triplematch')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) =>
      section.games.includes('triplematch'),
    ).map((section) => section.key),
  ).toEqual(['puzzles']);
  const t = (key) => key;
  expect(getGameMetaMap(t).triplematch.score).toBe('level');
  expect(getGameLevelNames(t).triplematch).toHaveLength(3);
});

test('the page posts the chosen level, locks covered faces and retries the exact losing log', async () => {
  send.mockResolvedValueOnce({ network: true }).mockResolvedValueOnce({
    data: {
      session_id: 17,
      score: 0,
      reward: 0,
      balance: 4,
      detail: { won: false, difficulty: 1, points: 0 },
    },
  });
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TripleMatch />
      </I18nextProvider>,
    );
  });
  const start = tree.root.findByProps({
    className: 'games-play-button is-free',
  });
  await act(async () => {
    await start.props.onClick();
  });
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    '/api/game/triplematch/start?turnstile=test%20token',
    { difficulty: 1 },
  ]);
  const tiles = () =>
    tree.root.findAll(
      (node) =>
        node.type === 'button' && node.props.className?.startsWith('tm-piece'),
    );
  expect(tiles()).toHaveLength(42);
  expect(tiles()[0].props.disabled).toBe(true);
  const ids = [4, 8, 9, 10, 15, 16, 35];
  for (const id of ids) {
    const button = tiles()[id - 1];
    expect(button.props.disabled).toBe(false);
    await act(async () => {
      button.props.onClick();
    });
  }
  const payload = { session_id: 17, actions: ids.map(pick) };
  expect(send.mock.calls).toEqual([[payload]]);
  const retry = tree.root
    .findAllByType('button')
    .find((node) => node.children.includes('重新提交'));
  await act(async () => {
    await retry.props.onClick();
  });
  expect(send.mock.calls).toEqual([[payload], [payload]]);
  expect(patch.mock.calls[0][0].balance).toBe(4);
  expect(tree.root.findByType('h2').children).toEqual([
    'games.triplematch.lost',
  ]);
  act(() => tree.unmount());
});
