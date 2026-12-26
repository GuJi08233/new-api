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
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/undead/testdata/golden.json';
import { setUserData } from '../../../helpers/data';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { UndeadIcon } from '../common/GameIcons';
import {
  createReplayStore,
  gameContextUserId,
  listUserPendingReplays,
  readGameStorage,
  REPLAY_TTL_MS,
} from '../common/gameStorage';
import {
  analyze,
  initialMarks,
  traceRay,
  generate,
  parseDraft,
  validInfo,
  validReceipt,
  validReplay,
  validSession,
  validState,
  verify,
} from './engine';
import UndeadGame from './UndeadGame';
import {
  accountId,
  ownsAccount,
  storedUserId,
  subscribeAccount,
  useUndeadRequest,
} from './account';
import { usePuzzleStorage } from '../common/usePuzzleStorage';

const easy = generate(1, 0);
const session = { session_id: 17, ...easy.puzzle };
const answer = { session_id: 17, grid: easy.solution };
const receipt = {
  session_id: 17,
  score: 1,
  best_score: 1,
  reward: 0,
  balance: 3,
  limited_by: '',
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

test('Undead is a lazy skill puzzle in the catalog with a dedicated icon', () => {
  expect(GAME_PAGES.undead).toBeDefined();
  expect(GAME_ICONS.undead).toBe(UndeadIcon);
  expect(GAME_ORDER.filter((key) => key === 'undead')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((section) => section.games.includes('undead')).map(
      (section) => section.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap((key) => key).undead).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'games.undead.name',
  });
});

test('corrupt context and storage cannot select an account or throw during render', () => {
  const fail = () => {
    throw new Error('unreadable account');
  };
  const revoked = Proxy.revocable({ id: 31 }, {});
  revoked.revoke();
  for (const user of [
    undefined,
    null,
    31,
    {},
    { id: '31' },
    { id: 0 },
    { id: -1 },
    { id: 3.1 },
    { id: Number.MAX_SAFE_INTEGER + 1 },
    { id: { valueOf: fail } },
    Object.create({ id: 31 }),
    Object.assign([], { id: 31 }),
    Object.defineProperty({}, 'id', { get: fail }),
    Object.defineProperty({}, 'id', { get: () => 31 }),
    new Proxy({ id: 31 }, { get: fail }),
    new Proxy({ id: 31 }, { get: () => 32 }),
    new Proxy({ id: 31 }, { getOwnPropertyDescriptor: fail }),
    revoked.proxy,
  ]) {
    expect(accountId(user)).toBeNull();
    expect(gameContextUserId([{ user }])).toBeNull();
  }
  expect(gameContextUserId([new Proxy({}, { get: fail })])).toBeNull();
  expect(gameContextUserId(revoked.proxy)).toBeNull();
  expect(gameContextUserId([{ user: Object.freeze({ id: 31 }) }])).toBe(31);
  expect(storedUserId({ getItem: fail })).toBeNull();
  expect(storedUserId({ getItem: () => '{"id":31}' })).toBe(31);
});

