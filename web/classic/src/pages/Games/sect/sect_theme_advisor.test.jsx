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

import { beforeAll, expect, mock, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import zhCN from '../../../i18n/locales/zh-CN.json';
import SectThemePanel from './SectThemePanel';
import SectThemeAdvisorPanel from './SectThemeAdvisorPanel';
import { deriveSectThemeAdvisor as derive } from './sect_theme_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN, en } });
});

const bamboo = { key: 'bamboo', min_hall: 1, cost: {} };
const crimson = {
  key: 'crimson',
  min_hall: 2,
  cost: { stone: 1200, rep: 120 },
};
const frost = { key: 'frost', min_hall: 4, cost: { stone: 2600, rep: 280 } };
const starlight = {
  key: 'starlight',
  min_hall: 6,
  cost: { stone: 4800, rep: 520 },
};
const catalog = [bamboo, crimson, frost, starlight];

function snapshot(themes = {}, res = { stone: 1200, rep: 120 }) {
  return {
    buildings: [
      { key: 'field', level: 1 },
      { key: 'hall', level: 2 },
    ],
    res,
    courtyard_themes: {
      active: 'bamboo',
      unlocked: ['bamboo'],
      catalog,
      ...themes,
    },
  };
}

test('按 Go 图录独立计算三项差额，条件刚好达标也不会自动拥有或扣减库存', () => {
  const sect = snapshot();
  const before = structuredClone(sect);
  expect(derive(sect)).toEqual({
    active: 'bamboo',
    pair: null,
    owned: ['bamboo'],
    pending: [
      { key: 'crimson', ready: true, gap: { hall: 0, stone: 0, rep: 0 } },
      { key: 'frost', ready: false, gap: { hall: 2, stone: 1400, rep: 160 } },
      {
        key: 'starlight',
        ready: false,
        gap: { hall: 4, stone: 3600, rep: 400 },
      },
    ],
    recommended: 'crimson',
    incomplete: false,
    complete: false,
  });
  expect(sect).toEqual(before);
  const rich = snapshot({}, { stone: 4800, rep: 520 });
  expect(derive(rich, 6).pending.map((row) => row.ready)).toEqual([
    true,
    true,
    true,
  ]);
  expect(derive(snapshot({}, {}), 1).pending[0].gap).toEqual({
    hall: 1,
    stone: 1200,
    rep: 120,
  });
});

test('按实时门槛与库存排序，先看主殿，再看灵石和声望，平手保持图录顺序', () => {
  const themes = {
    catalog: [
      { ...starlight, min_hall: 2, cost: { stone: 1201, rep: 121 } },
      { ...frost, min_hall: 2, cost: { stone: 1201, rep: 122 } },
      { ...crimson, min_hall: 3 },
      bamboo,
    ],
  };
  const sect = snapshot(themes);
  const order = (report) => report.pending.map(({ key }) => key);
  expect(order(derive(sect))).toEqual(['starlight', 'frost', 'crimson']);
  expect(derive(sect).recommended).toBe('starlight');
  expect(order(derive(sect, 3))).toEqual(['crimson', 'starlight', 'frost']);
  const plenty = snapshot(themes, { stone: Number.MAX_SAFE_INTEGER, rep: 800 });
  expect(order(derive(plenty, 3))).toEqual(['crimson', 'frost', 'starlight']);
});

test('默认竹苑、重复解锁、无效当前项与免费配色建议只认已拥有的景致', () => {
  const themes = { active: 'frost', unlocked: ['crimson', 'crimson', 'other'] };
  expect(derive(snapshot(themes))).toMatchObject({
    active: 'bamboo',
    owned: ['bamboo', 'crimson'],
    pair: 'crimson',
    recommended: 'frost',
  });
  const full = derive(
    snapshot(
      {
        active: 'frost',
        unlocked: ['starlight', 'frost', 'crimson', 'bamboo'],
      },
      {},
    ),
  );
  expect(full).toMatchObject({
    active: 'frost',
    pair: 'crimson',
    owned: ['bamboo', 'crimson', 'frost', 'starlight'],
    pending: [],
    recommended: null,
    complete: true,
  });
  expect(derive(snapshot({ active: '__proto__', unlocked: [] })).active).toBe(
    'bamboo',
  );
});

