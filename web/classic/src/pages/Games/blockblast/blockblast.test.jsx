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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import cases from '../../../../../../pkg/blockblast/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { MAX_MOVES, SHAPES, newGame, place, preview, replay } from './engine';

for (const vector of cases) {
  test('shared replay · ' + vector.name, () => {
    let game = newGame(vector.seed);
    const deals = [game.hand];
    const scores = [];
    for (const { slot, row, col } of vector.moves) {
      game = place(game, slot, row, col);
      scores.push(game.score);
      if (game.moves % 3 === 0) deals.push(game.hand);
    }
    expect(scores).toEqual(vector.scores);
    expect(deals).toEqual(vector.deals);
    expect(game.moves).toBe(vector.moves.length);
    for (const field of [
      'hand',
      'board',
      'score',
      'lines',
      'combo',
      'bestCombo',
      'allClears',
      'over',
    ]) {
      expect(game[field]).toEqual(vector[field]);
    }
    expect(replay(vector.seed, vector.moves)).toEqual(game);
    if (game.over)
      expect(
        replay(vector.seed, [...vector.moves, vector.moves[0]]),
      ).toBeNull();
  });
}

test('previews count intersecting lines before clearing and never mutate a game', () => {
  const game = newGame(1234);
  for (let i = 1; i < 8; i++) {
    game.board[i] = game.board[i * 8] = 1;
  }
  const before = structuredClone(game);
  const step = preview(game, 2, 0, 0);
  expect(step.cells).toEqual([0]);
  expect(step.lines).toBe(2);
  expect(step.cleared.size).toBe(15);
  expect(step.allClear).toBe(true);
  expect(step.points).toBe(810);
  expect(game).toEqual(before);
  const next = place(game, 2, 0, 0);
  expect(next.board).toEqual(Array(64).fill(0));
  expect(next.score).toBe(step.points);
  expect(game).toEqual(before);
});

test('the 3×3 piece awards the correct bonus for three through six simultaneous lines', () => {
  for (const [rows, cols, bonus] of [
    [2, 1, 600],
    [2, 2, 1000],
    [3, 2, 2000 + 500],
    [3, 3, 4000 + 500],
  ]) {
    const game = newGame(1234);
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j < 8; j++) {
        if (i < rows) game.board[8 * i + j] = 1;
        if (i < cols) game.board[8 * j + i] = 1;
      }
    }
    const step = preview(game, 0, 0, 0);
    expect(step.lines).toBe(rows + cols);
    expect(step.cleared.size).toBe(8 * (rows + cols) - rows * cols);
    expect(place(game, 0, 0, 0).score).toBe(90 + bonus);
  }
});

test('fixed orientations, spent slots, edges, overlapping pieces and invalid records', () => {
  expect(
    new Set(SHAPES.slice(1).map((shape) => shape.cells.join(','))).size,
  ).toBe(19);
  const game = newGame(0);
  const next = place(game, 0, 0, 5);
  expect(next.score).toBe(30);
  expect(place(next, 0, 1, 0)).toBeNull();
  expect(place(next, 1, 0, 7)).toBeNull();
  for (const args of [
    [-1, 0, 0],
    [3, 0, 0],
    [0, 0, 6],
    [1, 5, 0],
    [0, 0, -1],
    [0, 1.5, 1],
    [0, 0, '0'],
    [null, 0, 0],
  ]) {
    expect(place(game, ...args)).toBeNull();
  }
  expect(replay(0, [{}])).toBeNull();
  expect(
    replay(0, Array(MAX_MOVES + 1).fill({ slot: 0, row: 0, col: 0 })),
  ).toBeNull();
  expect(place({ ...game, moves: MAX_MOVES }, 0, 0, 0)).toBeNull();
});

const i18n = i18next.createInstance();
const post = mock(async () => ({
  data: { success: true, data: { seed: 57, session_id: 42 } },
}));
const send = mock(async () => ({ network: true }));
let BlockBlast, registry, tree;
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } });
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Tooltip: ({ children }) => children,
    Banner: () => null,
    Modal: { confirm: ({ onOk }) => onOk() },
  }));
  mock.module('../../../helpers', () => ({ API: { post }, showError: mock() }));
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <main>{children}</main>,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: { rule: {} }, patch: mock(), reload: mock() }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => ({ ready: true, take: () => 'a b' }),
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
  mock.module('../common/sound', () => ({
    playSound: mock(),
    useGameSound: mock(),
  }));
  registry = await import('../registry');
  BlockBlast = (await import('./index')).default;
});

afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
  post.mockClear();
  send.mockClear();
});

test('listed once in puzzles with a lazy page and a dedicated SVG emblem', () => {
  expect(GAME_ORDER.filter((key) => key === 'blockblast')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('blockblast')).map(
      ({ key }) => key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).blockblast).toMatchObject({
    kind: 'skill',
    score: 'points',
  });
  expect(registry.GAME_PAGES.blockblast).toBeDefined();
  const Icon = registry.GAME_ICONS.blockblast;
  tree = create(<Icon size={32} />);
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
});

async function start() {
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <BlockBlast />
      </I18nextProvider>,
      {
        createNodeMock: () => ({
          focus: () => {},
          style: {},
          getBoundingClientRect: () => ({
            left: 0,
            top: 0,
            width: 800,
            height: 800,
          }),
        }),
      },
    );
  });
  await act(async () => {
    await tree.root
      .findByProps({ className: 'games-play-button is-free' })
      .props.onClick();
  });
  expect(post.mock.calls[0][0]).toBe(
    '/api/game/blockblast/start?turnstile=a%20b',
  );
  expect(
    tree.root.findAll((node) => node.props['data-cell'] !== undefined),
  ).toHaveLength(64);
  return tree.root.findByProps({ className: 'bb-grid' });
}

