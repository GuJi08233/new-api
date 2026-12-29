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

import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import TomeStudyPanel from './TomeStudyPanel';

const i18n = i18next.createInstance();
const today = {
  day: '2026-12-25',
  days: 12,
  total_level: 8,
  studied_today: false,
  stone: 28,
  exp: 12,
  milestones: [
    {
      tier: 1,
      required: 3,
      claimed: true,
      claimable: false,
      reward: { stone: 90, herb: 40 },
    },
    {
      tier: 2,
      required: 8,
      claimed: false,
      claimable: true,
      reward: { stone: 180, herb: 90 },
    },
    {
      tier: 3,
      required: 15,
      claimed: false,
      claimable: false,
      reward: { stone: 320, herb: 160 },
    },
  ],
};
const studied = { ...today, days: 13, studied_today: true, note: 6, exp: 0.5 };
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en, 'zh-CN': zhCN },
    initImmediate: false,
  });
});

afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('en');
});

function render(study, extra = {}) {
  const submit = mock(() => {});
  act(() => {
    const page = (
      <I18nextProvider i18n={i18n}>
        <TomeStudyPanel study={study} act={submit} {...extra} />
      </I18nextProvider>
    );
    if (tree) tree.update(page);
    else tree = create(page);
  });
  return submit;
}

test('study sends the displayed UTC day and keeps the note hidden until confirmation', () => {
  const submit = render({ ...today, note: 6 });
  const button = tree.root.findAllByType('button')[0];
  expect(button.props.disabled).toBe(false);
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Days studied · 12');
  expect(text).toContain('Spirit Stones +28 · Up to 12 Qi');
  expect(text).not.toContain(en.translation['wendao.tomeStudy.note6']);
  act(() => button.props.onClick());
  expect(submit.mock.calls).toEqual([
    ['tome_study', { expected_day: today.day }],
  ]);
  expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
});

test('shows actual XP, locks today’s action and translates the same note in place', async () => {
  const submit = render(studied);
  const button = tree.root.findAllByType('button')[0];
  expect(button.props.disabled).toBe(true);
  act(() => button.props.onClick());
  expect(submit).not.toHaveBeenCalled();
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Days studied · 13');
  expect(text).toContain('Cultivation XP +0.5');
  expect(text).toContain(en.translation['wendao.tomeStudy.note6']);
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(JSON.stringify(tree.toJSON())).toContain(
    zhCN.translation['wendao.tomeStudy.note6'],
  );
  expect(JSON.stringify(tree.toJSON())).not.toContain(
    en.translation['wendao.tomeStudy.note6'],
  );
});

test('progress stops at each threshold and only an available seal submits its tier', () => {
  const submit = render(studied);
  const bars = tree.root.findAllByType('progress');
  expect(bars.map(({ props }) => [props.value, props.max])).toEqual([
    [3, 3],
    [8, 8],
    [8, 15],
  ]);
  const buttons = tree.root.findAllByType('button').slice(1);
  expect(buttons.map(({ props }) => props.disabled)).toEqual([
    true,
    false,
    true,
  ]);
  expect(buttons.map(({ props }) => props.children)).toEqual([
    'Seal claimed',
    'Claim seal and gift',
    'Locked',
  ]);
  expect(JSON.stringify(tree.toJSON())).toContain(
    'Spirit Stones +180 · Spirit Herbs +90',
  );
  act(() => buttons.forEach(({ props }) => props.onClick()));
  expect(submit.mock.calls).toEqual([['tome_milestone_claim', { tier: 2 }]]);
});

