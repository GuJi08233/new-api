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
import zhCN from '../../../i18n/locales/zh-CN.json';
import GardenAlmanacPanel from './GardenAlmanacPanel';
import GardenAlmanacAdvisorPanel from './GardenAlmanacAdvisorPanel';
import { deriveGardenAlmanacAdvisor as derive } from './garden_almanac_advisor';

const day = '2026-12-25';
const start = Date.parse(day) / 1000;
const midnight = start + 86400;
const at = midnight - 3600;
const first = { key: 'first', target: 1, claimed: true, claimable: false };
const familiar = {
  key: 'familiar',
  target: 10,
  claimed: false,
  claimable: true,
};
const master = { key: 'master', target: 30, claimed: false, claimable: true };

function snapshot() {
  return {
    day,
    snapshotAt: at,
    utcDayIndex: start / 86400,
    founded: true,
    field: { level: 8 },
    almanac: {
      day,
      term: { key: 'spring_rain', harvest_pct: 15 },
      entries: [
        { key: 'qingcao', count: 8, milestones: [first] },
        { key: 'xueshen', count: 0, milestones: [first] },
        { key: 'tieteng', count: 9, milestones: [first] },
        { key: 'zhuguo', count: 35, milestones: [master, first, familiar] },
        { key: 'lingzhi', count: 10, milestones: [familiar] },
        { key: 'lotus', count: 29, milestones: [first] },
      ],
    },
    plots: [
      { crop: 'qingcao', ripe: at, waters: 3, taken: 20 },
      { crop: 'tieteng', ripe: midnight - 1 },
      { crop: 'lotus', ripe: midnight },
      {},
      {},
      {},
    ],
    crops: [
      { key: 'lingzhi', field: 5, seconds: 28800 },
      { key: 'qingcao', field: 1, seconds: 3600 },
      { key: 'xueshen', field: 2, seconds: 7200 },
    ],
  };
}

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test('六种灵植按下一档缺口排序，超额收成不抵扣其他物种，输入和报告均不可变', () => {
  const input = freeze(structuredClone(snapshot()));
  const report = derive(input);
  expect(report).toMatchObject({
    collected: 5,
    reached: 9,
    total: 18,
    missing: 0,
    pending: 3,
  });
  expect(
    report.progress.map(({ key, next, gap }) => [key, next?.key, gap]),
  ).toEqual([
    ['xueshen', 'first', 1],
    ['tieteng', 'familiar', 1],
    ['lotus', 'master', 1],
    ['qingcao', 'familiar', 2],
    ['lingzhi', 'master', 20],
    ['zhuguo', undefined, 0],
  ]);
  expect(report.progress.at(-1).pending).toEqual(['familiar', 'master']);
  expect(report.progress[4].unknown).toEqual(['first']);
  expect(input).toEqual(snapshot());
  for (const value of [
    report,
    report.progress,
    ...report.progress,
    report.progress[0].next,
    report.progress[4].unknown,
    report.progress[5].pending,
    report.season,
    report.season.order,
    ...report.season.order,
  ])
    expect(Object.isFrozen(value)).toBe(true);
});

test('先计入在田作物，再跨物种分配空田，每块只算一茬，恰好 UTC 零点归下季', () => {
  const input = snapshot();
  const season = derive(input).season;
  expect(season).toEqual({
    today: 'spring_rain',
    tomorrow: 'summer_sun',
    order: [
      {
        key: 'tieteng',
        tier: 'familiar',
        ready: 0,
        today: 1,
        tomorrow: 0,
        sow: 0,
        gap: 0,
      },
      {
        key: 'lotus',
        tier: 'master',
        ready: 0,
        today: 0,
        tomorrow: 1,
        sow: 0,
        gap: 0,
      },
      {
        key: 'xueshen',
        tier: 'first',
        ready: 0,
        today: 0,
        tomorrow: 1,
        sow: 1,
        gap: 0,
      },
      {
        key: 'qingcao',
        tier: 'familiar',
        ready: 1,
        today: 1,
        tomorrow: 1,
        sow: 1,
        gap: 0,
      },
      {
        key: 'lingzhi',
        tier: 'master',
        ready: 0,
        today: 0,
        tomorrow: 1,
        sow: 1,
        gap: 19,
      },
    ],
  });
  input.crops[1].seconds = 3599;
  expect(derive(input).season.order[3]).toMatchObject({
    today: 2,
    tomorrow: 0,
  });
  input.plots = [{}];
  expect(derive(input).season.order.map((row) => row.key)).toEqual(['xueshen']);
  input.field = { level: 1 };
  expect(derive(input).season.order).toEqual([
    {
      key: 'qingcao',
      tier: 'familiar',
      ready: 0,
      today: 1,
      tomorrow: 0,
      sow: 1,
      gap: 1,
    },
  ]);
  input.crops[1].seconds = 3601;
  expect(derive(input).season.order).toEqual([]);
});

