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
import QiSlideCard from './QiSlideCard';
import {
  qiSlideDistance,
  qiSlideRequest,
  replayQiSlide,
  validQiSlideView,
} from './qi_slide';

const day = '2026-12-29';
const initial = [0, 1, 3, 4, 2, 6, 7, 5, 8];
const moves = [1, 4, 7, 8];
const done = {
  day,
  initial,
  par: 4,
  solves: 1,
  done: true,
  steps: 4,
  final: [1, 2, 3, 4, 5, 6, 7, 8, 0],
  reward: { exp: 10 },
};

const start = { day, initial, par: 4, solves: 0, done: false };
const tomorrow = { ...start, day: '2026-12-30', solves: 1, history: done };
const success = { data: { qi_slide_result: done } };
const path = '/api/game/wendao/qi-slide';

test('replays only orthogonal tile moves and finds the four-step solution', () => {
  expect(qiSlideDistance(initial)).toBe(4);
  expect(replayQiSlide(initial, moves)).toEqual(done.final);
  for (const bad of [[-1], [9], [-0], [1.5], ['1'], [0, 0], Array(9)]) {
    expect(replayQiSlide(initial, bad)).toBeNull();
  }
  expect(qiSlideRequest(day, moves)).toEqual({
    request_id: 'qi-slide:2026-12-29:1478',
    expected_day: day,
    moves,
  });
});

test('validates the optimal result and rejects changed fields', () => {
  expect(validQiSlideView(start)).toBe(true);
  expect(validQiSlideView(done, start, moves)).toBe(true);
  expect(validQiSlideView({ ...done, steps: 5 }, start, moves)).toBe(false);
  expect(validQiSlideView({ ...start, par: 5 })).toBe(false);
  expect(
    validQiSlideView({ ...start, initial: [1, 1, 2, 3, 4, 5, 6, 7, 0] }),
  ).toBe(false);
});

test('按行列独立穷举四至八步盘面，校验逆序奇偶、最短解和每个方向的移动', () => {
  const queue = [{ board: done.final, solution: [] }];
  const seen = new Set([done.final.join()]);
  const counts = Array(9).fill(0);
  for (const { board, solution } of queue) {
    const par = solution.length;
    counts[par]++;
    expect(qiSlideDistance(board)).toBe(par);
    expect(validQiSlideView({ ...start, initial: board, par })).toBe(par >= 4);
    if (par >= 4) {
      let inversions = 0;
      board.forEach((value, i) => {
        inversions += board.slice(i + 1).filter((n) => n && n < value).length;
      });
      expect(inversions % 2).toBe(0);
      expect(replayQiSlide(board, solution)).toEqual(done.final);
    }
    const blank = board.indexOf(0);
    for (let i = 0; i < 9; i++) {
      const dx = (i % 3) - (blank % 3);
      const dy = Math.floor(i / 3) - Math.floor(blank / 3);
      const legal = Math.abs(dx) + Math.abs(dy) === 1;
      const next = board.slice();
      [next[i], next[blank]] = [next[blank], next[i]];
      if (par >= 4)
        expect(replayQiSlide(board, [i])).toEqual(legal ? next : null);
      if (!legal || par === 8 || seen.has(next.join())) continue;
      seen.add(next.join());
      queue.push({ board: next, solution: [blank, ...solution] });
    }
  }
  expect(counts).toEqual([1, 2, 4, 8, 16, 20, 39, 62, 116]);
});

