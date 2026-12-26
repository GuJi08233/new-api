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
import WishAdvisorPanel from './WishAdvisorPanel';
import * as advisor from './wish_advisor';

const i18n = i18next.createInstance();
const day = '2027-01-04';
const base = {
  wish: { day, wishes: [], boost_used: 0 },
  alliance: { id: 8 },
  self: 1,
  res: { stone: 100, herb: 60, ore: 0, rep: 30 },
};

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const page = (snapshot) => (
  <I18nextProvider i18n={i18n}>
    <WishAdvisorPanel snapshot={snapshot} />
  </I18nextProvider>
);

test('严格采用 Go 祈愿档位、两次助力和助力回报数值', () => {
  const report = advisor.deriveWishAdvisor(base);
  expect(report.status).toBe('publish');
  expect(report.recommendedKind).toBe('stone');
  expect(report.options).toEqual([
    expect.objectContaining({
      kind: 'stone',
      reward: { stone: 100 },
      requiredBoosts: 2,
      rewardPerBoost: 50,
      currentStock: 100,
    }),
    expect.objectContaining({
      kind: 'herb',
      reward: { herb: 60 },
      requiredBoosts: 2,
      rewardPerBoost: 30,
    }),
    expect.objectContaining({
      kind: 'aura',
      reward: { rep: 30 },
      requiredBoosts: 2,
      rewardPerBoost: 15,
    }),
  ]);
  expect(report.boost).toMatchObject({
    used: 0,
    limit: 3,
    remaining: 3,
    cost: { stone: 0, herb: 0, ore: 0, rep: 0 },
    reward: { stone: 20, rep: 5 },
    contribution: 10,
  });
});

test('个人状态、盟友顺序和每日三次上限按真实快照派生', () => {
  const pending = advisor.deriveWishAdvisor({
    ...base,
    wish: {
      ...base.wish,
      published: true,
      mine: { user_id: 1, kind: 'herb', boosts: 1 },
      boost_used: 1,
      wishes: [
        { user_id: 2, kind: 'stone', boosts: 1 },
        { user_id: 3, kind: 'aura', boosts: 0, boosted: true },
        { user_id: 4, kind: 'herb', boosts: 2 },
      ],
    },
  });
  expect(pending.status).toBe('pending');
  expect(pending.personal).toMatchObject({
    kind: 'herb',
    boosts: 1,
    remaining: 1,
  });
  expect(
    pending.allies.map(({ userId, canBoost }) => [userId, canBoost]),
  ).toEqual([
    [2, true],
    [3, false],
    [4, false],
  ]);
  expect(pending.actions[0]).toMatchObject({ type: 'boost', userId: 2 });
  const exhausted = advisor.deriveWishAdvisor({
    ...base,
    wish: {
      ...base.wish,
      published: true,
      mine: { user_id: 1, kind: 'stone', boosts: 0 },
      boost_used: 99,
    },
  });
  expect(exhausted.boost.remaining).toBe(0);
  expect(exhausted.advice).toEqual(['boostsExhausted']);
});

test('达标、已领取、跨日、空快照和恶意字段安全降级', () => {
  expect(advisor.deriveWishAdvisor({ alliance: null }).advice).toEqual([
    'join',
  ]);
  expect(advisor.deriveWishAdvisor(null).advice).toEqual(['unavailable']);
  expect(
    advisor.deriveWishAdvisor({
      ...base,
      wish: {
        ...base.wish,
        published: true,
        mine: { kind: 'stone', boosts: 2 },
        claimable: true,
      },
    }),
  ).toMatchObject({ status: 'claim', advice: ['claim'] });
  expect(
    advisor.deriveWishAdvisor({
      ...base,
      wish: { ...base.wish, published: true, claimed: true },
    }).status,
  ).toBe('done');
  expect(advisor.deriveWishAdvisor({ ...base, day: '2027-01-05' }).status).toBe(
    'stale',
  );
  for (const wish of [
    { ...base.wish, day: '2027-02-30' },
    {
      ...base.wish,
      boost_used: -Infinity,
      wishes: [{ user_id: 1, kind: 'bad', boosts: NaN }],
    },
  ]) {
    const report = advisor.deriveWishAdvisor({ ...base, wish });
    expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity|-0\b/);
  }
  const huge = new Array(1000000);
  Object.defineProperty(huge, 999999, {
    get() {
      throw Error('越界读取');
    },
  });
  const report = advisor.deriveWishAdvisor({
    ...base,
    wish: { ...base.wish, wishes: huge },
  });
  expect(report.allies).toHaveLength(0);
});