test('精简图鉴按档名、目标、次数和明确的双标记核实未领，冲突或缺项不猜测', () => {
  for (const milestones of [
    [first, { ...familiar, claimed: true }],
    [first, { ...familiar, claimed: undefined }],
    [first, { ...familiar, claimable: 'true' }],
    [first, { ...familiar, target: 1 }],
    [first, { ...familiar, claimable: false }],
    [first, familiar, familiar],
    [first, Object.create(familiar)],
    [first, , master],
  ]) {
    const report = derive({
      almanac: { herbs: [{ key: 'qingcao', count: 10, milestones }] },
    });
    expect(report.pending).toBe(0);
    expect(report.progress[0].unknown).toEqual(['familiar']);
  }
  const report = derive({
    almanac: {
      herbs: [
        { key: 'lotus', count: 9, milestones: [first, familiar] },
        { key: 'zhuguo', count: Number.MAX_SAFE_INTEGER, milestones: [master] },
      ],
    },
  });
  expect(report).toMatchObject({
    pending: 1,
    reached: 4,
    missing: 4,
    total: 6,
    season: null,
  });
  expect(report.progress[1].pending).toEqual(['master']);
  expect(report.progress[1].unknown).toEqual(['first', 'familiar']);
});

test('无效计数、原型值、重复物种与超界列表不会制造进度或读取越界槽位', () => {
  const crop = { key: 'qingcao', count: 1 };
  const broken = Proxy.revocable([], {});
  broken.revoke();
  const unexpected = mock(() => crop);
  const huge = new Array(1e6);
  Object.defineProperty(huge, 0, { get: unexpected });
  for (const entries of [
    huge,
    broken.proxy,
    [crop, crop],
    [Object.create(crop)],
    [{ key: '__proto__', count: 30 }],
    [{ key: 'constructor', count: 1 }],
    ...[NaN, Infinity, -1, 1.5, '0', null, 2 ** 53].map((count) => [
      { ...crop, count },
    ]),
  ])
    expect(derive({ almanac: { entries } })).toBeNull();
  const entries = [
    ,
    crop,
    {
      get key() {
        throw new Error('bad');
      },
    },
  ];
  Object.setPrototypeOf(
    entries,
    Object.defineProperty({}, 0, { get: unexpected }),
  );
  expect(derive({ almanac: { entries } }).progress).toHaveLength(1);
  expect(derive(Object.create(snapshot()))).toBeNull();
  expect(unexpected).not.toHaveBeenCalled();
});

test('共用档位和数组槽只读一次，不遍历快照、不读取库存、奖励或外部方法', () => {
  const unexpected = mock(() => {
    throw new Error('unexpected');
  });
  const claimable = mock(() => true);
  const milestone = Object.create(null);
  Object.assign(milestone, familiar);
  Object.defineProperty(milestone, 'claimable', { get: claimable });
  Object.defineProperty(milestone, 'reward', { get: unexpected });
  const readSlot = mock(() => milestone);
  const milestones = Object.defineProperty([first, null], 1, { get: readSlot });
  const input = snapshot();
  input.almanac.entries = ['qingcao', 'xueshen'].map((key) => ({
    key,
    count: 10,
    milestones,
  }));
  input.almanac.entries[Symbol.iterator] = unexpected;
  input.crops.map = unexpected;
  Object.defineProperty(input, 'res', { get: unexpected });
  Object.defineProperty(input.crops[1], 'seed', { get: unexpected });
  const report = derive(input);
  expect(report.pending).toBe(2);
  expect(report.season.order[0].sow).toBe(3);
  expect(claimable).toHaveBeenCalledTimes(1);
  expect(readSlot).toHaveBeenCalledTimes(1);
  expect(unexpected).not.toHaveBeenCalled();
});

