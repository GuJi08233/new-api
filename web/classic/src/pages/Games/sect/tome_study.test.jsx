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
