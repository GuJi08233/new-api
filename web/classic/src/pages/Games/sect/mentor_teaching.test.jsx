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
import MentorTeachingPanel from './MentorTeachingPanel';

const i18n = i18next.createInstance();
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, initImmediate: false });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const teaching = {
  day: '2026-12-25',
  taught_today: false,
  preview: {
    dao_exp: 300,
    exp: 80,
    insight_max: 10,
    morale_hours: 24,
    relief_minutes: 30,
    stone: 30,
    herb: 12,
  },
  records: [],
};

const student = { id: 7, name: [0, 2, 0], generation: 2, injured: 0 };
const sect = { mentor_teaching: teaching, disciples: [student] };

function render(props = {}) {
  const panel = (
    <I18nextProvider i18n={i18n}>
      <MentorTeachingPanel
        sect={sect}
        now={100}
        busy={false}
        act={mock()}
        {...props}
      />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(panel);
    else tree = create(panel);
  });
  return tree.root;
}

const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('previews each server reward and submits the selected disciple, style and UTC day', () => {
  const teach = mock();
  const root = render({ act: teach });
  expect(text(root.findByProps({ role: 'status' }))).toBe('Available today');
  expect(text(root)).toContain('Li Qingyun · Generation 2');
  expect(text(root)).toContain('+300 EXP');
  expect(text(root)).toContain('+80 EXP');
  expect(text(root)).toContain('24 h');
  expect(text(root)).toContain('30 min');
  expect(text(root)).toContain('+30 Spirit Stones and +12 Spirit Herbs');
  const radios = root.findAllByType('input');
  expect(radios.map((radio) => radio.props.value)).toEqual([
    'dao',
    'body',
    'craft',
  ]);
  expect(radios[0].props.checked).toBe(true);
  const submit = root.findByType('button');
  expect(submit.props.disabled).toBe(true);
  act(() =>
    root.findByType('select').props.onChange({ target: { value: '7' } }),
  );
  act(() => radios[2].props.onChange());
  expect(radios[2].props.checked).toBe(true);
  expect(submit.props.disabled).toBe(false);
  act(() => submit.props.onClick());
  expect(teach).toHaveBeenCalledTimes(1);
  expect(teach).toHaveBeenCalledWith('mentor_teach', {
    disciple: 7,
    style: 'craft',
    expected_day: '2026-12-25',
  });
});

test('only body training is available to an injured disciple at home', () => {
  const teach = mock();
  const root = render({
    act: teach,
    lineage: { busy: [3] },
    sect: {
      ...sect,
      expedition: { busy: [4], active: { team: [5] } },
      disciples: [
        { ...student, id: 1, mission: 21 },
        { ...student, id: 2, outpost: 1 },
        { ...student, id: 3 },
        { ...student, id: 4 },
        { ...student, id: 5 },
        { ...student, id: 6, mission: -1 },
        { ...student, injured: 200 },
      ],
    },
  });
  expect(root.findAllByType('option').map((o) => o.props.value)).toEqual([
    '',
    7,
  ]);
  act(() =>
    root.findByType('select').props.onChange({ target: { value: '7' } }),
  );
  const radios = root.findAllByType('input');
  expect(radios.map((r) => r.props.disabled)).toEqual([true, false, true]);
  expect(radios[1].props.checked).toBe(true);
  render({ now: 200, act: teach });
  expect(radios[1].props.checked).toBe(true);
  act(() => root.findByType('button').props.onClick());
  expect(teach).toHaveBeenCalledWith('mentor_teach', {
    disciple: 7,
    style: 'body',
    expected_day: teaching.day,
  });
});

