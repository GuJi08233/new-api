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
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import axios from 'axios';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/pentominous/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { setUserData } from '../../../helpers/data';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { PentominousIcon } from '../common/GameIcons';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import {
  LEVELS,
  analyze,
  answerWalls,
  generate,
  identify,
  initialMarks,
  parseDraft,
  restoreMarks,
  validInfo,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import {
  contextUserId,
  requestGame,
  storedUserId,
  useGameAccount,
} from './request';
import PentominousGame from './PentominousGame';

const t = (key) => key;
const { puzzle, solution } = golden.boards[0];
const session = { session_id: 18, ...puzzle };
const answer = { session_id: 18, ...solution };
const rewardView = {
  best_score: 1,
  balance: 3,
  free_daily_limit: 10,
  progress: {
    plays_today: 1,
    rewards_today: 0,
    ip_rewards_today: 0,
    earned_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    seconds_today: 25,
    pending_reward: 0,
  },
  rule: {
    daily_rewards: 1,
    tiers: [{ score: 2, coins: 1 }],
    min_seconds_per_coin: 180,
  },
};
const receipt = {
  ...rewardView,
  session_id: 18,
  score: 1,
  reward: 0,
  limited_by: '',
};

test('the puzzle menu, level labels, icon and lazy route agree', () => {
  expect(GAME_ORDER.filter((key) => key === 'pentominous')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('pentominous')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap(t).pentominous).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.pentominous.name',
  });
  expect(getGameLevelNames(t).pentominous).toEqual([
    'games.pentominous.easy',
    'games.pentominous.medium',
    'games.pentominous.hard',
  ]);
  expect(GAME_ICONS.pentominous).toBe(PentominousIcon);
  expect(GAME_PAGES.pentominous).toBeDefined();
});

test('generated boards and submitted walls match the Go fixtures at all three sizes', () => {
  expect(LEVELS.map(({ rows, cols }) => [rows, cols])).toEqual([
    [5, 5],
    [5, 6],
    [5, 7],
  ]);
  for (const { puzzle, solution, seed } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(analyze(puzzle, solution).areas).toEqual(Array(puzzle.cols).fill(5));
    expect(verify(puzzle, solution)).toBe(true);
  }
  expect(generate(0, 1)).toBeNull();
  expect(generate(4, 1)).toBeNull();
  expect(generate(1, 2 ** 32)).toBeNull();
});

for (const { level } of LEVELS) {
  test(
    'Go and JS agree across unsigned seed boundaries at level ' + level,
    () => {
      const hash = createHash('sha256');
      for (const base of golden.ranges) {
        for (let offset = 0; offset < 512; offset++) {
          const { puzzle, solution } = generate(level, base + offset);
          expect(verify(puzzle, solution), String(base + offset)).toBe(true);
          hash.update(JSON.stringify([puzzle, solution]));
        }
      }
      expect(hash.digest('hex')).toBe(golden.sha256[level - 1]);
    },
    30000,
  );
}

test('all 63 fixed orientations map to the 12 standard letters under reflections and rotations', () => {
  const examples = {
    F: [1, 5, 6, 7, 12],
    I: [0, 5, 10, 15, 20],
    L: [0, 1, 2, 3, 8],
    N: [1, 2, 3, 5, 6],
    P: [0, 1, 2, 6, 7],
    T: [0, 5, 6, 7, 10],
    U: [0, 1, 5, 10, 11],
    V: [0, 1, 2, 7, 12],
    W: [0, 1, 6, 7, 12],
    X: [1, 5, 6, 7, 11],
    Y: [0, 1, 2, 3, 7],
    Z: [0, 5, 6, 7, 12],
  };
  const seen = new Set();
  for (const [letter, cells] of Object.entries(examples)) {
    for (const transpose of [false, true]) {
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          const xs = cells.map(
            (i) => sx * (transpose ? Math.floor(i / 5) : i % 5),
          );
          const ys = cells.map(
            (i) => sy * (transpose ? i % 5 : Math.floor(i / 5)),
          );
          const shape = cells.map(
            (_, i) =>
              (ys[i] - Math.min(...ys)) * 7 + xs[i] - Math.min(...xs) + 1,
          );
          expect(identify(shape, 7)).toBe(letter);
          seen.add(shape.sort((a, b) => a - b).join());
        }
    }
  }
  expect(seen.size).toBe(63);
});

