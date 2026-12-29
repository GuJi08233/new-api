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
import { createInstance } from 'i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import { I18nextProvider } from 'react-i18next';
import BeastBondsPanel from './BeastBondsPanel';
import BeastBondsAdvisorPanel from './BeastBondsAdvisorPanel';
import { deriveBeastBondsAdvisor as advise } from './beast_bonds_advisor';

const dex = { baihu: 3, lu: 1, gui: 1, que: 2, yuan: 1, hu: 3 };
const pair = [
  { id: 1, kind: 'baihu', stage: 2, level: 21, aptitude: 3, bond: 80 },
  { id: 2, kind: 'lu', stage: 0, level: 3, aptitude: 2, bond: 95 },
];
const trio = {
  id: 'element_trio',
  unlocked: false,
  progress: 2,
  target: 3,
  required_kinds: ['baihu', 'lu', 'gui'],
  bonus: { cultivate_pct: 2, feed_exp_pct: 0, travel_pct: 0 },
};
const prefix = 'games.wendao.beastBondsAdvisor.';

test('放生后保留四项永久斗法加成，洞府六项重新计数，未起步和差一只可重叠', () => {
  const hero = {
    beast_dex: dex,
    beasts: [],
    beast_bonds: {
      active_ids: ['element_trio', 'element_full', 'fox_aura', 'sage_chorus'],
      power_pct: 99,
      mods: { damage: 40 },
      summary: { cultivate_pct: 80 },
    },
  };
  const before = structuredClone(hero);
  const { permanent, cultivation } = advise(hero);
  expect(hero).toEqual(before);
  expect(permanent).toMatchObject({
    active: hero.beast_bonds.active_ids,
    count: 4,
    oneAway: 0,
    unstarted: 0,
    total: { power_pct: 55, vigor: 45, damage: 18, regen: 10, focus: 6 },
    priority: [],
  });
  expect(cultivation).toMatchObject({
    active: [],
    count: 6,
    oneAway: 2,
    unstarted: 6,
    total: {},
    blocked: { id: 'element_full', gap: 5, slotLimit: 4 },
  });
  expect(cultivation.priority.map((row) => row.id)).toEqual([
    'fox_aura',
    'awakened_echo',
    'sacred_chorus',
    'element_trio',
    'heart_companions',
  ]);
});

test('任意三种五行灵兽激活图鉴，洞府缺玄龟，孵化中和重复编号都不计入', () => {
  const hero = {
    beasts: [
      ...pair,
      { id: 3, kind: 'que' },
      { id: 4, kind: 'gui', hatch: 100 },
      { id: 4, kind: 'hu' },
    ],
  };
  const { permanent, cultivation } = advise(hero);
  expect(permanent.active).toEqual(['element_trio']);
  expect(permanent.total).toEqual({ vigor: 15, power_pct: 10 });
  expect(permanent.priority.map((r) => [r.id, r.gap])).toEqual([
    ['sage_chorus', 1],
    ['fox_aura', 1],
    ['element_full', 2],
  ]);
  expect(permanent.priority[0].candidates).toEqual([
    'lu',
    'gui',
    'que',
    'yuan',
    'hu',
  ]);
  expect(cultivation.active).toEqual([]);
  expect(cultivation.priority[0]).toMatchObject({
    id: 'element_trio',
    progress: 2,
    gap: 1,
    candidates: ['gui'],
  });
  expect(cultivation.priority.map((r) => r.id)).toEqual([
    'element_trio',
    'heart_companions',
    'sacred_chorus',
    'fox_aura',
    'awakened_echo',
  ]);
});

