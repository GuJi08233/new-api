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
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import { WendaoContext } from './context';

const i18n = i18next.createInstance();
let WeeklyDigestModal;
let buildWeeklyDigestText;
const get = mock();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en, fr },
    interpolation: { escapeValue: false },
  });
  mock.module('../../../helpers', () => ({
    showError: () => {},
    API: { get },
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
  test('changing language keeps the fetched digest and the expanded review', async () => {
    const instance = i18n.cloneInstance();
    const read = mock(() => 12);
    const { promise: requested, resolve } = Promise.withResolvers();
    const snapshot = Object.freeze({
      get tower_week() {
        return read();
      },
      tower_best: 20,
    });
    get.mockImplementationOnce(async () => {
      resolve();
      return { data: { success: true, data: snapshot } };
    });
    let renderer;
    try {
      act(() => {
        renderer = create(
          <React.StrictMode>
            <I18nextProvider i18n={instance}>
              <WeeklyDigestModal open />
            </I18nextProvider>
          </React.StrictMode>,
        );
      });
      // The lazy API import can finish after the initial React commit.
      await act(() => requested);
      const toggle = () =>
        renderer.root.findByProps({
          'data-testid': 'weekly-digest-advisor-toggle',
        });
      act(() => toggle().props.onClick());
      const share = () => renderer.root.findByType('textarea').props.value;
      expect(share()).toContain('12 this week');
      await act(async () => {
        await instance.changeLanguage('fr');
      });
      expect(get).toHaveBeenCalledTimes(1);
      expect(read).toHaveBeenCalledTimes(1);
      expect(toggle().props['aria-expanded']).toBe(true);
      expect(share()).toContain(
        instance.t('wendao.digest.shareTower', { week: 12, best: 20 }),
      );
    } finally {
      act(() => renderer?.unmount());
    }
  });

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
    expect(renderer.root.findByType('textarea').props.hidden).toBe(true);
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
    expect(fallback.root.findByType('textarea').props.hidden).toBe(false);
    expect(JSON.stringify(fallback.toJSON())).toContain(
      'Select the text above',
    );
  });
});

const serverMidnight = Date.parse('2026-12-27T16:00:00Z') / 1000;

test.each([
  ['无日历时按 UTC', Date.parse('2026-12-28T00:00:00Z') / 1000, {}],
  [
    '按功课重置时间',
    serverMidnight,
    {
      sectState: {
        sect: { daily: { day: '2026-12-27', reset_at: serverMidnight } },
      },
    },
  ],
  [
    '缺少功课时按星渊周结算时间',
    serverMidnight,
    {
      heroState: { hero: { tower: { ends: serverMidnight } } },
    },
  ],
])(
  '%s刷新含今日活跃的周报，过期数据和建议不会留到新周',
  async (_, midnight, calendar) => {
    const page = (now) =>
      wrap(
        <WendaoContext.Provider value={{ now, ...calendar }}>
          <WeeklyDigestModal open />
        </WendaoContext.Provider>,
      );
    const first = Promise.withResolvers();
    const next = Promise.withResolvers();
    get.mockClear();
    get
      .mockImplementationOnce(async () => {
        first.resolve();
        return { data: { success: true, data: digest } };
      })
      .mockImplementationOnce(() => next.promise);
    let renderer;
    try {
      act(() => {
        renderer = create(page(midnight - 2));
      });
      await act(() => first.promise);
      const toggle = () =>
        renderer.root.findByProps({
          'data-testid': 'weekly-digest-advisor-toggle',
        });
      act(() => toggle().props.onClick());
      await act(async () => renderer.update(page(midnight - 1)));
      expect(toggle().props['aria-expanded']).toBe(true);
      expect(get).toHaveBeenCalledTimes(1);
      await act(async () => renderer.update(page(midnight)));
      expect(renderer.root.findAllByType('textarea')).toHaveLength(0);
      expect(get).toHaveBeenCalledTimes(2);
      await act(async () => {
        next.resolve({
          data: {
            success: true,
            data: { ...digest, week: '2026-W53', tower_week: 0 },
          },
        });
      });
      expect(toggle().props['aria-expanded']).toBe(false);
      expect(renderer.root.findByType('textarea').props.value).toContain(
        '2026-W53',
      );
    } finally {
      act(() => renderer?.unmount());
    }
  },
);
