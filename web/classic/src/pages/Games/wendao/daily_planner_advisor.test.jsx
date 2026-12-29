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
import { beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import ja from '../../../i18n/locales/ja.json';
import ru from '../../../i18n/locales/ru.json';
import vi from '../../../i18n/locales/vi.json';
import zh from '../../../i18n/locales/zh-CN.json';
import tw from '../../../i18n/locales/zh-TW.json';
import { WendaoClockContext, WendaoContext } from './context';
import DailyPlannerModal, { DailyPlannerCard } from './DailyPlannerModal';
import DailyPlannerAdvisorPanel from './DailyPlannerAdvisorPanel';
import {
  dailyPlannerSnapshot,
  deriveDailyPlannerAdvisor as advise,
} from './daily_planner_advisor';

const i18n = i18next.createInstance();
const resources = { 'zh-CN': zh, 'zh-TW': tw, en, fr, ja, ru, vi };
const prefix = 'games.wendao.dailyPlannerAdvisor.';
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources,
    fallbackLng: false,
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });
});

const day = '2026-12-29';
const week = '2026-W53';
const now = Date.parse(day + 'T15:30:00Z') / 1000;
const reset = now + 1800;
const weekEnd = Date.parse('2027-01-04T00:00:00Z') / 1000;
const claimed = { claimed: true, claimable: false, reward: { stone: 999 } };
const ready = { claimed: false, claimable: true, reward: { stone: 20 } };
const pending = { claimed: false, claimable: false, reward: { stone: 999 } };
const hero = {
  now,
  spirit_tree_dew: { day, claimed_today: true },
  fortune_tree: { day, remaining: 2, limit: 3 },
  gazette: { day, read_today: false, clock_skew: true },
  array_tuning: { day, solved: false, unlocked: false },
  divination: { day, lot: 0, can_draw: true },
  activity_chests: { day, tiers: [claimed, ready, pending] },
  tower: { week, ends: weekEnd - 8 * 3600, milestones: [pending] },
};
const sect = {
  founded: true,
  daily: { day, reset_at: reset },
  weekly_exam: {
    week,
    reset_at: weekEnd,
    tiers: [
      ready,
      { ...ready, reward: { stone: 12, rep: 3, essence: 4 } },
      claimed,
    ],
  },
};
const todos = [{ key: 'alliance_reward' }, { key: 'alliance_boss' }];

test('按过期、待领、日课和补充排序，分别计算日课和周课缺口且不计仙盟、锁定或未知项', () => {
  const input = { hero, sect, todos };
  const before = structuredClone(input);
  const report = advise(input);
  expect(report.daily).toEqual({ done: 1, total: 4, missing: 3, percent: 25 });
  expect(report.weekly).toEqual({ done: 0, total: 2, missing: 2, percent: 0 });
  expect(report.ready).toBe(3);
  expect(report.unknown).toBe(13);
  const { expiring, claimable, daily, optional } = report.order;
  expect(expiring.map((item) => item.key)).toEqual([
    'activity_chests',
    'divination',
  ]);
  expect(expiring[0]).toMatchObject({
    left: 1800,
    ready: 1,
    unclaimed: 2,
    rewards: [['stone', 20]],
  });
  expect(claimable.map((item) => item.key)).toEqual([
    'weekly_exam',
    'alliance_reward',
  ]);
  expect(claimable[0]).toMatchObject({
    ready: 2,
    unclaimed: 2,
    rewards: [
      ['stone', 32],
      ['rep', 3],
      ['essence', 4],
    ],
  });
  expect(daily).toEqual([
    {
      key: 'fortune_tree',
      period: 'daily',
      remaining: 2,
      left: 30600,
      claimable: false,
    },
  ]);
  expect(optional.map((item) => item.key)).toEqual(['alliance_boss', 'tower']);
  expect(JSON.stringify(report)).not.toContain('999');
  expect(input).toEqual(before);
});

