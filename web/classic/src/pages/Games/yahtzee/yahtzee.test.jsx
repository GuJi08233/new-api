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
import YahtzeeGame from './YahtzeeGame';

const i18n = i18next.createInstance();
const api = {
  gameGet: mock(),
  gamePost: mock(),
  withTurnstile: (url, token) => `${url}?turnstile=${token}`,
};
const onResult = mock();
const turnstile = { ready: true, take: () => 'verified' };
const start = {
  session_id: 27,
  version: 0,
  status: 'playing',
  dice: [4, 4, 5, 3, 6],
  rerolls_left: 2,
  scores: {},
  filled: 0,
  score: 0,
  upper_total: 0,
  upper_bonus: 0,
  yahtzee_bonus: 0,
  joker: false,
  bonus_available: 0,
  candidates: {
    ones: 0,
    twos: 0,
    threes: 3,
    fours: 8,
    fives: 5,
    sixes: 6,
    three_kind: 0,
    four_kind: 0,
    full_house: 0,
    small_straight: 30,
    large_straight: 0,
    yahtzee: 0,
    chance: 22,
  },
};
const rolled = {
  ...start,
  version: 1,
  dice: [4, 5, 3, 3, 6],
  rerolls_left: 1,
  candidates: { ...start.candidates, threes: 6, fours: 4, chance: 21 },
};
const scored = {
  ...start,
  version: 2,
  filled: 1,
  score: 21,
  scores: { chance: 21 },
  candidates: Object.fromEntries(
    Object.entries(start.candidates).filter(([key]) => key !== 'chance'),
  ),
};
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
});

beforeEach(() => {
  api.gameGet.mockReset();
  api.gamePost.mockReset();
  onResult.mockClear();
});

afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

async function mount(session) {
  api.gameGet.mockResolvedValueOnce({ data: { session } });
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <YahtzeeGame
          api={api}
          turnstile={turnstile}
          symbol='★'
          onResult={onResult}
        />
      </I18nextProvider>,
    );
  });
}

const buttons = () => tree.root.findAllByType('button');
const byText = (text) => buttons().find((node) => node.children.includes(text));
const die = (i) => tree.root.findAllByProps({ className: 'yd-slot' })[i];
const entry = (name) => tree.root.findByProps({ 'data-category': name });
const click = async (button) => {
  expect(button.props.disabled).toBeFalsy();
  await act(async () => button.props.onClick());
};

