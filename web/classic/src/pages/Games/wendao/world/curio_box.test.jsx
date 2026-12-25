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
import zhCN from '../../../../i18n/locales/zh-CN.json';
import CurioBoxCard from './CurioBoxCard';

const i18n = i18next.createInstance();
const box = {
  day: '2026-12-25',
  opened: 0,
  daily_limit: 2,
  pity: 0,
  pity_limit: 5,
  cost_stone: 20,
  pool: [
    { tier: 'herb', chance: 45, herb: 40 },
    { tier: 'ore', chance: 30, ore: 25 },
    { tier: 'dew', chance: 20, herb: 10, exp: 25 },
    { tier: 'fortune', chance: 5, herb: 60, ore: 40, exp: 50 },
  ],
};

let rendered;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function renderCard(props = {}) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <CurioBoxCard box={box} stone={20} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(tree);
    else rendered = create(tree);
  });
  return rendered.root;
}

test('legacy responses hide the card, an untouched box shows all openings and five empty beads', () => {
  renderCard({ box: undefined });
  expect(rendered.toJSON()).toBeNull();
  const root = renderCard();
  expect(root.findByType('section').props['aria-label']).toBe('青云奇匣');
  expect(root.findByType('svg').props['aria-hidden']).toBe('true');
  expect(root.findByProps({ children: '今日剩余 2/2' })).toBeDefined();
  const progress = root.findByProps({ role: 'progressbar' });
  expect(progress.props['aria-valuenow']).toBe(0);
  expect(progress.props['aria-valuemax']).toBe(5);
  expect(progress.findAllByType('i')).toHaveLength(5);
  expect(root.findByProps({ role: 'status' }).children).toHaveLength(0);
});

test('disclosure shows every base chance, reward and UTC guarantee rule without opening a box', () => {
  const onAction = mock(() => {});
  const root = renderCard({ onAction });
  const [toggle] = root.findAllByType('button');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(root.findAllByType('table')).toHaveLength(0);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  const disclosure = root.findByProps({ id: toggle.props['aria-controls'] });
  const rows = disclosure.findByType('tbody').findAllByType('tr');
  expect(
    rows.map((row) => [
      row.findByType('th').children[0],
      row.findAllByType('td')[0].findByType('span').children[0],
      row.findAllByType('td')[1].children.join(''),
    ]),
  ).toEqual([
    ['普通灵草束', '灵草 +40', '45%'],
    ['锻造玄铁石', '玄铁 +25', '30%'],
    ['聚灵修为露', '灵草 +10 · 修为 +25', '20%'],
    ['祥瑞上签丰礼', '灵草 +60 · 玄铁 +40 · 修为 +50', '5%'],
  ]);
  expect(disclosure.findByType('p').children[0]).toContain('00:00 UTC');
  expect(disclosure.findByType('p').children[0]).toContain(
    '第五匣必得上签丰礼',
  );
  act(() => toggle.props.onClick());
  expect(root.findAllByType('table')).toHaveLength(0);
  expect(onAction).not.toHaveBeenCalled();
});

test('the same displayed opening keeps its receipt across retries and remounts, the next box and day get new IDs', () => {
  const onAction = mock(() => {});
  const root = renderCard({ onAction });
  const [, open] = root.findAllByType('button');
  expect(open.props.disabled).toBe(false);
  expect(open.children).toEqual(['开匣 · 20 灵石']);
  open.props.onClick();
  renderCard({ onAction, error: '网络异常' });
  open.props.onClick();
  act(() => rendered.unmount());
  rendered = null;
  const remounted = renderCard({ onAction });
  const [, reopen] = remounted.findAllByType('button');
  reopen.props.onClick();
  renderCard({ onAction, box: { ...box, opened: 1, pity: 1 } });
  reopen.props.onClick();
  renderCard({ onAction, box: { ...box, day: '2026-12-26', pity: 2 } });
  reopen.props.onClick();

  const requests = onAction.mock.calls.map(([fields]) => fields);
  expect(requests[0]).toEqual({
    action: 'open_curio_box',
    expected_day: '2026-12-25',
    request_id: expect.any(String),
  });
  expect(requests[0].request_id.length).toBeGreaterThan(0);
  expect(requests[0].request_id.length).toBeLessThanOrEqual(64);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[2]).toEqual(requests[0]);
  expect(requests[3].expected_day).toBe('2026-12-25');
  expect(requests[4].expected_day).toBe('2026-12-26');
  expect(new Set(requests.map(({ request_id }) => request_id)).size).toBe(3);
});