test('same-tab account changes retire the board on input and preserve the original pending result', async () => {
  const previous = ['window', 'localStorage'].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]);
  const events = new EventTarget();
  const h = storageFixture(undefined, undefined, () => storedUserId());
  let tree;
  function Page() {
    const owner = React.useSyncExternalStore(subscribeAccount, storedUserId);
    return owner === 31 ? (
      <UndeadGame
        ready
        onResume={async () => ({ data: session, marks: easy.solution })}
      />
    ) : null;
  }
  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: events,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: h.storage,
    });
    const original = '{"id":31}';
    h.disk.set('user', original);
    h.hook().open(17);
    const resolve = h.hook().beginReplay(answer);
    const key = 'game-replay:v1:31:undead:17';
    const saved = h.disk.get(key);
    expect(saved).toBeDefined();
    const i18n = i18next.createInstance();
    i18n.init({ lng: 'en', initImmediate: false, resources: {} });
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <Page />
        </I18nextProvider>,
      );
    });
    for (const type of [
      'login',
      'pointerdown',
      'keydown',
      'click',
      'contextmenu',
      'focus',
      'pageshow',
    ]) {
      const resume = tree.root
        .findAllByType('button')
        .find((b) => b.children.includes('games.undead.resume'));
      await act(async () => {
        await resume.props.onClick();
      });
      expect(
        tree.root.findAllByProps({ className: 'undead-cell' }),
      ).toHaveLength(16);
      act(() => {
        if (type === 'login') {
          setUserData({ id: 32 });
          return;
        }
        h.disk.set('user', type === 'click' ? '{' : '{"id":32}');
        events.dispatchEvent(new Event(type));
      });
      expect(tree.toJSON()).toBeNull();
      expect(await resolve({ clearDraft: true })).toBeFalsy();
      expect(h.disk.get(key)).toBe(saved);
      expect(h.disk.has('game-replay:v1:32:undead:17')).toBe(false);
      h.disk.set('user', original);
      act(() => {
        events.dispatchEvent(
          Object.assign(new Event('storage'), { key: 'user' }),
        );
      });
    }
    h.disk.delete('user');
    act(() => {
      expect(ownsAccount(null)).toBe(false);
    });
    expect(tree.toJSON()).toBeNull();
  } finally {
    act(() => tree?.unmount());
    h.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('requests stay with the original account through dispatch, late 401s and unmount', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let raw, request, tree;
  const user = '{"id":31}';
  const i18n = i18next.createInstance();
  i18n.init({ lng: 'en', initImmediate: false, resources: {} });
  const api = axios.create();
  let sent = 0;
  let loggedOut = 0;
  const logout = () => loggedOut++;
  api.interceptors.request.use((config) => {
    config.headers['New-API-User'] = storedUserId();
    return config;
  });
  function Client() {
    request = useUndeadRequest(31, api, logout);
    const owner = React.useSyncExternalStore(subscribeAccount, storedUserId);
    return <span>{owner ?? 'invalid'}</span>;
  }
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => raw },
    });
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <Client />
        </I18nextProvider>,
      );
    });
    api.defaults.adapter = async (config) => {
      sent++;
      return { data: { success: true, data: config.data } };
    };
    for (raw of [
      null,
      '{',
      '[]',
      '{"id":{}}',
      '{"id":[31]}',
      '{"id":"31"}',
      '{"id":0}',
      '{"id":32,"id":31}',
      '{"id":31.0000000000000001}',
      '{"id":9007199254740992}',
    ]) {
      expect(storedUserId()).toBeNull();
      expect((await request('/state')).network).toBe(true);
    }
    raw = user;
    const switched = request('/start', { level: 1 });
    raw = '{"id":32}';
    expect((await switched).network).toBe(true);
    expect(tree.toJSON().children).toEqual(['32']);
    expect(sent).toBe(0);
    raw = user;
    expect((await request('/start', { level: 1 })).data).toBe('{"level":1}');
    expect(sent).toBe(1);

    // Only a definite refusal can retire the local copy of a submission.
    for (const [status, message, expected] of [
      [429, 'busy', { limited: true }],
      [503, 'retry', { network: true }],
      [408, undefined, { network: true }],
      [408, 'timed out', { network: true }],
      [403, 'disabled', { network: false, error: 'disabled' }],
    ]) {
      api.defaults.adapter = async (config) => {
        throw { config, response: { status, data: { message } } };
      };
      expect(await request('/finish', answer)).toMatchObject(expected);
    }
    api.defaults.adapter = async () => ({ data: { success: 'yes' } });
    expect((await request('/submit', answer)).network).toBe(true);

    for (const scenario of ['current', 'switch', 'corrupt', 'unmount']) {
      const started = Promise.withResolvers();
      const response = Promise.withResolvers();
      api.defaults.adapter = (config) => {
        started.resolve(config);
        return response.promise;
      };
      raw = user;
      const result =
        scenario === 'switch' ? request('/state') : request('/submit', answer);
      const config = await started.promise;
      expect(config.skipErrorHandler).toBe(true);
      if (scenario === 'switch') raw = '{"id":32}';
      if (scenario === 'corrupt') raw = '{"id":{}}';
      if (scenario === 'unmount') {
        act(() => tree.unmount());
        expect(config.signal.aborted).toBe(true);
      }
      response.reject({ config, response: { status: 401 } });
      const failure = await result;
      if (scenario === 'current') expect(failure.auth).toBe(true);
      else expect(failure.network).toBe(true);
      if (scenario === 'corrupt')
        expect(tree.toJSON().children).toEqual(['invalid']);
      expect(loggedOut).toBe(1);
    }
  } finally {
    act(() => tree?.unmount());
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('all boundary seeds and 2048 complete boards per level agree with Go', () => {
  for (const { seed, puzzle, solution } of golden.boards) {
    expect(generate(puzzle.level, seed)).toEqual({ puzzle, solution });
    expect(new Set(solution.flat()).size).toBe(5);
    expect(verify(puzzle, solution)).toBe(true);
    expect(validReplay({ session_id: 17, grid: solution })).toBe(true);
  }
  for (const [i, size] of [4, 5, 6].entries()) {
    const hash = createHash('sha256');
    let elapsed = 0;
    for (let j = 0; j < 2048; j++) {
      const seed = Math.imul(j, 0x9e3779b9) >>> 0;
      const started = performance.now();
      const { puzzle, solution } = generate(i + 1, seed);
      elapsed += performance.now() - started;
      const mirrors = solution.flat().filter((v) => v < 0).length;
      expect(mirrors * 100).toBeGreaterThanOrEqual(28 * size * size);
      expect(mirrors * 100).toBeLessThanOrEqual(42 * size * size);
      expect(puzzle.size).toBe(size);
      expect(new Set(solution.flat()).size).toBe(5);
      const { solved, counts, rays } = analyze(puzzle, solution);
      expect(solved).toBe(true);
      expect(counts).toEqual(puzzle.counts);
      expect(Math.min(...Object.values(counts))).toBeGreaterThanOrEqual(2);
      expect(rays.reduce((sum, r) => sum + r.steps.length, 0)).toBe(
        4 * size * size,
      );
      expect(
        rays.some((r) => r.steps.filter((s) => s.mirror).length >= 2),
      ).toBe(true);
      hash.update(JSON.stringify({ seed, puzzle, solution }));
    }
    expect(elapsed / 2048).toBeLessThanOrEqual(2);
    expect(hash.digest('hex')).toBe(golden.sha256[i]);
  }
  for (const seed of [-0, -1, 0x100000000, null, 1.5])
    expect(generate(1, seed)).toBeNull();
  expect(generate('1', 0)).toBeNull();
}, 30000);

test('a crossing counts both visits and a second mirror never restores direct sight', () => {
  const { puzzle, solution } = generate(1, 7);
  const ray = traceRay(puzzle.mirrors, 'top', 0);
  expect(ray.to).toEqual({ r: 0, c: -1 });
  expect(ray.steps.map((s) => [s.r, s.c, s.reflected])).toEqual([
    [0, 0, false],
    [1, 0, false],
    [1, 1, true],
    [1, 2, true],
    [1, 3, true],
    [0, 3, true],
    [0, 2, true],
    [0, 1, true],
    [0, 0, true],
  ]);
  const { rays } = analyze(puzzle, solution);
  expect(rays[0].seen).toBe(3);
  expect(rays[8].seen).toBe(4);
  const marks = initialMarks(puzzle);
  marks[0][0] = 3;
  expect(analyze(puzzle, marks).rays[0].seen).toBe(2);
  marks[0][0] = 1;
  expect(analyze(puzzle, marks).rays[0].seen).toBe(1);
  marks[0][0] = 2;
  expect(analyze(puzzle, marks).rays[0].seen).toBe(1);
  for (const side of ['top', 'bottom', 'left', 'right']) {
    for (let i = 0; i < puzzle.size; i++) {
      const edge = puzzle[side].slice();
      edge[i] ^= 1;
      expect(verify({ ...puzzle, [side]: edge }, solution)).toBe(false);
    }
  }
  // Exchange a directly visible vampire and a ghost, keeping all totals.
  const swapped = solution.map((row) => row.slice());
  swapped[0][2] = 1;
  swapped[2][3] = 2;
  expect(verify(puzzle, swapped)).toBe(false);
});

test('verification accepts another solution and enforces counts, every room and immutable mirrors', () => {
  const { puzzle, solution } = generate(2, 0);
  const alternative = solution.map((r) => r.slice());
  alternative[2][0] = 3;
  alternative[3][0] = 2;
  expect(alternative).not.toEqual(solution);
  expect(verify(puzzle, alternative)).toBe(true);
  expect(
    verify(
      { ...puzzle, counts: { ghost: 7, vampire: 7, zombie: 4 } },
      alternative,
    ),
  ).toBe(false);
  for (const [r, c, v] of [
    [0, 3, -1],
    [0, 3, 1],
    [0, 3, 0],
    [0, 0, -1],
    [0, 0, 0],
    [0, 0, 4],
  ]) {
    const grid = solution.map((row) => row.slice());
    grid[r][c] = v;
    expect(verify(puzzle, grid)).toBe(false);
  }
  expect(verify(puzzle, solution.slice(1))).toBe(false);
  expect(verify(puzzle, [[], ...solution.slice(1)])).toBe(false);
});

test('info and state accept only the public levels, rules and session envelope', () => {
  const info = {
    key: 'undead',
    kind: 'skill',
    enabled: true,
    symbol: 'G',
    balance: 0,
    free_daily_limit: 10,
    best_score: 0,
    progress: receipt.progress,
    rule: receipt.rule,
    levels: [4, 5, 6].map((size, i) => ({ level: i + 1, size })),
    play_turnstile: { required: false, site_key: '' },
    game_day: '2026-12-25',
    server_time: 1798156800,
    day_ends_at: 1798243200,
  };
  expect(validInfo(info)).toBe(true);
  expect(validState({ session })).toBe(true);
  expect(validState({ session: null })).toBe(true);
  expect(validState({})).toBe(false);
  for (const field of ['detail', 'solution', 'seed']) {
    expect(validInfo({ ...info, [field]: 1 })).toBe(false);
    expect(validState({ session, [field]: 1 })).toBe(false);
    expect(validState({ session: { ...session, [field]: 1 } })).toBe(false);
    expect(validReceipt({ ...receipt, [field]: 1 }, answer)).toBe(false);
  }
  expect(validInfo({ ...info, levels: info.levels.toReversed() })).toBe(false);
  expect(validInfo({ ...info, play_turnstile: null })).toBe(false);
});

test('contract rejects sparse, malformed or incomplete records and mismatched receipts', () => {
  expect(validSession(session)).toBe(true);
  expect(validSession({ ...session, seed: 42 })).toBe(false);
  expect(validSession({ ...session, size: 7 })).toBe(false);
  for (const patch of [
    { mirrors: Array(4) },
    { top: [-0, 3, 3, 0] },
    { right: [-1, 1, 1, 2] },
    { left: Array(4) },
    { bottom: [0, 1, 3, 20] },
    { counts: { ...session.counts, extra: 0 } },
    { counts: { ...session.counts, ghost: 0 } },
  ])
    expect(validSession({ ...session, ...patch })).toBe(false);
  expect(validReplay(answer)).toBe(true);
  expect(validReceipt(receipt, answer)).toBe(true);
  for (const patch of [
    { detail: {} },
    { session_id: 18 },
    { score: 2 },
    { progress: {} },
    { progress: { ...receipt.progress, plays_today: 0.5 } },
    { reward: -1 },
    { balance: NaN },
    { rule: null },
    { rule: { ...receipt.rule, tiers: [] } },
    { rule: { ...receipt.rule, extra: true } },
    { progress: { ...receipt.progress, detail: {} } },
    { best_score: 0 },
    { limited_by: 'corrupt' },
  ]) {
    expect(validReceipt({ ...receipt, ...patch }, answer)).toBe(false);
  }
  for (const bad of [null, '/', -3, -0, 1.5, 4, false, undefined]) {
    const grid = easy.solution.map((row) => row.slice());
    grid[3][3] = bad;
    expect(parseDraft({ session_id: 17, marks: grid })).toBeNull();
    expect(validReplay({ ...answer, grid })).toBe(false);
    expect(verify(session, grid)).toBe(false);
  }
  for (const marks of [
    Array(7).fill(Array(7).fill(0)),
    Array(5),
    [[], ...initialMarks(session).slice(1)],
  ]) {
    expect(parseDraft({ session_id: 17, marks })).toBeNull();
  }
  expect(validReplay({ ...answer, grid: initialMarks(session) })).toBe(false);
  expect(
    parseDraft({ session_id: 17, marks: initialMarks(session) }),
  ).not.toBeNull();
});

function renderGame(props = {}, width = 600) {
  const i18n = i18next.createInstance();
  i18n.init({
    lng: 'en',
    initImmediate: false,
    resources: {
      en: {
        translation: { 'games.undead.cell': '{{row}},{{col}} {{value}}' },
      },
    },
  });
  let tree;
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <UndeadGame
          ready
          onStart={async (level) => ({
            data: { session_id: 17, ...generate(level, 0).puzzle },
          })}
          {...props}
        />
      </I18nextProvider>,
      { createNodeMock: () => ({ clientWidth: width, focus() {} }) },
    );
  });
  const cells = () => tree.root.findAllByProps({ className: 'undead-cell' });
  const button = (key) =>
    tree.root
      .findAllByType('button')
      .find(
        (b) =>
          b.children.includes('games.undead.' + key) ||
          b.props['aria-label'] === 'games.undead.' + key,
      );
  return {
    tree,
    cells,
    button,
    press: (key) =>
      act(async () => {
        await button(key).props.onClick();
      }),
    tap: (i, right = false) =>
      act(() =>
        cells()[i].props[right ? 'onContextMenu' : 'onClick']({
          preventDefault() {},
        }),
      ),
    key: (key, options = {}) =>
      act(() =>
        cells()
          .find((c) => c.props.tabIndex === 0)
          .props.onKeyDown({ key, preventDefault() {}, ...options }),
      ),
    close: () => act(() => tree.unmount()),
  };
}

