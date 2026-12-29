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

import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import React from 'react';
import { act, create } from 'react-test-renderer';
import golden from '../../../../../../pkg/aqre/testdata/golden.json';
import {
  BLACK,
  DOT,
  LEVELS,
  analyze,
  blank,
  generate,
  initialMarks,
  parseDraft,
  validMarks,
  validPuzzle,
  validReceipt,
  validReplay,
  validSession,
  verify,
} from './engine';
import Board from './Board';
import { useGameAccount } from './request';

test('Aqre reproduces all Go golden puzzles and solutions', () => {
  expect(golden.boards).toHaveLength(24);
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
  }
});

for (const { level, size } of LEVELS) {
  test(`Aqre level ${level} generates 2048 legal boards matching the Go digest`, () => {
    const samples = 2048;
    const hash = createHash('sha256');
    let elapsed = 0;
    for (let seed = 0; seed < samples; seed++) {
      const start = performance.now();
      const { puzzle, solution } = generate(level, seed);
      elapsed += performance.now() - start;
      expect(puzzle.size).toBe(size);
      expect(validPuzzle(puzzle)).toBe(true);
      expect(verify(puzzle, solution)).toBe(true);
      expect(solution.flat().filter((v) => v === BLACK)).toHaveLength(
        (size * size) / 2,
      );
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(hash.digest('hex')).toBe(golden.sha256[level - 1]);
    expect(elapsed / samples).toBeLessThanOrEqual(2);
  });
}

test('Aqre checks black connectivity and both four-cell limits independently of clues', () => {
  const { puzzle, solution } = generate(1, 0);
  puzzle.region_clues.fill(-1);
  expect(verify(puzzle, solution)).toBe(true);
  for (const [r, c, value] of [
    [0, 1, BLACK],
    [2, 0, 0],
    [0, 2, 0],
    [0, 0, DOT],
  ]) {
    const grid = solution.map((row) => row.slice());
    grid[r][c] = value;
    expect(verify(puzzle, grid)).toBe(false);
    expect(validReplay({ session_id: 1, grid })).toBe(false);
  }
  expect(verify(puzzle, blank(6))).toBe(false);
  expect(
    verify(
      puzzle,
      solution.map((row) => row.slice(0, 5)),
    ),
  ).toBe(false);
  solution[0][0] = BLACK;
  expect(verify(puzzle, solution)).toBe(true);
  puzzle.region_clues[0] = 0;
  expect(verify(puzzle, solution)).toBe(false);
});

test('empty and dotted cells both submit as white once the clues are met', () => {
  const { puzzle, solution } = generate(1, 0);
  puzzle.region_clues.fill(-1);
  puzzle.region_clues[0] = 0;
  solution[2][0] = 0;
  solution[3][0] = DOT;
  const result = analyze(puzzle, solution);
  expect(result.satisfied).toBe(result.total);
  expect(result.components).toHaveLength(1);
  expect(result.invalid.size).toBeGreaterThan(0);
  expect(result.solved).toBe(false);
  solution[2][0] = BLACK;
  expect(analyze(puzzle, solution).solved).toBe(true);
});

test('live run checks distinguish undecided cells from marked white cells', () => {
  const { puzzle } = generate(1, 0);
  const marks = initialMarks(puzzle);
  expect(analyze(puzzle, marks).invalid.size).toBe(0);
  marks[0].splice(0, 4, DOT, DOT, DOT, DOT);
  expect(analyze(puzzle, marks).invalid).toEqual(new Set([0, 1, 2, 3]));
});

test('disconnected black groups are included in live violation feedback', () => {
  const { puzzle } = generate(1, 0);
  const marks = initialMarks(puzzle);
  marks[0][0] = BLACK;
  marks[0][2] = BLACK;
  const result = analyze(puzzle, marks);
  expect(result.disconnected).toBe(true);
  expect(result.invalid).toEqual(new Set([0, 2]));
});

test('same-tab account rewrites retire the owner through the user-data event', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );
  const previousStorage = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage',
  );
  const windowTarget = new EventTarget();
  const documentTarget = new EventTarget();
  let raw = '{"id":31}';
  Object.defineProperty(globalThis, 'window', {
    value: windowTarget,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: documentTarget,
    configurable: true,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: () => raw },
    configurable: true,
  });
  let account;
  let tree;
  function Probe() {
    account = useGameAccount(31);
    return <output>{String(account.owner)}</output>;
  }
  try {
    act(() => {
      tree = create(<Probe />);
    });
    expect(account.owner).toBe(31);
    raw = '{"id":32}';
    act(() => windowTarget.dispatchEvent(new Event('user-data-change')));
    expect(account.owner).toBe(32);
    expect(tree.toJSON().children).toEqual(['32']);
  } finally {
    act(() => tree?.unmount());
    if (previousWindow)
      Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    if (previousDocument)
      Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousStorage)
      Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

