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
import { beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import * as advisor from './haggle_advisor';
import HaggleBoothPanel from './HaggleBoothPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const offer = Object.freeze({
  slot: 0,
  goods: 'ore',
  count: 60,
  list_price: 120,
  current_price: 120,
  patience: 3,
  hint: 'welcome',
  status: 'open',
});
const day = '2026-12-25';
const snapshot = (items, stone = 360) => ({
  founded: true,
  res: { stone },
  haggle_booth: { day, items },
});
const quote = (changes, stone) =>
  advisor.deriveHaggleAdvisor(snapshot([{ ...offer, ...changes }], stone))
    .stalls[0];

test('整批基准、加价上限及首轮保留空间按 Go offers 逐轮取整', () => {
  for (const [goods, count, base, list, floor] of [
    ['herb', 120, 120, 160, [88, 115]],
    ['ore', 60, 120, 140, [77, 100]],
    ['rare_zhuguo', 1, 160, 180, [99, 128]],
    ['rare_lingzhi', 1, 320, 360, [198, 258]],
  ]) {
    const row = quote({ goods, count, list_price: list, current_price: list });
    expect(row).toMatchObject({
      base,
      maxList: base + 40,
      list,
      floor,
      saved: 0,
      price: list,
    });
    expect(row.gapPct).toBeCloseTo((list / base - 1) * 100);
  }
});

test('首轮直砍保留 15% 档，底价不同只改变可抽档位，不能平均猜底价', () => {
  const row = quote({ floor_price: 75 }); // open never discloses a floor
  expect(row.floor).toEqual([66, 85]);
  expect(row.gentle).toMatchObject({
    prices: [104, 110],
    mean: [107, 107],
    dealPct: [100, 100],
  });
  expect(row.firm.tiers).toEqual([
    {
      cut: 15,
      bid: 102,
      accept: [66, 85],
      skip: null,
      refuse: null,
      drawPct: [100 / 3, 100],
      acceptPct: [100 / 3, 100],
      dealPct: [100 / 3, 100],
      refusePct: [0, 0],
    },
    {
      cut: 20,
      bid: 96,
      accept: [66, 80],
      skip: [81, 85],
      refuse: null,
      drawPct: [0, 50],
      acceptPct: [0, 50],
      dealPct: [0, 50],
      refusePct: [0, 0],
    },
    {
      cut: 25,
      bid: 90,
      accept: [66, 75],
      skip: [76, 85],
      refuse: null,
      drawPct: [0, 100 / 3],
      acceptPct: [0, 100 / 3],
      dealPct: [0, 100 / 3],
      refusePct: [0, 0],
    },
  ]);
  expect(row.firm).toMatchObject({
    prices: [90, 102],
    mean: [96, 102],
    walkPct: [0, 0],
    refusePct: [0, 0],
    dealPct: [100, 100],
  });
  expect(row.advice).toEqual({ action: 'firm', extra: 18 });
});

test('Go seed 3 首轮 96，底价 75 时跳过 81、76，只会抽中 72 并拒绝收摊', () => {
  const row = quote({ current_price: 96, patience: 2, hint: 'room' });
  expect(row).toMatchObject({ floor: [66, 77], gapPct: -20, saved: 24 });
  expect(row.gentle).toMatchObject({
    prices: [83, 88],
    mean: [85.5, 86],
    walkPct: [0, 0],
  });
  expect(
    row.firm.tiers.map((tier) => [tier.bid, tier.skip, tier.refuse]),
  ).toEqual([
    [81, [75, 77], null],
    [76, [70, 76], [77, 77]],
    [72, [67, 72], [73, 77]],
  ]);
  expect(row.firm.tiers[2]).toMatchObject({
    drawPct: [0, 100],
    dealPct: [0, 100 / 3],
    refusePct: [0, 100],
  });
  expect(row.firm.walkPct).toEqual([0, 100]);
  expect(row.firm.mean).toEqual([229 / 3, 81]);
  expect(row.directSaved).toBe(24);
  expect(row.firm.expectedSaved).toEqual([0, 131 / 3]);
  expect(row.gentle.expectedSaved).toEqual([34, 34.5]);
  expect(row.advice).toEqual({ action: 'gentle', extra: 8 });
});

