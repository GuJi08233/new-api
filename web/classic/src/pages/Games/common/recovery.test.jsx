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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { previewPieces } from '../klotski/engine';
import dinoGolden from '../../../../../../pkg/dino/testdata/golden.json';
import * as skillRules from './skillRules';
import { listUserPendingReplays } from './gameStorage';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  mock,
  test,
} from 'bun:test';

const i18n = i18next.createInstance();
const sent = [];
const reads = [];
let getReply;
let postReply;
let fightProps;
let confirmation;
const loggedOut = mock();
const patch = mock();
let info;
const turnstile = { ready: true, take: () => '' };

mock.module('../../../helpers', () => ({
  showError: loggedOut,
  API: {
    get: (url, config) => {
      reads.push(url);
      return getReply(url, config);
    },
    post: (url, body) => {
      sent.push({ url, body });
      return postReply(url, body);
    },
  },
}));
mock.module('./useGameInfo', () => ({
  useGameInfo: () => ({ info, patch, loading: false, unavailable: '' }),
}));
mock.module('./usePlayTurnstile', () => ({
  usePlayTurnstile: () => turnstile,
  PlayTurnstile: () => null,
}));
const Stub = ({ children }) => <>{children}</>;
const Select = ({ children, value, onChange }) => (
  <select value={value} onChange={(e) => onChange?.(e.target.value)}>
    {children}
  </select>
);
Select.Option = ({ children, value }) => (
  <option value={value}>{children}</option>
);
const Tabs = ({ children }) => <div>{children}</div>;
Tabs.TabPane = ({ children }) => <div>{children}</div>;
const Collapse = ({ children }) => <div>{children}</div>;
Collapse.Panel = ({ children }) => <div>{children}</div>;
const Radio = ({ children }) => <label>{children}</label>;
Radio.Group = ({ children }) => <div>{children}</div>;
const Typography = { Text: Stub, Title: Stub, Paragraph: Stub };
const Modal = ({ visible, children }) => (visible ? <div>{children}</div> : null);
Modal.confirm = (options) => (confirmation = options);
const Toast = { info: () => {}, success: () => {}, error: () => {}, warning: () => {} };
const Dropdown = ({ children }) => <>{children}</>;
Dropdown.Menu = Stub;
Dropdown.Item = Stub;

mock.module('@douyinfe/semi-ui', () => ({
  Avatar: Stub,
  Badge: Stub,
  Banner: Stub,
  Button: ({ children, onClick, disabled, ...props }) => (
    <button
      aria-label={props['aria-label']}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  ),
  Card: Stub,
  Checkbox: ({ children }) => <label>{children}</label>,
  Collapse,
  ConfigProvider: Stub,
  Divider: () => <hr />,
  Dropdown,
  Empty: Stub,
  Input: (props) => <input {...props} />,
  InputNumber: (props) => <input {...props} />,
  Modal,
  Pagination: Stub,
  Popover: Stub,
  Progress: Stub,
  Radio,
  RadioGroup: Radio.Group,
  Select,
  Spin: Stub,
  Switch: (props) => <input type='checkbox' {...props} />,
  TabPane: Tabs.TabPane,
  Table: Stub,
  Tabs,
  Tag: Stub,
  Toast,
  Tooltip: Stub,
  Typography,
}));
mock.module('./GameLayout', () => ({
  default: ({ children }) => <div>{children}</div>,
}));
mock.module('./SideBox', () => ({
  RuleList: () => null,
  SideBox: () => null,
  StageMessage: Stub,
}));
mock.module('./skill', () => ({
  ...skillRules,
  SkillSide: () => null,
  GameClock: () => null,
  ReplayRunControls: ({ onStart }) => (
    <button onClick={onStart}>开始游戏</button>
  ),
  playSkillFeedback: () => {},
  skillResultMessage: () => '',
}));
mock.module('./LocalBest', () => ({
  LocalBestBox: () => null,
  localBestNote: () => '',
}));
mock.module('./useLocalBest', () => ({
  useLocalBest: () => ({ bests: {}, record: () => null }),
}));
mock.module('./sound', () => ({
  playSound: () => {},
  useGameSound: () => ({ muted: false, toggle: () => {} }),
}));
mock.module('../wendao/doufa/Fight', () => ({
  default: (props) => {
    fightProps = props;
    return <div />;
  },
}));

