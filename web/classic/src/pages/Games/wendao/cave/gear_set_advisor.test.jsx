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
import { afterEach, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../../pkg/wendao/testdata/artifact_compare.json';
import { EQUIP_SET_RULES, EQUIP_SLOTS } from './text';
import { deriveGearSetAdvisor as advise } from './gear_set_advisor';
import { gearSetView } from './gear_set_codex';
import GearSetCodexPanel from './GearSetCodexPanel';
import GearSetCodexAdvisorPanel from './GearSetCodexAdvisorPanel';

const rules = {
  slots: EQUIP_SLOTS,
  sets: EQUIP_SET_RULES.map((rule, element) => ({ element, ...rule })),
};
const gearBag = EQUIP_SLOTS.map((slot, i) => ({ id: i + 1, slot, element: 0 }));
const equip = Object.fromEntries(gearBag.map(({ slot, id }) => [slot, id]));
const prefix = 'games.wendao.gearSetCodexAdvisor.';

test('空档与损坏的顶层字段不产生推荐或虚构加成', () => {
  for (const input of [
    undefined,
    null,
    false,
    'invalid',
    [],
    { hero: {}, rules: { sets: {} } },
    { gearBag: {}, equip, rules: [] },
    { gearBag: new Array(2 ** 32 - 1), rules: null },
  ]) {
    const result = advise(input);
    expect(result).toMatchObject({ priority: null, complete: null, active: 0 });
    expect(result.sets).toHaveLength(5);
    for (const set of result.sets) {
      expect(set).toMatchObject({
        count: 0,
        collected: 0,
        available: [],
        missing: EQUIP_SLOTS,
        tiers: [
          { pieces: 2, gap: 2, mods: null },
          { pieces: 4, gap: 4, mods: null },
        ],
      });
    }
  }
});

test('Go 试穿向量前后的穿戴件数、激活档位和属性与图鉴视图一致', () => {
  for (const { hero, candidate_id, current, preview } of vectors) {
    const next = hero.gear_bag.find((gear) => gear.id === candidate_id);
    for (const [worn, expected] of [
      [hero.equip, current],
      [{ ...hero.equip, [next.slot]: next.id }, preview],
    ]) {
      const input = { hero: { ...hero, equip: worn }, rules };
      const result = advise(input);
      expect(advise(gearSetView(input))).toEqual(result);
      const active = result.sets.flatMap(({ element, count, tiers }) =>
        tiers
          .filter(({ gap }) => !gap)
          .map(({ pieces, mods }) => ({
            element,
            count,
            pieces,
            mods,
          })),
      );
      expect(active).toEqual(expected.sets);
    }
  }
});

test('不同部位才计入收录，先选可直接激活的档位，同差额时优先四件套', () => {
  const view = {
    gearBag: [
      ...gearBag.slice(0, 3),
      { id: 5, slot: 'robe', element: 0 },
      { id: 6, slot: 'boots', element: 1 },
      { id: 7, slot: 'pendant', element: 1 },
    ],
    equip: { ...equip, boots: 6 },
    rules,
  };
  const before = structuredClone(view);
  const result = advise(view);
  expect(view).toEqual(before);
  expect(result.active).toBe(1);
  expect(result.sets[0]).toMatchObject({
    count: 3,
    collected: 3,
    available: [],
    missing: ['boots'],
    toCollect: 1,
    tiers: [{ gap: 0 }, { gap: 1 }],
  });
  expect(result.priority).toMatchObject({
    element: 1,
    count: 1,
    collected: 2,
    target: 2,
    gap: 1,
    toCollect: 0,
    available: ['pendant'],
  });
  const ready = advise({ ...view, gearBag: [...view.gearBag, gearBag[3]] });
  expect(ready.priority).toMatchObject({
    element: 0,
    target: 4,
    gap: 1,
    toCollect: 0,
  });
  expect(ready.sets[0].available).toEqual(['boots']);
  expect(
    advise({ gearBag: gearBag.slice(0, 1), rules }).priority,
  ).toMatchObject({
    count: 0,
    collected: 1,
    gap: 2,
    toCollect: 1,
    available: ['weapon_charm'],
  });
});

test('已穿齐时叠加原始两档数值，不自动拆套或以斗法上限替换规则', () => {
  const custom = {
    gearBag: [...gearBag, { id: 5, slot: 'boots', element: 1 }],
    equip,
    rules: {
      sets: [
        { element: 1, two: { vigor: 11 } },
        {
          element: 0,
          two: { damage: 17, pierce: 4 },
          four: { damage: 321, ward: 3 },
        },
      ],
    },
    fightMods: { damage: 1 },
  };
  const result = advise(custom);
  expect(result.priority).toBeNull();
  expect(result.complete).toMatchObject({
    element: 0,
    count: 4,
    collected: 4,
    target: null,
    gap: 0,
    tiers: [
      { gap: 0, mods: { damage: 17, pierce: 4 } },
      { gap: 0, mods: { damage: 321, ward: 3 } },
    ],
  });
  expect(result.bonuses).toEqual({ damage: 338, pierce: 4, ward: 3 });
  expect(advise({ gearBag, equip }).bonuses).toBeNull();
  custom.rules.sets[1].four.damage = Number.MAX_SAFE_INTEGER;
  const overflow = advise(custom);
  expect(overflow.bonuses).toBeNull();
  expect(overflow.complete.tiers[1].mods.damage).toBe(Number.MAX_SAFE_INTEGER);
});

test('缺少目标档位数据时不生成虚假的激活完成文案或推荐', async () => {
  const result = advise({
    gearBag,
    equip,
    rules: { sets: [{ element: 0, two: { damage: 8 } }] },
  });
  expect(result.priority).toBeNull();
  expect(result.complete).toMatchObject({ element: 0, count: 4, gap: 0 });
  expect(result.bonuses).toBeNull();

  const i18n = await language('en');
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <GearSetCodexAdvisorPanel
          gearBag={gearBag}
          equip={equip}
          rules={{ sets: [{ element: 0, two: { damage: 8 } }] }}
        />
      </I18nextProvider>,
    );
  });
  click('advisor-toggle');
  const report = text(find('advisor-report'));
  expect(report).toContain(i18n.t(prefix + 'unavailable'));
  expect(report).not.toContain('Both bonuses are active');
});

