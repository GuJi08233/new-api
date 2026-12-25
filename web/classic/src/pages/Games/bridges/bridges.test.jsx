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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import golden from '../../../../../../pkg/bridges/testdata/golden.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import Board from './Board';
import BridgesRound from './Round';
import { analyze, generate, verify } from './engine';

const i18n = i18next.createInstance();
let page;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
});

afterEach(() => {
  if (page) act(() => page.unmount());
  page = null;
});

test('Bridges is a level-scored puzzle with an original icon and lazy page', () => {
  expect(GAME_ORDER.filter((key) => key === 'bridges')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('bridges')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(GAME_ICONS.bridges.displayName).toBe('BridgesIcon');
  expect(GAME_PAGES.bridges).toBeDefined();
  const t = i18n.t.bind(i18n);
  expect(getGameMetaMap(t).bridges).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'Bridges',
  });
  expect(getGameLevelNames(t).bridges).toEqual([
    'Easy 7×7',
    'Advanced 9×9',
    'Master 11×11',
  ]);
});

test('every Go seed yields the same island order, degrees and complete tree in JS', () => {
  expect(new Set(golden.deals.map((d) => d.difficulty))).toEqual(
    new Set([1, 2, 3]),
  );
  for (const { difficulty, seed, puzzle, bridges } of golden.deals) {
    expect(generate(difficulty, seed)).toEqual({ puzzle, bridges });
    expect(verify(puzzle, bridges)).toBe(true);
    expect(verify(puzzle, bridges.slice(1))).toBe(false);
  }
  for (const level of [0, 4, 1.5, null]) expect(generate(level, 0)).toBeNull();
  for (const seed of [-1, 0x100000000, NaN])
    expect(generate(1, seed)).toBeNull();
});

test('the shared checker corpus rejects crossings, disconnected groups and malformed lanes but accepts other solutions', () => {
  for (const check of golden.checks) {
    const puzzle = check.puzzle ?? golden.deals[check.deal].puzzle;
    expect(verify(puzzle, check.bridges), check.name).toBe(check.valid);
  }
  const { puzzle, bridges } = golden.deals[0];
  for (const bad of [null, {}, [], [null], bridges.concat(bridges[0])]) {
    expect(verify(puzzle, bad)).toBe(false);
  }
});

function mount(child) {
  act(() => {
    page = create(<I18nextProvider i18n={i18n}>{child}</I18nextProvider>);
  });
}

// Keep transport, Turnstile and the application shell out of the renderer.
// Every round owns its own callbacks, including the retry queue.
function mountRound({ records = [], ready = true } = {}) {
  const pending = {
    pending: records,
    hasPending: () => records.length > 0,
    beginSession: mock(),
    send: mock(),
    retry: mock(),
  };
  const requestStart = mock();
  const onSettled = mock();
  mount(
    <BridgesRound
      levels={getGameLevelNames(i18n.t.bind(i18n)).bridges}
      symbol='✦'
      pending={pending}
      ready={ready}
      GameClock={() => '00:00'}
      requestStart={requestStart}
      onSettled={onSettled}
    />,
  );
  return { requestStart, onSettled, ...pending };
}

function button(label) {
  return page.root
    .findAllByType('button')
    .find((b) => b.children.includes(label));
}
function island(id) {
  return page.root.findByProps({ 'data-island': id });
}
function lane(from, to) {
  return page.root.findAllByProps({ 'data-lane': from + '-' + to })[0];
}
function click(node) {
  expect(node.props.disabled).toBeFalsy();
  act(() => {
    node.props.onClick();
  });
}
function key(id, value) {
  act(() => island(id).props.onKeyDown({ key: value, preventDefault: mock() }));
}
function play(bridges) {
  for (const { from, to, count } of bridges) {
    for (let i = 0; i < count; i++) click(lane(from, to));
  }
}

test('two taps, lane cycling, keyboard, progress, undo and reversible reset', () => {
  const { puzzle } = golden.deals[1];
  mount(<Board puzzle={puzzle} active onSolved={mock()} />);
  expect(button('Undo').props.disabled).toBe(true);
  click(island(5));
  expect(island(5).props['aria-pressed']).toBe(true);
  expect(island(8).props['data-target']).toBe(true);
  expect(island(4).props['data-target']).toBe(false);
  click(island(8));
  expect(island(5).props['data-state']).toBe('full');
  expect(lane(5, 8).props['data-count']).toBe(1);
  click(lane(5, 8));
  expect(island(5).props['data-state']).toBe('over');
  expect(lane(5, 8).props['data-count']).toBe(2);
  click(lane(5, 8));
  expect(lane(5, 8).props['data-count']).toBe(0);
  click(button('Undo'));
  expect(lane(5, 8).props['data-count']).toBe(2);
  click(button('Reset'));
  expect(button('Reset').props.disabled).toBe(true);
  click(button('Undo'));
  expect(lane(5, 8).props['data-count']).toBe(2);
  click(island(0));
  key(0, 'Escape');
  expect(island(0).props['aria-pressed']).toBe(false);
  click(island(0));
  key(0, 'ArrowRight');
  expect(lane(0, 1).props['data-count']).toBe(1);
  expect(page.root.findByProps({ 'data-connected': false }).children).toContain(
    'Groups · 10',
  );
});