test('拒绝畸形、不可解或已完成的初盘以及伪造的终盘、日期、累计和实收', () => {
  for (const board of [
    done.final,
    [2, 1, 3, 4, 5, 6, 7, 8, 0],
    [-0, ...initial.slice(1)],
    [, ...initial.slice(1)],
    [null, ...initial.slice(1)],
    ['0', ...initial.slice(1)],
  ]) {
    expect(validQiSlideView({ ...start, initial: board })).toBe(false);
    expect(replayQiSlide(board, moves)).toBeNull();
  }
  for (const final of [
    {},
    '123456780',
    done.final.map(String),
    [...done.final.slice(0, 8), -0],
  ]) {
    expect(validQiSlideView({ ...done, final }, start, moves)).toBe(false);
  }
  for (const fields of [
    { day: '2026-02-29' },
    { day: tomorrow.day },
    { full: true },
    { solves: 2 },
    { reward: { exp: 11 } },
    { reward: { exp: 10, stone: 1 } },
    { history: done },
    { secret: 1 },
  ])
    expect(validQiSlideView({ ...done, ...fields }, start, moves)).toBe(false);
  expect(validQiSlideView(done, start, [1, 4, 7, 4])).toBe(false);
  expect(validQiSlideView(done, start, [1, 0, ...moves])).toBe(false);
  expect(validQiSlideView(tomorrow, done)).toBe(true);
  expect(validQiSlideView({ ...tomorrow, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validQiSlideView(
      { ...tomorrow, history: { ...done, day: '2026-12-28' } },
      done,
    ),
  ).toBe(false);
  expect(validQiSlideView(start, tomorrow)).toBe(false);
});

const i18n = i18next.createInstance();
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
let tree, clock;
const originals = new Map();
function override(key, value) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, value });
}
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  clock?.mockRestore();
  clock = null;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
  originals.clear();
});

const find = (name) =>
  tree.root.findByProps({ className: 'cv-qi-slide-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'cv-qi-slide-' + name });
const cells = () => find('grid').findAllByType('button');
const click = (button, event) =>
  act(async () => {
    button.props.onClick(event);
  });
const toggle = () => click(find('toggle'));
const solve = () => moves.forEach((i) => act(() => cells()[i].props.onClick()));
function renderCard(props, id, createNodeMock) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        <QiSlideCard {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page, { createNodeMock });
  });
}

test('键盘移动、步数耗尽、撤销和重置都有可用焦点，提交只发一次且聚焦实收', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success);
  const onRefresh = mock(async () => true);
  let focused;
  const focusReceipt = mock();
  renderCard({ get, post, onRefresh }, undefined, ({ props }) => {
    if (props.className === 'cv-qi-slide-board')
      return {
        querySelector: (selector) => ({
          focus: () => {
            focused = selector;
          },
        }),
      };
    if (props.className === 'cv-qi-slide-receipt')
      return { focus: focusReceipt };
    return null;
  });
  expect(get).not.toHaveBeenCalled();
  await toggle();
  expect(get.mock.calls[0][0]).toBe(path);
  expect(focused).toBeUndefined();
  const key = (key) => {
    const cell = cells().find((c) => c.props.tabIndex === 0);
    expect(cell.props.disabled).toBe(false);
    act(() => cell.props.onKeyDown({ key, preventDefault() {} }));
  };
  key('ArrowLeft');
  expect(focused).toBeUndefined();
  key('Enter');
  expect(focused).toBe("[data-cell='0']");
  key(' ');
  key('ArrowRight');
  key('ArrowLeft');
  expect(cells().every((c) => c.props.disabled)).toBe(true);
  expect(find('submit').props.disabled).toBe(true);
  expect(focused).toBe('.cv-qi-slide-undo');
  await click(find('undo'));
  expect(focused).toBe("[data-cell='0']");
  expect(cells()[0].props.disabled).toBe(false);
  await click(find('actions').findAllByType('button')[1]);
  expect(focused).toBe("[data-cell='1']");
  expect(cells().map((c) => Number(c.children[0] || 0))).toEqual(initial);
  key('ArrowRight');
  await click(find('undo'));
  expect(focused).toBe("[data-cell='1']");
  for (const direction of [
    'ArrowRight',
    'ArrowDown',
    'ArrowDown',
    'ArrowRight',
  ])
    key(direction);
  expect(focused).toBe('.cv-qi-slide-submit');
  const button = find('submit');
  expect(button.props.disabled).toBe(false);
  const body = {};
  const event = {
    detail: 0,
    currentTarget: { ownerDocument: { body, activeElement: body } },
  };
  await act(async () => {
    button.props.onClick(event);
    button.props.onClick(event);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0].slice(0, 2)).toEqual([
    path + '/solve',
    qiSlideRequest(day, moves),
  ]);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(focusReceipt).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(JSON.stringify(tree.toJSON())).not.toContain('games.wendao.qiSlide.');
});