test('preview follows hover, pinned selection, reflectors and live clue states', async () => {
  const g = renderGame({
    onStart: async () => ({
      data: { ...generate(1, 7).puzzle, session_id: 17 },
    }),
  });
  await g.press('start');
  const clues = () => g.tree.root.findAllByProps({ className: 'undead-clue' });
  const lines = () => g.tree.root.findAllByType('polyline');
  expect(clues()).toHaveLength(16);
  expect(lines()).toHaveLength(0);
  act(() => clues()[0].props.onPointerEnter({ pointerType: 'mouse' }));
  expect(lines().map((line) => line.props.points)).toEqual([
    '0.5,0 0.5,1.5',
    '0.5,1.5 3.5,1.5 3.5,0.5 0,0.5',
  ]);
  act(() => clues()[0].props.onClick());
  act(() => clues()[0].props.onPointerLeave());
  expect(lines()).toHaveLength(2);
  expect(clues()[0].props['data-status']).toBe('open');
  g.key('Z');
  g.key('ArrowRight');
  g.key('G');
  expect(clues()[0].props['data-status']).toBe('met');
  g.key('ArrowRight');
  g.key('1');
  expect(clues()[0].props['data-status']).toBe('over');
  act(() => clues()[0].props.onClick());
  expect(lines()).toHaveLength(0);
  g.close();
});

