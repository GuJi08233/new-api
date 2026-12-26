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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectShopAdvisorPanel from './SectShopAdvisorPanel';
import * as advisor from './sect_shop_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const shelf = {
  day: '2026-12-25',
  version: 4,
  refreshes: 1,
  refresh_limit: 3,
  refresh_stone: 160,
  offers: [
    { item: 'break_chest', count: 1, price_stone: 256, bought: false },
    { item: 'herb', count: 200, price_stone: 50, bought: false },
    { item: 'ore', count: 150, price_stone: 72, bought: false },
    { item: 'pill_qi', count: 3, price_stone: 126, bought: false },
  ],
  full: [false, false, false, false],
};
const prices = [
  { id: 'spirit_talisman', price: 0.3 },
  { id: 'recruit_order', price: 0.1 },
  { id: 'swift_talisman', price: 0.3 },
  { id: 'pill_heal', price: 0.15 },
  { id: 'pill_qi', price: 0.2 },
  { id: 'pill_break', price: 0.5 },
];
const goods = [
  { id: 'pill_heal', merit: 20, rank: 0 },
  { id: 'pill_qi', merit: 60, rank: 0 },
  { id: 'pill_break', merit: 150, rank: 1 },
  { id: 'rare_zhuguo', merit: 120, rank: 1 },
  { id: 'arm_flying_sword', merit: 180, rank: 0 },
  { id: 'skill_blades', merit: 480, rank: 2 },
];
const base = {
  info: {
    balance: 0.3,
    shop: { enabled: true, items: prices },
    path: { sects: [{ id: 'tianjian', goods }] },
  },
  sect: { founded: false, res: { stone: 130 }, items: {}, pills: {} },
  hero: {
    treasure_shop: shelf,
    arms: { weapons: ['flying_sword'], skills: [] },
  },
  standing: {
    identity: 'disciple',
    path: { sect: 'tianjian', merit: 200, rank: 1 },
  },
};

const derive = (input) =>
  advisor.deriveSectShopAdvisor(advisor.sectShopAdvisorView(input));
const row = (group, id) => group.rows.find((item) => item.id === id);
const textOf = (node) =>
  typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');

test('冻结报价按整格限购，预算只花一次，刷新费另列，排序不改原货架', () => {
  const [group] = derive(base);
  expect(group).toMatchObject({
    kind: 'stone',
    balance: 130,
    total: 504,
    gap: 374,
    planned: 2,
    spend: 122,
    left: 2,
    refresh: 160,
    refreshGap: 30,
    soldOut: false,
  });
  expect(
    group.rows.filter((item) => item.planned).map((item) => item.id),
  ).toEqual(['herb', 'ore']);
  expect(row(group, 'pill_qi')).toMatchObject({
    max: 1,
    count: 3,
    status: 'ready',
  });
  expect(row(group, 'break_chest')).toMatchObject({
    max: 0,
    gap: 126,
    status: 'short',
  });
  expect(shelf.offers[0].item).toBe('break_chest');
  expect(shelf.offers.every((offer) => !offer.bought)).toBe(true);
});

test('限购、服务端满仓、宝匣两种丹药与共享聚气丹余量均影响清单', () => {
  const offers = shelf.offers.map((offer, index) => ({
    ...offer,
    bought: index === 1,
  }));
  const [limited] = advisor.deriveSectShopAdvisor({
    shelf: { ...shelf, offers, full: [false, false, false, true] },
    pills: { break: 99 },
    stone: 72,
  });
  expect(limited).toMatchObject({ total: 72, planned: 1, gap: 0 });
  expect(row(limited, 'break_chest').status).toBe('full');
  expect(row(limited, 'herb').status).toBe('sold');
  expect(row(limited, 'pill_qi').status).toBe('full');
  expect(row(limited, 'ore').max).toBe(1);
  for (const [qi, total] of [
    [95, 504],
    [96, 248],
    [97, 378],
    [99, 122],
  ]) {
    const [group] = advisor.deriveSectShopAdvisor({
      shelf,
      stone: 504,
      pills: { qi },
    });
    expect(group.total).toBe(total);
    expect(group.spend).toBe(total);
    if (qi === 96)
      expect(row(group, 'break_chest')).toMatchObject({
        sharedLimit: true,
        max: 1,
      });
  }
});

