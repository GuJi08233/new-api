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
import KnightsTourGame from './KnightsTourGame';
import golden from '../../../../../../pkg/knightstour/testdata/golden.json';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { KnightsTourIcon } from '../common/GameIcons';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import en from '../../../i18n/locales/en.json';
import {
  availableMoves,
  canMove,
  closedTour,
  createGame,
  isComplete,
  isKnightMove,
  move,
  replay,
  startPosition,
  undo,
} from './engine';

test('the Go fixtures and JavaScript engine share all three complete tours', () => {
  expect(golden.map(({ difficulty }) => difficulty)).toEqual([1, 2, 3]);
  for (const round of golden) {
    expect(startPosition(round.difficulty, round.seed)).toEqual([
      round.start_r,
      round.start_c,
    ]);
    const game = createGame(round.difficulty, round.start_r, round.start_c);
    expect(game?.size).toBe(round.size);
    expect(game?.path).toEqual([[round.start_r, round.start_c]]);
    let live = game;
    for (const step of round.steps) {
      expect(availableMoves(live)).toContainEqual(step);
      const next = move(live, step);
      expect(next).not.toBe(live);
      expect(undo(next)).toEqual(live);
      expect(next.visited[step[0] * round.size + step[1]]).toBe(
        next.path.length,
      );
      live = next;
    }
    expect(live.path).toEqual([[round.start_r, round.start_c], ...round.steps]);
    expect(live.steps).toEqual(round.steps);
    expect(isComplete(live)).toBe(true);
    expect(closedTour(live)).toBe(round.closed);
    expect(
      replay(round.difficulty, round.start_r, round.start_c, round.steps),
    ).toEqual(live);
    expect(
      replay(
        round.difficulty,
        round.start_r,
        round.start_c,
        round.steps.slice(0, -1),
      ),
    ).toBeNull();
    expect(
      replay(round.difficulty, round.start_r, round.start_c, [
        ...round.steps,
        round.steps[0],
      ]),
    ).toBeNull();
  }
});

test('seed selection covers the 13, 36 and 64 legal openings in row-major order', () => {
  for (const { difficulty, size } of golden) {
    const starts = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (size === 5 && (r + c) % 2) {
          expect(createGame(difficulty, r, c)).toBeNull();
          continue;
        }
        starts.push([r, c]);
        expect(createGame(difficulty, r, c).start).toEqual([r, c]);
      }
    }
    expect(starts).toHaveLength([13, 36, 64][difficulty - 1]);
    for (const seed of [...starts.keys(), starts.length, 0xffffffff]) {
      expect(startPosition(difficulty, seed)).toEqual(
        starts[seed % starts.length],
      );
      expect(createGame(difficulty, seed).start).toEqual(
        starts[seed % starts.length],
      );
    }
  }
  for (const seed of [null, -1, 1.5, '0', 0x100000000]) {
    expect(startPosition(1, seed)).toBeNull();
  }
});

test('replay enforces coordinates, order and unique visits even for full-length paths', () => {
  const { steps } = golden[0];
  const game = createGame(1, 0, 0);
  expect(undo(game)).toBe(game);
  expect(canMove(game, [1, 1])).toBe(false);
  expect(closedTour(move(game, [2, 1]))).toBe(false);
  expect(replay(0, 0, 0, steps)).toBeNull();
  expect(replay(1, 0, undefined, steps)).toBeNull();
  expect(replay(1, 0, 2, steps)).toBeNull();
  expect(replay(1, 0, 0, null)).toBeNull();
  for (const invalid of [
    null,
    [2],
    [2, 1, 0],
    [null, 1],
    ['2', 1],
    [2, 1.5],
    [-2, 1],
    [5, 1],
    [1, 1],
  ]) {
    expect(move(game, invalid)).toBe(game);
    expect(replay(1, 0, 0, [invalid, ...steps.slice(1)])).toBeNull();
  }
  expect(isKnightMove([null, 0], [2, 1])).toBe(false);
  expect(replay(1, 0, 0, [steps[0], game.start, ...steps.slice(2)])).toBeNull();
  expect(replay(1, 0, 0, [...steps.slice(0, -1), steps.at(-3)])).toBeNull();
  const swapped = steps.slice();
  [swapped[11], swapped[12]] = [swapped[12], swapped[11]];
  expect(replay(1, 0, 0, swapped)).toBeNull();
});

test('the game is registered in the puzzle lobby with its custom icon', () => {
  expect(GAME_PAGES.knightstour).toBeDefined();
  expect(GAME_ICONS.knightstour).toBe(KnightsTourIcon);
  expect(GAME_ORDER.filter((key) => key === 'knightstour')).toHaveLength(1);
  expect(GAME_SECTIONS.find(({ key }) => key === 'puzzles').games).toContain(
    'knightstour',
  );
  const t = (key) => en.translation[key];
  expect(getGameMetaMap(t).knightstour).toMatchObject({
    name: 'Knight’s Tour',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames(t).knightstour).toEqual(['5×5', '6×6', '8×8']);
});

// Mount the actual board with a per-test transport and language instance.
async function mount(ready = true) {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, keySeparator: false });
  const startRound = mock(async (difficulty) => {
    const { size, start_r, start_c } = golden[difficulty - 1];
    return { data: { session_id: 42, difficulty, size, start_r, start_c } };
  });
  const replay = {
    hasPending: mock(() => false),
    release: mock(() => {}),
    beginSession: mock(() => {}),
    send: mock(async () => ({
      data: { score: 3, reward: 1, detail: { closed_tour: true } },
    })),
  };
  const settled = mock(() => {});
  function Round() {
    const [result, setResult] = useState(null);
    return (
      <KnightsTourGame
        symbol='coin'
        ready={ready}
        replay={replay}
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
  const cell = (index) => view.root.findByProps({ 'data-index': index });
  const button = (label) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.includes(label));
  const click = (node) =>
    act(() => {
      node.props.onClick();
    });
  const start = async () => {
    await act(async () => {
      await view.root.findByProps({ className: 'kt-start' }).props.onClick();
    });
  };
  return {
    view,
    cell,
    button,
    click,
    start,
    replay,
    startRound,
    settled,
    unmount: () => act(() => view.unmount()),
  };
}

