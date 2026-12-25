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
import { afterEach, beforeAll, beforeEach, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import replays from '../../../../../../pkg/solitaire/testdata/replay.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';

const i18n = i18next.createInstance();
const patch = mock();
const feedback = mock();
const sent = [];
const reads = [];
let current;
let response;
let page;
let Solitaire;
let createGame;
let legalTargets;
const turnstile = { ready: true, take: () => 'verify' };

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
  mock.module('@douyinfe/semi-ui', () => ({ Button: 'button' }));
  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <main>{children}</main>,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({
      info: { balance: 0, symbol: '✦' },
      loading: false,
      patch,
    }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    usePlayTurnstile: () => turnstile,
    PlayTurnstile: () => null,
  }));
  mock.module('../../../helpers', () => ({
    showError: mock(),
    API: {
      get: async (url) => {
        reads.push(url);
        return { data: { success: true, data: { session: current } } };
      },
      post: async (url, body) => {
        sent.push({ url, body });
        return { data: response };
      },
    },
  }));
  mock.module('../common/skill', () => ({
    SkillSide: () => null,
    GameClock: () => '01:00',
    formatClock: () => '01:01',
    playSkillFeedback: feedback,
    skillResultMessage: () => ({ text: 'Paid' }),
  }));
  mock.module('../common/sound', () => ({ playSound: mock() }));
  ({ createGame, legalTargets } = await import('./engine'));
  ({ default: Solitaire } = await import('./index'));
});

beforeEach(() => {
  sent.length = 0;
  reads.length = 0;
  patch.mockClear();
  feedback.mockClear();
  current = {
    session_id: 23,
    version: 7,
    status: 'playing',
    difficulty: 2,
    elapsed: 60,
    moves: 5,
    tableau: [[0, 8, 20], [22], [9], [], [13], [1], [0, 0, 51]],
    waste: [19, 12, 14],
    stock_count: 21,
    foundations: [0, 0, 0, 0],
    can_undo: true,
    can_auto_complete: false,
  };
  response = { success: true, data: { ...current, version: 8, moves: 6 } };
});

afterEach(() => act(() => page?.unmount()));

async function mount() {
  await act(async () => {
    page = create(
      <I18nextProvider i18n={i18n}>
        <Solitaire />
      </I18nextProvider>,
    );
  });
}

const buttons = () => page.root.findAllByType('button');
const button = (text) =>
  buttons().find(
    ({ props, children }) =>
      props['aria-label'] === text || children.includes(text),
  );
const click = async (text, event = 'onClick') => {
  const target = button(text);
  expect(target?.props.disabled).toBe(false);
  await act(async () => {
    await target.props[event]();
  });
};

test('registered as a two-level skill game in cards with its own icon', async () => {
  const { GAME_ICONS, GAME_PAGES } = await import('../registry');
  expect(GAME_ICONS.solitaire.displayName).toBe('SolitaireIcon');
  expect(GAME_PAGES.solitaire).toBeDefined();
  expect(GAME_ORDER.filter((key) => key === 'solitaire')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter(({ games }) => games.includes('solitaire')).map(
      ({ key }) => key,
    ),
  ).toEqual(['cards']);
  expect(getGameMetaMap(i18n.t).solitaire).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'Klondike Solitaire',
  });
  expect(getGameLevelNames(i18n.t).solitaire).toEqual([
    'Classic · Draw 1',
    'Challenge · Draw 3',
  ]);
});

test('preview cannot play, selected mode and verification token start a deal', async () => {
  response.data = current;
  current = null;
  await mount();
  expect(button('Draw cards, 24 left').props.disabled).toBe(true);
  await click('Challenge · Draw 3');
  await click('Deal');
  expect(sent).toEqual([
    {
      url: '/api/game/solitaire/start?turnstile=verify',
      body: { difficulty: 2 },
    },
  ]);
  expect(button('Draw cards, 21 left').props.disabled).toBe(false);
  expect(button('Auto-complete')).toBeUndefined();
});

