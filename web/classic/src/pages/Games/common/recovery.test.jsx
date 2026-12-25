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
const info = { balance: 10, symbol: '币' };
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
  StageMessage: () => null,
}));
mock.module('./skill', () => ({
  SkillSide: () => null,
  GameClock: () => null,
  playSkillFeedback: () => {},
  skillResultMessage: () => '',
}));
mock.module('./LocalBest', () => ({ localBestNote: () => '' }));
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
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  ({ SectTextProvider } = await import('../sect/parts'));
  ({ useStepPuzzle } = await import('./useStepPuzzle'));
  ({ usePvpRoom } = await import('./pvp/usePvpRoom'));
  ({ default: Sokoban } = await import('../sokoban'));
  ({ default: DuelRun } = await import('../wendao/duel/DuelRun'));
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
};

beforeEach(() => {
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

async function mount(element) {
  await act(async () => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <SectTextProvider>{element}</SectTextProvider>
      </I18nextProvider>,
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
  expect(JSON.parse(localStorage.getItem('game-sokoban-v1:7'))).toEqual({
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
  expect(localStorage.getItem('game-sokoban-v1:7')).toBeNull();
});

test('Sokoban keeps another session when the submitted session is cleared', async () => {
  const session7 = {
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
  const session8 = { ...session7, session_id: 8 };
  localStorage.setItem(
    'game-sokoban-v1',
    JSON.stringify({ session_id: 7, moves: 'R' }),
  );
  localStorage.setItem(
    'game-sokoban-v1:8',
    JSON.stringify({ session_id: 8, moves: 'R' }),
  );
  getReply = () => ok({ session: session7 });
  postReply = () => ok({ balance: 11, progress: {}, best_score: 1 });
  await mount(<Sokoban />);
  const submit = rendered.root
    .findAllByType('button')
    .find((node) => node.props.children === '提交成绩');
  await act(async () => submit.props.onClick());
  expect(localStorage.getItem('game-sokoban-v1:7')).toBeNull();
  expect(localStorage.getItem('game-sokoban-v1')).toBeNull();
  expect(JSON.parse(localStorage.getItem('game-sokoban-v1:8'))).toEqual({
    session_id: 8,
    moves: 'R',
  });

  await act(async () => rendered.unmount());
  getReply = () => ok({ session: session8 });
  await mount(<Sokoban />);
  const retry = rendered.root
    .findAllByType('button')
    .find((node) => node.props.children === '提交成绩');
  await act(async () => retry.props.onClick());
  expect(sent.at(-1).body).toMatchObject({ session_id: 8, moves: 'R' });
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

test('duel start retry preserves its request id and original target', async () => {
  let attempts = 0;
  postReply = (url) => {
    if (!url.endsWith('/start')) return ok({});
    attempts += 1;
    if (attempts <= 2) return Promise.reject(new Error('lost answer'));
    return ok({ duel: { seed: 1, token: 'fight-1' }, replayed: true });
  };
  await mount(<DuelRun kind='trial' id='tianjian' onDone={() => {}} />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  const first = sent.filter(({ url }) => url.endsWith('/start'));
  expect(first).toHaveLength(2);
  expect(first[1].body).toEqual(first[0].body);
  const retry = rendered.root
    .findAllByType('button')
    .find((node) => node.props.children === '重试');
  expect(retry).toBeDefined();
  await act(async () => retry.props.onClick());
  const requests = sent.filter(({ url }) => url.endsWith('/start'));
  expect(requests).toHaveLength(3);
  expect(requests[2].body).toEqual(requests[0].body);
  expect(requests[0].body.request_id).toBeTruthy();
  expect(fightProps.seed).toBe(1);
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
