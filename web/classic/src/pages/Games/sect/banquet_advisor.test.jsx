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
import BanquetAdvisorPanel from './BanquetAdvisorPanel';
import AllianceBanquetPanel from './AllianceBanquetPanel';
import { BANQUET_RULES, deriveBanquetAdvisor } from './banquet_advisor';
import * as banquetAdvisor from './banquet_advisor';

const i18n = i18next.createInstance();
const day = '2027-01-04';

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const tier = (target, reward, claimed = false) => ({
  target,
  reward,
  reached: false,
  claimed,
});

const snapshot = (changes = {}) => ({
  day,
  alliance: { level: 2 },
  resources: { stone: 0, herb: 0, ore: 0, rep: 0 },
  banquet: {
    day,
    count: 2,
    toasted: false,
    claimable: false,
    tiers: [
      tier(3, { stone: 60, herb: 15, rep: 6 }),
      tier(5, { stone: 100, herb: 25, rep: 10 }),
      tier(8, { stone: 160, herb: 40, rep: 16 }),
    ],
  },
  ...changes,
});

test('严格按 Go 规则计算仙盟等级茶礼、3/5/8 档祥瑞与全盟池', () => {
  const report = deriveBanquetAdvisor(snapshot());
  expect(report.tea).toEqual({ stone: 85, herb: 22, ore: 0, rep: 9 });
  expect(
    report.tiers.map(({ target, reward }) => ({ target, reward })),
  ).toEqual([
    { target: 3, reward: { stone: 60, herb: 15, ore: 0, rep: 6 } },
    { target: 5, reward: { stone: 100, herb: 25, ore: 0, rep: 10 } },
    { target: 8, reward: { stone: 160, herb: 40, ore: 0, rep: 16 } },
  ]);
  expect(report.personal.reward).toEqual({
    stone: 145,
    herb: 37,
    ore: 0,
    rep: 15,
  });
  expect(report.alliance.total).toEqual({
    stone: 320,
    herb: 80,
    ore: 0,
    rep: 32,
  });
  expect(report.resourceCost).toEqual({ stone: 0, herb: 0, ore: 0, rep: 0 });
  expect(report.canAfford).toBe(true);
  expect(report.limits.attend).toEqual({ used: 0, limit: 1, remaining: 1 });
});

test('已赴宴只可补领当前已达档，完成后建议邀请盟友推进下一档', () => {
  const report = deriveBanquetAdvisor(
    snapshot({
      banquet: {
        ...snapshot().banquet,
        count: 5,
        toasted: true,
        claimable: true,
        tiers: [
          tier(3, { stone: 60, herb: 15, rep: 6 }, true),
          tier(5, { stone: 100, herb: 25, rep: 10 }),
          tier(8, { stone: 160, herb: 40, rep: 16 }),
        ],
      },
    }),
  );
  expect(report.status).toBe('claimable');
  expect(report.claimable).toBe(true);
  expect(report.personal.reward).toEqual({
    stone: 100,
    herb: 25,
    ore: 0,
    rep: 10,
  });
  expect(report.advice).toEqual(['claim', 'invite']);

  const waiting = deriveBanquetAdvisor(
    snapshot({
      banquet: {
        ...snapshot().banquet,
        count: 5,
        toasted: true,
        claimable: false,
        tiers: [
          tier(3, { stone: 60, herb: 15, rep: 6 }, true),
          tier(5, { stone: 100, herb: 25, rep: 10 }, true),
          tier(8, { stone: 160, herb: 40, rep: 16 }),
        ],
      },
    }),
  );
  expect(waiting.status).toBe('waiting');
  expect(waiting.advice).toEqual(['invite']);
  expect(waiting.nextTier).toEqual({ target: 8, remaining: 3 });
});

test('首次举杯在入席后结算，32 席只限制展示，领完三档即可结束', () => {
  for (const [count, stone, herb, rep] of [
    [0, 80, 20, 8],
    [2, 140, 35, 14],
    [4, 240, 60, 24],
    [7, 400, 100, 40],
    [32, 400, 100, 40],
    [33, 400, 100, 40],
  ]) {
    const report = deriveBanquetAdvisor({ banquet: { day, count } });
    expect(report.status).toBe('ready');
    expect(report.personal.reward).toEqual({ stone, herb, rep, ore: 0 });
    expect(report.alliance.participants).toBe(count);
    expect(report.progress.seats).toBe(Math.min(count, 32));
  }
  for (const count of [8, 32, 33]) {
    const report = deriveBanquetAdvisor({
      banquet: { day, count, toasted: true, claimable: false },
    });
    expect(report.status).toBe('complete');
    expect(report.advice).toEqual(['done']);
    expect(report.personal.reward.stone).toBe(0);
    expect(report.tiers.every((entry) => entry.claimed)).toBe(true);
    expect(report.limits.attend).toEqual({ used: 1, limit: 1, remaining: 0 });
    expect(report.limits.host.supported).toBe(false);
  }
});