test('a stale UTC day cannot be submitted while the fresh view is loading', () => {
  const previous = { ...teaching, reset_at: 101 };
  const panel = render({
    sect: { ...sect, mentor_teaching: previous },
    now: 100,
  });
  act(() =>
    panel.findByType('select').props.onChange({ target: { value: '7' } }),
  );
  expect(panel.findByType('button').props.disabled).toBe(false);
  render({ sect: { ...sect, mentor_teaching: previous }, now: 101 });
  expect(tree.toJSON()).toBeNull();
  const next = { ...previous, day: '2026-12-26', reset_at: 86501 };
  const root = render({ sect: { ...sect, mentor_teaching: next }, now: 101 });
  expect(text(root.findByProps({ role: 'status' }))).toBe('Available today');
  expect(root.findByType('select').props.value).toBe('');
  expect(root.findByType('button').props.disabled).toBe(true);
});

test('a newly reported injury cannot silently turn a craft lesson into body training', () => {
  const teach = mock();
  const root = render({ act: teach });
  act(() =>
    root.findByType('select').props.onChange({ target: { value: '7' } }),
  );
  act(() => root.findByProps({ value: 'craft' }).props.onChange());
  render({
    act: teach,
    sect: { ...sect, disciples: [{ ...student, injured: 200 }] },
  });
  const submit = root.findByType('button');
  expect(submit.props.disabled).toBe(true);
  act(() => submit.props.onClick());
  expect(teach).not.toHaveBeenCalled();
  act(() => root.findByProps({ value: 'body' }).props.onChange());
  expect(submit.props.disabled).toBe(false);
  act(() => submit.props.onClick());
  expect(teach).toHaveBeenCalledWith('mentor_teach', {
    disciple: 7,
    style: 'body',
    expected_day: teaching.day,
  });
});

test('an in-flight request or a changed roster cannot redirect a lesson to another disciple', () => {
  const teach = mock();
  const root = render({ act: teach });
  act(() =>
    root.findByType('select').props.onChange({ target: { value: '7' } }),
  );
  render({ busy: true, act: teach });
  expect(root.findByType('select').props.disabled).toBe(true);
  expect(root.findByType('button').props.disabled).toBe(true);
  act(() => root.findByType('button').props.onClick());
  render({ sect: { ...sect, disciples: [{ ...student, id: 8 }] }, act: teach });
  expect(root.findByType('select').props.value).toBe('');
  expect(root.findByType('button').props.disabled).toBe(true);
  act(() => root.findByType('button').props.onClick());
  expect(teach).not.toHaveBeenCalled();
  render({ lineage: { busy: [7] } });
  expect(text(root)).toContain('No disciples are free');
  expect(root.findAllByType('button')).toHaveLength(0);
});

test('after teaching, the scroll shows the three latest localized quotes even if disciples left', () => {
  const records = ['dao', 'craft', 'body'].map((style, i) => ({
    day: `2026-12-${25 - i}`,
    name: [i, 2, 0],
    style,
    quote: i + 1,
  }));
  const root = render({
    sect: {
      disciples: [],
      mentor_teaching: { ...teaching, taught_today: true, records },
    },
  });
  expect(text(root.findByProps({ role: 'status' }))).toBe('Taught today');
  expect(root.findAllByType('button')).toHaveLength(0);
  expect(text(root)).toContain('Li Qingyun');
  expect(root.findAllByType('time').map(text)).toEqual(
    records.map((r) => r.day),
  );
  expect(root.findAllByType('blockquote').map(text)).toEqual([
    en.translation['wendao.mentor.quote.dao.1'],
    en.translation['wendao.mentor.quote.craft.2'],
    en.translation['wendao.mentor.quote.body.3'],
  ]);
  expect(text(root)).not.toContain('wendao.mentor.');
});

test('legacy views omit the panel, capped disciples see the limits before spending a lesson', () => {
  render({ sect: { disciples: [student] } });
  expect(tree.toJSON()).toBeNull();
  const root = render({
    sect: {
      ...sect,
      disciples: [{ ...student, exp: 260, need: 260, insight: 10 }],
    },
  });
  act(() =>
    root.findByType('select').props.onChange({ target: { value: '7' } }),
  );
  expect(text(root)).toContain('Insight is at its limit');
  expect(text(root)).toContain('EXP at the limit');
  expect(text(root)).not.toContain('+300 EXP');
});
