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
import AlchemyHearthCard from './AlchemyHearthCard';

const i18n = i18next.createInstance();
const fresh = {
  day: '2026-12-25',
  clue: 'jade',
  remaining: 3,
  limit: 3,
  resonance: 0,
  goal: 4,
  claimed: false,
  gift: { herb: 20, stone: 30 },
};
const perfect = {
  flame: 'steady',
  grade: 'perfect',
  points: 2,
  offset: 0,
  herb: 8,
  exp: 4,
};
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(hearth, busy = false) {
  const submit = mock(() => {});
  const card = (
    <I18nextProvider i18n={i18n}>
      <AlchemyHearthCard hearth={hearth} busy={busy} act={submit} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(card);
    else tree = create(card);
  });
  return submit;
}

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join(' ');
}

test('the omen and three free choices use the server day and sect action', () => {
  const submit = render(fresh);
  expect(textOf(tree.root)).toContain('Earth · The cinnabar');
  expect(textOf(tree.root)).toContain('3 / 3 tries left');
  expect(textOf(tree.root)).toContain('00:00 UTC');
  expect(
    tree.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
  ).toBe(0);
  const buttons = tree.root.findAllByType('button');
  expect(buttons.map((button) => textOf(button).trim())).toEqual([
    'Gentle fire',
    'Steady fire',
    'Fierce fire',
  ]);
  for (const button of buttons) {
    expect(button.props.disabled).toBe(false);
    act(() => button.props.onClick());
  }
  expect(submit.mock.calls).toEqual(
    ['gentle', 'steady', 'fierce'].map((flame) => [
      'hearth_tune',
      { flame, expected_day: fresh.day },
    ]),
  );
});

test.each([
  ['gentle', 'mild', -2, 'Too cool.', 0],
  ['gentle', 'good', -1, 'Too cool.', 4],
  ['fierce', 'good', 1, 'Too hot.', 4],
  ['fierce', 'mild', 2, 'Too hot.', 0],
])(
  'reports %s fire, %s, and the direction to adjust',
  (flame, grade, offset, hint, herb) => {
    render({
      ...fresh,
      clue: offset === -2 ? 'sun' : offset === 2 ? 'dew' : 'jade',
      remaining: 2,
      resonance: 1,
      last: { flame, grade, offset, points: 1, herb, exp: 0 },
    });
    const feedback = textOf(tree.root.findByProps({ role: 'status' }));
    expect(feedback).toContain(hint);
    expect(feedback).toContain(
      grade === 'good' ? 'Close match' : 'Two steps off',
    );
    expect(feedback).toContain('Resonance +1');
    expect(feedback.includes('Spirit Herbs +4')).toBe(herb > 0);
    expect(feedback).not.toContain('Cultivation XP');
    expect(tree.root.findByType('section').props['data-flame']).toBe(flame);
  },
);

test('the gift stays visible after an early win and clears with the next UTC day', () => {
  const won = {
    ...fresh,
    remaining: 1,
    resonance: 4,
    claimed: true,
    gift_exp: 12,
    last: perfect,
  };
  render(won);
  const result = textOf(tree.root);
  expect(result).toContain('Perfect match');
  expect(result).toContain('Resonance +2');
  expect(result).toContain('Spirit Herbs +8');
  expect(result).toContain('Cultivation XP +4');
  expect(result).toContain('Daily gift received');
  expect(result).toContain('Spirit Stones +30');
  expect(result).toContain('Cultivation XP +12');
  expect(
    tree.root.findAllByType('button').every((b) => !b.props.disabled),
  ).toBe(true);

  const submit = render({ ...won, remaining: 0, resonance: 6 });
  expect(textOf(tree.root)).toContain('Daily gift received');
  const bar = tree.root.findByProps({ role: 'progressbar' });
  expect(bar.props['aria-valuenow']).toBe(bar.props['aria-valuemax']);
  for (const button of tree.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();

  const next = render({ ...fresh, day: '2026-12-26', clue: 'dew' });
  expect(textOf(tree.root)).not.toContain('Daily gift received');
  expect(textOf(tree.root)).not.toContain('Perfect match');
  act(() => tree.root.findAllByType('button')[0].props.onClick());
  expect(next).toHaveBeenCalledWith('hearth_tune', {
    flame: 'gentle',
    expected_day: '2026-12-26',
  });
});

test('busy, exhausted and legacy views cannot spend another try', () => {
  render(undefined);
  expect(tree.toJSON()).toBeNull();
  const submit = render(fresh, true);
  for (const button of tree.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();
  render({
    ...fresh,
    remaining: 0,
    resonance: 3,
    last: { flame: 'gentle', grade: 'good', offset: -1, herb: 4, points: 1 },
  });
  expect(textOf(tree.root)).toContain('Not enough resonance today.');
  expect(textOf(tree.root)).not.toContain('Spirit Stones +30');
  expect(tree.root.findAllByType('button').every((b) => b.props.disabled)).toBe(
    true,
  );
});

test('a small cultivation gain at the cap is not shown as zero', () => {
  render({
    ...fresh,
    remaining: 2,
    resonance: 2,
    last: { ...perfect, exp: 0.0038 },
  });
  expect(textOf(tree.root)).toContain('Cultivation XP +0.0038');
});