let SectTextProvider;
let useStepPuzzle;
let usePvpRoom;
let Sokoban;
let DuelRun;
let Dino;
let Klotski;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  ({ SectTextProvider } = await import('../sect/parts'));
  ({ useStepPuzzle } = await import('./useStepPuzzle'));
  ({ usePvpRoom } = await import('./pvp/usePvpRoom'));
  ({ default: Sokoban } = await import('../sokoban'));
  ({ default: DuelRun } = await import('../wendao/duel/DuelRun'));
  ({ default: Dino } = await import('../dino'));
  ({ default: Klotski } = await import('../klotski'));
});

afterAll(async () => {
  getReply = () => ok({});
  postReply = () => ok({});
  const realFight = await import('../wendao/doufa/Fight?real');
  mock.module('../wendao/doufa/Fight', () => realFight);
  const realUseGameInfo = await import('./useGameInfo?real');
  mock.module('./useGameInfo', () => ({
    useGameInfo: realUseGameInfo.useGameInfo,
  }));
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}

const ok = (data) => Promise.resolve({ data: { success: true, data } });
const oldRound = {
  session_id: 10,
  version: 0,
  status: 'playing',
  difficulty: 1,
  moves: 0,
};
const newRound = { ...oldRound, session_id: 11 };
let rendered;
let latest;
const nativeGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  localStorage: globalThis.localStorage,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
};

beforeEach(() => {
  info = { balance: 10, symbol: '币' };
  sent.length = 0;
  reads.length = 0;
  patch.mockClear();
  loggedOut.mockClear();
  getReply = () => ok({ session: oldRound });
  postReply = (url) =>
    ok(
      url.endsWith('/start')
        ? newRound
        : { ...oldRound, version: 1, status: 'finished' },
    );
  const data = new Map();
  globalThis.localStorage = {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index],
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = {};
});

