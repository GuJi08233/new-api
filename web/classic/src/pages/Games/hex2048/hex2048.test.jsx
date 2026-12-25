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
import vectors from '../../../../../../pkg/hex2048/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import HexStage from './HexStage';
import { CELLS, MAX_MOVES, move, newGame, replay } from './engine';
import HexBoard from './HexBoard';

for (const vector of vectors) {
  test('Go and JS · ' + vector.name, () => {
    let game = newGame(vector.seed);
    expect(vector.steps).toHaveLength(vector.moves.length + 1);
    for (const [i, step] of vector.steps.entries()) {
      if (i > 0) {
        const previous = game;
        game = move(game, Number(vector.moves[i - 1]));
        expect(game === previous).toBe(step.moves === previous.moves);
      }
      const { board, score, moves, maxTile, over } = game;
      expect({ board, score, moves, maxTile, over }, 'step ' + i).toEqual(step);
    }
    expect(replay(vector.seed, vector.moves)).toEqual(game);
    if (game.over) expect(replay(vector.seed, vector.moves + '0')).toBeNull();
  });
}

test('19 distinct axial cells, leading-edge merge order and bounded replays', () => {
  expect(new Set(CELLS.map(({ q, r }) => q + ',' + r)).size).toBe(19);
  for (const { q, r } of CELLS) {
    expect(
      Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)),
    ).toBeLessThanOrEqual(2);
  }
  const game = newGame(0);
  game.board.fill(0);
  game.board.splice(7, 5, 2, 2, 2, 4, 4);
  const left = move(game, 2);
  expect(left.board.slice(7, 10)).toEqual([4, 2, 8]);
  expect(left.score).toBe(12);
  expect(move(game, 3).board.slice(9, 12)).toEqual([2, 4, 8]);
  expect(game.board.slice(7, 12)).toEqual([2, 2, 2, 4, 4]);
  for (const input of [null, [0], '6', '0 ', '１', '0'.repeat(MAX_MOVES + 1)]) {
    expect(replay(0, input)).toBeNull();
  }
});

const i18n = i18next.createInstance();
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } });
});

afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

test('registered once in puzzles with a lazy page and a dedicated SVG emblem', () => {
  expect(GAME_ORDER.filter((key) => key === 'hex2048')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('hex2048')).map(
      ({ key }) => key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).hex2048).toMatchObject({
    kind: 'skill',
    score: 'points',
    name: 'games.hex2048.name',
  });
  expect(GAME_PAGES.hex2048).toBeDefined();
  const Icon = GAME_ICONS.hex2048;
  expect(Icon.displayName).toBe('Hex2048Icon');
  tree = create(<Icon />);
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
});

function renderGame(element) {
  act(() => {
    tree = create(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>);
  });
}

function keyDown(key, extra = {}) {
  const event = new Event('keydown', { cancelable: true });
  globalThis.dispatchEvent(Object.assign(event, { key, ...extra }));
  return event.defaultPrevented;
}

function swipe(x, y, cancel = false) {
  const { props } = tree.root.findByProps({ className: 'hex-board' });
  const start = {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    currentTarget: { setPointerCapture() {} },
  };
  props.onPointerDown(start);
  props.onPointerDown({ ...start, pointerId: 2, clientX: 0, isPrimary: false });
  props.onPointerUp({ ...start, pointerId: 2, clientX: 0 });
  const end = { pointerId: 1, clientX: 100 + x, clientY: 100 + y };
  if (cancel) props.onPointerCancel(end);
  props.onPointerUp(end);
}

test('ring, keyboard and pointer swipes agree on six directions and ignore cancelled inputs', () => {
  const onMove = mock();
  renderGame(<HexBoard game={newGame(42)} playing onMove={onMove} />);
  const pads = tree.root.findAllByType('button');
  expect(pads).toHaveLength(6);
  expect(tree.root.findAllByType('circle')).toHaveLength(19);
  for (const [i, key] of [...'QWAESD'].entries()) {
    expect(pads[i].props['aria-keyshortcuts']).toBe(key);
    pads[i].props.onClick();
    expect(keyDown(key.toLowerCase())).toBe(true);
    const [x, y] = [
      [-20, -35],
      [20, -35],
      [-40, 0],
      [40, 0],
      [-20, 35],
      [20, 35],
    ][i];
    swipe(x, y);
    expect(onMove.mock.calls).toEqual([[i], [i], [i]]);
    onMove.mockClear();
  }
  swipe(10, 8);
  swipe(80, 0, true);
  for (const extra of [
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
    { repeat: true },
    { isComposing: true },
  ]) {
    expect(keyDown('q', extra)).toBe(false);
  }
  expect(keyDown('x')).toBe(false);
  expect(onMove).not.toHaveBeenCalled();
  expect(keyDown('й', { code: 'KeyQ' })).toBe(true);
  expect(onMove.mock.calls).toEqual([[0]]);
});

