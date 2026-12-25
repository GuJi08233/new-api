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
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import {
  editDraft,
  initialDraft,
  emptyMarks,
  readShakashakaRecord,
  validMarks,
} from './draft';
import { useShakashakaSessions } from './useShakashakaSessions';
import ShakashakaGame from './ShakashakaGame';
import { REPLAY_TTL_MS, listUserPendingReplays } from '../common/gameStorage';
import { expect, test } from 'bun:test';
import vectors from '../../../../../../pkg/shakashaka/testdata/golden.json';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { ShakashakaIcon } from '../common/GameIcons';
import { generate, validPuzzle, verify } from './engine';

for (const { puzzle, solution, seed } of vectors.boards) {
  test(`Go and JS agree on level ${puzzle.level}, seed ${seed}`, () => {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(validPuzzle(puzzle)).toBe(true);
    expect(verify(puzzle, solution)).toBe(true);
  });
}

test('generator rejects invalid inputs and verifier rejects malformed boards', () => {
  expect(generate(0, 1)).toBeNull();
  expect(generate(1, -1)).toBeNull();
  expect(generate(1, 2 ** 32)).toBeNull();
  const { puzzle, solution } = vectors.boards[0];
  expect(validPuzzle({ ...puzzle, walls: puzzle.walls.slice(1) })).toBe(false);
  expect(verify(puzzle, solution.slice(1))).toBe(false);
  const bad = solution.map((row) => row.slice());
  bad[0][0] = 0;
  expect(verify(puzzle, bad)).toBe(false);
});

test('game registry exposes the Shakashaka page and icon', () => {
  expect(GAME_ORDER.filter((key) => key === 'shakashaka')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((group) => group.games.includes('shakashaka')).map(
      (group) => group.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameLevelNames((key) => key).shakashaka).toHaveLength(3);
  expect(getGameMetaMap((key) => key).shakashaka.kind).toBe('skill');
  expect(GAME_PAGES.shakashaka).toBeDefined();
  expect(GAME_ICONS.shakashaka).toBe(ShakashakaIcon);
});

test.each([1, 2, 3])(
  'level %i matches the complete Go puzzle and answer stream for 2048 seeds',
  (level) => {
    const hash = createHash('sha256');
    for (let i = 0; i < 2048; i++) {
      const seed = Math.imul(i, 0x9e3779b1) >>> 0;
      const { puzzle, solution } = generate(level, seed);
      expect(verify(puzzle, solution), String(seed)).toBe(true);
      hash.update(JSON.stringify([puzzle, solution]));
    }
    expect(hash.digest('hex')).toBe(vectors.sha256[level - 1]);
  },
);

function geometry(rows) {
  const marks = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 6 }, (_, c) => {
      const digit = rows[r]?.[c];
      return digit && digit !== '#' ? Number(digit) : -1;
    }),
  );
  const walls = marks.flat().map((value) => (value === -1 ? -1 : -2));
  walls[35] = 0;
  return { puzzle: { level: 1, size: 6, walls }, marks };
}

test('independent solutions, shared corners, broken diagonals, concavities and wall clues', () => {
  const { puzzle, marks } = geometry(['12', '43']);
  const empty = emptyMarks(puzzle);
  expect(verify(puzzle, marks)).toBe(true);
  expect(verify(puzzle, empty)).toBe(true);
  for (const rows of [
    ['00', '0#'],
    ['12', '4#'],
    ['12', '42'],
    ['000', '010', '000'],
    ['1212', '4343'],
    ['000', '0#0', '000'],
  ]) {
    const b = geometry(rows);
    expect(validPuzzle(b.puzzle)).toBe(true);
    expect(verify(b.puzzle, b.marks)).toBe(false);
  }
  puzzle.walls[2] = 1;
  expect(verify(puzzle, marks)).toBe(true);
  expect(verify(puzzle, empty)).toBe(false);
  marks[0][2] = 1;
  expect(verify(puzzle, marks)).toBe(false);
});

const { puzzle, solution } = vectors.boards[0];
const session = { session_id: 15, ...puzzle };
const payload = {
  session_id: 15,
  level: puzzle.level,
  size: puzzle.size,
  marks: solution,
};
const draft = {
  session_id: 15,
  board: puzzle.walls.join(','),
  size: puzzle.size,
  marks: solution,
};
const receipt = {
  session_id: 15,
  score: 1,
  reward: 0,
  balance: 10,
  progress: { seconds_today: 180 },
  best_score: 1,
  free_daily_limit: 10,
  rule: { tiers: [{ score: 2, coins: 1 }] },
};
const draftKey = 'shakashaka:v1:7';
const replayKey = 'game-replay:v1:7:shakashaka:15';