test('异常回包只读回，重试沿用编号，等待时已移开的焦点不被夺回', async () => {
  const get = mock(async () => ({ data: start }));
  const post = mock(async () => success).mockResolvedValueOnce({
    data: { qi_slide_result: { ...done, final: {} } },
  });
  const focus = mock();
  renderCard({ get, post }, undefined, ({ props }) =>
    props.className === 'cv-qi-slide-receipt' ? { focus } : null,
  );
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(all('receipt')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('games.wendao.qiSlide.retry'),
  );
  await click(find('submit'), {
    detail: 0,
    currentTarget: { ownerDocument: { body: {}, activeElement: {} } },
  });
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
  expect(all('receipt')).toHaveLength(1);
  expect(focus).not.toHaveBeenCalled();
});

test.each([
  [41, 42],
  [42, 41],
])(
  '跨页切号 %i → %i 时拒绝旧提交，忽略其他存储区和账号的通知',
  async (oldId, newId) => {
    const win = new EventTarget();
    const user = (id) => JSON.stringify({ id });
    const setItem = mock();
    const local = { getItem: () => user(41), setItem };
    override('window', win);
    override('localStorage', local);
    const storage = (key, storageArea = local) =>
      win.dispatchEvent(
        Object.assign(new Event('storage'), {
          key,
          storageArea,
          oldValue: user(oldId),
          newValue: user(newId),
        }),
      );
    const request = Promise.withResolvers();
    const post = mock(() => request.promise);
    const get = mock(async () => ({ data: start }));
    const onRefresh = mock(async () => true);
    renderCard({ get, post, onRefresh }, 41);
    await toggle();
    act(() => {
      storage('user', {});
      storage('wendao:qi-slide:42');
      storage('wendao:qi-slide:41', {});
    });
    expect(get).toHaveBeenCalledTimes(1);
    solve();
    await click(find('submit'));
    act(() => {
      storage('user');
    });
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await act(async () => request.resolve(success));
    expect(all('session')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    await toggle();
    await toggle();
    get.mockResolvedValueOnce({ data: done });
    await act(async () => {
      storage('wendao:qi-slide:41');
    });
    expect(get).toHaveBeenCalledTimes(3);
    expect(find('receipt').children[0]).toContain('+10');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    renderCard({ get, post, onRefresh }, 42);
    expect(onRefresh.mock.calls[0][0].signal.aborted).toBe(true);
    expect(find('toggle').props['aria-expanded']).toBe(false);
  },
);

test('旧 GET 的 401 先于午夜定时器到达，拒绝过期盘面，当日 401 仍然失效', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: start })).mockReturnValueOnce(
    request.promise,
  );
  renderCard({ get });
  await toggle();
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => request.resolve({ auth: true }));
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  expect(all('board')).toHaveLength(0);
  get.mockResolvedValueOnce({ data: tomorrow });
  await click(find('session').findByType('button'));
  expect(all('board')).toHaveLength(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  await toggle();
  get.mockResolvedValueOnce({ auth: true });
  await toggle();
  expect(all('session')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
});

test('跨日 POST 401 只重读新盘，折叠后离线重开保留战报的 UTC 日期', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: tomorrow })).mockResolvedValueOnce({
    data: start,
  });
  const post = mock(() => request.promise);
  const onRefresh = mock(async () => true);
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => request.reject({ response: { status: 401 } }));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(all('board')).toHaveLength(1);
  await toggle();
  clock.mockReturnValue(Date.parse('2027-01-02T10:00:00Z'));
  get.mockRejectedValueOnce(new Error('offline'));
  await toggle();
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(all('board')).toHaveLength(0);
  expect(post).toHaveBeenCalledTimes(1);
});

test('折叠后排队的旧 storage 事件不会清除已签收的离线战报', async () => {
  const win = new EventTarget();
  const listen = spyOn(win, 'addEventListener');
  const local = { getItem: () => JSON.stringify({ id: 41 }), setItem: mock() };
  override('window', win);
  override('localStorage', local);
  const get = mock(async () => ({ data: done }));
  try {
    renderCard({ get }, 41);
    await toggle();
    const [, onStorage] = listen.mock.calls.find(
      ([event]) => event === 'storage',
    );
    await toggle();
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    act(() => onStorage({ storageArea: local, key: null }));
    get.mockRejectedValueOnce(new Error('offline'));
    await toggle();
    expect(find('receipt').children[0]).toContain(day + ' UTC');
    expect(all('board')).toHaveLength(0);
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    listen.mockRestore();
  }
});