test('当日售罄不再计费，刷新用尽、过期货架和战斗中都不推荐购买', () => {
  const [sold] = advisor.deriveSectShopAdvisor({
    shelf: {
      ...shelf,
      offers: shelf.offers.map((offer) => ({ ...offer, bought: true })),
      refreshes: 3,
      refresh_stone: 0,
    },
    stone: 500,
  });
  expect(sold).toMatchObject({
    soldOut: true,
    total: 0,
    planned: 0,
    left: 0,
    refresh: null,
  });
  for (const state of [
    { day: '2026-12-26' },
    { inBattle: true },
    { shelf: { ...shelf, version: -1 } },
  ]) {
    const [group] = advisor.deriveSectShopAdvisor({
      shelf,
      stone: 500,
      ...state,
    });
    expect(group.planned).toBe(0);
    expect(group.rows.every((item) => item.max === 0)).toBe(true);
  }
});

test('刷新按本架冻结境界报价，契约已换日、日期无效或战斗中不再提示可刷新', () => {
  for (const [refreshes, price] of [140, 220, 340, 0].entries()) {
    const [group] = derive({
      ...base,
      hero: {
        realm: 0,
        treasure_shop: { ...shelf, realm: 6, refreshes, refresh_stone: price },
      },
    });
    expect(group).toMatchObject({
      left: 3 - refreshes,
      refresh: price || null,
      refreshGap: price ? price - 130 : null,
    });
  }
  for (const patch of [
    { book: { day: '2026-12-26' } },
    { hero: { ...base.hero, tide: { day: '2026-12-26' } } },
    { hero: { treasure_shop: { ...shelf, day: '2026-02-29' } } },
    { hero: { ...base.hero, battle: {} } },
  ]) {
    const [group] = derive({ ...base, ...patch });
    expect(group).toMatchObject({ planned: 0, left: null, refresh: null });
    expect(group.rows.every((item) => item.max === 0)).toBe(true);
  }
});

test('贡献只取本门可用余额，消耗品可重复兑换，法宝法术校验身份与永久拥有状态', () => {
  const [, group] = derive({
    ...base,
    sect: { ...base.sect, pills: { heal: 99 } },
  });
  expect(group).toMatchObject({
    kind: 'merit',
    balance: 200,
    total: 350,
    gap: 150,
    spend: 200,
    planned: 3,
  });
  expect(row(group, 'pill_heal').max).toBe(10);
  expect(row(group, 'skill_blades').status).toBe('locked');
  expect(row(group, 'arm_flying_sword').status).toBe('owned');
  const view = advisor.sectShopAdvisorView({
    ...base,
    standing: {
      identity: 'disciple',
      path: { sect: 'tianjian', rank: 2, merit: 1000 },
    },
    book: { arms: { weapons: [], skills: [] } },
  });
  expect(row(advisor.deriveSectShopAdvisor(view)[1], 'skill_blades').max).toBe(
    1,
  );
  const [, withoutBook] = derive({ ...base, hero: { treasure_shop: shelf } });
  expect(row(withoutBook, 'arm_flying_sword').status).toBe('unknown');
  const [, outer] = derive({
    ...base,
    standing: {
      identity: 'disciple',
      path: { sect: 'tianjian', earned: 4000 },
    },
  });
  expect(outer.balance).toBe(0);
  expect(row(outer, 'pill_heal').gap).toBe(20);
  expect(row(outer, 'rare_zhuguo').status).toBe('locked');
});

test('精简拥有表仍计入流派起手法宝、法术，永久解锁取两份快照的并集', () => {
  const groupFor = (hero, book) =>
    derive({
      ...base,
      hero,
      book,
      info: {
        path: {
          sects: [
            {
              id: 'tianjian',
              goods: [
                ...goods,
                { id: 'arm_spear', merit: 260, rank: 1 },
                { id: 'skill_frost_ring', merit: 520, rank: 2 },
                { id: 'skill_shadow_step', merit: 520, rank: 2 },
              ],
            },
          ],
        },
      },
      standing: {
        identity: 'disciple',
        path: { sect: 'tianjian', rank: 2, merit: 2000 },
      },
    })[0];
  const group = groupFor(
    { class: 'ranger', arms: { weapons: ['spear'], skills: [] } },
    { arms: { weapons: [], skills: ['frost_ring'] } },
  );
  for (const id of [
    'arm_flying_sword',
    'skill_blades',
    'arm_spear',
    'skill_frost_ring',
  ]) {
    expect(row(group, id)).toMatchObject({ status: 'owned', max: 0 });
  }
  expect(row(group, 'skill_shadow_step').max).toBe(1);
  expect(group.spend).toBe(870);
  const damaged = groupFor({ arms: { weapons: Array(2), skills: ['bad_id'] } });
  expect(row(damaged, 'arm_spear').status).toBe('unknown');
  expect(row(damaged, 'skill_blades').status).toBe('unknown');
});

