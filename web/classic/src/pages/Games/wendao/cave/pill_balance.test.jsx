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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import en from '../../../../i18n/locales/en.json';
import PillBalanceCard from './PillBalanceCard';
import { dailyPuzzleTransport } from '../world/qi_slide';
import {
  canWeigh,
  pillBalanceRequest,
  pillCandidates,
  validPillBalanceView,
} from './pill_balance';

const i18n = i18next.createInstance();
const path = '/api/game/wendao/pill-balance';
const day = '2026-12-29';
const initial = { day, done: false, solves: 0, probes: [] };
const first = { left: [0, 1, 2], right: [3, 4, 5] };
const second = { left: [6], right: [7] };
const one = { ...initial, probes: [{ ...first, result: 'balanced' }] };
const two = {
  ...initial,
  probes: [...one.probes, { ...second, result: 'right' }],
};
const done = {
  ...two,
  done: true,
  solves: 1,
  target: 7,
  pick: 7,
  reward: { exp: 10, herb: 6 },
};
const reply = (view, replayed = false) => ({
  data: { pill_balance_result: view, replayed },
});

test('只按公开读数推导候选，三分法九种情况全部唯一', () => {
  expect(pillCandidates([])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const results = ['left', 'right', 'balanced'];
  for (const [i, result] of results.entries()) {
    const probes = [{ ...first, result }];
    const group = [i * 3, i * 3 + 1, i * 3 + 2];
    expect(pillCandidates(probes)).toEqual(group);
    for (const [j, next] of results.entries()) {
      const history = [
        ...probes,
        { left: [group[0]], right: [group[1]], result: next },
      ];
      expect(pillCandidates(history)).toEqual([group[j]]);
      expect(validPillBalanceView({ ...initial, probes: history })).toBe(true);
    }
  }
});

test('拒绝非法盘、矛盾记录、进度倒退、提前揭晓和虚假奖励', () => {
  for (const invalid of [
    { left: [], right: [] },
    { left: [1], right: [1] },
    { left: [1, 1], right: [2, 3] },
    { left: [1], right: [2, 3] },
    { left: [-0], right: [1] },
    { left: [0], right: [9] },
    { left: [null], right: [1] },
    { left: [0, 1, 2, 3, 4], right: [5, 6, 7, 8, 9] },
  ])
    expect(canWeigh(invalid, [])).toBe(false);
  expect(canWeigh({ left: [0, 1, 2, 3], right: [4, 5, 6, 7] }, [])).toBe(true);
  expect(canWeigh({ left: [4, 5, 3], right: [1, 0, 2] }, one.probes)).toBe(
    false,
  );
  expect(canWeigh({ left: [1], right: [2] }, two.probes)).toBe(false);
  for (const bad of [
    { day: '2026-02-30' },
    { solves: -1 },
    { target: 0 },
    { seed: 'private' },
    { pick: 0 },
    { reward: {} },
    { probes: [{ ...first, result: 'unknown' }] },
    { probes: [{ ...first, result: 'left', target: 1 }] },
    { probes: [...one.probes, { left: [0], right: [1], result: 'left' }] },
    { probes: [...one.probes, ...one.probes] },
    { probes: [...two.probes, ...one.probes] },
  ])
    expect(validPillBalanceView({ ...initial, ...bad })).toBe(false);
  expect(validPillBalanceView(initial, one)).toBe(false);
  expect(validPillBalanceView(one, done)).toBe(false);
  expect(validPillBalanceView(done, two)).toBe(true);
  expect(
    validPillBalanceView(
      { ...done, pick: 0, reward: { exp: 2, herb: 1 } },
      two,
    ),
  ).toBe(true);
  for (const bad of [
    { target: 8 },
    { pick: 8 },
    { solves: 0 },
    { full: true },
    { reward: { exp: 10, herb: 6, coins: 1 } },
  ])
    expect(validPillBalanceView({ ...done, ...bad }, two)).toBe(false);
});

let tree;
let clock;
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  clock?.mockRestore();
  clock = null;
});

function render(props, createNodeMock, id) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <PillBalanceCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

const find = (name) =>
  tree.root.findByProps({ className: 'cv-balance-' + name });
const click = (button) =>
  act(async () => {
    button.props.onClick();
  });
