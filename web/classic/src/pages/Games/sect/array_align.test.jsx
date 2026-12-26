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
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import ArrayAlignCard from './ArrayAlignCard';
import TowerSealCard from '../wendao/journey/TowerSealCard';
import { UserContext } from '../../../context/User';
import {
  replayArrayAlign,
  arrayAlignTier,
  validArrayAlignView,
} from './array_align';

const i18n = i18next.createInstance();
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en, fr }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

test('coupled levers rotate the three rings with the documented deltas', () => {
  expect(replayArrayAlign([0, 0, 0], [{ lever: 0, dir: 1 }])).toEqual([
    1, 1, 0,
  ]);
  expect(replayArrayAlign([0, 0, 0], [{ lever: 1, dir: 1 }])).toEqual([
    0, 1, 1,
  ]);
  expect(replayArrayAlign([0, 0, 0], [{ lever: 2, dir: 1 }])).toEqual([
    1, 0, 2,
  ]);
});

test('collapsed card performs no request or board derivation', () => {
  const get = mock();
  const post = mock();
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <UserContext.Provider value={[]}>
          <ArrayAlignCard sect={{ founded: true }} get={get} post={post} />
        </UserContext.Provider>
      </I18nextProvider>,
    );
  });
  expect(get).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  expect(
    tree.root.findByProps({ className: 'sc-array-align-toggle' }),
  ).toBeTruthy();
  expect(
    tree.root.findAllByProps({ className: 'sc-array-align-disc' }),
  ).toHaveLength(0);
});

test('unfounded sects cannot open the daily formation', () => {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <ArrayAlignCard sect={{ founded: false }} get={mock()} post={mock()} />
      </I18nextProvider>,
    );
  });
  expect(tree.toJSON()).toBeNull();
});

const day = '2026-12-25';
const path = '/api/game/wendao/array-align';
const initial = {
  day,
  initial: [0, 5, 0],
  par: 4,
  done: false,
  solves: 0,
  milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
};
const done = {
  ...initial,
  done: true,
  solves: 1,
  tier: 'supreme',
  steps: 4,
  final: [0, 0, 0],
  milestones: [1, 5, 15].map((at) => ({ at, lit: at === 1 })),
  reward: { stone: 36, rep: 12, exp: 30 },
};
const response = { data: { array_align_result: done } };
const byClass = (name) =>
  tree.root.findByProps({ className: 'sc-array-align-' + name });
const click = async (button) =>
  act(async () => {
    button.props.onClick();
  });
const phases = () =>
  tree.root
    .findAll((node) => node.props['data-phase'] != null)
    .map((node) => node.props['data-phase']);
const content = () =>
  tree.root
    .findAllByType('span')
    .map((node) => node.children.join(''))
    .join(' ');

async function mount(props, owner) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <UserContext.Provider
        value={owner === undefined ? [] : [{ user: { id: owner } }]}
      >
        <ArrayAlignCard sect={{ founded: true }} {...props} />
      </UserContext.Provider>
    </I18nextProvider>
  );
  await act(async () => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
  if (!byClass('toggle').props['aria-expanded']) await click(byClass('toggle'));
}

function solve() {
  const buttons = tree.root.findAllByProps({
    className: 'sc-array-align-action',
  });
  for (const i of [0, 2, 2, 5]) act(() => buttons[i].props.onClick());
  expect(phases()).toEqual([0, 0, 0]);
  expect(byClass('submit').props.disabled).toBe(false);
}

test('all 239 eligible boards agree with independent shortest paths and legal grade lengths', () => {
  const queue = [{ board: [0, 0, 0], moves: [] }];
  const seen = new Set(['0,0,0']);
  let count = 0;
  for (const { board, moves } of queue) {
    const par = moves.length;
    if (par >= 4) {
      count++;
      const view = { ...initial, initial: board, par };
      expect(validArrayAlignView(view)).toBe(true);
      const solution = [...moves];
      for (const [i, tier] of ['supreme', 'refined', 'steady'].entries()) {
        const final = replayArrayAlign(board, solution);
        expect(final).toEqual([0, 0, 0]);
        expect(arrayAlignTier(final, solution.length, par)).toBe(tier);
        expect(arrayAlignTier(final, solution.length + 1, par)).toBe('');
        const rank = 3 - i;
        expect(
          validArrayAlignView(
            {
              ...done,
              initial: board,
              par,
              steps: solution.length,
              tier,
              reward: { stone: 12 * rank, rep: 4 * rank, exp: 10 * rank },
            },
            view,
          ),
        ).toBe(true);
        solution.push({ lever: 0, dir: 1 }, { lever: 0, dir: -1 });
      }
    }
    if (par === 6) continue;
    for (const [lever, delta] of [
      [1, 1, 0],
      [0, 1, 1],
      [1, 0, 2],
    ].entries()) {
      for (const dir of [-1, 1]) {
        const next = board.map((v, i) => (v - dir * delta[i] + 8) % 8);
        if (seen.has(next.join())) continue;
        seen.add(next.join());
        queue.push({ board: next, moves: [...moves, { lever, dir }] });
      }
    }
  }
  expect(count).toBe(239);
});