test('同种不同灵兽可凑成兽和亲密条件，圣兽图鉴按种类计数，觉醒和规则加成单独累计', () => {
  const beasts = [
    ...pair,
    { ...pair[0], id: 3, awaken: 1 },
    { id: 4, kind: 'hu', level: 1, aptitude: 3 },
  ];
  const info = {
    beast_bonds: {
      bonds: [{ id: 'heart_companions', bonus: { feed_exp_pct: 14 } }],
    },
  };
  const { permanent, cultivation } = advise({ beasts }, info);
  expect(permanent.active).toEqual(['fox_aura']);
  expect(permanent.priority.find((r) => r.id === 'sage_chorus').gap).toBe(1);
  expect(cultivation.active).toEqual([
    'fox_aura',
    'sacred_chorus',
    'awakened_echo',
    'heart_companions',
  ]);
  expect(cultivation.total).toEqual({
    travel_pct: 6,
    cultivate_pct: 3,
    feed_exp_pct: 14,
  });
});

test('快照行优先，缺少完整兽苑时不猜具体种类，不把同名实时加成算进永久加成', () => {
  const view = {
    beasts: [],
    beast_bonds: {
      bonds: [
        { ...trio, progress: 3, unlocked: true, bonus: { cultivate_pct: 7 } },
        {
          id: 'awakened_echo',
          target: 1,
          progress: 1,
          unlocked: true,
          bonus: { cultivate_pct: 3 },
        },
        {
          id: 'element_full',
          target: 5,
          progress: 4,
          unlocked: false,
          bonus: { cultivate_pct: 5 },
        },
      ],
      summary: { cultivate_pct: 55 },
    },
  };
  const { permanent, cultivation } = advise(view);
  expect(permanent.active).toEqual([]);
  expect(cultivation.total).toEqual({ cultivate_pct: 10 });
  expect(cultivation.blocked).toMatchObject({ gap: 1, candidates: [] });
  expect(cultivation.priority.some((r) => r.id === 'element_full')).toBe(false);
  const partial = advise({ beast_bonds: { bonds: [trio] } });
  expect(partial.permanent).toBeNull();
  expect(partial.cultivation.count).toBe(6);
  expect(
    advise({ beast_bonds: { active_ids: ['fox_aura'] } }).permanent,
  ).toMatchObject({
    count: 4,
    active: ['fox_aura'],
    priority: [],
    unstarted: 0,
  });
  expect(partial.cultivation.priority[0].candidates).toEqual([]);
});

test('完整快照按六条实时进度盘点，永久图鉴保留另外两种已放生的灵兽', () => {
  const hero = {
    beast_dex: dex,
    beasts: [
      { ...pair[0], awaken: 1 },
      pair[1],
      { id: 3, kind: 'gui', stage: 1, bond: 79 },
      { id: 4, kind: 'hu', stage: 0, bond: 80 },
    ],
    beast_bonds: {
      bonds: [
        { ...trio, progress: 3, unlocked: true },
        {
          id: 'element_full',
          target: 5,
          progress: 3,
          unlocked: false,
          bonus: { cultivate_pct: 5 },
        },
        {
          id: 'fox_aura',
          target: 1,
          progress: 1,
          unlocked: true,
          bonus: { travel_pct: 2 },
        },
        {
          id: 'sacred_chorus',
          target: 2,
          progress: 2,
          unlocked: true,
          bonus: { travel_pct: 4 },
        },
        {
          id: 'awakened_echo',
          target: 1,
          progress: 1,
          unlocked: true,
          bonus: { cultivate_pct: 3 },
        },
        {
          id: 'heart_companions',
          target: 3,
          progress: 3,
          unlocked: true,
          bonus: { feed_exp_pct: 10 },
        },
      ],
    },
  };
  const { permanent, cultivation } = advise(hero);
  expect(permanent.active).toHaveLength(4);
  expect(cultivation.active).toHaveLength(5);
  expect(cultivation.total).toEqual({
    cultivate_pct: 5,
    travel_pct: 6,
    feed_exp_pct: 10,
  });
  expect(cultivation.priority).toEqual([]);
  expect(cultivation.blocked).toMatchObject({
    gap: 2,
    candidates: ['que', 'yuan'],
  });
});

