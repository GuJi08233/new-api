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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import RelicDigCard from './RelicDigCard';

const i18n = i18next.createInstance();
const start = { day: '2024-01-01', probes: [], traps_hit: 0, done: false };
const board = [
  'core',
  'trap',
  'vein',
  'trap',
  'stone',
  'stone',
  'stone',
  'vein',
  'stone',
];
const core = { cell: 0, type: 'core', dist_to_core: 0, adj_traps: 2 };
const trap = { cell: 1, type: 'trap', dist_to_core: 1, adj_traps: 0 };
const vein = { cell: 2, type: 'vein', dist_to_core: 2, adj_traps: 1 };
const stone = { cell: 8, type: 'stone', dist_to_core: 4, adj_traps: 0 };
const done = {
  ...start,
  board,
  probes: [stone, core],
  target: 0,
  done: true,
  tier: 'supreme',
  reward: { gain: { stone: 68, herb: 34, ore: 20 }, essence: 8 },
};
let tree;
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(view = start, props = {}) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <RelicDigCard view={view} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
}

const tiles = () =>
  tree.root.findByProps({ className: 'wd-relic-grid' }).findAllByType('button');
const modes = () =>
  tree.root
    .findByProps({ className: 'wd-relic-modes' })
    .findAllByType('button');
const submit = () => tree.root.findByProps({ className: 'wd-relic-submit' });
const content = () => JSON.stringify(tree.toJSON());

