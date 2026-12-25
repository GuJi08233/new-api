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
import samples from '../../../../../../pkg/hanoi/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { HanoiIcon } from '../common/GameIcons';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import HanoiGame from './HanoiGame';
import {
  createGame,
  matchesReceipt,
  move,
  optimal,
  replay,
  restoreGame,
  solved,
  undo,
} from './engine';

test('golden histories include both kinds of finish at every difficulty', () => {
  expect(
    samples.map((r) => [r.difficulty, r.disks, r.minimum_moves, r.optimal]),
  ).toEqual([
    [1, 4, 15, true],
    [1, 4, 15, false],
    [2, 5, 31, true],
    [2, 5, 31, false],
    [3, 6, 63, true],
    [3, 6, 63, false],
  ]);
});

for (const round of samples) {
  const { difficulty, disks, minimum_moves, moves, moved_disks } = round;
  test(`level ${difficulty}, ${moves.length} moves matches Go disk for disk`, () => {
    let game = createGame(difficulty);
    expect(moved_disks).toHaveLength(moves.length);
    expect(game.disks).toBe(disks);
    expect(game.minimum_moves).toBe(minimum_moves);
    expect(optimal(game)).toBe(false);
    const tower = game.towers[0].slice();
    for (const [i, [from, to]] of moves.entries()) {
      const before = game;
      game = move(game, from, to);
      expect(game.towers[to].at(-1)).toBe(moved_disks[i]);
      expect(undo(game)).toEqual(before);
    }
    expect(game.towers).toEqual([[], [], tower]);
    expect(solved(game)).toBe(true);
    expect(optimal(game)).toBe(round.optimal);
    expect(replay(difficulty, moves)).toEqual(game);
    expect(move(game, 2, 0)).toBeNull();
    expect(replay(difficulty, moves.slice(0, -1))).toBeNull();
    expect(replay(difficulty, [...moves, [2, 1], [1, 2]])).toBeNull();
    const middle = moves.map((pair) => pair.map((peg) => (3 - peg) % 3));
    expect(replay(difficulty, middle)).toBeNull();
    const payload = { session_id: 73, difficulty, moves };
    const detail = {
      difficulty,
      disks,
      minimum_moves,
      optimal: round.optimal,
      won: true,
      moves: moves.length,
    };
    const receipt = { session_id: 73, score: difficulty, detail };
    expect(matchesReceipt(payload, receipt)).toBe(true);
    for (const wrong of [
      null,
      {},
      { ...receipt, session_id: 74 },
      { ...receipt, score: 0 },
      { ...receipt, detail: null },
      { ...receipt, detail: { ...detail, moves: moves.length + 2 } },
      { ...receipt, detail: { ...detail, optimal: !round.optimal } },
    ])
      expect(matchesReceipt(payload, wrong)).toBe(false);
  });
}

test('refuses missing, malformed, illegal and oversized histories', () => {
  for (const d of [false, '1', 1.5, 0, 4]) expect(createGame(d)).toBeNull();
  for (const bad of [
    null,
    undefined,
    {},
    [null],
    [[0]],
    [[0, 1, 2]],
    [{ from: 0, to: 1 }],
    [[null, 1]],
    [[0, null]],
    [[0, '2']],
    [[0, 1.5]],
    [[false, 1]],
    [[0, 0]],
    [[-1, 1]],
    [[2, 1]],
    [[0, 3]],
    [
      [0, 1],
      [0, 1],
    ],
  ]) {
    expect(restoreGame(1, bad)).toBeNull();
  }
  const loops = Array.from({ length: 247 }, () => [
    [0, 1],
    [1, 0],
  ]).flat();
  const boundary = [[0, 1], [1, 2], [2, 0], ...loops, ...samples[0].moves];
  expect(boundary).toHaveLength(512);
  expect(solved(replay(1, boundary))).toBe(true);
  const over = [[0, 1], [1, 0], [0, 1], [1, 0], ...loops, ...samples[0].moves];
  expect(over).toHaveLength(513);
  expect(restoreGame(1, over)).toBeNull();
});

