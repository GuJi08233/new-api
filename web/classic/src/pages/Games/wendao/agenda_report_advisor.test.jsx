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
import { beforeAll, expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import ja from '../../../i18n/locales/ja.json';
import ru from '../../../i18n/locales/ru.json';
import vi from '../../../i18n/locales/vi.json';
import zh from '../../../i18n/locales/zh-CN.json';
import tw from '../../../i18n/locales/zh-TW.json';
import { ReturnReport } from './AgendaReport';
import AgendaReportAdvisorPanel from './AgendaReportAdvisorPanel';
import {
  deriveAgendaReportAdvisor as advise,
  returnReportSnapshot,
} from './agenda_report_advisor';

const i18n = i18next.createInstance();
const resources = { 'zh-CN': zh, 'zh-TW': tw, en, fr, ja, ru, vi };
const prefix = 'games.wendao.agendaReportAdvisor.';
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources,
    fallbackLng: false,
    nsSeparator: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  });
});

const base = Object.freeze({ since: 1000, at: 65800, cap_seconds: 43200 });
const sect = Object.freeze({
  seconds: 3600,
  res: Object.freeze({ stone: 42, herb: 8, ore: 1 }),
  capped: false,
});
const travel = Object.freeze({
  region: 5,
  elapsed: 7200,
  cap_seconds: 14400,
  res: Object.freeze({ stone: 60, herb: 16, ore: 12 }),
  exp: 7.5,
  essence: 3,
  capped: false,
});

test('按独立计时计算进度，同种资源按实际时均产量比较，保留并列、修为小数和待领器魂', () => {
  const report = Object.freeze({
    ...base,
    sect,
    travel,
    get todos() {
      throw new Error('unrelated');
    },
  });
  const { items, partial } = advise(report);
  expect(partial).toBe(false);
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({
    kind: 'sect',
    completion: 1 / 12,
    rates: [
      { name: 'stone', hourly: 42, highest: true },
      { name: 'herb', hourly: 8, highest: true },
      { name: 'ore', hourly: 1, highest: false },
    ],
  });
  expect(items[1]).toMatchObject({
    kind: 'travel',
    completion: 0.5,
    rates: [
      { name: 'exp', hourly: 3.75, highest: true },
      { name: 'stone', hourly: 30, highest: false },
      { name: 'herb', hourly: 8, highest: true },
      { name: 'ore', hourly: 6, highest: true },
      { name: 'essence', hourly: 1.5, highest: true },
    ],
  });
});

test('灵脉省略地域表示青岚山，闭关、宗门的补算时长不由离线时间推断', () => {
  const cultivation = {
    kind: 'vein',
    seconds: 43200,
    exp: 126.75,
    capped: true,
  };
  const { items } = advise({ ...base, cultivation, sect });
  expect(items[0]).toMatchObject({
    kind: 'vein',
    region: 0,
    completion: 1,
    capped: true,
    rates: [{ name: 'exp', hourly: 10.5625, highest: true }],
  });
  expect(items[1].completion).toBe(1 / 12);
  expect(
    advise({ ...base, travel: { ...travel, cap_seconds: undefined } }).items[0]
      .completion,
  ).toBe(1 / 6);
});

test('宗门补算后重新计时，游历沿用整次行程，按较早到达的上限安排下次查看', () => {
  expect(advise({ ...base, sect, travel }).checkWithin).toBe(7200);
  expect(advise({ ...base, cap_seconds: 5400, sect, travel }).checkWithin).toBe(
    5400,
  );
  const full = { ...travel, elapsed: travel.cap_seconds, capped: true };
  expect(advise({ ...base, sect, travel: full }).checkWithin).toBeNull();
  expect(
    advise({ ...base, sect, travel: { ...travel, cap_seconds: 0 } })
      .checkWithin,
  ).toBeNull();
});

test('零时长可以显示零进度但不除零，零修为仅在确有闭关时提示瓶颈', () => {
  const cultivation = { kind: 'cave', seconds: 0, exp: 0, capped: false };
  const result = advise({
    ...base,
    cultivation,
    sect: { seconds: 0, res: { stone: 1 } },
  });
  for (const item of result.items) {
    expect(item).toMatchObject({ completion: 0, rates: [], stalled: false });
  }
  expect(
    advise({ ...base, cultivation: { ...cultivation, seconds: 3600 } }).items[0]
      .stalled,
  ).toBe(true);
});

