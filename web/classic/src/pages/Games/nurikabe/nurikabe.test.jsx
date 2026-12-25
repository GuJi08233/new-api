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
import vectors from '../../../../../../pkg/nurikabe/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { NurikabeIcon } from '../common/GameIcons';
import { generate, verify } from './engine';
import NurikabeGame from './NurikabeGame';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Go and JS generate identical Nurikabe grids for seed ${seed}`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution.cells)).toBe(true);
  });
}

test('all invalid boards, sizes and cell values are rejected', () => {
  const { puzzle, solution } = vectors.boards[0];
  expect(generate(0, 1)).toBeNull();
  expect(generate(4, 1)).toBeNull();
  expect(generate(1, -1)).toBeNull();
  expect(generate(1, 0x100000000)).toBeNull();
  expect(
    verify({ ...puzzle, clues: puzzle.clues.slice(1) }, solution.cells),
  ).toBe(false);
  expect(verify(puzzle, solution.cells.slice(1))).toBe(false);
  expect(verify(puzzle, [null, ...solution.cells.slice(1)])).toBe(false);
  expect(
    verify(
      { ...puzzle, clues: puzzle.clues.map((clue, i) => (i === 1 ? 0 : clue)) },
      solution.cells,
    ),
  ).toBe(false);
});

test('game center registers Nurikabe with three levels and a custom icon', () => {
  expect(GAME_ORDER.filter((game) => game === 'nurikabe')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('nurikabe')).map(
      ({ key }) => key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).nurikabe).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.nurikabe.name',
  });
  expect(getGameLevelNames((key) => key).nurikabe).toHaveLength(3);
  expect(GAME_PAGES.nurikabe).toBeDefined();
  expect(GAME_ICONS.nurikabe).toBe(NurikabeIcon);
  let tree;
  act(() => {
    tree = create(<NurikabeIcon />);
  });
  expect(tree.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => tree.unmount());
});

function renderGame(props) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <NurikabeGame ready symbol='✦' {...props} />
      </I18nextProvider>,
    );
  });
  return {
    root: tree.root,
    start: () =>
      tree.root
        .findAllByType('button')
        .find((el) => el.children.includes('games.nurikabe.start')),
    cell: (index) => tree.root.findAllByProps({ role: 'gridcell' })[index],
    action: (name) =>
      tree.root
        .findAllByType('button')
        .find((el) => el.children.includes('games.nurikabe.' + name)),
    unmount: () => act(() => tree.unmount()),
  };
}

test('three-state cells, right-click shortcut, keyboard movement and undo/reset', async () => {
  const puzzle = vectors.boards.find(
    ({ puzzle }) => puzzle.difficulty === 1,
  ).puzzle;
  const game = renderGame({
    onStart: async () => ({ data: { ...puzzle, session_id: 41 } }),
  });
  await act(async () => game.start().props.onClick());
  expect(game.root.findAllByProps({ role: 'gridcell' })).toHaveLength(25);
  act(() => game.cell(0).props.onClick());
  expect(game.cell(0).props['data-state']).toBe(1);
  act(() => game.cell(0).props.onContextMenu({ preventDefault() {} }));
  expect(game.cell(0).props['data-state']).toBe(2);
  act(() => game.cell(0).props.onClick());
  expect(game.cell(0).props['data-state']).toBe(0);
  act(() => game.cell(0).props.onKeyDown({ key: ' ', preventDefault() {} }));
  expect(game.cell(0).props['data-state']).toBe(1);
  act(() =>
    game.cell(0).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }),
  );
  act(() => game.action('undo').props.onClick());
  expect(game.cell(0).props['data-state']).toBe(0);
  act(() => game.cell(1).props.onClick());
  act(() => game.action('reset').props.onClick());
  expect(game.cell(1).props['data-state']).toBe(0);
  game.unmount();
});