test('过期、未结算或损坏的节气与田块只停用规划，保留累计进度和已核实的未领档位', () => {
  const input = snapshot();
  const unreadable = Proxy.revocable({}, {});
  unreadable.revoke();
  for (const changes of [
    { founded: false },
    { field: { level: 0 } },
    { day: '' },
    { utcDayIndex: input.utcDayIndex + 1 },
    { snapshotAt: midnight },
    { snapshotAt: undefined },
    { plots: new Array(8) },
    { plots: [unreadable.proxy] },
    { plots: [{ crop: 'lotus', ripe: NaN }] },
    {
      plots: [
        {
          get crop() {
            throw new Error('bad plot');
          },
        },
      ],
    },
    {
      almanac: {
        ...input.almanac,
        term: { key: 'spring_rain', harvest_pct: 10 },
      },
    },
    {
      almanac: {
        ...input.almanac,
        get term() {
          throw new Error('bad term');
        },
      },
    },
  ]) {
    expect(derive({ ...input, ...changes })).toMatchObject({
      pending: 3,
      reached: 9,
      season: null,
    });
  }
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    fallbackLng: false,
  });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(element, locale = i18n) {
  const page = <I18nextProvider i18n={locale}>{element}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
  return tree.root;
}
const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
const click = (button) => act(() => button.props.onClick());

test('折叠不读快照，唯一按钮关联标题与详情，重开复用报告且不调用外部回调', () => {
  const input = snapshot();
  const read = mock(() => input.almanac.entries);
  const action = mock(() => {});
  const root = render(
    <GardenAlmanacAdvisorPanel
      {...input}
      almanac={{
        ...input.almanac,
        get entries() {
          return read();
        },
      }}
      act={action}
      onClaim={action}
      onHarvest={action}
      onPlant={action}
      onChange={action}
    />,
  );
  const button = root.findByType('button');
  const section = root.findByType('section');
  const details = root.findByProps({ id: button.props['aria-controls'] });
  const title = button.findByProps({ id: section.props['aria-labelledby'] });
  expect(textOf(title)).toContain('灵植图鉴');
  expect(button.props.type).toBe('button');
  expect(button.props['aria-expanded']).toBe(false);
  expect(details.props.hidden).toBe(true);
  expect(details.children).toHaveLength(0);
  expect(read).not.toHaveBeenCalled();
  for (const icon of button.findAllByType('svg'))
    expect(icon.props['aria-hidden']).toBe(true);
  click(button);
  expect(details.props.hidden).toBe(false);
  expect(button.props['aria-expanded']).toBe(true);
  expect(
    details.findAll((node) =>
      ['a', 'button', 'select', 'input', 'textarea'].includes(node.type),
    ),
  ).toHaveLength(0);
  expect(textOf(details)).toContain('已核实未领 3 档');
  expect(textOf(details)).toContain('未领 · 熟稔 · 宗师');
  expect(textOf(details)).toContain('领取状态待核实 · 初识');
  expect(textOf(details)).toContain('本季 1 茬 · 下季 1 茬');
  expect(textOf(details)).not.toMatch(/游戏币|Infinity|NaN|undefined/);
  click(button);
  expect(details.children).toHaveLength(0);
  click(button);
  expect(read).toHaveBeenCalledTimes(1);
  expect(action).not.toHaveBeenCalled();
});

test('坏快照只读一次，更新后恢复，换宗门或换日先收起，保留同一个按钮且切回不自动展开', () => {
  const input = snapshot();
  const bad = mock(() => {
    throw new Error('bad list');
  });
  const almanac = Object.defineProperty({}, 'entries', { get: bad });
  const show = (props) =>
    render(<GardenAlmanacAdvisorPanel {...input} targetKey={1} {...props} />);
  const root = show({ almanac });
  const button = root.findByType('button');
  expect(bad).not.toHaveBeenCalled();
  click(button);
  expect(textOf(root)).toContain('暂无可核实');
  click(button);
  click(button);
  expect(bad).toHaveBeenCalledTimes(1);
  show({});
  expect(textOf(root)).toContain('已收录 5/6 种');
  for (const change of [
    { targetKey: 2 },
    { dayKey: '2026-12-26' },
    { day: '2026-12-26' },
    { utcDayIndex: input.utcDayIndex + 1 },
  ]) {
    show({ ...change, almanac });
    expect(root.findByType('button')).toBe(button);
    expect(button.props['aria-expanded']).toBe(false);
    expect(bad).toHaveBeenCalledTimes(1);
    show({});
    expect(button.props['aria-expanded']).toBe(false);
    click(button);
  }
});

