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
import { USER_DATA_EVENT } from '../../../../helpers/data';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import FourPalaceCard from './FourPalaceCard';
import { validFourPalaceView, fourPalaceConflicts } from './four_palace';

const i18n = i18next.createInstance();
const day = '2026-12-25';
const path = '/api/game/wendao/four-palace';
const clues = [
  [1, 2, 0, 0],
  [0, 4, 0, 0],
  [2, 0, 0, 0],
  [0, 0, 2, 3],
];
const initial = { day, clues, done: false, solves: 0 };
const grid = [
  [1, 2, 3, 4],
  [3, 4, 1, 2],
  [2, 3, 4, 1],
  [4, 1, 2, 3],
];
const wrong = [[1, 2, 4, 4], ...grid.slice(1)];
const done = {
  ...initial,
  done: true,
  solves: 1,
  reward: { exp: 10 },
};
const miss = {
  ...initial,
  conflicts: {
    rows: [true, false, false, false],
    columns: [false, false, true, false],
    boxes: [false, true, false, false],
  },
  retryable: true,
};
const next = {
  ...initial,
  day: '2026-12-26',
  clues: clues.map((row) => row.map((n) => (n ? (n % 4) + 1 : 0))),
  solves: 1,
  history: done,
};
const success = { data: { four_palace_result: done } };
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en, fr }, initImmediate: false }),
);
afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('en');
});

function render(element, id) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider value={id === undefined ? [] : [{ user: { id } }]}>
        {element}
      </UserContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}
