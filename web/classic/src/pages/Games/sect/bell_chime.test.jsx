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
import BellChimeCard from './BellChimeCard';
import { UserContext } from '../../../context/User';
import { USER_DATA_EVENT } from '../../../helpers/data';
import {
  replayBellChime,
  bellChimeTier,
  validBellChimeView,
} from './bell_chime';

const i18n = i18next.createInstance();
let tree;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en, fr }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

test('collapsed card performs no request or board derivation', () => {
  const get = mock();
  const post = mock();
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <UserContext.Provider value={[]}>
          <BellChimeCard sect={{ founded: true }} get={get} post={post} />
        </UserContext.Provider>
      </I18nextProvider>,
    );
  });
  expect(get).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  expect(
    tree.root.findByProps({ className: 'sc-bell-chime-toggle' }),
  ).toBeTruthy();
  expect(
    tree.root.findAllByProps({ className: 'sc-bell-chime-ring' }),
  ).toHaveLength(0);
});

test('unfounded sects cannot open the morning bells', () => {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <BellChimeCard sect={{ founded: false }} get={mock()} post={mock()} />
      </I18nextProvider>,
    );
  });
  expect(tree.toJSON()).toBeNull();
});

const day = '2026-12-25';
const path = '/api/game/wendao/bell-chime';
const initial = {
  day,
  initial: [1, 0, 1, 0, 2],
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
  final: [2, 2, 2, 2, 2],
  milestones: [1, 5, 15].map((at) => ({ at, lit: at === 1 })),
  reward: { stone: 36, rep: 12, exp: 30 },
};
const response = { data: { bell_chime_result: done } };
const byClass = (name) =>
  tree.root.findByProps({ className: 'sc-bell-chime-' + name });
const click = async (button) =>
  act(async () => {
    button.props.onClick();
  });
const phases = () =>
  tree.root
    .findAll((node) => node.props.className === 'sc-bell-chime-strike')
    .map((node) => node.props['data-note']);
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
        <BellChimeCard sect={{ founded: true }} {...props} />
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
  const bells = byClass('ring').findAllByType('button');
  for (const i of [0, 1, 4, 4]) act(() => bells[i].props.onClick());
  expect(phases()).toEqual(done.final);
  expect(byClass('submit').props.disabled).toBe(false);
}

test('wraparound on both sides advances one tone, never mutates the input and rejects bad moves', () => {
  expect(replayBellChime(initial.initial, [0])).toEqual([2, 1, 1, 0, 0]);
  expect(replayBellChime(initial.initial, [4])).toEqual([2, 0, 1, 1, 0]);
  expect(replayBellChime(initial.initial, [1, 1, 1])).toEqual([1, 0, 1, 0, 2]);
  for (const move of [null, -0, -1, 5, 1.1, '1', {}, undefined]) {
    expect(replayBellChime(initial.initial, [move])).toEqual([]);
  }
  expect(replayBellChime(initial.initial, Array(11).fill(0))).toEqual([]);
});

test('reverse search agrees on all eligible boards, shortest paths and possible grade lengths', () => {
  const layers = [new Set(['22222'])];
  const shortest = new Map([['22222', 0]]);
  for (let n = 1; n <= 10; n++) {
    const layer = new Set();
    for (const state of layers[n - 1]) {
      for (let i = 0; i < 5; i++) {
        const values = [...state].map(Number);
        for (const j of [(i + 4) % 5, i, (i + 1) % 5])
          values[j] = (values[j] + 2) % 3;
        const code = values.join('');
        layer.add(code);
        if (!shortest.has(code)) shortest.set(code, n);
      }
    }
    layers.push(layer);
  }
  expect(shortest.size).toBe(81);
  let count = 0;
  for (let code = 0; code < 243; code++) {
    const key = code.toString(3).padStart(5, '0');
    const board = [...key].map(Number);
    const par = shortest.get(key);
    const eligible = par === 3 || par === 4;
    const start = { ...initial, initial: board, par: par ?? 3 };
    for (const claimed of [3, 4]) {
      expect(validBellChimeView({ ...start, par: claimed })).toBe(
        par === claimed,
      );
    }
    if (!eligible) continue;
    count++;
    expect(bellChimeTier(done.final, par - 1, par)).toBe('');
    expect(bellChimeTier(done.final, par + 7, par)).toBe('');
    for (let steps = par; steps <= par + 6; steps++) {
      const rank = steps === par ? 3 : steps <= par + 3 ? 2 : 1;
      const tier = ['', 'steady', 'refined', 'supreme'][rank];
      expect(bellChimeTier(done.final, steps, par)).toBe(tier);
      const report = {
        ...done,
        initial: board,
        steps,
        tier,
        par,
        reward: { stone: rank * 12, rep: rank * 4, exp: rank * 10 },
      };
      expect(validBellChimeView(report, start)).toBe(layers[steps].has(key));
    }
  }
  expect(count).toBe(60);
});

