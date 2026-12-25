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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import ja from '../../../i18n/locales/ja.json';
import ru from '../../../i18n/locales/ru.json';
import vi from '../../../i18n/locales/vi.json';
import zh from '../../../i18n/locales/zh-CN.json';
import tw from '../../../i18n/locales/zh-TW.json';
import SectWeeklyExamCard from './SectWeeklyExamCard';

const i18n = i18next.createInstance();
const resources = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
const exam = {
  week: '2026-W52',
  reset_at: Date.parse('2026-12-28T00:00:00Z') / 1000,
  score: 60,
  sources: ['garden', 'study', 'patrol', 'alchemy', 'affairs'].map(
    (key, i) => ({
      key,
      each: 5,
      points: [20, 15, 10, 10, 5][i],
      max_points: 20,
    }),
  ),
  tiers: [
    {
      tier: 0,
      threshold: 30,
      claimed: false,
      claimable: true,
      reward: { stone: 120, herb: 60, rep: 5 },
    },
    {
      tier: 1,
      threshold: 60,
      claimed: false,
      claimable: true,
      reward: { stone: 200, herb: 80, ore: 40, rep: 10, essence: 5 },
    },
    {
      tier: 2,
      threshold: 100,
      claimed: false,
      claimable: false,
      reward: { stone: 320, herb: 120, ore: 80, rep: 20, essence: 10 },
    },
  ],
  perfect_weeks: 8,
  milestones: [3, 8, 16],
};
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: false,
    resources,
  });
});

afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('en');
});

function render(snapshot, busy = false) {
  const submit = mock();
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SectWeeklyExamCard exam={snapshot} busy={busy} act={submit} />
      </I18nextProvider>,
    );
  });
  return submit;
}

test('five accessible progress bars, score, rewards and seals follow the server snapshot and language', async () => {
  render(exam);
  const bars = tree.root.findAllByProps({ role: 'progressbar' });
  expect(bars.map((bar) => bar.props['aria-valuenow'])).toEqual([
    20, 15, 10, 10, 5,
  ]);
  expect(bars.map((bar) => bar.props['aria-valuemax'])).toEqual([
    20, 20, 20, 20, 20,
  ]);
  expect(bars.map((bar) => bar.props['aria-label'])).toEqual(
    exam.sources.map(
      ({ key }) => en.translation[`wendao.sectWeeklyExam.${key}`],
    ),
  );
  expect(
    tree.root.findByProps({ role: 'status' }).findByType('strong').children,
  ).toEqual(['60']);
  expect(
    tree.root
      .findAllByProps({ role: 'img' })
      .map((el) => el.props['aria-label']),
  ).toEqual(['Unlocked', 'Unlocked', 'Locked']);
  const text = JSON.stringify(tree.toJSON());
  for (const phrase of [
    '2026-W52',
    '00:00 UTC',
    'Perfect weeks · 8',
    'Pine Seal · 3 weeks',
    'Cloud Seal · 8 weeks',
    'Summit Seal · 16 weeks',
    'Spirit Stones',
    'Spirit Herbs',
    'Dark Iron',
    'Renown',
    'Artifact Essence',
  ]) {
    expect(text).toContain(phrase);
  }
  expect(text).not.toContain('wendao.');
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(bars[0].props['aria-label']).toBe('灵田收获 · 护园');
  expect(JSON.stringify(tree.toJSON())).toContain('累计满考 8 周');
  for (const [language, { translation }] of Object.entries(resources)) {
    await act(async () => {
      await i18n.changeLanguage(language);
    });
    const rendered = JSON.stringify(tree.toJSON());
    expect(rendered).toContain(translation['wendao.sectWeeklyExam.title']);
    for (const key of ['灵石', '灵草', '玄铁', '声望', '器魂']) {
      expect(rendered).toContain(translation[key]);
    }
    expect(rendered).not.toMatch(/wendao\.|{{|NaN|undefined/);
    if (['en', 'fr', 'ru', 'vi'].includes(language)) {
      expect(rendered).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('an explicit zero tier and the displayed week go through the shared action', () => {
  const submit = render(exam);
  const buttons = tree.root.findAllByType('button');
  expect(buttons.map((button) => button.props.disabled)).toEqual([
    false,
    false,
    true,
  ]);
  expect(buttons[2].children).toEqual(['40 more points']);
  act(() => buttons.forEach((button) => button.props.onClick()));
  expect(submit.mock.calls).toEqual([
    ['weekly_exam_claim', { tier: 0, expected_week: exam.week }],
    ['weekly_exam_claim', { tier: 1, expected_week: exam.week }],
  ]);
});

test('claimed, full and locked tiers cannot be submitted, even with a stale claimable flag', () => {
  const submit = render({
    ...exam,
    tiers: [
      { ...exam.tiers[0], claimed: true },
      { ...exam.tiers[1], full: true },
      { ...exam.tiers[2], claimable: true },
    ],
  });
  const buttons = tree.root.findAllByType('button');
  expect(buttons.map((button) => button.children[0])).toEqual([
    'Claimed',
    'Storage full',
    '40 more points',
  ]);
  for (const button of buttons) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();
});

test('a perfect score can unlock the final seal before claiming the top tier', () => {
  const submit = render({
    ...exam,
    score: 100,
    perfect_weeks: 16,
    sources: exam.sources.map((source) => ({ ...source, points: 20 })),
    tiers: exam.tiers.map((tier) => ({ ...tier, claimable: tier.tier === 2 })),
  });
  expect(tree.root.findAllByProps({ 'aria-label': 'Unlocked' })).toHaveLength(
    3,
  );
  const buttons = tree.root.findAllByType('button');
  expect(buttons.map((button) => button.props.disabled)).toEqual([
    true,
    true,
    false,
  ]);
  act(() => buttons[2].props.onClick());
  expect(submit).toHaveBeenCalledWith('weekly_exam_claim', {
    tier: 2,
    expected_week: exam.week,
  });
});

test('a pending request locks all three tiers', () => {
  const submit = render(exam, true);
  for (const button of tree.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();
});

for (const [name, snapshot] of [
  ['legacy', undefined],
  ['clock rollback', { ...exam, clock_stale: true }],
  ['missing reset', { ...exam, reset_at: null }],
  ['invalid week', { ...exam, week: '2026-W54' }],
  ['invalid milestone', { ...exam, milestones: [3, 8, null] }],
  ['incomplete', { ...exam, sources: exam.sources.slice(1) }],
  ['missing tier', { ...exam, tiers: [exam.tiers[0], null, exam.tiers[2]] }],
  [
    'invalid threshold',
    {
      ...exam,
      tiers: [{ ...exam.tiers[0], threshold: null }, ...exam.tiers.slice(1)],
    },
  ],
  [
    'invalid claim flag',
    {
      ...exam,
      tiers: [{ ...exam.tiers[0], claimable: 'false' }, ...exam.tiers.slice(1)],
    },
  ],
]) {
  test(`${name} snapshot hides claim controls`, () => {
    render(snapshot);
    expect(tree.toJSON()).toBeNull();
  });
}
