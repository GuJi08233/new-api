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
import en from '../../../i18n/locales/en.json';
import GardenWardCard from './GardenWardCard';

const i18n = i18next.createInstance();
const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
const today = {
  day: '2026-12-25',
  reset_at: midnight,
  beds: [2, 0, 1],
  count: 9,
  milestones: [3, 10, 25],
  base_gain: { herb: 20, stone: 10 },
  matched_gain: { herb: 28, stone: 14 },
};
const tomorrow = {
  ...today,
  day: '2026-12-26',
  reset_at: midnight + 86400,
  beds: [0, 1, 2],
};
const report = {
  day: today.day,
  bed: 0,
  pest: 2,
  ward: 2,
  matched: true,
  gain: { herb: 28, stone: 14 },
};
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(
  view,
  { submit = mock(), busy = false, now = midnight - 1 } = {},
) {
  const element = (
    <I18nextProvider i18n={i18n}>
      <GardenWardCard
        sect={{ founded: true, garden_ward: view }}
        now={now}
        busy={busy}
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
  typeof node === 'string' ? node : node.children.map(text).join('');
const click = (button) => act(() => button.props.onClick());
const confirm = () => tree.root.findByProps({ className: 'sc-ward-submit' });
const status = () => text(tree.root.findByProps({ role: 'status' }));

test('shows three illustrated clues and previews the selected pair before submitting explicit zeroes', () => {
  const submit = mock();
  const root = render(today, { submit });
  const [beds, remedies] = root.findAllByProps({ role: 'group' });
  const plots = beds.findAllByType('button');
  const wards = remedies.findAllByType('button');
  expect(plots).toHaveLength(3);
  expect(wards).toHaveLength(3);
  today.beds.forEach((pest, index) => {
    expect(plots[index].findAllByType('svg')).toHaveLength(1);
    expect(text(plots[index])).toContain(
      en.translation[`wendao.gardenWard.pest.${pest}`],
    );
    expect(text(plots[index])).toContain(
      en.translation[`wendao.gardenWard.hint.${pest}`],
    );
    expect(text(wards[index])).toBe(
      en.translation[`wendao.gardenWard.ward.${index}`],
    );
  });
  expect(confirm().props.disabled).toBe(true);
  click(plots[0]);
  expect(confirm().props.disabled).toBe(true);
  click(wards[2]);
  expect(status()).toContain('+40%');
  expect(status()).toContain('Spirit Herbs +28');
  expect(status()).toContain('Spirit Stones +14');
  click(wards[0]);
  expect(status()).toContain('Base reward');
  expect(status()).toContain('Spirit Herbs +20');
  expect(status()).toContain('Spirit Stones +10');
  expect(wards[2].props['aria-pressed']).toBe(false);
  expect(submit).not.toHaveBeenCalled();
  click(confirm());
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith('garden_ward', {
    bed: 0,
    ward: 0,
    expected_day: today.day,
  });
});

test('keeps choices during a request, blocks busy and full submissions, and clears them on a new UTC day', () => {
  const submit = mock();
  const root = render(today, { submit });
  const buttons = root.findAllByType('button');
  click(buttons[1]);
  click(buttons[3]);
  expect(status()).toContain('+40%');
  render(today, { submit, busy: true });
  for (const button of buttons) expect(button.props.disabled).toBe(true);
  click(confirm());
  render({ ...today, base_gain: {}, matched_gain: {} }, { submit });
  expect(status()).toContain('Storage is full');
  click(confirm());
  expect(submit).not.toHaveBeenCalled();
  render(today, { submit });
  expect(confirm().props.disabled).toBe(false);
  // 新快照直接替代旧快照，不依赖中间渲染一次空白页。
  render(tomorrow, { submit, now: midnight });
  expect(confirm().props.disabled).toBe(true);
  expect(root.findAllByProps({ 'aria-pressed': true })).toHaveLength(0);
  const next = root.findAllByType('button');
  click(next[2]);
  click(next[5]);
  click(confirm());
  expect(submit).toHaveBeenCalledWith('garden_ward', {
    bed: 2,
    ward: 2,
    expected_day: tomorrow.day,
  });
});

test('reports the server’s actual gain after replay and lights earned badges without another claim', () => {
  for (const count of [2, 3, 9, 10, 24, 25]) {
    const root = render({ ...today, count, last_report: report });
    expect(root.findAllByType('button')).toHaveLength(0);
    expect(text(root)).toContain('Today’s patrol is complete');
    expect(text(root)).toContain('Bed 1 · Frost moth · Warm dew');
    expect(text(root)).toContain(`Patrols · ${count}`);
    expect(status()).toContain('+40%');
    const badges = root.findAllByType('li');
    expect(badges).toHaveLength(3);
    today.milestones.forEach((target, i) => {
      expect(text(badges[i])).toContain(count >= target ? 'Earned' : 'Locked');
    });
  }
  const mild = { ...report, ward: 1, matched: false, gain: { herb: 4 } };
  const root = render({ ...today, last_report: mild });
  expect(text(root)).toContain('Sunfire powder');
  expect(status()).toContain('Base reward');
  expect(status()).toContain('Spirit Herbs +4');
  expect(status()).not.toContain('Spirit Stones');
  expect(text(root)).not.toMatch(/wendao\.gardenWard|{{/);
});

test('rejects stale UTC days even if reset_at is missing or too late', () => {
  for (const reset_at of [undefined, midnight + 86400]) {
    render({ ...today, reset_at, last_report: report }, { now: midnight });
    expect(tree.toJSON()).toBeNull();
  }
  render(tomorrow, { now: midnight - 1 });
  expect(tree.toJSON()).toBeNull();
});

test('hides missing, rolled-back and expired snapshots and drops yesterday’s report at UTC midnight', () => {
  for (const view of [
    undefined,
    {},
    { ...today, clock_stale: true },
    { ...today, beds: [0, 1, 1] },
    { ...today, beds: [0, 1, 3] },
  ]) {
    render(view);
    expect(tree.toJSON()).toBeNull();
  }
  const completed = { ...today, last_report: report };
  render(completed);
  render(completed, { now: midnight });
  expect(tree.toJSON()).toBeNull();
  const root = render({ ...tomorrow, last_report: report }, { now: midnight });
  expect(root.findAllByType('button')).toHaveLength(7);
  expect(text(root)).not.toContain('Today’s patrol is complete');
  expect(confirm().props.disabled).toBe(true);
});