test('keys, IME protection, erase and edit history preserve fixed mirrors', async () => {
  const g = renderGame();
  await g.press('start');
  const value = (i) => g.cells()[i].props['data-value'];
  for (const ime of [
    { isComposing: true },
    { keyCode: 229 },
    { nativeEvent: { isComposing: true } },
    { nativeEvent: { keyCode: 229 } },
  ]) {
    g.key('ArrowRight', ime);
    g.key('Z', ime);
  }
  expect(g.cells()[0].props.tabIndex).toBe(0);
  expect(value(0)).toBe(0);
  for (const [key, v] of [
    ['v', 2],
    ['Backspace', 0],
    ['G', 1],
    ['2', 2],
    ['3', 3],
    ['1', 1],
  ]) {
    g.key(key);
    expect(value(0)).toBe(v);
  }
  g.tap(0, true);
  expect(value(0)).toBe(0);
  g.key('ArrowDown');
  g.key('V');
  g.tap(4);
  g.tap(4, true);
  expect(value(4)).toBe(-1);
  g.key('ArrowDown');
  g.key('3');
  expect(value(8)).toBe(3);
  g.key('z', { ctrlKey: true });
  expect(value(8)).toBe(0);
  g.key('y', { ctrlKey: true });
  expect(value(8)).toBe(3);
  await g.press('reset');
  expect(value(8)).toBe(0);
  expect(value(3)).toBe(-2);
  await g.press('undo');
  expect(value(8)).toBe(3);
  g.close();
});