test('a single I clue accepts both partitions, a second clue distinguishes them, and an internal wall is illegal', () => {
  const clues = Array.from({ length: 5 }, () => Array(5).fill(''));
  clues[4][0] = 'I';
  const other = golden.boards[1].solution;
  const partial = { ...puzzle, clues };
  expect(other).not.toEqual(solution);
  expect(verify(partial, solution)).toBe(true);
  expect(verify(partial, other)).toBe(true);
  clues[0][2] = 'N';
  expect(verify(partial, solution)).toBe(true);
  expect(verify(partial, other)).toBe(false);
  expect(analyze(partial, other).wrong.size).toBe(1);
  const cut = structuredClone(solution);
  cut.hWalls[2][1] = 1;
  expect(analyze(partial, cut).redundant.has('hWalls-2-1')).toBe(true);
  expect(verify(partial, cut)).toBe(false);
});

test('same-shape neighbors may touch diagonally, never along a side', () => {
  // The P pieces at (3,3) and (4,4) are reflections and meet at a corner.
  const layout = ['LLYYYY', 'LPPUYU', 'LPPUUU', 'LPYPPP', 'YYYYPP'];
  const walls = initialMarks(LEVELS[1]);
  const clues = layout.map((line, r) =>
    Array.from(line, (letter, c) => {
      if (c < 5) walls.vWalls[r][c] = Number(line[c + 1] !== letter);
      if (r < 4) walls.hWalls[r][c] = Number(layout[r + 1][c] !== letter);
      return letter;
    }),
  );
  expect(verify({ ...LEVELS[1], clues }, walls)).toBe(true);
  const stripes = initialMarks(puzzle);
  stripes.hWalls.forEach((row) => row.fill(1));
  const board = {
    ...puzzle,
    clues: puzzle.clues.map((row) => row.map(() => 'I')),
  };
  expect(analyze(board, stripes).adjacent.size).toBe(5);
  expect(verify(board, stripes)).toBe(false);
  stripes.hWalls[0][1] = 0;
  expect(analyze(board, stripes).areas).toEqual([10, 5, 5, 5]);
  expect(verify(board, stripes)).toBe(false);
});

test('draft crosses are open edges, answers are binary, and saved notes are bound to the public clues', () => {
  const marks = { board: puzzle, ...structuredClone(solution) };
  marks.vWalls[0][0] = 2;
  const draft = { session_id: 18, marks };
  expect(parseDraft(draft)).toEqual(draft);
  const damaged = structuredClone(draft);
  damaged.marks.board.level = { toString: null };
  expect(parseDraft(damaged)).toBeNull();
  expect(restoreMarks(session, marks).vWalls[0][0]).toBe(2);
  expect(
    restoreMarks({ ...session, ...golden.boards[1].puzzle }, marks),
  ).toEqual(initialMarks(session));
  expect(verify(session, marks)).toBe(false);
  expect(answerWalls(marks)).toEqual(solution);
  expect(validReplay(answer)).toBe(true);
  expect(validReplay({ ...answer, solution })).toBe(false);
  expect(validReplay({ ...answer, ...initialMarks(puzzle) })).toBe(false);
  for (const invalid of [-0, -1, 3, 0.5, '1', null, true, undefined]) {
    marks.hWalls[0][0] = invalid;
    expect(parseDraft(draft)).toBeNull();
    expect(validReplay({ ...answer, hWalls: marks.hWalls })).toBe(false);
  }
  expect(verify(session, { ...solution, vWalls: Array(5) })).toBe(false);
  expect(verify(session, { ...solution, hWalls: solution.vWalls })).toBe(false);
});

test('the public session, level metadata and settlement receipt are validated before use', () => {
  const info = {
    ...rewardView,
    key: 'pentominous',
    kind: 'skill',
    enabled: true,
    symbol: '◈',
    game_day: '2026-12-29',
    server_time: 1,
    day_ends_at: 2,
    play_turnstile: { required: false, site_key: '' },
    levels: LEVELS,
  };
  expect(validInfo(info)).toBe(true);
  expect(validInfo({ ...info, levels: LEVELS.slice().reverse() })).toBe(false);
  expect(validInfo({ ...info, rule: { ...info.rule, tiers: [] } })).toBe(false);
  expect(validState({ session })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  for (const patch of [
    { solution },
    { seed: 0 },
    { session_id: 0 },
    { session_id: 2 ** 53 },
    { level: '1' },
    { rows: 6 },
    { cols: 4 },
    { clues: puzzle.clues.map((row) => row.map(() => '')) },
    { clues: puzzle.clues.map((row) => row.map(() => 'O')) },
  ])
    expect(validSession({ ...session, ...patch })).toBe(false);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { session_id: 19 },
    { score: 2 },
    { best_score: 0 },
    { reward: -1 },
    { balance: Infinity },
    { limited_by: 'unknown' },
    { progress: {} },
    { solution },
  ])
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
});