test('只认自有盘面字段，拒绝继承的战报、稀疏槽位、抛错属性和撤销代理', () => {
  const trap = mock(() => {
    throw Error('unreadable');
  });
  const revoked = Proxy.revocable(done, {});
  revoked.revoke();
  const list = [...done.initial];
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
    { ...done, initial: list },
    Object.defineProperty({ ...done }, 'day', { get: trap }),
    revoked.proxy,
  ])
    expect(validQiSlideView(view)).toBe(false);
  expect(validQiSlideView(start, revoked.proxy)).toBe(false);
  expect(trap).not.toHaveBeenCalled();
});

test('不信任继承的登录失效、读盘或结算字段，未核实的重放只读回一次', async () => {
  const get = mock(async () => ({ data: start })).mockResolvedValueOnce(
    Object.assign(Object.create({ auth: true }), { data: start }),
  );
  const onRefresh = mock(async () => true);
  const post = mock(async () => ({
    data: Object.create({ qi_slide_result: done, replayed: true }),
  }));
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  expect(find('submit').props.disabled).toBe(false);
});

test('接收时固定盘面，之后的属性变化不影响画面或提交锁', async () => {
  const view = structuredClone(start);
  const props = { get: async () => ({ data: view }) };
  renderCard(props);
  await toggle();
  const trap = mock(() => {
    throw Error('late mutation');
  });
  Object.defineProperty(view, 'done', { get: trap });
  renderCard({ ...props, busy: true });
  expect(find('submit').props.disabled).toBe(true);
  expect(trap).not.toHaveBeenCalled();
});

test('UTC 换日后接续棋盘焦点，刷新时不抢卡片外的焦点', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:55Z'));
  const doc = new EventTarget();
  override('document', doc);
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const first = { ownerDocument, focus: mock() };
  const waiting = { ownerDocument, focus: mock() };
  const pending = Promise.withResolvers();
  const get = mock(() => pending.promise).mockResolvedValueOnce({
    data: start,
  });
  renderCard({ get }, undefined, ({ props }) => {
    if (props.role === 'status' && props.tabIndex === -1) return waiting;
    if (props.className === 'cv-qi-slide-session')
      return { querySelector: () => first };
    return null;
  });
  await toggle();
  find('session').props.onFocusCapture({
    target: { ownerDocument, isConnected: false },
  });
  clock.mockReturnValue(Date.parse(tomorrow.day + 'T00:00:01Z'));
  await act(async () => doc.dispatchEvent(new Event('visibilitychange')));
  expect(waiting.focus).toHaveBeenCalledTimes(1);
  ownerDocument.activeElement = waiting;
  await act(async () =>
    pending.resolve({ data: { ...start, day: tomorrow.day } }),
  );
  expect(first.focus).toHaveBeenCalledTimes(1);
  ownerDocument.activeElement = {};
  renderCard({ get, busy: true });
  renderCard({ get });
  expect(first.focus).toHaveBeenCalledTimes(1);
});

test('窄屏长标题与每日徽章各占一行，不让标题挤掉奖励文本', async () => {
  const css = await Bun.file(new URL('./qi_slide.css', import.meta.url)).text();
  const { parse } = await import('postcss');
  const sheet = parse(css);
  const layout = {};
  sheet.walkRules((rule) => {
    if (
      rule.selector.endsWith('.cv-qi-slide-toggle') ||
      rule.selector === '.cv-qi-slide-toggle span'
    )
      rule.walkDecls((d) => {
        layout[d.prop] = d.value;
      });
  });
  expect(layout['grid-template-columns']).toBe('minmax(0, 1fr) auto');
  expect(layout['grid-column']).toBe('1');
});

test('三款每日谜题法语修为单位与实收一致，不误译成文化', async () => {
  const { default: fr } = await import('../../../../i18n/locales/fr.json');
  const words = fr.translation;
  for (const puzzle of ['qiSlide', 'runeNonogram']) {
    for (const field of ['daily', 'full', 'won']) {
      expect(words['games.wendao.' + puzzle + '.' + field]).toMatch(
        /\bcultivation\b/i,
      );
    }
  }
  expect(words['games.wendao.pillBalance.reward']).toMatch(/\bcultivation\b/i);
});