test('malformed or sparse client data never becomes a playable board', () => {
  expect(generate('1', 0)).toBeNull();
  expect(generate(1, -0)).toBeNull();
  for (const value of [
    null,
    undefined,
    false,
    0.5,
    '1',
    -0,
    NaN,
    Infinity,
    5,
  ]) {
    expect(validPuzzle({ ...puzzle, walls: puzzle.walls.with(0, value) })).toBe(
      false,
    );
    const broken = solution.with(0, solution[0].with(1, value));
    expect(validMarks(puzzle, broken)).toBe(false);
    expect(verify(puzzle, broken)).toBe(false);
  }
  expect(validPuzzle({ ...puzzle, walls: Array(36) })).toBe(false);
  expect(validPuzzle({ ...puzzle, walls: Array(36).fill(-2) })).toBe(false);
  expect(verify(puzzle, Array(6))).toBe(false);
  expect(validMarks(puzzle, Array(6))).toBe(false);
  expect(initialDraft(session, { ...draft, session_id: 16 })).toEqual(
    emptyMarks(puzzle),
  );
  expect(initialDraft(session, { ...draft, board: 'other' })).toEqual(
    emptyMarks(puzzle),
  );
});

test('reset is undoable, a new edit discards redo and walls remain immutable', () => {
  const initial = { marks: emptyMarks(puzzle), history: [] };
  expect(editDraft(initial, { type: 'set', row: 0, col: 0, value: 1 })).toBe(
    initial,
  );
  const first = editDraft(initial, { type: 'set', row: 0, col: 1 });
  const cleared = editDraft(first, { type: 'reset', puzzle });
  expect(cleared.marks).toEqual(initial.marks);
  const undo = editDraft(cleared, { type: 'undo' });
  expect(undo.marks).toEqual(first.marks);
  expect(editDraft(undo, { type: 'redo' }).marks).toEqual(initial.marks);
  const next = editDraft(undo, { type: 'set', row: 0, col: 1 });
  expect(editDraft(next, { type: 'redo' })).toBe(next);
});