test('损坏的上限与超时或矛盾的计时不参与比较，不用全局上限覆盖游历的显式零', () => {
  for (const invalid of [
    0,
    -1,
    '3600',
    1.1,
    NaN,
    Infinity,
    43201,
    null,
    Symbol(),
  ]) {
    const { items, partial } = advise({
      ...base,
      sect,
      travel: { ...travel, cap_seconds: invalid },
    });
    expect(partial).toBe(true);
    expect(items[0].rates[2].highest).toBe(true);
    expect(items[1]).toMatchObject({
      completion: null,
      rates: [],
      capped: false,
    });
    expect(
      advise({ ...base, cap_seconds: invalid, sect }).items[0].completion,
    ).toBeNull();
  }
  for (const bad of [
    { elapsed: -1 },
    { elapsed: 14401 },
    { elapsed: 14400 },
    { capped: true },
    { capped: 'false' },
  ]) {
    expect(
      advise({ ...base, travel: { ...travel, ...bad } }).items[0].completion,
    ).toBeNull();
  }
});

test('忽略继承字段和未知资源，不转换攻击者提供的值，也不读取游历理论时薪', () => {
  let reads = 0;
  const inherited = {
    get stone() {
      reads++;
      return 999;
    },
    rep: 100,
  };
  const res = Object.assign(Object.create(inherited), {
    herb: 12,
    ore: {
      valueOf() {
        reads++;
        return 1;
      },
    },
    constructor: 9,
  });
  Object.defineProperty(res, '__proto__', {
    get() {
      reads++;
      return 100;
    },
  });
  const report = Object.assign(Object.create({ sect }), {
    ...base,
    travel: {
      ...travel,
      res,
      essence: -3,
      exp: Infinity,
      get rate() {
        reads++;
        return { exp: 1e6 };
      },
    },
  });
  const { items, partial } = advise(report);
  expect(partial).toBe(true);
  expect(items).toHaveLength(1);
  expect(items[0].rates).toEqual([{ name: 'herb', hourly: 6, highest: true }]);
  expect(reads).toBe(0);
});

test('拒绝畸形来源、数组、撤销代理和非法地域，保留可独立核实的记录', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const value of [null, undefined, 1, 'x', Symbol(), [], revoked.proxy]) {
    expect(advise(value).items).toEqual([]);
    expect(
      advise({ ...base, sect, travel: value }).items.map((item) => item.kind),
    ).toEqual(['sect']);
  }
  const bad = new Proxy(
    {},
    {
      getOwnPropertyDescriptor() {
        throw new Error();
      },
    },
  );
  expect(advise(bad).items).toEqual([]);
  for (const value of ['__proto__', 'constructor', 6, -1, true, NaN]) {
    const result = advise({
      ...base,
      cultivation: { kind: value },
      travel: { ...travel, region: value },
    });
    expect(result).toMatchObject({ items: [], partial: true });
  }
});

test('外部快照不能绕过战报校验或注入零分母，合法快照的嵌套值不可篡改', () => {
  const report = Object.freeze({ ...base, sect });
  const snapshot = returnReportSnapshot(report);
  const expected = advise(report);
  const fake = { rows: [{ cap: 0, seconds: 1, gains: { stone: 9 } }] };
  let reads = 0;
  const hostile = {
    get rows() {
      reads++;
      throw new Error();
    },
  };
  for (const value of [fake, null, hostile, Object.create(fake)]) {
    expect(advise(report, value)).toEqual(expected);
  }
  expect(reads).toBe(0);
  expect(Reflect.set(snapshot.rows[0], 'cap', 0)).toBe(false);
  expect(Reflect.set(snapshot.rows[0].gains, 'stone', 777)).toBe(false);
  expect(Reflect.set(snapshot.rows, 0, fake.rows[0])).toBe(false);
  expect(Reflect.set(snapshot, 'rows', fake.rows)).toBe(false);
  expect(advise(undefined, snapshot)).toEqual(expected);
});

