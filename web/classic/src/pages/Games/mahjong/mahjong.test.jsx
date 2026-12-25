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
import { afterAll, describe, expect, mock, test } from 'bun:test';
import golden from '../../../../../../pkg/mahjong/testdata/golden.json';
import {
  MAX_ACTIONS,
  applyAction,
  canPair,
  canShuffle,
  createGame,
  freeTileIds,
  hint,
  isDeadlocked,
  isFree,
  isOver,
  isWon,
  remaining,
} from './engine';
import { tileName } from './art';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';

describe('Mahjong deterministic engine', () => {
  test('seeded layouts always have a legal route through every layer', () => {
    for (const difficulty of [1, 2, 3]) {
      for (const seed of [0, 1, 0x80000000, 0xffffffff]) {
        let game = createGame({ difficulty, seed });
        expect(game.tiles).toHaveLength([0, 48, 72, 108][difficulty]);
        expect(new Set(game.tiles.map((tile) => tile.layer)).size).toBe(
          difficulty + 2,
        );
        for (const action of game.witness) {
          expect(hint(game)).toEqual({
            first: action.first,
            second: action.second,
          });
          game = applyAction(game, action);
        }
        expect(isWon(game)).toBe(true);
        expect(remaining(game)).toBe(0);
      }
    }
  });

  test('the Go vectors match the local deal, server board, win, undo and both shuffles', () => {
    expect(golden.map((round) => round.difficulty)).toEqual([1, 2, 3]);
    for (const round of golden) {
      const local = createGame({
        difficulty: round.difficulty,
        seed: round.seed,
      });
      expect(local.tiles.map(({ removed, ...tile }) => tile)).toEqual(
        round.tiles,
      );
      expect(local.witness).toEqual(round.actions);
      expect(local.shuffleState).toBe(round.shuffle_seed);
      const live = createGame(round);
      expect(live.witness).toEqual([]);
      expect(freeTileIds(live)).toEqual(round.free);
      const won = round.actions.reduce(applyAction, live);
      expect(won.actions).toEqual(round.actions);
      expect(won.score).toBe(round.win_score);
      expect(isWon(won)).toBe(true);
      expect(applyAction(won, { type: 'undo' })).toBe(won);

      for (const initial of [local, live]) {
        let game = [
          round.actions[0],
          round.actions[1],
          { type: 'undo' },
        ].reduce(applyAction, initial);
        expect(game).toMatchObject({ matches: 1, combo: 1, score: 100 });
        for (const kinds of round.shuffled) {
          game = applyAction(game, { type: 'shuffle' });
          expect(game.tiles.map((tile) => tile.kind)).toEqual(kinds);
          const pair = hint(game);
          expect(pair).not.toBeNull();
          expect(applyAction(game, { type: 'match', ...pair }).matches).toBe(2);
        }
        expect(applyAction(game, { type: 'shuffle' })).toBe(game);
      }
    }
  });

  test('a touching edge is open, diagonal cover and two neighbors block a match', () => {
    const game = createGame({
      tiles: [
        { id: 1, kind: 0, layer: 0, x: -2, y: 0 },
        { id: 2, kind: 0, layer: 0, x: 0, y: 0 },
        { id: 3, kind: 0, layer: 0, x: 2, y: 1 },
        { id: 4, kind: 0, layer: 2, x: 3, y: 2 },
        { id: 5, kind: 0, layer: 1, x: -2, y: 2 },
      ],
    });
    expect(freeTileIds(game)).toEqual([1, 4, 5]);
    for (const second of [0, 1, 2, 3, 6, '4']) {
      expect(applyAction(game, { type: 'match', first: 1, second })).toBe(game);
    }
    const next = applyAction(game, { type: 'match', first: 1, second: 4 });
    expect(freeTileIds(next)).toEqual([2, 3, 5]);
    expect(isFree(next, 1)).toBe(false);
    expect(freeTileIds(applyAction(next, { type: 'undo' }))).toEqual([1, 4, 5]);
  });

  test('shuffling a deadlock can rescue a season without an identical twin', () => {
    const game = createGame({
      tiles: [1, 1, 14, 15].map((kind, i) => ({
        id: i + 1,
        kind,
        layer: 0,
        x: 2 * i,
        y: 0,
      })),
      shuffle_seed: 0,
    });
    expect(isDeadlocked(game)).toBe(true);
    const shuffled = applyAction(game, { type: 'shuffle' });
    expect(shuffled.tiles.map((tile) => tile.kind)).toEqual([14, 1, 1, 15]);
    expect(hint(shuffled)).toEqual({ first: 1, second: 4 });
    expect([14, 15, 16, 17].map(tileName)).toEqual(['春', '夏', '秋', '冬']);
    expect([18, 19, 20, 21].map(tileName)).toEqual(['梅', '兰', '竹', '菊']);
    expect(canPair(18, 21)).toBe(true);
    expect(canPair(17, 18)).toBe(false);
    const stack = createGame({
      tiles: [0, 1].map((layer) => ({
        id: layer + 1,
        kind: 1,
        layer,
        x: 0,
        y: 0,
      })),
    });
    expect(canShuffle(stack)).toBe(false);
    expect(applyAction(stack, { type: 'shuffle' })).toBe(stack);
  });

  test('invalid or over-limit actions cannot change the recording', () => {
    const game = createGame({ ...golden[0], action_count: MAX_ACTIONS - 1 });
    const pair = golden[0].actions[0];
    for (const action of [
      null,
      {},
      { type: 'undo' },
      { type: 'shuffle', first: 0 },
      { ...pair, tiles: [1, 2] },
      { ...pair, tile_id: 0 },
      { type: 'match', tiles: [1] },
    ]) {
      expect(applyAction(game, action)).toBe(game);
    }
    const last = applyAction(game, pair);
    expect(last.actions).toEqual([pair]);
    expect(isOver(last)).toBe(true);
    expect(applyAction(last, { type: 'undo' })).toBe(last);
  });

  test('registry exposes the skill game in puzzles with an icon', async () => {
    const { GAME_PAGES, GAME_ICONS } = await import('../registry');
    expect(GAME_PAGES.mahjong).toBeDefined();
    expect(GAME_ICONS.mahjong.displayName).toBe('MahjongIcon');
    expect(GAME_ORDER.filter((key) => key === 'mahjong')).toHaveLength(1);
    expect(
      GAME_SECTIONS.filter(({ games }) => games.includes('mahjong')).map(
        ({ key }) => key,
      ),
    ).toEqual(['puzzles']);
    expect(getGameMetaMap((key) => key).mahjong).toMatchObject({
      kind: 'skill',
      score: 'level',
    });
    expect(getGameLevelNames((key) => key).mahjong).toHaveLength(3);
  });
});