test('折叠态零派生，展开后只随快照更新', () => {
  const derive = spyOn(advisor, 'deriveWishAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(page(base));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'wish-advisor-panel' });
    const toggle = () =>
      panel().findByProps({ 'data-testid': 'wish-advisor-toggle' });
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle().props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = panel().findByProps({
      'data-testid': 'wish-advisor-report',
    });
    const snapshot = report.props;
    act(() => tree.update(page(base)));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      panel().findByProps({ 'data-testid': 'wish-advisor-report' }).props,
    ).toBe(snapshot);
    act(() => tree.update(page({ ...base, res: { ...base.res, stone: 0 } })));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('精简快照缺数组时保留资格，换盟不重置发愿和点香记录', () => {
  expect(advisor.deriveWishAdvisor({ wish: { day } })).toMatchObject({
    status: 'publish',
    allies: [],
    boost: { remaining: 3 },
  });
  expect(
    advisor.deriveWishAdvisor({ day, published: true, boost_used: 3 }),
  ).toMatchObject({
    status: 'published',
    actions: [],
    recommendedKind: null,
    boost: { remaining: 0, affordable: false },
  });
  expect(
    advisor.deriveWishAdvisor({
      day,
      mine: { kind: 'aura', boosts: 2 },
      claimable: true,
    }),
  ).toMatchObject({ status: 'claim', personal: { reward: { rep: 30 } } });
  expect(
    advisor.deriveWishAdvisor({
      ...base,
      day: '2027-01-03',
      utcDay: day,
      wish: { day, kinds: ['herb'] },
    }),
  ).toMatchObject({ status: 'publish', recommendedKind: 'herb' });
  for (const snapshot of [
    { list: [] },
    { alliance: null },
    { inAlliance: false },
    { alliance: { id: 0 } },
  ])
    expect(advisor.deriveWishAdvisor(snapshot)).toMatchObject({
      status: 'join',
      actions: [],
    });
});

test('领取须本人当日发愿、进度恰好达标并获服务端许可', () => {
  const mine = { user_id: 1, kind: 'herb', boosts: 2 };
  const ready = { day, mine, published: true, claimable: true };
  for (const change of [
    { published: false },
    { mine: null },
    { claimable: false },
    { claimable: undefined },
    { claimable: 'true' },
    { mine: { ...mine, user_id: 2 } },
    { mine: { ...mine, kind: 'ore' } },
    ...[-1, 1, 2.5, 3, Infinity, NaN].map((boosts) => ({
      mine: { ...mine, boosts },
    })),
  ]) {
    const report = advisor.deriveWishAdvisor({
      ...base,
      wish: { ...ready, ...change },
    });
    expect(report.status).toBe('unavailable');
    expect(report.actions).toEqual([]);
  }
  const done = advisor.deriveWishAdvisor({
    ...base,
    wish: {
      ...ready,
      claimed: true,
      claimable: false,
      wishes: [{ user_id: 2, kind: 'aura' }],
    },
  });
  expect(done.status).toBe('done');
  expect(done.personal.claimable).toBe(false);
  expect(done.actions.map((a) => a.type)).toEqual(['boost']);
  for (const utcDay of ['2027-01-03', '2027-01-05']) {
    expect(
      advisor.deriveWishAdvisor({ ...base, utcDay, wish: ready }),
    ).toMatchObject({ status: 'stale', actions: [], options: [] });
  }
});

test('点香计划不超过剩余次数或贡献可入账次数，达到 2^53 时整笔拒绝', () => {
  const wishes = [
    { user_id: 2, kind: 'stone', boosts: 0 },
    { user_id: 3, kind: 'herb', boosts: 1 },
    { user_id: 4, kind: 'aura', boosts: 1 },
  ];
  for (const [contribution, used, available] of [
    [0, 1, 2],
    [0, 2, 1],
    [0, 3, 0],
    [2 ** 53 - 11, 0, 1],
    [2 ** 53 - 10, 0, 0],
    [Number.MAX_SAFE_INTEGER, 0, 0],
    [NaN, 0, 0],
    [-1, 0, 0],
    [Infinity, 0, 0],
  ]) {
    const report = advisor.deriveWishAdvisor({
      ...base,
      member: { contribution },
      wish: { day, published: true, boost_used: used, wishes },
    });
    expect(report.boost).toMatchObject({
      available,
      remaining: 3 - used,
      affordable: available > 0,
    });
    expect(report.actions.map((a) => a.userId)).toEqual(
      [3, 4].slice(0, available),
    );
    expect(report.allies.some((a) => a.canBoost)).toBe(available > 0);
  }
});

test('按 Go int64 库存余量分别截取点香和祈愿礼，满仓不催领', () => {
  const res = {
    stone: '9223372036854775800',
    herb: Number.MAX_SAFE_INTEGER,
    rep: 2 ** 63,
  };
  const report = advisor.deriveWishAdvisor({
    ...base,
    res,
    wish: { day, claimable: true, mine: { kind: 'stone', boosts: 2 } },
  });
  expect(report.boost.reward).toEqual({ stone: 7, rep: 0 });
  expect(report.personal.reward).toEqual({ stone: 7 });
  expect(report.personal.claimable).toBe(true);
  expect(report.advice).toContain('stockFull');
  expect(report.actions).toEqual([]);
  expect(report.options.find((o) => o.kind === 'herb').rewardAmount).toBe(60);
  expect(report.options.find((o) => o.kind === 'stone').rewardPerBoost).toBe(
    3.5,
  );
  expect(JSON.stringify(report)).toContain('9223372036854775800');
  const full = advisor.deriveWishAdvisor({
    ...base,
    res: { stone: 2 ** 63, herb: 2 ** 63, rep: 2 ** 63 },
  });
  expect(full.recommendedKind).toBeNull();
  expect(full.actions).toEqual([]);
});

test('精简操作响应沿用盟友名，排除本人、离盟、重复、已点香和非法目标', () => {
  const wishes = [
    { user_id: 1, kind: 'herb' },
    { user_id: 2, kind: 'aura', boosts: 1 },
    { user_id: 2, kind: 'herb' },
    { user_id: 3, kind: 'stone' },
    { user_id: 4, kind: 'stone', boosted: true, boosts: 1 },
    { user_id: 5, kind: 'stone', boosts: -1 },
    { user_id: 6, kind: 'stone', boosts: Infinity },
    { user_id: 7, kind: 'stone', boosted: 1 },
    null,
  ];
  const report = advisor.deriveWishAdvisor({
    members: [1, 2, 4, 5, 6, 7].map((user_id) => ({ user_id })),
    names: { 2: '云岫' },
    wish: { day, wishes, mine: { user_id: 1, kind: 'herb' } },
  });
  expect(report.allies.map((a) => [a.userId, a.name, a.canBoost])).toEqual([
    [2, '云岫', true],
    [4, '', false],
  ]);
  expect(report.boost.remaining).toBe(2);
  expect(report.personal.boosts).toBe(0);
  const full = advisor.deriveWishAdvisor({
    ...base,
    wish: {
      day,
      wishes: Array.from({ length: 64 }, (_, i) => ({
        user_id: i + 2,
        kind: 'stone',
      })),
    },
  });
  expect(full.status).toBe('full');
  expect(full.actions.every((a) => a.type === 'boost')).toBe(true);
});

test('异常数值不隐式转换对象、伪造目标、泄漏非有限数或负零', () => {
  const hostile = {
    valueOf() {
      throw Error('不应强制转换');
    },
  };
  for (const bad of [
    -1,
    Infinity,
    -Infinity,
    NaN,
    1.5,
    hostile,
    Number.MAX_VALUE,
    true,
    Symbol('id'),
  ]) {
    const report = advisor.deriveWishAdvisor({
      ...base,
      res: { stone: bad, herb: -0, rep: bad },
      wish: { day, wishes: [{ user_id: bad, kind: 'herb' }], boost_used: -0 },
    });
    expect(report.allies).toEqual([]);
    const invalid = [];
    JSON.stringify(report, (key, value) => {
      if (
        typeof value === 'number' &&
        (!Number.isFinite(value) || Object.is(value, -0))
      )
        invalid.push(key);
      return value;
    });
    expect(invalid).toEqual([]);
    expect(
      advisor.deriveWishAdvisor({ ...base, wish: { day, boost_used: bad } })
        .actions,
    ).toEqual([]);
  }
});

test('仅日期或精简进度变化时及时重绘，过期快照隐藏回报和助力列表', () => {
  const tree = create(page(base));
  const toggle = tree.root.findByProps({
    'data-testid': 'wish-advisor-toggle',
  });
  try {
    act(() => toggle.props.onClick());
    const content = () => JSON.stringify(tree.toJSON());
    expect(content()).toContain('今天可以发布祈愿');
    act(() => tree.update(page({ ...base, utcDay: '2027-01-05' })));
    expect(content()).toContain('祈愿日期已变化');
    expect(content()).not.toContain('不消耗资源');
    act(() =>
      tree.update(page({ ...base.wish, res: base.res, published: true })),
    );
    expect(content()).toContain('今天已经记录过祈愿');
    act(() =>
      tree.update(page({ ...base.wish, res: base.res, claimed: true })),
    );
    expect(content()).toContain('祈愿礼已领取');
  } finally {
    act(() => tree.unmount());
  }
});