test('one puzzle entry, three levels, lazy page and independent SVG gradients', () => {
  expect(GAME_ORDER.filter((key) => key === 'hanoi')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('hanoi')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameLevelNames((key) => key).hanoi).toEqual([
    'games.hanoi.easy',
    'games.hanoi.medium',
    'games.hanoi.hard',
  ]);
  expect(getGameMetaMap((key) => key).hanoi).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.hanoi.name',
    scoreName: 'games.hanoi.score',
  });
  expect(GAME_PAGES.hanoi).toBeDefined();
  expect(GAME_ICONS.hanoi).toBe(HanoiIcon);
  let tree;
  act(() => {
    tree = create(
      <>
        <HanoiIcon />
        <HanoiIcon />
      </>,
    );
  });
  const ids = tree.root
    .findAllByType('linearGradient')
    .map((node) => node.props.id);
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
  act(() => tree.unmount());
});

function session(difficulty) {
  const game = createGame(difficulty);
  return {
    session_id: 73,
    difficulty,
    disks: game.disks,
    minimum_moves: game.minimum_moves,
    max_moves: 512,
  };
}

function renderGame(props = {}) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  const keyboard = new EventTarget();
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <HanoiGame
          ready
          keyboard={keyboard}
          onStart={async (d) => ({ data: session(d) })}
          {...props}
        />
      </I18nextProvider>,
    );
  });
  const button = (name) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes('games.hanoi.' + name));
  const peg = (index) =>
    tree.root.findAllByProps({ className: 'hn-peg' })[index];
  return {
    root: tree.root,
    button,
    peg,
    click: async (name) =>
      act(async () => {
        await button(name).props.onClick();
      }),
    choose: async (index) =>
      act(async () => {
        await peg(index).props.onClick();
      }),
    key: (key, options = {}) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), {
        key,
        ...options,
      });
      act(() => {
        keyboard.dispatchEvent(event);
      });
      return event.defaultPrevented;
    },
    unmount: () => act(() => tree.unmount()),
  };
}

test('start requires matching metadata, resume replays only valid drafts and new games require confirmation', async () => {
  const opened = [];
  const accepted = [];
  let saved = [
    [0, 1],
    [0, 1],
  ];
  const ui = renderGame({
    onOpened: (id) => accepted.push(id),
    onResume: async () => ({ data: session(2), moves: saved }),
    onStart: async (d) => {
      opened.push(d);
      return { data: session(1) };
    },
  });
  await ui.click('hard');
  await ui.click('start');
  expect(opened).toEqual([]);
  await ui.click('confirm');
  expect(opened).toEqual([3]);
  expect(ui.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.hanoi.invalid',
  ]);
  await ui.click('resume');
  expect(ui.button('undo')).toBeUndefined();
  expect(accepted).toEqual([]);
  saved = [[0, 2]];
  await ui.click('resume');
  expect(accepted).toEqual([73]);
  expect(ui.peg(2).findByProps({ 'data-disk': 1 })).toBeDefined();
  expect(ui.root.findAllByType('b').map((node) => node.children[0])).toEqual([
    '1',
    '31',
    '—',
  ]);
  ui.unmount();
});

test('keyboard and tap selection share legal targets, undo, restart and listener cleanup', async () => {
  const drafts = [];
  const ui = renderGame({
    onProgress: (id, moves) => drafts.push([id, moves]),
  });
  expect(ui.key('1')).toBe(false);
  await ui.click('start');
  expect(ui.button('undo').props.disabled).toBe(true);
  for (const opts of [
    { repeat: true },
    { ctrlKey: true },
    { isComposing: true },
    { metaKey: true },
  ])
    expect(ui.key('1', opts)).toBe(false);
  await ui.choose(2);
  expect(ui.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.hanoi.emptyPeg',
  ]);
  expect(ui.key('1')).toBe(true);
  expect(ui.peg(0).props['aria-pressed']).toBe(true);
  expect(
    ui.peg(0).findByProps({ 'data-lifted': true }).props['data-disk'],
  ).toBe(1);
  expect(ui.peg(1).props['data-target']).toBe(true);
  ui.key('Escape');
  expect(ui.peg(0).props['aria-pressed']).toBe(false);
  ui.key('1');
  ui.key('2');
  expect(drafts.at(-1)).toEqual([73, [[0, 1]]]);
  await ui.choose(0);
  expect(ui.peg(1).props['data-target']).toBeUndefined();
  await ui.choose(1);
  expect(ui.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.hanoi.blocked',
  ]);
  ui.key('3');
  expect(drafts.at(-1)).toEqual([
    73,
    [
      [0, 1],
      [0, 2],
    ],
  ]);
  await ui.click('undo');
  expect(drafts.at(-1)).toEqual([73, [[0, 1]]]);
  await ui.click('restart');
  expect(drafts.at(-1)).toEqual([73, []]);
  expect(ui.peg(0).findAllByProps({ className: 'hn-disk' })).toHaveLength(4);
  ui.unmount();
  expect(ui.key('1')).toBe(false);
});