const byClass = (name) =>
  tree.root.findByProps({ className: 'jn-palace-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'jn-palace-' + name });
const choices = () => byClass('choices').findAllByType('button');
const cells = () => byClass('grid').findAllByType('button');
const click = (button) =>
  act(async () => {
    button.props.onClick();
  });
const key = (pos, key) => {
  const preventDefault = mock();
  act(() => cells()[pos].props.onKeyDown({ key, preventDefault }));
  expect(preventDefault).toHaveBeenCalledTimes(1);
};
const chooseAll = (values) => {
  act(() =>
    values.flat().forEach((n, pos) => {
      if (!clues.flat()[pos])
        cells()[pos].props.onKeyDown({ key: String(n), preventDefault() {} });
    }),
  );
};
async function open(props, id) {
  render(<FourPalaceCard {...props} />, id);
  await click(byClass('toggle'));
}

test('只接受合法题面、相同已知格和与提交一致的行列宫反馈', () => {
  expect(validFourPalaceView(initial)).toBe(true);
  const shared = [grid[0], grid[1], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const answer of [grid, [grid[0], grid[1], grid[3], grid[2]]]) {
    expect(
      validFourPalaceView(
        { ...done, clues: shared },
        { ...initial, clues: shared },
        answer,
      ),
    ).toBe(true);
  }
  expect(validFourPalaceView(done, initial, grid)).toBe(true);
  expect(validFourPalaceView(miss, initial, wrong)).toBe(true);
  expect(validFourPalaceView(done, miss, grid)).toBe(true);
  expect(validFourPalaceView(next, done)).toBe(true);
  expect(validFourPalaceView(next, initial)).toBe(true);
  expect(validFourPalaceView(initial, done)).toBe(false);
  expect(validFourPalaceView(miss, initial)).toBe(false);
  expect(validFourPalaceView(miss, initial, grid)).toBe(false);
  expect(validFourPalaceView(done, initial, wrong)).toBe(false);
  expect(
    validFourPalaceView({ ...miss, retryable: false }, initial, wrong),
  ).toBe(false);
  expect(
    validFourPalaceView(
      {
        ...miss,
        conflicts: { ...miss.conflicts, boxes: [false, false, false, false] },
      },
      initial,
      wrong,
    ),
  ).toBe(false);
  expect(validFourPalaceView({ ...next, history: undefined }, done)).toBe(
    false,
  );
  expect(validFourPalaceView({ ...initial, clues: next.clues }, initial)).toBe(
    false,
  );
  expect(
    validFourPalaceView(
      done,
      initial,
      grid.map((row) => row.map((n) => (n % 4) + 1)),
    ),
  ).toBe(false);
  expect(validFourPalaceView(done, initial, clues)).toBe(false);
  for (const bad of [
    { ...initial, day: '2026-02-30' },
    { ...initial, solution: grid },
    { ...initial, detail: 'private' },
    { ...initial, clues: grid },
    { ...initial, clues: clues.slice(1) },
    { ...initial, clues: [[1, 2, 0, 0, 0], ...clues.slice(1)] },
    ...[null, -0, -1, 5, 1.2, '1', 2, 4].map((n) => ({
      ...initial,
      clues: [[n, 2, 0, 0], ...clues.slice(1)],
    })),
    { ...done, reward: { exp: 11 } },
    { ...done, reward: { exp: 10, coin: 1 } },
    { ...done, full: true },
    { ...done, history: done },
    { ...next, history: { ...done, day: '2026-12-24' } },
  ])
    expect(validFourPalaceView(bad)).toBe(false);
  expect(fourPalaceConflicts(wrong)).toEqual({
    cells: new Set([2, 3, 10]),
    conflicts: miss.conflicts,
  });
  const latin = [
    [1, 2, 3, 4],
    [2, 3, 4, 1],
    [3, 4, 1, 2],
    [4, 1, 2, 3],
  ];
  expect(fourPalaceConflicts(latin).conflicts).toEqual({
    rows: [false, false, false, false],
    columns: [false, false, false, false],
    boxes: [true, true, true, true],
  });
});

test('折叠零请求，方向键选格，预填不可改，数字键与触控共用实时冲突和清空', async () => {
  const get = mock(async () => ({ data: initial }));
  render(<FourPalaceCard get={get} />);
  expect(get).not.toHaveBeenCalled();
  await click(byClass('toggle'));
  expect(get.mock.calls[0][0]).toBe(path);
  expect(cells()).toHaveLength(16);
  expect(cells()[2].props.tabIndex).toBe(0);
  expect(byClass('submit').props.disabled).toBe(true);
  key(2, 'ArrowLeft');
  expect(cells()[1].props['aria-pressed']).toBe(true);
  expect(choices().every((b) => b.props.disabled)).toBe(true);
  key(1, 'Backspace');
  key(1, '3');
  expect(cells()[1].children).toEqual(['2']);
  key(1, 'ArrowRight');
  key(2, 'ArrowDown');
  expect(cells()[6].props.tabIndex).toBe(0);
  key(6, 'ArrowUp');
  key(2, '1');
  expect(cells()[2].props['aria-invalid']).toBe(true);
  expect(cells()[0].props['aria-invalid']).toBe(true);
  expect(cells()[1].props['aria-invalid']).toBe(false);
  key(2, 'Backspace');
  expect(all('conflicts')).toHaveLength(0);
  await click(cells()[3]);
  await click(choices()[3]);
  expect(cells()[3].children).toEqual(['4']);
  await click(byClass('clear'));
  expect(cells()[3].children.join('')).toBe('');
  expect(initial.clues[0]).toEqual([1, 2, 0, 0]);
});

test('失败后改一格即可重试，双击和语言切换期间只提交一次', async () => {
  const get = mock(async () => ({ data: initial }));
  const request = Promise.withResolvers();
  const post = mock(() => request.promise).mockResolvedValueOnce({
    data: { four_palace_result: miss },
  });
  const onRefresh = mock(async () => true);
  await open({ get, post, onRefresh });
  chooseAll(wrong);
  expect(byClass('conflicts').children.join('')).toContain(
    'Repeated in columns 3',
  );
  await click(byClass('submit'));
  expect(onRefresh).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
  expect(byClass('status').findByType('p').children.join('')).toContain(
    'try again',
  );
  key(2, '3');
  expect(all('conflicts')).toHaveLength(0);
  expect(byClass('status').findAllByType('p')).toHaveLength(0);
  const submit = byClass('submit').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(cells().every((cell) => cell.props.disabled)).toBe(true);
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][0]).toBe(path + '/solve');
  expect(post.mock.calls[1][1]).toEqual({
    expected_day: day,
    grid,
    request_id: expect.any(String),
  });
  expect(post.mock.calls[1][1].request_id).not.toBe(
    post.mock.calls[0][1].request_id,
  );
  await act(async () => {
    await i18n.changeLanguage('fr');
  });
  await act(async () => request.resolve(success));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
  expect(byClass('hit').children.join('')).toBe(
    i18n.t('games.wendao.fourPalace.won', { day, exp: 10 }),
  );
});

