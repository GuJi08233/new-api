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
import { expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import cardPlays from '../../../../../../pkg/spire/testdata/card_plays.json';
import golden from '../../../../../../pkg/spire/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameMetaMap,
} from '../../../constants/game.constants';
import {
  applyAction,
  cardFor,
  createGame,
  intent,
  isOver,
  UPGRADE,
} from './engine';
import Board from './Board';

for (const run of golden) {
  test('Go and JS agree after every decision · ' + run.name, () => {
    let game = createGame(run.seed);
    let expected = run.initial;
    expect({ ...game, intent: intent(game) }).toEqual(expected);
    expect(run.steps).toHaveLength(run.actions.length);
    for (const [i, action] of run.actions.entries()) {
      const next = applyAction(game, action);
      expect(next).not.toBe(game);
      expected = { ...expected, ...run.steps[i] };
      expect({ ...next, intent: intent(next) }, 'step ' + i).toEqual(expected);
      game = next;
    }
    expect(isOver(game)).toBe(true);
    expect(applyAction(game, { type: 'end_turn' })).toBe(game);
  });
}

test('every base and upgraded card resolves against the same combat state as Go', () => {
  const initial = { ...createGame(cardPlays.seed), ...cardPlays.setup };
  expect(cardPlays.effects).toHaveLength(2 * UPGRADE);
  for (const [id, effect] of cardPlays.effects.entries()) {
    const game = { ...initial, hand: [id, ...initial.hand.slice(1)] };
    expect(applyAction(game, { type: 'play', index: 0 }), 'card ' + id).toEqual(
      {
        ...initial,
        hand: initial.hand.slice(1),
        discard: [id],
        moves: 1,
        plays: 1,
        ...effect,
      },
    );
  }
});

test('all three paths and all relic passives are exercised in the shared runs', () => {
  const played = new Set();
  const relics = new Set();
  for (const run of golden) {
    let game = createGame(run.seed);
    for (const a of run.actions) {
      if (a.type === 'play') played.add(game.hand[a.index] % UPGRADE);
      if (game.phase === 'combat') game.relics.forEach((id) => relics.add(id));
      game = applyAction(game, a);
    }
  }
  expect(played.size).toBe(21);
  expect(relics.size).toBe(6);
});

test('illegal plays, stray indices and actions from other rooms do not enter the log', () => {
  const game = createGame(87);
  for (const a of [
    null,
    {},
    { type: 'play' },
    { type: 'play', index: null },
    { type: 'play', index: '0' },
    { type: 'play', index: 0.2 },
    { type: 'play', index: -1 },
    { type: 'play', index: 5 },
    { type: 'end_turn', index: 0 },
    { type: 'end_turn', index: null },
    { type: 'draft', index: 0 },
    { type: 'rest' },
    { type: 'upgrade', index: 0 },
    { type: 'skip_draft' },
  ])
    expect(applyAction(game, a)).toBe(game);
  const spent = Array(3)
    .fill({ type: 'play', index: 0 })
    .reduce(applyAction, game);
  expect(game).toEqual(createGame(87));
  expect(spent.energy).toBe(0);
  expect(applyAction(spent, { type: 'play', index: 0 })).toBe(spent);
});

test('camp upgrades exactly one copy, persists through shuffles and cannot stack', () => {
  const run = golden.find((r) => r.name === 'blade');
  const camp = run.actions
    .slice(
      0,
      run.actions.findIndex((a) => a.type === 'upgrade'),
    )
    .reduce(applyAction, createGame(run.seed));
  expect(camp.phase).toBe('camp');
  const next = applyAction(camp, { type: 'upgrade', index: 2 });
  expect(next.deck.slice(0, 5)).toEqual([0, 0, UPGRADE, 0, 0]);
  expect(next.hand.concat(next.draw)).toContain(UPGRADE);
  expect(cardFor(UPGRADE).damage).toBe(10);
  const second = { ...next, phase: 'camp', floor: 8, hp: 23 };
  expect(applyAction(second, { type: 'upgrade', index: 2 })).toBe(second);
  expect(
    applyAction(second, { type: 'upgrade', index: second.deck.length }),
  ).toBe(second);
  expect(applyAction(second, { type: 'rest' }).hp).toBe(47);
});

test('the hub offers Spire once, as a points game under cards', async () => {
  const { readFileSync } = await import('node:fs');
  const { GAME_ICONS, GAME_PAGES } = await import('../registry');
  const indexSource = readFileSync(new URL('./index.jsx', import.meta.url), 'utf8');
  expect(indexSource).not.toContain('@douyinfe/semi-ui');
  expect(GAME_ICONS.spire.displayName).toBe('SpireIcon');
  expect(GAME_PAGES.spire).toBeDefined();
  expect(GAME_ORDER.filter((id) => id === 'spire')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('spire')).map((s) => s.key),
  ).toEqual(['cards']);
  expect(getGameMetaMap((k) => k).spire).toMatchObject({
    kind: 'skill',
    score: 'points',
    name: 'games.spire.name',
  });
});

test('clicks and keyboard send the same commands, and inspecting piles suspends shortcuts', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } });
  const previous = globalThis.window;
  const listeners = new EventTarget();
  globalThis.window = listeners;
  const actions = [];
  const press = (key, extra = {}) =>
    listeners.dispatchEvent(
      Object.assign(new Event('keydown'), { key, ...extra }),
    );
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <Board game={createGame(87)} act={(a) => actions.push(a)} />
        </I18nextProvider>,
      );
    });
    const hand = () =>
      tree.root
        .findByProps({ className: 'sp-cards sp-hand' })
        .findAllByType('button');
    expect(hand()).toHaveLength(5);
    act(() => hand()[0].props.onClick());
    press('1');
    press('e', { repeat: true });
    press('2', { ctrlKey: true });
    const piles = tree.root
      .findByProps({ className: 'sp-piles' })
      .findAllByType('button');
    act(() => piles[1].props.onClick());
    expect(
      tree.root
        .findByProps({ className: 'sp-panel' })
        .findAllByProps({ className: 'sp-price' }),
    ).toHaveLength(5);
    press('E');
    act(() => press('Escape'));
    press('E');
    expect(actions).toEqual([
      { type: 'play', index: 0 },
      { type: 'play', index: 0 },
      { type: 'end_turn' },
    ]);
  } finally {
    if (tree) act(() => tree.unmount());
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
