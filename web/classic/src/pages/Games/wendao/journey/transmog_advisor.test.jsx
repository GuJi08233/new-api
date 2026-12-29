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
import TransmogAdvisorPanel from './TransmogAdvisorPanel';
import TransmogCodexPanel, { transmogName } from './TransmogCodexPanel';
import * as advisor from './transmog_advisor';

const { deriveTransmogAdvisor: derive } = advisor;
const frost = {
  id: 'azure_frost',
  unlocked: true,
  progress: 0,
  target: 0,
  stone: 0,
};
const flame = {
  id: 'crimson_flame',
  unlocked: false,
  progress: 3,
  target: 5,
  stone: 60,
};
const thunder = {
  id: 'violet_thunder',
  unlocked: false,
  progress: 4,
  target: 6,
  stone: 90,
};
const mist = {
  id: 'abyss_mist',
  unlocked: false,
  progress: 1,
  target: 2,
  stone: 120,
};
const bamboo = {
  id: 'jade_bamboo',
  unlocked: false,
  progress: 3,
  target: 4,
  stone: 100,
};
const river = {
  id: 'star_river',
  unlocked: false,
  progress: 0,
  target: 1,
  stone: 180,
};
const view = Object.freeze({
  equipped: frost.id,
  skins: Object.freeze(
    [frost, flame, thunder, mist, bamboo, river].map(Object.freeze),
  ),
});
const codex = {
  family_count: 4,
  rare_count: 1,
  quality_count: 3,
  families: [
    'damage',
    'vigor',
    'speed',
    'haste',
    'regen',
    'dodge',
    'focus',
    'reach',
    'pierce',
    'ward',
  ].map((stat, i) => ({ stat, count: i < 3 || i === 8 ? 1 : 0, rare: i >= 8 })),
  qualities: [1, 0, 2, 1, 0],
};

function free(row) {
  return { ...row, stone: 0, progress: row.target };
}

test('按免费目标完成比例排序，未达标时另列最便宜的提前解锁与确切余额缺口', () => {
  const poor = derive({
    hero: { transmog: view, affix_codex: codex },
    res: { stone: 59 },
  });
  expect(poor.total).toBe(6);
  expect(poor.incomplete).toBe(false);
  expect(poor.owned).toEqual([frost.id]);
  expect(poor.free).toEqual([]);
  expect(poor.locked.map((s) => s.id)).toEqual([
    bamboo.id,
    thunder.id,
    flame.id,
    mist.id,
    river.id,
  ]);
  expect(poor.closest).toMatchObject({
    id: bamboo.id,
    remaining: 1,
    short: 41,
  });
  expect(poor.missingQuality).toBe(1);
  expect(poor.cheapest).toMatchObject({ id: flame.id, short: 1 });
  expect(poor.recommended).toBe(bamboo.id);
  for (const stone of [60, 180, Number.MAX_SAFE_INTEGER]) {
    const ready = derive({ view, codex, stone });
    expect(ready.cheapest.short).toBe(0);
    expect(ready.recommended).toBe(flame.id);
    expect(ready.free).toEqual([]);
  }
  const tie = { ...thunder, progress: 3 };
  expect(derive({ skins: [tie, mist] }).closest.id).toBe(mist.id);
  expect(derive({ skins: [mist, tie] }).closest.id).toBe(mist.id);
});

test('优先免费领取，按可省灵石降序，进度回退不撤销已解锁外观', () => {
  const report = derive({
    skins: [frost, free(flame), free(thunder), free(river), free(mist), bamboo],
    stone: 500,
  });
  expect(report.free).toEqual([river.id, mist.id, thunder.id, flame.id]);
  expect(report.recommended).toBe(river.id);
  expect(report.saving).toBe(180);
  expect(report.locked).toHaveLength(1);
  const all = derive({
    skins: view.skins.map((s) => ({
      ...s,
      unlocked: true,
      progress: 0,
      stone: 0,
    })),
  });
  expect(all.complete).toBe(true);
  expect(all.free).toEqual([]);
  expect(all.locked).toEqual([]);
  expect(all.cheapest).toBeNull();
  expect(all.recommended).toBeNull();
  expect(all.owned).toEqual(view.skins.map((s) => s.id));
});

