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
import ForgeTemperCard from './ForgeTemperCard';

const i18n = i18next.createInstance();
const start = {
  day: '2024-01-01',
  steps: [],
  temperature: 50,
  impurity: 30,
  purity: 40,
  hint: 'cold',
  done: false,
  solves: 2,
  milestones: [1, 3, 10, 25].map((at) => ({ at, lit: at <= 2 })),
};
const first = {
  ...start,
  steps: ['gentle'],
  temperature: 56,
  impurity: 28,
  purity: 56,
  hint: 'warm',
};
const final = {
  ...start,
  steps: ['gentle', 'gentle', 'gentle'],
  temperature: 68,
  impurity: 24,
  purity: 88,
  hint: 'sweet',
  done: true,
  target: 67,
  grade: 'masterwork',
  reward: { gain: { stone: 68, ore: 24 }, essence: 9 },
  solves: 3,
  milestones: [1, 3, 10, 25].map((at) => ({ at, lit: at <= 3 })),
};
let card;

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
afterEach(() => {
  act(() => card?.unmount());
  card = null;
});

function render(view, send, busy = false) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <ForgeTemperCard view={view} act={send} busy={busy} />
    </I18nextProvider>
  );
  act(() => {
    if (card) card.update(tree);
    else card = create(tree);
  });
}

const buttons = () => card.root.findAllByType('button');
const content = () => JSON.stringify(card.toJSON());

test('collapsed trial shows only the current heat, two meters and public clues until step three', () => {
  render({ ...first, target: 67, grade: 'masterwork', reward: final.reward });
  expect(card.root.findByType('details').props.open).toBeFalsy();
  expect(card.root.findAllByType('meter').map((m) => m.props.value)).toEqual([
    56, 28,
  ]);
  expect(content()).toContain('Getting warm');
  expect(content()).toContain('Heat control 1/3');
  expect(content()).not.toContain('Ideal heat');
  expect(content()).not.toContain('Masterwork');
  expect(content()).not.toContain('Spirit stones');
  expect(buttons().map((b) => b.props['data-technique'])).toEqual([
    'gentle',
    'fierce',
    'quench',
    'steady',
  ]);
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
});

test('each move sends only the technique, UTC date and one stable ID per step', async () => {
  const send = mock().mockResolvedValue({});
  render(start, send);
  for (const button of buttons()) {
    await act(async () => {
      await button.props.onClick();
    });
    expect(send).toHaveBeenLastCalledWith('forge_temper_trial', {
      action: button.props['data-technique'],
      expected_day: start.day,
      request_id: 'forge-temper:2024-01-01:1',
    });
  }
  render(first, send);
  await act(async () => {
    await buttons()[0].props.onClick();
  });
  expect(send.mock.calls.at(-1)[1].request_id).toBe(
    'forge-temper:2024-01-01:2',
  );
  render({ ...start, day: '2024-01-02' }, send);
  await act(async () => {
    await buttons()[0].props.onClick();
  });
  expect(send.mock.calls.at(-1)[1].request_id).toBe(
    'forge-temper:2024-01-02:1',
  );
});

test('double taps lock all moves immediately and retry the same receipt after an interrupted request', async () => {
  let reject;
  const send = mock()
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        }),
    )
    .mockResolvedValue({});
  render(first, send);
  const moves = buttons();
  let request;
  act(() => {
    request = moves[1].props.onClick();
    moves[1].props.onClick();
    moves[2].props.onClick();
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
  await act(async () => {
    reject(new Error('offline'));
    await request;
  });
  expect(content()).toContain('Move unconfirmed');
  render(structuredClone(first), send);
  await act(async () => {
    await buttons()[1].props.onClick();
  });
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  expect(content()).not.toContain('Move unconfirmed');
});