test('只按已有服务器时间判定最后一小时，先到的期限优先，到期即移出', () => {
  const cutoff = Date.parse('2026-12-30') / 1000;
  const base = {
    now: cutoff - 3601,
    fortune_tree: { day, remaining: 1 },
    divination: { day, lot: 0, can_draw: true },
  };
  const daily = { day, reset_at: cutoff - 1800 };
  const at = (now) =>
    advise({
      hero: base,
      sect: { daily },
      world: { travel: { now } },
    });
  expect(at(cutoff - 3601).order.daily[0].key).toBe('fortune_tree');
  expect(
    at(cutoff - 3600).order.expiring.map(({ key, left }) => [key, left]),
  ).toEqual([
    ['divination', 1800],
    ['fortune_tree', 3600],
  ]);
  expect(at(cutoff - 1800).daily.total).toBe(1);
  expect(at(cutoff - 1).order.expiring[0].left).toBe(1);
  expect(at(cutoff).daily).toEqual({
    total: 0,
    done: 0,
    percent: null,
    missing: 0,
  });
});

test('服务器已跨周时仍按 UTC 周考和当地星渊分别核对，拒绝旧周和旧日快照', () => {
  const result = advise({
    hero: {
      now: weekEnd - 1800,
      tide: { day: '2027-01-04' },
      tower: {
        week: '2027-W01',
        ends: weekEnd + 7 * 86400 - 8 * 3600,
        milestones: [{ ...ready, exp: 25 }],
      },
      fortune_tree: { day: '2027-01-04', remaining: 1 },
    },
    sect: { weekly_exam: sect.weekly_exam },
  });
  expect(result.daily.total).toBe(0);
  expect(result.order.expiring[0]).toMatchObject({
    key: 'weekly_exam',
    left: 1800,
  });
  expect(result.order.claimable[0]).toMatchObject({
    key: 'tower',
    left: 7 * 86400 - 8 * 3600 + 1800,
    rewards: [
      ['stone', 20],
      ['exp', 25],
    ],
  });
  const stale = advise({
    hero: { now: weekEnd, tower: { ...hero.tower, ends: weekEnd + 86400 } },
    sect: { weekly_exam: sect.weekly_exam },
  });
  expect(stale.weekly.total).toBe(0);
  expect(stale.ready).toBe(0);
});

test('没有当地重置时刻不套用 UTC 零点，日期冲突或非法重置时不推荐', () => {
  const { divination } = hero;
  const local = { now, divination };
  expect(advise({ hero: local }).order.daily[0].left).toBeNull();
  for (const daily of [
    { day: '2026-12-30' },
    { day: '2026-02-30' },
    { day, reset_at: '123' },
    { day, reset_at: now + 2 * 86400 },
    { day, reset_at: now },
  ]) {
    expect(advise({ hero: local, sect: { daily } }).daily.total).toBe(0);
  }
});

test('拒绝与 UTC 日界、周界或当地周一零点不符的倒计时，保留独立日课', () => {
  const midnight = Date.parse('2026-12-30') / 1000;
  for (const reset_at of [now + 1, midnight + 1, weekEnd - 1, weekEnd + 1]) {
    const report = advise({
      hero: {
        now,
        spirit_tree_dew: hero.spirit_tree_dew,
        fortune_tree: { day, remaining: 1, reset_at },
        tower: { week, ends: reset_at, milestones: [ready] },
      },
      sect: { weekly_exam: { week, reset_at, tiers: [ready] } },
    });
    expect(report.daily).toMatchObject({ total: 1, done: 1 });
    expect(report.weekly.total).toBe(0);
    expect(report.ready).toBe(0);
    expect(Object.values(report.order).flat()).toEqual([]);
  }
});

test('日课、周课全部领完后不以累计数或已领取奖励虚增剩余收益', () => {
  const report = advise({
    hero: {
      now,
      beast_hunt: { day, remaining: 0, found: 1, total: 9 },
      activity_chests: { day, tiers: [claimed] },
      tower: { week, milestones: [claimed] },
    },
  });
  expect(report.daily).toEqual({ total: 2, done: 2, missing: 0, percent: 100 });
  expect(report.weekly).toEqual({
    total: 1,
    done: 1,
    missing: 0,
    percent: 100,
  });
  expect(report.ready).toBe(0);
  expect(Object.values(report.order).flat()).toEqual([]);
  expect(report.unknown).toBeGreaterThan(0);
});