test('near 含 15% 临界点，room 不含；高底价可使直砍必拒，婉言仍留一格', () => {
  const second = { current_price: 90, patience: 2 };
  const near = quote({ ...second, hint: 'near' });
  expect(near.floor).toEqual([72, 75]);
  expect(near.firm).toMatchObject({
    prices: null,
    mean: null,
    walkPct: [100, 100],
    refusePct: [100, 100],
    dealPct: [0, 0],
  });
  expect(near.firm.tiers.map(({ bid }) => bid)).toEqual([76, 72, 68]);
  expect(near.gentle).toMatchObject({
    prices: [79, 82],
    mean: [80.5, 82],
    dealPct: [100, 100],
  });
  expect(quote({ ...second, hint: 'room' }).floor).toEqual([66, 71]);
  expect(quote({ ...second, hint: undefined }).floor).toEqual([66, 75]);
  const other = quote({ current_price: 110, patience: 2, hint: 'room' });
  expect(other.firm.refusePct).toEqual([0, 50]);
  expect(other.firm.dealPct).toEqual([50, 100]);
});

test('Go seed 1 最后一格即使降价成功也不能买，缺灵石时不得建议立即买', () => {
  const last = {
    list_price: 140,
    current_price: 95,
    patience: 1,
    hint: 'near',
  };
  const row = quote(last, 95);
  expect(row.floor).toEqual([77, 87]);
  expect(row.firm.refusePct).toEqual([200 / 3, 100]);
  expect(row.gentle.acceptPct).toEqual([100, 100]);
  expect(row.firm.tiers[0].acceptPct).toEqual([0, 100 / 3]);
  expect(row.firm.tiers[0].dealPct).toEqual([0, 0]);
  expect(row.directSaved).toBe(45);
  for (const bid of [row.gentle, row.firm]) {
    expect(bid.expectedSaved).toEqual([0, 0]);
    expect(bid.walkPct).toEqual([100, 100]);
    expect(bid.dealPct).toEqual([0, 0]);
    expect(bid.mean).toBeNull();
  }
  expect(row.advice.action).toBe('buy');
  expect(quote(last, 94).advice).toEqual({ action: 'fund', need: 1 });
});

test('均价只计能买下的报价，拒绝、收摊与灵石不足均不能作为零价成交', () => {
  const row = quote({}, 96);
  expect(row.short).toBe(24);
  expect(row.gentle.dealPct).toEqual([0, 0]);
  expect(row.gentle.mean).toBeNull();
  expect(row.firm.dealPct).toEqual([0, 200 / 3]);
  expect(row.firm.mean).toEqual([93, 96]);
  // 90 和 96 买得起，102 买不起。低底价时每轮平均省 (30+24+0)/3。
  expect(row.firm.expectedSaved).toEqual([0, 18]);
  expect(row.advice).toEqual({ action: 'budget', option: 'firm', need: 6 });
  const gentle = quote({}, 106).gentle;
  expect(gentle.mean).toEqual([105, 105]);
  expect(gentle.dealPct).toEqual([300 / 7, 300 / 7]);
  expect(gentle.expectedSaved).toEqual([45 / 7, 45 / 7]);
});

test('只剩直砍有机会买得起时，标明博弈与保底补差的分界', () => {
  const second = { current_price: 96, patience: 2, hint: 'room' };
  const row = quote(second, 80);
  expect(row.directSaved).toBe(0);
  expect(row.firm.tiers[0].acceptPct).toEqual([0, 100]);
  expect(row.firm.expectedSaved).toEqual([0, 92 / 3]);
  expect(row.gentle.dealPct).toEqual([0, 0]);
  expect(row.firm.tiers[0].dealPct).toEqual([0, 0]);
  expect(row.firm.tiers[1].dealPct).toEqual([0, 50]);
  expect(row.advice).toEqual({ action: 'gamble', need: 8 });
  expect(quote(second, 71).advice).toEqual({
    action: 'budget',
    need: 17,
    option: 'gentle',
  });
  expect(quote(second, 88).advice).toEqual({ action: 'gentle', extra: 8 });
});

