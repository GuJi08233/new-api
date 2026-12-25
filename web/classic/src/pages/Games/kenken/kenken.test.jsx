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
import golden from '../../../../../../pkg/kenken/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import KenKenGame from './Game';
import { feedback, generate, verify } from './engine';

test('Go and JS generate identical clues, layouts and solutions for every vector', () => {
  expect([...new Set(golden.map((v) => v.puzzle.size))]).toEqual([4, 5, 6]);
  for (const { seed, puzzle, solution, wrong_cages } of golden) {
    expect(generate(puzzle.difficulty, seed)).toEqual({ ...puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(verify(puzzle, wrong_cages)).toBe(false);
    for (const cage of puzzle.cages) {
      const cages = puzzle.cages.map((c) =>
        c === cage ? { ...c, target: c.target + 1 } : c,
      );
      expect(verify({ ...puzzle, cages }, solution)).toBe(false);
    }
    expect(feedback(puzzle, solution).complete.size).toBe(puzzle.cages.length);
    expect(feedback(puzzle, wrong_cages).repeated.size).toBe(0);
    expect(feedback(puzzle, wrong_cages).invalid.size).toBeGreaterThan(0);
    for (const digit of [0, -1, 1.5, '1', puzzle.size + 1]) {
      expect(verify(puzzle, [digit, ...solution.slice(1)])).toBe(false);
    }
    expect(verify(puzzle, solution.slice(1))).toBe(false);
    expect(verify(puzzle, [...solution, 1])).toBe(false);
  }
  expect(() => generate(0, 1)).toThrow();
  expect(() => generate(4, 1)).toThrow();
});

test('a correct sum cannot excuse a duplicate, nor can division round down', () => {
  const grid = [1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3];
  const rows = [0, 4, 8, 12].map((start) => ({
    cells: [start, start + 1, start + 2, start + 3],
    op: '+',
    target: 10,
  }));
  const puzzle = { size: 4, cages: rows };
  expect(verify(puzzle, grid)).toBe(true);
  expect(verify(puzzle, Array(4).fill([1, 2, 3, 4]).flat())).toBe(false);
  expect(verify(puzzle, [1, 1, 4, 4, 2, 2, 3, 3, 3, 3, 2, 2, 4, 4, 1, 1])).toBe(
    false,
  );
  const pair = { cells: [2, 3], op: '÷', target: 1 };
  puzzle.cages = [
    ...rows.slice(1),
    { cells: [1, 0], op: '÷', target: 2 },
    pair,
  ];
  expect(verify(puzzle, grid)).toBe(false);
  pair.op = '−';
  expect(verify(puzzle, grid)).toBe(true);
  for (const invalid of [
    [null],
    [
      { cells: [0, 2], op: '+', target: 4 },
      { cells: [1, 3], op: '+', target: 6 },
    ],
    [
      { cells: [0, 1, 2], op: '−', target: 1 },
      { cells: [3], op: '', target: 4 },
    ],
    [
      { cells: [0, 1, 2], op: '÷', target: 2 },
      { cells: [3], op: '', target: 4 },
    ],
    [{ cells: [0, 1, 2, 3], op: '?', target: 10 }],
  ]) {
    expect(
      verify({ size: 4, cages: [...rows.slice(1), ...invalid] }, grid),
    ).toBe(false);
  }
  pair.cells = [0, 1];
  expect(verify(puzzle, grid)).toBe(false);
});

test('the hub lists KenKen once as a level-based puzzle with its own icon', async () => {
  const { GAME_PAGES, GAME_ICONS } = await import('../registry');
  expect(GAME_PAGES.kenken).toBeDefined();
  expect(GAME_ICONS.kenken.displayName).toBe('KenKenIcon');
  expect(GAME_ORDER.filter((key) => key === 'kenken')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('kenken')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((k) => k).kenken).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.kenken.name',
  });
  expect(getGameLevelNames((k) => k).kenken).toHaveLength(3);
});