test('malformed phases, impossible grades and non-finite rewards never become a confirmed board', () => {
  for (const patch of [
    { day: '2026-02-30' },
    { par: 5 },
    { initial: [1, 1, 1] },
    { solves: Infinity },
    { milestones: [] },
    { steps: 5 },
    { tier: 'refined' },
    { final: [0, 0, 1] },
    { reward: { ...done.reward, rep: 8 } },
    { reward: { ...done.reward, exp: NaN } },
    { reward: { ...done.reward, exp: Infinity } },
    { reward: null },
  ])
    expect(validArrayAlignView({ ...done, ...patch }, initial)).toBe(false);
  for (const board of [[0, 0], [1, NaN, 0], [Infinity, 0, 0], null]) {
    expect(replayArrayAlign(board, [{ lever: 0, dir: 1 }])).toEqual([]);
    expect(arrayAlignTier(board, 4, 4)).toBe('');
  }
  for (const lever of ['map', '__proto__', -1, 3, null])
    expect(replayArrayAlign(initial.initial, [{ lever, dir: 1 }])).toEqual([]);
  expect(validArrayAlignView(initial, done)).toBe(false);
});

test('real clicks send exactly one solve with an idempotent body and show the flat signed report', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock(async () => true);
  await mount({ get, post, onRefresh });
  expect(get.mock.calls[0][0]).toBe(path);
  expect(phases()).toEqual(initial.initial);
  const controls = byClass('controls').findAllByType('button');
  await click(byClass('levers').findAllByType('button')[1]);
  expect(phases()).toEqual([7, 4, 0]);
  await click(controls[0]);
  expect(phases()).toEqual(initial.initial);
  solve();
  await click(controls[1]);
  expect(phases()).toEqual(initial.initial);
  solve();
  const submit = byClass('submit').props.onClick;
  act(() => {
    submit();
    submit();
  });
  expect(post).toHaveBeenCalledTimes(1);
  const [url, body, config] = post.mock.calls[0];
  expect(url).toBe(path + '/solve');
  expect(body).toEqual({
    expected_day: day,
    request_id: 'array:2026-12-25:0+1+1+2-',
    moves: [
      { lever: 0, dir: 1 },
      { lever: 1, dir: 1 },
      { lever: 1, dir: 1 },
      { lever: 2, dir: -1 },
    ],
  });
  expect(byClass('submit').props.disabled).toBe(true);
  await act(async () => request.resolve(response));
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(onRefresh.mock.calls[0][0].signal).toBe(config.signal);
  expect(content()).toContain(
    i18n.t('games.wendao.arrayAlign.reward', done.reward),
  );
  expect(byClass('marks').children).toEqual([
    i18n.t('games.wendao.arrayAlign.marks', { n: 1 }),
  ]);
  expect(phases()).toEqual([]);
});

test('switching languages during a solve keeps the original request and lock', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const refresh = mock(async () => true);
  try {
    await mount({ get, post });
    solve();
    await click(byClass('submit'));
    await act(async () => {
      await i18n.changeLanguage('fr');
    });
    await mount({ get, post, onRefresh: refresh });
    expect(post.mock.calls[0][2].signal.aborted).toBe(false);
    expect(byClass('submit').props.disabled).toBe(true);
    await act(async () => request.resolve(response));
    expect(get).toHaveBeenCalledTimes(1);
    expect(content()).toContain('Reçu 36 pierres');
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  }
});

test('uncertain submission rereads once without reposting and permits the same retry ID', async () => {
  const post = mock(async () => ({ network: true }));
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock(async () => true);
  await mount({ get, post, onRefresh });
  solve();
  await click(byClass('submit'));
  expect(post).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(2);
  expect(onRefresh).not.toHaveBeenCalled();
  expect(phases()).toEqual([0, 0, 0]);
  get.mockResolvedValueOnce({ data: done });
  await click(byClass('submit'));
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(byClass('result')).toBeTruthy();
});

test('full storage blocks play, and yesterday’s report is shown after a refresh', async () => {
  const post = mock();
  const next = {
    ...initial,
    day: '2026-12-26',
    history: done,
    solves: 1,
    milestones: done.milestones,
  };
  const get = mock(async () => ({ data: next })).mockResolvedValueOnce({
    data: { ...next, full: true },
  });
  await mount({ get, post });
  expect(phases()).toEqual([]);
  expect(content()).toContain('36 stones');
  await click(byClass('session').findByType('button'));
  expect(phases()).toEqual(initial.initial);
  expect(post).not.toHaveBeenCalled();
});