const toggle = () => click(find('toggle'));
const submit = () => click(find('submit'));
const pills = () => find('pills').findAllByType('button');
const select = (n) => act(() => pills()[n].props.onClick());
const mode = (i) =>
  act(() => find('modes').findAllByType('button')[i].props.onClick());
const text = (node) =>
  node
    .findAllByType('p')
    .map((p) => p.children.join(''))
    .join(' ');
function loadPans({ left, right }) {
  mode(0);
  left.forEach(select);
  mode(1);
  right.forEach(select);
}

test('折叠不读盘，移动、移回、满盘、清空和忙碌时都不会误称', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock();
  const props = { get, post };
  render(props);
  expect(get).not.toHaveBeenCalled();
  await toggle();
  expect(get.mock.calls[0][0]).toBe(path);
  expect(pills()).toHaveLength(9);
  expect(pills()[0].props['aria-label']).toContain('Pill 1');
  select(0);
  expect(pills()[0].props['data-location']).toBe('left');
  mode(1);
  select(0);
  expect(pills()[0].props['data-location']).toBe('right');
  select(0);
  expect(pills()[0].props['data-location']).toBe('tray');
  [0, 1, 2, 3, 4].forEach(select);
  expect(pills()[4].props['aria-disabled']).toBe(true);
  expect(pills()[4].props['data-location']).toBe('tray');
  await submit();
  await click(find('actions').findAllByType('button')[0]);
  expect(pills().every((b) => b.props['data-location'] === 'tray')).toBe(true);
  loadPans(first);
  render({ ...props, busy: true });
  expect(find('submit').props.disabled).toBe(true);
  await submit();
  expect(post).not.toHaveBeenCalled();
});

test('后台刷新恢复原丹药焦点，用户移到卡片外后不抢回焦点', async () => {
  const body = {};
  const doc = { body, activeElement: body };
  const pill = { ownerDocument: doc, isConnected: true, focus: mock() };
  const props = { get: async () => ({ data: initial }), post: mock() };
  render(props);
  await toggle();
  for (const destination of [body, {}]) {
    doc.activeElement = pill;
    find('session').props.onFocusCapture({ target: pill });
    render({ ...props, busy: true });
    pill.disabled = pills()[0].props.disabled;
    find('session').props.onBlurCapture({ target: pill });
    doc.activeElement = destination;
    pill.disabled = false;
    render(props);
    expect(pill.focus).toHaveBeenCalledTimes(destination === body ? 1 : 0);
    pill.focus.mockClear();
  }
});

