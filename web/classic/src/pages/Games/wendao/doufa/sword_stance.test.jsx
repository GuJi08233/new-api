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
import DoufaPractice from './index';
import SwordStanceCard from './SwordStanceCard';
import { validSwordStanceView } from './sword_stance';

const i18n = i18next.createInstance();
const day = '2026-12-25';
const path = '/api/game/wendao/sword-stance';
const initial = { day, enemy_stances: [0, 1, 2, 3, 4], done: false, solves: 0 };
const picks = [3, 0, 4, 2, 1];
const wrong = [0, 0, 4, 2, 1];
const done = {
  ...initial,
  done: true,
  solves: 1,
  matches: [true, true, true, true, true],
  reward: { exp: 10 },
};
const miss = {
  ...initial,
  matches: [false, true, true, true, true],
  retryable: true,
};
const next = {
  ...initial,
  day: '2026-12-26',
  enemy_stances: [4, 2, 0, 1, 3],
  solves: 1,
  history: done,
};
const success = { data: { sword_stance_result: done } };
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
  tree.root.findByProps({ className: 'df-sword-' + name });
const all = (name) =>
  tree.root.findAllByProps({ className: 'df-sword-' + name });
const choices = () => byClass('choices').findAllByType('button');
const rounds = () => byClass('rounds').findAllByType('button');
const click = (button) =>
  act(async () => {
    button.props.onClick();
  });
const chooseAll = (values) => {
  for (const n of values) act(() => choices()[n].props.onClick());
};
async function open(props, id) {
  render(<SwordStanceCard {...props} />, id);
  await click(byClass('toggle'));
}