test('编号先到先得，重复部位、错槽穿戴、重复套装和伪造汇总不会虚增进度', () => {
  const result = advise({
    hero: {
      equip: { weapon_charm: 1, robe: 1, boots: 2, pendant: 3 },
      equip_summary: { sets: [{ element: 0, pieces: 4, count: 4 }] },
      gear_bag: [
        { id: 1, element: 0, slot: 'robe' },
        { id: 1, element: 2, slot: 'weapon_charm' },
        { id: 2, element: 0, slot: 'robe' },
        { id: 3, element: 0, slot: 'unknown' },
        { id: 3, element: 0, slot: 'pendant' },
        { id: 4, element: 0, slot: '__proto__' },
        { id: 5, element: 9, slot: 'boots' },
      ],
    },
    rules: {
      slots: ['robe', 'robe', 'constructor'],
      sets: [
        { element: 0, two: { haste: 13 } },
        { element: 0, two: { haste: 99 }, four: { damage: 9 } },
      ],
    },
  });
  expect(result.sets[0]).toMatchObject({
    count: 1,
    collected: 1,
    available: [],
    tiers: [{ mods: { haste: 13 } }, { mods: null }],
  });
  expect(result.sets[2].collected).toBe(0);
  expect(result.active).toBe(0);
});

test('忽略负数、非整数、非有限数、越界整数、字符串及隐式类型转换', () => {
  for (const bad of [
    -1,
    0.5,
    NaN,
    Infinity,
    -Infinity,
    2 ** 53,
    '1',
    true,
    null,
    { valueOf: () => 1 },
  ]) {
    const result = advise({
      gearBag: [
        { id: bad, slot: 'robe', element: 0 },
        { id: 1, slot: 'boots', element: bad },
        { id: 2, slot: 'pendant', element: 0 },
        { id: 0, slot: 'weapon_charm', element: 0 },
      ],
      equip: { robe: bad, pendant: bad, boots: 1, weapon_charm: 0 },
      rules: {
        sets: [
          { element: bad, two: { damage: 88 } },
          { element: 0, two: { damage: bad, ward: 0 }, four: { focus: bad } },
        ],
      },
    });
    expect(result.sets[0]).toMatchObject({
      collected: 1,
      count: 0,
      tiers: [{ mods: null }, { mods: null }],
    });
    expect(result.sets.slice(1).every((set) => !set.collected)).toBe(true);
  }
});

test('忽略继承字段、数组空洞和额外键，不访问原型或不受信的迭代器', () => {
  const inherited = mock(() => {
    throw Error('inherited');
  });
  const proto = Object.defineProperties(
    {},
    {
      id: { get: inherited },
      robe: { get: inherited },
      haste: { get: inherited },
      gearBag: { get: inherited },
      element: { get: inherited },
    },
  );
  const bag = [Object.create(proto), , gearBag[1]];
  Object.setPrototypeOf(
    bag,
    Object.defineProperty({}, '1', { get: inherited }),
  );
  Object.defineProperty(bag, Symbol.iterator, { get: inherited });
  const mods = Object.assign(Object.create(proto), { damage: 7 });
  Object.defineProperty(mods, '__proto__', { get: inherited });
  Object.defineProperty(mods, 'constructor', { get: inherited });
  const result = advise({
    gearBag: bag,
    equip: Object.create(proto),
    rules: { sets: [Object.create(proto), { element: 0, two: mods }] },
  });
  expect(result.sets[0]).toMatchObject({
    count: 0,
    collected: 1,
    tiers: [{ mods: { damage: 7 } }, { mods: null }],
  });
  expect(advise(Object.create(proto)).priority).toBeNull();
  expect(inherited).not.toHaveBeenCalled();
});

