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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import MarketAppraiseCard from './MarketAppraiseCard';

const i18n = i18next.createInstance();
const view = {
  day: '2026-12-25',
  done: false,
  probes: [],
  count: 2,
  milestones: [1, 3, 7, 21].map((at) => ({ at, lit: at === 1 })),
};
const weighed = { slot: 0, method: 'weigh', clue: 'lighter' };
const sensed = { slot: 2, method: 'sense', clue: 'brighter' };
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(next, onAction, busy = false) {
  const node = (
    <I18nextProvider i18n={i18n}>
      <MarketAppraiseCard view={next} busy={busy} onAction={onAction} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(node);
    else tree = create(node);
  });
}
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');
const button = (name) =>
  tree.root.findAllByType('button').find((b) => text(b) === name);
const toggle = () => tree.root.findByProps({ className: 'sc-appraise-toggle' });
const slot = (index) => tree.root.findByProps({ 'data-slot': index });
const tool = (key) => tree.root.findByProps({ 'data-method': key });
const click = (b) => act(() => b.props.onClick());

test('starts closed, sends a zero-based probe and shows only acquired clues', async () => {
  const submit = mock(async () => {});
  render(view, submit);
  expect(toggle().props['aria-expanded']).toBe(false);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  click(toggle());
  for (const i of [0, 1, 2]) {
    expect(text(slot(i))).toContain('Untested');
    expect(slot(i).props['data-grade']).toBeUndefined();
  }
  expect(text(tree.root)).toContain('Compare with stone 2');
  await act(async () => button('Probe 1').props.onClick());
  expect(submit.mock.calls).toEqual([
    [{ action: 'probe', slot: 0, method: 'weigh', expected_day: view.day }],
  ]);
  render({ ...view, probes: [weighed] }, submit);
  expect(text(slot(0))).toContain('Lighter than 2');
  expect(tool('weigh').props.disabled).toBe(true);
  expect(button('Probe 1').props.disabled).toBe(true);
  click(slot(1));
  expect(text(tree.root)).toContain('already compared');
  click(slot(2));
  expect(text(tree.root)).not.toContain('already compared');
  click(tool('tap'));
  expect(text(tree.root)).toContain('dull thud');
  click(tool('sense'));
  expect(text(tree.root)).toContain('Compare with stone 2');
  await act(async () => button('Probe 3').props.onClick());
  expect(submit.mock.calls[1][0]).toEqual({
    action: 'probe',
    slot: 2,
    method: 'sense',
    expected_day: view.day,
  });
  render({ ...view, probes: [weighed, sensed] }, submit);
  expect(text(slot(2))).toContain('Brighter than 2');
  expect(button('Probe 3')).toBeUndefined();
  expect(text(tree.root)).toContain('Both probes used');
  expect(button('Cut 3').props.disabled).toBe(false);
});

test('opening without probes needs confirmation, locks the chosen stone and rejects a rapid second click', async () => {
  let release;
  const submit = mock(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  render(view, submit);
  click(toggle());
  click(button('Cut 1'));
  expect(slot(2).props.disabled).toBe(true);
  click(button('Go back'));
  expect(submit).not.toHaveBeenCalled();
  click(slot(1));
  click(button('Cut 2'));
  expect(text(tree.root.findByProps({ role: 'alert' }))).toContain(
    'Cut stone 2?',
  );
  const send = button('Confirm cut').props.onClick;
  act(() => {
    send();
    send();
  });
  expect(submit.mock.calls).toEqual([
    [{ action: 'open', slot: 1, expected_day: view.day }],
  ]);
  expect(button('Appraising…').props.disabled).toBe(true);
  await act(async () => {
    release();
  });
  expect(button('Cut 2').props.disabled).toBe(false);
});

test('shows the chosen grade, clipped resources and all permanent seals only on settlement', () => {
  const result = {
    ...view,
    opened: 0,
    probes: [{ slot: 1, method: 'tap', clue: 'dull' }],
    grades: ['fine', 'common', 'supreme'],
    reward: { gain: { ore: 1 }, capped: true },
  };
  render(result, mock());
  click(toggle());
  expect(text(slot(1))).toContain('Dull thud');
  expect(text(tree.root)).not.toContain('Fine jade');
  expect(text(tree.root)).not.toContain('Stored');
  render(
    {
      ...result,
      done: true,
      count: 3,
      milestones: view.milestones.map(({ at }) => ({ at, lit: at <= 3 })),
    },
    mock(),
  );
  expect(text(slot(0))).toContain('Fine jade');
  expect(text(slot(0))).toContain('Your cut');
  expect(text(slot(2))).toContain('Celestial gem');
  expect(text(tree.root)).toContain('Dark iron +1');
  expect(text(tree.root)).toContain('Storage was limited');
  expect(tree.root.findAllByType('li')).toHaveLength(4);
  expect(tree.root.findAllByProps({ 'data-lit': true })).toHaveLength(2);
  expect(
    tree.root.findAllByType('button').filter((b) => !b.props.disabled),
  ).toEqual([toggle()]);
});

test('stale, malformed, full and busy snapshots cannot submit, a new day clears confirmation', () => {
  const submit = mock();
  for (const bad of [
    null,
    { ...view, clock_stale: true },
    { ...view, probes: [weighed, weighed] },
    { ...view, probes: [{ ...sensed, slot: 3 }] },
    { ...view, done: true },
  ]) {
    render(bad, submit);
    expect(tree.toJSON()).toBeNull();
  }
  render({ ...view, full: true }, submit);
  click(toggle());
  expect(text(tree.root)).toContain('storehouse is full');
  expect(button('Cut 1')).toBeUndefined();
  render(view, submit, true);
  expect(button('Probe 1').props.disabled).toBe(true);
  expect(button('Cut 1').props.disabled).toBe(true);
  render(view, submit);
  click(slot(2));
  click(button('Cut 3'));
  render({ ...view, day: '2026-12-26' }, submit);
  expect(button('Confirm cut')).toBeUndefined();
  expect(button('Cut 1').props.disabled).toBe(false);
  expect(submit).not.toHaveBeenCalled();
});