test('缺失时间、伪造日期、非安全整数或扭曲的进度不产生可信结论', () => {
  for (const time of [
    null,
    0,
    -1,
    '20',
    now + 0.5,
    NaN,
    Infinity,
    253402300800,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(advise({ hero: { ...hero, now: time } })).toBeNull();
  }
  expect(advise()).toBeNull();
  expect(advise({ hero: Object.create(hero) })).toBeNull();
  for (const date of [
    '2026-2-09',
    '2026-02-29',
    '2026-02-30',
    '2026-13-01',
    day + 'T00:00:00Z',
    new String(day),
  ]) {
    expect(
      advise({ hero: { now, activity_chests: { day: date, tiers: [ready] } } })
        .ready,
    ).toBe(0);
  }
  for (const remaining of [
    -2,
    1.5,
    '1',
    4,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    const report = advise({
      hero: { now, fortune_tree: { day, remaining, limit: 3 } },
    });
    expect(report.daily.total).toBe(0);
  }
  const leapDay = '2028-02-29';
  expect(
    advise({
      hero: {
        now: Date.parse(leapDay) / 1000,
        gazette: { day: leapDay, read_today: false },
      },
    }).daily.missing,
  ).toBe(1);
});

test('拒绝原型字段、稀疏或别名数组、冲突的领取状态与伪造的待办', () => {
  const sparse = [ready, , pending];
  const inherited = Object.setPrototypeOf([, ready], { 0: claimed });
  const duplicate = [ready, ready];
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  for (const tiers of [
    sparse,
    inherited,
    duplicate,
    proxy,
    new Array(0xffffffff),
    [Object.create(ready)],
    [{ ...ready, claimed: true }],
    [{ ...ready, claimable: 1 }],
    [
      { ...ready, tier: 0 },
      { ...claimed, tier: 0 },
    ],
    [{ ...ready, tier: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...ready, pill_full: true }],
    [null],
    [],
    [ready, pending, claimed, { ...pending }],
  ]) {
    const report = advise({ hero: { now, activity_chests: { day, tiers } } });
    expect(report.daily.total).toBe(0);
    expect(report.ready).toBe(0);
  }
  const exam = { week, tiers: [{ ...ready, full: true }] };
  expect(advise({ hero: { now }, sect: { weekly_exam: exam } }).ready).toBe(0);
  const report = advise({
    hero: {
      now,
      gazette: Object.assign(Object.create({ clock_skew: false }), {
        day,
        read_today: false,
      }),
      beast_care: { day, remaining: 1, petted_ids: [, 1] },
    },
    todos: [todos[0], , todos[1]],
    groups: [{ items: [{ key: 'alliance_reward', claimable: true }] }],
  });
  expect(Object.values(report.order).flat()).toEqual([]);
});

test('冻结的无原型快照不读取全局原型上的字段或伪造待领进度', () => {
  const gazette = Object.freeze(
    Object.assign(Object.create(null), { day, read_today: false }),
  );
  const input = Object.freeze({
    hero: Object.freeze(Object.assign(Object.create(null), { now, gazette })),
    todos: Object.freeze([Object.freeze({ key: 'alliance_boss' })]),
  });
  const trap = mock(() => {
    throw Error('inherited planner field');
  });
  const fields = ['travel', 'gazette', 'read_today', 'claimable', 'progress'];
  const original = Object.getOwnPropertyDescriptors(Object.prototype);
  let report;
  try {
    for (const field of fields)
      Object.defineProperty(Object.prototype, field, {
        configurable: true,
        get: trap,
      });
    report = advise(input);
  } finally {
    for (const field of fields) {
      if (Object.hasOwn(original, field))
        Object.defineProperty(Object.prototype, field, original[field]);
      else delete Object.prototype[field];
    }
  }
  expect(trap).not.toHaveBeenCalled();
  expect(report.order.daily.map((row) => row.key)).toEqual(['gazette']);
  expect(report.order.optional.map((row) => row.key)).toEqual([
    'alliance_boss',
  ]);
  expect(report.order.claimable).toEqual([]);
});

test('收益逐资源安全求和，非法或不可读预览不伪造金额，未达到的档位不读奖励', () => {
  const unused = mock(() => {
    throw new Error('unearned');
  });
  const broken = mock(() => {
    throw new Error('unreadable');
  });
  for (const reward of [
    Object.create({ stone: 5 }),
    { stone: 1.5 },
    { stone: '17' },
    { stone: -1 },
    { stone: Number.MAX_SAFE_INTEGER },
    { stone: 1, ore: NaN },
    {
      get stone() {
        return broken();
      },
    },
  ]) {
    const tiers = [
      ready,
      { ...ready, reward },
      {
        ...pending,
        get reward() {
          return unused();
        },
      },
    ];
    const report = advise({ hero: { now, activity_chests: { day, tiers } } });
    expect(report.ready).toBe(2);
    expect(report.order.claimable[0].rewards).toBeNull();
  }
  expect(broken).toHaveBeenCalledTimes(1);
  expect(unused).not.toHaveBeenCalled();
});

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

function mount(shell, node = <DailyPlannerModal open />) {
  const subscribe = mock(() => () => {});
  const clock = { subscribe, getSnapshot: () => now };
  const screen = (value) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <WendaoContext.Provider value={value}>{node}</WendaoContext.Provider>
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  act(() => {
    tree = create(screen(shell));
  });
  const find = (id) => tree.root.findByProps({ 'data-testid': id });
  return {
    tree,
    subscribe,
    find,
    toggle: () =>
      act(() => find('daily-planner-advisor-toggle').props.onClick()),
    update: (value) => act(() => tree.update(screen(value))),
    close: () => act(() => tree.unmount()),
  };
}

test('卡片、清单与反复展开共用一次安全读取，抛错字段不会中断其他建议', () => {
  const fail = mock(() => {
    throw new Error('missing');
  });
  const getReady = mock(() => true);
  const getTier = mock(() => 0);
  const getFull = mock(() => false);
  const gain = mock(() => 10);
  const reward = {
    get stone() {
      return gain();
    },
  };
  const tiers = [
    {
      claimed: false,
      get tier() {
        return getTier();
      },
      get pill_full() {
        return getFull();
      },
      get claimable() {
        return getReady();
      },
      reward,
    },
    { ...ready, reward },
  ];
  const shell = {
    heroState: {
      hero: {
        now,
        get gazette() {
          return fail();
        },
        activity_chests: { day, tiers },
      },
    },
  };
  const ui = mount(shell, <DailyPlannerCard />);
  try {
    act(() => ui.find('daily-planner-card').props.onClick());
    expect(getTier).not.toHaveBeenCalled();
    expect(getFull).not.toHaveBeenCalled();
    expect(gain).not.toHaveBeenCalled();
    ui.toggle();
    ui.toggle();
    ui.toggle();
    expect(textOf(ui.find('daily-planner-advisor-report'))).toContain(
      '灵石 +20',
    );
    expect(fail).toHaveBeenCalledTimes(1);
    expect(getReady).toHaveBeenCalledTimes(1);
    expect(getTier).toHaveBeenCalledTimes(1);
    expect(getFull).toHaveBeenCalledTimes(1);
    expect(gain).toHaveBeenCalledTimes(1);
  } finally {
    ui.close();
  }
});

test('折叠按钮可访问且只读，筛选保持不变，同日快照更新，服务器换日后收起', () => {
  const shell = {
    heroState: { hero },
    sectState: { sect },
    agenda: { todos },
    go: mock(),
    patchState: mock(),
    syncSectState: mock(),
    act: mock(),
  };
  const onClose = mock();
  const ui = mount(shell, <DailyPlannerModal open onClose={onClose} />);
  const toggle = () => ui.find('daily-planner-advisor-toggle');
  const report = () => ui.find('daily-planner-advisor-report');
  try {
    const panel = ui.find('daily-planner-advisor-panel');
    const button = toggle();
    expect(panel.findAllByType('button')).toHaveLength(1);
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(
      panel.findByProps({ id: toggle().props['aria-controls'] }).props.hidden,
    ).toBe(true);
    ui.toggle();
    expect(toggle().props['aria-expanded']).toBe(true);
    expect(report().findAllByType('h3').map(textOf)).toEqual([
      i18n.t(prefix + 'expiring'),
      i18n.t(prefix + 'claimable'),
      i18n.t(prefix + 'daily'),
      i18n.t(prefix + 'optional'),
    ]);
    expect(textOf(report())).toContain('有 3 个宝箱可领');
    act(() => ui.find('daily-planner-filter-weekly').props.onClick());
    expect(textOf(report())).toContain('摇钱福树');
    const changed = { ...hero, activity_chests: { day, tiers: [claimed] } };
    ui.update({ ...shell, heroState: { hero: changed } });
    expect(textOf(report())).toContain('有 2 个宝箱可领');
    ui.update({
      heroState: { hero: { now: reset } },
      sectState: {
        sect: { daily: { day: '2026-12-30', reset_at: reset + 86400 } },
      },
    });
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(toggle() === button).toBe(true);
    expect(ui.find('daily-planner-filter-weekly').props['aria-pressed']).toBe(
      true,
    );
    ui.update(shell);
    expect(toggle().props['aria-expanded']).toBe(false);
    for (const fn of [
      shell.go,
      shell.patchState,
      shell.act,
      shell.syncSectState,
      onClose,
      ui.subscribe,
    ])
      expect(fn).not.toHaveBeenCalled();
  } finally {
    ui.close();
  }
});

test('缺时钟和空清单明确区分，不把缺数据提示成已经全部完成', () => {
  const ui = mount({});
  try {
    ui.toggle();
    const text = () => textOf(ui.find('daily-planner-advisor-report'));
    expect(text()).toContain(i18n.t(prefix + 'invalid'));
    expect(text()).toContain(i18n.t(prefix + 'readOnly'));
    ui.update({ heroState: { hero: { now } } });
    ui.toggle();
    expect(text()).toContain(i18n.t(prefix + 'empty'));
    expect(text()).toContain(i18n.t(prefix + 'unknown', { n: 20 }));
    expect(text()).not.toContain('100%');
  } finally {
    ui.close();
  }
});

test('七语键位于保护区之后，插值和字形一致，展开内容随语言更新', async () => {
  const planner = dailyPlannerSnapshot({ hero, sect, todos });
  const ui = mount({}, <DailyPlannerAdvisorPanel planner={planner} />);
  const keys = Object.keys(zh.translation).filter((key) =>
    key.startsWith(prefix),
  );
  expect(keys).toHaveLength(16);
  try {
    ui.toggle();
    for (const [lang, { translation }] of Object.entries(resources)) {
      const all = Object.keys(translation);
      expect(all.indexOf(keys[0])).toBeGreaterThan(all.indexOf('黄忠'));
      expect(all.filter((key) => key.startsWith(prefix))).toEqual(keys);
      for (const key of keys) {
        const value = translation[key];
        const vars = (s) => (s.match(/{{\w+}}/g) ?? []).sort();
        expect(vars(value), key).toEqual(vars(zh.translation[key]));
        expect(value.trim()).not.toBe('');
        if (lang === 'ja')
          expect(value).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        else if (lang === 'zh-TW')
          expect(value).not.toMatch(
            /[规与项时内奖余顾问领顺计数进还过确仅务币间显会变]/,
          );
        else if (lang !== 'zh-CN') expect(value).not.toMatch(/\p{Script=Han}/u);
      }
      await act(async () => {
        await i18n.changeLanguage(lang);
      });
      const text = textOf(ui.find('daily-planner-advisor-panel'));
      expect(text).toContain(translation[prefix + 'title']);
      expect(text).toContain(translation[prefix + 'readOnly']);
      expect(text).toContain(
        translation['wendao.dailyPlanner.item.activity_chests'],
      );
      expect(text).not.toMatch(
        /games\.wendao|wendao\.dailyPlanner|[{}]|NaN|Infinity|undefined/,
      );
    }
  } finally {
    ui.close();
    await i18n.changeLanguage('zh-CN');
  }
});

test('折叠时不读日期，非法日期不能被当作状态更新函数执行', () => {
  const invalidDay = mock(() => 'unexpected');
  const read = mock(() => invalidDay);
  const input = Object.defineProperty({}, 'dayKey', { get: read });
  function Panel() {
    return DailyPlannerAdvisorPanel.type(input);
  }
  const ui = mount({}, <Panel />);
  try {
    expect(read).not.toHaveBeenCalled();
    ui.toggle();
    expect(invalidDay).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
  } finally {
    ui.close();
  }
});

test('未知日期不视为已展开，顶层清单抛错时只在主动展开后降级', () => {
  const read = mock(() => {
    throw Error('bad planner');
  });
  function Panel() {
    return DailyPlannerAdvisorPanel.type({
      dayKey: null,
      get planner() {
        return read();
      },
    });
  }
  const ui = mount({}, <Panel />);
  try {
    expect(read).not.toHaveBeenCalled();
    expect(ui.find('daily-planner-advisor-toggle').props['aria-expanded']).toBe(
      false,
    );
    ui.toggle();
    expect(textOf(ui.find('daily-planner-advisor-report'))).toContain(
      i18n.t(prefix + 'invalid'),
    );
  } finally {
    ui.close();
  }
});
