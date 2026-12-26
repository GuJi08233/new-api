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
import zh from '../../../../i18n/locales/zh-CN.json';
import ActivityChestsBar from './ActivityChestsBar';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

const view = {
  day: '2026-12-24',
  points: 65,
  max_points: 100,
  tiers: [
    {
      tier: 0,
      threshold: 30,
      claimed: true,
      claimable: false,
      reward: { stone: 80, herb: 40 },
    },
    {
      tier: 1,
      threshold: 60,
      claimed: false,
      claimable: true,
      reward: { stone: 120, ore: 40, essence: 10 },
    },
    {
      tier: 2,
      threshold: 100,
      claimed: false,
      claimable: false,
      reward: { stone: 200, essence: 20, qi: 1 },
    },
  ],
  sources: [
    { key: 'daily', each: 15, points: 15, max_points: 45 },
    { key: 'tree', each: 5, points: 30, max_points: 30 },
    { key: 'tide', each: 20, points: 20, max_points: 20 },
  ],
};

let rendered;
afterEach(() => {
  act(() => rendered?.unmount());
});

function renderChests(data, send, busy = false) {
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <ActivityChestsBar view={data} act={send} busy={busy} />
      </I18nextProvider>,
    );
  });
  return rendered.root;
}

function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

test('显示封顶进度、三档状态并按页面记账日领取亮起的礼盒', () => {
  const send = mock();
  const root = renderChests(view, send);
  const meter = root.findByProps({ role: 'progressbar' });
  expect(meter.props['aria-valuenow']).toBe(65);
  expect(meter.props['aria-valuemax']).toBe(100);
  expect(meter.children[0].props.style.width).toBe('65%');
  expect(content(root)).toContain('65 / 100');
  expect(content(root)).toContain('再得 35 点即可开启「太虚问道宝匣」');
  const claimed = root.findByProps({
    'aria-label': '30 · 晨露清心匣 · 已领取',
  });
  const ready = root.findByProps({
    'aria-label': '60 · 玄曜聚灵匣 · 点击领取',
  });
  const locked = root.findByProps({
    'aria-label': '100 · 太虚问道宝匣 · 活跃度不足',
  });
  expect(claimed.props.disabled).toBe(true);
  expect(content(claimed)).toContain('✓');
  expect(locked.props.disabled).toBe(true);
  expect(ready.props.disabled).toBe(false);
  act(() => ready.props.onClick());
  expect(send.mock.calls).toEqual([
    ['claim_activity_chest', { tier: 1, expected_day: '2026-12-24' }],
  ]);
});

test('展开显示分项上限、每次所得与各档奖励，再次点击收起', () => {
  const root = renderChests(view, mock(), true);
  const toggle = root.findByProps({ 'aria-expanded': false });
  expect(content(root)).not.toContain('摇动太古灵树');
  expect(root.findAllByType('button').filter((b) => !b.props.disabled)).toEqual(
    [toggle],
  );
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(content(root)).toContain('摇动太古灵树 +5');
  expect(content(root)).toContain('15 / 45');
  expect(content(root)).toContain('灵草 +40');
  expect(content(root)).toContain('玄铁 +40 · 器魂 +10');
  expect(content(root)).toContain('聚气丹 +1');
  act(() => toggle.props.onClick());
  expect(content(root)).not.toContain('15 / 45');
});

test('聚气丹满栈提示腾出空间，首档仍按原始编号 0 领取', () => {
  const send = mock();
  const root = renderChests(
    {
      ...view,
      day: '2026-12-25',
      points: 100,
      tiers: [
        { ...view.tiers[0], claimed: false, claimable: true },
        view.tiers[1],
        { ...view.tiers[2], pill_full: true },
      ],
    },
    send,
  );
  expect(content(root)).toContain('聚气丹已满');
  expect(root.findByProps({ role: 'progressbar' }).props['aria-valuenow']).toBe(
    100,
  );
  const nodes = root
    .findAllByType('button')
    .filter((b) => b.props['aria-label']);
  expect(nodes[2].props.disabled).toBe(true);
  act(() => nodes[0].props.onClick());
  expect(send.mock.calls).toEqual([
    ['claim_activity_chest', { tier: 0, expected_day: '2026-12-25' }],
  ]);
});

test('放生已喂养的灵兽后活跃度回落，下一档提示跳过已领礼盒', () => {
  const root = renderChests(
    {
      ...view,
      points: 25,
      sources: [
        { key: 'daily', each: 15, points: 0, max_points: 0 },
        { key: 'tree', each: 5, points: 25, max_points: 30 },
      ],
      tiers: [
        view.tiers[0],
        { ...view.tiers[1], claimable: false },
        view.tiers[2],
      ],
    },
    mock(),
  );
  expect(content(root)).toContain('再得 35 点即可开启「玄曜聚灵匣」');
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  expect(content(root)).not.toContain('0 / 0');
  expect(content(root)).toContain('25 / 30');
});