test('贡献只认本门商品，万花谷长老可重复换七彩莲，残缺或越界的解锁记录不算未拥有', () => {
  const skills = [];
  skills.length = 1_000_000_000;
  Object.defineProperty(skills, 100, {
    get() {
      throw new Error('overread');
    },
  });
  const sects = [
    { id: 'tianjian', goods },
    null,
    { id: 'taixu', goods: [] },
    {
      id: 'wanhua',
      goods: [
        { id: 'rare_lotus', merit: 600, rank: 3 },
        { id: 'skill_lotus_ward', merit: 520, rank: 2 },
        { id: 'skill_nova', merit: 480, rank: 2 },
        { id: '__proto__', merit: 1, rank: 0 },
      ],
    },
  ];
  const [group] = advisor.deriveSectShopAdvisor({
    membership: 'wanhua',
    sects,
    skills,
    rank: 3,
    merit: 1200,
  });
  expect(group.rows.map((item) => item.id)).toEqual([
    'rare_lotus',
    'skill_lotus_ward',
  ]);
  expect(group.rows[0].max).toBe(2);
  expect(group.rows[1].status).toBe('unknown');
  for (const identity of ['loose', 'master', undefined]) {
    expect(
      derive({
        info: { path: { sects } },
        standing: { identity, path: base.standing.path },
      }),
    ).toEqual([]);
  }
});

test('道具商店按实际报价精确到小数，开宗只限制符箓，丹药和背包各自计数', () => {
  const [, , loose] = derive(base);
  expect(row(loose, 'spirit_talisman').status).toBe('locked');
  expect(row(loose, 'pill_heal').max).toBe(2);
  expect(row(loose, 'pill_break').gap).toBe(200000);
  const [, founded] = derive({
    ...base,
    sect: {
      founded: true,
      items: { spirit_talisman: 99, pill_qi: 99 },
      pills: { qi: 98 },
    },
  });
  expect(founded.kind).toBe('coin');
  expect(row(founded, 'recruit_order').max).toBe(3);
  expect(row(founded, 'spirit_talisman').status).toBe('full');
  expect(row(founded, 'pill_qi').max).toBe(1);
  const [scaled] = advisor.deriveSectShopAdvisor({
    enabled: true,
    prices: [{ id: 'pill_heal', price: 0.1875 }],
    pills: {},
    balance: 0.375,
  });
  expect(scaled).toMatchObject({ total: 187500, gap: 0 });
  expect(scaled.rows[0].max).toBe(2);
  const [closed] = advisor.deriveSectShopAdvisor({
    prices,
    enabled: false,
    balance: 10,
  });
  expect(closed.rows.every((item) => item.status === 'closed')).toBe(true);
  expect(closed.spend).toBe(0);
});

test('游戏币按站点记账单位整除，支持循环小数报价和大额余额，不将不足一份的余额向上取整', () => {
  // 1 coin = 7 units. A 0.15 coin base price settles at 1 unit, a 0.5 coin
  // price at 3 units. GameCoins.MarshalJSON uses decimal.Div (16 places).
  const [coins] = derive({
    quotaPerUnit: 7,
    info: {
      balance: 0.4285714285714286,
      shop: {
        enabled: true,
        items: [
          { id: 'pill_heal', price: 0.1428571428571429 },
          { id: 'pill_break', price: 0.4285714285714286 },
        ],
      },
    },
    sect: { pills: {} },
  });
  expect(row(coins, 'pill_heal').max).toBe(3);
  expect(row(coins, 'pill_break').max).toBe(1);
  expect(coins).toMatchObject({ planned: 1, spend: 1, total: 4, gap: 1 });
  for (const [balance, max] of [
    [0, 0],
    [0.599998, 2],
    [0.6, 3],
    [10_000_000_000, 99],
  ]) {
    const [group] = derive({
      ...base,
      hero: null,
      standing: null,
      quotaPerUnit: 500_000,
      balance,
    });
    expect(row(group, 'pill_qi').max).toBe(max);
  }
});

test('精简、空值与异常金额不会被误报为可兑换，缺失的零灵石与未知余额有别', () => {
  expect(derive(null)).toEqual([]);
  expect(advisor.deriveSectShopAdvisor(null)).toEqual([]);
  const [zero] = derive({ hero: base.hero, sect: { res: {} } });
  expect(row(zero, 'herb')).toMatchObject({ status: 'short', gap: 50, max: 0 });
  const [unknown] = derive({ hero: base.hero, sect: { pills: {} } });
  expect(unknown).toMatchObject({
    total: 504,
    balance: null,
    gap: null,
    planned: 0,
  });
  expect(row(unknown, 'herb').status).toBe('unknown');
  for (const value of [
    -1,
    1.25,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '3',
    {},
    null,
  ]) {
    const [stone, coin] = advisor.deriveSectShopAdvisor({
      shelf,
      stone: value,
      prices,
      enabled: true,
      balance: 1,
      pills: { qi: value },
    });
    expect(stone.planned).toBe(0);
    expect(row(coin, 'pill_qi').status).toBe('unknown');
    const [broken] = advisor.deriveSectShopAdvisor({
      shelf: { ...shelf, offers: [{ ...shelf.offers[1], price_stone: value }] },
      stone: 1000,
    });
    expect(broken.planned).toBe(0);
  }
});