test('pointer capture belongs to the stable board across cell remounts', () => {
  const { puzzle } = generate(1, 0);
  const marks = initialMarks(puzzle);
  const result = analyze(puzzle, marks);
  const captures = [];
  const boardNode = {
    setPointerCapture: (id) => captures.push(id),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 264, height: 264 }),
  };
  let tree;
  act(() => {
    tree = create(
      <Board
        puzzle={puzzle}
        marks={marks}
        result={result}
        change={() => {}}
        locked={false}
        tool={1}
      />,
      {
        createNodeMock: ({ props }) => {
          if (props.className === 'aqre-frame') return { clientWidth: 600 };
          if (props.className === 'aqre-board') return boardNode;
          return { focus() {}, scrollIntoView() {} };
        },
      },
    );
  });
  try {
    const cell = tree.root.findAllByProps({ className: 'aqre-cell' })[0];
    const currentTarget = { parentElement: boardNode };
    act(() =>
      cell.props.onPointerDown({
        button: 0,
        isPrimary: true,
        pointerId: 7,
        currentTarget,
      }),
    );
    expect(captures).toEqual([7]);
    const board = tree.root.findByProps({ className: 'aqre-board' });
    act(() => board.props.onLostPointerCapture({ pointerId: 7 }));
    act(() =>
      cell.props.onPointerDown({
        button: 0,
        isPrimary: true,
        pointerId: 8,
        currentTarget,
      }),
    );
    expect(captures).toEqual([7, 8]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('draft and replay validation preserve different mark formats', () => {
  const { puzzle, solution } = generate(2, 9);
  const marks = initialMarks(puzzle);
  marks[0][0] = BLACK;
  marks[0][1] = DOT;
  expect(validMarks(puzzle, marks)).toBe(true);
  expect(analyze(puzzle, marks).components).toHaveLength(1);
  const draft = { session_id: 1, marks };
  expect(parseDraft(draft)).toEqual(draft);
  expect(parseDraft({ ...draft, seed: 9 })).toBeNull();
  expect(validReplay({ session_id: 1, grid: marks })).toBe(false);
  expect(validReplay({ session_id: 1, grid: solution })).toBe(true);
  const session = { session_id: 1, ...puzzle };
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, solution })).toBe(false);
  for (const value of [null, -0, 0.5, '0']) {
    puzzle.region_clues[0] = value;
    expect(validSession(session)).toBe(false);
  }
});

test('only a complete receipt for this board can clear its pending replay', () => {
  const { solution } = generate(2, 9);
  const payload = { session_id: 7, grid: solution };
  const receipt = {
    session_id: 7,
    score: 2,
    best_score: 2,
    reward: 1,
    balance: 3,
    limited_by: '',
    free_daily_limit: 10,
    progress: {
      plays_today: 1,
      rewards_today: 1,
      ip_rewards_today: 1,
      seconds_today: 180,
      earned_today: 1,
      free_earned_today: 1,
      ip_free_earned_today: 1,
      pending_reward: 0,
    },
    rule: {
      daily_rewards: 1,
      min_seconds_per_coin: 180,
      tiers: [{ score: 2, coins: 1 }],
    },
  };
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const patch of [
    { session_id: 8 },
    { score: 1 },
    { reward: -1 },
    { detail: {} },
    { progress: { ...receipt.progress, seconds_today: null } },
    { rule: { ...receipt.rule, tiers: [] } },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, payload)).toBe(false);
  }
});