test('insufficient stones, pending actions and the daily limit disable opening while odds stay available', () => {
  const onAction = mock(() => {});
  const root = renderCard({ stone: 19, onAction });
  const [toggle, open] = root.findAllByType('button');
  expect(open.props.disabled).toBe(true);
  expect(open.children).toEqual(['灵石不足 · 需 20 灵石']);
  open.props.onClick();
  renderCard({ busy: true, onAction });
  expect(open.props.disabled).toBe(true);
  open.props.onClick();
  renderCard({
    box: { ...box, opened: 2, pity: 4 },
    error: '请刷新',
    onAction,
  });
  expect(root.findByProps({ children: '今日剩余 0/2' })).toBeDefined();
  expect(open.props.disabled).toBe(true);
  expect(open.children).toEqual(['今日次数已用尽']);
  open.props.onClick();
  expect(onAction).not.toHaveBeenCalled();
  expect(toggle.props.disabled).toBeFalsy();
  act(() => toggle.props.onClick());
  expect(root.findByType('tbody').findAllByType('tr')).toHaveLength(4);
  expect(root.findByProps({ role: 'alert' }).children).toEqual(['请刷新']);
});

test('inconsistent odds, price or counters never offer a paid opening', () => {
  for (const patch of [
    { cost_stone: undefined },
    { cost_stone: 0 },
    { opened: -1 },
    { opened: undefined },
    { pity_limit: 0 },
    { pool: box.pool.slice(1) },
    { pool: [null, ...box.pool.slice(1)] },
    { pool: [{ ...box.pool[0], chance: 44 }, ...box.pool.slice(1)] },
  ]) {
    renderCard({ box: { ...box, ...patch }, onAction: mock(() => {}) });
    expect(rendered.toJSON()).toBeNull();
  }
});

test('capacity limits show the actual fractional award or the full notice, never the nominal prize', () => {
  const root = renderCard({
    box: { ...box, opened: 1, last: { tier: 'dew', exp: 0.001 } },
  });
  const status = root.findByProps({ role: 'status' });
  expect(status.findByProps({ children: '修为 +0.001' })).toBeDefined();
  renderCard({ box: { ...box, opened: 2, last: { tier: 'ore' } } });
  expect(
    status.findByProps({ children: '已达上限，未增加资源' }),
  ).toBeDefined();
});

test('early fortunes keep progress and the guaranteed draw replaces the last card with actual gains', () => {
  const last = { tier: 'fortune', herb: 60, ore: 40, exp: 50 };
  const root = renderCard({ box: { ...box, pity: 4, opened: 1, last } });
  const progress = root.findByProps({ role: 'progressbar' });
  const result = root.findByProps({ role: 'status' });
  expect(progress.findAllByProps({ className: 'is-lit' })).toHaveLength(4);
  expect(root.findByProps({ children: '下一匣必得上签' })).toBeDefined();
  expect(result.findAllByType('b')).toHaveLength(0);
  renderCard({
    box: { ...box, opened: 2, last: { ...last, guaranteed: true, exp: 0.5 } },
  });
  expect(progress.props['aria-valuenow']).toBe(0);
  expect(progress.findAllByProps({ className: 'is-lit' })).toHaveLength(0);
  expect(result.findByType('b').children).toEqual(['五匣祥瑞保底']);
  expect(result.findByType('strong').children).toEqual(['祥瑞上签丰礼']);
  expect(
    result.findByProps({ children: '灵草 +60 · 玄铁 +40 · 修为 +0.5' }),
  ).toBeDefined();
});