test('painting interpolates skipped rooms, isolates pointers and groups undo after a matching start', async () => {
  const g = renderGame();
  await g.press('start');
  const rooms = g.tree.root.findByProps({ className: 'undead-rooms' });
  const brush = (v) =>
    g.tree.root
      .findByProps({ className: 'undead-tools' })
      .findAllByType('button')
      .find((b) => b.props['data-kind'] === v);
  const row = () =>
    g
      .cells()
      .slice(0, 4)
      .map((c) => c.props['data-value']);
  const down = (i, id) =>
    act(() =>
      g.cells()[i].props.onPointerDown({
        button: 0,
        pointerId: id,
        preventDefault() {},
        currentTarget: {},
      }),
    );
  const move = (id, x, y) =>
    act(() =>
      rooms.props.onPointerMove({
        pointerId: id,
        clientX: x,
        clientY: y,
        currentTarget: {
          getBoundingClientRect: () => ({
            width: 200,
            height: 200,
            left: 0,
            top: 0,
          }),
        },
      }),
    );
  act(() => brush(2).props.onClick());
  g.tap(0);
  down(0, 7);
  down(2, 8);
  move(8, 125, 25);
  act(() => rooms.props.onPointerUp({ pointerId: 8 }));
  expect(row()).toEqual([2, 0, 0, -2]);
  move(7, 175, 25);
  expect(row()).toEqual([2, 2, 2, -2]);
  // Another finger must not split the current stroke's undo entry or
  // discard the round while the first pointer still owns the board.
  await g.press('undo');
  await g.press('reset');
  await g.press('leave');
  expect(row()).toEqual([2, 2, 2, -2]);
  act(() => rooms.props.onPointerCancel({ pointerId: 7 }));
  move(7, 125, 125);
  expect(g.cells()[10].props['data-value']).toBe(0);
  await g.press('undo');
  expect(row()).toEqual([2, 0, 0, -2]);
  await g.press('redo');
  expect(row()).toEqual([2, 2, 2, -2]);
  act(() =>
    g.cells()[1].props.onContextMenu({
      preventDefault() {},
      nativeEvent: { pointerType: 'touch' },
    }),
  );
  expect(row()).toEqual([2, 2, 2, -2]);
  act(() => brush(0).props.onClick());
  g.tap(1);
  expect(row()).toEqual([2, 0, 2, -2]);
  g.close();
});

test('a same-size draft with tampered mirrors warns and falls back to the original maze', async () => {
  const marks = initialMarks(session);
  marks[0][3] = -1;
  const g = renderGame({ onResume: async () => ({ data: session, marks }) });
  await g.press('resume');
  expect(g.cells()[3].props['data-value']).toBe(-2);
  expect(g.tree.root.findByProps({ role: 'alert' }).children).toEqual([
    'games.undead.storage',
  ]);
  g.close();
});