function mountGame(props, createNodeMock) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    initImmediate: false,
  });
  let tree;
  const saved = [];
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <PentominousGame
          ready
          symbol='◈'
          onStart={async () => ({ data: session })}
          onProgress={(id, marks) => saved.push({ id, marks })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock },
    );
  });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find((node) => node.children.includes('games.pentominous.' + key));
  const board = () => tree.root.findByProps({ role: 'application' }).props;
  return {
    button,
    board,
    description: () =>
      tree.root
        .findByProps({ id: board()['aria-describedby'] })
        .findAllByType('span')
        .map((node) => node.children.join(''))
        .join(' '),
    saved,
    click: async (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    key: (key, extra = {}) =>
      act(() => board().onKeyDown({ key, preventDefault() {}, ...extra })),
    latest: () => saved.at(-1).marks,
    unmount: () => act(() => tree.unmount()),
  };
}

test('entering the puzzle focuses the board and announces shared edges from both cells', async () => {
  let focused = false;
  const game = mountGame({}, (element) =>
    element.props.role === 'application'
      ? {
          focus: () => {
            focused = true;
          },
        }
      : null,
  );
  try {
    await game.click('start');
    expect(focused).toBe(true);
    game.key('2');
    game.key('ArrowRight', { shiftKey: true });
    expect(game.description()).toContain('右 games.pentominous.cross');
    game.key('ArrowRight');
    expect(game.description()).toContain('左 games.pentominous.cross');
    game.key('1');
    game.key('ArrowLeft', { shiftKey: true });
    expect(game.description()).toContain('左 games.pentominous.wall');
    game.key('0');
    game.key('ArrowLeft', { shiftKey: true });
    expect(game.description()).toContain('左 空白');
  } finally {
    game.unmount();
  }
});

test('keyboard edits ignore IME and repeats, remove notes on submit and allow a different legal solution', async () => {
  const clues = puzzle.clues.map((row) => row.map(() => ''));
  clues[4][0] = 'I';
  const board = { ...puzzle, clues };
  const alternate = structuredClone(golden.boards[1].solution);
  const marks = { board, ...structuredClone(alternate) };
  marks.vWalls[0][0] = 2;
  marks.hWalls[0][1] = 0;
  let payload;
  const game = mountGame({
    onResume: async () => ({ data: { ...session, clues }, marks }),
    onFinish: async (body) => {
      payload = body;
      return { data: receipt };
    },
  });
  try {
    await game.click('resume');
    expect(game.button('finish')).toBeUndefined();
    game.key('ArrowRight');
    for (const modifier of [
      { repeat: true },
      { nativeEvent: { isComposing: true } },
      { keyCode: 229 },
      { ctrlKey: true },
    ])
      game.key('ArrowDown', { shiftKey: true, ...modifier });
    expect(game.latest()).toEqual(marks);
    game.key('ArrowDown', { shiftKey: true });
    expect(game.latest().hWalls[0][1]).toBe(1);
    await game.click('reset');
    expect(game.latest()).toEqual({ board, ...initialMarks(board) });
    await game.click('undo');
    expect(game.button('finish')).toBeDefined();
    await game.click('redo');
    expect(game.button('finish')).toBeUndefined();
    await game.click('undo');
    await game.click('finish');
    expect(payload).toEqual({ session_id: 18, ...alternate });
    expect(game.button('again')).toBeDefined();
  } finally {
    game.unmount();
  }
});