test('原图鉴显式数据优先，黄历、顾问、网格独立开关，原领取仍使用宗师档索引', async () => {
  const input = snapshot();
  const onClaim = mock(async () => true);
  const action = mock(async () => true);
  const almanac = {
    herbs: [{ key: 'lotus', count: 30, milestones: [master] }],
  };
  const page = (created) =>
    render(
      <GardenAlmanacPanel
        sect={{ created, day, garden_almanac: input.almanac }}
        almanac={almanac}
        act={action}
        onClaim={onClaim}
      />,
    );
  const root = page(1);
  const panel = root.findByProps({
    'data-testid': 'garden-almanac-advisor-panel',
  });
  const toggle = panel.findByType('button');
  click(toggle);
  expect(textOf(panel)).toContain('七彩莲 · 累计 30 茬');
  expect(textOf(panel)).not.toContain('青草');
  expect(
    root.findByProps({ 'data-testid': 'almanac-advisor-toggle' }).props[
      'aria-expanded'
    ],
  ).toBe(false);
  const grid = root.findByProps({ className: 'wendao-almanac-toggle' });
  click(grid);
  expect(toggle.props['aria-expanded']).toBe(true);
  click(grid);
  expect(onClaim).not.toHaveBeenCalled();
  const claim = root
    .findAllByType('button')
    .find((b) => b.props.children === '领取');
  await act(async () => claim.props.onClick());
  expect(onClaim.mock.calls).toEqual([['lotus', 2]]);
  expect(action).not.toHaveBeenCalled();
  page(2);
  expect(panel.findByType('button')).toBe(toggle);
  expect(toggle.props['aria-expanded']).toBe(false);
});

test('原图鉴和顾问共用一次读取，异常标记不能在第二次读取时变成已核实未领', () => {
  const claimed = mock(() => false).mockImplementationOnce(() => {
    throw new Error('unreadable claim');
  });
  const milestone = Object.defineProperty({ ...master }, 'claimed', {
    get: claimed,
  });
  const entries = mock(() => [
    { key: 'lotus', count: 30, milestones: [milestone] },
  ]);
  const almanac = Object.defineProperty(Object.create(null), 'entries', {
    get: entries,
  });
  const root = render(<GardenAlmanacPanel almanac={almanac} />);
  const panel = root.findByProps({
    'data-testid': 'garden-almanac-advisor-panel',
  });
  click(panel.findByType('button'));
  expect(textOf(panel)).toContain('已核实未领 0 档');
  expect(textOf(panel)).toContain('领取状态待核实 · 初识 · 熟稔 · 宗师');
  expect(entries).toHaveBeenCalledTimes(1);
  expect(claimed).toHaveBeenCalledTimes(1);
});

test('宗门与药圃原型上的图鉴和田块不能变成顾问的自有快照', () => {
  const { almanac, plots } = snapshot();
  const inherited = mock(() => almanac);
  const proto = Object.defineProperty({}, 'garden_almanac', { get: inherited });
  const root = render(<GardenAlmanacPanel sect={Object.create(proto)} />);
  const panel = root.findByProps({
    'data-testid': 'garden-almanac-advisor-panel',
  });
  click(panel.findByType('button'));
  expect(textOf(panel)).toContain('暂无可核实');
  expect(inherited).not.toHaveBeenCalled();
  const garden = Object.assign(Object.create({ plots }), { almanac });
  const getGarden = mock(() => garden);
  render(
    <GardenAlmanacPanel
      sect={Object.defineProperty({ day, now: at }, 'garden', {
        get: getGarden,
      })}
    />,
  );
  click(panel.findByType('button'));
  expect(textOf(panel)).toContain('已核实未领 3 档');
  expect(textOf(panel)).toContain('暂不推算季产');
  expect(getGarden).toHaveBeenCalledTimes(1);
});

