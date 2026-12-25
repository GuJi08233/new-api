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
import { afterEach, beforeAll, beforeEach, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import SpellingBeeStage from './SpellingBeeStage';

const i18n = i18next.createInstance();
const api = {
  gameGet: mock(),
  gamePost: mock(),
  withTurnstile: (url, token) => `${url}?turnstile=${token}`,
};
const onResult = mock();
const turnstile = { ready: true, take: () => 'test' };
const base = {
  session_id: 17,
  version: 0,
  center_letter: 'e',
  outer_letters: ['a', 'c', 'h', 'l', 'n', 'r'],
  found_words: [],
  score: 0,
  max_score: 140,
  progress: 0,
  rank: { percent: 0 },
  tiers: [0, 10, 25, 45, 65, 80].map((percent) => ({ percent })),
  word_count: 29,
  status: 'playing',
};
const step = {
  ...base,
  version: 1,
  score: 1,
  found_words: [{ word: 'each', score: 1, pangram: false }],
};
const finish = {
  ...step,
  version: 2,
  status: 'finished',
  result: { score: 1, balance: 0, reward: 0, progress: {} },
};
let tree;
let previousWindow;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
});
beforeEach(() => {
  previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: new EventTarget(),
  });
  api.gameGet.mockReset();
  api.gamePost.mockReset();
  onResult.mockClear();
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
  if (previousWindow)
    Object.defineProperty(globalThis, 'window', previousWindow);
  else delete globalThis.window;
});

async function mount(session) {
  api.gameGet.mockResolvedValueOnce({ data: { session } });
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SpellingBeeStage
          api={api}
          turnstile={turnstile}
          onResult={onResult}
          symbol='★'
        />
      </I18nextProvider>,
    );
  });
}

function button(text) {
  return tree.root
    .findAllByType('button')
    .find((node) => node.children.includes(text));
}

function key(key, options = {}) {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key,
    ...options,
  });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function outerLetters() {
  return tree.root
    .findAllByProps({ className: 'spellingbee-cell spellingbee-outer' })
    .map((node) => node.children[0].toLowerCase());
}

test('the puzzle section uses the localized game, lazy page and matching icon', () => {
  expect(GAME_ORDER.filter((game) => game === 'spellingbee')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('spellingbee')).map(
      (s) => s.key,
    ),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap(i18n.t).spellingbee.name).toBe('Spelling Bee');
  expect(GAME_PAGES.spellingbee).toBeDefined();
  expect(GAME_ICONS.spellingbee.displayName).toBe('SpellingBeeIcon');
});

test('the seven SVG cells shuffle only the outside and keep their letter controls aligned', async () => {
  await mount(base);
  expect(tree.root.findAllByType('polygon')).toHaveLength(7);
  expect(outerLetters()).toEqual(base.outer_letters);
  act(() => button('Shuffle hive').props.onClick());
  const shuffled = outerLetters();
  expect(shuffled).not.toEqual(base.outer_letters);
  expect([...shuffled].sort()).toEqual(base.outer_letters);
  act(() => {
    tree.root.findByProps({ 'aria-label': 'Center letter: E' }).props.onClick();
    button(shuffled[0].toUpperCase()).props.onClick();
  });
  expect(
    tree.root.findByProps({ className: 'spellingbee-draft' }).children,
  ).toEqual(['e' + shuffled[0]]);
  expect(api.gamePost).not.toHaveBeenCalled();
});

test('typing, backspace, Enter, finish and replay use the right session and version', async () => {
  await mount(null);
  api.gamePost.mockResolvedValueOnce({ data: base });
  await act(async () => button('Start hive').props.onClick());
  expect(api.gamePost).toHaveBeenCalledWith(
    '/api/game/spellingbee/start?turnstile=test',
    {},
    expect.any(Function),
  );
  act(() => {
    expect(key('x', { ctrlKey: true })).toBe(false);
    expect(key('x', { isComposing: true })).toBe(false);
    for (const letter of ['E', 'a', 'c', 'x', 'Backspace', 'h'])
      expect(key(letter)).toBe(true);
  });
  api.gamePost.mockResolvedValueOnce({ data: step });
  await act(async () => {
    key('Enter');
    key('Enter');
  });
  expect(api.gamePost).toHaveBeenCalledTimes(2);
  expect(api.gamePost).toHaveBeenLastCalledWith(
    '/api/game/spellingbee/guess',
    { word: 'each', session_id: 17, version: 0 },
    expect.any(Function),
  );
  api.gamePost.mockResolvedValueOnce({ data: finish });
  await act(async () => button('Finish and settle').props.onClick());
  expect(api.gamePost).toHaveBeenLastCalledWith(
    '/api/game/spellingbee/finish',
    { session_id: 17, version: 1 },
    expect.any(Function),
  );
  expect(onResult).toHaveBeenCalledWith(finish.result, false);
  expect(key('Enter')).toBe(false);
  api.gamePost.mockResolvedValueOnce({
    data: {
      ...base,
      session_id: 18,
      outer_letters: ['b', 'c', 'd', 'f', 'g', 'h'],
    },
  });
  await act(async () => button('Play again').props.onClick());
  expect(outerLetters()).toEqual(['b', 'c', 'd', 'f', 'g', 'h']);
});

test('server validation codes use localized text without losing the editable draft', async () => {
  await mount(step);
  act(() => button('E').props.onClick());
  await act(async () => button('Submit word').props.onClick());
  expect(tree.root.findByProps({ role: 'alert' }).children).toEqual([
    'Enter at least four letters.',
  ]);
  expect(api.gamePost).not.toHaveBeenCalled();
  act(() => {
    for (const letter of 'ach') key(letter);
  });
  api.gamePost.mockResolvedValueOnce({
    code: 'games.spellingbee.duplicate',
    error: 'server fallback',
  });
  await act(async () => button('Submit word').props.onClick());
  expect(tree.root.findByProps({ role: 'alert' }).children).toEqual([
    en.translation['games.spellingbee.duplicate'],
  ]);
  expect(
    tree.root.findByProps({ className: 'spellingbee-draft' }).children,
  ).toEqual(['each']);
  expect(api.gameGet).toHaveBeenCalledTimes(1);
});

test('a lost guess response recovers the Pangram badge and rank by session ID', async () => {
  await mount(base);
  act(() => {
    for (const letter of 'charnel') key(letter);
  });
  api.gamePost.mockResolvedValueOnce({ network: true, error: 'timeout' });
  api.gameGet.mockResolvedValueOnce({
    data: {
      session: {
        ...step,
        score: 14,
        progress: 10,
        rank: { percent: 10 },
        found_words: [{ word: 'charnel', score: 14, pangram: true }],
      },
    },
  });
  await act(async () => button('Submit word').props.onClick());
  expect(api.gameGet).toHaveBeenLastCalledWith(
    '/api/game/spellingbee/state?session_id=17',
    expect.any(Function),
  );
  expect(
    tree.root.findAllByProps({ className: 'spellingbee-progress-step' }),
  ).toHaveLength(6);
  expect(tree.root.findAllByProps({ className: 'is-reached' })).toHaveLength(2);
  expect(tree.root.findByType('em').children).toEqual(['Good Start']);
  expect(tree.root.findByType('b').children).toEqual(['Pangram']);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});