test('撤销代理、抛错数组下标和重复引用不会中断其余记录或二次读取', () => {
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  const broken = mock(() => {
    throw Error('bad entry');
  });
  const id = mock(() => 2);
  const item = Object.defineProperty({ slot: 'robe', element: 1 }, 'id', {
    get: id,
  });
  const bag = [revoked.proxy, null, item, item];
  Object.defineProperty(bag, '1', { get: broken });
  const result = advise({
    gearBag: bag,
    equip: revoked.proxy,
    rules: { sets: revoked.proxy },
  });
  expect(result.priority).toMatchObject({ element: 1, count: 0, collected: 1 });
  expect(broken).toHaveBeenCalledTimes(1);
  expect(id).toHaveBeenCalledTimes(1);
  expect(advise(revoked.proxy).priority).toBeNull();
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

async function language(lang) {
  const locale = await import(`../../../../i18n/locales/${lang}.json`);
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: lang,
    fallbackLng: false,
    resources: { [lang]: locale.default },
    interpolation: { escapeValue: false },
    saveMissing: true,
    missingKeyHandler: (_, __, key) => {
      throw Error('Missing ' + key);
    },
  });
  return i18n;
}

const find = (name) =>
  tree.root.findByProps({ 'data-testid': 'gear-set-codex-' + name });
const click = (name) => act(() => find(name).props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('折叠不读快照，展开和重开复用结果，父级秒跳与真实换装分离', async () => {
  const i18n = await language('en');
  const read = mock(() => rules.sets);
  const source = Object.defineProperty({}, 'sets', { get: read });
  const page = (now, worn) => (
    <I18nextProvider i18n={i18n}>
      <time>{now}</time>
      <GearSetCodexAdvisorPanel gearBag={gearBag} rules={source} equip={worn} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(1, equip));
  });
  const toggle = find('advisor-toggle');
  const content = tree.root.findByProps({ id: toggle.props['aria-controls'] });
  expect(toggle.type).toBe('button');
  expect(toggle.props.type).toBe('button');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(content.props.hidden).toBe(true);
  expect(content.children).toHaveLength(0);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  expect(find('advisor-panel').props['aria-labelledby']).toBe(
    toggle.findByType('strong').props.id,
  );
  act(() => tree.update(page(2, equip)));
  expect(read).not.toHaveBeenCalled();
  click('advisor-toggle');
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(content.props.hidden).toBe(false);
  const before = find('advisor-report').props;
  expect(text(find('advisor-report'))).toContain('Both bonuses are active');
  act(() => tree.update(page(3, equip)));
  expect(tree.root.findByType('time').children).toEqual(['3']);
  expect(find('advisor-report').props).toBe(before);
  click('advisor-toggle');
  click('advisor-toggle');
  expect(read).toHaveBeenCalledTimes(1);
  click('advisor-toggle');
  act(() => tree.update(page(4, {})));
  expect(read).toHaveBeenCalledTimes(1);
  click('advisor-toggle');
  expect(read).toHaveBeenCalledTimes(2);
  expect(text(find('advisor-report'))).toContain('Equip 2 from your bag');
  expect(tree.root.findAllByType('button')).toHaveLength(1);
});

test('共享快照保留套装进度，但不把畸形副词条当成空列表推荐注灵', async () => {
  const i18n = await language('en');
  const gear = {
    ...gearBag[0],
    quality: 1,
    base: { stat: 'damage', val: 9 },
  };
  const page = (affixes) => (
    <I18nextProvider i18n={i18n}>
      <GearSetCodexPanel
        gearBag={[{ ...gear, affixes }]}
        equip={equip}
        rules={rules}
        level={1}
        stone={999}
        ore={999}
        essence={999}
      />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(null));
  });
  click('toggle');
  click('advisor-toggle');
  expect(text(find('recommendation'))).toContain('Infuse War Seal first');
  for (const malformed of [{}, { length: 0 }, new Array(1)]) {
    act(() => tree.update(page(malformed)));
    expect(text(find('recommendation'))).toBe(
      i18n.t('wendao.gearSetCodex.unavailable'),
    );
    expect(text(find('advisor-report'))).toContain('Equipped 1/4');
  }
});

