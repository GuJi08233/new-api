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
import { I18nextProvider } from 'react-i18next';
import i18next from 'i18next';
import { beforeAll, expect, mock, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import { WendaoContext } from '../context';
import BeastCareCard from './BeastCareCard';
import { getBeastText } from './text';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

const rules = {
  bond: 2,
  beast_exp: 20,
  herb: 12,
  qi: 5,
  palates: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'].map((kind) => ({
    kind,
    fruit_key: `wendao.beastCare.${kind}.fruit`,
    habit_key: `wendao.beastCare.${kind}.habit`,
    reaction_key: `wendao.beastCare.${kind}.reaction`,
  })),
};
const today = { day: '2026-01-04', limit: 2, remaining: 2, petted_ids: [] };
const beasts = [
  { id: 1, kind: 'hu', name: 'Snow', played_today: true, bond: 100 },
  { id: 2, kind: 'hu' },
  { id: 3, kind: 'gui' },
  { id: 4, kind: 'lu', hatch: 123 },
];
const panel = (props, context = null) => (
  <WendaoContext.Provider value={context}>
    <I18nextProvider i18n={i18n}>
      <BeastCareCard
        rules={rules}
        care={today}
        beasts={beasts}
        kinds={getBeastText(i18n.t)}
        busy={false}
        {...props}
      />
    </I18nextProvider>
  </WendaoContext.Provider>
);
const textOf = (node) =>
  node.children
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('');

test('the guide shows each fruit and habit even before the first egg hatches', () => {
  const rendered = create(panel({ beasts: [beasts[3]] }));
  const cards = rendered.root.findAllByType('article');
  expect(cards).toHaveLength(6);
  for (const [i, palate] of rules.palates.entries()) {
    expect(textOf(cards[i])).toContain(i18n.t(palate.fruit_key));
    expect(textOf(cards[i])).toContain(i18n.t(palate.habit_key));
    expect(textOf(rendered.root)).not.toContain(i18n.t(palate.reaction_key));
  }
  expect(textOf(rendered.root)).toContain(i18n.t('wendao.beastCare.empty'));
  expect(rendered.root.findAllByType('button')).toHaveLength(0);
  expect(textOf(rendered.root)).not.toContain('wendao.beastCare.');
  rendered.unmount();
});

test('only eligible hatched beasts can be petted and the action uses the server UTC day', () => {
  const send = mock();
  const props = { act: send, patrols: [{ beast_id: 3 }] };
  const rendered = create(panel(props));
  const buttons = () => rendered.root.findAllByType('button');
  expect(textOf(rendered.root)).toContain('2/2');
  expect(buttons().map((button) => button.props.disabled)).toEqual([
    false,
    false,
    true,
  ]);
  expect(buttons()[0].props['aria-label']).toContain('Snow');
  expect(textOf(buttons()[2])).toBe('On patrol');
  act(() => {
    buttons()[0].props.onClick();
  });
  expect(send).toHaveBeenCalledWith('beast_pet', {
    beast_id: 1,
    expected_day: today.day,
  });
  act(() => rendered.update(panel({ ...props, busy: true })));
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  expect(textOf(rendered.root)).not.toContain(
    i18n.t('wendao.beastCare.hu.reaction'),
  );
  rendered.unmount();
});

test('reactions follow confirmed IDs across refreshes, shared species, releases and daily resets', () => {
  const care = { ...today, remaining: 1, petted_ids: [1] };
  const rendered = create(panel({ care }));
  const buttons = () => rendered.root.findAllByType('button');
  const reactions = () =>
    rendered.root.findAllByProps({ role: 'status' }).map(textOf);
  const fox = i18n.t('wendao.beastCare.hu.reaction');
  expect(reactions()).toEqual([fox, '', '']);
  expect(textOf(rendered.root)).toContain('1/2');
  expect(buttons().map((button) => button.props.disabled)).toEqual([
    true,
    false,
    false,
  ]);
  const full = { ...today, remaining: 0, petted_ids: [1, 3] };
  act(() => rendered.update(panel({ care: full })));
  expect(textOf(rendered.root)).toContain('0/2');
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  expect(reactions()).toEqual([
    fox,
    '',
    i18n.t('wendao.beastCare.gui.reaction'),
  ]);
  act(() => rendered.update(panel({ care: full, beasts: [beasts[1]] })));
  expect(buttons()[0].props.disabled).toBe(true);
  expect(reactions()).toEqual(['']);
  act(() => rendered.update(panel({ care: { ...today, day: '2026-01-05' } })));
  expect(reactions()).toEqual(['', '', '']);
  expect(buttons().every((button) => !button.props.disabled)).toBe(true);
  rendered.unmount();
});

test('identical names have distinct labels and target the chosen beast', () => {
  const send = mock();
  const twins = [1, 2].map((id) => ({ id, name: 'Snow', kind: 'hu' }));
  const rendered = create(panel({ beasts: twins, act: send }));
  const [first, second] = rendered.root.findAllByType('button');
  expect(first.props['aria-label']).not.toBe(second.props['aria-label']);
  expect(textOf(rendered.root)).toContain('Snow #2');
  act(() => {
    second.props.onClick();
  });
  expect(send).toHaveBeenCalledWith('beast_pet', {
    beast_id: 2,
    expected_day: today.day,
  });
  rendered.unmount();
});

test('UTC midnight hides stale rewards and a failed refresh can be retried', () => {
  const syncTravelHero = mock();
  const send = mock();
  const midnight = Date.parse('2026-01-05T00:00:00Z') / 1000;
  const previous = { ...today, remaining: 1, petted_ids: [1] };
  const at = (now, care = previous, loading = false) =>
    panel({ care, act: send }, { now, syncTravelHero, heroState: { loading } });
  const rendered = create(at(midnight - 1));
  expect(syncTravelHero).not.toHaveBeenCalled();
  act(() => rendered.update(at(midnight, previous, true)));
  const retry = () =>
    rendered.root.findByProps({ 'data-testid': 'beast-care-refresh' });
  expect(retry().props.disabled).toBe(true);
  expect(textOf(rendered.root)).not.toContain('1/2');
  expect(textOf(rendered.root)).not.toContain(
    i18n.t('wendao.beastCare.hu.reaction'),
  );
  act(() => rendered.update(at(midnight + 1)));
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(retry().props.disabled).toBe(false);
  act(() => {
    retry().props.onClick();
  });
  expect(syncTravelHero).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
  const next = { ...today, day: '2026-01-05' };
  act(() => rendered.update(at(midnight + 2, next)));
  expect(textOf(rendered.root)).toContain('2/2');
  act(() => {
    rendered.root.findByProps({ 'data-testid': 'beast-pet-1' }).props.onClick();
  });
  expect(send).toHaveBeenCalledWith('beast_pet', {
    beast_id: 1,
    expected_day: next.day,
  });
  rendered.unmount();
});
