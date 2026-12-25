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
const get = mock();
const post = mock();
const ok = (data) => ({ data: { success: true, data } });
const initial = {
  enabled: true,
  balance: 219,
  server_time: 1000,
  rule: { max_bet: 100 },
  round: { id: 10, pot: 1, mine: 0 },
};
const invested = {
  ...initial,
  balance: 120,
  round: { id: 10, pot: 100, mine: 99 },
};
const settled = {
  ...initial,
  balance: 120,
  round: null,
  recent: [
    {
      id: 10,
      pot: 100,
      winner: 'Alice',
      winner_stake: 1,
      payout: 95,
      ticket: 0.5,
      stakes: [
        { amount: 1, winner: true },
        { amount: 99, own: true },
      ],
    },
  ],
};
const nextRound = { ...settled, round: { id: 11, pot: 5, mine: 0 } };

let Jackpot;
let renderer;
let previous;
let poll;
let onKeyDown;
const timers = new Map();

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
  });
  mock.module('../../../helpers', () => ({
    API: { get, post },
    timestamp2string: () => '',
    showError: () => {},
  }));
  mock.module('../common/GameLayout', () => ({
    default: ({ balance, children }) => (
      <div data-balance={balance}>{children}</div>
    ),
  }));
  const Stub = ({ children }) => <>{children}</>;
  const Select = ({ children }) => <select>{children}</select>;
  Select.Option = ({ children, value }) => (
    <option value={value}>{children}</option>
  );
  const Tabs = ({ children }) => <div>{children}</div>;
  Tabs.TabPane = ({ children }) => <div>{children}</div>;
  const Collapse = ({ children }) => <div>{children}</div>;
  Collapse.Panel = ({ children }) => <div>{children}</div>;
  const Radio = ({ children }) => <label>{children}</label>;
  Radio.Group = ({ children }) => <div>{children}</div>;
  const Dropdown = ({ children }) => <>{children}</>;
  Dropdown.Menu = Stub;
  Dropdown.Item = Stub;
  const Modal = ({ visible, children }) =>
    visible ? <div>{children}</div> : null;
  Modal.confirm = () => {};
  const semiPath = require.resolve('@douyinfe/semi-ui');
  globalThis[Symbol.for(`wendao.test.mockSuperset:${semiPath}`)] = false;
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: Stub,
    Badge: Stub,
    Banner: Stub,
    Button: 'button',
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
    Toast: {
      info: () => {},
      success: () => {},
      error: () => {},
      warning: () => {},
    },
    Tooltip: 'div',
    Typography: { Text: Stub, Title: Stub, Paragraph: Stub },
  }));
  ({ default: Jackpot } = await import('./index'));
});

afterAll(async () => {
  const realGameLayout = await import('../common/GameLayout?real');
  mock.module('../common/GameLayout', () => realGameLayout);
});