test('play by keyboard and touch, resume notes, flag conflicts and retry the same solved round', async () => {
  const { puzzle, solution } = golden.find((v) => v.seed === 42);
  const live = { ...puzzle, session_id: 17, elapsed: 45 };
  const get = mock()
    .mockResolvedValueOnce({ network: true, error: 'offline' })
    .mockResolvedValueOnce({ data: { session: null } })
    .mockResolvedValue({ data: { session: live } });
  const post = mock()
    .mockResolvedValueOnce({ data: live })
    .mockResolvedValueOnce({ network: true, error: 'offline' })
    .mockResolvedValueOnce({
      data: {
        detail: { solved: true },
        score: 1,
        reward: 1,
        balance: 4,
        progress: { plays_today: 1 },
        best_score: 1,
      },
    });
  const patch = mock();
  const info = {
    levels: [1, 2, 3].map((difficulty) => ({
      difficulty,
      size: difficulty + 3,
    })),
  };
  let saved;
  const game = { info, patch, reload: mock() };
  const turnstile = { ready: true, take: () => 'verified' };
  const services = {
    GameLayout: ({ children, loading }) => (loading ? null : <>{children}</>),
    GameClock: () => null,
    SkillSide: () => null,
    PlayTurnstile: () => null,
    playSkillFeedback: mock(),
    gameGet: get,
    gamePost: post,
    withTurnstile: (url, token) => url + '?turnstile=' + token,
    storage: {
      read: () => ({ ok: true, value: saved }),
      write: (_, value) => {
        saved = structuredClone(value);
        return { ok: true };
      },
      remove: () => {
        saved = null;
        return { ok: true };
      },
    },
  };
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  let page;
  const mount = async () => {
    await act(async () => {
      page = create(
        <I18nextProvider i18n={i18n}>
          <KenKenGame game={game} turnstile={turnstile} services={services} />
        </I18nextProvider>,
      );
    });
  };
  const byClass = (className) => page.root.findByProps({ className });
  const buttons = (className) => byClass(className).findAllByType('button');
  const cell = (i) => buttons('kenken-board')[i];
  const button = (text) =>
    page.root.findAllByType('button').find((b) => b.children.includes(text));
  const click = async (node) => {
    expect(node.props.disabled).toBeFalsy();
    await act(async () => {
      await node.props.onClick();
    });
  };
  const key = (code, extra) =>
    act(() => {
      byClass('kenken-round').props.onKeyDown({
        code,
        preventDefault: mock(),
        ...extra,
      });
    });

  await mount();
  expect(get.mock.calls[0][0]).toBe('/api/game/kenken/state');
  expect(button('开始游戏')).toBeUndefined();
  await click(button('重试'));
  await click(buttons('kenken-levels')[2]);
  expect(buttons('kenken-board')).toHaveLength(36);
  await click(buttons('kenken-levels')[0]);
  await click(button('开始游戏'));
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    '/api/game/kenken/start?turnstile=verified',
    { difficulty: 1 },
  ]);
  expect(buttons('kenken-board')).toHaveLength(16);
  expect(buttons('kenken-pad')).toHaveLength(4);
  expect(
    page.root
      .findAllByProps({ className: 'kenken-clue' })
      .map((n) => n.children.join('')),
  ).toEqual(puzzle.cages.map((c) => c.target + c.op));
  expect(cell(4).props.className).toContain('inner-top');
  expect(cell(1).props.className).toContain('wall-left');
  expect(button('交卷').props.disabled).toBe(true);
  key('ArrowLeft');
  expect(cell(0).props['aria-pressed']).toBe(true);
  key('KeyN');
  key('Digit3');
  await click(buttons('kenken-pad')[3]);
  expect(button('笔记').props['aria-pressed']).toBe(true);
  expect(saved.notes[0]).toBe(12);
  expect(saved.grid[0]).toBe(0);
  act(() => page.unmount());
  await mount();
  expect(byClass('kenken-marks').children.flatMap((s) => s.children)).toEqual([
    '3',
    '4',
  ]);
  key('ArrowRight');
  key('Numpad3');
  expect(cell(1).props['aria-invalid']).toBe(true);
  expect(cell(2).props['aria-invalid']).toBe(true);
  expect(saved.notes[0]).toBe(8);
  await click(button('撤销'));
  expect(saved.notes[0]).toBe(12);
  expect(cell(1).props['aria-invalid']).toBe(false);
  key('Digit4');
  key('ArrowDown');
  key('Digit4');
  expect(cell(1).props['aria-invalid']).toBe(true);
  expect(cell(5).props['aria-invalid']).toBe(true);
  key('Backspace');
  expect(cell(1).props['aria-invalid']).toBe(false);
  key('Digit3', { isComposing: true });
  expect(saved.grid[5]).toBe(0);
  key('ArrowUp');
  key('ArrowLeft');
  key('Digit4');
  expect(cell(0).props['aria-invalid']).toBe(true);
  expect(cell(1).props['aria-invalid']).toBe(true);
  await click(button('擦除'));
  expect(saved.grid[0]).toBe(0);
  // Resume a nearly solved round and enter the last number on the keypad.
  act(() => page.unmount());
  saved = {
    session_id: live.session_id,
    grid: [0, ...solution.slice(1)],
    notes: solution.map(() => 0),
  };
  await mount();
  expect(button('交卷').props.disabled).toBe(true);
  await click(buttons('kenken-pad')[solution[0] - 1]);
  expect(saved.grid).toEqual(solution);
  await click(button('交卷'));
  await click(button('重新提交'));
  expect(post.mock.calls.slice(1).map((args) => args.slice(0, 2))).toEqual(
    Array(2).fill([
      '/api/game/kenken/finish',
      { session_id: 17, grid: solution },
    ]),
  );
  expect(saved).toBeNull();
  expect(patch.mock.calls[0][0]).toMatchObject({ balance: 4, best_score: 1 });
  expect(button('再来一局')).toBeDefined();
  expect(services.playSkillFeedback).toHaveBeenCalledTimes(1);
  act(() => page.unmount());
}, 20000);
