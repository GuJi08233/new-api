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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import DiscipleStudyCard from './DiscipleStudyCard';

const i18n = i18next.createInstance();
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en },
    initImmediate: false,
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const sect = {
  disciples: [
    { id: 11, name: [0, 1, -1], talent: 3, realm: 1, trait: 'steady' },
    { id: 12, name: [2, 3, -1], talent: 2, realm: 0, trait: 'steady' },
  ],
  disciple_study: {
    day: '2026-12-25',
    drawn_today: false,
    preview: [
      { route: 0, gain: { herb: 20 } },
      { route: 1, gain: { stone: 14, ore: 16 } },
      { route: 2, gain: { stone: 9, herb: 9, ore: 9, rep: 3 } },
    ],
  },
};

const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
const third = { id: 13, name: [4, 5, -1], talent: 1, realm: 0, trait: 'brave' };
const roster = { ...sect, disciples: [...sect.disciples, third] };

function render(props = {}) {
  const element = (
    <I18nextProvider i18n={i18n}>
      <DiscipleStudyCard
        sect={sect}
        now={midnight - 1}
        busy={false}
        act={mock()}
        {...props}
      />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
  return tree.root;
}

const selections = () =>
  tree.root.findAllByType('select').map((s) => s.props.value);
const route = (id) =>
  tree.root.findByProps({ 'data-testid': `disciple-study-route-${id}` });
const depart = () => tree.root.findByProps({ className: 'sc-study-depart' });
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

describe('DiscipleStudyCard', () => {
  test('offers three destinations and sends two different IDs with the UTC day', () => {
    const submit = mock();
    const root = render({ sect: roster, act: submit });
    expect(selections()).toEqual([11, 12]);
    expect(root.findAllByType('button')).toHaveLength(4);
    expect(text(root)).toContain('Affinity 85');
    const [first, second] = root.findAllByType('select');
    expect(first.findByProps({ value: 12 }).props.disabled).toBe(true);
    expect(second.findByProps({ value: 11 }).props.disabled).toBe(true);
    act(() => first.props.onChange({ target: { value: '13' } }));
    expect(text(root)).toContain('Affinity 48');
    expect(text(route(2))).toContain('+3 renown');
    act(() => route(2).props.onClick());
    expect(route(2).props['aria-pressed']).toBe(true);
    act(() => depart().props.onClick());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith('disciple_study', {
      route: 2,
      team: [13, 12],
      expected_day: '2026-12-25',
    });
  });

  test('handles old snapshots and fewer than two available disciples', () => {
    render({ sect: {} });
    expect(tree.toJSON()).toBeNull();
    for (const disciples of [null, [], [sect.disciples[0]]]) {
      const root = render({ sect: { ...sect, disciples } });
      expect(text(root)).toContain(
        en.translation['wendao.discipleStudy.needTwo'],
      );
      expect(root.findAllByType('button')).toHaveLength(0);
    }
  });

  test('excludes injured, away and fighting disciples and prevents a stale or busy departure', () => {
    const submit = mock();
    const snapshot = {
      ...roster,
      expedition: { busy: [3], active: { team: [4] } },
      disciples: [
        { id: 1, mission: 5 },
        { id: 2, outpost: 1 },
        { id: 3 },
        { id: 4 },
        { id: 5, injured: midnight },
        { id: 6 },
        ...roster.disciples,
      ],
    };
    const root = render({
      sect: snapshot,
      lineage: { busy: [6] },
      act: submit,
    });
    expect(
      root
        .findAllByType('select')[0]
        .findAllByType('option')
        .map((o) => o.props.value),
    ).toEqual(['', 11, 12, 13]);
    render({ sect: roster, busy: true, act: submit });
    for (const control of [
      ...root.findAllByType('select'),
      ...root.findAllByType('button'),
    ]) {
      expect(control.props.disabled).toBe(true);
    }
    act(() => depart().props.onClick());
    render({
      sect: { ...roster, disciples: roster.disciples.slice(1) },
      act: submit,
    });
    expect(selections()).toEqual(['', 12]);
    expect(depart().props.disabled).toBe(true);
    act(() => depart().props.onClick());
    expect(submit).not.toHaveBeenCalled();
  });

  test('hides the expired snapshot at UTC midnight and resets the pair and destination', () => {
    const root = render({ sect: roster });
    act(() =>
      root
        .findAllByType('select')[1]
        .props.onChange({ target: { value: '13' } }),
    );
    act(() => route(2).props.onClick());
    expect(selections()).toEqual([11, 13]);
    const next = {
      ...roster,
      disciple_study: {
        ...roster.disciple_study,
        day: '2026-12-26',
        reset_at: midnight + 86400,
      },
    };
    // 新快照可能直接到达，中间没有空白帧。
    const submit = mock();
    render({ sect: next, now: midnight, act: submit });
    expect(selections()).toEqual([11, 12]);
    expect(route(0).props['aria-pressed']).toBe(true);
    act(() => depart().props.onClick());
    expect(submit).toHaveBeenCalledWith('disciple_study', {
      route: 0,
      team: [11, 12],
      expected_day: '2026-12-26',
    });
    render({ sect: next, now: midnight + 86400 });
    expect(tree.toJSON()).toBeNull();
  });

  test('renders the localized report after dismissal, then clears it at UTC midnight', () => {
    const report = {
      day: sect.disciple_study.day,
      anecdote: 0,
      route: 0,
      names: sect.disciples.map((d) => d.name),
      gain: { herb: 27 },
    };
    const completed = {
      ...sect,
      disciples: [sect.disciples[1]],
      disciple_study: {
        ...sect.disciple_study,
        drawn_today: true,
        last_report: report,
      },
    };
    const root = render({ sect: completed });
    expect(root.findAllByType('button')).toHaveLength(0);
    expect(text(root)).toContain(en.translation['wendao.discipleStudy.done']);
    expect(text(root)).toContain(en.translation['wendao.discipleStudy.scroll']);
    expect(text(root)).toContain('listened to the pines at Herb Valley');
    expect(text(root)).toContain('+27 herbs');
    expect(text(root)).not.toContain('{{');
    render({ sect: completed, now: midnight });
    expect(tree.toJSON()).toBeNull();
    const newDay = render({
      sect: {
        ...sect,
        disciple_study: {
          ...sect.disciple_study,
          day: '2026-12-26',
          last_report: report,
        },
      },
      now: midnight,
    });
    expect(newDay.findAllByType('article')).toHaveLength(0);
    expect(depart().props.disabled).toBe(false);
  });
});
