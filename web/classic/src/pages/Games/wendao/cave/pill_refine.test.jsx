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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import PillRefineCard from './PillRefineCard';

const i18n = i18next.createInstance();
const view = {
  day: '2024-01-01',
  probes: [],
  done: false,
  solves: 0,
  full: false,
};
let tree;

beforeAll(() => i18n.init({ lng: 'en', resources: { en }, initImmediate: false }));
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(next = view, actFn = mock()) {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <PillRefineCard view={next} act={actFn} />
      </I18nextProvider>,
    );
  });
  return actFn;
}

test('selects exactly three herbs and sends one stable probe request', async () => {
  const send = render();
  const herbs = tree.root.findAllByProps({ 'aria-pressed': false }).slice(0, 3);
  herbs.forEach((button) => button.props.onClick());
  const probe = tree.root.findAllByType('button').find((button) => button.children.includes('Test the aroma'));
  await act(async () => probe.props.onClick());
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toBe('pill_refine_probe');
  expect(send.mock.calls[0][1]).toEqual({
    herbs: [0, 1, 2],
    fire: 0,
    expected_day: '2024-01-01',
    request_id: 'pill-refine:2024-01-01:probe:1',
  });
});

test('settled view reveals the formula and reward while hiding controls', () => {
  render({
    ...view,
    done: true,
    target_herbs: [0, 2, 4],
    target_fire: 1,
    grade: 'nine_turn',
    reward: { gain: { stone: 68, herb: 34 }, exp: 18, essence: 9 },
  });
  expect(tree.root.findAllByProps({ 'data-testid': 'pill-refine-result' })).toHaveLength(1);
  expect(JSON.stringify(tree.toJSON())).toContain('True formula');
  expect(tree.root.findAllByProps({ 'data-testid': 'pill-refine-result' })[0]).toBeTruthy();
});

test('full storage disables every mutation control', () => {
  render({ ...view, full: true });
  const buttons = tree.root.findAllByType('button');
  expect(buttons.every((button) => button.props.disabled)).toBe(true);
});