test('double start and submit, late resolution and replay only allow one immutable settlement', async () => {
  let calls = 0;
  const deferred = Promise.withResolvers();
  const marks = easy.solution.map((row) => row.slice());
  const original = marks[0][2];
  const g = renderGame({
    onResume: async () => ({ data: session, marks }),
    onFinish: (payload) => {
      expect(payload).toEqual(answer);
      calls++;
      return calls === 1 ? deferred.promise : { data: receipt };
    },
  });
  await g.press('resume');
  await g.press('reset');
  await g.press('undo');
  const submit = g.button('finish').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(calls).toBe(1);
  expect(g.button('leave').props.disabled).toBe(true);
  await act(async () => {
    deferred.resolve({ network: true, error: 'offline' });
  });
  g.tap(2);
  expect(g.cells()[2].props['data-value']).toBe(original);
  await g.press('retry');
  expect(g.button('finish')).toBeUndefined();
  expect(g.button('again')).toBeDefined();
  g.tap(2, true);
  expect(g.cells()[2].props['data-value']).toBe(original);
  g.close();
  const start = Promise.withResolvers();
  let starts = 0;
  const h = renderGame({
    onStart: () => {
      starts++;
      return start.promise;
    },
    onProgress: () => {
      throw Error('retired board');
    },
  });
  const begin = h.button('start').props.onClick;
  act(() => {
    begin();
    begin();
  });
  h.close();
  await act(async () => {
    start.resolve({ data: session });
  });
  expect(starts).toBe(1);
});