function browserStore() {
  const entries = new Map();
  const host = new EventTarget();
  host.localStorage = {
    get length() {
      return entries.size;
    },
    key: (i) => [...entries.keys()][i],
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
  host.notify = (key) =>
    host.dispatchEvent(Object.assign(new Event('storage'), { key }));
  return host;
}

test('recovery binds puzzle, owner, key, matrix, timestamps and bounded storage', () => {
  const host = browserStore();
  const disk = host.localStorage;
  const now = Date.now();
  const replay = {
    version: 1,
    game: 'shakashaka',
    userId: 7,
    sessionId: 15,
    payload: { ...payload, walls: puzzle.walls },
    savedAt: now,
    startedAt: now - 1,
    expiresAt: now - 1 + REPLAY_TTL_MS,
  };
  disk.setItem(draftKey, JSON.stringify(draft));
  expect(readShakashakaRecord(host, draftKey, 7).value).toEqual(draft);
  disk.setItem(replayKey, JSON.stringify(replay));
  expect(readShakashakaRecord(host, replayKey, 7).value).toEqual(replay);
  expect(
    readShakashakaRecord(host, replayKey, 7, replay.expiresAt).invalid,
  ).toBe(true);
  expect(listUserPendingReplays(() => disk, 7).value).toEqual([replay]);
  for (const bad of [
    { ...replay, userId: 8 },
    { ...replay, sessionId: 16 },
    { ...replay, startedAt: now + 1 },
    { ...replay, savedAt: now + 1 },
    { ...replay, payload: { ...replay.payload, extra: true } },
    { ...replay, payload: { ...replay.payload, marks: emptyMarks(session) } },
  ]) {
    disk.setItem(replayKey, JSON.stringify(bad));
    expect(readShakashakaRecord(host, replayKey, 7, now).invalid).toBe(true);
  }
  for (const key of [draftKey, replayKey]) {
    for (const raw of [
      '{',
      'null',
      ' '.repeat(9000) + JSON.stringify(key === draftKey ? draft : replay),
    ]) {
      disk.setItem(key, raw);
      expect(readShakashakaRecord(host, key, 7).invalid).toBe(true);
    }
  }
  expect(listUserPendingReplays(() => disk, 7).value).toEqual([]);
});

async function mountGame(host, overrides = {}, showBoard = false) {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  const settled = [];
  const submitted = [];
  const requests = {
    readState: async () => ({ data: { session } }),
    start: async () => ({ data: session }),
    finish: async (body) => {
      submitted.push(body);
      return { data: receipt };
    },
    onSettled: (data) => settled.push(data),
    ...overrides,
  };
  let latest, tree;
  function Panel({ id }) {
    latest = useShakashakaSessions(id, requests, host);
    if (!showBoard) return null;
    return (
      <ShakashakaGame
        key={latest.revision}
        ready={!latest.blocked}
        onResume={latest.resumeId ? latest.open : null}
        onStart={latest.open}
        onFinish={latest.submit}
        onLeave={latest.leave}
        onProgress={latest.saveDraft}
      />
    );
  }
  const view = (id) => (
    <I18nextProvider i18n={i18n}>
      <Panel id={id} />
    </I18nextProvider>
  );
  await act(async () => {
    tree = create(view(7));
  });
  return {
    get hook() {
      return latest;
    },
    settled,
    submitted,
    button: (key) =>
      tree.root
        .findAllByType('button')
        .find((b) => b.children.includes('games.shakashaka.' + key)),
    cells: () =>
      tree.root
        .findAllByType('button')
        .filter((b) => b.props.className?.includes('shakashaka-cell')),
    tool: (key) =>
      tree.root.findByProps({ 'aria-label': 'games.shakashaka.' + key }),
    switchUser: async (id) =>
      act(async () => {
        tree.update(view(id));
      }),
    unmount: () => act(() => tree.unmount()),
  };
}

test('actual board cycles, applies tools, clears on right click, moves focus, undoes, redoes and restores a draft', async () => {
  const host = browserStore();
  const game = await mountGame(host, {}, true);
  try {
    await act(async () => game.button('start').props.onClick());
    expect(game.button('confirm')).toBeDefined();
    act(() => game.button('cancel').props.onClick());
    await act(async () => game.button('resume').props.onClick());
    const mark = () =>
      JSON.parse(host.localStorage.getItem(draftKey)).marks[0][1];
    for (const value of [1, 2, 3, 4, 0]) {
      act(() => game.cells()[1].props.onClick());
      expect(mark()).toBe(value);
    }
    act(() => game.tool('se').props.onClick());
    act(() => game.cells()[1].props.onClick());
    expect(mark()).toBe(3);
    act(() => game.cells()[1].props.onContextMenu({ preventDefault() {} }));
    expect(mark()).toBe(0);
    act(() => game.button('undo').props.onClick());
    expect(mark()).toBe(3);
    act(() => game.button('redo').props.onClick());
    expect(mark()).toBe(0);
    const press = (index, key) =>
      act(() =>
        game.cells()[index].props.onKeyDown({ key, preventDefault() {} }),
      );
    press(1, 'ArrowRight');
    expect(game.cells()[2].props.tabIndex).toBe(0);
    press(2, 'ArrowLeft');
    press(1, 'ArrowDown');
    expect(game.cells()[7].props.tabIndex).toBe(0);
    press(7, 'ArrowUp');
    expect(game.cells()[1].props.tabIndex).toBe(0);
    press(1, '4');
    expect(mark()).toBe(4);
    act(() => game.button('reset').props.onClick());
    expect(mark()).toBe(0);
    act(() => game.button('undo').props.onClick());
    await act(async () => game.button('leave').props.onClick());
    await act(async () => game.button('resume').props.onClick());
    expect(mark()).toBe(4);
  } finally {
    game.unmount();
  }
});

test('a double click submits once and an unmounted board cannot consume the reply', async () => {
  const host = browserStore();
  host.localStorage.setItem(draftKey, JSON.stringify(draft));
  let calls = 0;
  const deferred = Promise.withResolvers();
  const game = await mountGame(
    host,
    {
      finish: (body) => {
        expect(body).toEqual(payload);
        calls++;
        return deferred.promise;
      },
    },
    true,
  );
  await act(async () => game.button('resume').props.onClick());
  const click = game.button('finish').props.onClick;
  let request;
  await act(async () => {
    request = click();
    await click();
  });
  expect(calls).toBe(1);
  expect(game.button('reset').props.disabled).toBe(true);
  game.unmount();
  deferred.resolve({ data: receipt });
  await request;
  expect(game.settled).toEqual([]);
  expect(host.localStorage.getItem(replayKey)).not.toBeNull();
  const retry = await mountGame(host);
  await act(async () => retry.hook.retry(retry.hook.pending[0]));
  expect(retry.submitted).toEqual([payload]);
  expect(retry.settled).toEqual([receipt]);
  expect(host.localStorage.length).toBe(0);
  retry.unmount();
});

test('corrupt drafts degrade to server resume, stale writes cannot overwrite another tab', async () => {
  for (const raw of ['{', ' '.repeat(10000)]) {
    const host = browserStore();
    host.localStorage.setItem(draftKey, raw);
    const game = await mountGame(host);
    expect(game.hook.warning).toBe(true);
    let result;
    await act(async () => {
      result = await game.hook.open();
    });
    expect(initialDraft(session, result.draft)).toEqual(emptyMarks(puzzle));
    const old = game.hook;
    act(() => host.notify('shakashaka:v1:9'));
    expect(game.hook.revision).toBe(old.revision);
    const next = JSON.stringify({ ...draft, session_id: 16 });
    host.localStorage.setItem(draftKey, next);
    await act(async () => old.saveDraft(15, { marks: solution }));
    expect(host.localStorage.getItem(draftKey)).toBe(next);
    expect(game.hook.revision).toBeGreaterThan(old.revision);
    await act(async () => {
      await old.submit(payload);
    });
    expect(game.submitted).toEqual([]);
    game.unmount();
  }
});

test('storage events retire live handlers and cross-account replies leave both drafts intact', async () => {
  const host = browserStore();
  const deferred = Promise.withResolvers();
  const game = await mountGame(host, { finish: () => deferred.promise });
  await act(async () => {
    await game.hook.open();
  });
  const old = game.hook;
  host.localStorage.setItem(draftKey, JSON.stringify(draft));
  await act(async () => {
    host.notify(draftKey);
  });
  expect(game.hook.revision).toBeGreaterThan(old.revision);
  await act(async () => {
    await game.hook.open();
  });
  let request;
  await act(async () => {
    request = game.hook.submit(payload);
  });
  host.localStorage.setItem('shakashaka:v1:8', 'other');
  await game.switchUser(8);
  deferred.resolve({ data: receipt });
  await act(async () => {
    await request;
  });
  expect(game.settled).toEqual([]);
  expect(game.hook.pending).toEqual([]);
  expect(host.localStorage.getItem(draftKey)).toBe(JSON.stringify(draft));
  expect(host.localStorage.getItem('shakashaka:v1:8')).toBe('other');
  expect(host.localStorage.getItem(replayKey)).not.toBeNull();
  game.unmount();
});

test('storage failure keeps a retry in memory and a bad receipt cannot discard it', async () => {
  const host = browserStore();
  host.localStorage.setItem = () => {
    throw new Error('quota');
  };
  let calls = 0;
  const game = await mountGame(host, {
    finish: async () =>
      ++calls === 1
        ? { data: { ...receipt, session_id: 99 } }
        : { data: receipt },
  });
  await act(async () => {
    await game.hook.open();
  });
  await act(async () => {
    await game.hook.submit(payload);
  });
  expect(game.hook.warning).toBe(true);
  expect(game.settled).toEqual([]);
  await act(async () => game.hook.leave());
  expect(game.hook.pending).toHaveLength(1);
  await act(async () => game.hook.retry(game.hook.pending[0]));
  expect(game.hook.pending).toEqual([]);
  expect(game.settled).toEqual([receipt]);
  game.unmount();
});

test.each([
  [1, 2936949051, 0, 4],
  [2, 535203442, 6, 0],
  [3, 643110687, 0, 0],
])(
  'level %i accepts a second valid solution on the generated clues',
  (level, seed, r, c) => {
    const { puzzle, solution } = generate(level, seed);
    const alternate = solution.map((row) => row.slice());
    alternate[r].splice(c, 2, 1, 2);
    alternate[r + 1].splice(c, 2, 4, 3);
    expect(alternate).not.toEqual(solution);
    expect(verify(puzzle, alternate)).toBe(true);
  },
);

test('a newer draft written while finishing survives a late reply before the storage event', async () => {
  const host = browserStore();
  const response = Promise.withResolvers();
  const game = await mountGame(host, { finish: () => response.promise });
  await act(async () => {
    await game.hook.open();
  });
  await act(async () => game.hook.saveDraft(15, { marks: solution }));
  let pending;
  await act(async () => {
    pending = game.hook.submit(payload);
  });
  const replacement = JSON.stringify({ ...draft, session_id: 16 });
  host.localStorage.setItem(draftKey, replacement);
  response.resolve({ data: receipt });
  await act(async () => {
    await pending;
  });
  expect(host.localStorage.getItem(draftKey)).toBe(replacement);
  expect(game.settled).toEqual([]);
  expect(game.hook.pending).toHaveLength(1);
  game.unmount();
});

test('a queued storage lock cannot write after unmount', async () => {
  const host = browserStore();
  const gate = Promise.withResolvers();
  host.navigator = { locks: { request: (_, fn) => gate.promise.then(fn) } };
  const game = await mountGame(host);
  await act(async () => {
    await game.hook.open();
  });
  act(() => game.hook.saveDraft(15, { marks: solution }));
  game.unmount();
  gate.resolve();
  await gate.promise;
  expect(host.localStorage.length).toBe(0);
});