test.each(['get', 'post'])(
  '折叠后忽略迟到的 %s，不再取回包字段',
  async (method) => {
    const pending = Promise.withResolvers();
    const read = mock(Reflect.getOwnPropertyDescriptor);
    const get = mock(async () => ({ data: start }));
    if (method === 'get') get.mockReturnValueOnce(pending.promise);
    renderCard({ get, post: () => pending.promise });
    await toggle();
    if (method === 'post') {
      solve();
      await click(find('submit'));
    }
    await toggle();
    await act(async () =>
      pending.resolve(new Proxy(success, { getOwnPropertyDescriptor: read })),
    );
    expect(read).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledTimes(1);
  },
);

test('键盘导航忽略原型上的 Tab，不阻断移出棋盘', async () => {
  renderCard({ get: async () => ({ data: start }) });
  await toggle();
  const trap = mock(() => {
    throw Error('inherited Tab');
  });
  const old = Object.getOwnPropertyDescriptor(Object.prototype, 'Tab');
  const preventDefault = mock();
  const target = {};
  const node = cells()[1];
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

test('提交校验只使用手顺快照，失效的手顺不能使回执校验抛错', () => {
  const source = Proxy.revocable(moves, {});
  source.revoke();
  expect(validQiSlideView(done, start, source.proxy)).toBe(false);
  const read = mock(() => {
    throw Error('unexpected second read');
  });
  const steps = new Proxy(moves, {
    get(target, key) {
      return key === 'length' ? read() : target[key];
    },
  });
  expect(validQiSlideView(done, start, steps)).toBe(true);
  expect(read).not.toHaveBeenCalled();
});

test('玉盘请求编号与实际手顺共用提交时的值', () => {
  const draft = [...moves];
  const request = qiSlideRequest(day, draft);
  draft[0] = 8;
  expect(request.moves).toEqual(moves);
  expect(request.request_id).toBe('qi-slide:' + day + ':1478');
  for (const bad of [-1, NaN, Infinity])
    expect(qiSlideRequest(day, [bad, ...moves.slice(1)])).toBeNull();
});

test('读盘失败只认自有的 401 状态，首次错误可重试', async () => {
  const get = mock(async () => {
    throw { response: { status: 401 } };
  }).mockImplementationOnce(async () => {
    throw { response: Object.create({ status: 401 }) };
  });
  renderCard({ get });
  await toggle();
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('games.wendao.qiSlide.retry'),
  );
  await click(find('session').findByType('button'));
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
  expect(all('board')).toHaveLength(0);
});

test('提交失败的异常响应属性不可读时仍只通过 GET 核实实收', async () => {
  const read = mock(() => {
    throw Error('unreadable status');
  });
  const response = Object.defineProperty({}, 'status', { get: read });
  const get = mock()
    .mockResolvedValueOnce({ data: start })
    .mockResolvedValueOnce({ data: done });
  const post = mock(async () => {
    throw { response };
  });
  const onRefresh = mock(async () => true);
  renderCard({ get, post, onRefresh });
  await toggle();
  solve();
  await click(find('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  expect(read).not.toHaveBeenCalled();
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(find('receipt').children[0]).toContain(day + ' UTC');
});

test('跨日读盘时保留历史战报，焦点只交给加载提示', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(tomorrow.day + 'T23:59:50Z'),
  );
  const doc = new EventTarget();
  override('document', doc);
  const pending = Promise.withResolvers();
  const get = mock(() => pending.promise).mockResolvedValueOnce({
    data: tomorrow,
  });
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const receipt = { ownerDocument, focus: mock() };
  const waiting = { ownerDocument, focus: mock() };
  renderCard({ get }, undefined, ({ type, props }) => {
    if (props.role === 'status' && props.tabIndex === -1)
      return type === 'p' ? waiting : receipt;
    return null;
  });
  await toggle();
  find('session').props.onFocusCapture({
    target: { ownerDocument, isConnected: false },
  });
  clock.mockReturnValue(Date.parse('2026-12-31T00:00:01Z'));
  await act(async () => doc.dispatchEvent(new Event('visibilitychange')));
  expect(find('receipt').children[0]).toContain(day + ' UTC');
  expect(receipt.focus).not.toHaveBeenCalled();
  expect(waiting.focus).toHaveBeenCalledTimes(1);
});
