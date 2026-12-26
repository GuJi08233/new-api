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
import axios from 'axios';
import { accountId, requestTatamibari, useTatamibariAccount } from './request';
import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../pkg/tatamibari/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { TatamibariIcon } from '../common/GameIcons';
import { analyze, generate, validPuzzle, verify } from './engine';
import TatamibariGame from './TatamibariGame';
import { initialDraft, readTatamibariRecord } from './draft';
import {
  createReplayStore,
  readGameStorage,
  listUserPendingReplays,
  PUZZLE_STORAGE_LIMIT,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import { useTatamibariSessions } from './useTatamibariSessions';

for (const { puzzle, solution, seed } of vectors.boards) {
  test(`Go and JS agree on level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(verify(puzzle, solution)).toBe(true);
    expect(analyze(puzzle, solution)).toMatchObject({
      solved: true,
      covered: puzzle.size ** 2,
      conflicts: 0,
      crossCount: 0,
    });
  });
}

test.each([1, 2, 3])('generates valid mixed boards at level %i', (level) => {
  const hash = createHash('sha256');
  let elapsed = 0;
  let count = 0;
  for (const base of vectors.ranges)
    for (let offset = 0; offset < 1024; offset++) {
      const start = performance.now();
      const { puzzle, solution } = generate(level, base + offset);
      const valid = verify(puzzle, solution);
      elapsed += performance.now() - start;
      count++;
      hash.update(JSON.stringify([puzzle, solution]));
      expect(validPuzzle(puzzle)).toBe(true);
      expect(valid).toBe(true);
      expect(solution.length).toBeGreaterThanOrEqual(6);
      expect(solution.length).toBeLessThanOrEqual(18);
      expect(new Set(puzzle.clues.flat().filter(Boolean))).toEqual(
        new Set(['+', '-', '|']),
      );
    }
  expect(count).toBe(4096);
  expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  expect(elapsed / count).toBeLessThanOrEqual(2);
});

test('rejects invalid geometry and forbidden four-way joins', () => {
  const { puzzle, solution } = generate(1, 42);
  for (const bad of [
    null,
    [],
    solution.slice(1),
    [...solution, solution[0]],
    solution.map((box, i) => (i ? box : { ...box, w: 1 })),
    solution.map((box, i) => (i ? box : { ...box, reward: 1 })),
  ])
    expect(verify(puzzle, bad)).toBe(false);
  const cross = {
    level: 1,
    size: 6,
    clues: Array.from({ length: 6 }, () => Array(6).fill('')),
  };
  cross.clues[0][0] = '+';
  cross.clues[0][3] = '+';
  cross.clues[3][0] = '+';
  cross.clues[3][3] = '+';
  const quarters = [
    { r: 0, c: 0, h: 3, w: 3 },
    { r: 0, c: 3, h: 3, w: 3 },
    { r: 3, c: 0, h: 3, w: 3 },
    { r: 3, c: 3, h: 3, w: 3 },
  ];
  expect(analyze(cross, quarters.slice(1)).crosses).toEqual([]);
  expect(analyze(cross, quarters)).toMatchObject({
    covered: 36,
    conflicts: 0,
    crosses: [{ r: 3, c: 3 }],
  });
  expect(verify(cross, quarters)).toBe(false);
});

test('both tilings of the same clues are legal, even with different boundaries', () => {
  const clues = Array.from({ length: 6 }, () => Array(6).fill(''));
  clues[0][0] = clues[3][0] = '-';
  const puzzle = { level: 1, size: 6, clues };
  for (const split of [2, 3]) {
    expect(
      verify(puzzle, [
        { r: 0, c: 0, h: split, w: 6 },
        { r: split, c: 0, h: 6 - split, w: 6 },
      ]),
    ).toBe(true);
  }
  expect(
    analyze(puzzle, [
      { r: 0, c: 0, h: 4, w: 1 },
      { r: 0, c: 1, h: 4, w: 5 },
    ]).states,
  ).toEqual(['multiple', 'empty']);
  expect(analyze(puzzle, [{ r: 0, c: 0, h: 2, w: 2 }]).states).toEqual([
    'shape',
  ]);
});

test('puzzle dimensions, clues and seeds must be valid', () => {
  const { puzzle } = generate(1, 0);
  for (const level of [0, 4, '1', 1.5]) expect(generate(level, 0)).toBeNull();
  for (const seed of [-1, -0, 0.5, 2 ** 32, NaN])
    expect(generate(1, seed)).toBeNull();
  for (const invalid of [
    null,
    { ...puzzle, level: 2 },
    { ...puzzle, size: 8 },
    { ...puzzle, clues: puzzle.clues.slice(1) },
    { ...puzzle, clues: Array(6).fill(Array(6)) },
    { ...puzzle, clues: Array(6).fill(Array(6).fill('')) },
    { ...puzzle, clues: Array(6).fill(Array(6).fill('x')) },
  ])
    expect(validPuzzle(invalid)).toBe(false);
});

test('drafts restore only the exact board', () => {
  const { puzzle, solution } = generate(1, 0);
  const saved = {
    session_id: 9,
    board: JSON.stringify(puzzle.clues),
    rects: solution,
  };
  expect(initialDraft({ ...puzzle, session_id: 9 }, saved)).toEqual(solution);
  expect(initialDraft({ ...puzzle, session_id: 10 }, saved)).toEqual([]);
});

test('game center registers Tatamibari', () => {
  expect(GAME_ORDER.filter((key) => key === 'tatamibari')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('tatamibari')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).tatamibari).toMatchObject({
    name: 'games.tatamibari.name',
    description: 'games.tatamibari.description',
    scoreName: 'games.tatamibari.score',
    kind: 'skill',
    score: 'level',
  });
  expect(getGameLevelNames((key) => key).tatamibari).toEqual([
    'games.tatamibari.easy',
    'games.tatamibari.medium',
    'games.tatamibari.hard',
  ]);
  expect(GAME_ICONS.tatamibari).toBe(TatamibariIcon);
  expect(GAME_PAGES.tatamibari).toBeDefined();
});

const { puzzle, solution } = generate(1, 0);
const deal = { session_id: 15, ...puzzle };
const payload = { session_id: 15, level: 1, rects: solution };
const draft = {
  session_id: 15,
  board: JSON.stringify(puzzle.clues),
  rects: solution,
};
const receipt = {
  session_id: 15,
  score: 1,
  reward: 1,
  balance: 11,
  best_score: 1,
  free_daily_limit: 5,
  progress: { seconds_today: 25 },
  rule: { tiers: [{ score: 1, coins: 1 }] },
};

const i18n = i18next.createInstance();
i18n.init({
  lng: 'en',
  resources: { en: { translation: {} } },
  initImmediate: false,
});
let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function renderGame(props = {}, createNodeMock) {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TatamibariGame
          ready
          symbol='◈'
          onStart={async () => ({ data: deal })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock },
    );
  });
  const root = tree.root;
  const button = (name) =>
    root
      .findAllByType('button')
      .find((node) => node.children.includes('games.tatamibari.' + name));
  return {
    root,
    button,
    click: (name) => act(async () => button(name).props.onClick()),
    cell: (index) => root.findByProps({ 'data-cell': index }).props,
    key: (key) =>
      act(() =>
        root
          .findByProps({ tabIndex: 0 })
          .props.onKeyDown({ key, preventDefault() {} }),
      ),
    frames: () => root.findAllByProps({ className: 'tatamibari-rect' }),
  };
}

test('replacement needs confirmation and a mismatched level cannot open a board', async () => {
  const starts = [];
  const { root, click, button } = renderGame({
    onResume: async () => ({ data: deal, draft }),
    onStart: async (level) => {
      starts.push(level);
      return { data: deal };
    },
  });
  await click('hard');
  await click('start');
  expect(button('hard').props.disabled).toBe(true);
  await click('cancel');
  expect(starts).toEqual([]);
  await click('start');
  await click('confirm');
  expect(starts).toEqual([3]);
  expect(root.findByProps({ role: 'alert' }).children).toEqual([
    'games.tatamibari.invalid',
  ]);
  await click('resume');
  expect(button('finish')).toBeDefined();
});

test('keyboard selection, cancellation, overlap, undo and reset preserve the draft', async () => {
  const edits = [];
  const { click, cell, key, frames, root } = renderGame({
    onProgress: (session_id, progress) =>
      edits.push({ session_id, ...progress }),
  });
  await click('start');
  key(' ');
  key('End');
  expect(
    root.findByProps({ className: 'tatamibari-preview' }).props['data-state'],
  ).toBe('match');
  key('Escape');
  expect(frames()).toHaveLength(0);
  key('Enter');
  key('Home');
  key('Enter');
  expect(edits.at(-1)).toEqual({ ...draft, rects: [solution[0]] });
  expect(cell(4)['aria-label']).toContain('games.tatamibari.match');
  key('ArrowDown');
  key('Enter');
  key('ArrowUp');
  key('Enter');
  expect(
    root.findByProps({ className: 'tatamibari-readout' }).props['data-state'],
  ).toBe('overlap');
  expect(edits).toHaveLength(2);
  key('Delete');
  expect(frames()).toHaveLength(0);
  await click('undo');
  expect(frames()).toHaveLength(1);
  await click('redo');
  expect(frames()).toHaveLength(0);
  await click('undo');
  await click('reset');
  expect(edits.at(-1).rects).toEqual([]);
  await click('undo');
  expect(edits.at(-1).rects).toEqual([solution[0]]);
});

test('players can draw every rectangle including 1×1, then retry the frozen answer once', async () => {
  const requests = [];
  const { click, button, cell, root } = renderGame({
    onFinish: async (body) => {
      requests.push(body);
      return requests.length === 1 ? { network: true } : { data: receipt };
    },
  });
  await click('start');
  expect(button('finish')).toBeUndefined();
  for (const { r, c, h, w } of solution) {
    const first = r * puzzle.size + c;
    const last = first + (h - 1) * puzzle.size + w - 1;
    for (const index of [first, last])
      act(() => cell(index).onClick({ detail: 0 }));
  }
  expect(
    root.findByProps({ className: 'tatamibari-status' }).props['data-state'],
  ).toBe('good');
  const finish = button('finish').props.onClick;
  await act(async () => {
    await Promise.all([finish(), finish()]);
  });
  expect(requests).toEqual([payload]);
  expect(cell(0).disabled).toBe(true);
  expect(button('undo').props.disabled).toBe(true);
  await click('retry');
  expect(requests).toEqual([payload, payload]);
  expect(button('again')).toBeDefined();
  expect(button('finish')).toBeUndefined();
});

function browserHost() {
  const data = new Map();
  return Object.assign(new EventTarget(), {
    localStorage: {
      get length() {
        return data.size;
      },
      key: (i) => [...data.keys()][i],
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  });
}

const draftKey = 'tatamibari:v1:7';
const replayKey = 'game-replay:v1:7:tatamibari:15';

test('only canonical bounded drafts and complete unexpired replays belong to this account', () => {
  const host = browserHost();
  const read = (key, raw) => {
    host.localStorage.setItem(key, raw);
    return readTatamibariRecord(host, key, 7, 1000);
  };
  const saved = { ...draft, savedAt: 900 };
  expect(read(draftKey, JSON.stringify(saved)).value).toEqual(saved);
  expect(initialDraft(deal, { ...draft, board: '[]' })).toEqual([]);
  for (const change of [
    { h: 0 },
    { w: 0 },
    { w: 7 },
    { r: -1 },
    { c: 0.5 },
    { r: 1 },
    { extra: 1 },
  ]) {
    const rects = [{ ...solution[0], ...change }, ...solution.slice(1)];
    expect(initialDraft(deal, { ...draft, rects })).toEqual([]);
    expect(read(draftKey, JSON.stringify({ ...saved, rects })).invalid).toBe(
      true,
    );
  }
  const replay = {
    version: 1,
    game: 'tatamibari',
    userId: 7,
    sessionId: 15,
    startedAt: 800,
    savedAt: 900,
    expiresAt: 800 + REPLAY_TTL_MS,
    payload,
  };
  const raw = JSON.stringify(replay);
  expect(read(replayKey, raw).value).toEqual(replay);
  expect(
    readTatamibariRecord(host, replayKey, 7, replay.expiresAt).invalid,
  ).toBe(true);
  for (const invalid of [
    '{',
    ' ' + raw,
    raw.replace('"level":1', '"level":1,"level":1'),
    JSON.stringify({ ...replay, userId: 8 }),
    JSON.stringify({ ...replay, savedAt: 1001 }),
    JSON.stringify({
      ...replay,
      payload: { ...payload, rects: solution.slice(1) },
    }),
    JSON.stringify({ ...replay, payload: { ...payload, reward: 100 } }),
  ])
    expect(read(replayKey, invalid).invalid).toBe(true);
  for (const key of [draftKey, replayKey]) {
    expect(read(key, 'x'.repeat(PUZZLE_STORAGE_LIMIT + 1))).toEqual({
      invalid: true,
      raw: false,
    });
  }
});

async function mountSessions(host, actions) {
  const handlers = { getUserId: () => 7, ...actions };
  let sessions;
  function Player() {
    sessions = useTatamibariSessions(7, handlers, host);
    return null;
  }
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Player />
      </I18nextProvider>,
    );
  });
  return () => sessions;
}

test('a lost receipt survives reload and only a matching retry clears the draft and awards the win', async () => {
  const host = browserHost();
  const calls = [];
  const wins = [];
  const replies = [
    { network: true },
    { data: { ...receipt, session_id: 16 } },
    { data: receipt },
  ];
  const actions = {
    readState: async () => ({ data: { session: deal } }),
    finish: async (body) => {
      calls.push(body);
      return replies.shift();
    },
    onSettled: (result) => wins.push(result),
  };
  const first = await mountSessions(host, actions);
  expect(first().resumeId).toBe(15);
  await act(async () => {
    await first().open();
  });
  await act(async () => {
    first().saveDraft(15, draft);
  });
  await act(async () => {
    await first().submit(payload);
  });
  expect(calls).toEqual([payload]);
  expect(wins).toEqual([]);
  expect(
    createReplayStore(() => host.localStorage, 7, 'tatamibari').list().value[0]
      .payload,
  ).toEqual(payload);
  expect(
    createReplayStore(() => host.localStorage, 8, 'tatamibari').list().value,
  ).toEqual([]);
  act(() => tree.unmount());
  const second = await mountSessions(host, actions);
  expect(second().blocked).toBe(true);
  await act(async () => {
    await second().retry(second().pending[0]);
  });
  expect(wins).toEqual([]);
  expect(second().pending).toHaveLength(1);
  expect(host.localStorage.getItem(draftKey)).not.toBeNull();
  await act(async () => {
    await second().retry(second().pending[0]);
  });
  expect(calls).toEqual([payload, payload, payload]);
  expect(wins).toEqual([receipt]);
  expect(second().blocked).toBe(false);
  expect(host.localStorage.getItem(replayKey)).toBeNull();
  expect(host.localStorage.getItem(draftKey)).toBeNull();
});

test('a stale tab cannot overwrite another tab’s draft or settle its old puzzle', async () => {
  const host = browserHost();
  let session = deal;
  const calls = [];
  const current = await mountSessions(host, {
    readState: async () => ({ data: { session } }),
    finish: async (body) => {
      calls.push(body);
      return { data: receipt };
    },
  });
  await act(async () => {
    await current().open();
  });
  const stale = current();
  session = { ...deal, session_id: 16 };
  const replacement = JSON.stringify({
    ...draft,
    session_id: 16,
    rects: [],
    savedAt: Date.now(),
  });
  host.localStorage.setItem(draftKey, replacement);
  await act(async () => {
    host.dispatchEvent(Object.assign(new Event('storage'), { key: draftKey }));
  });
  expect(current().resumeId).toBe(16);
  await act(async () => {
    stale.saveDraft(15, draft);
    await stale.submit(payload);
  });
  expect(calls).toEqual([]);
  expect(host.localStorage.getItem(draftKey)).toBe(replacement);
  expect(host.localStorage.getItem(replayKey)).toBeNull();
});

test('exact coverage rejects overlap, gaps, doubled clues and every wrong aspect ratio', () => {
  const clues = Array.from({ length: 6 }, () => Array(6).fill(''));
  const board = { level: 1, size: 6, clues };
  clues[0][0] = clues[3][0] = '-';
  for (const [height, row] of [
    [3, 2],
    [2, 3],
    [4, 4],
  ]) {
    expect(
      verify(board, [
        { r: 0, c: 0, w: 6, h: height },
        { r: row, c: 0, w: 6, h: 6 - row },
      ]),
    ).toBe(false);
  }
  for (const shape of ['+', '-', '|']) {
    clues[0][0] = shape;
    clues[3][0] = clues[0][3] = '';
    expect(verify(board, [{ r: 0, c: 0, h: 6, w: 6 }])).toBe(shape === '+');
    clues[3][0] = '-';
    expect(
      verify(
        board,
        [0, 3].map((r) => ({ r, c: 0, w: 6, h: 3 })),
      ),
    ).toBe(shape === '-');
    clues[3][0] = '';
    clues[0][3] = '|';
    expect(
      verify(
        board,
        [0, 3].map((c) => ({ r: 0, c, w: 3, h: 6 })),
      ),
    ).toBe(shape === '|');
  }
  for (const r of [-0, -1, 0.5, 6, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    expect(verify(puzzle, [{ ...solution[0], r }, ...solution.slice(1)])).toBe(
      false,
    );
  }
});

function boardNode({ props }) {
  if (props.role !== 'grid') return null;
  return {
    getBoundingClientRect: () => ({
      left: 10,
      top: 20,
      width: 300,
      height: 300,
    }),
    querySelector: () => null,
  };
}

function pointer(i, pointerId = 1, dx = 0) {
  return {
    pointerId,
    isPrimary: pointerId === 1,
    button: 0,
    clientX: 35 + (i % 6) * 50 + dx,
    clientY: 45 + Math.floor(i / 6) * 50,
    currentTarget: { focus() {}, setPointerCapture() {} },
    preventDefault() {},
  };
}

test('one-cell drag, two taps, right click, capture loss and independent pointers', async () => {
  const { root, click, cell, frames } = renderGame({}, boardNode);
  await click('start');
  const grid = () => root.findByProps({ role: 'grid' }).props;
  const square = solution.find((b) => b.w === 1 && b.h === 1);
  const i = square.r * 6 + square.c;
  act(() => cell(0).onPointerDown(pointer(0, 2)));
  expect(root.findAllByProps({ className: 'tatamibari-preview' })).toHaveLength(
    0,
  );
  act(() => cell(i).onPointerDown(pointer(i)));
  act(() => {
    cell(1).onPointerDown(pointer(1, 2));
    grid().onPointerMove(pointer(4, 2));
    grid().onPointerUp(pointer(4, 2));
    grid().onPointerCancel(pointer(4, 2));
    grid().onLostPointerCapture(pointer(1, 2));
  });
  expect(frames()).toHaveLength(0);
  act(() => grid().onPointerMove(pointer(i, 1, 10)));
  act(() => grid().onPointerUp(pointer(i)));
  expect(frames()[0].props['data-state']).toBe('match');
  act(() =>
    cell(i).onContextMenu({
      ...pointer(i),
      nativeEvent: { pointerType: 'touch' },
    }),
  );
  expect(frames()).toHaveLength(1);
  act(() =>
    cell(i).onContextMenu({
      ...pointer(i),
      button: 2,
      nativeEvent: { pointerType: 'mouse', isPrimary: false },
    }),
  );
  expect(frames()).toHaveLength(0);
  for (let tap = 0; tap < 2; tap++) {
    act(() => cell(i).onPointerDown(pointer(i)));
    act(() => grid().onPointerUp(pointer(i)));
  }
  expect(frames()).toHaveLength(1);
  act(() => cell(0).onPointerDown(pointer(0)));
  act(() => grid().onLostPointerCapture(pointer(0)));
  act(() => grid().onPointerUp(pointer(5)));
  expect(frames()).toHaveLength(1);
  act(() => cell(0).onPointerDown(pointer(0)));
  act(() => grid().onPointerUp(pointer(5)));
  expect(frames()).toHaveLength(2);
  act(() => cell(4).onContextMenu(pointer(4)));
  expect(frames()).toHaveLength(1);
});

test('IME composition does not move, edit, delete or undo the selected rectangle', async () => {
  const { root, click, cell, key, frames } = renderGame();
  await click('start');
  key('Enter');
  key('Enter');
  const stage = root.findByProps({ className: 'tatamibari-stage' });
  for (const composing of [
    { isComposing: true },
    { keyCode: 229 },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    act(() => {
      for (const name of ['ArrowRight', 'Delete', 'Enter', ' '])
        cell(0).onKeyDown({ key: name, ...composing });
      stage.props.onKeyDown({ ctrlKey: true, key: 'z', ...composing });
    });
    expect(cell(0).tabIndex).toBe(0);
    expect(frames()).toHaveLength(1);
  }
  act(() =>
    stage.props.onKeyDown({ ctrlKey: true, key: 'z', preventDefault() {} }),
  );
  expect(frames()).toHaveLength(0);
  act(() =>
    stage.props.onKeyDown({
      metaKey: true,
      shiftKey: true,
      key: 'Z',
      preventDefault() {},
    }),
  );
  expect(frames()).toHaveLength(1);
});

test('the board marks bad clues and shows the exact four-way join during a drag and after release', async () => {
  const clues = Array.from({ length: 6 }, () => Array(6).fill(''));
  for (const r of [0, 3]) for (const c of [0, 3]) clues[r][c] = '+';
  const { root, click, cell, frames, button } = renderGame(
    {
      onStart: async () => ({ data: { ...deal, clues } }),
    },
    boardNode,
  );
  await click('start');
  const grid = () => root.findByProps({ role: 'grid' }).props;
  const drag = (from, to) => {
    act(() => cell(from).onPointerDown(pointer(from)));
    act(() => grid().onPointerUp(pointer(to)));
  };
  for (const [from, to, reason] of [
    [0, 1, 'shape'],
    [0, 3, 'multiple'],
    [1, 2, 'empty'],
  ]) {
    drag(from, to);
    expect(frames()[0].props['data-state']).toBe(reason);
    expect(cell(from)['aria-invalid']).toBe(true);
    await click('undo');
  }
  drag(0, 14);
  drag(3, 17);
  drag(18, 32);
  const crosses = () => root.findAllByProps({ className: 'tatamibari-cross' });
  expect(crosses()).toHaveLength(0);
  act(() => cell(21).onPointerDown(pointer(21)));
  act(() => grid().onPointerMove(pointer(35)));
  expect(crosses()[0].props.style).toEqual({
    gridColumn: '3 / span 2',
    gridRow: '3 / span 2',
  });
  expect(
    root.findByProps({ className: 'tatamibari-preview' }).props['data-state'],
  ).toBe('cross');
  act(() => grid().onPointerUp(pointer(35)));
  expect(crosses()).toHaveLength(1);
  expect(button('finish')).toBeUndefined();
  await click('undo');
  expect(crosses()).toHaveLength(0);
});

test('start and finish locks survive double clicks and discard late unmounted responses', async () => {
  const gate = Promise.withResolvers();
  let starts = 0;
  let moves = 0;
  const { button } = renderGame({
    onStart: () => {
      starts++;
      return gate.promise;
    },
    onProgress: () => moves++,
  });
  const begin = button('start').props.onClick;
  let waiting;
  act(() => {
    waiting = Promise.all([begin(), begin()]);
  });
  expect(starts).toBe(1);
  act(() => tree.unmount());
  gate.resolve({ data: deal });
  await waiting;
  expect(moves).toBe(0);

  const host = browserHost();
  const finishGate = Promise.withResolvers();
  const signals = [];
  const current = await mountSessions(host, {
    readState: async () => ({ data: { session: deal } }),
    finish: (_, signal) => {
      signals.push(signal);
      return finishGate.promise;
    },
    onSettled: () => moves++,
  });
  await act(async () => {
    await current().open();
  });
  await act(async () => {
    waiting = Promise.all([
      current().submit(payload),
      current().submit(payload),
    ]);
  });
  expect(signals).toHaveLength(1);
  act(() => tree.unmount());
  expect(signals[0].aborted).toBe(true);
  finishGate.resolve({ data: receipt });
  await waiting;
  expect(moves).toBe(0);
  expect(host.localStorage.getItem(replayKey)).not.toBeNull();
});

test('account snapshots reject malformed identities and throwing getters and follow same-tab and cross-tab changes', () => {
  const fail = () => {
    throw new Error('unreadable');
  };
  const revoked = Proxy.revocable({ id: 7 }, {});
  revoked.revoke();
  const broken = Object.defineProperty({}, 'id', { get: fail });
  for (const value of [
    null,
    '7',
    [],
    { id: '7' },
    { id: 0 },
    { id: 1.1 },
    { id: 2 ** 53 },
    Object.create({ id: 7 }),
    broken,
    new Proxy({ id: 7 }, { get: fail }),
    revoked.proxy,
  ])
    expect(accountId(value)).toBeNull();
  const host = browserHost();
  host.localStorage.setItem('user', '{"id":7}');
  let account;
  function Page({ state }) {
    account = useTatamibariAccount(state, host);
    return null;
  }
  act(() => {
    tree = create(<Page state={{ user: { id: 7 } }} />);
  });
  expect(account.userId).toBe(7);
  host.localStorage.setItem('user', '{"id":8}');
  act(() => {
    expect(account.getUserId()).toBeNull();
  });
  expect(account.userId).toBeNull();
  act(() => {
    tree.update(<Page state={{ user: { id: 8 } }} />);
  });
  expect(account.userId).toBe(8);
  host.localStorage.setItem('user', '{');
  act(() => {
    host.dispatchEvent(Object.assign(new Event('storage'), { key: 'user' }));
  });
  expect(account.userId).toBeNull();
  host.localStorage.setItem('user', '{"id":8}');
  act(() => {
    host.dispatchEvent(new Event('focus'));
  });
  expect(account.userId).toBe(8);
  for (const state of [
    { user: broken },
    new Proxy({ user: { id: 8 } }, { get: fail }),
  ]) {
    act(() => {
      tree.update(<Page state={state} />);
    });
    expect(account.userId).toBeNull();
  }
});

test('recheck the Axios user header at dispatch and ignore obsolete 401s and successes', async () => {
  let owner = 7;
  let header = 7;
  let sent = 0;
  let gate = Promise.withResolvers();
  let started = Promise.withResolvers();
  const api = axios.create({
    adapter: async (config) => {
      sent++;
      started.resolve(config);
      return gate.promise;
    },
  });
  api.interceptors.request.use((config) => {
    config.headers.set('New-API-User', header);
    return config;
  });
  const controller = new AbortController();
  const submit = () =>
    requestTatamibari(
      api,
      7,
      () => owner,
      controller.signal,
      (k) => k,
      '/finish',
      payload,
    );
  const pending = submit();
  owner = 8;
  expect((await pending).network).toBe(true);
  owner = 7;
  header = 8;
  expect((await submit()).network).toBe(true);
  expect(sent).toBe(0);
  header = 7;
  for (const status of [401, 200]) {
    const delayed = submit();
    const config = await started.promise;
    expect(config.skipErrorHandler).toBe(true);
    expect(config.headers.get('New-API-User')).toBe('7');
    expect(JSON.parse(config.data)).toEqual(payload);
    owner = 8;
    if (status === 401) gate.reject({ response: { status } });
    else gate.resolve({ data: { success: true, data: receipt } });
    const result = await delayed;
    expect(result.network).toBe(true);
    expect(result.data).toBeUndefined();
    expect(result.auth).toBeUndefined();
    owner = 7;
    gate = Promise.withResolvers();
    started = Promise.withResolvers();
  }
  const fresh = submit();
  await started.promise;
  gate.reject({ response: { status: 401 } });
  expect((await fresh).auth).toBe(true);
  controller.abort();
  expect((await submit()).network).toBe(true);
  expect(sent).toBe(3);
});

test('a queued storage write or delayed receipt cannot cross accounts', async () => {
  const host = browserHost();
  let owner = 7;
  let wins = 0;
  const gate = Promise.withResolvers();
  const current = await mountSessions(host, {
    getUserId: () => owner,
    readState: async () => ({ data: { session: deal } }),
    finish: () => gate.promise,
    onSettled: () => wins++,
  });
  await act(async () => {
    await current().open();
  });
  const lock = Promise.withResolvers();
  host.navigator = { locks: { request: (_, fn) => lock.promise.then(fn) } };
  act(() => {
    current().saveDraft(15, draft);
  });
  owner = 8;
  await act(async () => {
    lock.resolve();
  });
  expect(host.localStorage.getItem(draftKey)).toBeNull();
  owner = 7;
  await act(async () => {
    current().saveDraft(15, draft);
  });
  let waiting;
  await act(async () => {
    waiting = current().submit(payload);
  });
  const saved = host.localStorage.getItem(draftKey);
  const replay = host.localStorage.getItem(replayKey);
  expect(saved).not.toBeNull();
  expect(replay).not.toBeNull();
  owner = 8;
  await act(async () => {
    gate.resolve({ data: receipt });
    await waiting;
  });
  expect(wins).toBe(0);
  expect(host.localStorage.getItem(draftKey)).toBe(saved);
  expect(host.localStorage.getItem(replayKey)).toBe(replay);
});

test('the lobby and game reject duplicate, oversized and expired records consistently', () => {
  const host = browserHost();
  const storage = () => host.localStorage;
  const replay = {
    version: 1,
    userId: 7,
    game: 'tatamibari',
    sessionId: 15,
    startedAt: 100,
    expiresAt: 100 + REPLAY_TTL_MS,
    savedAt: 101,
    payload,
  };
  const good = JSON.stringify(replay);
  for (const malformed of [
    good.replace('"level":1', '"level":1,"level":1'),
    good.replace('"r":0', '"r":-0'),
    'x'.repeat(PUZZLE_STORAGE_LIMIT + 1),
  ]) {
    host.localStorage.setItem(replayKey, malformed);
    expect(readGameStorage(replayKey, storage).ok).toBe(false);
    expect(readTatamibariRecord(host, replayKey, 7, 200).invalid).toBe(true);
    expect(listUserPendingReplays(storage, 7, () => 200).value).toEqual([]);
  }
  host.localStorage.setItem(replayKey, good);
  expect(listUserPendingReplays(storage, 7, () => 200).value).toEqual([replay]);
  expect(
    listUserPendingReplays(storage, 7, () => replay.expiresAt).value,
  ).toEqual([]);
  const joined = [0, 3].flatMap((r) =>
    [0, 3].map((c) => ({ r, c, h: 3, w: 3 })),
  );
  host.localStorage.setItem(
    replayKey,
    JSON.stringify({ ...replay, payload: { ...payload, rects: joined } }),
  );
  expect(readTatamibariRecord(host, replayKey, 7, 200).invalid).toBe(true);
});

test('a broken draft degrades to a clean board and a failed write retains the pending answer in memory', async () => {
  const host = browserHost();
  host.localStorage.setItem(draftKey, '{');
  let count = 0;
  const wins = [];
  const current = await mountSessions(host, {
    readState: async () => ({ data: { session: deal } }),
    finish: async () => (++count === 1 ? { network: true } : { data: receipt }),
    onSettled: (data) => wins.push(data),
  });
  expect(current().warning).toBe(true);
  await act(async () => {
    const opened = await current().open();
    expect(initialDraft(opened.data, opened.draft)).toEqual([]);
  });
  host.localStorage.setItem = () => {
    throw new Error('quota');
  };
  await act(async () => {
    current().saveDraft(15, draft);
    await current().submit(payload);
    await current().leave();
  });
  expect(current().pending).toHaveLength(1);
  await act(async () => {
    await current().retry(current().pending[0]);
  });
  expect(current().blocked).toBe(false);
  expect(wins).toEqual([receipt]);
});

test('a replacement written without an event during settlement survives the obsolete response', async () => {
  const host = browserHost();
  const gate = Promise.withResolvers();
  const wins = [];
  const current = await mountSessions(host, {
    readState: async () => ({ data: { session: deal } }),
    finish: () => gate.promise,
    onSettled: (data) => wins.push(data),
  });
  await act(async () => {
    await current().open();
  });
  let waiting;
  await act(async () => {
    waiting = current().submit(payload);
  });
  const replay = JSON.parse(host.localStorage.getItem(replayKey));
  const newer = JSON.stringify({
    ...replay,
    payload: { ...payload, rects: solution.slice().reverse() },
  });
  host.localStorage.setItem(replayKey, newer);
  await act(async () => {
    gate.resolve({ data: receipt });
    await waiting;
  });
  expect(wins).toEqual([]);
  expect(host.localStorage.getItem(replayKey)).toBe(newer);
  expect(current().pending).toHaveLength(1);
});
