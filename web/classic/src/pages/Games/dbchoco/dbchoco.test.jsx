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

import { afterEach, beforeAll, expect, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import axios from 'axios';
import vectors from '../../../../../../pkg/dbchoco/testdata/golden.json';
import { GAME_ORDER, GAME_SECTIONS } from '../../../constants/game.constants';
import { USER_DATA_EVENT } from '../../../helpers/data';
import { gameContextUserId } from '../common/gameStorage';
import { usePuzzleStorage } from '../common/usePuzzleStorage';
import { requestGame, useGameAccount } from './request';
import DbchocoGame from './DbchocoGame';
import Board from './Board';
import {
  analyze,
  blankWalls,
  generate,
  validPuzzle,
  validSession,
  validWalls,
  verify,
  parseDraft,
  restoreWalls,
  validReplay,
  validReceipt,
} from './engine';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en: { translation: {} } },
    keySeparator: false,
  });
});
const { puzzle, solution } = vectors.boards[0];
const session = { ...puzzle, session_id: 9 };
const payload = { session_id: 9, level: 1, rows: 4, cols: 4, ...solution };
const marks = { puzzle: session, ...solution };
const receipt = {
  session_id: 9,
  score: 1,
  best_score: 1,
  balance: 2,
  reward: 0,
  limited_by: '',
  free_daily_limit: 2,
  rule: {
    min_seconds_per_coin: 180,
    daily_rewards: 1,
    tiers: [{ score: 2, coins: 1 }],
  },
  progress: {
    plays_today: 1,
    rewards_today: 0,
    ip_rewards_today: 0,
    seconds_today: 10,
    earned_today: 0,
    free_earned_today: 0,
    ip_free_earned_today: 0,
    pending_reward: 0,
  },
};
const t = (k) => k;

test('Go golden boards match the JS generator and independent verifier at every difficulty', () => {
  for (const level of [1, 2, 3]) {
    const layouts = new Set();
    for (const b of vectors.boards.filter((b) => b.puzzle.level === level)) {
      const generated = generate(level, b.seed);
      expect(generated).toEqual({ puzzle: b.puzzle, walls: b.solution });
      expect(verify(b.puzzle, b.solution)).toBe(true);
      expect(verify(b.puzzle, blankWalls(b.puzzle.rows, b.puzzle.cols))).toBe(
        false,
      );
      expect(
        new Set(b.puzzle.clues.flat().filter(Boolean)).size,
      ).toBeGreaterThanOrEqual(2);
      layouts.add(JSON.stringify(b.solution));
    }
    expect(layouts.size).toBeGreaterThan(1);
  }
  expect(generate('1', 0)).toBeNull();
  expect(GAME_ORDER.filter((k) => k === 'dbchoco')).toHaveLength(1);
  expect(JSON.stringify(GAME_SECTIONS).match(/"dbchoco"/g)).toHaveLength(1);
});

test('reflected L halves, conflicting numbers, total area and interior walls', () => {
  const board = {
    ...puzzle,
    colors: [
      [0, 0, 1, 1],
      [0, 0, 1, 1],
      [0, 0, 1, 1],
      [0, 1, 0, 1],
    ],
    clues: [
      [4, 0, 0, 4],
      [0, 2, 0, 0],
      [0, 0, 0, 0],
      [1, 0, 0, 1],
    ],
  };
  const walls = {
    hWalls: [
      [0, 1, 1, 0],
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ],
    vWalls: [
      [0, 0, 0],
      [1, 0, 1],
      [1, 0, 1],
      [0, 1, 0],
    ],
  };
  expect(verify(board, walls)).toBe(true);
  board.clues[0][0] = 8;
  expect(analyze(board, walls).regions[0].valid).toBe(false);
  board.clues[0][3] = 8;
  expect(analyze(board, walls).violations).toEqual(['clue']);
  board.clues[0][0] = board.clues[0][3] = 4;
  walls.vWalls[1][1] = 1;
  expect(analyze(board, walls).violations).toEqual(['wall']);
});

test('connectivity and congruence are independent, two partitions of one board are both legal', () => {
  const board = {
    ...puzzle,
    colors: [
      [0, 0, 0, 0],
      [0, 0, 0, 1],
      [1, 0, 1, 1],
      [1, 1, 1, 1],
    ],
    clues: Array.from({ length: 4 }, () => [0, 0, 0, 0]),
  };
  expect(analyze(board, blankWalls(4, 4)).violations).toEqual(['shape']);
  board.colors = [
    [0, 1, 0, 1],
    [1, 0, 1, 0],
    [0, 1, 0, 1],
    [1, 0, 1, 0],
  ];
  expect(analyze(board, blankWalls(4, 4)).violations).toEqual(['connected']);
  expect(
    verify(board, {
      hWalls: Array(3).fill([1, 1, 1, 1]),
      vWalls: Array(4).fill([0, 1, 0]),
    }),
  ).toBe(true);
  expect(
    verify(board, {
      hWalls: [
        [0, 0, 0, 0],
        [1, 1, 1, 1],
        [0, 0, 0, 0],
      ],
      vWalls: Array(4).fill([1, 1, 1]),
    }),
  ).toBe(true);
});

