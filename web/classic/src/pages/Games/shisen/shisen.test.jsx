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
import golden from '../../../../../../pkg/shisen/testdata/golden.json';
import en from '../../../i18n/locales/en.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { ShisenIcon } from '../common/GameIcons';
import {
  availablePairs,
  createGame,
  deal,
  findPath,
  match,
  replay,
  undo,
} from './engine';
import ShisenGame from './ShisenGame';

test('every Go deal, turn point and clearing sequence matches the browser', () => {
  expect(golden.map(({ cols, rows }) => [cols, rows])).toEqual([
    [10, 6],
    [12, 6],
    [14, 8],
  ]);
  for (const round of golden) {
    const { seed, difficulty, board, pairs, paths } = round;
    const generated = deal(seed, difficulty);
    expect(generated.board).toEqual(board);
    expect(generated.solution).toEqual(pairs);
    expect(round.opening.length).toBeGreaterThan(0);
    expect(availablePairs(generated)).toEqual(round.opening);
    const initial = createGame(round);
    let live = initial;
    for (const [i, [a, b]] of pairs.entries()) {
      const next = match(live, a, b);
      expect(next.path).toEqual(paths[i]);
      expect(undo(next).board).toEqual(live.board);
      expect(findPath(next, a, b)).toBeNull();
      live = next;
    }
    expect(initial.pairs).toEqual([]);
    expect(live.board).toEqual(Array(board.length).fill(0));
    expect(live.pairs).toEqual(pairs);
    expect(replay(seed, difficulty, pairs)).toEqual(live);
    expect(replay(seed, difficulty, pairs.slice(1))).toBeNull();
    expect(replay(seed, difficulty, [...pairs, pairs[0]])).toBeNull();
  }
});

test('illegal pairs, walls and three-turn detours fail even with the correct pair count', () => {
  const { seed, difficulty, pairs } = golden[0];
  const game = createGame(golden[0]);
  for (const pair of [
    [34, 4],
    [2, 10],
    [15, 14],
    [15, 15],
    [-1, 5],
    [15, 60],
    ['15', 5],
  ]) {
    expect(match(game, ...pair)).toBe(game);
    expect(replay(seed, difficulty, [pair, ...pairs.slice(1)])).toBeNull();
  }
  for (const pair of [[15, 5, 0], [15], null, pairs[1]]) {
    expect(replay(seed, difficulty, [pair, ...pairs.slice(1)])).toBeNull();
  }
  expect(replay(seed, 0, pairs)).toBeNull();
  expect(
    replay(seed, difficulty, [pairs[1], pairs[0], ...pairs.slice(2)]),
  ).not.toBeNull();
  expect(findPath(game, 9, 29)).toEqual([
    { row: 1, col: 10 },
    { row: 1, col: 11 },
    { row: 3, col: 11 },
    { row: 3, col: 10 },
  ]);
});

test('invalid deals and malformed board shapes have no legal matches', () => {
  for (const invalid of [null, -1, 0x100000000, 1.5]) {
    expect(deal(invalid, 1)).toBeNull();
  }
  for (const grid of [
    null,
    { cols: 2, rows: 2, board: [1, 1] },
    { cols: 0.5, rows: 4, board: [1, 1] },
    { cols: 2, rows: 1, board: [35, 35] },
    { cols: 2, rows: 1, board: [-1, -1] },
  ]) {
    expect(findPath(grid, 0, 1)).toBeNull();
  }
});

test('the lobby lists Shisen-Sho as a difficulty-based puzzle with its own icon', () => {
  expect(GAME_PAGES.shisen).toBeDefined();
  expect(GAME_ICONS.shisen).toBe(ShisenIcon);
  expect(GAME_ORDER.filter((key) => key === 'shisen')).toHaveLength(1);
  expect(GAME_SECTIONS.find((s) => s.key === 'puzzles').games).toContain(
    'shisen',
  );
  const t = (key) => en.translation[key];
  expect(getGameMetaMap(t).shisen).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'Shisen-Sho Mahjong',
  });
  expect(getGameLevelNames(t).shisen).toEqual(['Easy', 'Medium', 'Hard']);
});