afterEach(async () => {
  await act(async () => rendered?.unmount());
  rendered = null;
  for (const [key, value] of Object.entries(nativeGlobals)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

async function mount(element, options) {
  await act(async () => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <SectTextProvider>{element}</SectTextProvider>
      </I18nextProvider>,
      options,
    );
  });
}

function Puzzle() {
  latest = useStepPuzzle('lightsout');
  return null;
}

test('starting during the initial restore finishes loading and ignores the old read', async () => {
  const pending = deferred();
  getReply = () => pending.promise;
  await mount(<Puzzle />);
  expect(latest.loading).toBe(true);
  await act(async () => latest.send('start'));
  expect(latest.loading).toBe(false);
  expect(latest.round.session_id).toBe(11);
  await act(async () => pending.resolve(await ok({ session: null })));
  expect(latest.round.session_id).toBe(11);
});

test.each([oldRound, null])(
  'a delayed restore cannot overwrite a newly started puzzle: %j',
  async (stale) => {
    await mount(<Puzzle />);
    const pending = deferred();
    getReply = () => pending.promise;
    const restoring = latest.restore(10);
    await act(async () => {
      await latest.send('abandon');
      await latest.send('start');
    });
    expect(latest.round.session_id).toBe(11);
    await act(async () => {
      pending.resolve(await ok({ session: stale }));
      await restoring;
    });
    expect(latest.round.session_id).toBe(11);
    expect(latest.error).toBe('');
  },
);

test('only the latest restore updates the puzzle or its error', async () => {
  await mount(<Puzzle />);
  const pending = deferred();
  getReply = () => pending.promise;
  const first = latest.restore();
  getReply = () => ok({ session: newRound });
  await act(async () => latest.restore());
  await act(async () => {
    pending.resolve({ data: { success: false, message: 'stale failure' } });
    await first;
  });
  expect(latest.round.session_id).toBe(11);
  expect(latest.error).toBe('');
});

test('a settled puzzle cannot regress to playing at the same version', async () => {
  await mount(<Puzzle />);
  postReply = () => ok({ progress: {}, balance: 12, best_score: 1 });
  await act(async () => latest.send('abandon'));
  expect(latest.round.status).toBe('finished');
  await act(async () => latest.restore(10));
  expect(latest.round.status).toBe('finished');
  expect(patch).toHaveBeenCalledTimes(1);
});

test('Sokoban keeps moves after 401 and submits them after reloading', async () => {
  const session = {
    session_id: 7,
    elapsed: 30,
    puzzle: {
      width: 5,
      height: 3,
      walls: [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14],
      player: 6,
      boxes: [7],
      goals: [8],
    },
  };
  getReply = () => ok({ session });
  postReply = () => Promise.reject({ response: { status: 401 } });
  await mount(<Sokoban />);
  await act(async () => {
    rendered.root.findByProps({ 'aria-label': '右' }).props.onClick();
  });
  expect(loggedOut).toHaveBeenCalledTimes(1);
  expect(JSON.parse(localStorage.getItem('game-sokoban-v1'))).toEqual({
    session_id: 7,
    moves: 'R',
  });
  expect(sent[0].body).toEqual({ session_id: 7, moves: 'R', abandon: false });
  await act(async () => rendered.unmount());
  await mount(<Sokoban />);
  postReply = () => ok({ balance: 11, progress: {}, best_score: 1 });
  const submit = rendered.root
    .findAllByType('button')
    .find((node) => node.props.children === '提交成绩');
  expect(submit).toBeDefined();
  await act(async () => submit.props.onClick());
  expect(sent[1].body).toEqual(sent[0].body);
  expect(localStorage.getItem('game-sokoban-v1')).toBeNull();
});

function Room({ onUnavailable }) {
  latest = usePvpRoom(i18n.t, onUnavailable);
  return null;
}

test.each(['room_not_player', 'room_not_found'])(
  'room polling stops and refreshes the lobby for %s',
  async (code) => {
    const refresh = mock();
    getReply = () =>
      Promise.resolve({
        data: { success: false, message: 'unavailable', code },
      });
    await mount(<Room onUnavailable={refresh} />);
    await act(async () => {
      latest.setRoom({ id: 7, version: 0, status: 'waiting' });
    });
    expect(latest.room).toBeNull();
    expect(reads).toHaveLength(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  },
);

test('an old poll cannot remove a newer room', async () => {
  const old = deferred();
  const next = deferred();
  const refresh = mock();
  getReply = (url) => (url.includes('/7?') ? old.promise : next.promise);
  await mount(<Room onUnavailable={refresh} />);
  await act(async () =>
    latest.setRoom({ id: 7, version: 0, status: 'waiting' }),
  );
  await act(async () =>
    latest.setRoom({ id: 8, version: 0, status: 'waiting' }),
  );
  await act(async () => {
    old.resolve({
      data: {
        success: false,
        message: 'not a member',
        code: 'room_not_player',
      },
    });
  });
  expect(latest.room.id).toBe(8);
  expect(refresh).not.toHaveBeenCalled();
});

test('manual duel settlement retries preserve the battle and request id', async () => {
  let attempts = 0;
  postReply = (url) => {
    if (url.endsWith('/start'))
      return ok({ duel: { seed: 1, token: 'fight-1' } });
    if (++attempts <= 2) return Promise.reject(new Error('lost answer'));
    return ok({ won: true, ticks: 2520, kills: 1, events: [] });
  };
  await mount(<DuelRun kind='trial' id='tianjian' onDone={() => {}} />);
  await act(async () => fightProps.onEnd({ inputs: [0, 1] }));
  const retry = rendered.root
    .findAllByType('button')
    .find((node) => node.props.children === '重新提交');
  expect(retry).toBeDefined();
  await act(async () => retry.props.onClick());
  const requests = sent.filter(({ url }) => url.endsWith('/clear'));
  expect(requests).toHaveLength(3);
  expect(requests[0].body.battle_token).toBe('fight-1');
  expect(requests[0].body.request_id).toBeTruthy();
  expect(requests[1].body).toEqual(requests[0].body);
  expect(requests[2].body).toEqual(requests[0].body);
  const html = JSON.stringify(rendered.toJSON());
  expect(html).toContain('凯旋');
  expect(html).toContain('0:42');
  expect(html).not.toContain('NaN');
});

test('duel give-up identifies the visible fight and reports a stale rejection', async () => {
  postReply = (url) =>
    url.endsWith('/start')
      ? ok({ duel: { seed: 1, token: 'fight-1' } })
      : Promise.resolve({ data: { success: false, message: 'battle moved' } });
  const onDone = mock();
  await mount(<DuelRun kind='trial' id='tianjian' onDone={onDone} />);
  await act(async () => fightProps.onExit());
  await act(async () => confirmation.onOk());
  expect(sent[1].body.battle_token).toBe('fight-1');
  expect(onDone).not.toHaveBeenCalled();
  expect(JSON.stringify(rendered.toJSON())).toContain('battle moved');
});

test('queued step moves submit sequentially and block undo/reset until drained', async () => {
  const step1 = deferred();
  const step2 = deferred();
  let callIndex = 0;
  postReply = () => (++callIndex === 1 ? step1.promise : step2.promise);
  await mount(<Puzzle />);

  let queueDone;
  await act(async () => {
    queueDone = latest.queueMove({ cell: 1 });
    latest.queueMove({ cell: 2 });
  });
  expect(latest.pendingMoves).toEqual([{ cell: 1 }, { cell: 2 }]);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({ action: 'move', cell: 1, version: 0 });

  // 队列未清空前，撤销与重置都不能插队提交。
  let undoResult;
  let resetResult;
  await act(async () => {
    undoResult = await latest.send('undo');
    resetResult = await latest.send('reset');
  });
  expect(undoResult).toBe(false);
  expect(resetResult).toBe(false);
  expect(sent).toHaveLength(1);

  await act(async () => {
    step1.resolve(await ok({ ...oldRound, version: 1, moves: 1 }));
  });
  expect(sent).toHaveLength(2);
  expect(sent[1].body).toMatchObject({ action: 'move', cell: 2, version: 1 });
  expect(latest.pendingMoves).toEqual([{ cell: 2 }]);

  await act(async () => {
    step2.resolve(await ok({ ...oldRound, version: 2, moves: 2 }));
    await queueDone;
  });
  expect(latest.pendingMoves).toEqual([]);
  expect(latest.round.version).toBe(2);
});

test('queued step failure stops remaining queue, clears preview, and reconciles from server', async () => {
  const step1 = deferred();
  const step2 = deferred();
  let callIndex = 0;
  postReply = () => {
    callIndex += 1;
    if (callIndex === 1) return step1.promise;
    if (callIndex === 2) return step2.promise;
    throw new Error('third step must not be sent after failure');
  };
  await mount(<Puzzle />);
  reads.length = 0;

  let queueDone;
  await act(async () => {
    queueDone = latest.queueMove({ cell: 0 });
    latest.queueMove({ cell: 1 });
    latest.queueMove({ cell: 2 });
  });
  expect(latest.pendingMoves).toHaveLength(3);

  await act(async () => {
    step1.resolve(await ok({ ...oldRound, version: 1, moves: 1 }));
  });
  getReply = () => ok({ session: { ...oldRound, version: 1, moves: 1 } });
  await act(async () => {
    step2.resolve({ data: { success: false, message: 'version mismatch' } });
    await queueDone;
  });

  expect(sent).toHaveLength(2);
  expect(latest.pendingMoves).toEqual([]);
  expect(latest.round.version).toBe(1);
  expect(latest.error).toBe('version mismatch');
  expect(reads).toContain('/api/game/lightsout/state?session_id=10');
});

test('usePvpRoom tracks offline, syncing, and full-snapshot reconnect recovery', async () => {
  const listeners = {};
  globalThis.window = {
    addEventListener: (event, fn) => {
      listeners[event] = fn;
    },
    removeEventListener: (event) => {
      delete listeners[event];
    },
  };
  globalThis.document = {
    hidden: false,
    addEventListener: (event, fn) => {
      listeners[event] = fn;
    },
    removeEventListener: (event) => {
      delete listeners[event];
    },
  };
  const initialPoll = deferred();
  getReply = () => initialPoll.promise;
  await mount(<Room onUnavailable={() => {}} />);

  const initialRoom = {
    id: 9,
    version: 3,
    status: 'playing',
    server_time: 1000,
  };
  await act(async () => latest.setRoom(initialRoom));
  expect(latest.connection).toBe('connected');
  expect(latest.canAct(latest.room)).toBe(true);
  expect(reads[0]).toBe('/api/game/rooms/9?after=3');

  // 断网：标记 offline 并暂停操作提交。
  await act(async () => listeners.offline());
  expect(latest.connection).toBe('offline');
  expect(latest.canAct(latest.room)).toBe(false);

  // 恢复联网：进入 syncing 并拉取完整房间快照(不带 ?after=)，完成后恢复 connected。
  const snapshotPoll = deferred();
  const nextLongPoll = deferred();
  let pollStep = 0;
  getReply = () => (++pollStep === 1 ? snapshotPoll.promise : nextLongPoll.promise);
  await act(async () => listeners.online());
  expect(latest.connection).toBe('syncing');
  expect(latest.canAct(latest.room)).toBe(false);
  expect(reads[1]).toBe('/api/game/rooms/9');

  await act(async () => {
    snapshotPoll.resolve(
      await ok({
        id: 9,
        version: 5,
        status: 'playing',
        server_time: Math.floor(Date.now() / 1000) + 2,
      }),
    );
  });
  expect(latest.connection).toBe('connected');
  expect(latest.room.version).toBe(5);
  expect(latest.canAct(latest.room)).toBe(true);
  expect(reads[2]).toBe('/api/game/rooms/9?after=5');
});

function button(label) {
  return rendered.root
    .findAllByType('button')
    .find((node) => node.children.includes(label));
}

test.each([30, 60, 120])(
  'Dino starts on a single jump tick after waiting at %i FPS',
  async (fps) => {
    const game = dinoGolden.games.find((item) => item.name === 'early-crash');
    postReply = (url) =>
      url.endsWith('/start')
        ? ok({ session_id: 10, seed: game.seed })
        : ok({ score: game.score });
    globalThis.window = new EventTarget();
    window.matchMedia = () => ({ matches: true });
    globalThis.document = new EventTarget();
    let frame;
    globalThis.requestAnimationFrame = (callback) => {
      frame = callback;
      return 1;
    };
    globalThis.cancelAnimationFrame = () => {
      frame = null;
    };
    await mount(
      <UserContext.Provider value={[{ user: { id: 1 } }]}>
        <Dino />
      </UserContext.Provider>,
    );
    await act(async () => button('开始游戏').props.onClick());
    const checkpoint = () => {
      window.dispatchEvent(new Event('pagehide'));
      return listUserPendingReplays(() => localStorage, 1).value[0]?.payload;
    };
    let now = performance.now();
    const advance = () => {
      now += 1000 / fps;
      frame(now);
    };
    for (let i = 0; i < 4 * fps; i++) advance();
    expect(checkpoint()).toBeUndefined();
    if (fps === 60) {
      document.hidden = true;
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      now += 5000;
      document.hidden = false;
    }
    const board = rendered.root.findByProps({
      className: 'dino-board is-running',
    });
    act(() => {
      board.props.onPointerDown({ preventDefault() {}, clientY: 0 });
      board.props.onPointerUp();
    });
    await act(async () => advance());
    expect(sent).toHaveLength(1);
    expect(checkpoint()).toEqual({ session_id: 10, ticks: 1, events: [0, 1] });

    act(() => button('暂停').props.onClick());
    expect(frame).toBeNull();
    act(() => button('继续游戏').props.onClick());
    now = performance.now();
    await act(async () => {
      for (let i = 0; i < 2 * fps && frame; i++) advance();
    });
    expect(sent.slice(1)).toEqual([
      {
        url: '/api/game/dino/finish',
        body: { session_id: 10, ticks: game.ticks, events: game.events },
      },
    ]);
  },
);

const movesKey = 'game-klotski-moves';
const hengdao = {
  session_id: 10,
  difficulty: 3,
  formation: 'hengdao',
  par: 116,
  pieces: previewPieces(3),
  elapsed: 30,
};
const savedSteps = () => JSON.parse(localStorage.getItem(movesKey))?.moves;

function mountKlotski() {
  return mount(<Klotski />, {
    createNodeMock: () => ({
      getBoundingClientRect: () => ({ width: 400, height: 500 }),
    }),
  });
}

function dragPiece(id, positions) {
  const piece = rendered.root
    .findAllByType('button')
    .filter((node) => node.props.onPointerDown)[id];
  const event = { currentTarget: {}, preventDefault() {}, pointerId: 1 };
  act(() => piece.props.onPointerDown({ ...event, clientX: 0, clientY: 0 }));
  const steps = positions.map(([clientX, clientY]) => {
    act(() => piece.props.onPointerMove({ ...event, clientX, clientY }));
    return savedSteps();
  });
  act(() => piece.props.onPointerUp(event));
  return steps;
}

test.each([
  [[80], ['8R']],
  [
    [43, 44, 45, 80],
    ['', '', '', '8R'],
  ],
])(
  'Klotski records one horizontal step for samples %j',
  async (xs, expected) => {
    getReply = () => ok({ session: hengdao });
    await mountKlotski();
    const steps = dragPiece(
      8,
      xs.map((x) => [x, 0]),
    );
    expect(steps).toEqual(expected);
    expect(savedSteps()).toBe('8R');
    act(() => button('撤销').props.onClick());
    expect(savedSteps()).toBe('');
    expect(button('撤销').props.disabled).toBe(true);
  },
);

test('Klotski only counts a deliberate vertical reversal', async () => {
  getReply = () =>
    ok({
      session: {
        ...hengdao,
        difficulty: 1,
        formation: 'jiangyong',
        par: 90,
        pieces: previewPieces(1),
      },
    });
  await mountKlotski();
  expect(
    dragPiece(2, [
      [0, -80],
      [0, -48],
      [0, -40],
    ]),
  ).toEqual(['2U', '2U', '2U2D']);
  expect(savedSteps()).toBe('2U2D');
});

test('Klotski ignores blocked steps and stops at the move limit', async () => {
  info.max_moves = 1;
  getReply = () => ok({ session: hengdao });
  await mountKlotski();
  expect(dragPiece(0, [[0, 80]])).toEqual(['']);
  expect(
    dragPiece(8, [
      [80, 0],
      [0, 0],
    ]),
  ).toEqual(['8R', '8R']);
  expect(sent).toHaveLength(0);
});

test('Klotski submits the winning step once even with more pointer moves', async () => {
  const pieces = previewPieces(3);
  // 与服务端结算测试相同的残局：底部出口空两格，曹操只需下移一步。
  pieces[0].y = 2;
  pieces[1].y = 0;
  pieces[6].y = 1;
  pieces[7].y = 1;
  getReply = () => ok({ session: { ...hengdao, pieces } });
  const pending = deferred();
  postReply = () => pending.promise;
  await mountKlotski();
  dragPiece(0, [
    [0, 56],
    [0, 57],
    [0, 80],
  ]);
  await act(async () => pending.resolve(await ok({ score: 3 })));
  expect(sent).toEqual([
    {
      url: '/api/game/klotski/finish',
      body: { session_id: 10, moves: '0D' },
    },
  ]);
});

test('Klotski preserves moves through failed reads and resumes the same board', async () => {
  const overlapping = previewPieces(3);
  overlapping[9].x = overlapping[8].x;
  const saved = JSON.stringify({ session_id: 10, moves: '8R' });
  localStorage.setItem(movesKey, saved);
  getReply = () => Promise.reject(new Error('offline'));
  await mountKlotski();
  for (const next of [
    () => ok({}),
    () => ok({ session: { ...hengdao, pieces: [] } }),
    () => ok({ session: { ...hengdao, pieces: overlapping } }),
    () => Promise.reject({ response: { status: 429 } }),
    () => ok({ session: hengdao }),
  ]) {
    expect(button('开始游戏')).toBeUndefined();
    expect(
      rendered.root.findByProps({ kind: 'error' }).props.children,
    ).toContain('无法读取上次对局');
    expect(localStorage.getItem(movesKey)).toBe(saved);
    getReply = next;
    await act(async () => button('重试').props.onClick());
  }
  expect(reads).toEqual(Array(6).fill('/api/game/klotski/state'));
  expect(button('重试')).toBeUndefined();
  expect(button('开始游戏')).toBeUndefined();
  expect(dragPiece(8, [[-80, 0]])).toEqual(['8R8L']);
  expect(sent).toHaveLength(0);
});

test('Klotski ignores a state response arriving after unmount', async () => {
  const pending = deferred();
  getReply = () => pending.promise;
  await mountKlotski();
  await act(async () => rendered.unmount());
  const saved = JSON.stringify({ session_id: 11, moves: '2U' });
  localStorage.setItem(movesKey, saved);
  await act(async () => pending.resolve(await ok({ session: hengdao })));
  expect(localStorage.getItem(movesKey)).toBe(saved);
  expect(sent).toHaveLength(0);
});

test('Klotski enables start only after a retry confirms an empty session', async () => {
  localStorage.setItem(
    movesKey,
    JSON.stringify({ session_id: 10, moves: '8R' }),
  );
  getReply = () => ok({});
  await mountKlotski();
  const pending = deferred();
  getReply = () => pending.promise;
  await act(async () => button('重试').props.onClick());
  expect(button('开始游戏')).toBeUndefined();
  expect(button('重试')).toBeUndefined();
  await act(async () => pending.resolve(await ok({ session: null })));
  expect(sent).toHaveLength(0);
  expect(savedSteps()).toBe('8R');
  postReply = () => ok({ ...hengdao, session_id: 11 });
  await act(async () => button('开始游戏').props.onClick());
  expect(sent).toEqual([
    { url: '/api/game/klotski/start', body: { difficulty: 1 } },
  ]);
  expect(savedSteps()).toBe('');
});