test('verification, pending replays and invalid openings block play', async () => {
  const blocked = await mount(false);
  try {
    expect(blocked.button('Start game').props.disabled).toBe(true);
    await blocked.start();
    expect(blocked.startRound).not.toHaveBeenCalled();
  } finally {
    blocked.unmount();
  }
  const { start, replay, startRound, unmount } = await mount();
  try {
    replay.hasPending.mockReturnValueOnce(true);
    await start();
    expect(replay.release).toHaveBeenCalledTimes(1);
    expect(startRound).not.toHaveBeenCalled();
    for (const bad of [
      { session_id: -1 },
      { size: 6 },
      { difficulty: 2 },
      { start_r: null },
      { start_c: 1 },
    ]) {
      startRound.mockResolvedValueOnce({
        data: {
          session_id: 1,
          difficulty: 1,
          size: 5,
          start_r: 0,
          start_c: 0,
          ...bad,
        },
      });
      await start();
    }
    expect(replay.beginSession).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});

test('hint, keyboard, undo, trail and restart preserve the session without submitting a partial route', async () => {
  const { view, cell, button, click, start, replay, startRound, unmount } =
    await mount();
  try {
    await start();
    expect(replay.beginSession).toHaveBeenCalledWith(42);
    click(cell(1));
    click(button('Hint'));
    expect(cell(0).props['data-current']).toBe(true);
    expect(
      view.root.findByProps({ 'data-hint': true }).props['data-target'],
    ).toBe(true);
    const press = (index, key) =>
      act(() => {
        cell(index).props.onKeyDown({ key, preventDefault() {} });
      });
    press(0, 'ArrowRight');
    expect(cell(1).props.tabIndex).toBe(0);
    press(11, 'Enter');
    expect(cell(11).props['data-current']).toBe(true);
    expect(view.root.findAllByType('polyline')).toHaveLength(1);
    act(() => {
      view.root
        .findByType('input')
        .props.onChange({ target: { checked: false } });
    });
    expect(view.root.findAllByType('polyline')).toHaveLength(0);
    click(button('Undo'));
    expect(cell(0).props['data-current']).toBe(true);
    press(11, ' ');
    click(button('Restart'));
    expect(button('Undo').props.disabled).toBe(true);
    expect(startRound).toHaveBeenCalledTimes(1);
    click(button('Leave'));
    expect(replay.release).toHaveBeenCalledTimes(1);
    expect(replay.send).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});

test('a completed tour retries exactly the original destinations and displays the server receipt', async () => {
  const { view, cell, button, click, start, replay, settled, unmount } =
    await mount();
  const { steps } = golden[2];
  try {
    click(button('8×8'));
    await start();
    replay.send
      .mockResolvedValueOnce({ network: true })
      .mockResolvedValueOnce({ limited: true });
    for (const [r, c] of steps.slice(0, -1)) click(cell(r * 8 + c));
    expect(replay.send).not.toHaveBeenCalled();
    const [r, c] = steps.at(-1);
    await act(async () => {
      await cell(r * 8 + c).props.onClick();
    });
    expect(button('Restart')).toBeUndefined();
    expect(view.root.findAllByProps({ className: 'kt-badge' })).toHaveLength(0);
    for (let i = 0; i < 2; i++) {
      expect(settled).not.toHaveBeenCalled();
      await act(async () => {
        await button('Submit again').props.onClick();
      });
    }
    expect(replay.send).toHaveBeenCalledTimes(3);
    for (const [payload] of replay.send.mock.calls) {
      expect(payload).toEqual({
        session_id: 42,
        difficulty: 3,
        start_r: 0,
        start_c: 0,
        steps,
      });
    }
    expect(settled).toHaveBeenCalledTimes(1);
    expect(view.root.findByProps({ className: 'kt-badge' }).children).toContain(
      en.translation['games.knightstour.closedBadge'],
    );
    expect(JSON.stringify(view.toJSON())).toContain('1 coin');
  } finally {
    unmount();
  }
});

test('a dead end can be undone without sending an incomplete tour', async () => {
  const { view, cell, button, click, start, replay, unmount } = await mount();
  try {
    await start();
    for (const index of [11, 22, 13, 24, 17, 8, 19, 12, 23, 14, 3, 6, 15]) {
      expect(cell(index).props['data-target']).toBe(true);
      click(cell(index));
    }
    expect(view.root.findByProps({ role: 'status' }).children).toContain(
      en.translation['games.knightstour.deadend'],
    );
    expect(button('Hint').props.disabled).toBe(true);
    click(button('Undo'));
    expect(cell(15).props.disabled).toBe(false);
    expect(cell(15).props['data-target']).toBe(true);
    expect(replay.send).not.toHaveBeenCalled();
  } finally {
    unmount();
  }
});