// Each render has its own translations, transport and replay store. Import
// only the playable component so this test needs neither a DOM nor global mocks.
async function mount(round, overrides = {}) {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, keySeparator: false });
  const { cols, rows, board } = round;
  const props = {
    ready: true,
    symbol: 'coin',
    startRound: mock(async () => ({
      data: { cols, rows, board, session_id: 81 },
    })),
    replay: {
      hasPending: mock(() => false),
      beginSession: mock(() => {}),
      release: mock(() => {}),
      send: mock(async () => ({ data: { score: 1, reward: 1 } })),
    },
    onSettled: mock(() => {}),
    ...overrides,
  };
  let view;
  act(() => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <ShisenGame {...props} />
      </I18nextProvider>,
    );
  });
  const tile = (index) => view.root.findByProps({ 'data-index': index });
  const button = (label) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.includes(label));
  const click = (node) =>
    act(() => {
      node.props.onClick();
    });
  const start = async () =>
    act(async () => {
      await view.root
        .findByProps({ className: 'shisen-start' })
        .props.onClick();
    });
  return { view, props, tile, button, click, start };
}

test('selecting a level, cycling hints, mismatches, undo and quitting work without submitting a partial board', async () => {
  const { view, props, tile, button, click, start } = await mount(golden[1]);
  try {
    click(
      view.root
        .findByProps({ className: 'shisen-levels' })
        .findAllByType('button')[1],
    );
    await start();
    expect(props.startRound).toHaveBeenCalledWith(2);
    expect(props.replay.beginSession).toHaveBeenCalledWith(81);
    expect(button('Undo').props.disabled).toBe(true);
    const hinted = () =>
      view.root
        .findAllByProps({ 'data-hint': true })
        .map((node) => node.props['data-index']);
    click(button('Hint'));
    expect(hinted()).toEqual([0, 9]);
    click(button('Hint'));
    expect(hinted()).toEqual([1, 5]);
    click(tile(0));
    expect(hinted()).toEqual([]);
    expect(tile(0).props['aria-pressed']).toBe(true);
    click(tile(1));
    expect(tile(1).props['aria-pressed']).toBe(true);
    expect(view.root.findByProps({ role: 'status' }).children[0]).toBe(
      en.translation['games.shisen.different'],
    );
    click(tile(1));
    click(tile(0));
    click(tile(9));
    expect(view.root.findAllByProps({ className: 'shisen-tile' })).toHaveLength(
      70,
    );
    expect(
      view.root
        .findByProps({ className: 'shisen-trail' })
        .findAllByType('polyline')[0]
        .props.points.split(' '),
    ).toHaveLength(4);
    expect(view.root.findAllByType('b')[0].children).toEqual(['35']);
    click(button('Undo'));
    expect(tile(0).props['aria-label']).toBe('9 of characters · 1');
    expect(view.root.findAllByType('b')[0].children).toEqual(['36']);
    expect(view.root.findAllByType('polyline')).toHaveLength(0);
    click(button('Leave'));
    click(button('Leave'));
    expect(props.replay.release).toHaveBeenCalledTimes(1);
    expect(props.replay.send).not.toHaveBeenCalled();
  } finally {
    act(() => view.unmount());
  }
});

test('only a full clear is sent, retries retain the exact pairs and settle once', async () => {
  const { view, props, tile, button, click, start } = await mount(golden[0]);
  props.replay.send.mockImplementationOnce(async () => ({
    network: true,
    error: 'Offline',
  }));
  try {
    await start();
    click(tile(34));
    click(tile(4));
    expect(view.root.findByProps({ role: 'status' }).children[0]).toBe(
      en.translation['games.shisen.blocked'],
    );
    click(tile(4));
    click(tile(36));
    click(tile(37));
    click(button('Undo'));
    for (const [a, b] of golden[0].pairs) {
      expect(props.replay.send).not.toHaveBeenCalled();
      click(tile(a));
      click(tile(b));
    }
    await act(async () => {});
    const payload = { session_id: 81, pairs: golden[0].pairs };
    expect(props.replay.send).toHaveBeenCalledWith(payload);
    expect(props.onSettled).not.toHaveBeenCalled();
    expect(view.root.findByProps({ role: 'status' }).children).toEqual([
      'Offline',
    ]);
    await act(async () => {
      await button(en.translation['重新提交']).props.onClick();
    });
    expect(props.replay.send.mock.calls).toEqual([[payload], [payload]]);
    expect(props.onSettled).toHaveBeenCalledTimes(1);
    expect(view.root.findByType('h2').children).toEqual(['Board cleared!']);
  } finally {
    act(() => view.unmount());
  }
});