test('今日剩余按摊位统计，只累计已买实付和节省，收摊不计，未买不泄露底价', () => {
  const bought = {
    ...offer,
    status: 'bought',
    current_price: 96,
    patience: 2,
    floor_price: 75,
  };
  const walked = {
    ...offer,
    slot: 1,
    goods: 'herb',
    count: 120,
    status: 'walked',
    hint: 'refused',
    patience: 0,
    current_price: 90,
    floor_price: 70,
  };
  const last = {
    ...offer,
    slot: 2,
    goods: 'rare_zhuguo',
    count: 1,
    list_price: 180,
    current_price: 133,
    patience: 1,
    hint: 'near',
  };
  const report = advisor.deriveHaggleAdvisor(snapshot([bought, walked, last]));
  expect(report).toMatchObject({
    state: 'active',
    remaining: 1,
    paid: 96,
    saved: 24,
  });
  expect(report.stalls[0].floor).toEqual([75, 75]);
  expect(report.stalls[1].floor).toBeUndefined();
  expect(report.stalls[1].saved).toBe(0);
  expect(report.stalls[2].floor).toEqual([106, 122]);
  const done = advisor.deriveHaggleAdvisor(
    snapshot([bought, walked, { ...last, status: 'bought' }]),
  );
  expect(done).toMatchObject({
    state: 'exhausted',
    remaining: 0,
    paid: 229,
    saved: 71,
  });
  expect(done.stalls[2].floor).toBeUndefined();
  expect(done.stalls.every((row) => !row.advice)).toBe(true);
});

test('仅接受能由 Go 逐轮报价得到的历史，额外的客户端记录不影响公开提示', () => {
  for (const [patience, price] of [
    [3, 119],
    [2, 119],
    [2, 103],
    [2, 97],
    [2, 89],
    [1, 102],
    [1, 71],
  ]) {
    const bad = { patience, current_price: price, hint: undefined };
    expect(quote(bad)).toBeUndefined();
    expect(quote({ ...bad, status: 'bought' })).toBeUndefined();
  }
  const second = { patience: 2, current_price: 96, hint: 'room' };
  expect(quote({ ...second, history: [999, -1, 110] })).toEqual(quote(second));
  expect(quote({ ...second, patience: 1, hint: undefined }).floor).toEqual([
    66, 85,
  ]);
  const bought = { ...second, status: 'bought', hint: 'bought' };
  // 96 报价尚余两次婉言空间，底价最多 80，不能套用未议价的 85。
  expect(quote({ ...bought, floor_price: 81 }).floor).toBeUndefined();
  expect(quote({ ...bought, floor_price: 80 }).floor).toEqual([80, 80]);
  expect(
    quote({ ...bought, patience: undefined, floor_price: 85 }).floor,
  ).toEqual([85, 85]);
  expect(quote({ patience: 1, current_price: 72, hint: 'near' }).floor).toEqual(
    [66, 66],
  );
});

test('异常状态、日期和槽位不产生建议或重复记账', () => {
  for (const day of [{}, '2026-02-30', '2026-1-1', 'invalid']) {
    expect(
      advisor.deriveHaggleAdvisor({ haggle_booth: { day, items: [offer] } })
        .state,
    ).toBe('missing');
  }
  for (const bad of [
    { slot: -1 },
    { slot: 3 },
    { slot: 0.1 },
    { goods: 'constructor' },
    { hint: 'refused' },
    { hint: 'walked' },
    { hint: 'bought' },
    { hint: 'near' },
    { hint: 'welcome', patience: 2, current_price: 96 },
    { status: 'bought', patience: 0 },
    { patience: 4 },
    { list_price: 121 },
    { current_price: 121 },
  ])
    expect(quote(bad)).toBeUndefined();
  const bought = {
    ...offer,
    status: 'bought',
    hint: 'bought',
    slot: 2,
    count: undefined,
  };
  const report = advisor.deriveHaggleAdvisor(
    snapshot([bought, bought, { ...bought, slot: 0 }]),
  );
  expect(report).toMatchObject({ state: 'closed', paid: 120, remaining: 0 });
  expect(report.stalls[0].count).toBe(60);
});