async function start(seed = 42, session_id = 73) {
  const run = React.createRef();
  const startSession = mock(async () => ({ data: { seed, session_id } }));
  const onSettled = mock();
  const pending = {
    pending: [],
    hasPending: () => false,
    beginSession: mock(),
    send: mock(async () => ({ network: true })),
    release: mock(),
  };
  renderGame(
    <HexStage
      info={{ rule: {} }}
      run={run}
      startSession={startSession}
      pending={pending}
      onSettled={onSettled}
    >
      {({ phase, onStart, onResubmit }) => (
        <button id='run' onClick={phase === 'error' ? onResubmit : onStart} />
      )}
    </HexStage>,
  );
  const begin = tree.root.findByProps({ id: 'run' }).props.onClick;
  await act(async () => {
    await Promise.all([begin(), begin()]);
  });
  expect(startSession).toHaveBeenCalledTimes(1);
  expect(pending.beginSession).toHaveBeenCalledWith(session_id);
  expect(tree.root.findByProps({ className: 'hex-end' }).props.disabled).toBe(
    true,
  );
  return { run, pending, onSettled };
}

test('an initially blocked swipe cannot unlock finish or advance the replay', async () => {
  const { run, pending } = await start(1);
  act(() => {
    keyDown('E');
  });
  expect(run.current.payload.moves).toBe('');
  expect(tree.root.findByProps({ className: 'hex-end' }).props.disabled).toBe(
    true,
  );
  expect(pending.send).not.toHaveBeenCalled();
  act(() => {
    keyDown('q');
  });
  expect(run.current.payload.moves).toBe('0');
  expect(tree.root.findByProps({ className: 'hex-end' }).props.disabled).toBe(
    false,
  );
});

test('HUD updates, blocked swipes are omitted, confirmation pauses input and retry preserves replay', async () => {
  const {
    run,
    pending: { send },
    onSettled,
  } = await start();
  act(() => {
    keyDown('q');
    keyDown('q');
    swipe(20, -35);
    tree.root.findByProps({ 'data-direction': 2 }).props.onClick();
    keyDown('E');
  });
  const expected = { session_id: 73, moves: '0123' };
  expect(run.current.payload).toEqual(expected);
  expect(tree.root.findByProps({ className: 'hex-end' }).props.disabled).toBe(
    false,
  );
  const stats = tree.root.findByProps({ className: 'hex-stats' });
  expect(stats.findAllByType('strong').map((node) => node.children[0])).toEqual(
    ['0', '12', '8'],
  );
  act(() => tree.root.findByProps({ className: 'hex-end' }).props.onClick());
  expect(keyDown('s')).toBe(false);
  await act(async () => {
    await tree.root
      .findByProps({ className: 'hex-actions' })
      .findAllByType('button')[1]
      .props.onClick();
  });
  expect(send).toHaveBeenCalledWith(expected);
  expect(run.current.payload).toEqual(expected);
  const result = {
    score: 12,
    best_score: 12,
    balance: 1,
    reward: 1,
    progress: {},
  };
  send.mockResolvedValueOnce({ data: result });
  await act(async () => {
    await tree.root.findByProps({ id: 'run' }).props.onClick();
  });
  expect(send.mock.calls).toEqual([[expected], [expected]]);
  expect(onSettled).toHaveBeenCalledWith(result, true);
  expect(run.current).toBeNull();
});

test('the speed cap drops excess inputs and a terminal board submits exactly once', async () => {
  const { seed, moves } = vectors.find((v) => v.name === 'full-game');
  let now = 0;
  const clock = spyOn(performance, 'now').mockImplementation(() => now);
  try {
    const {
      run,
      pending: { send },
    } = await start(seed, 74);
    const pads = tree.root.findAllByProps({ className: 'hex-direction' });
    act(() => {
      for (const code of moves.slice(0, 13)) pads[code].props.onClick();
    });
    expect(run.current.payload.moves).toBe(moves.slice(0, 12));
    expect(send).not.toHaveBeenCalled();
    now = 180000;
    await act(async () => {
      for (const code of moves.slice(12)) pads[code].props.onClick();
      pads[0].props.onClick();
    });
    expect(send.mock.calls).toEqual([[{ session_id: 74, moves }]]);
  } finally {
    clock.mockRestore();
  }
});