test('无效回包和断网只读回，重试沿用编号，已确认的结果只同步一次', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock(async () => ({ network: true })).mockResolvedValueOnce({
    data: { four_palace_result: miss },
  });
  const onRefresh = mock(async () => true);
  await open({ get, post, onRefresh });
  chooseAll(grid);
  await click(byClass('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(all('conflicts')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' })).toBeTruthy();
  expect(onRefresh).not.toHaveBeenCalled();
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('submit'));
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(all('board')).toHaveLength(0);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('离线重开时保留昨日实收的日期，不能误报今日已解阵', async () => {
  const get = mock(async () => ({ network: true })).mockResolvedValueOnce({
    data: next,
  });
  await open({ get });
  await click(byClass('toggle'));
  await click(byClass('toggle'));
  expect(tree.root.findByProps({ role: 'alert' })).toBeTruthy();
  const receipt = byClass('hit').children.join('');
  expect(receipt).not.toContain('today');
  expect(receipt).toContain(done.day);
  expect(receipt).toContain('+10');
});

test('容量不足可刷新，外层忙碌时不能填数', async () => {
  const get = mock(async () => ({ data: initial })).mockResolvedValueOnce({
    data: { ...initial, full: true },
  });
  const post = mock();
  await open({ get, post, busy: true });
  expect(all('board')).toHaveLength(0);
  await click(byClass('session').findByType('button'));
  expect(choices().every((button) => button.props.disabled)).toBe(true);
  expect(post).not.toHaveBeenCalled();
});

test('折叠、卸载后丢弃迟到回包', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock();
  await open({ get, post, onRefresh });
  chooseAll(grid);
  await click(byClass('submit'));
  await click(byClass('toggle'));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => request.resolve(success));
  expect(onRefresh).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledTimes(1);
  const read = Promise.withResolvers();
  get.mockReturnValueOnce(read.promise);
  await click(byClass('toggle'));
  act(() => tree.unmount());
  expect(get.mock.calls[1][2].signal.aborted).toBe(true);
  await act(async () => read.resolve({ data: done }));
  expect(onRefresh).not.toHaveBeenCalled();
});