beforeEach(async () => {
  const body = {};
  const stubs = {
    document: {
      body,
      activeElement: body,
      querySelector: () => null,
      addEventListener() {},
      removeEventListener() {},
    },
    window: {
      addEventListener(type, fn) {
        if (type === 'keydown') onKeyDown = fn;
      },
      removeEventListener() {},
    },
    setInterval(fn) {
      poll = fn;
      return fn;
    },
    clearInterval() {},
    setTimeout(fn, ms) {
      if (ms === 2000) {
        poll = fn;
        return 2000;
      }
      timers.set(ms, fn);
      return ms;
    },
    clearTimeout: (ms) => {
      if (ms !== 2000) timers.delete(ms);
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
  };
  previous = Object.fromEntries(
    Object.keys(stubs).map((k) => [k, globalThis[k]]),
  );
  Object.assign(globalThis, stubs);
  get.mockResolvedValue(ok(initial));
  post.mockResolvedValue(ok(invested));
  await act(async () => {
    renderer = create(
      <I18nextProvider i18n={i18n}>
        <Jackpot />
      </I18nextProvider>,
    );
  });
});

afterEach(() => {
  act(() => renderer.unmount());
  Object.assign(globalThis, previous);
  timers.clear();
  get.mockReset();
  post.mockReset();
});

const input = () => renderer.root.findByType('input').props;
const play = () =>
  renderer.root.findByProps({ className: 'games-play-button' }).props;
const label = () =>
  renderer.root
    .findByProps({ className: 'jackpot-pot-label' })
    .children.join('');

function typeAmount(value) {
  act(() => input().onChange({ target: { value } }));
}

function pressSpace() {
  onKeyDown({ code: 'Space', target: document.body, preventDefault() {} });
}

async function refresh(data) {
  get.mockResolvedValue(ok(data));
  await act(async () => {
    await poll();
  });
}

async function expectLocked() {
  expect(play().disabled).toBe(true);
  expect(input().disabled).toBe(true);
  await act(async () => {
    await play().onClick();
    pressSpace();
  });
  expect(post).not.toHaveBeenCalled();
}

test.each([
  ['10 → 空池', settled, settled],
  ['10 → 空池 → 11', settled, nextRound],
  ['10 → 11', nextRound, nextRound],
])(
  '%s 换轮丢弃旧金额，揭晓结束才可按显示轮号投入',
  async (_, first, current) => {
    typeAmount('99');
    act(() => input().onBlur());
    await act(async () => {
      await play().onClick();
    });
    expect(post.mock.calls[0][1]).toEqual({ round_id: 10, amount: 99 });
    expect(input().value).toBe('1');
    post.mockClear();
    // 尚未失焦的输入也必须随上一轮一起丢弃。
    typeAmount('98');
    await refresh(first);
    expect(input().value).toBe('0.01');
    expect(label()).toBe('上一轮奖池 #10');
    await expectLocked();
    await refresh(current);
    await expectLocked();
    act(() => timers.get(3600)());
    await expectLocked();
    act(() => timers.get(8000)());

    expect(label()).toBe(current.round ? '当前奖池 #11' : '当前奖池');
    expect(play().disabled).toBe(false);
    act(() => input().onBlur());
    expect(input().value).toBe('0.01');
    post.mockResolvedValue(ok(nextRound));
    if (current.round) {
      typeAmount('2.5');
      act(() => input().onBlur());
      await act(async () => {
        pressSpace();
      });
    } else {
      await act(async () => {
        await play().onClick();
      });
    }
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual([
      '/api/game/jackpot/enter',
      current.round
        ? { round_id: 11, amount: 2.5 }
        : { round_id: 0, amount: 0.01 },
    ]);
  },
);

test('提交响应带回开奖结果时保留揭晓，迟到的旧轮轮询不会覆盖它', async () => {
  let finish;
  get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = poll();
  post.mockResolvedValue(ok(nextRound));
  await act(async () => {
    await play().onClick();
  });
  post.mockClear();
  await act(async () => {
    finish(ok(invested));
    await pending;
  });
  expect(label()).toBe('上一轮奖池 #10');
  expect(renderer.root.findByType('div').props['data-balance']).toBe(219);
  expect(input().value).toBe('0.01');
  await expectLocked();
  act(() => timers.get(3600)());
  expect(renderer.root.findByType('div').props['data-balance']).toBe(120);
  act(() => timers.get(8000)());
  expect(label()).toBe('当前奖池 #11');
});

test('空池填写的金额不会带到其他玩家刚开启的一轮', async () => {
  await refresh({ ...initial, round: null });
  typeAmount('99');
  act(() => input().onBlur());
  expect(input().value).toBe('99');
  await refresh(nextRound);
  expect(input().value).toBe('0.01');
  expect(play().disabled).toBe(false);
  expect(post).not.toHaveBeenCalled();
});

test('游戏关闭时点击与背景空格都不能投入', async () => {
  await refresh({ ...initial, enabled: false });
  await expectLocked();
});
