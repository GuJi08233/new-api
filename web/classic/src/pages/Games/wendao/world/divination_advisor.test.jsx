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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import DailyDivinationCard from './DivinationCard';
import DivinationAdvisorPanel from './DivinationAdvisorPanel';
import * as advisor from './divination_advisor';

const utcDay = '2024-02-29';
const i18n = i18next.createInstance();
const lot = Object.freeze({
  day: utcDay,
  lot: 1,
  blessing: 'travel',
  bonus: 10,
  can_draw: false,
  can_reroll: true,
  rerolled: 0,
  reroll_cost: 120,
});
const draw = Object.freeze({
  day: utcDay,
  lot: 0,
  blessing: '',
  bonus: 0,
  can_draw: true,
  can_reroll: false,
  reroll_cost: 60,
  rerolled: 0,
});
let tree;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

function report(divination, stone = 120) {
  return advisor.deriveDivinationAdvisor({ divination, utcDay, stone });
}

function render(child) {
  const page = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

function toggle() {
  return tree.root.findByProps({ 'data-testid': 'divination-advisor-toggle' });
}

function text() {
  return JSON.stringify(tree.toJSON());
}

for (const [blessing, bonuses, action, risk] of [
  ['cultivate', [10, 18, 28], '闭关或打坐', '求签前的修为'],
  ['travel', [10, 18, 28], '换日前出发', '已出发的行程'],
  ['forge', [10, 18, 28], '逐件四舍五入', '锻造品质'],
  ['alchemy', [2, 4, 6], '按收丹时计算', '不保证升品'],
]) {
  test(blessing + ' 三档卦象、保底收益与宜忌按 Go 的结算时点和单位展示', () => {
    for (const [index, bonus] of bonuses.entries()) {
      const divination = { ...lot, lot: index + 1, blessing, bonus };
      const result = report(divination);
      expect(result).toMatchObject({
        state: 'active',
        reset: '2024-03-01',
        blessing,
        bonus,
        lot: index + 1,
        reroll: index === 2 ? 'max' : 'ready',
      });
      expect(result.minimumBonus).toBe(bonuses[index + 1]);
      render(
        <DivinationAdvisorPanel
          divination={divination}
          utcDay={utcDay}
          stone={120}
        />,
      );
      if (!index) act(() => toggle().props.onClick());
      const content = text();
      expect(content).toContain('2024-03-01 00:00 UTC');
      expect(content).toContain(action);
      expect(content).toContain(risk);
      expect(content).toContain('+' + bonus);
      if (blessing === 'alchemy') expect(content).not.toContain('%');
      if (index < 2) {
        expect(content).toContain(
          '至少升至 +' +
            bonuses[index + 1] +
            (blessing === 'alchemy' ? ' 分' : '%'),
        );
      } else {
        expect(content).toContain('已是上上签');
        expect(content).not.toContain('焚香消耗');
      }
    }
  });
}

test('精简签面可按卦种和签等还原确定加成，不臆测改运资格、报价或签礼', () => {
  expect(report({ day: utcDay, lot: 2, blessing: 'alchemy' })).toEqual({
    state: 'active',
    reset: '2024-03-01',
    lot: 2,
    blessing: 'alchemy',
    bonus: 4,
    reroll: 'unavailable',
  });
  expect(report({ day: utcDay, lot: 0, can_draw: true })).toEqual({
    state: 'draw',
    reset: '2024-03-01',
    gift: null,
  });
  expect(report({ ...lot, can_reroll: false }).reroll).toBe('unavailable');
  expect(report({ ...lot, lot: 2, bonus: 18, rerolled: 1 }).reroll).toBe(
    'used',
  );
  expect(report({ ...lot, lot: 3, bonus: 28, rerolled: 1 }).reroll).toBe('max');
});

test('保留库存上限截断的实际签礼，拒绝不完整、负数、超境界或被污染的礼物', () => {
  const gift = Object.freeze({ stone: 0, herb: 1, essence: 1, lng: 'en' });
  const result = report({ ...draw, gift });
  expect(result.gift).toEqual({ stone: 0, herb: 1, essence: 1 });
  expect(result).not.toHaveProperty('bonus');
  expect(result).not.toHaveProperty('reroll');
  for (const invalid of [
    [],
    { stone: 30 },
    { ...gift, stone: -1 },
    { ...gift, herb: NaN },
    { ...gift, stone: 31 },
    { ...gift, herb: 13 },
    { ...gift, essence: 3 },
    { ...gift, essence: Infinity },
    { ...gift, stone: '30' },
  ]) {
    expect(report({ ...draw, gift: invalid }).gift).toBeNull();
  }
  const full = { stone: 210, herb: 84, essence: 14 };
  expect(report({ ...draw, reroll_cost: 420, gift: full }).gift).toEqual(full);
  for (const reroll_cost of [undefined, null, -60, 0, NaN, Infinity, 480]) {
    expect(report({ ...draw, reroll_cost, gift: full }).gift).toBeNull();
  }
  expect(report({ ...draw, gift: Object.create(gift) }).gift).toBeNull();
  expect(report(Object.create(lot))).toEqual({ state: 'missing' });
  expect(
    report(
      Object.assign(Object.create({ can_reroll: true }), {
        day: utcDay,
        lot: 1,
        blessing: 'travel',
        reroll_cost: 60,
      }),
    ).reroll,
  ).toBe('unavailable');
});

test('境界变化后旧报价不能解锁改运或放大签礼，仍可免费求签', () => {
  const gift = { stone: 60, herb: 24, essence: 4 };
  const current = readOnce({ ...draw, reroll_cost: 120, gift });
  const page = (divination, realm) => (
    <DailyDivinationCard
      divination={divination}
      realm={realm}
      utcDay={utcDay}
      stone={120}
      onAction={mock()}
    />
  );
  render(page(current, 1));
  act(() => toggle().props.onClick());
  expect(text()).toContain('灵石 +60');
  render(page(current, 0));
  expect(text()).not.toContain('灵石 +60');
  expect(text()).toContain('签礼预览不完整');
  expect(
    tree.root
      .findByProps({ className: 'wd-divination-content' })
      .findByType('button').props.disabled,
  ).toBe(false);
  render(page(lot, 2));
  expect(text()).toContain('今日出发的游历收益 +10%');
  expect(text()).not.toMatch(/焚香消耗|至少升至|灵石足够/);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  render(page({ ...lot, reroll_cost: 180 }, 2));
  expect(text()).toContain('还差 60 灵石');
});

test('不接受不可能的签面、类型转换或错误加成，异常快照只给出刷新提示', () => {
  for (const invalid of [null, undefined, [], {}, 'travel', 10]) {
    expect(advisor.deriveDivinationAdvisor(invalid)).toEqual({
      state: 'missing',
    });
  }
  for (const invalid of [
    { lot: null },
    { lot: 4 },
    { lot: 0 },
    { lot: -1 },
    { lot: '1' },
    { lot: 1.5 },
    { lot: NaN },
    { blessing: '__proto__' },
    { blessing: 'constructor' },
    { blessing: null },
    { blessing: {} },
    { blessing: 'alchemy' },
    { bonus: -1 },
    { bonus: NaN },
    { bonus: Infinity },
    { bonus: 0 },
    { bonus: '10' },
    { bonus: null },
    { bonus: 18 },
    { bonus: 10.01 },
    { can_draw: true },
    { can_draw: 0 },
    { rerolled: 1 },
    { rerolled: 2 },
    { rerolled: true },
  ])
    expect(report({ ...lot, ...invalid })).toEqual({ state: 'missing' });
  for (const invalid of [
    { can_draw: false },
    { can_draw: 1 },
    { can_reroll: true },
    { bonus: 1 },
    { blessing: 'forge' },
    { rerolled: 1 },
  ])
    expect(report({ ...draw, ...invalid })).toEqual({ state: 'missing' });
});

test('校验 UTC 公历日期及闰日，跨年失效、未来签和旧签均不返回加成或花费', () => {
  for (const day of [
    null,
    undefined,
    0,
    NaN,
    '2023-02-29',
    '2024-02-30',
    '2024-13-01',
    '2024-2-29',
    '2024-02-29T00:00:00Z',
    '2024-02-29 ',
    '2024-00-00',
  ]) {
    expect(report({ ...lot, day })).toEqual({ state: 'missing' });
    expect(
      advisor.deriveDivinationAdvisor({ divination: lot, utcDay: day }),
    ).toEqual({ state: 'missing' });
  }
  for (const current of [draw, lot]) {
    expect(report({ ...current, day: '2024-02-28' })).toEqual({
      state: 'expired',
    });
    expect(report({ ...current, day: '2024-03-01' })).toEqual({
      state: 'future',
    });
  }
  const divination = { ...lot, day: '2024-12-31' };
  expect(
    advisor.deriveDivinationAdvisor({ divination, utcDay: divination.day })
      .reset,
  ).toBe('2025-01-01');
  expect(
    advisor.deriveDivinationAdvisor({ divination, utcDay: '2025-01-01' }),
  ).toEqual({ state: 'expired' });
});

test('改运只使用有效报价，区分灵石不足、刚好足够、缺失和非有限库存', () => {
  for (const cost of [
    null,
    undefined,
    0,
    -60,
    90,
    60.5,
    480,
    '60',
    Infinity,
    NaN,
  ]) {
    const result = report({ ...lot, reroll_cost: cost });
    expect(result.reroll).toBe('unavailable');
    expect(result).not.toHaveProperty('cost');
    expect(result).not.toHaveProperty('gap');
  }
  for (const stone of [
    undefined,
    null,
    NaN,
    Infinity,
    -1,
    60.5,
    '120',
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(
      advisor.deriveDivinationAdvisor({ divination: lot, utcDay, stone }),
    ).toMatchObject({
      reroll: 'unknown',
      gap: null,
      cost: 120,
    });
  }
  expect(report(lot, 0)).toMatchObject({ reroll: 'short', gap: 120 });
  expect(report(lot, 119)).toMatchObject({ reroll: 'short', gap: 1 });
  expect(report(lot, 120)).toMatchObject({ reroll: 'ready', gap: 0 });
  expect(report({ ...lot, reroll_cost: 420 }, 421)).toMatchObject({
    reroll: 'ready',
    gap: 0,
  });
});

function readOnce(fields) {
  const snapshot = {};
  const seen = new Set();
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(snapshot, name, {
      get() {
        if (seen.has(name)) throw new Error('second read of ' + name);
        seen.add(name);
        return value;
      },
    });
  }
  return snapshot;
}

test('快照、卦象及签礼字段各读一次，首读抛错或代理失效时安全降级', () => {
  const gift = { stone: 30, herb: 12, essence: 2 };
  const divination = readOnce({ ...draw, gift: readOnce(gift) });
  expect(
    advisor.deriveDivinationAdvisor(readOnce({ divination, utcDay, stone: 0 }))
      .gift,
  ).toEqual(gift);
  expect(report(readOnce(lot))).toMatchObject({
    blessing: 'travel',
    minimumBonus: 18,
  });
  const broken = {
    get day() {
      throw new Error('unavailable');
    },
  };
  const dead = Proxy.revocable({}, {});
  dead.revoke();
  for (const invalid of [broken, dead.proxy]) {
    expect(report(invalid)).toEqual({ state: 'missing' });
  }
  expect(
    advisor.deriveDivinationAdvisor({
      get divination() {
        throw new Error('bad view');
      },
    }),
  ).toEqual({ state: 'missing' });
  expect(
    report({
      ...draw,
      gift: {
        get stone() {
          throw new Error('bad gift');
        },
      },
    }),
  ).toEqual({ state: 'missing' });
});

test('余额 getter 抛错时保留有效卦象，不能捏造差额，免费求签不读取余额', () => {
  const read = mock(() => {
    throw new Error('no balance');
  });
  const snapshot = {
    utcDay,
    divination: draw,
    get stone() {
      return read();
    },
  };
  expect(advisor.deriveDivinationAdvisor(snapshot).state).toBe('draw');
  expect(read).not.toHaveBeenCalled();
  snapshot.divination = lot;
  expect(advisor.deriveDivinationAdvisor(snapshot)).toMatchObject({
    state: 'active',
    bonus: 10,
    reroll: 'unknown',
    gap: null,
  });
  expect(read).toHaveBeenCalledTimes(1);
});

test('损坏的换日时间不能授权消费，摘要灵潮换日立刻作废旧签', () => {
  const snapshotSec = Date.parse(utcDay) / 1000 + 3600;
  const page = (daily, tideDay = utcDay) => (
    <DailyDivinationCard
      divination={lot}
      daily={daily}
      tideDay={tideDay}
      snapshotSec={snapshotSec}
      utcDay={utcDay}
      stone={120}
      onAction={mock()}
    />
  );
  for (const reset_at of [
    0,
    -1,
    Infinity,
    NaN,
    snapshotSec,
    snapshotSec + 172800,
    '123',
  ]) {
    render(page({ day: utcDay, reset_at }));
    if (!toggle().props['aria-expanded']) act(() => toggle().props.onClick());
    expect(text()).toContain('无法核实今日卦象');
    expect(text()).not.toMatch(/10%|焚香|灵石足够/);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
  }
  render(page(readOnce({ day: utcDay, reset_at: snapshotSec + 15 * 3600 })));
  expect(text()).toContain('2024-02-29 16:00 UTC');
  expect(text()).toContain('灵石足够');
  render(
    page({ day: utcDay, reset_at: snapshotSec + 15 * 3600 }, '2024-03-01'),
  );
  expect(text()).toContain('此卦已过期');
  expect(text()).not.toMatch(/10%|焚香|灵石足够/);
});

test('折叠不读卦，展开后父级秒跳不重绘、不重复派生；收起后停止更新', () => {
  const derive = spyOn(advisor, 'deriveDivinationAdvisor');
  const paint = spyOn(DivinationAdvisorPanel, 'type');
  const day = mock(() => utcDay);
  const current = {
    ...lot,
    get day() {
      return day();
    },
  };
  const page = (time, stone = 120) => (
    <>
      <time>{time}</time>
      <DivinationAdvisorPanel
        divination={current}
        utcDay={utcDay}
        stone={stone}
      />
    </>
  );
  try {
    render(page(1));
    const button = toggle();
    expect(button.props['aria-expanded']).toBe(false);
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(true);
    render(page(2));
    expect(day).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => button.props.onClick());
    expect(toggle().props['aria-expanded']).toBe(true);
    expect(day).toHaveBeenCalledTimes(1);
    paint.mockClear();
    render(page(3));
    render(page(4));
    expect(tree.root.findByType('time').children).toEqual(['4']);
    expect(paint).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => toggle().props.onClick());
    render(page(5, 0));
    expect(derive).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('divination-advisor-report');
    act(() => toggle().props.onClick());
    expect(text()).toContain('还差 120 灵石');
    render(page(6));
    expect(text()).toContain('灵石足够');
    expect(day).toHaveBeenCalledTimes(1);
  } finally {
    derive.mockRestore();
    paint.mockRestore();
  }
});

