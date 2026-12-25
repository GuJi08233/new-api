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

import React, { useState } from 'react';
import { act, create } from 'react-test-renderer';
import { expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/pegsolitaire/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import en from '../../../i18n/locales/en.json';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { PegSolitaireIcon } from '../common/GameIcons';
import {
  EMPTY,
  PEG,
  availableJumps,
  canJump,
  createGame,
  jump,
  remaining,
  replay,
  undo,
} from './engine';
import PegSolitaireGame from './PegSolitaireGame';

test('all three Go boards, openings, solutions and final positions match', () => {
  expect(golden.map(({ difficulty }) => difficulty)).toEqual([1, 2, 3]);
  for (const { difficulty, size, board, opening, jumps, last } of golden) {
    const initial = createGame(difficulty);
    expect(initial).toEqual({ difficulty, size, board, jumps: [] });
    expect(remaining(initial)).toBe([32, 36, 40][difficulty - 1]);
    expect(availableJumps(initial)).toEqual(opening);
    expect(undo(initial)).toBe(initial);
    let live = initial;
    for (const [from, to] of jumps) {
      expect(availableJumps(live)).toContainEqual([from, to]);
      const next = jump(live, from, to);
      expect(next.board[from]).toBe(0);
      expect(next.board[(from + to) / 2]).toBe(0);
      expect(next.board[to]).toBe(1);
      expect(undo(next)).toEqual(live);
      live = next;
    }
    expect(initial.board).toEqual(board);
    expect(remaining(live)).toBe(1);
    expect(live.board[last]).toBe(1);
    expect(availableJumps(live)).toEqual([]);
    expect(replay(difficulty, jumps)).toEqual(live);
    expect(replay(difficulty, jumps.slice(0, -1))).toBeNull();
    expect(replay(difficulty, [...jumps, jumps[0]])).toBeNull();
    const reflect = (pos) => pos + size - 1 - 2 * (pos % size);
    expect(
      replay(
        difficulty,
        jumps.map((move) => move.map(reflect)),
      ).board[reflect(last)],
    ).toBe(1);
  }
});

test('reject malformed replays, diagonals, wrapping and jumps over vacancies', () => {
  const { jumps } = golden[0];
  for (const level of [0, 4, '1', null])
    expect(replay(level, jumps)).toBeNull();
  const game = createGame(1);
  for (const bad of [
    [-1, 24],
    [10, 49],
    [2, 0],
    [10, 11],
    [16, 24],
    [23, 24],
    [3, 24],
    [10, 10],
    [null, 24],
    ['10', 24],
    [10.5, 24],
  ]) {
    expect(jump(game, ...bad)).toBe(game);
    expect(replay(1, [bad, ...jumps.slice(1)])).toBeNull();
  }
  for (const bad of [null, [10], [10, 24, 32], [10, null], jumps[1]]) {
    expect(replay(1, [bad, ...jumps.slice(1)])).toBeNull();
  }
  const next = jump(game, ...jumps[0]);
  expect(canJump(next, 3, 17)).toBe(false); // 10 is now empty
  expect(canJump(next, 10, 24)).toBe(false);
  const edge = createGame(1);
  edge.board[22] = 0;
  expect(canJump(edge, 20, 22)).toBe(false);
  expect(canJump(edge, 22, 24)).toBe(false);
  expect(canJump({ board: [1, 1, 0], size: 3 }, 0, 2)).toBe(false);
  const corrupted = createGame(1);
  corrupted.board[0] = PEG;
  corrupted.board[1] = PEG;
  corrupted.board[2] = EMPTY;
  expect(canJump(corrupted, 2, 0)).toBe(false);
  expect(availableJumps(null)).toEqual([]);
});

test('the puzzle lobby uses the custom icon and a level-based skill rule', () => {
  expect(GAME_PAGES.pegsolitaire).toBeDefined();
  expect(GAME_ICONS.pegsolitaire).toBe(PegSolitaireIcon);
  expect(GAME_ORDER.filter((key) => key === 'pegsolitaire')).toHaveLength(1);
  expect(GAME_SECTIONS.find(({ key }) => key === 'puzzles').games).toContain(
    'pegsolitaire',
  );
  const t = (key) => en.translation[key];
  expect(getGameMetaMap(t).pegsolitaire).toMatchObject({
    name: 'Peg Solitaire',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames(t).pegsolitaire).toEqual([
    'English Cross',
    'European Octagon',
    'Master Diamond',
  ]);
});

// Each view owns its language, request doubles, pending replay and result.
async function mount(ready = true) {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, keySeparator: false });
  const startRound = mock(async (difficulty) => {
    const { size, board } = golden[difficulty - 1];
    return { data: { session_id: 61, difficulty, size, board } };
  });
  const transport = {
    hasPending: mock(() => false),
    release: mock(() => {}),
    beginSession: mock(() => {}),
    send: mock(async () => ({
      data: { score: 1, reward: 0, detail: { center_finish: true } },
    })),
  };
  const settled = mock(() => {});
  function Round() {
    const [result, setResult] = useState(null);
    return (
      <PegSolitaireGame
        ready={ready}
        symbol='coin'
        replay={transport}
        startRound={startRound}
        result={result}
        onSettled={(data) => {
          setResult(data);
          settled(data);
        }}
      />
    );
  }

  let view;
  act(() => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <Round />
      </I18nextProvider>,
    );
  });
  const hole = (index) => view.root.findByProps({ 'data-index': index });
  const button = (label) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.includes(label));
  const click = (node) =>
    act(() => {
      node.props.onClick();
    });
  const play = ([from, to]) => {
    click(hole(from));
    click(hole(to));
  };
  const start = async (level = 1) => {
    click(
      view.root.findByProps({ className: 'ps-levels' }).findAllByType('button')[
        level - 1
      ],
    );
    await act(async () => {
      await view.root.findByProps({ className: 'ps-start' }).props.onClick();
    });
  };
  const unmount = () => act(() => view.unmount());
  const status = () => view.root.findByProps({ role: 'status' }).children[0];
  return {
    view,
    transport,
    startRound,
    settled,
    hole,
    button,
    click,
    play,
    start,
    unmount,
    status,
  };
}