test('顾问放在原明细内，保留精简视图和按原编号、记账日领箱的参数', () => {
  const send = mock();
  const root = renderChests(view, send);
  const advisor = { 'data-testid': 'activity-advisor-toggle' };
  expect(root.findAllByProps(advisor)).toHaveLength(0);
  const details = root.findByProps({ 'aria-expanded': false });
  act(() => details.props.onClick());
  const toggle = root.findByProps(advisor);
  expect(toggle.props['aria-expanded']).toBe(false);
  act(() => toggle.props.onClick());
  expect(send).not.toHaveBeenCalled();
  const report = root.findByProps({ 'data-testid': 'activity-advisor-report' });
  expect(content(report)).toContain('可领取 1 个宝箱');
  expect(content(report)).toContain('满档 · 还差 35 点');
  expect(content(report)).toContain('用完已知次数后仍差 5 点');
  expect(content(report)).toContain('灵石 +320');
  expect(content(report)).not.toContain('灵草');
  const claim = root
    .findAllByType('button')
    .find((b) => content(b) === '点击领取');
  act(() => claim.props.onClick());
  expect(send.mock.calls).toEqual([
    ['claim_activity_chest', { tier: 1, expected_day: '2026-12-24' }],
  ]);
  act(() => details.props.onClick());
  expect(root.findAllByProps(advisor)).toHaveLength(0);
});

test('精简快照可缺来源和奖励，换日后顾问重新折叠且不沿用已领状态', () => {
  const root = renderChests(
    {
      day: view.day,
      points: 30,
      tiers: [{ tier: 0, threshold: 30, claimed: true }],
    },
    mock(),
  );
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  const toggle = { 'data-testid': 'activity-advisor-toggle' };
  act(() => root.findByProps(toggle).props.onClick());
  expect(content(root)).toContain('资料不全');
  expect(content(root)).not.toMatch(
    /NaN|Infinity|undefined|今日宝箱已全部领取/,
  );
  act(() =>
    rendered.update(
      <I18nextProvider i18n={i18n}>
        <ActivityChestsBar
          view={{
            ...view,
            day: '2026-12-25',
            points: 0,
            sources: [],
            tiers: view.tiers.map((tier) => ({
              ...tier,
              claimed: false,
              claimable: false,
            })),
          }}
          act={mock()}
        />
      </I18nextProvider>,
    ),
  );
  expect(root.findByProps(toggle).props['aria-expanded']).toBe(false);
  act(() => root.findByProps(toggle).props.onClick());
  expect(content(root)).toContain('下一档 · 30 点 · 还差 30 点');
  expect(content(root)).not.toContain('已领取');
});

test('缺失总分时进度条与顾问都按六项回算，未知分数和缺档不提示全部解锁', () => {
  const root = renderChests(
    {
      ...view,
      points: undefined,
      max_points: 1,
      sources: [
        ...view.sources,
        { key: 'journey', each: 10, points: 0, max_points: 50 },
        { key: 'feed', each: 5, points: 0, max_points: 15 },
        { key: 'arena', each: 15, points: 0, max_points: 15 },
      ],
    },
    mock(),
  );
  const meter = root.findByProps({ role: 'progressbar' });
  expect(meter.props['aria-valuenow']).toBe(65);
  expect(meter.props['aria-valuemax']).toBe(100);
  expect(content(root)).toContain('再得 35 点');
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  act(() =>
    root
      .findByProps({ 'data-testid': 'activity-advisor-toggle' })
      .props.onClick(),
  );
  expect(content(root)).toContain('今日活跃 65 / 100');
  act(() =>
    rendered.update(
      <I18nextProvider i18n={i18n}>
        <ActivityChestsBar
          view={{ day: view.day, points: Infinity, tiers: [view.tiers[0]] }}
          act={mock()}
        />
      </I18nextProvider>,
    ),
  );
  expect(content(root)).toContain('— / 100');
  expect(content(root)).not.toContain('三档礼盒均已解锁');
  expect(
    root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
  ).toBeUndefined();
});

test('满仓、已领和错误标志都不开放领箱，两个入口只提交可领档的原始参数', () => {
  const send = mock();
  const root = renderChests(
    {
      ...view,
      points: 100,
      tiers: [
        { ...view.tiers[2], claimable: true, pill_full: true },
        { ...view.tiers[0], claimable: true },
        view.tiers[1],
      ],
    },
    send,
  );
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  act(() =>
    root
      .findByProps({ 'data-testid': 'activity-advisor-toggle' })
      .props.onClick(),
  );
  const buttons = root.findAllByType('button');
  const nodes = buttons.filter((b) => b.props['aria-label']);
  expect(nodes.map((b) => b.props.disabled)).toEqual([true, false, true]);
  expect(content(root)).toContain('达标未领 2 个 · 可领取 1 个宝箱');
  const claims = buttons.filter((b) => content(b) === '点击领取');
  expect(claims).toHaveLength(1);
  for (const button of [nodes[1], claims[0]]) act(() => button.props.onClick());
  expect(send.mock.calls).toEqual([
    ['claim_activity_chest', { tier: 1, expected_day: view.day }],
    ['claim_activity_chest', { tier: 1, expected_day: view.day }],
  ]);
});

test('异常档位编号、未达标和非布尔可领取标志不能生成错误的领取请求', () => {
  const root = renderChests(
    {
      ...view,
      tiers: [
        { ...view.tiers[0], tier: { toString: null }, claimable: true },
        { ...view.tiers[1], claimable: 'false' },
        { ...view.tiers[2], claimable: true },
      ],
    },
    mock(),
  );
  act(() => root.findByProps({ 'aria-expanded': false }).props.onClick());
  const buttons = root.findAllByType('button');
  expect(
    buttons.filter((b) => b.props['aria-label'] && !b.props.disabled),
  ).toHaveLength(0);
  expect(buttons.filter((b) => content(b) === '点击领取')).toHaveLength(0);
});