test('同标签切号立即失效，异号通知不读盘，迟到结算不可刷新新账号', async () => {
  const win = globalThis.window;
  const storage = globalThis.localStorage;
  const events = new EventTarget();
  globalThis.window = events;
  let id = 41;
  globalThis.localStorage = { getItem: () => JSON.stringify({ id }) };
  const get = mock(async () => ({ data: initial }));
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const onRefresh = mock();
  const props = { get, post, onRefresh };
  try {
    await open(props, id);
    act(() =>
      events.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'wendao:four-palace:99' }),
      ),
    );
    expect(get).toHaveBeenCalledTimes(1);
    chooseAll(grid);
    await click(byClass('submit'));
    act(() => {
      id = 42;
      events.dispatchEvent(new Event(USER_DATA_EVENT));
      id = 41;
      events.dispatchEvent(new Event(USER_DATA_EVENT));
    });
    await act(async () => request.resolve(success));
    expect(all('board')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(tree.root.findByProps({ role: 'alert' })).toBeTruthy();
    id = 42;
    await open(props, id);
    chooseAll(grid);
    id = 43;
    await click(byClass('submit'));
    expect(post).toHaveBeenCalledTimes(1);
    await open(props, id);
    id = 44;
    act(() => events.dispatchEvent(new Event(USER_DATA_EVENT)));
    expect(all('board')).toHaveLength(0);
    expect(get.mock.calls.at(-1)[2].signal.aborted).toBe(true);
    await open(props, id);
    get.mockResolvedValueOnce({ data: done });
    await act(async () => {
      events.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'wendao:four-palace:44',
          newValue: 'untrusted',
        }),
      );
    });
    expect(byClass('hit')).toBeTruthy();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('跨标签 A→B→A 后才收到切号通知，旧提交不能刷新角色，迟到的 401 不影响重开的盘', async () => {
  const win = globalThis.window;
  const storage = globalThis.localStorage;
  const events = new EventTarget();
  globalThis.window = events;
  globalThis.localStorage = { getItem: () => '{"id":41}' };
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: initial }));
  const post = mock(() => request.promise);
  const onRefresh = mock();
  try {
    await open({ get, post, onRefresh }, 41);
    chooseAll(grid);
    await click(byClass('submit'));
    const notify = (newValue) =>
      events.dispatchEvent(
        Object.assign(new Event('storage'), { key: 'user', newValue }),
      );
    act(() => {
      events.dispatchEvent(
        Object.assign(new Event('storage'), { key: null, storageArea: {} }),
      );
      notify('{"id":41,"name":"new"}');
    });
    const { signal } = post.mock.calls[0][2];
    expect(signal.aborted).toBe(false);
    act(() => {
      notify('{"id":42}');
      notify('{"id":41}');
    });
    expect(signal.aborted).toBe(true);
    expect(all('board')).toHaveLength(0);
    await click(byClass('toggle'));
    await click(byClass('toggle'));
    await act(async () => request.reject({ response: { status: 401 } }));
    expect(cells()).toHaveLength(16);
    expect(get).toHaveBeenCalledTimes(2);
    expect(onRefresh).not.toHaveBeenCalled();
  } finally {
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
});

test('旧读盘的 401 先于换日定时器返回时仍须读取新日题面', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:58Z'),
  );
  const request = Promise.withResolvers();
  const get = mock(async () => ({ data: next })).mockReturnValueOnce(
    request.promise,
  );
  try {
    await open({ get });
    clock.mockReturnValue(Date.parse(next.day + 'T00:00:01Z'));
    await act(async () => request.resolve({ auth: true }));
    expect(get).toHaveBeenCalledTimes(2);
    expect(cells()[0].children).toEqual(['2']);
  } finally {
    clock.mockRestore();
  }
});

test('UTC 跨午夜丢弃旧提交和未翻日的 GET，刷新后显示昨日实收', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:58Z'),
  );
  const doc = globalThis.document;
  globalThis.document = new EventTarget();
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock(async () => true);
  try {
    await open({ get, post, onRefresh });
    chooseAll(grid);
    await click(byClass('submit'));
    clock.mockReturnValue(Date.parse(next.day + 'T00:00:01Z'));
    await act(async () => {
      globalThis.document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(all('board')).toHaveLength(0);
    get.mockResolvedValueOnce({ data: next });
    await click(byClass('session').findByType('button'));
    await act(async () => request.resolve(success));
    expect(byClass('submit').props.disabled).toBe(true);
    expect(cells()[0].children).toEqual(['2']);
    expect(
      byClass('session')
        .findAllByType('p')
        .some((p) => p.children[0]?.includes('Yesterday')),
    ).toBe(true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    clock.mockRestore();
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});