test('selection, hint, keyboard jump, undo and restart all use the same session', async () => {
  const {
    view,
    transport,
    startRound,
    hole,
    button,
    click,
    play,
    start,
    unmount,
    status,
  } = await mount();
  try {
    await start(3);
    expect(startRound).toHaveBeenCalledWith(3);
    expect(transport.beginSession).toHaveBeenCalledWith(61);
    expect(button('Undo').props.disabled).toBe(true);
    click(hole(12));
    expect(status()).toBe(en.translation['games.pegsolitaire.blocked']);
    click(hole(12));
    expect(hole(12).props['aria-pressed']).toBe(false);
    click(button('Hint'));
    expect(hole(4).props['aria-pressed']).toBe(true);
    expect(hole(22).props['data-target']).toBe(true);
    click(button('Hint'));
    expect(hole(20).props['aria-pressed']).toBe(true);
    click(hole(20));
    const focus = mock(() => {});
    const querySelector = mock(() => ({ focus }));
    const key = (index, key) =>
      act(() => {
        hole(index).props.onKeyDown({
          key,
          preventDefault() {},
          currentTarget: { parentElement: { querySelector } },
        });
      });
    key(20, 'Enter');
    key(20, 'ArrowRight');
    key(21, 'ArrowRight');
    expect(querySelector).toHaveBeenLastCalledWith('[data-index="22"]');
    expect(focus).toHaveBeenCalledTimes(2);
    expect(hole(22).props.tabIndex).toBe(0);
    key(22, 'Enter');
    expect(hole(21).props['aria-label']).toContain('empty hole');
    expect(hole(22).props['aria-label']).toContain('peg');
    expect(view.root.findAllByType('b')[0].children).toEqual(['39']);
    click(button('Undo'));
    expect(hole(21).props['aria-label']).toContain('peg');
    expect(button('Undo').props.disabled).toBe(true);
    play(golden[2].jumps[0]);
    click(button('Restart'));
    click(button('Cancel'));
    expect(button('Undo').props.disabled).toBe(false);
    click(button('Restart'));
    click(button('Restart'));
    expect(view.root.findAllByType('b')[0].children).toEqual(['40']);
    expect(startRound).toHaveBeenCalledTimes(1);
    play(golden[2].jumps[0]);
    click(button('Change board'));
    click(button('Change board'));
    expect(transport.release).toHaveBeenCalledTimes(1);
    expect(transport.send).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});

test('a stuck board can be undone without submitting a partial solution', async () => {
  const { transport, start, play, status, button, click, unmount } =
    await mount();
  try {
    await start();
    // A legal 25-jump line ending with seven isolated pegs.
    const deadlock = [
      [10, 24],
      [15, 17],
      [2, 16],
      [4, 2],
      [17, 15],
      [14, 16],
      [18, 4],
      [20, 18],
      [23, 9],
      [2, 16],
      [21, 23],
      [23, 9],
      [25, 11],
      [4, 18],
      [27, 25],
      [24, 26],
      [33, 19],
      [18, 20],
      [31, 33],
      [29, 31],
      [34, 32],
      [31, 33],
      [44, 30],
      [39, 37],
      [30, 44],
    ];
    deadlock.forEach(play);
    expect(status()).toBe(en.translation['games.pegsolitaire.deadlock']);
    expect(button('Hint').props.disabled).toBe(true);
    expect(button('Undo').props.disabled).toBe(false);
    click(button('Undo'));
    expect(button('Hint').props.disabled).toBe(false);
    expect(transport.send).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});

test('a win retries the exact surviving jumps once and shows the server badge', async () => {
  const {
    view,
    transport,
    settled,
    start,
    play,
    status,
    button,
    click,
    unmount,
  } = await mount();
  transport.send.mockImplementationOnce(async () => ({
    network: true,
    error: 'Offline',
  }));
  try {
    await start();
    play([22, 24]);
    click(button('Undo'));
    const { jumps } = golden[0];
    for (const move of jumps) {
      expect(transport.send).not.toHaveBeenCalled();
      play(move);
    }
    await act(async () => {});
    expect(status()).toBe('Offline');
    expect(settled).not.toHaveBeenCalled();
    const retry = button('Submit again').props.onClick;
    await act(async () => {
      await Promise.all([retry(), retry()]);
    });
    const payload = { session_id: 61, jumps };
    expect(transport.send.mock.calls).toEqual([[payload], [payload]]);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(view.root.findByProps({ className: 'ps-badge' }).children).toContain(
      'Center Finish',
    );
  } finally {
    unmount();
  }
});

test('an off-center solution wins without the badge', async () => {
  const { view, transport, start, play, unmount } = await mount();
  transport.send.mockResolvedValueOnce({
    data: { score: 2, reward: 1, detail: { center_finish: false } },
  });
  try {
    await start(2);
    golden[1].jumps.forEach(play);
    await act(async () => {});
    expect(view.root.findByType('h2').children).toContain(
      en.translation['games.pegsolitaire.won'],
    );
    expect(view.root.findAllByProps({ className: 'ps-badge' })).toHaveLength(0);
  } finally {
    unmount();
  }
});

test('verification, pending replays and malformed deals prevent a new session', async () => {
  const gated = await mount(false);
  try {
    await gated.start();
    expect(gated.startRound).not.toHaveBeenCalled();
  } finally {
    gated.unmount();
  }
  const { view, start, startRound, transport, unmount } = await mount();
  try {
    transport.hasPending.mockReturnValueOnce(true);
    await start();
    expect(transport.release).toHaveBeenCalledTimes(1);
    expect(startRound).not.toHaveBeenCalled();
    startRound.mockResolvedValueOnce({
      data: { session_id: 61, difficulty: 1, size: 7, board: golden[1].board },
    });
    await start();
    expect(transport.beginSession).not.toHaveBeenCalled();
    expect(view.root.findByProps({ role: 'alert' }).children).toContain(
      en.translation['games.pegsolitaire.retry'],
    );
  } finally {
    unmount();
  }
});