test('perpendicular paths are blocked in either order until the other bridge is removed', () => {
  mount(<Board puzzle={golden.deals[1].puzzle} active onSolved={mock()} />);
  // A tap on either side of a possible intersection builds the same link.
  const halves = page.root.findAllByProps({ 'data-lane': '3-4' });
  expect(halves).toHaveLength(2);
  click(halves[1]);
  expect(lane(3, 4).props['data-count']).toBe(1);
  click(button('Undo'));
  click(lane(1, 9));
  expect(lane(3, 4).props.disabled).toBe(true);
  click(island(3));
  expect(island(4).props['data-target']).toBe(false);
  click(island(4));
  expect(lane(3, 4).props['data-count']).toBe(0);
  expect(page.root.findByProps({ role: 'status' }).children[0]).toContain(
    'cross',
  );
  click(button('Undo'));
  click(lane(3, 4));
  expect(lane(1, 9).props.disabled).toBe(true);
});

test('matching every degree without connecting the groups never submits a win', () => {
  const check = golden.checks.find((c) => c.name === 'disconnected');
  const { puzzle } = golden.deals[check.deal];
  const done = mock();
  mount(<Board puzzle={puzzle} active onSolved={done} />);
  play(check.bridges);
  expect(page.root.findAllByProps({ 'data-state': 'full' })).toHaveLength(
    puzzle.islands.length,
  );
  expect(analyze(puzzle, check.bridges).components).toBeGreaterThan(1);
  expect(page.root.findByProps({ role: 'status' }).children[0]).toContain(
    'separate groups',
  );
  expect(done).not.toHaveBeenCalled();
});

test('new puzzle can be cancelled and a lost settlement retries only the original solution', async () => {
  const check = golden.checks.find((c) => c.name === 'alternate cycle');
  const { difficulty, puzzle } = golden.deals[check.deal];
  const { requestStart, send, beginSession, onSettled } = mountRound();
  requestStart.mockResolvedValueOnce({
    data: { difficulty, puzzle, session_id: 42 },
  });
  send.mockResolvedValueOnce({ network: true });
  click(button('Advanced 9×9'));
  await act(async () => {
    await button('Start building').props.onClick();
  });
  expect(requestStart).toHaveBeenCalledWith({ difficulty });
  expect(beginSession).toHaveBeenCalledWith(42);
  play(check.bridges.slice(0, 1));
  click(button('New puzzle'));
  click(button('Cancel'));
  expect(lane(0, 1).props['data-count']).toBe(1);
  play(check.bridges.slice(1));
  await act(async () => {});
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith({ session_id: 42, bridges: check.bridges });
  expect(island(0).props.disabled).toBe(true);
  expect(onSettled).not.toHaveBeenCalled();
  const result = { session_id: 42, reward: 1, balance: 1 };
  send.mockResolvedValueOnce({ data: result });
  await act(async () => {
    await button('Retry submission').props.onClick();
  });
  expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0]);
  expect(onSettled).toHaveBeenCalledWith(result);
  expect(onSettled).toHaveBeenCalledTimes(1);
  expect(button('Start building').props.disabled).toBe(false);
});

test('an unconfirmed earlier round blocks a new start and offers recovery', () => {
  const records = [{ sessionId: 87 }];
  const { retry } = mountRound({ records });
  expect(button('Start building').props.disabled).toBe(true);
  const recovery = page.root
    .findAllByType('button')
    .find((b) => b.children.some((text) => String(text).includes('#87')));
  click(recovery);
  expect(retry).toHaveBeenCalledWith(records[0]);
});

test('verification must be ready before opening a session', async () => {
  const { requestStart } = mountRound({ ready: false });
  const start = button('Start building');
  expect(start.props.disabled).toBe(true);
  await act(async () => {
    await start.props.onClick();
  });
  expect(requestStart).not.toHaveBeenCalled();
});

test('a mismatched start response cannot activate a board or replace a session', async () => {
  const { requestStart, beginSession, send } = mountRound();
  requestStart.mockResolvedValueOnce({
    data: { session_id: 9, difficulty: 3, puzzle: golden.deals[8].puzzle },
  });
  await act(async () => {
    await button('Start building').props.onClick();
  });
  expect(beginSession).not.toHaveBeenCalled();
  expect(island(0).props.disabled).toBe(true);
  expect(button('Start building').props.disabled).toBe(false);
  expect(send).not.toHaveBeenCalled();
});

test('the compact overview prevents overlapping edits and restores the same position on zoom', () => {
  const { puzzle } = golden.deals[8];
  mount(<Board puzzle={puzzle} active onSolved={mock()} />);
  const path = page.root.findAllByProps({ className: 'hashi-lane' })[0];
  click(path);
  click(page.root.findByProps({ className: 'hashi-fit' }));
  expect(
    page.root
      .findAllByProps({ className: 'hashi-lane' })
      .every((b) => b.props.disabled),
  ).toBe(true);
  expect(island(0).props.disabled).toBe(true);
  click(page.root.findByProps({ className: 'hashi-resume' }));
  expect(island(0).props.disabled).toBe(false);
  expect(path.props['data-count']).toBe(1);
});
