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

import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { act, create } from 'react-test-renderer';
import { ThemeProvider } from './index';

const head = readFileSync(
  new URL('../../../index.html', import.meta.url),
  'utf8',
).split('</head>')[0];
const bootstrap = new Function(head.match(/<script>([\s\S]*?)<\/script>/)[1]);

let originals;
let renderer;
let classes;
let metaColor;

beforeEach(() => {
  classes = new Set();
  metaColor = undefined;
  const browser = {
    localStorage: { getItem: () => null },
    window: {
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      removeEventListener() {},
      setTimeout,
      clearTimeout,
    },
    document: {
      documentElement: {
        dataset: {},
        style: {},
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
        },
      },
      body: { setAttribute() {}, removeAttribute() {} },
      querySelector: (selector) =>
        selector === 'meta[name="theme-color"]'
          ? { setAttribute: (_, value) => (metaColor = value) }
          : null,
    },
  };
  originals = new Map();
  for (const [key, value] of Object.entries(browser)) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
});

afterEach(() => {
  if (renderer) act(() => renderer.unmount());
  renderer = undefined;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

function expectTheme(preset, glass, scheme, color) {
  const root = document.documentElement;
  expect(root.dataset.themePreset).toBe(preset);
  expect(root.dataset.themeGlass).toBe(glass);
  expect(root.style.colorScheme).toBe(scheme);
  expect(classes.has('dark')).toBe(scheme === 'dark');
  expect(metaColor).toBe(color);
}

function unavailable() {
  throw new Error('Unavailable');
}

test('light defaults are in place before the first blocked storage read', () => {
  classes.add('dark');
  let initial;
  localStorage.getItem = () => {
    const root = document.documentElement;
    initial ??= {
      ...root.dataset,
      dark: classes.has('dark'),
      scheme: root.style.colorScheme,
    };
    return unavailable();
  };
  bootstrap();
  expect(initial).toEqual({
    themePreset: 'classic',
    themeGlass: 'on',
    dark: false,
    scheme: 'light',
  });
  expectTheme('classic', 'on', 'light', '#F5F7FB');
});

test('blocked localStorage access still honors system dark mode', () => {
  Object.defineProperty(globalThis, 'localStorage', { get: unavailable });
  window.matchMedia = () => ({ matches: true });
  bootstrap();
  expectTheme('classic', 'on', 'dark', '#0B101B');
});

test('one failed storage key preserves the other preferences', () => {
  localStorage.getItem = (key) => {
    if (key === 'theme-preset') return unavailable();
    return key === 'theme-mode' ? 'dark' : 'false';
  };
  bootstrap();
  expectTheme('classic', 'off', 'dark', '#0B101B');
});

test.each(['toString', 'constructor', '__proto__', 'unknown'])(
  'bootstrap rejects preset %s before React mounts',
  (preset) => {
    localStorage.getItem = (key) => (key === 'theme-preset' ? preset : null);
    bootstrap();
    expectTheme('classic', 'on', 'light', '#F5F7FB');
  },
);

test.each([
  ['matchMedia', unavailable],
  [
    'matches getter',
    () => ({
      get matches() {
        return unavailable();
      },
    }),
  ],
])('%s failure falls back to light before and after mount', (_, matchMedia) => {
  window.matchMedia = matchMedia;
  localStorage.getItem = (key) => (key === 'theme-preset' ? 'ocean' : null);
  bootstrap();
  expectTheme('ocean', 'on', 'light', '#EFF7FA');
  act(() => {
    renderer = create(<ThemeProvider />);
  });
  expectTheme('ocean', 'on', 'light', '#EFF7FA');
});

test.each([
  ['addEventListener', 'removeEventListener', 'change'],
  ['addListener', 'removeListener'],
])('%s tracks system changes and unsubscribes', (add, remove, ...args) => {
  const query = { matches: false, [add]: mock(), [remove]: mock() };
  window.matchMedia = () => query;
  act(() => {
    renderer = create(<ThemeProvider />);
  });
  const onChange = query[add].mock.calls[0].at(-1);
  expect(query[add]).toHaveBeenCalledWith(...args, onChange);
  act(() => onChange({ matches: true }));
  expectTheme('classic', 'on', 'dark', '#0B101B');
  act(() => renderer.unmount());
  renderer = undefined;
  expect(query[remove]).toHaveBeenCalledWith(...args, onChange);
});