test('不从原型链、未知键或冲突的重复项伪造景致和解锁条件', () => {
  const inherited = Object.create(crimson);
  const inheritedCost = Object.create(frost.cost);
  const rows = [
    bamboo,
    inherited,
    { ...frost, cost: inheritedCost },
    { ...crimson, key: 'constructor' },
    { ...crimson, key: '__proto__' },
    starlight,
    { ...starlight },
    starlight,
  ];
  const partial = derive(
    snapshot({ catalog: rows }, Object.create(starlight.cost)),
    6,
  );
  expect(partial.pending).toEqual([
    { key: 'starlight', ready: false, gap: { hall: 0, stone: 4800, rep: 520 } },
  ]);
  expect(partial.incomplete).toBe(true);
  const conflict = derive(
    snapshot({
      catalog: [...catalog, { ...crimson, min_hall: 1 }, { ...crimson }],
    }),
  );
  expect(conflict.recommended).toBe('frost');
  expect(conflict.incomplete).toBe(true);
  expect(derive(Object.create(snapshot()))).toBeNull();
  const holes = [bamboo, , frost];
  Object.setPrototypeOf(holes, { 1: crimson });
  expect(
    derive(snapshot({ catalog: holes })).pending.map((row) => row.key),
  ).toEqual(['frost']);
});

test('损坏或过大的数组、失效代理、未知所有权不会产生可解锁建议', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const value of [
    undefined,
    null,
    false,
    proxy,
    {},
    'bamboo',
    new Array(1e6),
  ]) {
    expect(derive(value)).toBeNull();
    expect(derive(snapshot({ catalog: value }))).toBeNull();
    expect(derive(snapshot({ unlocked: value }))).toBeNull();
  }
  expect(derive(snapshot({}, proxy)).recommended).toBeNull();
  expect(derive(snapshot({ catalog: [bamboo, null, proxy] })).complete).toBe(
    false,
  );
  const duplicated = snapshot();
  duplicated.buildings.push({ key: 'hall', level: 6 });
  expect(derive(duplicated).recommended).toBeNull();
});

test('非法等级、价格和库存不参与比较，不作隐式转换，也不显示虚假零缺口', () => {
  const poison = {
    valueOf() {
      throw Error('coercion');
    },
  };
  for (const bad of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    2.5,
    Number.MAX_SAFE_INTEGER + 1,
    '1200',
    null,
    true,
    poison,
    Symbol('bad'),
  ]) {
    for (const field of ['stone', 'rep']) {
      const res = { ...crimson.cost, [field]: bad };
      const report = derive(snapshot({}, res));
      expect(report.recommended).toBeNull();
      expect(report.pending[0]).toEqual({
        key: 'crimson',
        ready: false,
        gap: null,
      });
      expect(
        derive(snapshot({ catalog: [bamboo, { ...crimson, cost: res }] }))
          .pending,
      ).toEqual([]);
    }
    expect(derive(snapshot(), bad).recommended).toBeNull();
    expect(
      derive(snapshot({ catalog: [bamboo, { ...crimson, min_hall: bad }] }))
        .pending,
    ).toEqual([]);
  }
  for (const cost of [
    {},
    { stone: 1200 },
    { rep: 120 },
    { stone: 0, rep: 120 },
    { ...crimson.cost, herb: 1 },
    { ...crimson.cost, ore: -1 },
  ]) {
    expect(
      derive(snapshot({ catalog: [bamboo, { ...crimson, cost }] })).recommended,
    ).toBeNull();
  }
  expect(derive(snapshot(), 11).recommended).toBeNull();
  expect(derive(snapshot(), 0).recommended).toBeNull();
});