test('busy blocks both writes even if a handler is invoked directly', () => {
  const submit = render(today, { busy: true });
  for (const button of tree.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();
});

test('an empty library prompts the first manual and offers no rewards', () => {
  const submit = render({
    ...today,
    total_level: 0,
    milestones: today.milestones.map((m) => ({
      ...m,
      claimable: false,
      claimed: false,
    })),
  });
  expect(JSON.stringify(tree.toJSON())).toContain(
    en.translation['wendao.tomeStudy.empty'],
  );
  for (const button of tree.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();
});

test('UTC rollover hides yesterday’s note while permanent seals stay available', () => {
  render(studied, { expired: true });
  expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  expect(tree.root.findAllByType('button')).toHaveLength(3);
  expect(tree.root.findAllByType('button')[1].props.disabled).toBe(false);

  const submit = render({ ...today, day: '2026-12-26', days: 13 });
  const button = tree.root.findAllByType('button')[0];
  expect(button.props.disabled).toBe(false);
  act(() => button.props.onClick());
  expect(submit.mock.calls).toEqual([
    ['tome_study', { expected_day: '2026-12-26' }],
  ]);
});

test('a stale claim flag cannot unlock a tier below its level requirement', () => {
  const submit = render({ ...today, total_level: 7 });
  const button = tree.root.findAllByType('button')[2];
  expect(button.props.disabled).toBe(true);
  expect(button.props.children).toBe('Locked');
  act(() => button.props.onClick());
  expect(submit).not.toHaveBeenCalled();
});

test('partial study results show zero XP and never expose a missing translation key', () => {
  render({ ...studied, exp: null, note: 8 });
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Cultivation XP +0');
  expect(text).not.toContain('wendao.tomeStudy.');
  expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
});

test('a legacy view without tome study adds no controls', () => {
  render(undefined);
  expect(tree.toJSON()).toBeNull();
});

test('the advisor stays read-only through UTC rollover and keeps both original payloads', () => {
  const library = {
    hall: 4,
    manuals: [
      { id: 1, school: 'array', level: 5 },
      { id: 2, school: 'body', level: 3 },
    ],
  };
  const submit = render(today, library);
  const toggle = tree.root.findByProps({
    'data-testid': 'tome-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  expect(submit).not.toHaveBeenCalled();
  const [studyButton, , secondSeal] = tree.root.findAllByType('button');
  act(() => {
    studyButton.props.onClick();
    secondSeal.props.onClick();
  });
  expect(submit.mock.calls).toEqual([
    ['tome_study', { expected_day: today.day }],
    ['tome_milestone_claim', { tier: 2 }],
  ]);
  render(studied, library);
  expect(JSON.stringify(tree.toJSON())).toContain(
    'Received today · 28 Spirit Stones and 0.5 Cultivation XP',
  );
  const claim = render(studied, { ...library, expired: true });
  const text = JSON.stringify(tree.toJSON());
  expect(text).not.toContain('0.5 Cultivation XP');
  expect(text).toContain(en.translation['games.wendao.tomeAdvisor.expired']);
  expect(text).toContain('Ready to claim · Seal of Harmony');
  act(() => tree.root.findAllByType('button')[1].props.onClick());
  expect(claim.mock.calls).toEqual([['tome_milestone_claim', { tier: 2 }]]);
});

test('compact snapshots retain the original gift and seal controls without inferring any manuals', () => {
  render(today, { hall: 4 });
  act(() =>
    tree.root
      .findByProps({ 'data-testid': 'tome-advisor-toggle' })
      .props.onClick(),
  );
  expect(tree.root.findAllByType('progress')).toHaveLength(3);
  expect(JSON.stringify(tree.toJSON())).toContain(
    en.translation['games.wendao.tomeAdvisor.partial'],
  );
  render(undefined, { hall: 4 });
  expect(tree.toJSON()).toBeNull();
});

test('malformed milestone records never mount broken claim controls', () => {
  for (const milestones of [null, [], [null], [{ tier: 1, required: NaN }]]) {
    render({ ...today, milestones }, { hall: 4 });
    expect(tree.toJSON()).toBeNull();
  }
});

test('invalid thresholds, duplicate tiers and non-boolean flags never enable a claim', () => {
  const second = today.milestones[1];
  for (const milestones of [
    [{ ...second, required: 1 }],
    [second, { ...second, claimed: true }],
    [{ ...second, claimable: 'false' }],
    [{ ...second, claimed: undefined }],
  ]) {
    const submit = render({
      ...today,
      total_level: milestones[0].required === 1 ? 7 : 8,
      milestones,
    });
    const buttons = tree.root.findAllByType('button').slice(1);
    for (const button of buttons) act(() => button.props.onClick());
    expect(submit).not.toHaveBeenCalled();
  }
});

test('a compact seal keeps its canonical reward without passing raw options to i18next', () => {
  render({
    ...today,
    milestones: [{ ...today.milestones[1], reward: undefined }],
  });
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Spirit Stones +180 · Spirit Herbs +90');
  expect(text).not.toContain('{{');
});

test('invalid dates, totals, missing status and throwing getters cannot submit study', () => {
  for (const patch of [
    { day: '2026-02-30' },
    { total_level: -1 },
    { total_level: 16 },
    { total_level: Infinity },
    { total_level: '8' },
    { studied_today: undefined },
    { studied_today: 0 },
  ]) {
    const submit = render({ ...today, ...patch });
    for (const button of tree.root.findAllByType('button')) {
      if (!button.props['aria-label']) act(() => button.props.onClick());
    }
    expect(submit).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).not.toMatch(/Infinity|NaN|undefined/);
  }
  render({
    ...today,
    get milestones() {
      throw Error('bad snapshot');
    },
  });
  expect(tree.toJSON()).toBeNull();
});

test('preview uses rank caps and malformed counters cannot leak into the UI', () => {
  render({ ...today, days: NaN, exp: Infinity, stone: -100 });
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Spirit Stones +28 · Up to 12 Qi');
  expect(text).not.toMatch(/-100|Infinity|NaN/);
});