test('旧版 active 行与 active_ids 不重复叠加，也不激活洞府加成', () => {
  const { permanent, cultivation } = advise({
    beasts: [],
    beast_bonds: {
      active_ids: ['element_trio', 'fox_aura'],
      bonds: [
        { id: 'element_trio', progress: 3, target: 3, active: true },
        { id: 'sage_chorus', progress: 1, target: 2, active: false },
      ],
    },
  });
  expect(permanent.total).toEqual({ power_pct: 20, vigor: 15, focus: 6 });
  expect(permanent.priority).toHaveLength(1);
  expect(permanent.priority[0]).toMatchObject({
    id: 'sage_chorus',
    gap: 1,
    candidates: [],
  });
  expect(cultivation.total).toEqual({});
});

test('放生后只剩历史激活编号时，不把已集齐的三种五行灵兽推荐为从零重收', () => {
  const report = advise({
    beasts: [],
    beast_bonds: { active_ids: ['element_trio'] },
  });
  expect(report.permanent.active).toEqual(['element_trio']);
  expect(report.permanent.priority).toEqual([]);
  expect(report.permanent.unstarted).toBe(0);
  expect(report.cultivation.unstarted).toBe(6);
});

test('空快照、稀疏数组、继承字段、撤销代理和自相矛盾的羁绊均不出建议', () => {
  const inherited = mock(() => 'hu');
  const hole = new Array(2);
  hole[0] = pair[0];
  Object.setPrototypeOf(
    hole,
    Object.defineProperty([], '1', { get: inherited }),
  );
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  for (const hero of [
    undefined,
    null,
    false,
    3,
    [],
    {},
    revoked.proxy,
    Object.create({ beasts: pair, beast_dex: dex }),
    { beasts: revoked.proxy },
    { beasts: new Array(2 ** 32 - 1) },
    { beasts: hole },
    { beasts: [Object.create({ id: 3, kind: 'hu' })] },
    {
      beasts: [
        Object.assign(Object.create({ hatch: 123 }), { id: 1, kind: 'hu' }),
      ],
    },
    {
      beast_dex: Object.create(
        Object.defineProperty({}, 'lu', { get: inherited }),
      ),
    },
    { beast_dex: dex, beast_bonds: { active_ids: new Array(2) } },
    { beasts: [], beast_bonds: { active_ids: ['fox_aura', 'fox_aura'] } },
    { beasts: [], beast_bonds: { active_ids: ['element_full'] } },
    { beast_dex: { lu: 1 }, beast_bonds: { active_ids: ['fox_aura'] } },
    {
      beasts: [],
      beast_bonds: {
        active_ids: ['fox_aura'],
        bonds: [{ id: 'fox_aura', active: false, progress: 0, target: 1 }],
      },
    },
    {
      beasts: [],
      beast_bonds: { current_owned_count: 0, bonds: [trio] },
    },
    { beasts: pair, beast_bonds: { bonds: [trio, , trio] } },
    ...[
      [trio, trio],
      [{ ...trio, id: '__proto__' }],
      [{ ...trio, required_kinds: [] }],
      [{ ...trio, required_kinds: ['baihu', , 'gui'] }],
      [{ ...trio, required_kinds: ['baihu', 'lu', 'hu'] }],
      [{ ...trio, unlocked: true }],
      [{ ...trio, active: true }],
      [
        {
          id: 'fox_aura',
          active: true,
          progress: 1,
          target: 1,
          bonus: { travel_pct: 2 },
        },
      ],
      [{ ...trio, progress: 4 }],
      [{ ...trio, target: 5 }],
      [{ ...trio, bonus: { travel_pct: 7 } }],
      [{ ...trio, bonus: Object.create({ cultivate_pct: 9 }) }],
    ].map((bonds) => ({ beasts: pair, beast_bonds: { bonds } })),
  ])
    expect(advise(hero)).toBeNull();
  expect(inherited).not.toHaveBeenCalled();
});