test('move limit blocks new input but allows undo and restart', async () => {
  const moves = Array.from({ length: 256 }, () => [
    [0, 1],
    [1, 0],
  ]).flat();
  const ui = renderGame({
    onResume: async () => ({ data: session(1), moves }),
  });
  await ui.click('resume');
  expect(ui.peg(0).props.disabled).toBe(true);
  expect(ui.key('1')).toBe(false);
  expect(ui.root.findByProps({ role: 'status' }).children).toEqual([
    'games.hanoi.limit',
  ]);
  await ui.click('undo');
  expect(ui.peg(1).props.disabled).toBe(false);
  await ui.click('restart');
  expect(ui.button('undo').props.disabled).toBe(true);
  ui.unmount();
});

test('two activations before the next render issue only one start and one finish', async () => {
  const starts = [];
  const finishes = [];
  const ui = renderGame({
    onStart: async (difficulty) => {
      starts.push(difficulty);
      return { data: session(difficulty) };
    },
    onFinish: async (body) => {
      finishes.push(body);
      return { error: 'offline', network: true };
    },
  });
  const start = ui.button('start').props.onClick;
  await act(async () => {
    await Promise.all([start(), start()]);
  });
  expect(starts).toEqual([1]);
  const { moves } = samples[0];
  for (const [from, to] of moves.slice(0, -1)) {
    await ui.choose(from);
    await ui.choose(to);
  }
  const [from, to] = moves.at(-1);
  await ui.choose(from);
  const place = ui.peg(to).props.onClick;
  await act(async () => {
    await Promise.all([place(), place()]);
  });
  expect(finishes).toEqual([{ session_id: 73, difficulty: 1, moves }]);
  const retry = ui.button('retry').props.onClick;
  await act(async () => {
    await Promise.all([retry(), retry()]);
  });
  expect(finishes).toEqual([finishes[0], finishes[0]]);
  ui.unmount();
});

for (const { difficulty, moves, optimal: perfect } of samples.slice(0, 2)) {
  test(`submits ${moves.length} moves once, freezes on lost response and honors only the server badge`, async () => {
    const requests = [];
    const ui = renderGame({
      onFinish: async (payload) => {
        requests.push(payload);
        if (requests.length === 1) return { error: 'offline', network: true };
        return {
          data: {
            score: difficulty,
            detail: { optimal: perfect, moves: moves.length },
            reward: 0,
          },
        };
      },
    });
    await ui.click('start');
    for (const [from, to] of moves) {
      await ui.choose(from);
      await ui.choose(to);
    }
    expect(requests).toEqual([{ session_id: 73, difficulty, moves }]);
    expect(ui.peg(2).props.disabled).toBe(true);
    expect(ui.key('3')).toBe(false);
    expect(ui.root.findAllByProps({ className: 'hn-medal' })).toHaveLength(0);
    await ui.click('retry');
    expect(requests).toEqual([requests[0], requests[0]]);
    expect(ui.root.findAllByProps({ className: 'hn-medal' })).toHaveLength(
      perfect ? 1 : 0,
    );
    await ui.click('again');
    expect(ui.button('start')).toBeDefined();
    ui.unmount();
  });
}