test('selecting a run highlights only opposite-color destinations and submits the whole run', async () => {
  await mount();
  await click('Column 1 · 8♠');
  const targets = buttons().filter((b) =>
    b.props.className?.includes('is-target'),
  );
  expect(targets.map((b) => b.props['aria-label'])).toEqual(['Column 2 · 9♥']);
  expect(button('Column 1 · 7♥').props['aria-pressed']).toBe(true);
  await click('Column 2 · 9♥');
  expect(sent).toEqual([
    {
      url: '/api/game/solitaire/move',
      body: {
        session_id: 23,
        version: 7,
        action: 'move',
        from: 0,
        to: 1,
        count: 2,
      },
    },
  ]);
  expect(button('Column 1 · 8♠').props['aria-pressed']).toBe(false);
});

test('empty columns take kings, and foundation cards may return to the tableau', async () => {
  current.foundations[2] = 8;
  await mount();
  await click('Column 5 · K♠');
  expect(button('Column 4').props.className).toContain('is-target');
  await click('♦ foundation · 8♦');
  expect(button('Column 4').props.disabled).toBe(true);
  await click('Column 3 · 9♠');
  expect(sent[0].body).toMatchObject({ from: 9, to: 2, count: 1 });
});

test('double-click only sends an exposed, eligible card to its own foundation', async () => {
  await mount();
  await click('Column 1 · 8♠', 'onDoubleClick');
  await click('Column 1 · 7♥', 'onDoubleClick');
  expect(sent).toHaveLength(0);
  await click('Column 6 · A♠');
  await click('Column 6 · A♠');
  await click('Column 6 · A♠', 'onDoubleClick');
  await click('Waste pile · A♥', 'onDoubleClick');
  expect(sent.map((r) => r.body)).toEqual([
    { session_id: 23, version: 7, action: 'move', from: 5, to: 7, count: 1 },
    { session_id: 23, version: 8, action: 'move', from: 11, to: 8, count: 1 },
  ]);
  expect(button('Waste pile · Q♠')).toBeUndefined();
});

test('draw, recycle, undo and recover a lost response with the server version', async () => {
  await mount();
  response.data.stock_count = 0;
  await click('Draw cards, 21 left');
  response.data = { ...current, version: 9, stock_count: 24, waste: [] };
  await click('Turn the waste pile over');
  current = { ...current, version: 10 };
  response = { success: false, message: 'retry' };
  await click('Undo');
  expect(sent.map(({ body }) => [body.action, body.version])).toEqual([
    ['draw', 7],
    ['draw', 8],
    ['undo', 9],
  ]);
  expect(reads).toEqual([
    '/api/game/solitaire/state',
    '/api/game/solitaire/state?session_id=23',
  ]);
  expect(button('Draw cards, 21 left')).toBeDefined();
});

test('auto-complete requires the public tableau and server flag to agree', async () => {
  current.can_auto_complete = true;
  current.stock_count = 0;
  current.waste = [];
  await mount();
  expect(button('Auto-complete')).toBeUndefined();
});

test('auto-complete renders a final result and updates the balance once', async () => {
  current = {
    ...current,
    stock_count: 0,
    waste: [],
    tableau: [[13], [], [], [], [], [], []],
    foundations: [12, 13, 13, 13],
    can_auto_complete: true,
  };
  const result = {
    balance: 1,
    reward: 1,
    best_score: 2,
    progress: { earned_today: 1 },
  };
  response.data = {
    ...current,
    version: 8,
    status: 'finished',
    won: true,
    foundations: [13, 13, 13, 13],
    tableau: Array(7).fill([]),
    can_auto_complete: false,
    result,
  };
  await mount();
  await click('Auto-complete');
  expect(sent[0].body).toEqual({
    session_id: 23,
    version: 7,
    action: 'auto_complete',
  });
  expect(button('Auto-complete')).toBeUndefined();
  expect(button('Undo')).toBeUndefined();
  expect(feedback).toHaveBeenCalledTimes(1);
  expect(patch).toHaveBeenCalledWith({
    balance: 1,
    best_score: 2,
    progress: result.progress,
  });
  expect(page.root.findByProps({ role: 'status' }).children.join('')).toContain(
    '52',
  );
});