test('only opened chambers show readings, even with unexpected answer fields on an unfinished board', () => {
  const send = mock();
  render({ ...done, done: false, probes: [stone] }, { act: send });
  expect(tiles()).toHaveLength(9);
  expect(tiles().map((b) => b.props['data-kind'])).toEqual([
    ...Array(8).fill('sealed'),
    'stone',
  ]);
  expect(tiles()[0].props['aria-label']).toBe('Chamber 0 · Sealed');
  expect(tiles()[8].props['aria-label']).toContain(
    'Distance to core 4, adjacent traps 0',
  );
  expect(tiles()[8].props.disabled).toBe(true);
  expect(content()).not.toContain('Supreme treasure');
  expect(content()).not.toContain('Immortal core');
  expect(submit().props.disabled).toBe(true);
  act(() => tiles()[0].props.onClick());
  expect(tiles()[0].props['aria-pressed']).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

test('probe locks immediately, sends zero explicitly and auto-selects the discovered core for a single tap', async () => {
  let finish;
  const send = mock(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(start, { act: send });
  act(() => tiles()[0].props.onClick());
  let request;
  const click = submit().props.onClick;
  act(() => {
    request = click();
    click();
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('probe', {
    expected_day: start.day,
    cell: 0,
    request_id: expect.stringMatching(/^.{1,64}$/),
  });
  expect(tree.root.findAllByType('button').every((b) => b.props.disabled)).toBe(
    true,
  );
  await act(async () => {
    finish({});
    await request;
  });
  send.mockResolvedValue({});
  render({ ...start, probes: [core] }, { act: send });
  expect(tiles()[0].props['aria-pressed']).toBe(true);
  expect(modes()[1].props['aria-pressed']).toBe(true);
  expect(content()).toContain('Core found!');
  expect(tiles()[0].props['aria-label']).toContain(
    'Distance to core 0, adjacent traps 2',
  );
  await act(async () => {
    await submit().props.onClick();
  });
  expect(send.mock.calls[1]).toEqual([
    'settle',
    {
      expected_day: start.day,
      target: 0,
      request_id: expect.stringMatching(/^.{1,64}$/),
    },
  ]);
  expect(send.mock.calls[0][1].request_id).not.toBe(
    send.mock.calls[1][1].request_id,
  );
});

test('opening without probing and targeting a sealed room after three probes are both allowed', async () => {
  const send = mock(async () => ({}));
  render(start, { act: send });
  act(() => tiles()[5].props.onClick());
  act(() => modes()[1].props.onClick());
  expect(modes()[0].props['aria-pressed']).toBe(false);
  await act(async () => {
    await submit().props.onClick();
  });
  expect(send.mock.calls[0]).toEqual([
    'settle',
    {
      expected_day: start.day,
      target: 5,
      request_id: expect.any(String),
    },
  ]);
  render(
    { ...start, probes: [trap, stone, vein], traps_hit: 1 },
    { act: send },
  );
  expect(modes()[0].props.disabled).toBe(true);
  expect(modes()[1].props['aria-pressed']).toBe(true);
  expect(tiles().every((b) => !b.props.disabled)).toBe(true);
  expect(content()).toContain('Traps hit 1');
  act(() => tiles()[0].props.onClick());
  await act(async () => {
    await submit().props.onClick();
  });
  expect(send.mock.calls[1][0]).toBe('settle');
  expect(send.mock.calls[1][1].target).toBe(0);
});

test('unconfirmed and replayed writes fetch the current report, retry preserves the action ID', async () => {
  const send = mock()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ replayed: true, relic_dig_result: start });
  const refresh = mock()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(undefined);
  render(
    { ...start, probes: [stone, core] },
    { act: send, onRefresh: refresh },
  );
  for (let i = 1; i <= 3; i++) {
    await act(async () => {
      await submit().props.onClick();
    });
    expect(refresh).toHaveBeenCalledTimes(i);
    expect(refresh).toHaveBeenCalledWith({
      summary: true,
      signal: expect.any(AbortSignal),
    });
    expect(send.mock.calls[i - 1]).toEqual(send.mock.calls[0]);
    expect(tiles()[0].props['aria-pressed']).toBe(true);
  }
  expect(content()).toContain('Result unconfirmed');
  render(done, { act: send, onRefresh: refresh });
  expect(content()).not.toContain('Result unconfirmed');
  expect(content()).toContain('Supreme treasure');
  expect(tiles().map((b) => b.props['data-kind'])).toEqual(board);
  expect(tiles().every((b) => b.props.disabled)).toBe(true);
  expect(tiles()[0].props['aria-label']).toContain('Opened here');
  expect(content()).toContain(
    'Spirit stones +68 · Herbs +34 · Iron +20 · Essence +8',
  );
  render({ ...start, day: '2024-01-02' }, { act: send, onRefresh: refresh });
  expect(
    tiles().every(
      (b) => b.props['data-kind'] === 'sealed' && !b.props['aria-pressed'],
    ),
  ).toBe(true);
  expect(modes()[0].props['aria-pressed']).toBe(true);
});

test('partial payouts show actual quantities, invalid clues and forged reports stay hidden', () => {
  render({
    ...done,
    probes: [trap],
    traps_hit: 1,
    tier: 'fine',
    reward: { gain: {}, essence: 1, capped: true },
  });
  expect(content()).toContain('Fine haul');
  expect(content()).toContain('Storage was limited');
  render({
    ...done,
    target: 1,
    tier: 'plain',
    reward: { gain: { stone: 20, herb: 10, ore: 6 }, essence: 3 },
  });
  expect(content()).toContain('Safe return');
  for (const changes of [
    { board: board.slice(1) },
    { board: [...board.slice(0, 8), 'core'] },
    { target: 9 },
    { tier: 'fine' },
    { reward: null },
    { reward: { ...done.reward, essence: 9 } },
    { probes: [stone, stone] },
    { probes: [{ ...core, adj_traps: 0 }] },
    { probes: [{ ...stone, dist_to_core: 3 }] },
    { probes: [{ ...stone, type: 'hidden' }] },
    { day: '2024-02-31' },
    { traps_hit: 1 },
  ]) {
    render({ ...done, ...changes });
    expect(tree.toJSON()).toBeNull();
  }
});

test('full storage, busy state and missing action handler prevent moves', async () => {
  const send = mock();
  const refresh = mock();
  render({ ...start, full: true }, { act: send, onRefresh: refresh });
  expect(content()).toContain('Storage full');
  expect(tiles().every((b) => b.props.disabled)).toBe(true);
  const button = tree.root
    .findAllByType('button')
    .find((b) => !b.props.disabled);
  await act(async () => {
    await button.props.onClick();
  });
  expect(refresh).toHaveBeenCalledWith({
    summary: true,
    signal: expect.any(AbortSignal),
  });
  for (const props of [{ busy: true, act: send }, {}]) {
    render(start, props);
    expect(
      tree.root.findAllByType('button').every((b) => b.props.disabled),
    ).toBe(true);
  }
  expect(send).not.toHaveBeenCalled();
});

test('unmount cancels an in-flight read and ignores a late write without starting recovery', async () => {
  let finish;
  const delayed = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const send = mock(delayed);
  const refresh = mock(delayed);
  render(start, { act: send, onRefresh: refresh });
  act(() => tiles()[3].props.onClick());
  let write;
  act(() => {
    write = submit().props.onClick();
  });
  act(() => tree.unmount());
  tree = null;
  await act(async () => {
    finish(null);
    await write;
  });
  expect(refresh).not.toHaveBeenCalled();

  render({ ...start, full: true }, { act: send, onRefresh: refresh });
  const read = tree.root.findAllByType('button').find((b) => !b.props.disabled)
    .props.onClick;
  let pending;
  act(() => {
    pending = read();
    read();
  });
  expect(refresh).toHaveBeenCalledTimes(1);
  const { signal } = refresh.mock.calls[0][0];
  expect(signal.aborted).toBe(false);
  act(() => tree.unmount());
  tree = null;
  expect(signal.aborted).toBe(true);
  await act(async () => {
    finish(true);
    await pending;
  });
});

test('coming back online retries only the read, never the write, and stops listening on unmount', async () => {
  const original = globalThis.window;
  const network = new EventTarget();
  globalThis.window = network;
  try {
    const send = mock(async () => null);
    const refresh = mock().mockResolvedValueOnce(false).mockResolvedValue(true);
    render(start, { act: send, onRefresh: refresh });
    act(() => tiles()[0].props.onClick());
    await act(async () => {
      await submit().props.onClick();
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(content()).toContain('Result unconfirmed');
    await act(async () => {
      network.dispatchEvent(new Event('online'));
      network.dispatchEvent(new Event('online'));
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(content()).not.toContain('Result unconfirmed');
    act(() => tree.unmount());
    tree = null;
    await act(async () => {
      network.dispatchEvent(new Event('online'));
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
});

test('an expired report shows no old rooms or reward and reads the new day once', async () => {
  const refresh = mock(async () => false);
  const props = { onRefresh: refresh, expired: true };
  await act(async () => {
    render(done, props);
  });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(content()).not.toContain('Supreme treasure');
  expect(content()).not.toContain('data-kind');
  expect(content()).toContain('Refresh report');
  render({ ...done }, props);
  expect(refresh).toHaveBeenCalledTimes(1);
});