test('Yacht Dice is a free points game in one section with a lazy page and its own emblem', () => {
  expect(GAME_ORDER.filter((key) => key === 'yahtzee')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('yahtzee')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(getGameMetaMap(i18n.t).yahtzee).toMatchObject({
    kind: 'skill',
    score: 'points',
    name: 'Yacht Dice',
  });
  expect(GAME_PAGES.yahtzee).toBeDefined();
  expect(GAME_ICONS.yahtzee.displayName).toBe('YahtzeeIcon');
});

test('start, toggle holds, reroll once on double click, score and clear holds for the next turn', async () => {
  await mount(null);
  api.gamePost.mockResolvedValueOnce({ data: start });
  await click(byText('Roll the dice'));
  expect(api.gamePost).toHaveBeenCalledWith(
    '/api/game/yahtzee/start?turnstile=verified',
    {},
    expect.any(Function),
  );
  for (const [name, points] of Object.entries(start.candidates)) {
    expect(entry(name).findByType('b').children).toEqual([`+${points}`]);
    expect(entry(name).props.disabled).toBe(false);
  }
  await click(die(0));
  await click(die(1));
  await click(die(1));
  expect(die(0).props['aria-pressed']).toBe(true);
  expect(tree.root.findAllByProps({ className: 'yd-seal' })).toHaveLength(1);
  api.gamePost.mockResolvedValueOnce({ data: rolled });
  const roll = byText('Reroll').props.onClick;
  await act(async () => {
    await Promise.all([roll(), roll()]);
  });
  expect(api.gamePost).toHaveBeenCalledTimes(2);
  expect(api.gamePost).toHaveBeenLastCalledWith(
    '/api/game/yahtzee/roll',
    { session_id: 27, version: 0, hold: [true, false, false, false, false] },
    expect.any(Function),
  );
  expect(die(0).props['aria-pressed']).toBe(true);
  expect(tree.root.findAllByProps({ className: 'yd-spin' })).toHaveLength(4);
  expect(entry('chance').props['aria-label']).toBe('Score 21 for Chance');
  api.gamePost.mockResolvedValueOnce({ data: scored });
  await click(entry('chance'));
  expect(api.gamePost).toHaveBeenLastCalledWith(
    '/api/game/yahtzee/score',
    { session_id: 27, version: 1, category: 'chance' },
    expect.any(Function),
  );
  expect(die(0).props['aria-pressed']).toBe(false);
  expect(entry('chance').props.disabled).toBe(true);
  expect(entry('chance').findByType('b').children).toEqual(['21']);
  expect(onResult).not.toHaveBeenCalled();
});

test('all held and exhausted rolls disable rerolls but allow a legal Joker placement', async () => {
  await mount(start);
  for (let i = 0; i < 5; i++) await click(die(i));
  expect(byText('Reroll').props.disabled).toBe(true);
  await click(die(2));
  const joker = {
    ...start,
    version: 2,
    dice: [4, 4, 4, 4, 4],
    scores: { yahtzee: 50 },
    filled: 1,
    rerolls_left: 0,
    joker: true,
    bonus_available: 100,
    candidates: { fours: 20 },
  };
  api.gamePost.mockResolvedValueOnce({ data: joker });
  await click(byText('Reroll'));
  expect(die(2).props.disabled).toBe(true);
  expect(byText('Reroll').props.disabled).toBe(true);
  expect(entry('chance').props.disabled).toBe(true);
  expect(entry('fours').props.disabled).toBe(false);
  expect(
    tree.root.findByProps({ role: 'status' }).findByType('span').children,
  ).toContain('+100');
});

test('a scratched box stays filled and giving up requires separate confirmation', async () => {
  await mount(scored);
  await click(entry('ones'));
  expect(tree.root.findByType('dialog').props['aria-label']).toContain(
    'Score zero for Ones',
  );
  await click(byText('Cancel'));
  expect(api.gamePost).not.toHaveBeenCalled();
  await click(entry('ones'));
  const zero = {
    ...scored,
    version: 3,
    scores: { ...scored.scores, ones: 0 },
    filled: 2,
  };
  api.gamePost.mockResolvedValueOnce({ data: zero });
  await click(byText('Score zero'));
  expect(entry('ones').props.disabled).toBe(true);
  expect(entry('ones').findByType('b').children).toEqual(['0']);
  await click(byText('Give up'));
  expect(api.gamePost).toHaveBeenCalledTimes(1);
  const result = { score: 0, reward: 0, detail: { gave_up: true } };
  api.gamePost.mockResolvedValueOnce({
    data: { ...zero, version: 4, status: 'finished', candidates: {}, result },
  });
  await click(tree.root.findByType('dialog').findAllByType('button')[1]);
  expect(api.gamePost).toHaveBeenLastCalledWith(
    '/api/game/yahtzee/giveup',
    { session_id: 27, version: 3 },
    expect.any(Function),
  );
  expect(onResult).toHaveBeenCalledWith(result);
  const header = tree.root.findByProps({ className: 'yd-header' });
  expect(header.findByType('strong').children).toEqual(['0']);
  expect(byText('Play again')).toBeDefined();
});

test('a rejected final action recovers the other tab’s settlement and clears holds', async () => {
  await mount(scored);
  await click(die(1));
  const result = { score: 0, reward: 0, detail: { gave_up: true } };
  const finished = {
    ...scored,
    version: 3,
    status: 'finished',
    rerolls_left: 0,
    candidates: {},
    result,
  };
  api.gamePost.mockResolvedValueOnce({ error: 'changed' });
  api.gameGet.mockResolvedValueOnce({ data: { session: finished } });
  await click(entry('fours'));
  expect(api.gamePost).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith(result);
  expect(die(1).props['aria-pressed']).toBe(false);
  expect(entry('fours').props.disabled).toBe(true);
  expect(byText('Play again')).toBeDefined();
});

test('a lost final response recovers that session and reports the committed reward once', async () => {
  const { chance, ...scores } = start.candidates;
  await mount({
    ...start,
    version: 12,
    filled: 12,
    scores,
    candidates: { chance },
  });
  const result = {
    score: 207,
    reward: 1,
    balance: 3,
    progress: {},
    detail: { gave_up: false },
  };
  const finished = {
    ...start,
    version: 13,
    status: 'finished',
    score: 207,
    scores: { ...scores, chance },
    filled: 13,
    candidates: {},
    result,
  };
  api.gamePost.mockResolvedValueOnce({ network: true, error: 'offline' });
  api.gameGet.mockResolvedValueOnce({ data: { session: finished } });
  await click(entry('chance'));
  expect(api.gameGet).toHaveBeenLastCalledWith(
    '/api/game/yahtzee/state?session_id=27',
    expect.any(Function),
  );
  expect(api.gamePost).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith(result);
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(entry('chance').props.disabled).toBe(true);
  api.gamePost.mockResolvedValueOnce({ data: { ...start, session_id: 28 } });
  await click(byText('Play again'));
  expect(entry('chance').props.disabled).toBe(false);
});

test('rate limits keep local holds and a stale write refreshes the board without posting twice', async () => {
  await mount(start);
  await click(die(2));
  api.gamePost.mockResolvedValueOnce({ limited: true, error: 'wait' });
  await click(byText('Reroll'));
  expect(die(2).props['aria-pressed']).toBe(true);
  expect(api.gameGet).toHaveBeenCalledTimes(1);
  api.gamePost.mockResolvedValueOnce({ error: 'changed' });
  api.gameGet.mockResolvedValueOnce({ data: { session: scored } });
  await click(byText('Reroll'));
  expect(api.gamePost).toHaveBeenCalledTimes(2);
  expect(entry('chance').props.disabled).toBe(true);
  expect(die(2).props['aria-pressed']).toBe(false);
});