test('两次称量后选丹，方向键移动，键盘提交聚焦候选与战报，双击只写一次', async () => {
  const pending = Promise.withResolvers();
  const post = mock(async () => reply(done))
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(reply(two));
  const onRefresh = mock(async () => true);
  const focus = mock();
  render(
    { get: async () => ({ data: initial }), post, onRefresh },
    ({ props }) => ({
      focus: () => focus(props['aria-label'] ?? props.className),
    }),
  );
  await toggle();
  const buttons = pills().map(() => ({ focus: mock() }));
  const preventDefault = mock();
  find('pills').props.onKeyDown({
    key: 'ArrowUp',
    currentTarget: { querySelectorAll: () => buttons },
    target: buttons[0],
    preventDefault,
  });
  expect(buttons[6].focus).toHaveBeenCalledTimes(1);
  expect(preventDefault).toHaveBeenCalledTimes(1);
  loadPans(first);
  const body = {};
  const keyboard = {
    detail: 0,
    currentTarget: { ownerDocument: { body, activeElement: body } },
  };
  const button = find('submit');
  act(() => {
    button.props.onClick(keyboard);
    button.props.onClick(keyboard);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    path + '/probe',
    pillBalanceRequest(day, first),
  ]);
  expect(pills().every((p) => p.props.disabled)).toBe(true);
  await act(async () => pending.resolve(reply(one)));
  expect(focus.mock.calls.at(-1)[0]).toContain('Pill 7');
  expect(find('scale').props['data-result']).toBe('balanced');
  expect(find('notes').props['aria-live']).toBe('polite');
  expect(text(find('notes'))).toContain('7 · 8 · 9');
  loadPans(first);
  expect(find('submit').props.disabled).toBe(true);
  await click(find('actions').findAllByType('button')[0]);
  loadPans(second);
  await submit();
  expect(post.mock.calls[1].slice(0, 2)).toEqual([
    path + '/probe',
    pillBalanceRequest(day, second),
  ]);
  expect(find('scale').props['data-result']).toBe('right');
  expect(find('notes').findAllByType('li')).toHaveLength(2);
  expect(find('submit').props.disabled).toBe(true);
  expect(onRefresh).not.toHaveBeenCalled();
  select(7);
  await act(async () => {
    const submit = find('submit');
    submit.props.onClick(keyboard);
    submit.props.onClick(keyboard);
  });
  expect(post).toHaveBeenCalledTimes(3);
  expect(post.mock.calls[2].slice(0, 2)).toEqual([
    path + '/settle',
    pillBalanceRequest(day, { pick: 7 }),
  ]);
  expect(focus.mock.calls.at(-1)[0]).toBe('cv-balance-report');
  expect(text(find('report'))).toContain('Pill 8 was heavier');
  expect(text(find('report'))).toContain('+10');
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('503 和断网读回原盘，两个入口重试均沿用请求编号，重放探测再读最新进度', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock()
    .mockImplementationOnce(async () => {
      throw { response: { status: 503 } };
    })
    .mockResolvedValueOnce(reply(one, true))
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    })
    .mockResolvedValueOnce(reply(done, true));
  const onRefresh = mock(async () => true);
  render({ get, post, onRefresh });
  await toggle();
  loadPans(first);
  await submit();
  expect(get).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  expect(find('submit').props.disabled).toBe(false);
  get.mockResolvedValue({ data: two });
  await submit();
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(post.mock.calls[0][1].request_id).toBeTruthy();
  expect(find('notes').findAllByType('li')).toHaveLength(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  select(7);
  await submit();
  expect(onRefresh).not.toHaveBeenCalled();
  await submit();
  expect(post.mock.calls[2][1]).toEqual(post.mock.calls[3][1]);
  expect(post.mock.calls[2][1].request_id).not.toEqual(
    post.mock.calls[0][1].request_id,
  );
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('两次称量分别通知同账号标签页，通知只触发读盘，切号后中止旧请求', async () => {
  const win = globalThis.window;
  const storage = globalThis.localStorage;
  const events = new EventTarget();
  const setItem = mock();
  const account = JSON.stringify({ id: 42 });
  const channel = 'wendao:pill-balance:42';
  const notify = (key, newValue) =>
    events.dispatchEvent(
      Object.assign(new Event('storage'), { key, newValue }),
    );
  globalThis.window = events;
  globalThis.localStorage = { getItem: () => account, setItem };
  try {
    const get = mock(async () => ({ data: initial }));
    const post = mock()
      .mockResolvedValueOnce(reply(one))
      .mockResolvedValueOnce(reply(two));
    const onRefresh = mock();
    render({ get, post, onRefresh }, undefined, 42);
    await toggle();
    loadPans(first);
    await submit();
    loadPans(second);
    await submit();
    expect(setItem.mock.calls).toEqual([
      [channel, JSON.stringify(day + ':1')],
      [channel, JSON.stringify(day + ':2')],
    ]);
    expect(onRefresh).not.toHaveBeenCalled();
    act(() => notify('wendao:pill-balance:43', 'ignored'));
    expect(get).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce({ data: done });
    await act(async () => {
      notify(channel, 'untrusted');
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(2);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(text(find('report'))).toContain('Pill 8 was heavier');
    expect(setItem).toHaveBeenCalledTimes(2);
    act(() => notify('user', JSON.stringify({ id: 43 })));
    expect(get.mock.calls[1][2].signal.aborted).toBe(true);
    expect(
      tree.root.findAllByProps({ className: 'cv-balance-report' }),
    ).toHaveLength(0);
  } finally {
    act(() => tree.unmount());
    tree = null;
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('称量回包丢失后 GET 确认成功，允许直接选第 1 枚并显示鼓励奖', async () => {
  const weighed = { ...initial, probes: [{ ...first, result: 'left' }] };
  const get = mock(async () => ({ data: weighed })).mockResolvedValueOnce({
    data: initial,
  });
  const post = mock(async () =>
    reply({
      ...weighed,
      done: true,
      solves: 1,
      pick: 0,
      target: 2,
      reward: { exp: 2, herb: 1 },
    }),
  ).mockImplementationOnce(async () => {
    throw new Error('timeout');
  });
  render({ get, post });
  await toggle();
  loadPans(first);
  await submit();
  expect(find('scale').props['data-result']).toBe('left');
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  mode(2);
  select(0);
  await submit();
  expect(post.mock.calls[1][1].pick).toBe(0);
  expect(text(find('report'))).toContain('Pill 3 was heavier');
  expect(text(find('report'))).toContain('+2');
});

test('UTC 午夜中止旧请求，拒绝旧日读盘，刷新新日清空选择', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:55Z'));
  const get = mock(async () => ({ data: one }));
  const pending = Promise.withResolvers();
  const post = mock(() => pending.promise);
  render({ get, post });
  await toggle();
  loadPans(second);
  await submit();
  clock.mockReturnValue(Date.parse('2026-12-30T00:00:01Z'));
  await act(async () => pending.resolve(reply(two)));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  expect(get).toHaveBeenCalledTimes(2);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  get.mockResolvedValue({ data: { ...initial, day: '2026-12-30' } });
  await click(find('session').findByType('button'));
  expect(find('notes').findAllByType('li')).toHaveLength(0);
  expect(find('submit').props.disabled).toBe(true);
  await toggle();
  expect(get.mock.calls[2][2].signal.aborted).toBe(true);
});

test('只认自有盘面字段，拒绝继承的战报、稀疏槽位、抛错属性和撤销代理', () => {
  const trap = mock(() => {
    throw Error('unreadable');
  });
  const revoked = Proxy.revocable(done, {});
  revoked.revoke();
  const list = [...done.probes];
  delete list[0];
  Object.setPrototypeOf(
    list,
    Object.create(Array.prototype, { 0: { get: trap } }),
  );
  const inherited = Object.create(done);
  const badReward = Object.create(done.reward);
  for (const key of Object.keys(done.reward)) badReward['fake_' + key] = 0;
  for (const view of [
    inherited,
    { ...done, reward: badReward },
    { ...done, probes: list },
    Object.defineProperty({ ...done }, 'day', { get: trap }),
    revoked.proxy,
  ])
    expect(validPillBalanceView(view)).toBe(false);
  expect(validPillBalanceView(initial, revoked.proxy)).toBe(false);
  expect(trap).not.toHaveBeenCalled();
});

test('不信任继承的登录失效、读盘或结算字段，未核实的重放只读回一次', async () => {
  const get = mock(async () => ({ data: initial })).mockResolvedValueOnce(
    Object.assign(Object.create({ auth: true }), { data: initial }),
  );
  const onRefresh = mock(async () => true);
  const post = mock(async () => ({
    data: Object.create({ pill_balance_result: done, replayed: true }),
  }));
  render({ get, post, onRefresh });
  await toggle();
  mode(2);
  select(7);
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  expect(find('submit').props.disabled).toBe(false);
});

test('接收时固定盘面，之后的属性变化不影响画面或提交锁', async () => {
  const view = structuredClone(initial);
  const props = { get: async () => ({ data: view }) };
  render(props);
  await toggle();
  const trap = mock(() => {
    throw Error('late mutation');
  });
  Object.defineProperty(view, 'done', { get: trap });
  render({ ...props, busy: true });
  expect(find('submit').props.disabled).toBe(true);
  expect(trap).not.toHaveBeenCalled();
});

test('原型上的 pick 不会把称量误发为最终选丹', async () => {
  const post = mock(async () => reply(one));
  render({ get: async () => ({ data: initial }), post });
  await toggle();
  loadPans(first);
  const old = Object.getOwnPropertyDescriptor(Object.prototype, 'pick');
  const trap = mock(() => 4);
  try {
    Object.defineProperty(Object.prototype, 'pick', {
      get: trap,
      configurable: true,
    });
    await submit();
  } finally {
    if (old) Object.defineProperty(Object.prototype, 'pick', old);
    else delete Object.prototype.pick;
  }
  expect(trap).not.toHaveBeenCalled();
  expect(post.mock.calls[0][0]).toBe(path + '/probe');
  expect(post.mock.calls[0][1]).toEqual(pillBalanceRequest(day, first));
  expect(find('notes').findAllByType('li')).toHaveLength(1);
});

test('换日校准失败时焦点回到刷新按钮，401 后不再显示旧盘', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:55Z'));
  const next = Promise.withResolvers();
  const get = mock(() => next.promise).mockResolvedValueOnce({ data: initial });
  const body = {};
  const waiting = {
    ownerDocument: { body, activeElement: body },
    focus: mock(),
  };
  const pending = Promise.withResolvers();
  const post = mock(() => pending.promise);
  const focus = mock();
  render({ get, post }, ({ type, props }) =>
    props.role === 'status' && props.tabIndex === -1
      ? waiting
      : type === 'button' && !props['aria-label'] && !props.className
        ? { focus }
        : null,
  );
  await toggle();
  loadPans(first);
  const target = {
    ownerDocument: { body, activeElement: body },
    isConnected: false,
  };
  find('session').props.onFocusCapture({ target });
  await submit();
  clock.mockReturnValue(Date.parse('2026-12-30T00:00:01Z'));
  await act(async () => pending.resolve(reply(one)));
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  waiting.ownerDocument.activeElement = waiting;
  await act(async () => next.resolve({ data: initial }));
  expect(focus).toHaveBeenCalledTimes(1);
  get.mockResolvedValueOnce({ auth: true });
  await click(find('session').findByType('button'));
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
});

test('法语揭晓明确区分所选丹号与偏重丹号，剩余次数兼容一或两次', async () => {
  const { default: fr } = await import('../../../../i18n/locales/fr.json');
  const locale = i18next.createInstance();
  const t = await locale.init({
    lng: 'fr',
    resources: { fr },
    fallbackLng: false,
  });
  const report = t('games.wendao.pillBalance.reveal', {
    day,
    pick: 1,
    target: 3,
  });
  expect(report).toContain('pilule n° 1');
  expect(report).toContain('pilule n° 3');
  expect(t('games.wendao.pillBalance.probe', { n: 2 })).not.toContain(
    'reste 2',
  );
});

test('左右盘共用同一数组时只取一次槽位，变化的描述符无法伪造两枚丹', () => {
  const read = mock(() => 1).mockReturnValueOnce(0);
  const pan = new Proxy([0], {
    getOwnPropertyDescriptor(object, key) {
      const field = Reflect.getOwnPropertyDescriptor(object, key);
      if (key === '0') field.value = read();
      return field;
    },
  });
  expect(
    validPillBalanceView({
      ...initial,
      probes: [{ left: pan, right: pan, result: 'balanced' }],
    }),
  ).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);
});

test('键盘导航忽略原型上的 Tab，不阻断移出棋盘', async () => {
  render({ get: async () => ({ data: initial }) });
  await toggle();
  const trap = mock(() => {
    throw Error('inherited Tab');
  });
  const old = Object.getOwnPropertyDescriptor(Object.prototype, 'Tab');
  const preventDefault = mock();
  const target = {};
  const node = find('pills');
  try {
    Object.defineProperty(Object.prototype, 'Tab', {
      get: trap,
      configurable: true,
    });
    node.props.onKeyDown({
      key: 'Tab',
      preventDefault,
      target,
      currentTarget: { querySelectorAll: () => [target] },
    });
  } finally {
    if (old) Object.defineProperty(Object.prototype, 'Tab', old);
    else delete Object.prototype.Tab;
  }
  expect(preventDefault).not.toHaveBeenCalled();
  expect(trap).not.toHaveBeenCalled();
});

test('称量请求固定左右盘，选丹保留零值且拒绝不稳定的编号', () => {
  const draft = structuredClone(first);
  const request = pillBalanceRequest(day, draft);
  draft.left[0] = 8;
  expect(request.left).toEqual(first.left);
  expect(request.request_id).toBe('pill-balance:' + day + ':probe:012:345');
  expect(pillBalanceRequest(day, { pick: 0 })).toEqual({
    expected_day: day,
    request_id: 'pill-balance:' + day + ':settle:0',
    pick: 0,
  });
  for (const pick of [-1, NaN, Infinity])
    expect(pillBalanceRequest(day, { pick })).toBeNull();
});

test('丹号 getter 不能让编号和发送值不一致', () => {
  const read = mock(() => 7).mockReturnValueOnce(0);
  const move = Object.defineProperty({}, 'pick', {
    enumerable: true,
    get: read,
  });
  expect(pillBalanceRequest(day, move)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

test('非法动作不发送空请求', async () => {
  const post = mock();
  const transport = dailyPuzzleTransport(null, post, 'pill_balance_result');
  const config = { signal: new AbortController().signal };
  await transport.post(path + '/settle', null, config);
  expect(post).not.toHaveBeenCalled();
});