function storageFixture(initial, locks, getUserId) {
  const disk = new Map();
  if (initial !== undefined) disk.set('undead:v1:31', initial);
  const events = new EventTarget();
  const storage = {
    get length() {
      return disk.size;
    },
    getItem: (key) => disk.get(key) ?? null,
    key: (i) => [...disk.keys()][i],
    setItem: (key, value) => disk.set(key, value),
    removeItem: (key) => disk.delete(key),
  };
  let hook, tree;
  const config = {
    events,
    locks,
    getUserId,
    storage: () => storage,
    read: (key, max) => readGameStorage(key, max, () => storage),
    write: (key, value) => {
      try {
        storage.setItem(key, JSON.stringify(value));
        return { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    },
    remove: (key) => {
      storage.removeItem(key);
      return { ok: true };
    },
  };
  function Draft({ id }) {
    hook = usePuzzleStorage(id, 'undead', parseDraft, validReplay, config);
    return null;
  }
  act(() => {
    tree = create(<Draft id={31} />);
  });
  return {
    disk,
    storage,
    hook: () => hook,
    sync: (key) =>
      act(() => {
        events.dispatchEvent(Object.assign(new Event('storage'), { key }));
      }),
    switchAccount: () => act(() => tree.update(<Draft id={32} />)),
    close: () => act(() => tree.unmount()),
  };
}

test('oversized and corrupt drafts are replaceable and never become submissions', () => {
  for (const initial of [
    '{',
    JSON.stringify({ session_id: 17, marks: initialMarks(session) }).replace(
      '[[0',
      '[[-0',
    ),
    JSON.stringify({ session_id: 17, marks: initialMarks(session) }).replace(
      '{',
      '{\"session_id\":17,',
    ),
    ' '.repeat(4096) + '{}',
    JSON.stringify({ session_id: 17, marks: Array(7).fill(Array(7).fill(0)) }),
  ]) {
    const h = storageFixture(initial);
    expect(h.hook().warning).toBe(true);
    expect(h.hook().open(17)).toBeNull();
    act(() => h.hook().save(17, initialMarks(session)));
    act(() => h.hook().leave());
    expect(h.hook().pending).toEqual([]);
    expect(h.hook().open(17)).toEqual(initialMarks(session));
    expect(
      h.hook().beginReplay({ session_id: 17, grid: initialMarks(session) }),
    ).toBeNull();
    h.close();
  }
});

test('impossible mirror layouts cannot block the menu with a corrupt pending result', () => {
  const h = storageFixture();
  const store = createReplayStore(() => h.storage, 31, 'undead');
  for (const replace of [
    (v) => (v === -2 ? -1 : v),
    (v) => (v === -1 ? -2 : v),
    (v, i) => (i === 4 ? 1 : v),
    (v, i) => (i === 0 || i === 1 ? -1 : v),
  ]) {
    const grid = easy.solution.map((row, r) =>
      row.map((v, c) => replace(v, r * 4 + c)),
    );
    expect(store.save({ ...answer, grid }, Date.now()).ok).toBe(true);
    act(() => {
      h.hook().refresh();
    });
    expect(h.hook().warning).toBe(true);
    expect(h.hook().pending).toEqual([]);
    expect(h.disk.has('game-replay:v1:31:undead:17')).toBe(false);
  }
  h.close();
});

test('a concurrent tab or account change retires stale draft writes, deletes and delayed locks', async () => {
  const key = 'undead:v1:31';
  const h = storageFixture();
  const old = h.hook();
  old.open(17);
  act(() => old.save(17, initialMarks(session)));
  const next = JSON.stringify({ session_id: 17, marks: easy.solution });
  h.disk.set(key, next);
  h.sync(key);
  act(() => {
    old.save(17, initialMarks(session));
    old.clear(17);
  });
  expect(h.disk.get(key)).toBe(next);
  expect(h.hook().open(17)).toEqual(easy.solution);
  h.close();
  const lock = Promise.withResolvers();
  const queued = storageFixture(next, {
    request: (_, commit) => lock.promise.then(commit),
  });
  const stale = queued.hook();
  stale.open(17);
  act(() => stale.save(17, easy.solution));
  queued.switchAccount();
  await act(async () => {
    lock.resolve();
  });
  expect(queued.disk.get(key)).toBe(next);
  expect(queued.hook().open(17)).toBeNull();
  expect(stale.beginReplay(answer)).toBeNull();
  queued.close();
});

test('only matching bounded pending replays survive reload and another tab cannot lose its replacement', () => {
  const key = 'game-replay:v1:31:undead:17';
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const saved = h.disk.get(key);
  expect(listUserPendingReplays(() => h.storage, 32).value).toHaveLength(0);
  expect(listUserPendingReplays(() => h.storage, 31).value).toHaveLength(1);
  const replacement = JSON.stringify({
    ...JSON.parse(saved),
    startedAt: JSON.parse(saved).startedAt - 1,
    expiresAt: JSON.parse(saved).expiresAt - 1,
  });
  h.disk.set(key, replacement);
  act(() => {
    expect(resolve()).toBe(false);
  });
  expect(h.disk.get(key)).toBe(replacement);
  h.disk.set(key, ' '.repeat(4096) + saved);
  act(() => {
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(0);
  expect(h.disk.has(key)).toBe(false);
  h.close();
});

test('a stale pending recovery cannot consume a replaced record or draft after waiting for a lock', async () => {
  const key = 'game-replay:v1:31:undead:17';
  const lock = Promise.withResolvers();
  let wait = false;
  const h = storageFixture(undefined, {
    request: (_, commit) =>
      wait ? lock.promise.then(commit) : Promise.resolve(commit()),
  });
  await act(async () => {
    await h.hook().beginReplay(answer);
    h.hook().refresh();
  });
  expect(h.hook().pending).toHaveLength(1);
  wait = true;
  const recover = h.hook().beginReplay(answer, true);
  const record = JSON.parse(h.disk.get(key));
  const newer = JSON.stringify({
    ...record,
    startedAt: record.startedAt - 1,
    expiresAt: record.expiresAt - 1,
  });
  h.disk.set(key, newer);
  await act(async () => {
    lock.resolve();
    expect(await recover).toBeNull();
  });
  expect(h.disk.get(key)).toBe(newer);
  h.close();
});

test('a malformed receipt keeps the submitted marks locked until the matching retry', async () => {
  let calls = 0;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
    onFinish: async (payload, retry) => {
      expect(payload).toEqual(answer);
      expect(retry).toBe(calls > 0);
      return { data: calls++ ? receipt : { ...receipt, session_id: 18 } };
    },
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(true);
  g.tap(4);
  await g.press('retry');
  expect(g.button('again')).toBeDefined();
  g.close();
});

test('a full storage quota keeps a retry in memory without erasing another tab’s draft', async () => {
  const h = storageFixture();
  h.storage.setItem = () => {
    throw new Error('quota exceeded');
  };
  const store = h.hook();
  store.open(17);
  await act(async () => {
    store.save(17, easy.solution);
    await store.beginReplay(answer, false);
    store.leave();
  });
  expect(h.hook().warning).toBe(true);
  expect(h.hook().open(17)).toEqual(easy.solution);
  expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
  const resolve = h.hook().beginReplay(answer, true);
  const other = JSON.stringify({
    session_id: 18,
    marks: initialMarks(session),
  });
  h.disk.set('undead:v1:31', other);
  act(() => {
    expect(resolve({ clearDraft: true })).toBe(false);
  });
  expect(h.disk.get('undead:v1:31')).toBe(other);
  h.close();
});

test('a queued receipt cannot retire a pending submission after unmount', async () => {
  const h = storageFixture();
  const resolve = h.hook().beginReplay(answer);
  const key = 'game-replay:v1:31:undead:17';
  const before = h.disk.get(key);
  expect(before).toBeDefined();
  h.close();
  expect(await resolve({ clearDraft: true })).toBeNull();
  expect(h.disk.get(key)).toBe(before);
});

test('a rejected early answer stays editable but an expired round returns to the menu', async () => {
  let leaves = 0;
  let expired = false;
  const g = renderGame({
    onResume: async () => ({ data: session, marks: easy.solution }),
    onLeave: () => leaves++,
    onFinish: async () => ({ error: 'rejected', expired }),
  });
  await g.press('resume');
  await g.press('finish');
  expect(g.button('reset').props.disabled).toBe(false);
  expect(leaves).toBe(0);
  expired = true;
  await g.press('finish');
  expect(leaves).toBe(1);
  expect(g.cells()).toHaveLength(0);
  g.close();
});

test('the lobby and the retry queue reject oversized records and invalid save times', () => {
  const h = storageFixture();
  const storage = () => h.storage;
  let now = 5000;
  const store = createReplayStore(storage, 31, 'undead', () => now);
  const key = 'game-replay:v1:31:undead:17';
  expect(store.save(answer, 4900).ok).toBe(true);
  const record = JSON.parse(h.disk.get(key));
  const foreign = 'game-replay:v1:32:undead:17';
  h.disk.set(foreign, 'other account');
  for (const savedAt of [null, 4899, 5001, 4999.5, '5000', { valueOf: null }]) {
    h.disk.set(key, JSON.stringify({ ...record, savedAt }));
    expect(store.list().value).toEqual([]);
    h.disk.set(key, JSON.stringify({ ...record, savedAt }));
    expect(listUserPendingReplays(storage, 31, () => now).value).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  for (const raw of [
    '['.repeat(100000),
    JSON.stringify(record).replace('{', '{"savedAt":4999,'),
    JSON.stringify(record).replace('[[1', '[[1.0').replace('[[2', '[[2.0'),
  ]) {
    h.disk.set(key, raw);
    expect(readGameStorage(key, 200000, storage).ok).toBe(false);
    expect(store.list().value).toEqual([]);
    expect(h.disk.has(key)).toBe(false);
  }
  expect(
    store.save(
      { ...answer, grid: Array(50).fill(Array(50).fill(0)) },
      4900,
      true,
    ).ok,
  ).toBe(false);
  expect(store.save(answer, 5001, true).ok).toBe(false);
  expect(store.list().value).toEqual([]);
  expect(store.save(answer, 4900).ok).toBe(true);
  now = 4900 + REPLAY_TTL_MS;
  expect(store.list().value).toEqual([]);
  expect(h.disk.get(foreign)).toBe('other account');
  h.close();
});

test('neither a fresh submit nor a memory-only retry can claim a concurrent copy on disk', () => {
  for (const quota of [false, true]) {
    const h = storageFixture();
    h.hook().open(17);
    if (quota) {
      const write = h.storage.setItem;
      h.storage.setItem = () => {
        throw new Error('full');
      };
      act(() => {
        h.hook().beginReplay(answer, false);
      });
      h.storage.setItem = write;
    }
    const other = createReplayStore(() => h.storage, 31, 'undead');
    const key = 'game-replay:v1:31:undead:17';
    expect(other.save(answer, Date.now() - 1000).ok).toBe(true);
    const newer = h.disk.get(key);
    act(() => {
      expect(h.hook().beginReplay(answer, quota)).toBeNull();
    });
    expect(h.disk.get(key)).toBe(newer);
    expect(h.hook().pending.map((r) => r.payload)).toEqual([answer]);
    const recover = h.hook().beginReplay(answer, true);
    act(() => {
      expect(recover()).toBe(true);
    });
    expect(h.disk.has(key)).toBe(false);
    h.close();
  }
});

test('a deleted draft and a deleted retry cannot be recreated by a stale tab', () => {
  const key = 'undead:v1:31';
  const h = storageFixture(
    JSON.stringify({ session_id: 17, marks: initialMarks(session) }),
  );
  const stale = h.hook();
  stale.open(17);
  h.disk.delete(key);
  act(() => stale.save(17, easy.solution));
  expect(h.disk.has(key)).toBe(false);
  const current = h.hook();
  current.open(17);
  current.beginReplay(answer, false);
  const replayKey = 'game-replay:v1:31:undead:17';
  h.disk.delete(replayKey);
  act(() => {
    expect(current.beginReplay(answer, true)).toBeNull();
  });
  expect(h.disk.has(replayKey)).toBe(false);
  h.close();
});

test('late receipts cannot clear newer notes or a replaced replay while waiting for a lock', async () => {
  const key = 'undead:v1:31';
  const replay = 'game-replay:v1:31:undead:17';
  for (const change of ['draft', 'replay', 'user', 'context', 'unmount']) {
    const lock = Promise.withResolvers();
    let user = 31;
    let wait = false;
    const h = storageFixture(
      JSON.stringify({ session_id: 17, marks: easy.solution }),
      {
        request: (_, run) =>
          wait ? lock.promise.then(run) : Promise.resolve(run()),
      },
      () => user,
    );
    h.hook().open(17);
    const resolve = await h.hook().beginReplay(answer);
    wait = true;
    const pending = resolve({ clearDraft: true });
    if (change === 'draft')
      h.disk.set(
        key,
        JSON.stringify({ session_id: 17, marks: initialMarks(session) }),
      );
    if (change === 'replay') {
      const newer = createReplayStore(() => h.storage, 31, 'undead');
      expect(newer.save(answer, Date.now() - 1000).ok).toBe(true);
    }
    if (change === 'user') user = 32;
    if (change === 'context') h.switchAccount();
    if (change === 'unmount') h.close();
    const snapshot = new Map(h.disk);
    await act(async () => {
      lock.resolve();
      expect(await pending).toBeFalsy();
    });
    expect(h.disk).toEqual(snapshot);
    expect(h.disk.has(replay)).toBe(true);
    if (change !== 'unmount') h.close();
  }
});
