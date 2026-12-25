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
import en from '../../../../i18n/locales/en.json';
import {
  WendaoClockContext,
  WendaoContext,
  WendaoPanelContext,
} from '../context';
import ArrayTuningCard from './ArrayTuningCard';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

// 规则包里 1 号玩家的 12 月 24 日阵盘，首尾相邻且须重复点击。
const initial = {
  day: '2026-12-24',
  nodes: Object.freeze([0, 1, 0, 4, 3]),
  target: 2,
  solves: 6,
  solved: false,
  stone: 18,
  milestones: [3, 7, 14, 30].map((at) => ({ at, lit: at <= 6 })),
};
const answer = [0, 3, 3, 4];
const done = {
  ...initial,
  solved: true,
  solves: 7,
  milestones: initial.milestones.map(({ at }) => ({ at, lit: at <= 7 })),
};
const tomorrow = {
  ...initial,
  day: '2026-12-25',
  nodes: [4, 0, 4, 4, 4],
  target: 1,
};

let renderer;
const send = mock();
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
  send.mockReset();
});

function show(
  tuning,
  { busy = false, clock = null, state = {}, isActive = true } = {},
) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <WendaoClockContext.Provider value={clock}>
          <WendaoPanelContext.Provider value={{ isActive }}>
            <ArrayTuningCard tuning={tuning} busy={busy} act={send} />
          </WendaoPanelContext.Provider>
        </WendaoClockContext.Provider>
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (renderer) renderer.update(card);
    else renderer = create(card);
  });
}

const board = () => renderer.root.findByProps({ role: 'group' });
const nodes = () => board().findAllByType('button');
const labels = () => nodes().map((node) => node.props['aria-label']);
const buttons = () => renderer.root.findAllByType('button');
const reset = () => buttons()[5];
const submit = () => buttons()[6];
const text = () => JSON.stringify(renderer.toJSON());
function play(steps) {
  for (const i of steps) {
    const node = nodes()[i];
    expect(node.props.disabled).toBe(false);
    act(() => node.props.onClick());
  }
}

test('old saves without a puzzle have no card; the ring previews both neighbors and resets locally', () => {
  show(null);
  expect(renderer.toJSON()).toBeNull();
  for (const snapshot of [
    { day: initial.day },
    { ...initial, day: '2026-02-31' },
    { ...initial, nodes: '01043' },
    { ...initial, nodes: [0, 1, null, 4, 3] },
    { ...initial, target: 5 },
    { ...initial, milestones: [null] },
  ]) {
    show(snapshot);
    expect(renderer.toJSON()).toBeNull();
  }
  show(initial);
  expect(board().props['aria-label']).toBe('Target · Water');
  expect(nodes()).toHaveLength(5);
  expect(nodes().every((node) => node.findByType('svg'))).toBe(true);
  const original = labels();
  expect(original).toEqual([
    'Node 1 · Metal',
    'Node 2 · Wood',
    'Node 3 · Metal',
    'Node 4 · Earth',
    'Node 5 · Fire',
  ]);
  expect(text()).not.toContain('wendao.arrayTuning.');
  expect(reset().props.disabled).toBe(true);
  expect(submit().props.disabled).toBe(true);
  play([0]);
  expect(labels()).toEqual([
    'Node 1 · Wood',
    'Node 2 · Water',
    'Node 3 · Metal',
    'Node 4 · Earth',
    'Node 5 · Earth',
  ]);
  expect(text()).toContain('Moves 1 / 12');
  expect(text()).toContain('Aligned 1 / 5');
  play([4]);
  expect(labels()).toEqual([
    'Node 1 · Water',
    'Node 2 · Water',
    'Node 3 · Metal',
    'Node 4 · Metal',
    'Node 5 · Metal',
  ]);
  act(() => reset().props.onClick());
  expect(labels()).toEqual(original);
  expect(text()).toContain('Moves 0 / 12');
  expect(send).not.toHaveBeenCalled();
});