test('同一行不能兼作两项收益，冲突的闭关与游历不能同时归因，独立的宗门产出保留', () => {
  for (const duplicate of [
    travel,
    Object.freeze({ ...travel, seconds: 3600 }),
  ]) {
    const report = { ...base, sect: duplicate, travel: duplicate };
    expect(returnReportSnapshot(report).rows).toEqual([]);
    expect(advise(report)).toEqual({
      items: [],
      partial: true,
      checkWithin: null,
    });
  }
  const cultivation = { kind: 'cave', seconds: 3600, exp: 8 };
  const conflict = advise({ ...base, cultivation, sect, travel });
  expect(conflict.partial).toBe(true);
  expect(conflict.items).toEqual(advise({ ...base, sect }).items);
  expect(conflict.checkWithin).toBeNull();
});

test('宗门与游历没有声望产出，归墟海以外不计器魂，等值的独立材料仍可并列', () => {
  let reads = 0;
  const res = {
    stone: 42,
    get rep() {
      reads++;
      return 999;
    },
  };
  const { items } = advise({
    ...base,
    sect: { ...sect, res },
    travel: { ...travel, region: 0, res: { stone: 84, rep: 123 } },
  });
  expect(reads).toBe(0);
  expect(items[0].rates).toEqual([
    { name: 'stone', hourly: 42, highest: true },
  ]);
  expect(items[1].rates).toEqual([
    { name: 'exp', hourly: 3.75, highest: true },
    { name: 'stone', hourly: 42, highest: true },
  ]);
});

test('超安全整数的输入或折算时薪均不参与排名，时间损坏时不判断瓶颈', () => {
  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  const result = advise({
    ...base,
    sect: {
      seconds: 1,
      res: { stone: Number.MAX_SAFE_INTEGER, herb: unsafe, ore: -7 },
    },
    travel: { ...travel, exp: unsafe, essence: unsafe },
  });
  expect(result.partial).toBe(true);
  expect(result.items[0].rates).toEqual([]);
  expect(result.items[1].rates).toEqual([
    { name: 'stone', hourly: 30, highest: true },
    { name: 'herb', hourly: 8, highest: true },
    { name: 'ore', hourly: 6, highest: true },
  ]);
  const cultivation = { kind: 'vein', seconds: 43201, exp: 0 };
  expect(advise({ ...base, cultivation }).items[0]).toMatchObject({
    completion: null,
    stalled: false,
  });
});

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

function toggle(tree) {
  const button = tree.root.findByProps({
    'data-testid': 'agenda-report-advisor-toggle',
  });
  act(() => button.props.onClick());
}