test('a deadlock keeps undo available and never submits an incomplete sequence', async () => {
  const { view, props, tile, button, click, start } = await mount({
    rows: 2,
    cols: 5,
    board: [1, 2, 3, 4, 1, 3, 4, 1, 2, 1],
  });
  try {
    await start();
    click(tile(4));
    click(tile(9));
    expect(view.root.findAllByType('b')[1].children).toEqual(['0']);
    expect(view.root.findByProps({ role: 'status' }).children).toEqual([
      en.translation['games.shisen.deadlock'],
    ]);
    expect(button('Hint').props.disabled).toBe(true);
    expect(button('Undo').props.disabled).toBe(false);
    click(button('Undo'));
    click(tile(0));
    click(tile(4));
    expect(button('Hint').props.disabled).toBe(false);
    expect(props.replay.send).not.toHaveBeenCalled();
  } finally {
    act(() => view.unmount());
  }
});

test('verification and an unresolved previous result both prevent a new start', async () => {
  const gated = await mount(golden[0], { ready: false });
  try {
    expect(
      gated.view.root.findByProps({ className: 'shisen-start' }).props.disabled,
    ).toBe(true);
    await gated.start();
    expect(gated.props.startRound).not.toHaveBeenCalled();
  } finally {
    act(() => gated.view.unmount());
  }
  const resumed = await mount(golden[0]);
  try {
    resumed.props.replay.hasPending.mockReturnValue(true);
    await resumed.start();
    expect(resumed.props.startRound).not.toHaveBeenCalled();
    expect(resumed.props.replay.release).toHaveBeenCalledTimes(1);
  } finally {
    act(() => resumed.view.unmount());
  }
});

test('a rejected request unlocks the controls and a double tap retries only once', async () => {
  const { view, props, start, tile, click, button } = await mount({
    rows: 1,
    cols: 2,
    board: [32, 32],
  });
  const offline = async () => {
    throw new Error('offline');
  };
  props.startRound.mockImplementationOnce(offline);
  props.replay.send.mockImplementationOnce(offline);
  try {
    await start();
    expect(view.root.findByProps({ role: 'alert' }).children).toEqual([
      en.translation['games.shisen.retry'],
    ]);
    expect(props.replay.beginSession).not.toHaveBeenCalled();
    await start();
    click(tile(0));
    click(tile(1));
    await act(async () => {});
    const retry = button(en.translation['重新提交']);
    expect(retry.props.disabled).toBe(false);
    await act(async () => {
      await Promise.all([retry.props.onClick(), retry.props.onClick()]);
    });
    const payload = { session_id: 81, pairs: [[0, 1]] };
    expect(props.replay.send.mock.calls).toEqual([[payload], [payload]]);
    expect(props.onSettled).toHaveBeenCalledTimes(1);
  } finally {
    act(() => view.unmount());
  }
});

test('a finish response after leaving the page cannot trigger a stale win', async () => {
  const { view, props, start, tile, click } = await mount({
    rows: 1,
    cols: 2,
    board: [1, 1],
  });
  let resolve;
  props.replay.send.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await start();
  click(tile(0));
  click(tile(1));
  expect(props.replay.send).toHaveBeenCalledTimes(1);
  act(() => view.unmount());
  await act(async () => {
    resolve({ data: { score: 1, reward: 1 } });
  });
  expect(props.onSettled).not.toHaveBeenCalled();
});