test('bad snapshots, forged rewards and revoked reports never reopen a claim', () => {
  for (const patch of [
    { day: '2026-02-29' },
    { par: 3 },
    { initial: [1, 0, 1, 0] },
    { initial: [1, 0, 1, -0, 2] },
    { initial: [1, 0, 1, null, 2] },
    { final: [2, 2, 2, 2, 0] },
    { steps: 5 },
    { tier: 'steady' },
    { reward: { ...done.reward, exp: Infinity } },
    { reward: { ...done.reward, rep: 13 } },
    { solves: 2 },
    { history: done },
    { full: true },
  ])
    expect(validBellChimeView({ ...done, ...patch }, initial)).toBe(false);
  expect(validBellChimeView(initial, done)).toBe(false);
});

test('the strike limit locks only the bells and leaves undo and reset available', async () => {
  await mount({ get: async () => ({ data: initial }), post: mock() });
  const bells = byClass('ring').findAllByType('button');
  expect(bells).toHaveLength(5);
  expect(bells[0].props['aria-label']).toContain('Shang');
  expect(bells.map((button) => button.findByType('text').children[0])).toEqual([
    '△',
    '○',
    '△',
    '○',
    '◆',
  ]);
  for (let i = 0; i < 10; i++) await click(bells[0]);
  expect(bells.every((button) => button.props.disabled)).toBe(true);
  expect(byClass('submit').props.disabled).toBe(true);
  await click(byClass('controls').findAllByType('button')[0]);
  expect(phases()).toEqual(initial.initial);
  expect(bells[0].props.disabled).toBe(false);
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
  await click(byClass('ring').findAllByType('button')[0]);
  expect(phases()).toEqual([2, 1, 1, 0, 0]);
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
    request_id: 'bell:2026-12-25:0144',
    moves: [0, 1, 4, 4],
  });
  expect(byClass('submit').props.disabled).toBe(true);
  await act(async () => request.resolve(response));
  expect(get).toHaveBeenCalledTimes(1);
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(onRefresh.mock.calls[0][0].signal).toBe(config.signal);
  expect(content()).toContain(
    i18n.t('games.wendao.bellChime.reward', done.reward),
  );
  expect(byClass('marks').children).toEqual([
    i18n.t('games.wendao.bellChime.marks', { n: 1 }),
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
  expect(phases()).toEqual(done.final);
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

test('a first read still pending at UTC midnight cannot reopen the old day', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:58Z'),
  );
  const doc = globalThis.document;
  globalThis.document = new EventTarget();
  const first = Promise.withResolvers();
  const get = mock(async () => ({ data: initial })).mockReturnValueOnce(
    first.promise,
  );
  try {
    await mount({ get, post: mock() });
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await act(async () => {
      globalThis.document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    expect(get).toHaveBeenCalledTimes(2);
    await act(async () => first.resolve({ data: initial }));
    expect(phases()).toEqual([]);
    expect(byClass('session').findByProps({ role: 'alert' })).toBeTruthy();
  } finally {
    clock.mockRestore();
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});

test('closing the card over UTC midnight cannot revive a stale board', async () => {
  const clock = spyOn(Date, 'now').mockReturnValue(
    Date.parse(day + 'T23:59:58Z'),
  );
  const get = mock(async () => ({ data: initial }));
  const post = mock();
  try {
    await mount({ get, post });
    await click(byClass('ring').findAllByType('button')[0]);
    await click(byClass('toggle'));
    clock.mockReturnValue(Date.parse('2026-12-26T00:00:01Z'));
    await click(byClass('toggle'));
    expect(phases()).toEqual([]);
    expect(byClass('session').findByProps({ role: 'alert' })).toBeTruthy();
    get.mockResolvedValueOnce({ data: { ...initial, day: '2026-12-26' } });
    await click(byClass('session').findByType('button'));
    expect(phases()).toEqual(initial.initial);
    expect(byClass('controls').findAllByType('button')[0].props.disabled).toBe(
      true,
    );
    expect(post).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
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
    await notify('wendao:bell-chime:42');
    expect(get).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce({ data: done });
    await notify('wendao:bell-chime:41');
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
    await mount(props, id);
    const signal = get.mock.calls.at(-1)[2].signal;
    id = 45;
    act(() => events.dispatchEvent(new Event(USER_DATA_EVENT)));
    expect(signal.aborted).toBe(true);
    expect(phases()).toEqual([]);
  } finally {
    if (storage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = storage;
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
  }
});