test('a captured stroke fills skipped walls, ignores a second touch, and undo removes one whole stroke', async () => {
  const game = mountGame();
  let width = 500;
  const captures = new Set();
  const node = {
    focus() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height: 500 }),
    setPointerCapture: (id) => captures.add(id),
    releasePointerCapture: (id) => captures.delete(id),
  };
  const fire = (name, x, y, extra = {}) =>
    act(() =>
      game.board()[name]({
        currentTarget: node,
        clientX: x,
        clientY: y,
        button: 0,
        buttons: 1,
        pointerId: 7,
        preventDefault() {},
        ...extra,
      }),
    );
  try {
    await game.click('start');
    fire('onPointerDown', 50, 100);
    expect(captures.has(7)).toBe(true);
    fire('onPointerMove', 450, 200, { pointerId: 8 });
    fire('onPointerUp', 540, 100);
    expect(game.latest().hWalls[0]).toEqual([1, 1, 1, 1, 1]);
    expect(game.latest().hWalls[1]).toEqual([0, 0, 0, 0, 0]);
    expect(captures.size).toBe(0);
    await game.click('undo');
    expect(game.latest()).toEqual({ board: puzzle, ...initialMarks(puzzle) });
    fire('onPointerDown', 100, 50);
    width = 450;
    fire('onPointerMove', 90, 450);
    expect(captures.size).toBe(0);
    expect(game.latest().vWalls.map((row) => row[0])).toEqual([1, 0, 0, 0, 0]);
    fire('onPointerDown', 180, 50);
    fire('onPointerCancel', 180, 50);
    fire('onPointerUp', 180, 450);
    expect(captures.size).toBe(0);
    expect(game.latest().vWalls.map((row) => row[1])).toEqual([1, 0, 0, 0, 0]);
  } finally {
    game.unmount();
  }
});

test('late contextmenu after right drag, undo or lost capture cannot toggle a note or add a move', async () => {
  const game = mountGame();
  let suppressed = 0;
  const event = {
    currentTarget: {
      focus() {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 500,
        height: 500,
      }),
    },
    button: 2,
    buttons: 2,
    pointerId: 3,
    clientX: 200,
    clientY: 50,
    preventDefault() {},
  };
  const menu = () =>
    act(() =>
      game.board().onContextMenu({
        ...event,
        preventDefault() {
          suppressed++;
        },
      }),
    );
  try {
    await game.click('start');
    act(() => game.board().onPointerDown(event));
    act(() => game.board().onPointerUp({ ...event, clientY: 350 }));
    const writes = game.saved.length;
    menu();
    expect(game.latest().vWalls.map((row) => row[1])).toEqual([2, 2, 2, 2, 0]);
    expect(game.saved).toHaveLength(writes);
    await game.click('undo');
    menu();
    expect(game.latest().vWalls[0][1]).toBe(0);
    act(() => game.board().onPointerDown(event));
    act(() => game.board().onLostPointerCapture(event));
    menu();
    expect(game.latest().vWalls[0][1]).toBe(2);
    expect(suppressed).toBe(3);
  } finally {
    game.unmount();
  }
});

test('replacing a round needs confirmation, duplicate starts and callbacks after unmount are ignored', async () => {
  let resolve,
    starts = 0;
  const game = mountGame({
    onResume: async () => ({ data: session }),
    onStart: () => {
      starts++;
      return new Promise((done) => {
        resolve = done;
      });
    },
  });
  await game.click('start');
  expect(starts).toBe(0);
  await game.click('cancel');
  await game.click('start');
  const confirm = game.button('confirm').props.onClick;
  let first;
  act(() => {
    first = confirm();
    confirm();
  });
  expect(starts).toBe(1);
  game.unmount();
  resolve({ data: session });
  await first;
  expect(game.saved).toHaveLength(0);
});

test('only a matching receipt unlocks an uncertain submission and each retry preserves the original answer', async () => {
  const attempts = [];
  let respond;
  const game = mountGame({
    onResume: async () => ({
      data: session,
      marks: { board: puzzle, ...solution },
    }),
    onFinish: (body, options) => {
      attempts.push({ body, ...options });
      if (attempts.length === 1)
        return new Promise((resolve) => {
          respond = resolve;
        });
      if (attempts.length === 2)
        return { data: { ...receipt, session_id: 99 } };
      return { data: receipt };
    },
  });
  try {
    await game.click('resume');
    const finish = game.button('finish').props.onClick;
    await act(async () => {
      const first = finish();
      await finish();
      expect(attempts).toHaveLength(1);
      respond({ network: true, error: 'timeout' });
      await first;
    });
    for (let i = 0; i < 2; i++) {
      expect(game.board()['aria-disabled']).toBe(true);
      game.key('ArrowDown', { shiftKey: true });
      await game.click('retry');
    }
    expect(attempts).toEqual(
      [false, true, true].map((retry) => ({ body: answer, retry })),
    );
    expect(game.button('again')).toBeDefined();
  } finally {
    game.unmount();
  }
});