test('畸形数值和强制类型转换不能补齐进度或产生奖励', () => {
  const coerce = mock(() => 1);
  for (const n of [
    null,
    false,
    '1',
    -1,
    0.5,
    NaN,
    Infinity,
    2 ** 53,
    { valueOf: coerce },
  ]) {
    for (const field of [
      'id',
      'hatch',
      'stage',
      'awaken',
      'bond',
      'level',
      'aptitude',
    ]) {
      expect(advise({ beasts: [{ ...pair[0], [field]: n }] })).toBeNull();
    }
    expect(advise({ beast_dex: { hu: n } })).toBeNull();
    for (const field of ['current_owned_count', 'owned_count', 'total_count'])
      expect(advise({ beast_bonds: { bonds: [trio], [field]: n } })).toBeNull();
    for (const field of [
      { progress: n },
      { target: n },
      { bonus: { cultivate_pct: n } },
    ]) {
      expect(
        advise({ beast_bonds: { bonds: [{ ...trio, ...field }] } }),
      ).toBeNull();
    }
  }
  expect(coerce).not.toHaveBeenCalled();
});

test('旧版养成规则中的异常加成和数组空洞不回退为默认推荐', () => {
  const broken = mock(() => {
    throw Error('missing');
  });
  const bonus = Object.defineProperty({}, 'travel_pct', { get: broken });
  const hero = { beasts: [{ id: 1, kind: 'hu', level: 1, aptitude: 2 }] };
  for (const bonds of [
    new Array(2),
    [{}],
    [{ id: 'constructor', bonus: { travel_pct: 2 } }],
    [{ id: 'fox_aura', bonus: { cultivate_pct: 9 } }],
    [{ id: 'fox_aura', bonus: { travel_pct: 2, feed_exp_pct: 5 } }],
    [{ id: 'fox_aura', target: Infinity, bonus: { travel_pct: 2 } }],
    [{ ...trio, required_kinds: ['baihu', , 'gui'] }],
    [
      { id: 'fox_aura', bonus },
      { id: 'sacred_chorus', bonus },
    ],
    [{ id: 'fox_aura', bonus: { travel_pct: 2 ** 53 } }],
  ]) {
    expect(advise(hero, { beast_bonds: { bonds } })).toBeNull();
  }
  expect(broken).toHaveBeenCalledTimes(1);
});

test('旧版画卷回填图鉴和累计奖励时不读取原型上的种类、属性或兽阶', () => {
  const fox = Object.freeze(
    Object.assign(Object.create(null), {
      id: 1,
      kind: 'hu',
      level: 1,
      aptitude: 2,
    }),
  );
  const hero = Object.freeze(
    Object.assign(Object.create(null), { beasts: Object.freeze([fox]) }),
  );
  const inherited = mock(() => {
    throw Error('inherited');
  });
  for (const key of ['hu', 'travel_pct', 'focus', 'level', 'aptitude']) {
    const previous = Object.getOwnPropertyDescriptor(Object.prototype, key);
    let report;
    try {
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: inherited,
      });
      report = advise(hero);
    } finally {
      if (previous) Object.defineProperty(Object.prototype, key, previous);
      else delete Object.prototype[key];
    }
    expect(report.permanent.total).toEqual({ focus: 6, power_pct: 10 });
    expect(report.cultivation.total).toEqual({ travel_pct: 2 });
    expect(inherited).not.toHaveBeenCalled();
  }
});