test('卡片、操作和顾问共享只读签面，刷新前不复用过期的签礼或收益', () => {
  const onAction = mock();
  const gift = readOnce({ stone: 1, herb: 0, essence: 2 });
  const divination = readOnce({ ...draw, gift });
  const page = (day, current) => (
    <DailyDivinationCard
      divination={current}
      utcDay={day}
      stone={119}
      error='旧签操作失败'
      errorDay={utcDay}
      onAction={onAction}
    />
  );
  render(page(utcDay, divination));
  act(() => toggle().props.onClick());
  expect(text()).toContain('签等和卦种随机');
  expect(text()).toContain('旧签操作失败');
  expect(text()).toContain('灵石 +1 · 灵草 +0 · 器魂 +2');
  expect(onAction).not.toHaveBeenCalled();
  act(() =>
    tree.root
      .findByProps({ className: 'wd-divination-content' })
      .findByType('button')
      .props.onClick(),
  );
  expect(onAction).toHaveBeenCalledWith({
    action: 'divine_lot',
    expected_day: utcDay,
  });
  render(page('2024-03-01', divination));
  expect(text()).toContain('此卦已过期');
  expect(text()).not.toContain('签礼');
  expect(text()).not.toContain('旧签操作失败');
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  render(page('2024-03-01', { ...draw, day: '2024-03-01' }));
  expect(text()).not.toContain('旧签操作失败');
  expect(tree.root.findAllByType('button')).toHaveLength(2);
  render(page(utcDay, readOnce(lot)));
  expect(text()).toContain('还差 1 灵石');
  expect(text()).toContain('至少升至 +18%');
  render(page('2024-02-28', lot));
  expect(text()).toContain('签面日期晚于服务器记账日');
  expect(text()).not.toMatch(/10%|焚香|还差/);
  expect(onAction).toHaveBeenCalledTimes(1);
});
