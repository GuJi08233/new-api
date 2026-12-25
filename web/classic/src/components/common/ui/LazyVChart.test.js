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

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { VChart as ReactVChart } from '@visactor/react-vchart';
import VChart from '@visactor/vchart';
import { generateVChartSemiTheme } from '@visactor/vchart-semi-theme';
// Semi UI imports the browser-only animation runtime at module initialization.
mock.module('lottie-web', () => ({ default: {} }));
const { buildVChartSemiTheme } = await import('./LazyVChart');

const originalDocument = globalThis.document;
const originalGetComputedStyle = globalThis.getComputedStyle;
const originalMutationObserver = globalThis.MutationObserver;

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

describe('LazyVChart theme synchronization', () => {
  const manager = VChart.ThemeManager;
  let renderer, renderChart, switchTheme, warn, previousTheme;
  let mode, colors, observers;

  beforeEach(() => {
    previousTheme = manager.getCurrentThemeName();
    // Only stub canvas rendering. Use the installed Semi theme entry point.
    renderChart = spyOn(ReactVChart, 'render').mockReturnValue(null);
    switchTheme = spyOn(manager, 'setCurrentTheme');
    warn = spyOn(console, 'warn').mockImplementation(() => {});
    mode = null;
    colors = {
      '--semi-color-text-2': '#94a3b8',
      '--semi-color-bg-3': '#202c43',
    };
    stubSemiTokens(colors);
    document.body.getAttribute = (name) =>
      name === 'theme-mode' ? mode : null;
    document.documentElement = { dataset: { themePreset: 'classic' } };
    observers = [];
    globalThis.MutationObserver = class {
      constructor(callback) {
        this.notify = callback;
        this.targets = [];
        observers.push(this);
      }
      observe(target, options) {
        this.targets.push([target, options]);
      }
    };
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
    globalThis.MutationObserver = originalMutationObserver;
    renderChart.mockRestore();
    switchTheme.mockRestore();
    warn.mockRestore();
    manager.setCurrentTheme(previousTheme);
    manager.removeTheme('semiDesignLight');
    manager.removeTheme('semiDesignDark');
  });

  test('applies light mode without a body attribute and shares one observer across mounts', async () => {
    // Separate module instances exercise cold starts despite React.lazy caching.
    const { default: LazyVChart } = await import('./LazyVChart.jsx?light');
    await act(async () => {
      renderer = create([
        createElement(LazyVChart, { key: 1 }),
        createElement(LazyVChart, { key: 2 }),
      ]);
    });
    expect(renderChart).toHaveBeenCalledTimes(2);
    expect(manager.getCurrentThemeName()).toBe('semiDesignLight');
    expect(manager.getCurrentTheme().background).toBe('transparent');
    act(() => renderer.unmount());
    await act(async () => {
      renderer = create(createElement(LazyVChart));
    });
    expect(switchTheme).toHaveBeenCalledTimes(1);
    expect(observers).toHaveLength(1);
    expect(observers[0].targets).toEqual([
      [document.body, { attributes: true, attributeFilter: ['theme-mode'] }],
      [
        document.documentElement,
        { attributes: true, attributeFilter: ['data-theme-preset'] },
      ],
    ]);
  });

  test('recovers from a failed observer registration without blocking chart rendering', async () => {
    const failure = new Error('observer registration failed');
    spyOn(MutationObserver.prototype, 'observe').mockImplementationOnce(() => {
      throw failure;
    });
    const { default: LazyVChart } = await import('./LazyVChart.jsx?observe');
    await act(async () => {
      renderer = create(createElement(LazyVChart));
    });
    expect(renderChart).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.any(String), failure);
    expect(observers).toHaveLength(1);
    expect(observers[0].targets).toHaveLength(2);
    expect(manager.getCurrentThemeName()).toBe('semiDesignLight');
  });

  test('retries the same dark preset after a failed first switch and keeps listening', async () => {
    mode = 'dark';
    const failure = new Error('first theme switch failed');
    switchTheme.mockImplementationOnce(() => {
      throw failure;
    });
    const { default: LazyVChart } = await import('./LazyVChart.jsx?dark');
    await act(async () => {
      renderer = create(createElement(LazyVChart));
    });
    expect(renderChart).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.any(String), failure);
    expect(manager.getCurrentThemeName()).toBe('semiDesignDark');
    expect(switchTheme).toHaveBeenCalledTimes(2);
    expect(observers).toHaveLength(1);
    const { notify } = observers[0];
    const palette = () => manager.getCurrentTheme().colorScheme.default.palette;
    expect(palette().axisLabelFontColor).toBe('#94a3b8');

    colors['--semi-color-text-2'] = '#84b6ce';
    colors['--semi-color-bg-3'] = '#1a384d';
    document.documentElement.dataset.themePreset = 'ocean';
    notify();
    await Promise.resolve();
    expect(palette().axisLabelFontColor).toBe('#84b6ce');
    expect(palette().popupBackgroundColor).toBe('#1a384d');
    expect(switchTheme).toHaveBeenCalledTimes(3);

    mode = null;
    notify();
    document.documentElement.dataset.themePreset = 'classic';
    notify();
    await Promise.resolve();
    expect(manager.getCurrentThemeName()).toBe('semiDesignLight');
    notify();
    await Promise.resolve();
    expect(switchTheme).toHaveBeenCalledTimes(4);
  });
});