test('五个目标在门槛前一件仍需全价，达标后只能免费领取，提前解锁不受进度回退影响', () => {
  const goals = [river, mist, bamboo, thunder, flame];
  for (const row of goals) {
    const paid = { ...row, progress: row.target - 1 };
    const claim = free(row);
    expect(derive({ skins: [paid], stone: row.stone - 1 }).closest).toEqual({
      ...paid,
      short: 1,
      remaining: 1,
    });
    expect(derive({ skins: [paid], stone: row.stone }).cheapest.short).toBe(0);
    expect(derive({ skins: [claim] })).toMatchObject({
      saving: row.stone,
      free: [row.id],
      cheapest: null,
      closest: null,
    });
    for (const invalid of [
      { ...paid, stone: 0 },
      { ...claim, stone: row.stone },
      { ...claim, progress: row.target + 1 },
    ]) {
      expect(derive({ skins: [invalid] }).recommended).toBeNull();
    }
    const owned = { ...claim, unlocked: true, progress: 0 };
    expect(derive({ skins: [owned] }).owned).toEqual([row.id]);
  }
  expect(derive({ skins: view.skins.map(free) }).free).toEqual(
    goals.map((row) => row.id),
  );
});

test('精简快照仅确认已知记录，缺少图鉴时仍按服务端目标判断，绝不从存档位或装备推测达标', () => {
  const partial = derive({
    transmog: {
      equipped: mist.id,
      mask: 31,
      skins: [
        { id: frost.id },
        { id: bamboo.id, unlocked: true },
        { id: flame.id, unlocked: false, progress: 4, stone: 60 },
        river,
      ],
    },
    affix_codex: { qualities: [0, 0, 0, 0, 1] },
  });
  expect(partial.incomplete).toBe(true);
  expect(partial.complete).toBe(false);
  expect(partial.owned).toEqual([frost.id, bamboo.id]);
  expect(partial.closest).toMatchObject({ id: flame.id, target: 5, short: 60 });
  expect(partial.free).toEqual([]);
  expect(derive({ skins: [frost] }).complete).toBe(false);
  expect(derive({ skins: [free(river)] }).free).toEqual([river.id]);
});

test('从当前行囊识别缺少的普通族、稀有族或品质，忽略损坏和过期的图鉴明细', () => {
  expect(derive({ skins: [thunder], codex }).missingAffix).toBe('haste');
  expect(derive({ skins: [mist], codex }).missingAffix).toBe('ward');
  expect(
    derive({ skins: [bamboo], codex: { ...codex, qualities: [0, 1, 1, 1, 0] } })
      .missingQuality,
  ).toBe(0);
  expect(
    derive({ skins: [{ ...mist, progress: 0 }], codex }).missingAffix,
  ).toBeNull();
  for (const bad of [
    { ...codex, families: [codex.families[1], ...codex.families.slice(1)] },
    {
      ...codex,
      families: [{ stat: 'constructor', count: 1 }, ...codex.families.slice(1)],
    },
    { ...codex, families: [null, ...codex.families.slice(1)] },
    {
      ...codex,
      families: [{ stat: 'damage', count: -1 }, ...codex.families.slice(1)],
    },
    { ...codex, qualities: [1, 0, 1, 0, Infinity] },
    { ...codex, qualities: [1, 0, 39, 1, 0] },
    { ...codex, qualities: [1, 2, 0, 0, 0] },
    {
      ...codex,
      families: [{ stat: 'damage', count: 5 }, ...codex.families.slice(1)],
    },
    { ...codex, qualities: [1, 2] },
    { ...codex, qualities: new Array(5) },
  ]) {
    expect(derive({ skins: [mist], codex: bad }).missingAffix).toBeNull();
    expect(derive({ skins: [bamboo], codex: bad }).missingQuality).toBeNull();
  }
});