test('折叠不触碰输入，同一快照重开复用结果，替换快照时更新且不残留收益', () => {
  let reads = 0;
  const report = {
    ...base,
    get sect() {
      reads++;
      return sect;
    },
  };
  const panel = (data) => (
    <I18nextProvider i18n={i18n}>
      <AgendaReportAdvisorPanel report={data} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(panel(report));
    });
    const button = tree.root.findByType('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(true);
    expect(reads).toBe(0);
    toggle(tree);
    expect(button.props['aria-expanded']).toBe(true);
    expect(textOf(tree.root)).toContain('★ 42');
    toggle(tree);
    toggle(tree);
    expect(reads).toBe(1);
    act(() => tree.update(panel(null)));
    expect(textOf(tree.root)).toContain(i18n.t(prefix + 'empty'));
    expect(textOf(tree.root)).not.toContain('★ 42');
    toggle(tree);
    act(() => tree.update(panel(report)));
    expect(reads).toBe(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('原战报与顾问共用一次安全读取，别名资源、抛错 getter 和重复展开不会重复取值或代为关闭', () => {
  const reads = { stone: 0, ore: 0, sect: 0, exp: 0, region: 0, close: 0 };
  const res = {
    get stone() {
      reads.stone++;
      return reads.stone === 1 ? 18 : 777;
    },
    get ore() {
      reads.ore++;
      throw new Error('missing ore');
    },
  };
  const report = {
    ...base,
    get sect() {
      reads.sect++;
      return { ...sect, res };
    },
    cultivation: {
      kind: 'vein',
      get region() {
        reads.region++;
        throw new Error();
      },
    },
    travel: {
      ...travel,
      res,
      get exp() {
        reads.exp++;
        return 10.5;
      },
    },
  };
  const page = () => (
    <I18nextProvider i18n={i18n}>
      <ReturnReport
        report={report}
        t={i18n.t.bind(i18n)}
        onClose={() => reads.close++}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    expect(textOf(tree.root)).toContain('灵石 +18');
    expect(textOf(tree.root)).toContain('器魂 +3');
    expect(textOf(tree.root)).not.toContain('青岚山');
    toggle(tree);
    act(() => tree.update(page()));
    toggle(tree);
    toggle(tree);
    expect(textOf(tree.root)).not.toMatch(
      /777|NaN|Infinity|undefined|\[object Object\]/,
    );
    expect(textOf(tree.root)).toContain('★ 18');
    expect(textOf(tree.root)).toContain('修为 +10.5');
    expect(textOf(tree.root)).toContain('修为★ 5.25');
    expect(reads).toEqual({
      stone: 1,
      ore: 1,
      sect: 1,
      exp: 1,
      region: 1,
      close: 0,
    });
    act(() =>
      tree.root.findByProps({ className: 'wd-back-close' }).props.onClick(),
    );
    expect(reads.close).toBe(1);
  } finally {
    act(() => tree?.unmount());
  }
});

test('同一战报重新挂载不重读 getter，原战报不显示负零、零时长收益或越界时长', () => {
  let reads = 0;
  const report = Object.freeze({
    ...base,
    get cultivation() {
      reads++;
      return { kind: 'cave', seconds: 86400, exp: -0 };
    },
    sect: { seconds: 0, res: { stone: 77 } },
  });
  for (const key of ['first', 'remount']) {
    let tree;
    try {
      act(() => {
        tree = create(
          <I18nextProvider i18n={i18n}>
            <ReturnReport key={key} report={report} t={i18n.t.bind(i18n)} />
          </I18nextProvider>,
        );
      });
      expect(textOf(tree.root)).not.toMatch(/\+-0|灵石 \+77|补算 1 天/);
      expect(textOf(tree.root)).toContain(i18n.t(prefix + 'partial'));
    } finally {
      act(() => tree?.unmount());
    }
  }
  expect(reads).toBe(1);
});

test('七语说明区分整次游历与已入账宗门产出，满额、剩余时长及修为停滞给出不同建议', async () => {
  const panel = (report) => (
    <I18nextProvider i18n={i18n}>
      <AgendaReportAdvisorPanel report={report} />
    </I18nextProvider>
  );
  for (const language of Object.keys(resources)) {
    await i18n.changeLanguage(language);
    let tree;
    try {
      act(() => {
        tree = create(
          panel({
            ...base,
            sect,
            travel: { ...travel, elapsed: 14400, capped: true },
          }),
        );
      });
      toggle(tree);
      const trip = tree.root.findByProps({ 'data-source': 'travel' });
      expect(textOf(trip)).toContain(
        i18n.t('{{region}}游历（累计待领取）', { region: i18n.t('归墟海') }),
      );
      expect(textOf(trip)).toContain(i18n.t(prefix + 'return'));
      expect(
        textOf(tree.root.findByProps({ 'data-source': 'sect' })),
      ).toContain(i18n.t('宗门产出（已入账）'));
      expect(textOf(tree.root)).not.toMatch(
        /games\.wendao|NaN|Infinity|undefined|[{}]/,
      );
      act(() => tree.update(panel({ ...base, sect, travel })));
      const time = i18n.t('{{hours}} 小时 {{minutes}} 分', {
        hours: 2,
        minutes: 0,
      });
      expect(textOf(tree.root)).toContain(i18n.t(prefix + 'trip', { time }));
      expect(textOf(tree.root)).toContain(
        i18n.t(prefix + 'together', { time }),
      );
      act(() =>
        tree.update(
          panel({
            ...base,
            cultivation: { kind: 'cave', exp: 0, seconds: 7200 },
            sect: { ...sect, seconds: 43200, capped: true },
          }),
        ),
      );
      expect(textOf(tree.root)).toContain(i18n.t(prefix + 'bottleneck'));
      expect(textOf(tree.root)).toContain(
        i18n.t(prefix + 'capped', {
          time: i18n.t('{{hours}} 小时 {{minutes}} 分', {
            hours: 12,
            minutes: 0,
          }),
        }),
      );
      expect(textOf(tree.root)).not.toMatch(
        /games\.wendao|NaN|Infinity|undefined|[{}]/,
      );
    } finally {
      act(() => tree?.unmount());
    }
  }
  await i18n.changeLanguage('zh-CN');
});