test('精简快照认服务端茶礼，超等级夹至五级，库存不影响零消耗的举杯', () => {
  const tea = { stone: 95, herb: 26, rep: 11 };
  const compact = deriveBanquetAdvisor({
    view: { day, banquet: { day, tea, count: 2 } },
    sect: { res: { stone: Number.MAX_SAFE_INTEGER } },
  });
  expect(compact.tea).toEqual({ ...tea, ore: 0 });
  expect(compact.personal.reward.stone).toBe(155);
  expect(compact.canAfford).toBe(true);
  expect(compact.personal.roi.stone).toBeNull();
  const high = deriveBanquetAdvisor(snapshot({ alliance: { level: 99 } }));
  expect(high.level).toBe(5);
  expect(high.tea).toEqual({ stone: 100, herb: 28, rep: 12, ore: 0 });
});

test('按人数和真实档位结算，损坏或乱序的档位不能虚构奖励或重复发奖', () => {
  const report = deriveBanquetAdvisor({
    banquet: {
      day,
      count: 5,
      toasted: true,
      claimable: true,
      tiers: [
        { target: 8, reached: true, reward: { stone: 999999 } },
        { target: 3, claimed: true },
        { target: 5, claimed: false, reward: { stone: -1, rep: Infinity } },
      ],
    },
  });
  expect(report.currentTier).toBe(5);
  expect(report.nextTier).toEqual({ target: 8, remaining: 3 });
  expect(report.alliance.unlocked).toEqual({
    stone: 160,
    herb: 40,
    rep: 16,
    ore: 0,
  });
  expect(report.personal.reward).toEqual({
    stone: 100,
    herb: 25,
    rep: 10,
    ore: 0,
  });
  const switched = deriveBanquetAdvisor({
    banquet: {
      day,
      count: 1,
      toasted: true,
      claimable: false,
      tiers: [3, 5, 8].map((target) => ({ target, claimed: true })),
    },
  });
  expect(switched.advice).toEqual(['done']);
  expect(switched.alliance.unlocked.stone).toBe(0);
});

test('精简补领只在可确定档位时展示金额，单次补领覆盖所有未领档', () => {
  const compact = { day, toasted: true, claimable: true, count: 8 };
  const partial = deriveBanquetAdvisor({ banquet: compact });
  expect(partial.advice).toEqual(['claim']);
  expect(partial.personal.known).toBe(false);
  expect(partial.personal.tea.stone).toBe(0);
  const one = deriveBanquetAdvisor({ banquet: { ...compact, count: 3 } });
  expect(one.personal.known).toBe(true);
  expect(one.personal.reward.stone).toBe(60);
  const full = deriveBanquetAdvisor({
    banquet: { ...compact, tiers: snapshot().banquet.tiers },
  });
  expect(full.personal.reward).toEqual({
    stone: 320,
    herb: 80,
    ore: 0,
    rep: 32,
  });
  expect(full.limits.attend.remaining).toBe(0);
  expect(full.tea.stone).toBe(80);
});

test('空宴、退盟、失效日期及过期覆盖层不应提示举杯或沿用旧奖励', () => {
  expect(deriveBanquetAdvisor({ alliance: { level: 3 } }).status).toBe(
    'unavailable',
  );
  expect(deriveBanquetAdvisor({ banquet: {} }).status).toBe('unavailable');
  expect(deriveBanquetAdvisor({ view: snapshot(), banquet: null }).status).toBe(
    'unavailable',
  );
  expect(deriveBanquetAdvisor(snapshot({ member: null })).status).toBe(
    'noAlliance',
  );
  for (const value of [
    snapshot({ gameDay: '2027-01-05' }),
    snapshot({ sect: { daily: { day: '2027-01-05' } } }),
    { gameDay: '2027-01-03', banquet: { day, count: 8, toasted: true } },
    snapshot({ day: '2027-02-29' }),
    snapshot({ banquet: { day: '2027-02-29', count: 8 } }),
  ]) {
    const report = deriveBanquetAdvisor(value);
    expect(report.current).toBe(false);
    expect(report.advice).toEqual(['refresh']);
    expect(report.limits.attend.remaining).toBe(0);
    expect(report.personal.reward.stone).toBe(0);
    expect(report.alliance.unlocked.stone).toBe(0);
  }
});