test('collapse and unmount abort pending requests and ignore late responses', async () => {
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock();
  await mount({ get, post, onRefresh });
  solve();
  await click(byClass('submit'));
  await click(byClass('toggle'));
  expect(post.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => request.resolve(response));
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
  await click(byClass('toggle'));
  act(() => tree.unmount());
  expect(get.mock.calls[1][2].signal.aborted).toBe(true);
});

test('UTC rollover rejects late settlement and never reopens yesterday’s board', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:58Z'),
  );
  const doc = globalThis.document;
  const events = new EventTarget();
  globalThis.document = events;
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock(async () => true);
  try {
    await mount({ get, post, onRefresh });
    solve();
    await click(byClass('submit'));
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await act(async () => {
      events.dispatchEvent(new Event('visibilitychange'));
    });
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(phases()).toEqual([]);
    get.mockResolvedValueOnce({
      data: {
        ...initial,
        day: '2026-12-26',
        history: done,
        solves: 1,
        milestones: done.milestones,
      },
    });
    await click(byClass('session').findByType('button'));
    await act(async () => request.resolve(response));
    expect(phases()).toEqual(initial.initial);
    expect(byClass('history')).toBeTruthy();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    clock.mockRestore();
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});

test('cross-tab notification rereads instead of trusting storage, and switching accounts isolates late replies', async () => {
  const storage = globalThis.localStorage;
  const win = globalThis.window;
  const events = new EventTarget();
  globalThis.window = events;
  let id = 41;
  globalThis.localStorage = { getItem: () => JSON.stringify({ id }) };
  const request = Promise.withResolvers();
  const post = mock(() => request.promise);
  const get = mock(async () => ({ data: initial }));
  const onRefresh = mock(async () => true);
  const props = { get, post, onRefresh };
  try {
    await mount(props, id);
    const notify = async (key) =>
      act(async () => {
        events.dispatchEvent(
          Object.assign(new Event('storage'), { key, newValue: 'untrusted' }),
        );
      });
    await notify('wendao:array-align:42');
    expect(get).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce({ data: done });
    await notify('wendao:array-align:41');
    expect(get).toHaveBeenCalledTimes(2);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(phases()).toEqual([]);
    id = 42;
    await mount(props, id);
    solve();
    await click(byClass('submit'));
    id = 43;
    await act(async () => request.resolve(response));
    expect(post.mock.calls[0][2].signal.aborted).toBe(true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(phases()).toEqual([]);
    await mount(props, id);
    expect(phases()).toEqual(initial.initial);
    solve();
    id = 44;
    await click(byClass('submit'));
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});

test('同账号的九宫和八卦独立接收跨标签通知，折叠一张卡不取消另一张的请求', async () => {
  const win = globalThis.window;
  const storage = globalThis.localStorage;
  const events = new EventTarget();
  globalThis.window = events;
  globalThis.localStorage = { getItem: () => JSON.stringify({ id: 42 }) };
  const view = {
    day: '2026-12-25',
    done: false,
    solves: 0,
    milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
  };
  const tower = mock(async () => ({
    data: { ...view, initial: [1, 8, 3, 6, 7, 5, 4, 9, 2], par: 3 },
  }));
  const array = mock(async () => ({
    data: { ...view, initial: [0, 5, 0], par: 4 },
  }));
  const post = mock();
  const notify = (slug) =>
    events.dispatchEvent(
      Object.assign(new Event('storage'), {
        key: 'wendao:' + slug + ':42',
      }),
    );
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <UserContext.Provider value={[{ user: { id: 42 } }]}>
            <TowerSealCard get={tower} post={post} />
            <ArrayAlignCard sect={{ founded: true }} get={array} post={post} />
          </UserContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = (className) =>
      tree.root.findByProps({ className }).props.onClick();
    await act(async () => {
      toggle('wd-tseal-toggle');
      toggle('sc-array-align-toggle');
    });
    expect(tower.mock.calls[0][0]).toBe('/api/game/wendao/tower-seal');
    expect(array.mock.calls[0][0]).toBe('/api/game/wendao/array-align');
    await act(async () => {
      notify('array-align');
    });
    expect(tower).toHaveBeenCalledTimes(1);
    expect(array).toHaveBeenCalledTimes(2);
    act(() => toggle('sc-array-align-toggle'));
    expect(array.mock.calls[0][2].signal.aborted).toBe(true);
    expect(tower.mock.calls[0][2].signal.aborted).toBe(false);
    await act(async () => {
      notify('tower-seal');
      notify('array-align');
    });
    expect(tower).toHaveBeenCalledTimes(2);
    expect(array).toHaveBeenCalledTimes(2);
    expect(post).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    tree = null;
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
  }
  expect(tower.mock.calls[0][2].signal.aborted).toBe(true);
});
