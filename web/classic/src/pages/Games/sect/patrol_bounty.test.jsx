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
import PatrolBountyCard, { expiredPatrolReset } from './PatrolBountyCard';

const i18n = i18next.createInstance();
const day = '2026-12-25';
const now = Date.parse(`${day}T12:00:00Z`) / 1000;
const sect = {
  patrol_bounty: {
    day,
    bonus_pct: 30,
    patrol_count: 4,
    bounties: [
      { sector: 0, element: 0, reward: { stone: 42, herb: 16, ore: 8 } },
      { sector: 1, element: 4, reward: { stone: 18, herb: 48, ore: 10 } },
      { sector: 2, element: 2, reward: { stone: 24, herb: 14, ore: 34 } },
    ],
    milestones: [
      { target: 5, claimed: false },
      { target: 15, claimed: false },
      { target: 30, claimed: false },
    ],
  },
  disciples: [
    { id: 7, name: [0, 0, -1], element: 3, injured: 0 },
    { id: 8, name: [1, 1, -1], element: 1, injured: 0 },
  ],
};
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en, 'zh-CN': zh },
    initImmediate: false,
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(value = sect, props = {}) {
  const submit = mock(() => {});
  const card = (
    <I18nextProvider i18n={i18n}>
      <PatrolBountyCard
        sect={value}
        now={now}
        busy={false}
        act={submit}
        {...props}
      />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
  return submit;
}

const control = (name) =>
  tree.root.findByProps({ 'data-testid': 'patrol-bounty-' + name });

test('fire counters metal and the first route sends an explicit zero', () => {
  const submit = render();
  const routes = tree.root.findByProps({
    className: 'sc-patrol-bounty-routes',
  });
  expect(routes.findAllByType('button')).toHaveLength(3);
  act(() => control('disciple-8').props.onClick());
  expect(JSON.stringify(tree.toJSON())).not.toContain('Countering omen');
  const recommend = control('recommend-0');
  expect(recommend.props.disabled).toBe(false);
  act(() => recommend.props.onClick());
  expect(control('disciple').props.value).toBe('7');
  expect(JSON.stringify(tree.toJSON())).toContain('Countering omen · +30%');
  act(() => control('claim').props.onClick());
  expect(submit).toHaveBeenCalledWith('patrol_bounty', {
    sector: 0,
    disciple: 7,
    expected_day: day,
  });
});

test('wood counters earth on the south route and no match disables recommendation', () => {
  const submit = render();
  act(() => control('sector-1').props.onClick());
  expect(control('sector-1').props['aria-pressed']).toBe(true);
  expect(control('recommend-1').props.disabled).toBe(false);
  act(() => control('recommend-1').props.onClick());
  expect(control('disciple').props.value).toBe('8');
  expect(JSON.stringify(tree.toJSON())).toContain('Countering omen · +30%');
  act(() => control('claim').props.onClick());
  expect(submit).toHaveBeenCalledWith('patrol_bounty', {
    sector: 1,
    disciple: 8,
    expected_day: day,
  });
  act(() => control('sector-2').props.onClick());
  expect(control('recommend-2').props.disabled).toBe(true);
});

test('mission, injury, outpost and active fighters are excluded and a lost selection cannot submit', () => {
  const [first, second] = sect.disciples;
  const roster = {
    ...sect,
    expedition: { busy: [first.id], active: { team: [9] } },
    disciples: [
      first,
      { ...second, injured: now },
      { ...first, id: 9 },
      { ...first, id: 10, injured: now + 1 },
      { ...first, id: 11, mission: 1 },
      { ...first, id: 12, outpost: 1 },
      { ...first, id: 13 },
    ],
  };
  render(roster, { occupied: [13] });
  expect(
    control('disciple')
      .findAllByType('option')
      .map((option) => option.props.value),
  ).toEqual(['', 8]);
  expect(control('recommend-0').props.disabled).toBe(true);
  const submit = render(sect, { occupied: [8] });
  expect(control('disciple').props.value).toBe('');
  expect(control('claim').props.disabled).toBe(true);
  act(() => control('claim').props.onClick());
  expect(submit).not.toHaveBeenCalled();
  render(sect, { occupied: [7, 8] });
  expect(JSON.stringify(tree.toJSON())).toContain('No free disciple');
});

test('busy, full and rolled-back snapshots cannot issue patrols', () => {
  render(sect, { busy: true });
  expect(control('claim').props.disabled).toBe(true);
  expect(control('sector-1').props.disabled).toBe(true);
  expect(control('disciple').props.disabled).toBe(true);
  const submit = render({
    ...sect,
    patrol_bounty: { ...sect.patrol_bounty, full: true },
  });
  expect(control('claim').props.disabled).toBe(true);
  expect(JSON.stringify(tree.toJSON())).toContain('storehouse is full');
  act(() => control('claim').props.onClick());
  expect(submit).not.toHaveBeenCalled();
  render({
    ...sect,
    patrol_bounty: { ...sect.patrol_bounty, clock_stale: true },
  });
  expect(tree.toJSON()).toBeNull();
  render({});
  expect(tree.toJSON()).toBeNull();
});

test('a restored receipt shows the actual route, capped gain and bonus even after deployment', () => {
  render({
    ...sect,
    expedition: { busy: [8] },
    patrol_bounty: {
      ...sect.patrol_bounty,
      claimed: true,
      claimed_sector: 1,
      claimed_disciple: 8,
      claimed_bonus_pct: 30,
      gain: { ore: 2 },
      patrol_count: 5,
      milestones: [
        { target: 5, claimed: true },
        { target: 15 },
        { target: 30 },
      ],
    },
  });
  expect(control('sector-1').props['aria-pressed']).toBe(true);
  expect(control('sector-0').props['aria-pressed']).toBe(false);
  expect(control('disciple').props.value).toBe('8');
  expect(control('disciple').props.disabled).toBe(true);
  expect(
    tree.root.findAllByProps({ 'data-testid': 'patrol-bounty-claim' }),
  ).toHaveLength(0);
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain(
    'Received · 0 Spirit Stones · 0 Spirit Herbs · 2 Dark Iron',
  );
  expect(text).toContain('Countering omen · +30%');
  expect(text).toContain('✓ 5 / 15 / 30');
  expect(text).not.toMatch(/wendao\.patrolBounty|\p{Script=Han}/u);
});

test('UTC midnight removes an expired receipt and its status while awaiting sync', () => {
  const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
  const claimed = {
    ...sect,
    patrol_bounty: {
      ...sect.patrol_bounty,
      claimed: true,
      claimed_sector: 0,
      claimed_disciple: 7,
      gain: { stone: 42 },
    },
  };
  render(claimed, { now: midnight - 1 });
  expect(tree.root.findByProps({ role: 'status' })).toBeDefined();
  expect(expiredPatrolReset(day, midnight - 1)).toBe(0);
  expect(expiredPatrolReset(day, midnight)).toBe(midnight);
  render(claimed, { now: midnight });
  expect(tree.toJSON()).toBeNull();
});

test('a direct next-day refresh resets both selections before the next order', () => {
  render();
  act(() => control('sector-1').props.onClick());
  act(() => control('disciple-8').props.onClick());
  const tomorrow = {
    ...sect,
    patrol_bounty: { ...sect.patrol_bounty, day: '2026-12-26' },
  };
  const submit = render(tomorrow, { now: now + 86400 });
  expect(control('sector-0').props['aria-pressed']).toBe(true);
  expect(control('disciple').props.value).toBe('7');
  act(() => control('claim').props.onClick());
  expect(submit).toHaveBeenCalledWith('patrol_bounty', {
    sector: 0,
    disciple: 7,
    expected_day: '2026-12-26',
  });
});