test('空快照、未入盟、跨日和损坏数值都安全降级，不产生非有限数', () => {
  const reports = [
    deriveBanquetAdvisor(),
    deriveBanquetAdvisor({ alliance: null }),
    deriveBanquetAdvisor(
      snapshot({
        day: '2027-01-05',
        banquet: { day, count: Number.POSITIVE_INFINITY, tiers: null },
      }),
    ),
    deriveBanquetAdvisor(
      snapshot({ banquet: { day, count: -3, toasted: 'yes', tiers: [null] } }),
    ),
    deriveBanquetAdvisor({
      resources: { stone: -0, herb: NaN, rep: -12, ore: Infinity },
      banquet: { day, count: -0, tiers: [{ reward: { stone: -0 } }] },
    }),
  ];
  for (const report of reports) {
    expect(report.advice.length).toBeGreaterThanOrEqual(1);
    const invalidNumbers = [];
    const values = [report];
    while (values.length) {
      const item = values.pop();
      if (typeof item === 'number') {
        if (!Number.isFinite(item) || Object.is(item, -0))
          invalidNumbers.push(item);
      } else if (item && typeof item === 'object') {
        values.push(...Object.values(item));
      }
    }
    expect(invalidNumbers).toEqual([]);
  }
  expect(reports[0].status).toBe('noAlliance');
  expect(reports[1].status).toBe('noAlliance');
  expect(reports[2].status).toBe('crossDay');
  expect(reports[3].count).toBe(0);
  expect(reports[3].advice).not.toContain('attend');
  expect(reports[4].resources).toEqual({ stone: 0, herb: 0, rep: 0, ore: 0 });
});

test('折叠时不派生，展开后静态宴席快照变化才更新报告', () => {
  const derive = spyOn(banquetAdvisor, 'deriveBanquetAdvisor');
  const panel = (value) => (
    <I18nextProvider i18n={i18n}>
      <BanquetAdvisorPanel snapshot={value} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel(snapshot()));
    });
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'banquet-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const ignored = { ...snapshot(), now: 123 };
    ignored.banquet.guests = [{ user_id: 1n, extra: ignored }];
    act(() => tree.update(panel(ignored)));
    expect(derive).toHaveBeenCalledTimes(1);
    act(() =>
      tree.update(
        panel(
          snapshot({
            banquet: { ...snapshot().banquet, count: 3 },
          }),
        ),
      ),
    );
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
  }
});

test('真实规则常数保持有限并限制席位进度的迭代范围', () => {
  expect(BANQUET_RULES.maxSeats).toBe(32);
  expect(BANQUET_RULES.dailyLimit).toBe(1);
  const report = deriveBanquetAdvisor(
    snapshot({
      banquet: { ...snapshot().banquet, count: Number.MAX_SAFE_INTEGER },
    }),
  );
  expect(report.progress.seats).toBe(32);
  expect(report.progress.pct).toBe(100);
  expect(report.tiers.every((entry) => entry.progress <= entry.target)).toBe(
    true,
  );
});

test('原灵宴可展示缺失数组的快照，跨日只提示刷新，保留手动刷新入口', () => {
  const value = snapshot({
    banquet: { day, count: 2, toasted: false, tiers: null },
  });
  const panel = (data) => (
    <I18nextProvider i18n={i18n}>
      <AllianceBanquetPanel
        banquet={data.banquet}
        advisorSnapshot={data}
        onRefresh={() => {}}
        onToast={() => {}}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel(value));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'banquet-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = () =>
      JSON.stringify(
        tree.root
          .findByProps({ 'data-testid': 'banquet-advisor-report' })
          .findAllByType('span')
          .map((node) => node.children),
      );
    expect(report()).toContain('灵石 +145');
    act(() => tree.update(panel({ ...value, gameDay: '2027-01-05' })));
    expect(report()).not.toContain('灵石');
    expect(
      tree.root.findByProps({ className: 'sc-banquet-action' }).props.disabled,
    ).toBe(true);
    expect(
      tree.root.findByProps({ 'aria-label': '刷新宴席' }).props.disabled,
    ).toBe(false);
    expect(JSON.stringify(tree.toJSON())).toContain('行动前先刷新仙盟页面');
  } finally {
    act(() => tree?.unmount());
  }
});