test('strict drafts, binary edges, public boards and receipts bound to the active round', () => {
  expect(validSession({ ...session, solution })).toBe(false);
  expect(validPuzzle({ ...puzzle, clues: Array(4) })).toBe(false);
  expect(
    validWalls(puzzle, { ...solution, vWalls: Array(4).fill(Array(3)) }),
  ).toBe(false);
  for (const cell of [-0, -1, 2, null, '1', 1.5]) {
    const bad = structuredClone(payload);
    bad.hWalls[0][0] = cell;
    expect(validReplay(bad)).toBe(false);
  }
  expect(parseDraft({ session_id: 9, marks })).toBeTruthy();
  expect(parseDraft({ session_id: 8, marks })).toBeNull();
  expect(restoreWalls(session, marks)).toEqual(solution);
  expect(
    restoreWalls({ ...vectors.boards[1].puzzle, session_id: 9 }, marks),
  ).toEqual(blankWalls(4, 4));
  expect(validReplay({ ...payload, detail: {} })).toBe(false);
  expect(validReceipt(receipt, payload)).toBe(true);
  for (const bad of [
    { session_id: 10 },
    { score: 2 },
    { balance: -1 },
    { progress: {} },
    { reward: NaN },
    { detail: 'private' },
  ]) {
    expect(validReceipt({ ...receipt, ...bad }, payload)).toBe(false);
  }
});

const globals = new Map();
let mounted;
function install(name, descriptor) {
  if (!globals.has(name))
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, {
    configurable: true,
    ...descriptor,
  });
}
afterEach(() => {
  if (mounted) act(() => mounted.unmount());
  mounted = null;
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  globals.clear();
});
function browser() {
  const disk = new Map([['user', '{"id":7}']]);
  const storage = {
    get length() {
      return disk.size;
    },
    key: (i) => [...disk.keys()][i],
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => disk.set(k, v),
    removeItem: (k) => disk.delete(k),
  };
  const events = new EventTarget();
  install('window', { value: events });
  install('localStorage', { value: storage });
  return { disk, storage, events };
}
function render(element) {
  act(() => {
    mounted = create(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>);
  });
  return mounted.root;
}