test('没有自有标识、继承的价格、矛盾的已解锁报价均不能作为已核实的记录', () => {
  const { id, ...noId } = free(flame);
  const { stone, ...noStone } = free(river);
  const skins = [
    noId,
    Object.assign(Object.create({ id }), noId),
    Object.assign(Object.create({ stone }), noStone),
    { ...bamboo, unlocked: true },
    { ...mist, unlocked: true, stone: NaN },
    thunder,
    { ...thunder },
  ];
  const report = derive({ skins });
  expect(report.free).toEqual([]);
  expect(report.owned).toEqual([]);
  expect(report.locked.map((s) => s.id)).toEqual([thunder.id]);
  expect(report.incomplete).toBe(true);
});

test('损坏的外层快照不回退到另一份可领取记录，失效数组不阻断其余建议', () => {
  const fallback = { skins: [free(flame)] };
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  for (const snapshot of [
    { skins: revoked.proxy },
    { ...fallback, transmog: null },
    {
      hero: { transmog: fallback },
      get view() {
        throw Error('broken view');
      },
    },
    {
      ...fallback,
      get hero() {
        throw Error('broken hero');
      },
    },
  ]) {
    expect(derive(snapshot).recommended).toBeNull();
  }
  const report = derive({
    skins: [mist],
    codex: { families: revoked.proxy, qualities: codex.qualities },
  });
  expect(report.closest.id).toBe(mist.id);
  expect(report.missingAffix).toBeNull();
});

test('忽略重复和非法标识，不进行字符串强转，不遍历超长快照', () => {
  const badId = {
    toString() {
      throw Error('unexpected coercion');
    },
  };
  const badIds = [
    '__proto__',
    'constructor',
    'toString',
    'future',
    [flame.id],
    badId,
    1,
  ];
  const report = derive({
    skins: [
      ...badIds.map((id) => ({ id, unlocked: true })),
      null,
      frost,
      frost,
      flame,
      { ...flame },
    ],
  });
  expect(report.owned).toEqual([frost.id]);
  expect(report.free).toEqual([]);
  expect(report.locked).toHaveLength(1);
  expect(transmogName(i18n.t, badId)).toBe('');
  const index = mock(() => {
    throw Error('unbounded');
  });
  const huge = new Array(1000000);
  Object.defineProperty(huge, 0, { get: index });
  for (const snapshot of [
    null,
    undefined,
    false,
    {},
    { skins: huge },
    { skins: 'invalid' },
  ]) {
    const empty = derive(snapshot);
    expect(empty.recommended).toBeNull();
    expect(empty.complete).toBe(false);
    expect(empty.owned).toEqual([]);
  }
  expect(index).not.toHaveBeenCalled();
});

test('同一标识的有效记录互相矛盾时，不因返回顺序显示免费、付费或已拥有', () => {
  const owned = { ...free(flame), unlocked: true };
  for (const conflict of [
    [flame, free(flame)],
    [free(flame), owned],
    [flame, owned],
    [flame, { ...flame, progress: 4 }],
  ]) {
    for (const rows of [conflict, [...conflict].reverse()]) {
      const snapshot = { skins: [frost, ...rows, { ...flame }], stone: 60 };
      expect(derive(snapshot)).toMatchObject({
        owned: [frost.id],
        free: [],
        locked: [],
        incomplete: true,
        recommended: null,
      });
      expect(advisor.readTransmogView(snapshot).skins).toEqual([frost]);
    }
  }
});