function accountFixture(locks) {
  const disk = new Map([['user', '{"id":31}']]);
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i] ?? null,
    getItem: (key) => disk.get(key) ?? null,
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
  const original = {};
  for (const [key, value] of Object.entries({
    window: new EventTarget(),
    document: new EventTarget(),
    localStorage: storage,
  })) {
    original[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  let tree, account, draft;
  function Panel({ getUserId }) {
    draft = usePuzzleStorage(31, 'pentominous', parseDraft, validReplay, {
      getUserId,
      locks,
    });
    return null;
  }
  function Page({ userId = 31 }) {
    account = useGameAccount(userId);
    return account.owner === 31 ? (
      <Panel key={account.epoch} getUserId={account.getUserId} />
    ) : null;
  }
  act(() => {
    tree = create(<Page />);
  });
  return {
    disk,
    get account() {
      return account;
    },
    get draft() {
      return draft;
    },
    context: (userId) => act(() => tree.update(<Page userId={userId} />)),
    close() {
      act(() => tree.unmount());
      for (const [key, descriptor] of Object.entries(original)) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
    },
  };
}

test('A → B → A retires queued writes even when the two changes are batched or only the storage event saw B', async () => {
  const queue = [];
  const page = accountFixture({
    request: (_, fn) =>
      new Promise((resolve) => queue.push(() => resolve(fn()))),
  });
  try {
    const stale = page.account.getUserId;
    const old = page.draft;
    const marks = { board: puzzle, ...solution };
    act(() => {
      old.open(18);
      old.save(18, marks);
    });
    const pending = old.beginReplay(answer, false);
    expect(queue).toHaveLength(2);
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(stale()).toBeNull();
    expect(page.account.getUserId()).toBe(31);
    act(() => {
      for (const run of queue) run();
    });
    expect(await pending).toBeNull();
    expect([...page.disk.keys()]).toEqual(['user']);
    const second = page.account.getUserId;
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'user',
          newValue: '{"id":32}',
        }),
      );
    });
    expect(second()).toBeNull();
    const third = page.account.getUserId;
    page.context(32);
    expect(page.account.owner).toBeNull();
    page.context(31);
    expect(third()).toBeNull();
    expect(page.account.getUserId()).toBe(31);
  } finally {
    page.close();
  }
});

test('reopening after an offline submission keeps both the draft notes and the binary replay until settlement', () => {
  const page = accountFixture();
  try {
    const marks = { board: puzzle, ...structuredClone(solution) };
    const note = marks.hWalls[0].indexOf(0);
    marks.hWalls[0][note] = 2;
    act(() => {
      page.draft.open(18);
      page.draft.save(18, marks);
      page.draft.beginReplay(answer, false);
    });
    page.context(null);
    page.context(31);
    expect(page.draft.pending.map((r) => r.payload)).toEqual([answer]);
    expect(page.draft.open(18)).toEqual(marks);
    act(() => page.draft.leave());
    const finish = page.draft.beginReplay(answer, true);
    act(() => {
      expect(finish({ clearDraft: true })).toBe(true);
      page.draft.refresh();
    });
    expect(page.draft.pending).toEqual([]);
    expect(page.draft.open(18)).toBeNull();
  } finally {
    page.close();
  }
});

test('a stale receipt cannot delete a replacement replay, or a draft from a later login with the same ID', () => {
  const page = accountFixture();
  try {
    const key = 'pentominous:v1:31';
    const replay = 'game-replay:v1:31:pentominous:18';
    const marks = { board: puzzle, ...solution };
    let resolve;
    act(() => {
      page.draft.open(18);
      page.draft.save(18, marks);
      resolve = page.draft.beginReplay(answer, false);
    });
    const saved = page.disk.get(key);
    expect(JSON.parse(saved)).toEqual({ session_id: 18, marks });
    const record = JSON.parse(page.disk.get(replay));
    expect(record.payload).toEqual(answer);
    const changed = JSON.stringify({
      ...record,
      payload: { ...answer, ...golden.boards[1].solution },
    });
    page.disk.set(replay, changed);
    act(() => {
      expect(resolve({ clearDraft: true })).toBe(false);
    });
    expect(page.disk.get(replay)).toBe(changed);
    expect(page.disk.get(key)).toBe(saved);
    act(() => setUserData({ id: 31 }));
    const active = page.draft;
    const recovered = active.beginReplay(JSON.parse(changed).payload, true);
    expect(typeof recovered).toBe('function');
    act(() => {
      setUserData({ id: 32 });
      setUserData({ id: 31 });
    });
    expect(recovered({ clearDraft: true })).toBeFalsy();
    expect(page.disk.get(replay)).toBe(changed);
    expect(page.disk.get(key)).toBe(saved);
  } finally {
    page.close();
  }
});