test('库存中的灵草和玄铁也必须满足 Go 的零门槛，缺省才按零计算', () => {
  for (const field of ['herb', 'ore']) {
    for (const bad of [
      -1,
      Infinity,
      0.5,
      Number.MAX_SAFE_INTEGER + 1,
      null,
      undefined,
    ]) {
      const report = derive(snapshot({}, { ...crimson.cost, [field]: bad }));
      expect(report.recommended).toBeNull();
      expect(report.pending[0].gap).toBeNull();
    }
    const getter = mock(() => {
      throw Error('unknown stock');
    });
    const res = Object.defineProperty({ ...crimson.cost }, field, {
      get: getter,
    });
    expect(derive(snapshot({}, res)).recommended).toBeNull();
    expect(getter).toHaveBeenCalledTimes(1);
  }
  const full = { ...crimson.cost, herb: 3, ore: 7 };
  expect(derive(snapshot({}, full)).pending[0].ready).toBe(true);
});

test('伪造内部标记的代理仍然只能按外部快照读取', () => {
  const fake = new Proxy(
    {},
    {
      getOwnPropertyDescriptor: () => ({ configurable: true }),
      get(_, key) {
        if (typeof key === 'symbol') return key;
        throw Error('unreadable');
      },
    },
  );
  expect(derive(fake)).toBeNull();
});

test('冻结快照中已拥有的景致无需读取价格和主殿门槛即可免费切换', () => {
  const price = mock(() => {
    throw Error('unavailable price');
  });
  const row = Object.freeze(
    Object.defineProperty({ key: 'frost' }, 'cost', { get: price }),
  );
  const themes = Object.freeze({
    active: 'frost',
    unlocked: Object.freeze(['bamboo', 'frost']),
    catalog: Object.freeze([Object.freeze({ ...bamboo }), row, row]),
  });
  const sect = Object.freeze({ courtyard_themes: themes });
  const inherited = mock(() => {
    throw Error('inherited price');
  });
  const original = Object.getOwnPropertyDescriptor(Object.prototype, 'cost');
  let report;
  try {
    Object.defineProperty(Object.prototype, 'cost', {
      configurable: true,
      get: inherited,
    });
    report = derive(sect);
  } finally {
    if (original) Object.defineProperty(Object.prototype, 'cost', original);
    else delete Object.prototype.cost;
  }
  expect(inherited).not.toHaveBeenCalled();
  expect(report).toMatchObject({
    active: 'frost',
    owned: ['bamboo', 'frost'],
    pair: 'bamboo',
    pending: [],
  });
  expect(price).not.toHaveBeenCalled();
});

test('相同对象及异常 getter 仅读一次，坏行不影响其余景致', () => {
  const counts = [];
  function once(target) {
    const fields = new Map();
    counts.push(fields);
    return new Proxy(target, {
      get(source, key) {
        fields.set(key, (fields.get(key) ?? 0) + 1);
        return source[key];
      },
    });
  }
  const shared = once(crimson.cost);
  const row = once({ ...crimson, cost: shared });
  const broken = once({
    key: 'frost',
    get cost() {
      throw Error('no cost');
    },
  });
  const rows = once([
    bamboo,
    broken,
    broken,
    row,
    row,
    { ...starlight, cost: shared },
  ]);
  const themes = once({
    catalog: rows,
    unlocked: once(['bamboo']),
    get active() {
      throw Error('no selection');
    },
  });
  const hall = once({ key: 'hall', level: 2 });
  const report = derive(
    once({
      courtyard_themes: themes,
      res: shared,
      buildings: once([hall, hall]),
    }),
  );
  expect(report.active).toBe('bamboo');
  expect(report.pending).toEqual([
    { key: 'crimson', ready: true, gap: { hall: 0, stone: 0, rep: 0 } },
    { key: 'starlight', ready: false, gap: { hall: 4, stone: 0, rep: 0 } },
  ]);
  for (const fields of counts) {
    expect(fields.size).toBeGreaterThan(0);
    for (const n of fields.values()) expect(n).toBe(1);
  }
  const res = {
    get stone() {
      throw Error('unknown');
    },
    rep: 120,
  };
  expect(derive(snapshot({}, res)).recommended).toBeNull();
});

