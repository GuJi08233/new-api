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
import ErrorBoundary from '../ErrorBoundary';
import { lazyWithRetry } from '../lazyWithRetry';

let semiThemeInitPromise = null;
let themeObserversAttached = false;

const readBodyToken = (name) => {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof getComputedStyle !== 'function'
  ) {
    return '';
  }
  return getComputedStyle(document.body).getPropertyValue(name).trim();
};

// @visactor/vchart-theme-utils checks `!isNaN(value[0])`, which treats a
// leading space in an unminified CSS variable (e.g. " #ffffff") as numeric 0
// and wraps it into an invalid "rgba( #ffffff)" string.
const sanitizeThemeColor = (value) => {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  const wrappedMatch = trimmed.match(
    /^rgba\(\s+(#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^)]+\)|transparent)\s*\)$/i,
  );
  return wrappedMatch ? wrappedMatch[1] : trimmed;
};

export function buildVChartSemiTheme(generateVChartSemiTheme, mode) {
  const theme = generateVChartSemiTheme(mode);
  const palette = theme?.colorScheme?.default?.palette;
  const cardSurfaceBg = readBodyToken('--semi-color-bg-1');
  const axisLabelColor = readBodyToken('--semi-color-text-2');
  const axisBorderColor = readBodyToken('--semi-color-border');

  const normalizedPalette = palette
    ? Object.fromEntries(
        Object.entries(palette).map(([key, value]) => [
          key,
          sanitizeThemeColor(value),
        ]),
      )
    : null;

  return {
    ...theme,
    // Keep the canvas transparent so charts blend into frosted, tinted, or
    // dark cards instead of painting an opaque --semi-color-bg-0 rectangle.
    background: 'transparent',
    ...(normalizedPalette
      ? {
          colorScheme: {
            ...theme.colorScheme,
            default: {
              ...theme.colorScheme.default,
              palette: {
                ...normalizedPalette,
                // Label/point halos and crosshair badges read these keys; match
                // the card surface (--semi-color-bg-1) instead of page canvas.
                ...(cardSurfaceBg
                  ? {
                      backgroundColor: cardSurfaceBg,
                      axisMarkerFontColor: cardSurfaceBg,
                    }
                  : {}),
                // Match muted axis labels & soft theme-tinted baselines across
                // light/dark frosted and solid surfaces instead of harsh black.
                ...(axisLabelColor
                  ? { axisLabelFontColor: axisLabelColor }
                  : {}),
                ...(axisBorderColor
                  ? { axisDomainColor: axisBorderColor }
                  : {}),
              },
            },
          },
        }
      : {}),
  };
}

function ensureVChartSemiTheme() {
  if (!semiThemeInitPromise) {
    semiThemeInitPromise = import('@visactor/vchart-semi-theme')
      .then((themeApi) => {
        let lastThemeKey = '';
        let syncQueued = false;

        const syncTheme = () => {
          const mode = themeApi.getCurrentMode();
          const preset =
            typeof document !== 'undefined'
              ? document.documentElement?.dataset?.themePreset || ''
              : '';
          const nextKey = `${mode}:${preset}`;
          if (nextKey === lastThemeKey) {
            return;
          }
          lastThemeKey = nextKey;
          const theme = buildVChartSemiTheme(
            themeApi.generateVChartSemiTheme,
            mode,
          );
          themeApi.switchVChartSemiTheme(true, mode, theme);
        };

        syncTheme();

        if (
          !themeObserversAttached &&
          typeof MutationObserver !== 'undefined' &&
          typeof document !== 'undefined' &&
          document.body &&
          document.documentElement
        ) {
          themeObserversAttached = true;
          const scheduleSync = () => {
            if (syncQueued) {
              return;
            }
            syncQueued = true;
            queueMicrotask(() => {
              syncQueued = false;
              syncTheme();
            });
          };

          const observer = new MutationObserver(scheduleSync);
          observer.observe(document.body, {
            attributes: true,
            attributeFilter: ['theme-mode'],
          });
          observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-theme-preset'],
          });
        }
      })
      .catch(() => {
        semiThemeInitPromise = null;
      });
  }
  return semiThemeInitPromise;
}

const AsyncVChart = lazyWithRetry(() =>
  Promise.all([import('@visactor/react-vchart'), ensureVChartSemiTheme()]).then(
    ([mod]) => ({ default: mod.VChart }),
  ),
);

const LazyVChart = (props) => (
  <ErrorBoundary inline>
    <AsyncVChart {...props} />
  </ErrorBoundary>
);

export default LazyVChart;
