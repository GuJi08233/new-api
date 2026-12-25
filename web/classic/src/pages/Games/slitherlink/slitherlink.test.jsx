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
import vectors from '../../../../../../pkg/slitherlink/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { SlitherlinkIcon } from '../common/GameIcons';
import { generate, verify } from './engine';
import SlitherlinkGame from './Game';

for (const { seed, puzzle, solution } of vectors.boards) {
  test(`Go and JS generate identical grids and loops for seed ${seed}`, () => {
    expect(generate(puzzle.difficulty, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution.h_edges, solution.v_edges)).toBe(true);
  });
}

for (const { name, puzzle, solution, valid } of vectors.checks) {
  test(`Go and JS verification · ${name}`, () => {
    expect(verify(puzzle, solution.h_edges, solution.v_edges)).toBe(valid);
  });
}

test('invalid levels, truncated edges and non-boolean marks are rejected', () => {
  const {
    puzzle,
    solution: { h_edges: h, v_edges: v },
  } = vectors.boards[0];
  expect(generate(0, 1)).toBeNull();
  expect(generate(4, 1)).toBeNull();
  expect(generate(1, -1)).toBeNull();
  expect(generate(1, 0x100000000)).toBeNull();
  expect(verify(puzzle, h.slice(1), v)).toBe(false);
  expect(verify(puzzle, h, [...v, false])).toBe(false);
  expect(verify(puzzle, h, [null, ...v.slice(1)])).toBe(false);
  expect(verify({ ...puzzle, clues: puzzle.clues.slice(1) }, h, v)).toBe(false);
});

test('game center registers one level-based puzzle with its own icon', () => {
  expect(GAME_ORDER.filter((game) => game === 'slitherlink')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('slitherlink')).map(
      ({ key }) => key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).slitherlink).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.slitherlink.name',
  });
  expect(getGameLevelNames((key) => key).slitherlink).toHaveLength(3);
  expect(GAME_PAGES.slitherlink).toBeDefined();
  expect(GAME_ICONS.slitherlink).toBe(SlitherlinkIcon);
  let icon;
  act(() => {
    icon = create(<SlitherlinkIcon />);
  });
  expect(icon.root.findByType('svg').props.viewBox).toBe('0 0 32 32');
  act(() => icon.unmount());
});

// Exercise the live component with injected transport and a private translator.
// No browser, storage, or global module replacements are needed.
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
        <SlitherlinkGame ready symbol='✦' {...props} />
      </I18nextProvider>,
    );
  });
  return {
    root: tree.root,
    resume: () =>
      tree.root
        .findAllByType('button')
        .find((el) => el.children.includes('继续游戏')),
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((el) => el.children.includes('games.slitherlink.' + key)),
    edge: (i) => tree.root.findAllByProps({ role: 'button' })[i],
    unmount: () => act(() => tree.unmount()),
  };
}

test('cycle, keyboard, live clue and branch feedback, reset and undo', async () => {
  const puzzle = vectors.boards[0].puzzle;
  const game = renderGame({
    onStart: async () => ({ data: { ...puzzle, session_id: 11 } }),
  });
  await act(async () => game.button('start').props.onClick());
  expect(game.root.findAllByProps({ role: 'button' })).toHaveLength(60);
  const clue = () => game.root.findAllByType('text')[0].parent.props.className;
  expect(clue()).toContain('is-matched');
  expect(game.button('finish').props.disabled).toBe(true);
  act(() => {
    game.edge(0).props.onClick();
  });
  expect(game.edge(0).props['data-mark']).toBe(1);
  expect(clue()).toContain('is-excess');
  act(() => {
    game.edge(0).props.onClick();
  });
  expect(game.edge(0).props['data-mark']).toBe(2);
  expect(clue()).toContain('is-matched');
  act(() => {
    game.edge(0).props.onClick();
  });
  expect(game.edge(0).props['data-mark']).toBe(0);
  act(() => {
    game.edge(0).props.onKeyDown({ key: 'Enter', preventDefault() {} });
  });
  for (const i of [1, 31]) {
    act(() => {
      game.edge(i).props.onClick();
    });
  }
  expect(game.root.findByProps({ role: 'alert' }).children).toContain(
    'games.slitherlink.branch',
  );
  expect(
    game.root.findAllByProps({ className: 'slitherlink-dot is-branch' }),
  ).toHaveLength(1);
  act(() => game.button('undo').props.onClick());
  expect(game.edge(31).props['data-mark']).toBe(0);
  act(() => game.button('reset').props.onClick());
  expect(game.button('reset').props.disabled).toBe(true);
  expect(clue()).toContain('is-matched');
  act(() => game.button('undo').props.onClick());
  expect(game.edge(1).props['data-mark']).toBe(1);
  game.unmount();
});

