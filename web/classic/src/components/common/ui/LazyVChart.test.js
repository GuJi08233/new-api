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

import { afterEach, describe, expect, mock, test } from 'bun:test';
import VChart from '@visactor/vchart';
import { generateVChartSemiTheme } from '@visactor/vchart-semi-theme';
// Semi UI imports the browser-only animation runtime at module initialization.
mock.module('lottie-web', () => ({ default: {} }));
const { buildVChartSemiTheme } = await import('./LazyVChart');

const originalDocument = globalThis.document;
const originalGetComputedStyle = globalThis.getComputedStyle;

const stubSemiTokens = (tokens) => {
  globalThis.document = { body: {} };
  globalThis.getComputedStyle = () => ({
    getPropertyValue: (name) => tokens[name] ?? '',
  });
};

afterEach(() => {
  globalThis.document = originalDocument;
  globalThis.getComputedStyle = originalGetComputedStyle;
  VChart.ThemeManager.removeTheme('testTransparentLight');
  VChart.ThemeManager.removeTheme('testTransparentDark');
});

describe('VChart Semi theme background integration', () => {
  test('uses transparent canvas, card-surface halos, muted axis ticks, and unwraps leading-space CSS tokens in light mode', () => {
    stubSemiTokens({
      '--semi-color-bg-0': ' #dce7fa',
      '--semi-color-bg-1': ' #f6f8fe ',
      '--semi-color-bg-3': ' #ffffff',
      '--semi-color-text-0': ' #0f172a',
      '--semi-color-text-2': ' #515c7b',
      '--semi-color-border': ' rgba(91, 82, 240, 0.14)',
      '--semi-grey-9': '28, 31, 35',
    });

    const theme = buildVChartSemiTheme(generateVChartSemiTheme, 'light');
    const palette = theme.colorScheme.default.palette;
    expect(theme.background).toBe('transparent');
    expect(palette.backgroundColor).toBe('#f6f8fe');
    expect(palette.axisMarkerFontColor).toBe('#f6f8fe');
    expect(palette.axisLabelFontColor).toBe('#515c7b');
    expect(palette.axisDomainColor).toBe('rgba(91, 82, 240, 0.14)');
    expect(palette.popupBackgroundColor).toBe('#ffffff');
    expect(palette.primaryFontColor).toBe('#0f172a');

    VChart.ThemeManager.registerTheme('testTransparentLight', theme);
    const transformed = VChart.ThemeManager.getTheme(
      'testTransparentLight',
      true,
    );
    expect(transformed.background).toBe('transparent');
    expect(transformed.series.bar.label.style.stroke).toBe('#f6f8fe');
    expect(transformed.component.tooltip.panel.backgroundColor).toBe('#ffffff');
  });

  test('uses transparent canvas and dark card-surface tokens in dark mode', () => {
    stubSemiTokens({
      '--semi-color-bg-0': '#090f22',
      '--semi-color-bg-1': '#121b33',
      '--semi-color-bg-3': '#223052',
      '--semi-color-text-0': '#f8fafc',
      '--semi-color-text-2': '#9aa7c7',
      '--semi-color-border': 'rgba(255, 255, 255, 0.13)',
    });

    const theme = buildVChartSemiTheme(generateVChartSemiTheme, 'dark');
    const palette = theme.colorScheme.default.palette;
    expect(theme.background).toBe('transparent');
    expect(palette.backgroundColor).toBe('#121b33');
    expect(palette.axisMarkerFontColor).toBe('#121b33');
    expect(palette.axisLabelFontColor).toBe('#9aa7c7');
    expect(palette.axisDomainColor).toBe('rgba(255, 255, 255, 0.13)');

    VChart.ThemeManager.registerTheme('testTransparentDark', theme);
    const transformed = VChart.ThemeManager.getTheme(
      'testTransparentDark',
      true,
    );
    expect(transformed.background).toBe('transparent');
    expect(transformed.series.bar.label.style.stroke).toBe('#121b33');
    expect(transformed.component.tooltip.panel.backgroundColor).toBe('#223052');
  });
});
