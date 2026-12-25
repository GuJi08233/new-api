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
import { afterEach, beforeAll, describe, expect, test, mock } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import { createSemiMock } from './sectTestMocks';

const i18n = i18next.createInstance();
let SpiritSpringCard, SectTextProvider, tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en },
    initImmediate: false,
  });
  mock.module('@douyinfe/semi-ui', createSemiMock);
  ({ SectTextProvider } = await import('./parts'));
  ({ default: SpiritSpringCard } = await import('./SpiritSpringCard'));
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const renderCard = (spring, actFn = mock(() => {})) => {
  tree = create(
    <I18nextProvider i18n={i18n}>
      <SectTextProvider>
        <SpiritSpringCard
          sect={{ spirit_spring: spring }}
          busy={false}
          act={actFn}
        />
      </SectTextProvider>
    </I18nextProvider>,
  );
  return { renderer: tree, actFn };
};

const baseSpring = {
  day: '2026-12-25',
  drawn_today: false,
  streak: 0,
  next_streak: 1,
  is_purple_day: false,
  preview: { stone: 100, herb: 50, ore: 30, rep: 10 },
};

describe('SpiritSpringCard', () => {
  test('renders the unclaimed state and sends expected_day', () => {
    const { renderer, actFn } = renderCard(baseSpring);
    const button = renderer.root.findByProps({
      className: 'sc-spirit-spring-draw',
    });
    expect(button.props.disabled).toBe(false);
    act(() => button.props.onClick());
    expect(actFn).toHaveBeenCalledWith('spring_draw', {
      expected_day: '2026-12-25',
    });
  });

  test('marks the seventh day as purple', () => {
    const { renderer } = renderCard({
      ...baseSpring,
      next_streak: 7,
      is_purple_day: true,
    });
    const marks = renderer.root.findAllByProps({
      className: 'sc-spirit-spring-mark is-purple',
    });
    expect(marks).toHaveLength(1);
  });

  test('renders the drawn state and disciple insight report', () => {
    const { renderer } = renderCard({
      ...baseSpring,
      drawn_today: true,
      streak: 3,
      last_report: {
        disciple_name: [0, 0, 1],
        event: 'watch_sword',
        exp: 120,
        gain: { rep: 8 },
      },
    });
    const button = renderer.root.findByProps({
      className: 'sc-spirit-spring-draw',
    });
    expect(button.props.disabled).toBe(true);
    expect(renderer.root.findByProps({ role: 'status' })).toBeTruthy();
  });
});