test('顾问折叠不读取快照，展开只读，标题与控制区域关联，换语保留展开状态', async () => {
  const getThemes = mock(
    () =>
      snapshot({
        active: 'frost',
        unlocked: ['bamboo', 'crimson', 'frost'],
      }).courtyard_themes,
  );
  const sect = Object.defineProperty(
    { res: { stone: 4000, rep: 500 } },
    'courtyard_themes',
    {
      get: getThemes,
    },
  );
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <SectThemeAdvisorPanel sect={sect} hall={5} />
        </I18nextProvider>,
      );
    });
    const panel = tree.root.findByType('section');
    const button = panel.findByType('button');
    const body = panel.findByProps({ id: button.props['aria-controls'] });
    expect(panel.props['aria-labelledby']).toBe(
      button.findByType('strong').props.id,
    );
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    expect(getThemes).not.toHaveBeenCalled();
    act(() => button.props.onClick());
    expect(button.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(panel.findAllByType('button')).toHaveLength(1);
    const text = JSON.stringify(tree.toJSON());
    for (const label of [
      '已解锁 3 处 · 待解锁 1 处',
      '当前景致 · 寒潭冰雪',
      '可免费切换到「丹霞赤峰」',
      '主殿还需升 1 级',
      '还缺 800 灵石',
      '还缺 20 声望',
    ])
      expect(text).toContain(label);
    expect(body.findAllByType('li')).toHaveLength(1);
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(JSON.stringify(tree.toJSON())).toContain('In use · Frostbound Pool');
    expect(getThemes).toHaveBeenCalledTimes(1);
    act(() => button.props.onClick());
    expect(body.children).toHaveLength(0);
    expect(getThemes).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    await i18n.changeLanguage('zh-CN');
  }
});

test('原面板共用一次校验结果，顾问不触发切换或解锁，保留原按钮与忙碌状态', () => {
  const send = mock(() => {});
  const price = mock(() => crimson.cost);
  const getRes = mock(() => crimson.cost);
  const row = Object.defineProperty({ ...crimson }, 'cost', { get: price });
  const sect = Object.defineProperty(
    snapshot({ catalog: [bamboo, row, row, frost, starlight] }),
    'res',
    { get: getRes },
  );
  const page = (data, busy = false) => (
    <I18nextProvider i18n={i18n}>
      <SectThemePanel sect={data} hall={2} busy={busy} act={send} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(sect));
    });
    expect(price).not.toHaveBeenCalled();
    expect(getRes).not.toHaveBeenCalled();
    act(() => tree.root.findByType('button').props.onClick());
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-theme-advisor-toggle',
    });
    const action = () =>
      tree.root.findByProps({ 'data-swatch': 'crimson' }).findByType('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    expect(JSON.stringify(tree.toJSON())).toContain('条件已满足，可解锁');
    act(() => tree.update(page(sect, true)));
    expect(action().props.disabled).toBe(true);
    act(() => action().props.onClick());
    act(() => tree.update(page(sect)));
    expect(price).toHaveBeenCalledTimes(1);
    expect(getRes).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
    act(() => action().props.onClick());
    expect(send.mock.calls).toEqual([
      ['unlock_sect_theme', { key: 'crimson' }],
    ]);
    act(() =>
      tree.update(
        page(
          snapshot({
            active: 'starlight',
            unlocked: catalog.map(({ key }) => key),
          }),
        ),
      ),
    );
    expect(JSON.stringify(tree.toJSON())).toContain('已集齐全部景致');
    act(() => action().props.onClick());
    expect(send.mock.calls[1]).toEqual(['set_sect_theme', { key: 'crimson' }]);
    const partial = snapshot({
      active: 'frost',
      unlocked: ['bamboo', 'frost'],
      catalog: [bamboo, crimson],
    });
    act(() => tree.update(page(partial)));
    const back = tree.root.findByProps({ 'data-swatch': 'bamboo' });
    expect(back.props['aria-current']).toBe(false);
    expect(back.findByType('button').props.disabled).toBe(false);
    expect(JSON.stringify(tree.toJSON())).not.toContain('当前景致 · 青云竹苑');
    const damaged = snapshot({
      active: 'constructor',
      unlocked: null,
      catalog: [...catalog, null],
    });
    act(() => tree.update(page(damaged)));
    expect(action().props.disabled).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain('资料不足');
    act(() => tree.update(page({})));
    expect(tree.toJSON()).toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
  }
});