afterAll(() => mock.restore());

test('the page allows deadlock recovery and resubmits the same round without starting over', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  const post = mock()
    .mockResolvedValueOnce({ data: { ...golden[0], session_id: 17 } })
    .mockResolvedValueOnce({ network: true })
    .mockResolvedValueOnce({
      data: {
        score: 0,
        reward: 0,
        balance: 4,
        detail: { won: false, difficulty: 1 },
      },
    });
  const patch = mock();
  // Keep DOM-dependent shared components outside the test module graph.
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <>{children}</>,
  }));
  mock.module('../common/skill', () => ({
    SkillSide: () => null,
    playSkillFeedback: mock(),
    skillResultMessage: () => null,
  }));
  mock.module('../common/api', () => ({
    gamePost: post,
    withTurnstile: (url, token) => url + '?turnstile=' + token,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: {}, patch, reload: mock() }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => 'verified' }),
    PlayTurnstile: () => <div className='verification' />,
  }));
  const { default: Mahjong } = await import('./index.jsx');
  let tree;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Mahjong />
      </I18nextProvider>,
    );
  });
  const button = (text) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes(text));
  const tiles = () =>
    tree.root
      .findAllByType('button')
      .filter((node) => node.props.className?.startsWith('mahjong-tile'));
  const click = async (node) => {
    expect(node.props.disabled).toBeFalsy();
    await act(async () => {
      await node.props.onClick();
    });
  };
  expect(tree.root.findAllByProps({ className: 'verification' })).toHaveLength(
    1,
  );
  await click(button('开始游戏'));
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    '/api/game/mahjong/start?turnstile=verified',
    { difficulty: 1 },
  ]);
  expect(tiles()[1].props.disabled).toBe(true);
  expect(tiles().filter((tile) => tile.props['data-hint'])).toHaveLength(0);
  await click(button('games.mahjong.hint'));
  expect(tiles().filter((tile) => tile.props['data-hint'])).toHaveLength(2);
  await click(tiles()[0]);
  const actions = [];
  for (const [first, second] of [
    [1, 9],
    [8, 17],
    [16, 24],
    [30, 35],
    [41, 45],
    [15, 31],
    [42, 46],
    [32, 36],
    [37, 44],
    [43, 47],
    [29, 38],
  ]) {
    await click(tiles()[first - 1]);
    await click(tiles()[second - 1]);
    actions.push({ type: 'match', first, second });
  }
  expect(post).toHaveBeenCalledTimes(1);
  expect(button('games.mahjong.hint').props.disabled).toBe(true);
  expect(button('games.mahjong.undo').props.disabled).toBe(false);
  await click(button('games.mahjong.quit'));
  await click(button('重新提交'));
  expect(post.mock.calls.slice(1).map((call) => call.slice(0, 2))).toEqual(
    Array(2).fill(['/api/game/mahjong/finish', { session_id: 17, actions }]),
  );
  expect(patch.mock.calls[0][0].balance).toBe(4);
  expect(tree.root.findByType('h2').children).toEqual(['games.mahjong.lost']);
  act(() => tree.unmount());
});
