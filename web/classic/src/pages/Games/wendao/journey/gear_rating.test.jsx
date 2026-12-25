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
import { beforeAll, describe, expect, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import GearRatingCard from './GearRatingCard';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

const rating = {
  score: 86,
  grade: 'A',
  equipped_slots: 4,
  best_set_pieces: 4,
  affix_coverage: 92,
  recommendation: 'upgrade_lowest_slot',
  builds: [
    { key: 'burst', fit_pct: 73 },
    { key: 'ward', fit_pct: 44 },
    { key: 'flow', fit_pct: 61 },
  ],
};

function renderCard(value = rating) {
  return create(
    <I18nextProvider i18n={i18n}>
      <GearRatingCard rating={value} />
    </I18nextProvider>,
  );
}

describe('GearRatingCard', () => {
  test('shows grade, score, diagnostics, and one recommendation', () => {
    const renderer = renderCard();
    const root = renderer.root;
    expect(
      root.findByProps({ 'data-testid': 'gear-rating-grade' }),
    ).toBeTruthy();
    expect(
      root.findByProps({ 'data-testid': 'gear-rating-score' }).children,
    ).toEqual(['86']);
    expect(
      root
        .findByProps({ 'data-testid': 'gear-rating-recommendation' })
        .children.join(''),
    ).toContain('Upgrade');
    expect(
      root.findAllByProps({ 'data-testid': 'gear-rating-builds' }),
    ).toHaveLength(0);
  });

  test('expands exactly three build comparison bars', () => {
    const renderer = renderCard();
    const toggle = renderer.root.findByProps({
      'data-testid': 'gear-rating-toggle',
    });
    act(() => toggle.props.onClick());
    const builds = renderer.root.findByProps({
      'data-testid': 'gear-rating-builds',
    });
    expect(
      builds.findAllByProps({ className: 'gear-rating-build' }),
    ).toHaveLength(3);
  });

  test('keeps an empty view safe and clamps score to the meter range', () => {
    const renderer = renderCard({ score: 240, grade: 'X' });
    const score = renderer.root.findByProps({
      'data-testid': 'gear-rating-score',
    });
    expect(score.children).toEqual(['100']);
    expect(
      renderer.root.findByProps({ 'data-testid': 'gear-rating-grade' }).props
        .className,
    ).toContain('is-c');
  });
});