test('读取失败的副词条不能按零条推荐注灵', async () => {
  const i18n = await language('en');
  const fail = mock(() => {
    throw Error('affixes');
  });
  const gear = Object.defineProperty(
    { ...gearBag[0], quality: 1, base: { stat: 'damage', val: 9 } },
    'affixes',
    { get: fail },
  );
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <GearSetCodexPanel
          gearBag={[gear]}
          equip={equip}
          rules={rules}
          level={1}
          stone={999}
          ore={999}
          essence={999}
        />
      </I18nextProvider>,
    );
  });
  click('toggle');
  click('advisor-toggle');
  expect(text(find('recommendation'))).toBe(
    i18n.t('wendao.gearSetCodex.unavailable'),
  );
  expect(text(find('advisor-report'))).toContain('Equipped 1/4');
  expect(fail).toHaveBeenCalledTimes(1);
});

test('图鉴与顾问安全共享快照，异常和重复 getter 各读一次，资源变化不再读', async () => {
  const i18n = await language('en');
  const damage = mock(() => 27);
  const broken = mock(() => {
    throw Error('unavailable');
  });
  const mods = Object.defineProperties(
    {},
    {
      damage: { get: damage },
      haste: { get: broken },
    },
  );
  const slot = mock(() => 'robe');
  const robe = Object.defineProperty({ id: 2, element: 0 }, 'slot', {
    get: slot,
  });
  const bag = [gearBag[0], robe, robe];
  const sets = mock(() => [{ element: 0, two: mods, four: mods }]);
  const source = Object.defineProperty({}, 'sets', { get: sets });
  const read = mock(() => 2);
  const worn = Object.defineProperty({ weapon_charm: 1 }, 'robe', {
    get: read,
  });
  const page = (ore) => (
    <I18nextProvider i18n={i18n}>
      <GearSetCodexPanel gearBag={bag} equip={worn} rules={source} ore={ore} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(1));
  });
  expect(sets).not.toHaveBeenCalled();
  click('toggle');
  expect(find('advisor-toggle').props['aria-expanded']).toBe(false);
  click('advisor-toggle');
  click('plan');
  act(() => tree.update(page(2)));
  expect(text(find('advisor-report'))).toContain('Damage +27%');
  expect(text(find('advisor-report'))).toContain('Equipped 2/4');
  for (const getter of [read, slot, sets, damage, broken]) {
    expect(getter).toHaveBeenCalledTimes(1);
  }
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s 空档、混合补位、部分激活与满套均无缺失翻译或插值残留',
  async (lang) => {
    const i18n = await language(lang);
    const page = (bag, worn = {}, source = rules) => (
      <I18nextProvider i18n={i18n}>
        <GearSetCodexAdvisorPanel gearBag={bag} equip={worn} rules={source} />
      </I18nextProvider>
    );
    act(() => {
      tree = create(page([], {}, {}));
    });
    expect(text(find('advisor-toggle'))).toBe(i18n.t(prefix + 'title'));
    click('advisor-toggle');
    const report = () => text(find('advisor-report'));
    expect(report()).toContain(i18n.t(prefix + 'empty'));
    expect(report()).toContain(i18n.t(prefix + 'unavailable'));
    const states = [report()];
    act(() => tree.update(page(gearBag.slice(0, 1))));
    expect(report()).toContain(
      i18n.t(prefix + 'equip', { n: 1, slots: i18n.t('兵印') }),
    );
    expect(report()).toContain(
      i18n.t(prefix + 'collect', {
        n: 1,
        slots: ['道袍', '玉佩', '步履'].map((key) => i18n.t(key)).join(' · '),
      }),
    );
    states.push(report());
    act(() => tree.update(page(gearBag.slice(0, 3), equip)));
    expect(report()).toContain(i18n.t(prefix + 'gap', { n: 1, pieces: 4 }));
    expect(report()).toContain(i18n.t(prefix + 'active', { pieces: 2 }));
    expect(report()).toContain(i18n.t(prefix + 'summary', { n: 1 }));
    states.push(report());
    act(() => tree.update(page(gearBag, equip)));
    expect(report()).toContain(
      i18n.t(prefix + 'complete', { name: i18n.t('庚金剑意') }),
    );
    expect(report()).toContain(i18n.t('伤害 +{{n}}%', { n: 24 }));
    expect(report()).toContain(i18n.t(prefix + 'readOnly'));
    states.push(report());
    const all = states.join(' ');
    expect(all).not.toMatch(/wendao\.|[{}]|NaN|Infinity|undefined|\[object/);
    if (lang === 'ja') {
      expect(all).toMatch(/\p{Script=Han}/u);
      expect(all).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
    } else if (lang === 'zh-TW') {
      expect(all).not.toMatch(
        /[剑灵伤护术装与顾问录两优齐还个从换选总计叠动仅暂资补会参阶]/u,
      );
    } else if (lang !== 'zh-CN') {
      expect(all).not.toMatch(/\p{Script=Han}/u);
    }
  },
);