test('the twelfth move stops input until reset; busy and full stock block submission', async () => {
  show(initial);
  play(Array(12).fill(1));
  expect(nodes().every((b) => b.props.disabled)).toBe(true);
  expect(text()).toContain('Out of moves');
  expect(submit().props.disabled).toBe(true);
  await submit().props.onClick();
  expect(send).not.toHaveBeenCalled();
  act(() => reset().props.onClick());
  play(answer);
  show(initial, { busy: true });
  expect(buttons().every((b) => b.props.disabled)).toBe(true);
  show({ ...initial, full: true });
  expect(text()).toContain('Make room for 18 Spirit Stones');
  expect(submit().props.disabled).toBe(true);
  await submit().props.onClick();
  expect(send).not.toHaveBeenCalled();
  show(initial);
  expect(submit().props.disabled).toBe(false);
});

test('only an aligned sequence is posted, duplicate clicks are ignored and the server lights badges', async () => {
  show(initial);
  play(answer.slice(0, 3));
  expect(submit().props.disabled).toBe(true);
  show({ ...initial, nodes: [...initial.nodes] });
  play([4]);
  expect(text()).toContain('Aligned 5 / 5');
  expect(submit().props.disabled).toBe(false);
  expect(send).not.toHaveBeenCalled();
  await act(async () => {
    await Promise.all([submit().props.onClick(), submit().props.onClick()]);
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('tune_array', {
    steps: answer,
    expected_day: initial.day,
  });
  // 没收到结算快照时不冒充成功，保持原解可重试。
  expect(text()).toContain('Total solves · 6');
  expect(text()).toContain('Badge for 7 solves locked');
  expect(submit().props.disabled).toBe(false);
  show(done);
  expect(text()).toContain('You received 18 Spirit Stones');
  expect(text()).toContain('Total solves · 7');
  expect(text()).toContain('Badge for 7 solves unlocked');
  expect(text()).toContain('Badge for 14 solves locked');
  expect(buttons()).toHaveLength(5);
  expect(nodes().every((b) => b.props.disabled)).toBe(true);
  expect(labels().every((label) => label.endsWith('Water'))).toBe(true);
  expect(text()).not.toContain('wendao.arrayTuning.');
});

test('UTC midnight unmounts the old board, hides outdated receipts and refreshes once with retry', () => {
  const midnight = Date.parse(tomorrow.day) / 1000;
  let now = midnight - 1;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe: (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  const syncTravelHero = mock();
  const options = { clock, state: { syncTravelHero } };
  show(initial, options);
  play(answer);
  expect(syncTravelHero).not.toHaveBeenCalled();
  for (now = midnight; now <= midnight + 1; now++) {
    act(() => listeners.forEach((notify) => notify()));
  }
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(syncTravelHero).toHaveBeenCalledWith({ summary: true });
  expect(buttons()).toHaveLength(1);
  expect(text()).not.toContain('Aligned');
  show(done, {
    clock,
    state: { syncTravelHero, heroState: { loading: true } },
  });
  expect(buttons()[0].props.disabled).toBe(true);
  expect(text()).not.toContain('Spirit Stones');
  show(initial, options);
  act(() => buttons()[0].props.onClick());
  expect(syncTravelHero).toHaveBeenCalledTimes(2);
  show(tomorrow, options);
  expect(text()).toContain('Moves 0 / 12');
  expect(board().props['aria-label']).toBe('Target · Wood');
  expect(submit().props.disabled).toBe(true);
  expect(send).not.toHaveBeenCalled();
});

test('a new day snapshot resets the sequence even when there was no midnight tick', () => {
  show(initial);
  play([0, 3]);
  show(tomorrow);
  expect(text()).toContain('Moves 0 / 12');
  expect(reset().props.disabled).toBe(true);
  const state = {
    now: Date.parse(tomorrow.day) / 1000,
    syncTravelHero: mock(),
  };
  show(initial, { state, isActive: false });
  show(initial, { state, busy: true });
  expect(state.syncTravelHero).not.toHaveBeenCalled();
  show(initial, { state });
  expect(state.syncTravelHero).toHaveBeenCalledTimes(1);
});
