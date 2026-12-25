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
import { act as renderAct, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext, WendaoContext } from '../context';
import CaveIncenseCard from './CaveIncenseCard';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

const incense = {
  day: '2026-12-24',
  total_days: 13,
  progress: 6,
  chest: { stone: 60, herb: 30, ore: 15 },
  options: [
    { kind: 0, key: 'sandalwood', cost: {}, exp: 25, resources: { stone: 12 } },
    {
      kind: 1,
      key: 'lotus',
      cost: { herb: 12 },
      exp: 50,
      resources: { stone: 24 },
    },
    {
      kind: 2,
      key: 'ambergris',
      cost: { stone: 30 },
      exp: 100,
      resources: { ore: 12 },
    },
  ],
};

function render(props) {
  return create(
    <I18nextProvider i18n={i18n}>
      <CaveIncenseCard incense={incense} {...props} />
    </I18nextProvider>,
  );
}

test('unavailable and old hero views have no incense action', () => {
  expect(render({ incense: undefined }).toJSON()).toBeNull();
  expect(render({ incense: { day: incense.day } }).toJSON()).toBeNull();
});

test('previews three aromas and submits the explicit kind and displayed UTC day', () => {
  const act = mock(() => {});
  const tree = render({ act, res: { herb: 12, stone: 30 } });
  const buttons = tree.root.findAllByType('button');
  expect(buttons).toHaveLength(3);
  const text = JSON.stringify(tree.toJSON());
  for (const value of [
    'Soothing Sandalwood',
    'Free',
    'Cultivation +25',
    'Spirit Stones +12',
    'Purifying Blue Lotus',
    'Spirit Herbs × 12',
    'Cultivation +50',
    'Spirit Stones +24',
    'Ambergris of Focus',
    'Spirit Stones × 30',
    'Cultivation +100',
    'Dark Iron +12',
    'Days lit in total · 13',
  ]) {
    expect(text).toContain(value);
  }
  expect(text).not.toMatch(/wendao\.incense\.|\p{Script=Han}/u);
  const progress = tree.root.findByProps({ role: 'progressbar' });
  expect(progress.props['aria-valuenow']).toBe(6);
  expect(progress.children).toHaveLength(7);
  expect(progress.findAllByProps({ className: 'is-lit' })).toHaveLength(6);
  for (const [kind, button] of buttons.entries()) {
    expect(button.props.disabled).toBe(false);
    button.props.onClick();
    expect(act).toHaveBeenLastCalledWith('light_incense', {
      kind,
      expected_day: incense.day,
    });
  }
});

test('the seventh-day chest cannot fund the cost and busy blocks every choice', () => {
  const act = mock(() => {});
  const tree = render({ act, res: { herb: 11, stone: 29 } });
  const [free, lotus, amber] = tree.root.findAllByType('button');
  expect(free.props.disabled).toBe(false);
  expect(lotus.props.disabled).toBe(true);
  expect(amber.props.disabled).toBe(true);
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Not enough Spirit Herbs');
  expect(text).toContain('Not enough Spirit Stones');
  lotus.props.onClick();
  amber.props.onClick();
  const pending = render({ act, busy: true, res: { herb: 12, stone: 30 } });
  for (const button of pending.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    button.props.onClick();
  }
  expect(act).not.toHaveBeenCalled();
});

test('the receipt replaces the choices and shows actual gains with the opened chest', () => {
  const receipt = { ...incense.options[1], exp: 0.5, chest: incense.chest };
  const tree = render({
    incense: {
      ...incense,
      options: undefined,
      progress: 7,
      total_days: 14,
      receipt,
    },
  });
  expect(tree.root.findAllByType('button')).toHaveLength(0);
  expect(
    tree.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
  ).toBe(7);
  expect(tree.root.findAllByProps({ className: 'is-lit' })).toHaveLength(7);
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Lit today · Purifying Blue Lotus');
  expect(text).toContain('Cultivation +0.5');
  expect(text).not.toContain('Cultivation +50');
  expect(text).toContain('Seven-Day Serenity Chest opened');
  expect(text).toContain(
    'Spirit Stones +60 · Spirit Herbs +30 · Dark Iron +15',
  );
});

test('a free stick at the bottleneck shows resources without unearned cultivation', () => {
  const receipt = {
    kind: 0,
    key: 'sandalwood',
    cost: {},
    resources: { stone: 12 },
  };
  const tree = render({ incense: { ...incense, receipt } });
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Lit today · Soothing Sandalwood');
  expect(text).toContain('Cultivation at limit');
  expect(text).toContain('Spirit Stones +12');
  expect(text).not.toContain('Cultivation +');
  expect(text).not.toContain('Chest opened');
});

test('UTC midnight retires the old receipt and waits for the new server day', () => {
  let now = Date.parse('2026-12-24T23:59:59Z') / 1000;
  let tick;
  const clock = {
    getSnapshot: () => now,
    subscribe: (listener) => {
      tick = listener;
      return () => {
        tick = null;
      };
    },
  };
  const syncTravelHero = mock(() => {});
  const act = mock(() => {});
  const view = (snapshot, loading) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <WendaoContext.Provider
          value={{ syncTravelHero, heroState: { loading } }}
        >
          <CaveIncenseCard incense={snapshot} act={act} />
        </WendaoContext.Provider>
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  const yesterday = {
    ...incense,
    options: undefined,
    progress: 7,
    total_days: 14,
    receipt: { ...incense.options[0], chest: incense.chest },
  };
  let tree;
  renderAct(() => {
    tree = create(view(yesterday, false));
  });
  expect(tree.root.findAllByType('button')).toHaveLength(0);
  expect(syncTravelHero).not.toHaveBeenCalled();
  renderAct(() => {
    now++;
    tick();
  });
  expect(syncTravelHero).toHaveBeenCalledWith({ summary: true });
  renderAct(() => {
    tree.update(view(yesterday, true));
  });
  expect(tree.root.findByType('button').props.disabled).toBe(true);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Lit today');
  renderAct(() => {
    now++;
    tick();
  });
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(act).not.toHaveBeenCalled();

  const today = { ...incense, day: '2026-12-25', total_days: 14, progress: 0 };
  renderAct(() => {
    tree.update(view(today, false));
  });
  expect(tree.root.findAllByProps({ className: 'is-lit' })).toHaveLength(0);
  const buttons = tree.root.findAllByType('button');
  expect(buttons).toHaveLength(3);
  buttons[0].props.onClick();
  expect(act).toHaveBeenCalledWith('light_incense', {
    kind: 0,
    expected_day: today.day,
  });
  renderAct(() => {
    tree.unmount();
  });
});
