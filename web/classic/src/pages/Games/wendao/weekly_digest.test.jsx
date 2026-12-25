import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';

const i18n = i18next.createInstance();
await i18n.init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en },
  interpolation: { escapeValue: false },
});
let WeeklyDigestModal;
let buildWeeklyDigestText;
beforeAll(async () => {
  mock.module('../../../helpers', () => ({
    showError: () => {},
    API: { get: async () => ({ data: { success: true, data: {} } }) },
  }));
  const module = await import('./WeeklyDigestModal');
  WeeklyDigestModal = module.default;
  buildWeeklyDigestText = module.buildWeeklyDigestText;
});
const wrap = (node) => <I18nextProvider i18n={i18n}>{node}</I18nextProvider>;
const digest = {
  week: '2026-W52',
  realm: 5,
  layer: 7,
  title: 'star_walker',
  seals: 4,
  tower_week: 12,
  tower_best: 20,
  codex_done: 43,
  codex_total: 50,
  road_points: 650,
  road_max_points: 1000,
  road_tier: 6,
  activity: 80,
  activity_max: 100,
  spirit_tree_level: 8,
  sect_name: 'Great Void Temple',
  sect_hall: 4,
  sect_disciples: 8,
  expedition_clears: 3,
  manuals: 2,
  alliance_name: 'Star River',
  alliance_level: 3,
  alliance_contribution: 99,
  alliance_week_damage: 1200,
  alliance_week_attacks: 4,
  verdict: 'tower',
};
const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);

afterEach(() => {
  if (originalNavigator)
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globalThis.navigator;
});

describe('WeeklyDigestModal', () => {
  test('renders the derived highlights and builds a localized share text', () => {
    const renderer = create(
      wrap(<WeeklyDigestModal open digest={digest} onClose={() => {}} />),
    );
    const content = JSON.stringify(renderer.toJSON());
    expect(content).toContain('Weekly Cultivation Digest');
    expect(content).toContain('Star Abyss Tower');
    expect(content).toContain('43/50');
    const text = buildWeeklyDigestText(digest, i18n.t);
    expect(text).toContain('[Celestial Gazette] Sect Master Review');
    expect(text).toContain('Star Abyss Tower: 12 this week · Best 20');
    expect(text).toContain('Alliance: Star River');
    expect(text).not.toMatch(/game_coin|rift|secret|\p{Script=Han}/u);
  });

  test('copies the poetic digest and leaves a manual fallback selection', async () => {
    const writeText = mock(async () => {});
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText } },
    });
    const renderer = create(
      wrap(<WeeklyDigestModal open digest={digest} onClose={() => {}} />),
    );
    await act(async () =>
      renderer.root
        .findByProps({ 'data-testid': 'weekly-digest-copy' })
        .props.onClick(),
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(renderer.toJSON())).toContain('Weekly digest copied');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async () => {
            throw new Error('denied');
          },
        },
      },
    });
    const select = mock(() => {});
    const fallback = create(
      wrap(<WeeklyDigestModal open digest={digest} onClose={() => {}} />),
      {
        createNodeMock: ({ type }) =>
          type === 'textarea' ? { focus: () => {}, select } : null,
      },
    );
    await act(async () =>
      fallback.root
        .findByProps({ 'data-testid': 'weekly-digest-copy' })
        .props.onClick(),
    );
    expect(select).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fallback.toJSON())).toContain(
      'Select the text above',
    );
  });
});