test('same-tab batched A → B → A retires queued locks and late responses permanently', async () => {
  const { disk, events } = browser();
  let account, draft, grant;
  const locks = {
    request: (_, commit) =>
      new Promise((resolve) => {
        grant = () => resolve(commit());
      }),
  };
  function Probe() {
    account = useGameAccount(7);
    draft = usePuzzleStorage(7, 'dbchoco', parseDraft, validReplay, {
      getUserId: account.getUserId,
      locks,
    });
    return null;
  }
  render(<Probe />);
  const old = account;
  draft.open(9);
  draft.save(9, marks);
  let finish;
  const late = requestGame(
    {
      request: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
    7,
    t,
    '/state',
    { getUserId: old.getUserId },
  );
  await act(async () => {
    disk.set('user', '{"id":8}');
    events.dispatchEvent(new Event(USER_DATA_EVENT));
    disk.set('user', '{"id":7}');
    events.dispatchEvent(new Event(USER_DATA_EVENT));
    grant();
    finish({ data: { success: true, data: session } });
  });
  expect(await late).toEqual({ error: 'games.dbchoco.changed', network: true });
  expect(old.getUserId()).toBeNull();
  expect(account.getUserId()).toBe(7);
  expect(disk.has('dbchoco:v1:7')).toBe(false);
});

test('an Axios-only foreign header invalidates the login even after storage returns to A', async () => {
  browser();
  let account,
    sends = 0;
  function Probe() {
    account = useGameAccount(7);
    return null;
  }
  render(<Probe />);
  const old = account;
  const api = axios.create({
    adapter: async () => {
      sends++;
      return { data: { success: true, data: session } };
    },
  });
  api.interceptors.request.use((config) => {
    config.headers.set('New-API-User', '8');
    return config;
  });
  await act(async () => {
    const result = await requestGame(api, 7, t, '/start', {
      body: { level: 1 },
      getUserId: old.getUserId,
    });
    expect(result.network).toBe(true);
  });
  expect(sends).toBe(0);
  expect(old.getUserId()).toBeNull();
  expect(account.getUserId()).toBe(7);
});

test('throwing account and header getters fail closed on first observation', async () => {
  const deny = () => {
    throw Error('denied');
  };
  expect(
    gameContextUserId([
      {
        user: {
          get id() {
            return deny();
          },
        },
      },
    ]),
  ).toBeNull();
  expect(
    gameContextUserId({
      get 0() {
        return deny();
      },
    }),
  ).toBeNull();
  const blocked = await requestGame(
    {
      request: () => {
        throw Error('sent');
      },
    },
    7,
    t,
    '/start',
    { getUserId: deny },
  );
  expect(blocked.error).toBe('games.dbchoco.changed');
  let retired = false;
  const api = {
    request: async (config) => {
      const check = config.transformRequest.at(-1);
      expect(() =>
        check(null, {
          get get() {
            return deny();
          },
        }),
      ).toThrow();
      expect(() => check(null, { get: () => '7' })).toThrow();
      return { data: { success: true, data: session } };
    },
  };
  const result = await requestGame(api, 7, t, '/submit', {
    getUserId: (mismatch) => {
      if (mismatch) retired = true;
      return 7;
    },
  });
  expect(retired).toBe(true);
  expect(result.data).toBeUndefined();
});

test('denied Web Locks and quota failures preserve memory retry and remove only the submitted draft', async () => {
  const { disk, storage } = browser();
  install('navigator', {
    value: {
      get locks() {
        throw Error('restricted');
      },
    },
  });
  let draft;
  function Probe() {
    draft = usePuzzleStorage(7, 'dbchoco', parseDraft, validReplay);
    return null;
  }
  render(<Probe />);
  act(() => {
    draft.open(9);
    draft.save(9, marks);
  });
  const key = 'dbchoco:v1:7';
  expect(JSON.parse(disk.get(key))).toEqual({ session_id: 9, marks });
  expect(draft.warning).toBe(true);
  storage.setItem = () => {
    throw Error('quota');
  };
  await act(async () => {
    draft.save(9, { puzzle: session, ...blankWalls(4, 4) });
    expect(await draft.beginReplay(payload, false)).toBeFunction();
    draft.leave();
  });
  expect(draft.pending[0].payload).toEqual(payload);
  await act(async () => {
    const resolve = await draft.beginReplay(payload, true);
    expect(await resolve({ clearDraft: true })).toBe(true);
    draft.refresh();
  });
  expect(disk.has(key)).toBe(false);
  expect(draft.pending).toHaveLength(0);
  expect(disk.get('user')).toBe('{"id":7}');
});

test('drag capture loss, second pointer release and delayed context menu do not duplicate edits', () => {
  const { events } = browser();
  const changes = [];
  const root = render(
    <Board
      puzzle={session}
      walls={blankWalls(4, 4)}
      analysis={analyze(session, blankWalls(4, 4))}
      locked={false}
      onToggle={(...args) => changes.push(args.slice(0, 3))}
    />,
  );
  const board = root.findByProps({ role: 'grid' });
  const hit = root.findAllByProps({ className: 'dbchoco-hit' })[0];
  const down = {
    pointerId: 1,
    button: 2,
    currentTarget: {
      setPointerCapture() {
        throw Error('lost');
      },
    },
    preventDefault() {},
  };
  const move = {
    pointerId: 1,
    buttons: 2,
    clientX: 150,
    clientY: 100,
    currentTarget: {
      getBoundingClientRect: () => ({
        width: 400,
        height: 400,
        top: 0,
        left: 0,
      }),
    },
  };
  act(() => {
    hit.props.onPointerDown(down);
    hit.props.onPointerDown({ ...down, pointerId: 2, isPrimary: false });
    board.props.onPointerUp({ pointerId: 2 });
    board.props.onPointerMove(move);
    board.props.onPointerMove({ ...move, clientX: 50 });
    events.dispatchEvent(
      Object.assign(new Event('pointerup'), { pointerId: 1 }),
    );
    board.props.onPointerMove({ ...move, clientX: 250 });
    board.props.onContextMenu(down);
  });
  expect(changes).toEqual([
    ['h', 0, 0],
    ['h', 0, 1],
  ]);
  act(() => {
    hit.props.onPointerDown({ ...down, pointerId: 3 });
    board.props.onPointerCancel({ pointerId: 3 });
  });
  expect(changes).toHaveLength(3);
});

test('start, edit history, submission and unmount guard synchronous reentry', async () => {
  browser();
  let starts = 0,
    submits = 0,
    leaves = 0,
    complete;
  const saves = [];
  const root = render(
    <DbchocoGame
      ready
      onStart={async () => {
        starts++;
        return { data: session, walls: solution };
      }}
      onSaveDraft={(_, v) => saves.push(v)}
      onFinish={() => {
        submits++;
        return new Promise((resolve) => {
          complete = resolve;
        });
      }}
      onLeave={() => {
        leaves++;
      }}
    />,
  );
  const button = (text) =>
    root.findAllByType('button').find((b) => b.children.includes(text));
  await act(async () => {
    const click = button('开始游戏').props.onClick;
    click();
    click();
  });
  expect(starts).toBe(1);
  act(() => button('重置').props.onClick());
  act(() => button('撤销').props.onClick());
  act(() => button('games.dbchoco.redo').props.onClick());
  act(() => button('撤销').props.onClick());
  expect(saves.map((v) => v.hWalls)).toEqual([
    blankWalls(4, 4).hWalls,
    solution.hWalls,
    blankWalls(4, 4).hWalls,
    solution.hWalls,
  ]);
  act(() => {
    const click = button('提交').props.onClick;
    click();
    click();
  });
  expect(submits).toBe(1);
  act(() => mounted.unmount());
  mounted = null;
  await act(async () => complete({ data: receipt }));
  expect(leaves).toBe(0);
});