test('full storage and busy state block every method before submission', async () => {
  const send = mock();
  for (const full of [true, false]) {
    render({ ...start, full }, send, !full);
    if (full) expect(content()).toContain('Storage full');
    for (const button of buttons()) {
      expect(button.props.disabled).toBe(true);
      await act(async () => {
        await button.props.onClick();
      });
    }
  }
  expect(send).not.toHaveBeenCalled();
  render(start, send);
  expect(buttons().every((b) => !b.props.disabled)).toBe(true);
});

test('a rejected move shows the server error only on its own step', async () => {
  const send = mock().mockResolvedValue({ error: 'The trial has changed.' });
  render(start, send);
  await act(async () => {
    await buttons()[0].props.onClick();
  });
  expect(card.root.findByProps({ role: 'alert' }).children).toEqual([
    'The trial has changed.',
  ]);
  expect(content()).not.toContain('Move unconfirmed');
  render(first, send);
  expect(card.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

test('late rejection and stale handlers cannot change or submit the next day’s trial', async () => {
  const { promise, reject } = Promise.withResolvers();
  const send = mock(() => promise);
  render(first, send);
  const click = buttons()[0].props.onClick;
  let pending;
  act(() => {
    pending = click();
  });
  render({ ...start, day: '2024-01-02' }, send);
  await act(async () => {
    reject(new Error('late'));
    await pending;
    await click();
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(buttons().every((button) => !button.props.disabled)).toBe(true);
  expect(card.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

test('only a complete settlement shows the seal, target and actual rewards, including capped stock', () => {
  render(final);
  expect(buttons()).toHaveLength(0);
  expect(content()).toContain('Masterwork');
  expect(content()).toContain('Ideal heat 67°');
  expect(content()).toContain(
    'Spirit stones +68 · Dark iron +24 · Artifact essence +9',
  );
  expect(card.root.findAllByProps({ 'data-lit': true })).toHaveLength(2);
  render({ ...final, reward: { gain: { ore: 2 }, essence: 0, capped: true } });
  expect(content()).toContain(
    'Spirit stones +0 · Dark iron +2 · Artifact essence +0',
  );
  expect(content()).toContain('Actual gains');
  render({ ...start, day: '2024-01-02' });
  expect(content()).not.toContain('Ideal heat');
  expect(buttons()).toHaveLength(4);
});

test('missing, malformed and contradictory boards never reveal a target or accept a move', () => {
  for (const view of [
    null,
    {},
    { ...first, day: '2024-02-30' },
    { ...first, steps: ['constructor'] },
    { ...first, temperature: 101 },
    { ...first, purity: 40 },
    { ...first, hint: '67' },
    { ...first, milestones: [] },
    { ...first, done: true },
    { ...final, steps: ['gentle'] },
    { ...final, done: false },
    { ...final, target: 86 },
    { ...final, target: 35, hint: 'scorch' },
    { ...final, hint: 'hot' },
    {
      ...final,
      solves: 0,
      milestones: start.milestones.map(({ at }) => ({ at, lit: false })),
    },
    { ...final, grade: 'toString' },
    { ...final, reward: null },
    { ...final, full: true },
    { ...final, reward: { gain: { stone: 69 }, essence: 0 } },
    { ...final, reward: { gain: { coins: 5 }, essence: 2, capped: true } },
  ]) {
    render(view);
    expect(card.toJSON()).toBeNull();
  }
});

test('buttons preview only the heat and impurities that can still change', () => {
  render({
    ...start,
    steps: ['fierce', 'fierce'],
    temperature: 86,
    impurity: 14,
    purity: 52,
    hint: 'scorch',
  });
  const fierce = buttons()[1].findByType('span');
  expect(fierce.children.join('')).toBe('+14°');
  render({
    ...start,
    steps: ['steady', 'steady'],
    temperature: 52,
    impurity: 2,
    purity: 48,
    hint: 'warm',
  });
  expect(buttons()[3].findByType('small').children.join('')).toBe(
    'Purity +4 · Impurities −2',
  );
});