test('a mismatched user header in an Axios interceptor retires the login before dispatch, even after storage returns to A', async () => {
  const page = accountFixture();
  try {
    const getUserId = page.account.getUserId;
    let sends = 0;
    const api = axios.create({
      adapter: async () => {
        sends++;
        return { data: { success: true, data: receipt } };
      },
    });
    api.interceptors.request.use((config) => {
      page.disk.set('user', '{"id":32}');
      config.headers.set('New-API-User', storedUserId());
      page.disk.set('user', '{"id":31}');
      return config;
    });
    await act(async () => {
      const response = await requestGame(api, 31, t, '/submit', {
        body: answer,
        getUserId,
      });
      expect(response).toEqual({
        network: true,
        error: 'games.pentominous.changed',
      });
    });
    expect(sends).toBe(0);
    expect(getUserId()).toBeNull();
    expect(page.account.getUserId()).toBe(31);
  } finally {
    page.close();
  }
});

test('a security verification retry rechecks ownership and a late 401 cannot log out the next user', async () => {
  const page = accountFixture();
  try {
    for (const status of [403, 401]) {
      const getUserId = page.account.getUserId;
      let sends = 0,
        globalErrors = 0;
      const api = axios.create({
        adapter: async (config) => {
          sends++;
          expect(config.headers.get('New-API-User')).toBe('31');
          expect(config.skipErrorHandler).toBe(true);
          expect(config.disableDuplicate).toBe(true);
          expect(JSON.parse(config.data)).toEqual(answer);
          setUserData({ id: 32 });
          setUserData({ id: 31 });
          throw { config, response: { status } };
        },
      });
      api.interceptors.response.use(undefined, (error) => {
        if (status === 403 && !error.config?._securityRetried)
          return api.request({ ...error.config, _securityRetried: true });
        if (!error.config?.skipErrorHandler) globalErrors++;
        throw error;
      });
      await act(async () => {
        const result = await requestGame(api, 31, t, '/finish', {
          body: answer,
          getUserId,
        });
        expect(result).toEqual({
          network: true,
          error: 'games.pentominous.changed',
        });
      });
      expect(sends).toBe(1);
      expect(globalErrors).toBe(0);
      expect(getUserId()).toBeNull();
      expect(page.account.getUserId()).toBe(31);
    }
  } finally {
    page.close();
  }
});

test('malformed owners cannot start requests and only definite refusals allow changing an answer', async () => {
  expect(contextUserId([{ user: { id: '31' } }])).toBeNull();
  expect(
    contextUserId([
      {
        user: {
          get id() {
            throw Error();
          },
        },
      },
    ]),
  ).toBeNull();
  expect(storedUserId({ getItem: () => '{"id":32,"id":31}' })).toBeNull();
  let requests = 0;
  const api = {
    request: async () => {
      requests++;
      return { data: { success: true, data: session } };
    },
  };
  const options = { getUserId: () => 31 };
  for (const getUserId of [
    () => 32,
    () => null,
    () => {
      throw Error();
    },
  ])
    expect(
      (await requestGame(api, 31, t, '/start', { getUserId })).network,
    ).toBe(true);
  expect(requests).toBe(0);
  expect(await requestGame(api, 31, t, '/state', options)).toEqual({
    data: session,
  });
  for (const [status, flag] of [
    [401, 'auth'],
    [429, 'limited'],
    [403, 'network'],
    [404, 'network'],
    [408, 'network'],
    [503, 'network'],
  ]) {
    const client = {
      request: async () => {
        throw { response: { status, data: { message: 'retry' } } };
      },
    };
    expect((await requestGame(client, 31, t, '/submit', options))[flag]).toBe(
      true,
    );
  }
  for (const data of [
    null,
    { success: false, message: ' ' },
    { success: false, message: 'ambiguous', data: receipt },
    { success: 1 },
  ]) {
    const client = { request: async () => ({ data }) };
    expect((await requestGame(client, 31, t, '/submit', options)).network).toBe(
      true,
    );
  }
  const refusal = {
    request: async () => ({ data: { success: false, message: 'too early' } }),
  };
  expect(await requestGame(refusal, 31, t, '/submit', options)).toEqual({
    error: 'too early',
  });
});