const key = (value) =>
  act(() => {
    tree.root
      .findByProps({ className: 'bb-field' })
      .props.onKeyDown({ key: value, preventDefault() {} });
  });

test('click, drag and full-line highlight produce only legal moves, including on retry', async () => {
  const grid = await start();
  const click = (cell) =>
    act(() => grid.props.onClick({ target: { dataset: { cell } } }));
  click(56);
  click(56); // overlapping the first bar
  const slot = tree.root
    .findByProps({ className: 'bb-tray' })
    .findAllByType('button')[1];
  act(() =>
    slot.props.onPointerDown({
      pointerId: 5,
      button: 0,
      preventDefault() {},
      currentTarget: { setPointerCapture() {} },
    }),
  );
  const drag = { pointerId: 5, clientX: 550, clientY: 750 };
  act(() => slot.props.onPointerMove(drag));
  expect(
    tree.root.findAllByProps({ className: 'bb-cell is-line' }),
  ).toHaveLength(8);
  expect(
    tree.root.findAllByProps({ className: 'bb-gem is-ghost' }),
  ).toHaveLength(5);
  act(() => slot.props.onPointerUp(drag));
  expect(
    tree.root.findByProps({ className: 'bb-stats' }).findAllByType('strong')[1]
      .children,
  ).toEqual(['680']);
  expect(
    tree.root
      .findAllByProps({ className: 'game-floater is-gold' })
      .map((node) => node.children[0]),
  ).toEqual(['+150', 'games.blockblast.allClear']);
  await act(async () => {
    tree.root.findAllByType('button').at(-1).props.onClick();
  });
  const payload = {
    session_id: 42,
    moves: cases.find((v) => v.name === 'all-clear').moves,
  };
  expect(send).toHaveBeenCalledWith(payload);
  await act(async () => {
    await tree.root.findAllByType('button').at(-2).props.onClick();
  });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][0]).toEqual(payload);
});

test('keyboard picks a slot and navigates without recording a cancelled drag', async () => {
  await start();
  const slot = tree.root
    .findByProps({ className: 'bb-tray' })
    .findAllByType('button')[0];
  act(() =>
    slot.props.onPointerDown({
      pointerId: 2,
      button: 0,
      preventDefault() {},
      currentTarget: { setPointerCapture() {} },
    }),
  );
  act(() =>
    slot.props.onPointerCancel({ pointerId: 2, clientX: 70, clientY: 100 }),
  );
  key('3');
  key('ArrowRight');
  key('ArrowDown');
  key('Enter');
  await act(async () => {
    tree.root.findAllByType('button').at(-1).props.onClick();
  });
  expect(send).toHaveBeenCalledWith({
    session_id: 42,
    moves: [{ slot: 2, row: 1, col: 1 }],
  });
});

test('a blocked hand submits the replay once and excludes moves faster than the clock allows', async () => {
  const vector = cases.find((item) => item.name === 'rescued-deal');
  post.mockResolvedValueOnce({
    data: { success: true, data: { seed: vector.seed, session_id: 43 } },
  });
  let now = 0;
  const clock = spyOn(performance, 'now').mockImplementation(() => now);
  try {
    const grid = await start();
    for (const [i, move] of vector.moves.entries()) {
      const { slot, row, col } = move;
      key(String(slot + 1));
      const click = () =>
        grid.props.onClick({ target: { dataset: { cell: row * 8 + col } } });
      if (i === 4) {
        act(click);
        expect(
          tree.root
            .findByProps({ className: 'bb-stats' })
            .findAllByType('strong')[1].children,
        ).toEqual([String(vector.scores[3])]);
        now = 5000;
      }
      expect(send).not.toHaveBeenCalled();
      await act(async () => {
        click();
      });
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ session_id: 43, moves: vector.moves });
  } finally {
    clock.mockRestore();
  }
});

test('a finished session displays the authoritative score and unlocks a new game', async () => {
  send.mockResolvedValueOnce({
    data: {
      session_id: 42,
      score: 0,
      balance: 0,
      best_score: 0,
      reward: 0,
      progress: {},
    },
  });
  const grid = await start();
  act(() => grid.props.onClick({ target: { dataset: { cell: 0 } } }));
  await act(async () => {
    tree.root.findAllByType('button').at(-1).props.onClick();
  });
  const overlay = tree.root.findByProps({ className: 'bb-overlay' });
  expect(overlay.findByType('strong').children).toEqual(['0']);
  expect(
    tree.root.findByProps({ className: 'bb-stats' }).findAllByType('strong')[1]
      .children,
  ).toEqual(['0']);
  expect(overlay.findByType('small').children).toEqual([
    '成绩以服务器重放结果为准',
  ]);
  expect(
    tree.root.findByProps({ className: 'games-play-button is-free' }).children,
  ).toEqual(['再来一局']);
});

test('a rejected replay shows the server error with no resubmission prompt', async () => {
  send.mockResolvedValueOnce({ error: 'Replay rejected' });
  await start();
  await act(async () => {
    tree.root.findAllByType('button').at(-1).props.onClick();
  });
  expect(tree.root.findByProps({ className: 'bb-overlay' }).children).toEqual([
    '本局未能结算',
  ]);
  expect(
    tree.root.findByProps({ 'aria-live': 'polite' }).findByType('span')
      .children,
  ).toEqual(['Replay rejected']);
  expect(
    tree.root.findByProps({ className: 'games-play-button is-free' }).children,
  ).toEqual(['再来一局']);
});
