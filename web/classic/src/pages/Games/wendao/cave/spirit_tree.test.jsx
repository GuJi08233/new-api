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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import SpiritTree from './SpiritTree';

const i18n = i18next.createInstance();
const tree = {
  charges: 12,
  max_charges: 12,
  recharge_seconds: 1800,
  next_charge_at: 0,
  level: 4,
  max_level: 10,
  exp: 17,
  exp_need: 35,
  pity: 7,
  pity_limit: 10,
  today: 8,
  pool: {
    common_pct: 69,
    spirit_pct: 24,
    gold_pct: 7,
    yield_pct: 130,
    rare: ['zhuguo', 'lingzhi'],
    gear_pct: 10,
    min_quality: 2,
  },
};

let renderer;
beforeAll(async () => {
  await i18n.init({
    resources: { 'zh-CN': zhCN },
    lng: 'zh-CN',
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

function render(props = {}) {
  const ui = (
    <I18nextProvider i18n={i18n}>
      <SpiritTree now={1000} tree={tree} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (renderer) renderer.update(ui);
    else renderer = create(ui);
  });
  return renderer.root
    .findByProps({ className: 'cv-tree-actions' })
    .findAllByType('button');
}

function content(node = renderer.toJSON()) {
  return typeof node === 'string'
    ? node
    : (node.children || []).map(content).join('');
}

test('显示灵露、经验、保底、今日次数和当前奖池', () => {
  const buttons = render();
  expect(buttons.map((b) => b.props.disabled)).toEqual([false, false]);
  for (const text of [
    '太古灵树',
    '灵露 12/12',
    '灵露已满',
    '今日已摇 8 次',
    '灵树 4 级',
    '17/35',
    '7/10',
    '金枝 7%',
    '产出 130%',
    '朱果 · 九叶灵芝',
    '10% 概率',
  ]) {
    expect(content()).toContain(text);
  }
  expect(
    renderer.root
      .findAllByProps({ role: 'progressbar' })
      .map((bar) => bar.props['aria-valuenow']),
  ).toEqual([17, 7]);
  render({ tree: { ...tree, pity: 9 } });
  expect(content()).toContain('下一摇必出金枝');
  expect(content()).toContain('金枝 100%');
  render({ tree: { ...tree, level: 10, exp: 0, exp_need: 0 } });
  expect(content()).toContain('已满级');
  expect(content()).not.toContain('0/0');
});

test('单摇和五连带上所见等级，忙碌和同一帧重复点击不会多发请求', async () => {
  const send = mock(async () => ({ events: [] }));
  const [one, five] = render({ act: send });
  await act(async () => {
    const pending = one.props.onClick();
    await five.props.onClick();
    await pending;
  });
  expect(send.mock.calls).toEqual([
    ['shake_spirit_tree', { count: 1, expected_level: 4 }],
  ]);
  await act(async () => {
    await five.props.onClick();
  });
  expect(send.mock.calls[1]).toEqual([
    'shake_spirit_tree',
    { count: 5, expected_level: 4 },
  ]);
  expect(render({ act: send, busy: true }).every((b) => b.props.disabled)).toBe(
    true,
  );
});

test('逐摇展示凡枝、灵枝、保底暴击、升级与行囊折算，过滤其他事件', async () => {
  const send = mock(async () => ({
    events: [
      { k: 'hero_layer', n: 1 },
      {
        k: 'spirit_tree',
        s: 'common',
        n: 1,
        tree: { resources: { stone: 12 } },
      },
      {
        k: 'spirit_tree',
        s: 'spirit',
        n: 2,
        tree: { resources: { herb: 9 }, essence: 1, level_up: 5 },
      },
      {
        k: 'spirit_tree',
        s: 'gold',
        n: 3,
        tree: {
          resources: { stone: 91, ore: 28 },
          essence: 7,
          guaranteed: true,
          gear_slot: 'robe',
          quality: 3,
          overflow: 40,
          road_points: 10,
        },
      },
      {
        k: 'spirit_tree',
        s: 'gold',
        n: 4,
        tree: { resources: { stone: 91 }, rare: 'lingzhi' },
      },
      { k: 'spirit_tree', s: 'common', n: 5, tree: { resources: { ore: 8 } } },
    ],
  }));
  const [, five] = render({ act: send });
  await act(async () => {
    await five.props.onClick();
  });
  const rows = renderer.root.findAllByType('li').map(content);
  expect(rows).toHaveLength(5);
  expect(rows[0]).toContain('凡枝灵石 +12');
  expect(rows[1]).toContain('灵枝灵草 +9 · 器魂 +1');
  expect(rows[1]).toContain('灵树升至 5 级');
  expect(rows[2]).toContain('金枝祥瑞 · 暴击保底');
  expect(rows[2]).toContain('玄铁 +28 · 器魂 +7');
  expect(rows[2]).toContain('行囊已满，灵宝道袍熔炼为器魂 +40');
  expect(rows[2]).toContain('道行点 +10');
  expect(rows[3]).toContain('九叶灵芝 +1');
  expect(rows[4]).toContain('玄铁 +8');
});

test('0 露禁用，跨过回复时点本地更新倒计时和连摇次数，无额外请求', () => {
  const send = mock();
  const props = {
    act: send,
    tree: { ...tree, charges: 0, next_charge_at: 1001 },
  };
  expect(render(props).every((b) => b.props.disabled)).toBe(true);
  expect(content()).toContain('下滴 0:01');
  expect(render({ ...props, now: 1001 })[0].props.disabled).toBe(false);
  expect(content()).toContain('灵露 1/12');
  expect(content()).toContain('下滴 30:00');
  expect(render({ ...props, now: 4602 })[1].props.disabled).toBe(false);
  expect(content()).toContain('连摇 3 次');
  expect(content()).toContain('下滴 29:59');
  render({ ...props, now: 86400 });
  expect(content()).toContain('灵露 12/12');
  expect(content()).toContain('灵露已满');
  expect(send).not.toHaveBeenCalled();
});

test('精简快照缺奖池或回复时点时仍可查看，坏数值不会激活摇树', () => {
  const compact = { level: 4, exp: 2, charges: 0, pity: 9 };
  const buttons = render({ tree: compact, realm: 2 });
  expect(buttons.every((button) => button.props.disabled)).toBe(true);
  expect(content()).toContain('产出 150%');
  expect(content()).toContain('朱果 · 九叶灵芝');
  act(() =>
    renderer.root
      .findByProps({ 'data-testid': 'spirit-tree-advisor-toggle' })
      .props.onClick(),
  );
  expect(content()).toContain('当前产出倍率 150%');
  expect(content()).toContain('器魂 +7');
  expect(content()).not.toMatch(/NaN|Infinity|undefined|0\/0/);
  const invalid = render({
    tree: {
      ...compact,
      charges: Infinity,
      exp: NaN,
      next_charge_at: -1,
      pool: { rare: null },
    },
  });
  expect(invalid.every((button) => button.props.disabled)).toBe(true);
  expect(content()).not.toMatch(/NaN|Infinity|undefined|0\/0/);
});

test('顾问复用接枝卡已校验的回包，展开不触发额外读取或提交', async () => {
  const response = {
    data: {
      day: '2026-12-25',
      initial: [11, 11, 13, 7, 12, 10, 1, 10, 8],
      par: 4,
      done: true,
      solves: 3,
      moves: [7, 0, 5, 8],
      reference_moves: [0, 5, 7, 8],
      tier: 'supreme',
      reward: { stone: 36, herb: 18, qi: 1 },
      milestones: [3, 10, 25].map((at) => ({ at, lit: at === 3 })),
    },
  };
  const { promise, resolve } = Promise.withResolvers();
  const get = mock(() => promise);
  const post = mock();
  render({ graft: { get, post }, now: Date.parse('2026-12-25') / 1000 });
  act(() =>
    renderer.root
      .findByProps({ 'data-testid': 'spirit-tree-advisor-toggle' })
      .props.onClick(),
  );
  const panel = renderer.root.findByProps({
    'data-testid': 'spirit-tree-advisor-report',
  });
  expect(content(panel)).toContain('灵树接枝状态未知');
  await act(async () => resolve(response));
  expect(content(panel)).toContain('灵树接枝已完成');
  expect(content(panel)).toContain('1 → 6 → 8 → 9');
  expect(get).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
});

test('UTC 换日后，顾问不沿用昨日的润根和聚宝树完成状态', () => {
  const day = '2026-12-25';
  const midnight = Date.parse('2026-12-26') / 1000;
  const props = {
    tree: { ...tree, dew: { day, claimed_today: true, streak: 1 } },
    fortuneTree: { day, remaining: 0, used: 3 },
  };
  render({ ...props, now: midnight - 1 });
  act(() =>
    renderer.root
      .findByProps({ 'data-testid': 'spirit-tree-advisor-toggle' })
      .props.onClick(),
  );
  const panel = renderer.root.findByProps({
    'data-testid': 'spirit-tree-advisor-report',
  });
  expect(content(panel)).toContain('灵树晨露润根已完成');
  expect(content(panel)).toContain('灵脉聚宝树已完成');
  render({ ...props, now: midnight });
  expect(content(panel)).toContain('灵树晨露润根状态未知');
  expect(content(panel)).toContain('灵脉聚宝树状态未知');
  expect(content(panel)).not.toContain('剩余 0 次');
});
