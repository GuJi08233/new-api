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
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { act, create } from 'react-test-renderer';
import { beforeAll, describe, expect, mock, test } from 'bun:test';

import en from '../../../../i18n/locales/en.json';

let BeastPatrolPanel;
let WendaoClockContext;
let i18n;

beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
  ({ default: BeastPatrolPanel } = await import('./BeastPatrolPanel'));
  ({ WendaoClockContext } = await import('../context'));
});

const rules = [
  {
    site: 'mist_valley',
    duration: 7200,
    stone: 90,
    herb: 120,
    ore: 0,
    essence: 8,
    rare_pct: 4,
  },
  {
    site: 'star_mine',
    duration: 14400,
    stone: 150,
    herb: 0,
    ore: 150,
    essence: 16,
    rare_pct: 7,
  },
  {
    site: 'ancient_ruin',
    duration: 28800,
    stone: 260,
    herb: 130,
    ore: 90,
    essence: 38,
    rare_pct: 16,
  },
];

const hero = (patrols = []) => ({
  now: 100,
  beast_out: 0,
  beasts: [
    {
      id: 1,
      kind: 'baihu',
      name: 'Azure',
      hatch: 0,
      awaken: 2,
      patrol_bonus_pct: 45,
    },
    { id: 2, kind: 'lu', hatch: 0, awaken: 0, patrol_bonus_pct: 0 },
  ],
  beast_patrols: patrols,
  beast_patrol_rules: rules,
});

const running = {
  id: 7,
  beast_id: 1,
  site: 'star_mine',
  start_at: 100,
  end_at: 200,
  bonus_pct: 45,
};

describe('BeastPatrolPanel', () => {
  test('filters eggs, deployed and patrolling beasts and falls back when the selected beast leaves', () => {
    const send = mock();
    const value = hero();
    value.beasts.push({ id: 3, hatch: 300 }, { id: 4 });
    value.beast_out = 4;
    const panel = (data) => (
      <I18nextProvider i18n={i18n}>
        <BeastPatrolPanel hero={data} busy={false} act={send} now={100} />
      </I18nextProvider>
    );
    let rendered;
    act(() => {
      rendered = create(panel(value));
    });
    const selects = rendered.root.findAllByType('select');
    expect(selects).toHaveLength(4);
    expect(
      selects[2].findAllByType('option').map((item) => item.props.value),
    ).toEqual([1, 2]);
    act(() => {
      selects[2].props.onChange({ target: { value: '2' } });
      selects[3].props.onChange({ target: { value: 'star_mine' } });
    });
    const start = () =>
      rendered.root.findByProps({ 'data-testid': 'beast-patrol-start-1' });
    act(() => {
      start().props.onClick();
    });
    expect(send).toHaveBeenCalledWith('start_beast_patrol', {
      beast: 2,
      site: 'star_mine',
    });
    const dispatched = {
      ...value,
      beast_patrols: [{ ...running, beast_id: 2 }],
    };
    act(() => {
      rendered.update(panel(dispatched));
    });
    expect(rendered.root.findAllByType('select')[0].props.value).toBe(1);
    expect(start().props.disabled).toBe(false);
    act(() => {
      start().props.onClick();
    });
    expect(send).toHaveBeenLastCalledWith('start_beast_patrol', {
      beast: 1,
      site: 'star_mine',
    });
    act(() => {
      rendered.update(panel({ ...dispatched, beasts: value.beasts.slice(1) }));
    });
    expect(start().props.disabled).toBe(true);
    act(() => {
      rendered.unmount();
    });
  });

  test('only a running countdown subscribes and the deadline switches recall to claim', () => {
    let time = 100;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => time,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const tick = (now) => {
      time = now;
      act(() => {
        for (const listener of listeners) listener();
      });
    };
    const send = mock();
    const commits = mock();
    const panel = (patrols) => (
      <I18nextProvider i18n={i18n}>
        <WendaoClockContext.Provider value={clock}>
          <React.Profiler id='patrol' onRender={commits}>
            <BeastPatrolPanel hero={hero(patrols)} busy={false} act={send} />
          </React.Profiler>
        </WendaoClockContext.Provider>
      </I18nextProvider>
    );
    let rendered;
    act(() => {
      rendered = create(panel([]));
    });
    expect(listeners.size).toBe(0);
    const idleCommits = commits.mock.calls.length;
    tick(101);
    expect(commits.mock.calls.length).toBe(idleCommits);
    act(() => {
      rendered.update(panel([running]));
    });
    expect(listeners.size).toBe(1);
    const control = (name) =>
      rendered.root.findByProps({ 'data-testid': `beast-patrol-${name}-7` });
    const preview = rendered.root.findAllByProps({
      className: 'beast-patrol-preview',
    })[0];
    expect(preview.children.join('')).toContain('stone 217');
    tick(199);
    expect(control('claim').props.disabled).toBe(true);
    expect(control('cancel').props.disabled).toBe(false);
    act(() => {
      control('cancel').props.onClick();
    });
    expect(send).toHaveBeenCalledWith('cancel_beast_patrol', { patrol_id: 7 });
    act(() => {
      rendered.update(panel([]));
    });
    expect(listeners.size).toBe(0);
    act(() => {
      rendered.update(panel([running]));
    });
    tick(200);
    expect(control('countdown').children.join('')).toBe('Treasure ready');
    expect(control('claim').props.disabled).toBe(false);
    expect(control('cancel').props.disabled).toBe(true);
    expect(listeners.size).toBe(0);
    act(() => {
      control('claim').props.onClick();
    });
    expect(send).toHaveBeenCalledWith('claim_beast_patrol', { patrol_id: 7 });
    act(() => {
      rendered.unmount();
    });
  });
});