test('a retried final move restores the finished board without a second award', async () => {
  await mount();
  const result = {
    balance: 1,
    reward: 1,
    best_score: 2,
    progress: { earned_today: 1 },
  };
  response = { success: true, data: result };
  current = {
    ...current,
    version: 8,
    status: 'finished',
    won: true,
    foundations: [13, 13, 13, 13],
    stock_count: 0,
    waste: [],
    tableau: Array(7).fill([]),
    result,
  };
  await click('Column 6 · A♠', 'onDoubleClick');
  expect(reads.at(-1)).toBe('/api/game/solitaire/state?session_id=23');
  expect(button('Column 6 · A♠')).toBeUndefined();
  expect(button('♠ foundation · K♠')).toBeDefined();
  expect(feedback).toHaveBeenCalledTimes(1);
});

function availableMoves(board) {
  const moves = [];
  for (let from = 0; from <= 11; from++) {
    const limit = from < 7 ? board.tableau[from].length : 1;
    for (let count = 1; count <= limit; count++) {
      const targets = legalTargets(board, { from, count });
      for (const to of targets.sort((a, b) => a - b))
        moves.push([from, count, to]);
    }
  }
  return moves;
}

for (const replay of replays) {
  test(
    'Go and JS deal and replay identical views at difficulty ' +
      replay.difficulty,
    async () => {
      const game = await createGame(replay.difficulty, replay.seed);
      expect(game.piles.flat()).toEqual(replay.deck);
      const views = [game.view()];
      for (const [i, step] of replay.steps.entries()) {
        expect(game.score).toBe(0);
        expect(game.apply(step), 'step ' + i + ' ' + JSON.stringify(step)).toBe(
          true,
        );
        views.push(game.view());
      }
      const checksum = new Bun.CryptoHasher('sha256')
        .update(JSON.stringify(views))
        .digest('hex');
      expect(checksum).toBe(replay.views_sha256);
      const targets = new Bun.CryptoHasher('sha256')
        .update(JSON.stringify(views.map(availableMoves)))
        .digest('hex');
      expect(targets).toBe(replay.targets_sha256);
      expect(views.at(-1).won).toBe(true);
      expect(game.score).toBe(replay.difficulty);
      expect(game.apply({ action: 'undo' })).toBe(false);
    },
  );
}

test('rejected replay actions do not change the deal or reveal hidden cards', async () => {
  const game = await createGame(1, replays[0].seed);
  const before = game.view();
  for (const step of [
    { action: 'undo' },
    { action: 'auto_complete' },
    { action: 'finish', score: 2 },
    { action: 'move', from: 6, to: 0, count: 2 },
    { action: 'move', from: 12, to: 1 },
    { action: 'move', from: 11, to: 0 },
    { action: 'move', from: 7, to: 0 },
    { action: 'move', from: 0, to: 0 },
    { action: 'move', from: 0, to: 1, count: -1 },
  ]) {
    expect(game.apply(step)).toBe(false);
  }
  expect(game.view()).toEqual(before);
  expect(legalTargets(current, { from: 0, count: 3 })).toEqual([]);
  expect(legalTargets(current, { from: 11, count: 2 })).toEqual([]);
  expect(legalTargets(current, { from: 5, count: 1, card: 14 })).toEqual([]);
  expect(
    legalTargets(
      { ...current, tableau: [[8, 7], [22]] },
      { from: 0, count: 2 },
    ),
  ).toEqual([]);
});