test('精简或损坏的快照安全降级，只查三槽，不改写输入也不读时钟', () => {
  for (const data of [
    null,
    {},
    snapshot([]),
    snapshot({}),
    snapshot([null]),
    { haggle_booth: { items: [offer] } },
  ]) {
    expect(advisor.deriveHaggleAdvisor(data).state).toBe('missing');
  }
  expect(
    advisor.deriveHaggleAdvisor({ ...snapshot([offer]), founded: false }).state,
  ).toBe('unfounded');
  for (const value of [
    -5,
    0,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    for (const key of ['patience', 'current_price', 'list_price', 'count']) {
      expect(quote({ [key]: value })).toBeUndefined();
    }
    const row = quote({ slot: -0 }, value);
    expect(row.short).toBe(120);
    expect(row.firm.dealPct).toEqual([0, 0]);
    const invalidNumbers = [];
    JSON.stringify(row, (name, field) => {
      if (
        typeof field === 'number' &&
        (!Number.isFinite(field) || Object.is(field, -0))
      )
        invalidNumbers.push(name);
      return field;
    });
    expect(invalidNumbers).toEqual([]);
  }
  const items = [offer, offer, null];
  Object.defineProperty(items, 3, {
    get() {
      throw new Error('fourth slot');
    },
  });
  const sect = Object.freeze({
    get now() {
      throw new Error('clock');
    },
    haggle_booth: Object.freeze({ day, items: Object.freeze(items) }),
  });
  const report = advisor.deriveHaggleAdvisor(sect);
  expect(report.remaining).toBe(1);
  expect(report.stalls[0].short).toBe(120);
  expect(Object.is(report.stalls[0].gapPct, -0)).toBe(false);
});

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

test('精简卡片补回货物数量，只能操作有效摊位，不读取未公开底价', () => {
  const item = {
    ...offer,
    slot: 2,
    count: undefined,
    current_price: 96,
    patience: 2,
    hint: 'room',
    get floor_price() {
      throw new Error('private floor');
    },
  };
  const send = mock();
  const page = (sect) => (
    <I18nextProvider i18n={i18n}>
      <HaggleBoothPanel sect={sect} busy={false} act={send} />
    </I18nextProvider>
  );
  const sect = snapshot(
    [
      { ...offer, slot: {}, goods: '__proto__' },
      { ...offer, current_price: 119, patience: 2, hint: 'room' },
      item,
    ],
    Infinity,
  );
  let tree;
  try {
    act(() => {
      tree = create(page({ ...sect, founded: false }));
    });
    expect(tree.toJSON()).toBeNull();
    act(() => tree.update(page(sect)));
    const card = tree.root.findByType('article');
    expect(textOf(card)).toContain('锻造玄铁 ×60');
    const [gentle, , buy] = card.findAllByType('button');
    expect(buy.props.disabled).toBe(true);
    act(() => buy.props.onClick());
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'haggle-advisor-toggle' })
        .props.onClick(),
    );
    const report = textOf(
      tree.root.findByProps({ 'data-testid': 'haggle-advisor-report' }),
    );
    expect(report).toContain('还差 96 灵石');
    expect(report).toContain('期望省 0 灵石');
    expect(report).not.toContain('实付 96');
    expect(send).not.toHaveBeenCalled();
    act(() => gentle.props.onClick());
    expect(send.mock.calls).toEqual([
      ['haggle_bid', { slot: 2, expected_day: day, option: 'gentle' }],
    ]);
    const bought = {
      ...offer,
      status: 'bought',
      hint: 'bought',
      patience: 2,
      current_price: 96,
      floor_price: 81,
    };
    act(() => tree.update(page(snapshot([bought]))));
    expect(textOf(tree.root)).not.toContain('底价 81');
    expect(textOf(tree.root)).toContain('已付 96 灵石，较标价省 24');
  } finally {
    act(() => tree?.unmount());
  }
});

test('无旧摊位不挂载，折叠零派生，展开读精简报盘且不提交操作', () => {
  const derive = spyOn(advisor, 'deriveHaggleAdvisor');
  const send = mock();
  const page = (sect) => (
    <I18nextProvider i18n={i18n}>
      <HaggleBoothPanel sect={sect} busy={false} act={send} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page({}));
    });
    expect(tree.toJSON()).toBeNull();
    act(() =>
      tree.update(
        page(snapshot([null, { ...offer, current_price: NaN }], Infinity)),
      ),
    );
    expect(textOf(tree.root)).not.toMatch(/Infinity|NaN/);
    expect(tree.root.findAllByType('article')).toHaveLength(0);
    act(() => tree.update(page({ haggle_booth: { day, items: [offer] } })));
    const toggle = tree.root.findByProps({
      'data-testid': 'haggle-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'haggle-advisor-report',
    });
    expect(report.findAllByType('summary')).toHaveLength(1);
    const text = textOf(report);
    expect(text).toContain('底价范围 66–85');
    expect(text).toContain('还差 120 灵石');
    expect(text).not.toMatch(/NaN|Infinity|undefined|games\.wendao\.|\{\{/);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(snapshot([offer]))));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});