test('a solved round sends only real edges, freezes on timeout and retries once', async () => {
  const { puzzle, solution } = vectors.boards.find(
    ({ puzzle }) => puzzle.difficulty === 2,
  );
  const calls = [];
  const game = renderGame({
    onStart: async (difficulty) => {
      expect(difficulty).toBe(2);
      return { data: { ...puzzle, session_id: 17 } };
    },
    onFinish: async (payload) => {
      calls.push(payload);
      if (calls.length === 1) return { network: true, error: 'offline' };
      return { data: { score: 2, reward: 1 } };
    },
    onLeave: () => {},
  });
  act(() => game.button('medium').props.onClick());
  await act(async () => game.button('start').props.onClick());
  const edges = [...solution.h_edges, ...solution.v_edges];
  const cross = edges.indexOf(false);
  act(() => {
    game.edge(cross).props.onClick();
    game.edge(cross).props.onClick();
    edges.forEach((line, i) => {
      if (line) game.edge(i).props.onClick();
    });
  });
  expect(game.edge(cross).props['data-mark']).toBe(2);
  expect(game.button('finish').props.disabled).toBe(false);
  await act(async () => game.button('finish').props.onClick());
  expect(calls).toEqual([{ session_id: 17, difficulty: 2, ...solution }]);
  expect(game.button('undo').props.disabled).toBe(true);
  expect(game.edge(cross).props['aria-disabled']).toBe(true);
  await act(async () => game.button('retry').props.onClick());
  expect(calls).toEqual([calls[0], calls[0]]);
  expect(game.button('finish')).toBeUndefined();
  act(() => game.button('again').props.onClick());
  expect(game.button('start').props.disabled).toBe(false);
  game.unmount();
});

test('two closed loops never enable finish, even with all clues met', async () => {
  const { puzzle, solution } = vectors.checks.find(
    ({ name }) => name === 'disjoint loops',
  );
  const game = renderGame({
    onStart: async () => ({ data: { ...puzzle, session_id: 23 } }),
  });
  await act(async () => game.button('start').props.onClick());
  act(() => {
    [...solution.h_edges, ...solution.v_edges].forEach((line, i) => {
      if (line) game.edge(i).props.onClick();
    });
  });
  expect(game.root.findByProps({ role: 'alert' }).children).toContain(
    'games.slitherlink.multiple',
  );
  expect(game.button('finish').props.disabled).toBe(true);
  game.unmount();
});

test('the master grid locks edges during overview and before discarding work', async () => {
  const { puzzle } = vectors.boards.find(
    ({ puzzle }) => puzzle.difficulty === 3,
  );
  let leaves = 0;
  const game = renderGame({
    onStart: async () => ({ data: { ...puzzle, session_id: 29 } }),
    onLeave: () => {
      leaves++;
    },
  });
  act(() => game.button('hard').props.onClick());
  await act(async () => game.button('start').props.onClick());
  expect(game.root.findAllByProps({ role: 'button' })).toHaveLength(180);
  act(() => game.button('overview').props.onClick());
  act(() => {
    game.edge(179).props.onClick();
  });
  expect(game.edge(179).props['data-mark']).toBe(0);
  act(() => game.button('edit').props.onClick());
  act(() => {
    game.edge(179).props.onClick();
  });
  expect(game.edge(179).props['data-mark']).toBe(1);
  act(() =>
    game.root
      .findByProps({ 'aria-label': 'games.slitherlink.change' })
      .props.onClick(),
  );
  expect(game.edge(179).props['aria-disabled']).toBe(true);
  expect(leaves).toBe(0);
  act(() => game.button('change').props.onClick());
  expect(leaves).toBe(1);
  expect(game.button('start').props.disabled).toBe(false);
  game.unmount();
});

test('restore uses server clues and keeps player crosses out of the submission', async () => {
  const { puzzle, solution } = vectors.boards[0];
  const marks = [...solution.h_edges, ...solution.v_edges].map(Number);
  const cross = marks.indexOf(0);
  marks[cross] = 2;
  const edits = [];
  const submissions = [];
  const game = renderGame({
    ready: false,
    onResume: async () => ({ data: { ...puzzle, session_id: 41 }, marks }),
    onProgress: (id, value) => edits.push([id, value]),
    onFinish: async (payload) => {
      submissions.push(payload);
      return { error: 'rejected' };
    },
  });
  expect(game.button('start').props.disabled).toBe(true);
  await act(async () => game.resume().props.onClick());
  expect(game.edge(cross).props['data-mark']).toBe(2);
  expect(edits).toEqual([[41, marks]]);
  await act(async () => game.button('finish').props.onClick());
  expect(submissions).toEqual([{ session_id: 41, difficulty: 1, ...solution }]);
  expect(game.root.findByProps({ role: 'alert' }).children).toContain(
    'rejected',
  );
  act(() => {
    game.edge(cross).props.onClick();
  });
  expect(edits.at(-1)[1][cross]).toBe(0);
  game.unmount();
});

test('stale sizes and malformed annotations cannot create a solved board', async () => {
  const { puzzle } = vectors.boards[0];
  const game = renderGame({
    onStart: async () => ({
      data: { ...puzzle, difficulty: 3, session_id: 3 },
    }),
    onResume: async () => ({
      data: { ...puzzle, session_id: 4 },
      marks: [...Array(59).fill(1), 3],
    }),
  });
  await act(async () => game.button('start').props.onClick());
  expect(game.root.findAllByProps({ role: 'button' })).toHaveLength(0);
  await act(async () => game.resume().props.onClick());
  expect(game.button('finish').props.disabled).toBe(true);
  expect(game.button('reset').props.disabled).toBe(true);
  expect(game.root.findAllByProps({ role: 'button' })).toHaveLength(60);
  game.unmount();
});