test('未孵化能缺省等级，已孵化数据不能以零资质或越阶等级激活羁绊', () => {
  const fox = { id: 1, kind: 'hu', stage: 0, level: 1, aptitude: 1 };
  for (const invalid of [{ level: 0 }, { level: 11 }, { aptitude: 0 }])
    expect(advise({ beasts: [{ ...fox, ...invalid }] })).toBeNull();
  const egg = { ...fox, level: 0, hatch: 100 };
  expect(advise({ beasts: [egg] }).permanent.active).toEqual([]);
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

async function language(lang) {
  const locale = await import(`../../../../i18n/locales/${lang}.json`);
  const i18n = createInstance();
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

function render(i18n, child) {
  const page = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const find = (name) =>
  tree.root.findByProps({ 'data-testid': 'beast-bonds-advisor-' + name });
const toggle = () => act(() => find('toggle').props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('画卷与顾问复用快照，展开不触发游戏操作，异常 getter 与别名只读取一次', async () => {
  const i18n = await language('zh-CN');
  const fail = mock(() => {
    throw Error('unavailable');
  });
  const stage = mock(() => 2);
  const beast = Object.defineProperty({ ...pair[0] }, 'stage', { get: stage });
  const beasts = [beast, beast, pair[1]];
  Object.defineProperty(beasts, Symbol.iterator, { get: fail });
  const activeIds = mock(() => []);
  const bonds = mock(() =>
    Object.defineProperty({ bonds: [trio] }, 'active_ids', { get: activeIds }),
  );
  const hero = Object.defineProperty({ beasts }, 'beast_bonds', { get: bonds });
  const send = mock();
  render(i18n, <BeastBondsPanel hero={hero} act={send} />);
  const scroll = tree.root.findByType('details');
  expect(find('toggle').props['aria-expanded']).toBe(false);
  expect(find('toggle').props.type).toBe('button');
  expect(
    tree.root.findByProps({ id: find('toggle').props['aria-controls'] }).props
      .hidden,
  ).toBe(true);
  expect(activeIds).not.toHaveBeenCalled();
  expect(find('panel').findAllByType('button')).toHaveLength(1);
  toggle();
  expect(text(find('report'))).toContain('玄龟');
  expect(find('toggle').props['aria-expanded']).toBe(true);
  toggle();
  toggle();
  expect(tree.root.findByType('details')).toBe(scroll);
  expect(send).not.toHaveBeenCalled();
  for (const read of [bonds, stage, activeIds])
    expect(read).toHaveBeenCalledTimes(1);
  expect(fail).not.toHaveBeenCalled();
  const egg = Object.defineProperty({ id: 3, kind: 'hu' }, 'hatch', {
    get: fail,
  });
  render(i18n, <BeastBondsPanel hero={{ beasts: [egg, egg] }} />);
  expect(text(find('report'))).toBe(i18n.t(prefix + 'unavailable'));
  expect(fail).toHaveBeenCalledTimes(1);
});

test('抛错的数组下标和顶层字段不崩溃，折叠和重开均不重复取值', async () => {
  const i18n = await language('en');
  const fail = mock(() => {
    throw Error('unreadable');
  });
  const beasts = Object.defineProperty([], '0', { get: fail });
  const hero = Object.defineProperty({ beasts }, 'beast_bonds', { get: fail });
  render(i18n, <BeastBondsAdvisorPanel hero={hero} />);
  expect(fail).not.toHaveBeenCalled();
  toggle();
  toggle();
  toggle();
  expect(text(find('report'))).toBe(i18n.t(prefix + 'unavailable'));
  expect(fail).toHaveBeenCalledTimes(2);
});

test('简版兽苑与画卷共享在场计数，重新放生后不把历史羁绊当作洞府收益', async () => {
  const i18n = await language('en');
  const fox = Object.freeze({ id: 1, kind: 'hu' });
  const beasts = Object.freeze([fox]);
  render(i18n, <BeastBondsPanel hero={Object.freeze({ beasts })} />);
  const scroll = tree.root.findByType('details');
  const button = find('toggle');
  const bonus = i18n.t('wendao.beastBonds.bonusTravel', { n: 2 });
  toggle();
  expect(text(scroll)).toContain(i18n.t('wendao.beastBonds.unlocked'));
  expect(
    text(find('report').findAllByProps({ className: 'wd-bba-total' })[1]),
  ).toContain(bonus);
  render(i18n, <BeastBondsPanel hero={{ beasts: [], beast_dex: { hu: 1 } }} />);
  expect(find('toggle')).toBe(button);
  expect(text(scroll)).not.toContain(i18n.t('wendao.beastBonds.unlocked'));
  const totals = find('report').findAllByProps({ className: 'wd-bba-total' });
  expect(text(totals[0])).toContain(
    i18n.t('wendao.beastBonds.bond.fox_aura.name'),
  );
  expect(text(totals[1])).not.toContain(bonus);
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s 七语键位于保护区后，展开、刷新和满图鉴均无缺失翻译',
  async (lang) => {
    const i18n = await language(lang);
    const translation = i18n.getResourceBundle(lang, 'translation');
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(labels).toEqual(
      Object.keys(zhCN.translation).filter((key) => key.startsWith(prefix)),
    );
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    for (const key of labels) {
      const parameters = /{{[^}]+}}/g;
      expect(translation[key].match(parameters)?.sort()).toEqual(
        zhCN.translation[key].match(parameters)?.sort(),
      );
      const label = translation[key].replace(parameters, '');
      expect(label.trim()).not.toBe('');
      if (lang === 'ja')
        expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(label).not.toMatch(
          /[灵兽羁绊与顾问斗图鉴阶计仅预览补齐项后还个战种无资暂额现应级]/u,
        );
    }
    const show = (hero) => render(i18n, <BeastBondsAdvisorPanel hero={hero} />);
    show({ beasts: pair });
    expect(text(find('toggle'))).toBe(i18n.t(prefix + 'title'));
    expect(find('panel').findAllByType('ol')).toHaveLength(0);
    toggle();
    const report = () => text(find('report'));
    expect(report()).toContain(i18n.t(prefix + 'scope'));
    expect(report()).toContain(i18n.t(prefix + 'readOnly'));
    expect(report()).toContain(i18n.t(prefix + 'priority'));
    const states = [report()];
    show({ beast_dex: dex, beasts: [] });
    expect(report()).toContain(
      i18n.t('games.wendao.beastSynergyAdvisor.power', { n: 55 }),
    );
    expect(report()).toContain(
      i18n.t(prefix + 'summary', { active: 4, total: 4, one: 0, zero: 0 }),
    );
    states.push(report());
    show({
      beasts: [],
      beast_bonds: {
        bonds: [{ id: 'sage_chorus', active: false, progress: 1, target: 2 }],
      },
    });
    expect(report()).toContain(i18n.t(prefix + 'sacred'));
    states.push(report());
    expect(states.join(' ')).not.toMatch(
      /wendao\.|[{}]|NaN|Infinity|undefined|\[object/,
    );
    const hero = {
      beasts: [],
      beast_bonds: {
        bonds: [
          { id: 'element_trio', active: false, progress: 2, target: 3 },
          { id: 'sage_chorus', active: false, progress: 1, target: 2 },
        ],
      },
    };
    render(i18n, <BeastBondsPanel hero={hero} />);
    expect(text(tree.root.findByProps({ className: 'cv-room-desc' }))).toBe(
      i18n.t(prefix + 'scope'),
    );
    const scroll = text(tree.root.findByType('details'));
    expect(scroll).toContain(i18n.t('圣兽齐鸣'));
    expect(scroll).toContain(
      i18n.t('games.wendao.beastSynergyAdvisor.anyThree'),
    );
    expect(scroll).not.toContain(
      i18n.t('wendao.beastBonds.bond.element_trio.condition'),
    );
  },
);

test('折叠不解构兽苑，外来快照不能执行 activeIds 或伪造永久激活', async () => {
  const i18n = await language('en');
  const read = mock(() => ({ beasts: pair }));
  const activeIds = mock(() => ['fox_aura']);
  const input = Object.create({
    get hero() {
      return read();
    },
  });
  function Panel() {
    return BeastBondsAdvisorPanel.type(input);
  }
  render(i18n, <Panel />);
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(read).not.toHaveBeenCalled();
  expect(text(find('report'))).toContain(i18n.t(prefix + 'unavailable'));
  expect(advise(null, null, { valid: true, activeIds })).toBeNull();
  expect(activeIds).not.toHaveBeenCalled();
});

test.each(['en', 'fr'])(
  '%s 顾问的秘境与兽苑名称和实际入口一致',
  async (lang) => {
    const i18n = await language(lang);
    expect(i18n.t(prefix + 'scope')).toContain(i18n.t('九幽秘境'));
    expect(i18n.t(prefix + 'limit')).toContain(i18n.t('兽苑'));
  },
);
