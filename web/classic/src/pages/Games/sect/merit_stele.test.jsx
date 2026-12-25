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
import en from '../../../i18n/locales/en.json';
import zh from '../../../i18n/locales/zh-CN.json';
import MeritSteleCard from './MeritSteleCard';

const i18n = i18next.createInstance();
const today = {
  day: '2026-12-25',
  score: 200,
  tier: 1,
  thresholds: [0, 100, 300, 600, 1000],
  breakdown: {
    buildings: 90,
    disciples: 20,
    grades: 14,
    harvests: 46,
    manuals: 30,
  },
  claimed: false,
  preview: { stone: 30, herb: 15 },
};
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en, 'zh-CN': zh },
    initImmediate: false,
  });
});

afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('en');
});

function render(stele, busy = false) {
  const submit = mock(() => {});
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <MeritSteleCard
          sect={{ merit_stele: stele }}
          busy={busy}
          act={submit}
        />
      </I18nextProvider>,
    );
  });
  return submit;
}

test('the five titles, score and contribution details follow the sect snapshot', async () => {
  render(today);
  const meter = tree.root.findByProps({ role: 'progressbar' });
  expect(meter.props['aria-valuenow']).toBe(200);
  expect(meter.props['aria-valuemax']).toBe(1000);
  expect(meter.props['aria-valuetext']).toContain('Rising Vein');
  const steps = tree.root.findAllByType('li');
  expect(steps.map((step) => step.findByType('b').children[0])).toEqual([
    '0',
    '100',
    '300',
    '600',
    '1000',
  ]);
  expect(steps[1].props['aria-current']).toBe('step');
  expect(
    tree.root.findAllByType('dd').map((item) => item.children.join('')),
  ).toEqual(['+90', '+20', '+14', '+46', '+30']);
  expect(JSON.stringify(tree.toJSON())).toContain('100 more merit');
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(steps.map((step) => step.findByType('span').children[0])).toEqual([
    '草创山门',
    '灵脉初兴',
    '名震九州',
    '洞天福地',
    '仙宗巨擘',
  ]);
  expect(JSON.stringify(tree.toJSON())).toContain(
    '再积 100 点功德，晋封「名震九州」',
  );
});

test('the daily button sends only the displayed UTC day through the sect action', () => {
  const submit = render(today);
  const button = tree.root.findByType('button');
  expect(button.props.disabled).toBe(false);
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Spirit Stones +30');
  expect(text).toContain('Spirit Herbs +15');
  expect(text).toContain('00:00 UTC');
  expect(text).not.toContain('Received on');
  act(() => button.props.onClick());
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith('merit_stipend', {
    expected_day: today.day,
  });
});

test('a later promotion cannot change the receipt or enable another claim', () => {
  const submit = render({
    ...today,
    score: 1100,
    tier: 4,
    claimed: true,
    preview: { stone: 60, herb: 30 },
    gain: { stone: 3 },
  });
  const meter = tree.root.findByProps({ role: 'progressbar' });
  expect(meter.props['aria-valuenow']).toBe(1000);
  expect(meter.props['aria-valuetext']).toContain('1100');
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Highest title attained');
  expect(text).toContain('Received on 2026-12-25');
  expect(text).toContain('Spirit Stones +3');
  expect(text).not.toContain('Spirit Stones +60');
  expect(text).not.toContain('Spirit Herbs');
  const button = tree.root.findByType('button');
  expect(button.props.disabled).toBe(true);
  act(() => button.props.onClick());
  expect(submit).not.toHaveBeenCalled();
});

test('a pending request locks the button without issuing a receipt', () => {
  const submit = render(today, true);
  const button = tree.root.findByType('button');
  expect(button.props.disabled).toBe(true);
  act(() => button.props.onClick());
  expect(submit).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).not.toContain('Received on');
});

test('full stores keep the stipend available for later', () => {
  const submit = render({ ...today, preview: {} });
  const button = tree.root.findByType('button');
  expect(button.props.disabled).toBe(true);
  act(() => button.props.onClick());
  expect(submit).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).toContain(
    en.translation['wendao.meritStele.full'],
  );
});

test('old snapshots and unfounded sects have no stele controls', () => {
  render(undefined);
  expect(tree.toJSON()).toBeNull();
});

test('a clock rollback hides stale receipts and claim controls until resync', () => {
  render({ ...today, clock_stale: true, gain: { stone: 30, herb: 15 } });
  expect(tree.toJSON()).toBeNull();
});

test('a partial snapshot cannot show an invalid progress bar or issue a claim', () => {
  render({ day: today.day, tier: 1 });
  expect(tree.toJSON()).toBeNull();
});
