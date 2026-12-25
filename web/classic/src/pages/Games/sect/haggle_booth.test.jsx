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
import zhCN from '../../../i18n/locales/zh-CN.json';
import HaggleBoothPanel from './HaggleBoothPanel';

const i18n = i18next.createInstance();
const day = '2026-12-25';
const items = ['herb', 'ore', 'rare_lingzhi'].map((goods, slot) => ({
  goods,
  slot,
  count: [120, 60, 1][slot],
  list_price: 160,
  current_price: 160,
  patience: 3,
  status: 'open',
  hint: 'welcome',
}));
const sect = {
  founded: true,
  buildings: [{ key: 'hall', level: 1 }],
  res: { stone: 160 },
  haggle_booth: { day, items },
};
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function renderBooth(overrides = {}) {
  const send = mock();
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <HaggleBoothPanel sect={sect} busy={false} act={send} {...overrides} />
      </I18nextProvider>,
    );
  });
  return send;
}

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

test('旧响应不显示摊位，三张卡分别提交服务端槽位和日期', () => {
  renderBooth({ sect: {} });
  expect(tree.toJSON()).toBeNull();
  act(() => tree.unmount());
  const send = renderBooth();
  const cards = tree.root.findAllByType('article');
  expect(cards).toHaveLength(3);
  for (const [i, card] of cards.entries()) {
    expect(textOf(card)).toContain(
      ['灵草束 ×120', '锻造玄铁 ×60', '九叶灵芝 ×1'][i],
    );
    const meter = card.findByProps({ role: 'meter' });
    expect(meter.children).toHaveLength(3);
    expect(meter.props['aria-valuenow']).toBe(3);
    const buttons = card.findAllByType('button');
    expect(buttons).toHaveLength(3);
    expect(buttons.every((button) => !button.props.disabled)).toBe(true);
    act(() => buttons[i].props.onClick());
  }
  expect(send.mock.calls).toEqual([
    ['haggle_bid', { slot: 0, expected_day: day, option: 'gentle' }],
    ['haggle_bid', { slot: 1, expected_day: day, option: 'firm' }],
    ['haggle_buy', { slot: 2, expected_day: day }],
  ]);
});

test('按最新报价判断灵石，忙碌时锁定所有操作', () => {
  const send = renderBooth({ sect: { ...sect, res: { stone: 159 } } });
  const [gentle, firm, buy] = tree.root.findAllByType('button');
  expect(gentle.props.disabled).toBe(false);
  expect(firm.props.disabled).toBe(false);
  expect(buy.props.disabled).toBe(true);
  expect(textOf(buy)).toBe('灵石不足');
  act(() => buy.props.onClick());
  expect(send).not.toHaveBeenCalled();
  act(() => tree.unmount());
  const busy = renderBooth({ busy: true });
  for (const button of tree.root.findAllByType('button')) {
    expect(button.props.disabled).toBe(true);
    act(() => button.props.onClick());
  }
  expect(busy).not.toHaveBeenCalled();
});

test('只有成交卡片显示底价，严词拒绝与收摊状态禁止继续操作', () => {
  const updated = items.map((item, slot) => ({
    ...item,
    current_price: 125,
    floor_price: 101,
    patience: [1, 2, 0][slot],
    status: ['open', 'bought', 'walked'][slot],
    hint: ['near', 'bought', 'refused'][slot],
  }));
  const send = renderBooth({
    sect: {
      ...sect,
      res: { stone: 125 },
      haggle_booth: { day, items: updated },
    },
  });
  const [open, bought, walked] = tree.root.findAllByType('article');
  expect(textOf(open)).toContain('快到底价了');
  expect(textOf(open)).toContain('报价 125 灵石');
  expect(textOf(open)).toContain('标价 160');
  expect(textOf(open)).not.toContain('101');
  expect(open.findAllByType('button')[2].props.disabled).toBe(false);
  expect(open.findAllByProps({ 'data-filled': true })).toHaveLength(1);
  expect(textOf(bought)).toContain('已成交');
  expect(textOf(bought)).toContain('底价 101');
  expect(textOf(bought)).toContain('省 35 灵石');
  expect(textOf(walked)).toContain('这价太低');
  expect(textOf(walked)).toContain('已收摊');
  expect(textOf(walked)).not.toContain('101');
  for (const card of [bought, walked]) {
    for (const button of card.findAllByType('button')) {
      expect(button.props.disabled).toBe(true);
      act(() => button.props.onClick());
    }
  }
  expect(send).not.toHaveBeenCalled();
});

test('仙市通过宗门行动提交议价，未确认的重试沿用收据，下一次议价另开收据', async () => {
  // 无 DOM 环境下，先替换依赖再加载旧仙市。
  const { createSemiMock, mockSectDependencies } =
    await import('./sectTestMocks');
  mock.module('@douyinfe/semi-ui', createSemiMock);
  mockSectDependencies();
  const { API } = await import('../../../helpers');
  const market = {
    self: 42,
    now: 1798156800,
    listings: [],
    offers: [],
    mine: [],
    trades: [],
    rules: { min_hall: 2, goods: [] },
  };
  API.get = async (url) => ({
    data: {
      success: true,
      data: url.includes('/neighbors') ? { neighbors: [] } : market,
    },
  });
  const next = { ...sect, res: { stone: 200 } };
  const success = { data: { success: true, data: { sect: next } } };
  API.post = mock()
    .mockResolvedValueOnce({ data: { success: true } })
    .mockResolvedValue(success);
  const { default: Market } = await import('./Market');
  const { SectTextProvider } = await import('./parts');
  const onSect = mock();
  const post = async (url, body, send) =>
    (await send(url, body, i18n.t.bind(i18n))).data;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <SectTextProvider>
          <Market sect={sect} post={post} onSect={onSect} busy={false} />
        </SectTextProvider>
      </I18nextProvider>,
    );
  });
  const gentle = tree.root
    .findAllByType('article')[0]
    .findAllByType('button')[0];
  await act(async () => gentle.props.onClick());
  expect(onSect).not.toHaveBeenCalled();
  await act(async () => gentle.props.onClick());
  expect(onSect).toHaveBeenCalledWith(next);
  await act(async () => gentle.props.onClick());
  const [first, retry, following] = API.post.mock.calls;
  expect(first[0]).toBe('/api/game/wendao/sect/action');
  expect(first[1]).toEqual({
    action: 'haggle_bid',
    option: 'gentle',
    slot: 0,
    expected_day: day,
    request_id: expect.any(String),
  });
  expect(first[1].request_id).toBeTruthy();
  expect(retry[1]).toEqual(first[1]);
  expect(following[1].request_id).not.toBe(first[1].request_id);
});
