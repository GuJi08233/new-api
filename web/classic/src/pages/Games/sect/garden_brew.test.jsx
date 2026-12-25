/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import GardenBrewCard from './GardenBrewCard';

const i18n = i18next.createInstance();
const day = '2026-12-25';
const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
const view = {
  day,
  reset_at: midnight,
  ingredients: [0, 2, 4],
  attempts: [],
  done: false,
  count: 9,
  milestones: [3, 10, 25],
};
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(next = view, submit = mock(), now = midnight - 1) {
  const element = (
    <I18nextProvider i18n={i18n}>
      <GardenBrewCard
        sect={{ founded: true, garden_brew: next }}
        now={now}
        busy={false}
        act={submit}
      />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
  return tree.root;
}

const text = (node) =>
  typeof node === 'string' ? node : node.children?.map(text).join('');

test('shows three portion controls and validates the total before firing', () => {
  const submit = mock(() => true);
  const root = render(view, submit);
  const ranges = root.findAllByType('input');
  expect(ranges).toHaveLength(3);
  expect(root.findByProps({ className: 'sc-brew-submit' }).props.disabled).toBe(
    false,
  );
  act(() => ranges[0].props.onChange({ target: { value: '8' } }));
  expect(root.findByProps({ className: 'sc-brew-submit' }).props.disabled).toBe(
    true,
  );
  expect(text(root.findByProps({ role: 'status' }))).toContain('Total · 15 / 10');
});

test('submits an ordered recipe with a stable request id and shows directional clues', async () => {
  const submit = mock(async () => true);
  const root = render(view, submit);
  await act(async () => root.findByProps({ className: 'sc-brew-submit' }).props.onClick());
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit.mock.calls[0][0]).toBe('garden_brew');
  expect(submit.mock.calls[0][1].ratios).toEqual([3, 3, 4]);
  expect(submit.mock.calls[0][1].expected_day).toBe(day);
  expect(typeof submit.mock.calls[0][1].request_id).toBe('string');
});

test('ignores a second click while the first furnace request is in flight', async () => {
  let release;
  const submit = mock(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const root = render(view, submit);
  const button = root.findByProps({ className: 'sc-brew-submit' });
  act(() => {
    button.props.onClick();
    button.props.onClick();
  });
  expect(submit).toHaveBeenCalledTimes(1);
  await act(async () => {
    release(true);
  });
  expect(button.props.disabled).toBe(false);
});

test('hides an old UTC snapshot and reveals the recipe only in a completed view', () => {
  render(view, mock(), midnight);
  expect(tree.toJSON()).toBeNull();
  const done = {
    ...view,
    attempts: [{ ratios: [3, 3, 4], heat: [0, 0, 0], fit: 100 }],
    done: true,
    solved: true,
    target: [3, 3, 4],
    reward: { gain: { herb: 20 } },
  };
  const root = render(done);
  expect(text(root)).toContain('Secret recipe');
  expect(root.findAllByProps({ className: 'sc-brew-submit' })).toHaveLength(0);
});