test('缺少余额或记账单位损坏时不把未知购买量显示成零件', () => {
  let tree;
  try {
    for (const props of [
      {},
      { balance: NaN },
      { balance: -1 },
      { balance: Infinity },
      { balance: 3, quotaPerUnit: 0 },
      { balance: 3, quotaPerUnit: NaN },
      { balance: 3, quotaPerUnit: Infinity },
      { balance: 3, quotaPerUnit: -1 },
    ]) {
      const page = (
        <I18nextProvider i18n={i18n}>
          <SectShopAdvisorPanel
            enabled
            prices={[prices[3]]}
            pills={{}}
            {...props}
          />
        </I18nextProvider>
      );
      if (!tree) {
        act(() => {
          tree = create(page);
        });
        act(() => tree.root.findByType('button').props.onClick());
      } else {
        act(() => tree.update(page));
      }
      expect(textOf(tree.root)).toContain('资料不足');
      expect(textOf(tree.root)).not.toMatch(
        /本次最多|优先兑换|余额充足|NaN|Infinity|undefined|object Object|{{/,
      );
    }
  } finally {
    act(() => tree?.unmount());
  }
});

test('超长稀疏数组只看 Go 表范围，忽略未知和重复 ID，保留原始格号', () => {
  const huge = [null, { item: '__proto__' }, shelf.offers[3], shelf.offers[3]];
  huge.length = 1_000_000_000;
  Object.defineProperty(huge, 4, {
    get() {
      throw new Error('overread');
    },
  });
  const [group, coin] = advisor.deriveSectShopAdvisor({
    shelf: { ...shelf, offers: huge, full: [false, false, true, false] },
    prices: [
      null,
      { id: 'constructor', price: 1 },
      { id: {}, price: 2 },
      prices[3],
      prices[3],
      { id: 'pill_heal', price: Infinity },
    ],
    enabled: true,
    balance: 1,
    stone: 200,
    pills: {},
  });
  expect(group.rows).toHaveLength(1);
  expect(group.rows[0].status).toBe('full');
  expect(coin.rows).toHaveLength(1);
  expect(coin.rows[0].max).toBe(6);
});

test('默认折叠派生零次，切换清单不重算，余额和库存变化后展示新预算', () => {
  const spy = spyOn(advisor, 'deriveSectShopAdvisor');
  const page = (input) => (
    <I18nextProvider i18n={i18n}>
      <SectShopAdvisorPanel {...advisor.sectShopAdvisorView(input)} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    act(() => tree.update(page(base)));
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(spy).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    expect(textOf(tree.root)).toContain('还差 374 灵石');
    expect(textOf(tree.root)).toContain('今日可刷新 2/3');
    const buttons = tree.root
      .findByProps({ role: 'group' })
      .findAllByType('button');
    act(() => buttons[1].props.onClick());
    expect(buttons[1].props['aria-pressed']).toBe(true);
    expect(textOf(tree.root)).toContain('还差 150 贡献');
    expect(textOf(tree.root)).toContain('需达到真传弟子');
    act(() => buttons[2].props.onClick());
    expect(textOf(tree.root)).toContain('还差 0.2 游戏币');
    expect(spy).toHaveBeenCalledTimes(1);
    act(() =>
      tree.update(
        page({
          ...base,
          balance: 100,
          sect: { ...base.sect, pills: { qi: 50 } },
        }),
      ),
    );
    const qi = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-item-pill_qi',
    });
    expect(textOf(qi)).toContain('现在最多可兑 49 份');
    expect(textOf(qi)).toContain('本次最多 20 件');
    expect(spy).toHaveBeenCalledTimes(2);
    act(() => tree.update(page(null)));
    expect(textOf(tree.root)).toContain('资料不足');
    expect(textOf(tree.root)).not.toMatch(
      /NaN|Infinity|undefined|object Object|{{/,
    );
    act(() => toggle.props.onClick());
    act(() => tree.update(page(base)));
    expect(spy).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    spy.mockRestore();
  }
});