test('损坏的价格、目标、解锁标记或进度不会变成免费领取或付费建议', () => {
  for (const value of [
    undefined,
    null,
    -1,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '60',
    {},
    true,
  ]) {
    expect(derive({ skins: [flame], stone: value }).cheapest.short).toBe(60);
    for (const key of ['stone', 'target', 'progress']) {
      if (value === undefined && key === 'target') continue;
      expect(
        derive({ skins: [{ ...flame, [key]: value }] }).recommended,
      ).toBeNull();
    }
  }
  for (const fields of [
    { unlocked: 'false' },
    { unlocked: undefined },
    { unlocked: 0 },
    { progress: 6 },
    { progress: 5 },
    { target: 1 },
    { target: 0 },
    { stone: 0 },
    { stone: 1 },
    { stone: 90 },
    { progress: 5, stone: undefined },
  ]) {
    expect(
      derive({ skins: [{ ...flame, ...fields }], stone: 180 }).recommended,
    ).toBeNull();
  }
});

test('同一次派生每个快照字段与数组下标只读取一次，抛错的 getter 不污染其余记录', () => {
  const repeated = [];
  function once(value) {
    const seen = new Set();
    return new Proxy(value, {
      get(target, key) {
        if (seen.has(key)) {
          repeated.push(key);
          throw Error('read twice');
        }
        seen.add(key);
        return target[key];
      },
    });
  }
  const row = once(mist);
  const broken = {
    ...flame,
    get stone() {
      throw Error('unavailable');
    },
  };
  const snapshot = once({
    hero: once({
      transmog: once({
        skins: once([
          row,
          row,
          broken,
          {
            get id() {
              throw Error('bad id');
            },
          },
        ]),
      }),
      affix_codex: once({
        families: once(codex.families.map(once)),
        qualities: once(codex.qualities),
      }),
    }),
    res: once({ stone: 119 }),
  });
  const report = derive(snapshot);
  expect(report.locked).toHaveLength(1);
  expect(report.cheapest.short).toBe(1);
  expect(report.missingAffix).toBe('ward');
  expect(repeated).toEqual([]);
  expect(
    derive({
      get skins() {
        throw Error('bad view');
      },
    }).recommended,
  ).toBeNull();
  expect(
    derive({
      skins: [flame],
      get stone() {
        throw Error('no balance');
      },
    }).cheapest.short,
  ).toBe(60);
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(element) {
  const page = <I18nextProvider i18n={i18n}>{element}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
  return tree.root;
}

const byId = (id) =>
  tree.root.findByProps({ 'data-testid': 'transmog-advisor-' + id });
const toggle = () => act(() => byId('toggle').props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('折叠不读快照，展开后相同输入的父级心跳不重绘，收起后不再派生', () => {
  const read = mock(() => view.skins);
  const value = {
    get skins() {
      return read();
    },
  };
  const renderPanel = spyOn(TransmogAdvisorPanel, 'type');
  const page = (tick, stone) => (
    <div data-tick={tick}>
      <TransmogAdvisorPanel view={value} codex={codex} stone={stone} />
    </div>
  );
  try {
    render(page(0, 59));
    expect(byId('toggle').props['aria-expanded']).toBe(false);
    expect(byId('panel').findAllByType('button')).toHaveLength(1);
    expect(read).not.toHaveBeenCalled();
    toggle();
    const report = byId('report');
    expect(report.parent.props.id).toBe(byId('toggle').props['aria-controls']);
    expect(text(report)).toContain('还差 1 灵石');
    expect(text(report)).toContain('可优先收集「良品」');
    expect(text(report)).toContain('已解锁 1/6');
    expect(read).toHaveBeenCalledTimes(1);
    renderPanel.mockClear();
    render(page(1, 59));
    expect(renderPanel).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
    render(page(2, 60));
    expect(text(byId('report'))).toContain('最便宜的「赤炎流火」');
    expect(read).toHaveBeenCalledTimes(2);
    toggle();
    render(page(3, 80));
    expect(read).toHaveBeenCalledTimes(2);
    expect(
      byId('panel').findAllByProps({
        'data-testid': 'transmog-advisor-report',
      }),
    ).toHaveLength(0);
  } finally {
    renderPanel.mockRestore();
  }
});

test('免费优先提示与已集齐、无数据、精简状态正确切换，顾问没有操作入口', () => {
  const panel = (skins) =>
    render(<TransmogAdvisorPanel view={{ skins }} stone={500} />);
  panel([]);
  toggle();
  expect(text(byId('report'))).toContain('暂无可核实');
  panel([frost, free(flame), free(mist)]);
  const report = byId('report');
  expect(report.findAllByType('button')).toHaveLength(0);
  expect(text(report)).toContain('先免费解锁「玄冥幽光」，省下 120 灵石');
  expect(text(report)).toContain('还可免费解锁 赤炎流火');
  expect(text(report)).toContain('洗练或熔炼前领取');
  expect(text(report)).toContain('部分记录缺失');
  expect(text(report)).not.toMatch(/最便宜|全部解锁|NaN|undefined|wendao\.|{{/);
  panel([free(flame)]);
  expect(text(byId('report'))).not.toContain('进度回退');
  panel(view.skins.map(({ id }) => ({ id, unlocked: true })));
  expect(text(byId('report'))).toContain('已解锁 6/6');
  expect(text(byId('report'))).toContain('外观已全部解锁');
  expect(text(byId('report'))).not.toMatch(/灵石|部分记录|目标|战力\s*\+/);
});

test('精简快照说明入袋条件，余额充足也不承诺战斗中可立即操作', () => {
  render(
    <TransmogCodexPanel
      view={{ skins: [flame] }}
      stone={60}
      busy
      act={mock()}
    />,
  );
  act(() =>
    tree.root.findByProps({ className: 'wd-tm-toggle' }).props.onClick(),
  );
  toggle();
  const report = text(byId('report'));
  expect(report).toContain('满袋时自动熔炼的不计入');
  expect(report).toContain('入袋后熔炼不减少累计件数');
  expect(report).toContain('需 60 灵石，余额足够');
  expect(report).not.toContain('立即解锁');
  expect(
    tree.root.findByProps({ className: 'wd-tm-apply' }).props.disabled,
  ).toBe(true);
});

test('衣橱与顾问共用安全快照，损坏价不显示免费，非法余额不能提交或显示异常缺口', () => {
  const send = mock();
  const getPrice = mock(() => {
    if (getPrice.mock.calls.length > 1) throw Error('second price read');
    return 60;
  });
  const damaged = {
    equipped: flame.id,
    skins: [
      frost,
      null,
      { ...bamboo, stone: undefined },
      { ...mist, stone: -10 },
      { ...river, stone: 0 },
      {
        ...flame,
        get stone() {
          return getPrice();
        },
      },
      { ...flame, unlocked: true },
      { id: '__proto__' },
    ],
  };
  const page = (stone) => (
    <TransmogCodexPanel
      view={damaged}
      codex={{ ...codex, quality_count: -1, family_count: NaN }}
      stone={stone}
      act={send}
    />
  );
  const root = render(page(Infinity));
  const wardrobe = root.findByProps({ className: 'wd-tm-toggle' });
  expect(text(wardrobe)).toContain('青霜剑影 · 词条图鉴 7/15');
  act(() => wardrobe.props.onClick());
  const buttons = root.findByProps({ role: 'group' }).findAllByType('button');
  expect(buttons).toHaveLength(2);
  act(() => buttons[1].props.onClick());
  toggle();
  for (const balance of [Infinity, NaN, -1, '100']) {
    render(page(balance));
    const apply = root.findByProps({ className: 'wd-tm-apply' });
    expect(apply.props.disabled).toBe(true);
    expect(text(apply)).toBe('花 60 灵石解锁');
    expect(text(byId('report'))).toContain('还差 60 灵石');
    expect(text(root)).not.toMatch(/NaN|Infinity|undefined|wendao\.|{{/);
  }
  render(page(60));
  expect(root.findByProps({ className: 'wd-tm-apply' }).props.disabled).toBe(
    false,
  );
  expect(getPrice).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});