test('父组件忽略原型上的图鉴参数，建筑等级首次读取失败后不再推测可种作物', () => {
  const { almanac, crops } = snapshot();
  const level = mock(() => 8).mockImplementationOnce(() => {
    throw new Error('unreadable field');
  });
  const sect = {
    now: at,
    daily: { day },
    buildings: [
      Object.defineProperty({ key: 'field' }, 'level', { get: level }),
    ],
    garden: { crops, plots: [{}] },
  };
  const previous = Object.getOwnPropertyDescriptor(Object.prototype, 'almanac');
  try {
    Object.defineProperty(Object.prototype, 'almanac', {
      value: almanac,
      configurable: true,
      writable: true,
    });
    const root = render(<GardenAlmanacPanel sect={sect} />);
    const panel = root.findByProps({
      'data-testid': 'garden-almanac-advisor-panel',
    });
    click(panel.findByType('button'));
    expect(textOf(panel)).toContain('暂无可核实');
    render(<GardenAlmanacPanel sect={sect} almanac={almanac} />);
    click(panel.findByType('button'));
    expect(textOf(panel)).toContain('暂不推算季产');
    expect(level).toHaveBeenCalledTimes(1);
  } finally {
    if (previous) Object.defineProperty(Object.prototype, 'almanac', previous);
    else delete Object.prototype.almanac;
  }
});

test('节气不可读或缺失时，换宗门和精简图鉴跨日仍收起并保留原按钮', () => {
  const { entries } = snapshot().almanac;
  const bad = {
    entries,
    get term() {
      throw new Error('unreadable term');
    },
  };
  const show = (created, almanac) =>
    render(<GardenAlmanacPanel sect={{ created }} almanac={almanac} />);
  const root = show(1, bad);
  const button = root.findByProps({
    'data-testid': 'garden-almanac-advisor-toggle',
  });
  click(button);
  show(2, bad);
  expect(button.props['aria-expanded']).toBe(false);
  show(2, { day, entries });
  click(button);
  show(2, { day: '2026-12-26', entries });
  expect(button.props['aria-expanded']).toBe(false);
  expect(
    root.findByProps({ 'data-testid': 'garden-almanac-advisor-toggle' }),
  ).toBe(button);
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  'R34-GN %s 在保护区之后提供完整插值、当地字形及可读的灵植和季节名称',
  async (lang) => {
    const { default: resource } = await import(
      `../../../i18n/locales/${lang}.json`
    );
    const locale = i18next.createInstance();
    await locale.init({
      lng: lang,
      fallbackLng: false,
      resources: { [lang]: resource },
    });
    const prefix = 'games.wendao.gardenAlmanacAdvisor.';
    const keys = Object.keys(resource.translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(labels).toHaveLength(20);
    expect(labels).toEqual(
      Object.keys(zhCN.translation).filter((key) => key.startsWith(prefix)),
    );
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    const variables = (value) => (value.match(/{{\w+}}/g) ?? []).sort();
    for (const key of labels) {
      const value = resource.translation[key];
      expect(variables(value)).toEqual(variables(zhCN.translation[key]));
      const label = value.replace(/{{\w+}}/g, '').trim();
      expect(label).not.toBe('');
      if (lang === 'ja')
        expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(label).not.toMatch(
          /[灵图鉴与产规划录种达档领计获还标态实况优补块仅种对库换资这暂间节气过预数议请为准]/u,
        );
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang))
        expect(label).not.toMatch(/\p{Script=Han}/u);
    }
    const input = snapshot();
    const root = render(<GardenAlmanacAdvisorPanel {...input} />, locale);
    click(root.findByType('button'));
    const text = textOf(root);
    for (const entry of input.almanac.entries)
      expect(text).toContain(
        resource.translation[`wendao.almanac.crop.${entry.key}`],
      );
    expect(text).toContain(
      resource.translation['wendao.almanac.term.spring_rain.name'],
    );
    expect(text).toContain(
      resource.translation['wendao.almanac.term.summer_sun.name'],
    );
    expect(text).not.toMatch(
      /wendao\.|[{}]|NaN|Infinity|undefined|qingcao|spring_rain/,
    );
  },
);

test('宗门标识描述符读取失败时收起，保留按钮且不读取新图鉴', () => {
  function Panel({ input }) {
    return GardenAlmanacAdvisorPanel.type(input);
  }
  const root = render(<Panel input={snapshot()} />);
  const button = root.findByType('button');
  click(button);
  const read = mock(() => snapshot().almanac);
  const input = new Proxy(
    {
      ...snapshot(),
      get almanac() {
        return read();
      },
    },
    {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'targetKey') throw Error('invalid scope');
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );
  render(<Panel input={input} />);
  expect(root.findByType('button')).toBe(button);
  expect(button.props['aria-expanded']).toBe(false);
  expect(read).not.toHaveBeenCalled();
});