test('斗法选招可见，创角试剑及未创角时无入口，折叠零请求', async () => {
  render(<DoufaPractice />);
  expect(all('toggle')).toHaveLength(0);
  const hero = { class: 'warrior', realm: 0 };
  render(<DoufaPractice hero={hero} trialMode />);
  expect(all('toggle')).toHaveLength(0);
  render(<DoufaPractice hero={hero} />);
  expect(byClass('toggle').props['aria-expanded']).toBe(false);
  const get = mock();
  const post = mock();
  render(<SwordStanceCard get={get} post={post} />);
  expect(all('board')).toHaveLength(0);
  expect(get).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

test('只接受合法的五行全排列、同谱反馈、连续日期与实收', () => {
  expect(validSwordStanceView(initial)).toBe(true);
  expect(validSwordStanceView(done, initial, picks)).toBe(true);
  expect(validSwordStanceView(miss, initial, wrong)).toBe(true);
  expect(validSwordStanceView(done, miss, picks)).toBe(true);
  expect(validSwordStanceView(next, done)).toBe(true);
  expect(validSwordStanceView(next, initial)).toBe(true);
  expect(validSwordStanceView(initial, done)).toBe(false);
  expect(validSwordStanceView(miss, initial)).toBe(false);
  expect(validSwordStanceView(miss, initial, picks)).toBe(false);
  expect(validSwordStanceView(done, initial, wrong)).toBe(false);
  expect(
    validSwordStanceView({ ...miss, retryable: false }, initial, wrong),
  ).toBe(false);
  expect(validSwordStanceView({ ...next, history: undefined }, done)).toBe(
    false,
  );
  expect(
    validSwordStanceView(
      { ...next, history: { ...done, enemy_stances: next.enemy_stances } },
      done,
    ),
  ).toBe(false);
  expect(
    validSwordStanceView(
      { ...initial, enemy_stances: next.enemy_stances },
      initial,
    ),
  ).toBe(false);
  for (const bad of [
    null,
    {},
    { ...initial, solution: picks },
    { ...initial, day: '2024-02-30' },
    { ...initial, solves: -1 },
    { ...initial, reward: done.reward },
    { ...done, reward: { exp: 11 } },
    { ...done, full: true },
    { ...done, solves: 0 },
    { ...done, matches: miss.matches },
    { ...done, history: done },
    { ...initial, enemy_stances: [1, 2, 3, 4] },
    { ...initial, enemy_stances: [0, 1, 2, 3, 4, 0] },
    ...[null, -0, 1, 5, 0.1, '0', false].map((n) => ({
      ...initial,
      enemy_stances: [n, 1, 2, 3, 4],
    })),
  ])
    expect(validSwordStanceView(bad)).toBe(false);
});

test('逐轮选择、错招反馈、单轮改招及并发点击只结算一次', async () => {
  const get = mock(async () => ({ data: initial }));
  const pending = Promise.withResolvers();
  const post = mock(() => pending.promise).mockResolvedValueOnce({
    data: { sword_stance_result: miss },
  });
  const onRefresh = mock(async () => true);
  await open({ get, post, onRefresh });
  expect(get.mock.calls[0][0]).toBe(path);
  expect(rounds()).toHaveLength(5);
  expect(
    choices().map((button) => button.findByType('span').children[0]),
  ).toEqual([
    'Beats Wood',
    'Beats Earth',
    'Beats Fire',
    'Beats Metal',
    'Beats Water',
  ]);
  for (const button of tree.root.findAllByType('button'))
    expect(button.props.type).toBe('button');
  expect(byClass('submit').props.disabled).toBe(true);
  await click(choices()[0]);
  expect(rounds()[1].props['aria-pressed']).toBe(true);
  expect(rounds()[0].findAllByType('span').at(-1).children).toEqual([
    'You play Metal',
  ]);
  chooseAll(wrong.slice(1));
  await click(byClass('submit'));
  expect(all('miss')).toHaveLength(1);
  expect(all('hit')).toHaveLength(4);
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  await click(rounds()[0]);
  expect(choices()[0].props['aria-pressed']).toBe(true);
  await click(choices()[3]);
  expect(all('miss')).toHaveLength(0);
  expect(all('hit')).toHaveLength(4);
  const submit = byClass('submit').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(post).toHaveBeenCalledTimes(2);
  const [url, body, config] = post.mock.calls[1];
  expect(url).toBe(path + '/solve');
  expect(body).toEqual({
    request_id: 'sword:2026-12-25:30421',
    expected_day: day,
    picks,
  });
  expect(post.mock.calls[0][1].request_id).not.toBe(body.request_id);
  expect(byClass('submit').props.disabled).toBe(true);
  expect(choices().every((b) => b.props.disabled)).toBe(true);
  await act(async () => {
    await i18n.changeLanguage('fr');
  });
  expect(config.signal.aborted).toBe(false);
  await act(async () => pending.resolve(success));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(onRefresh.mock.calls[0][0].signal).toBe(config.signal);
  expect(all('board')).toHaveLength(0);
  expect(byClass('hit').children).toEqual([
    i18n.t('games.wendao.swordStance.won', { exp: 10 }),
  ]);
});

test('无效回包和断网只读回，重试沿用编号，已确认的结果只同步一次', async () => {
  const get = mock(async () => ({ data: initial }));
  const post = mock(async () => ({ network: true })).mockResolvedValueOnce({
    data: { sword_stance_result: miss },
  });
  const onRefresh = mock(async () => true);
  await open({ get, post, onRefresh });
  chooseAll(picks);
  await click(byClass('submit'));
  expect(get).toHaveBeenCalledTimes(2);
  expect(all('miss')).toHaveLength(0);
  expect(tree.root.findByProps({ role: 'alert' })).toBeTruthy();
  expect(onRefresh).not.toHaveBeenCalled();
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('submit'));
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[0][1]).toEqual(post.mock.calls[1][1]);
  expect(all('board')).toHaveLength(0);
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('容量不足可刷新，外层忙碌时不能出招', async () => {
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
  chooseAll(picks);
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
        Object.assign(new Event('storage'), { key: 'wendao:sword-stance:99' }),
      ),
    );
    expect(get).toHaveBeenCalledTimes(1);
    chooseAll(picks);
    await click(byClass('submit'));
    id = 42;
    await act(async () => request.resolve(success));
    expect(all('board')).toHaveLength(0);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    await open(props, id);
    chooseAll(picks);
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
          key: 'wendao:sword-stance:44',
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
    chooseAll(picks);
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
    expect(rounds()[0].findAllByType('span')[0].children.at(-1)).toBe('Earth');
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
