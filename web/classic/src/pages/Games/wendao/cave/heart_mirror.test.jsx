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
import { beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import {
  WendaoClockContext,
  WendaoContext,
  WendaoPanelContext,
} from '../context';
import HeartMirrorCard from './HeartMirrorCard';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

const initial = { day: '2026-12-24', step: 0, score: 0, scene: 'greed' };
const results = [
  { scene: 'greed', choice: 'clear', points: 2, comment: 'greed.still' },
  { scene: 'wrath', choice: 'clear', points: 1, comment: 'wrath.ripple' },
  { scene: 'doubt', choice: 'temper', points: 2, comment: 'doubt.still' },
];

function panel(mirror, send, busy = false) {
  return (
    <I18nextProvider i18n={i18n}>
      <HeartMirrorCard mirror={mirror} act={send} busy={busy} />
    </I18nextProvider>
  );
}

test('only the current vision is shown, with two equally available actions and no advance verdict', async () => {
  let renderer;
  const send = mock();
  act(() => {
    renderer = create(panel(null, send));
  });
  expect(renderer.toJSON()).toBeNull();
  act(() => renderer.update(panel(initial, send)));
  const root = renderer.root;
  expect(root.findByProps({ role: 'progressbar' }).props['aria-valuenow']).toBe(
    0,
  );
  expect(
    root.findByProps({ role: 'progressbar' }).findAllByType('span'),
  ).toHaveLength(3);
  const text = JSON.stringify(renderer.toJSON());
  expect(text).toContain(
    en.translation['wendao.heartMirror.scene.greed.verse'],
  );
  expect(text).not.toContain(
    en.translation['wendao.heartMirror.scene.wrath.verse'],
  );
  expect(text).not.toContain(
    en.translation['wendao.heartMirror.comment.greed.still'],
  );
  expect(text).not.toContain('wendao.heartMirror.');
  const buttons = root.findAllByType('button');
  expect(buttons.map((b) => b.children[0])).toEqual([
    'See through illusion',
    'Channel the shadow',
  ]);
  expect(buttons.every((b) => !b.props.disabled)).toBe(true);
  await act(async () => {
    await Promise.all(buttons.map((button) => button.props.onClick()));
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('heart_mirror_choose', {
    step: 0,
    choice: 0,
    expected_day: initial.day,
  });
  // 请求没有新快照时保持旧进度，下一次提交仍引用页面上的日期和步序。
  expect(root.findByProps({ role: 'progressbar' }).props['aria-valuenow']).toBe(
    0,
  );
  const second = {
    ...initial,
    step: 1,
    score: 2,
    scene: 'wrath',
    results: results.slice(0, 1),
  };
  act(() => renderer.update(panel(second, send, true)));
  expect(
    root.findAllByType('button').every((button) => button.props.disabled),
  ).toBe(true);
  expect(JSON.stringify(renderer.toJSON())).toContain(
    en.translation['wendao.heartMirror.comment.greed.still'],
  );
  act(() => renderer.update(panel(second, send)));
  await act(async () => {
    await root.findAllByType('button')[1].props.onClick();
  });
  expect(send).toHaveBeenLastCalledWith('heart_mirror_choose', {
    step: 1,
    choice: 1,
    expected_day: initial.day,
  });
  act(() => renderer.unmount());
});

test('completion renders the server receipt and verdict for each tier, without another claim action', () => {
  const send = mock();
  for (const tier of ['basic', 'superior']) {
    const history = [...results];
    if (tier === 'basic') {
      history[2] = {
        scene: 'doubt',
        choice: 'clear',
        points: 1,
        comment: 'doubt.ripple',
      };
    }
    const done = {
      day: initial.day,
      step: 3,
      score: tier === 'basic' ? 4 : 5,
      results: history,
      gift: { tier, exp: 0.5, stone: 3 },
    };
    let renderer;
    act(() => {
      renderer = create(panel(done, send));
    });
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain(en.translation[`wendao.heartMirror.gift.${tier}`]);
    expect(text).toContain(
      en.translation[`wendao.heartMirror.verdict.${tier}`],
    );
    expect(text).toContain('Received · Cultivation Qi +0.5 · Spirit Stones +3');
    for (const result of history) {
      expect(text).toContain(
        en.translation[`wendao.heartMirror.comment.${result.comment}`],
      );
    }
    expect(
      renderer.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
    ).toBe(3);
    expect(renderer.root.findAllByType('button')).toHaveLength(0);
    act(() => renderer.unmount());
  }
  expect(send).not.toHaveBeenCalled();
});

test('UTC midnight hides stale choices and receipts and allows retry after a stale refresh', () => {
  const midnight = Date.parse('2026-12-25T00:00:00Z') / 1000;
  let now = midnight - 1;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe: (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  const send = mock();
  const syncTravelHero = mock();
  const view = (snapshot, loading = false) => (
    <WendaoContext.Provider value={{ syncTravelHero, heroState: { loading } }}>
      <WendaoClockContext.Provider value={clock}>
        {panel(snapshot, send)}
      </WendaoClockContext.Provider>
    </WendaoContext.Provider>
  );
  let renderer;
  act(() => {
    renderer = create(view(initial));
  });
  expect(syncTravelHero).not.toHaveBeenCalled();
  for (now = midnight; now <= midnight + 1; now++) {
    act(() => listeners.forEach((notify) => notify()));
  }
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(syncTravelHero).toHaveBeenCalledWith({ summary: true });
  expect(renderer.root.findAllByType('button')).toHaveLength(1);
  expect(JSON.stringify(renderer.toJSON())).not.toContain(
    en.translation['wendao.heartMirror.scene.greed.verse'],
  );
  const stale = {
    day: initial.day,
    step: 3,
    score: 5,
    results,
    gift: { tier: 'superior', exp: 20, stone: 24 },
  };
  act(() => renderer.update(view(stale, true)));
  expect(renderer.root.findByType('button').props.disabled).toBe(true);
  expect(JSON.stringify(renderer.toJSON())).not.toContain('Spirit Stones');
  act(() => renderer.update(view(stale)));
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  const retry = renderer.root.findByType('button');
  expect(retry.children).toEqual([
    en.translation['wendao.heartMirror.refresh'],
  ]);
  expect(retry.props.disabled).toBe(false);
  act(() => {
    retry.props.onClick();
  });
  expect(syncTravelHero).toHaveBeenCalledTimes(2);
  act(() =>
    renderer.update(view({ ...initial, day: '2026-12-25', scene: 'doubt' })),
  );
  const buttons = renderer.root.findAllByType('button');
  expect(buttons).toHaveLength(2);
  expect(buttons.every((b) => !b.props.disabled)).toBe(true);
  expect(send).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  expect(listeners.size).toBe(0);
});

test('a hidden cave waits for activation and a pending write before refreshing an expired day', () => {
  const syncTravelHero = mock();
  const send = mock();
  const view = (isActive, busy) => (
    <WendaoContext.Provider
      value={{ now: Date.parse('2026-12-25T00:00:01Z') / 1000, syncTravelHero }}
    >
      <WendaoPanelContext.Provider value={{ isActive }}>
        {panel(initial, send, busy)}
      </WendaoPanelContext.Provider>
    </WendaoContext.Provider>
  );
  let renderer;
  act(() => {
    renderer = create(view(false, false));
  });
  expect(syncTravelHero).not.toHaveBeenCalled();
  act(() => renderer.update(view(true, true)));
  expect(syncTravelHero).not.toHaveBeenCalled();
  act(() => renderer.update(view(true, false)));
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});
