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
import { afterEach, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import ja from '../../../../i18n/locales/ja.json';
import ru from '../../../../i18n/locales/ru.json';
import vi from '../../../../i18n/locales/vi.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import tw from '../../../../i18n/locales/zh-TW.json';
import rules from './meridian_rules.fixture.json';
import { resonanceBonus } from './meridian_codex';
import MeridianResonancePanel from './MeridianResonancePanel';
import MeridianResonanceAdvisorPanel from './MeridianResonanceAdvisorPanel';
import {
  deriveMeridianResonanceAdvisor as advise,
  readMeridianResonance,
} from './meridian_resonance_advisor';

const full = Object.freeze({
  ren: 3,
  du: 3,
  chong: 3,
  dai: 3,
  yangqiao: 3,
  yinqiao: 3,
  yangwei: 3,
  yinwei: 3,
});
const partial = Object.freeze({ ...full, ren: 2, du: 1, dai: 0 });
const prefix = 'games.wendao.meridianResonanceAdvisor.';
const languages = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
let tree;
let i18n;

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(child, lng = 'en') {
  if (!tree) {
    i18n = i18next.createInstance();
    i18n.init({
      lng,
      fallbackLng: false,
      resources: { [lng]: languages[lng] },
      interpolation: { escapeValue: false },
    });
  }
  const page = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const find = (name) =>
  tree.root.findByProps({
    'data-testid': 'meridian-resonance-advisor-' + name,
  });
const toggle = () => act(() => find('toggle').props.onClick());

test('图谱和图鉴共用的加成读取不触发原型 getter 或重复读取数值', () => {
  const inherited = mock(() => {
    throw new Error('polluted');
  });
  const own = mock(() => 7);
  const prototype = Object.defineProperty({}, 'travel_pct', { get: inherited });
  const source = Object.defineProperty(
    Object.create(prototype),
    'cultivate_pct',
    { get: own },
  );
  const broken = mock(() => {
    throw new Error('unreadable effect');
  });
  Object.defineProperty(source, 'basin_pct', { get: broken });
  expect(resonanceBonus(source)).toEqual({ cultivate_pct: 7 });
  expect(broken).toHaveBeenCalledTimes(1);
  expect(inherited).not.toHaveBeenCalled();
  expect(own).toHaveBeenCalledTimes(1);
});

test('键盘和读屏用户无需展开顾问即可读取八脉等级，折叠不渲染报告', () => {
  render(<MeridianResonancePanel hero={{ meridians: partial }} />);
  const chart = tree.root.findByProps({
    'data-testid': 'meridian-resonance-chart',
  });
  const description = chart.findByProps({
    id: chart.props['aria-describedby'],
  });
  for (const [id, level] of Object.entries(partial)) {
    expect(description.children.join('')).toContain(
      en.translation['wendao.meridianResonance.node.' + id] +
        ' ' +
        level +
        '/3',
    );
  }
  expect(tree.root.findAllByType('dt')).toHaveLength(0);
});

test('空档不继承旧共鸣或仅凭汇总显示加成，单组加成与总计一致', () => {
  const meridian_resonance = { summary: { cultivate_pct: 99, travel_pct: 42 } };
  for (const meridians of [{}, { ren: 3, du: 1 }]) {
    const chart = readMeridianResonance({ meridians, meridian_resonance });
    expect(chart.summary).toEqual(meridians.du ? { cultivate_pct: 5 } : {});
    expect(chart.summary).toEqual(chart.sets[0].bonus);
  }
  expect(advise({ meridian_resonance })).toMatchObject({
    canPlan: false,
    active: 0,
    complete: false,
  });
});

test('损坏的主表不会回退到旧满阶表或套装，越界重数不能证明大成', () => {
  const read = mock(() => {
    throw new Error('missing snapshot');
  });
  for (const hero of [
    { meridians: [], meridian_summary: { levels: full } },
    { meridian_summary: null, sheet: { meridian: { levels: full } } },
    Object.defineProperty(
      { sheet: { meridian: { levels: full } } },
      'meridians',
      { get: read },
    ),
    { meridians: { ...full, ren: 4 } },
    { meridians: { ...full, du: undefined } },
  ]) {
    const chart = readMeridianResonance(hero);
    expect(chart.master).toBe(false);
    expect(chart.total_level).toBeLessThan(chart.max_level);
    expect(advise(hero, chart)).toMatchObject({
      canPlan: false,
      complete: false,
      next: null,
    });
    expect(chart.sets[0].stage).not.toBe(2);
  }
  expect(read).toHaveBeenCalledTimes(1);
});

test('仅有套装时拒绝重复、继承、缺失或矛盾的成员、状态与总重数', () => {
  const set = {
    id: 'rendu',
    required: ['ren', 'du'],
    progress: 2,
    stage: 1,
    target: 3,
    state: 'nascent',
    unlocked: true,
  };
  const inherited = ['ren'];
  inherited.length = 2;
  Object.setPrototypeOf(inherited, { 1: 'du' });
  const broken = mock(() => {
    throw new Error('invalid stage');
  });
  const huge = [set];
  huge.length = 2 ** 32 - 1;
  for (const resonance of [
    { sets: [set, set] },
    { sets: huge },
    { sets: [{ ...set, required: ['du', 'du'] }] },
    { sets: [{ ...set, required: inherited }] },
    { sets: [{ ...set, required: ['ren', '__proto__'] }] },
    { sets: [{ ...set, unlocked: false }] },
    { sets: [{ ...set, master: true }] },
    { sets: [Object.defineProperty({ ...set }, 'stage', { get: broken })] },
    { sets: [set], total_level: 3 },
    { sets: [set], total_levels: 0 },
    { sets: [set], total_level: Infinity },
    { sets: [set], total_level: Number.MAX_SAFE_INTEGER + 1 },
    { sets: [set], max_levels: -1 },
    {
      sets: [
        {
          ...set,
          id: 'grand_cycle',
          required: Object.keys(full),
          progress: 3,
          state: 'grand',
          stage: 2,
        },
      ],
      total_level: 24,
    },
  ]) {
    const hero = { meridian_resonance: { total_level: 5, ...resonance } };
    expect(advise(hero)).toMatchObject({
      canPlan: false,
      active: 0,
      complete: false,
      next: null,
    });
  }
  expect(broken).toHaveBeenCalledTimes(1);
});

test('套装汇总只计一次共用经脉，大小周天的最低重与总重必须能同时成立', () => {
  const { sets } = readMeridianResonance({
    meridians: { ...full, yangwei: 1 },
  });
  const resonance = { sets, total_level: 22, max_levels: 24, master: false };
  expect(advise({ meridian_resonance: resonance })).toMatchObject({
    active: 4,
    grand: 3,
    canPlan: false,
    next: null,
  });
  for (const change of [
    { total_level: 19 },
    { total_level: 23 },
    { master: true },
    {
      sets: [
        { ...sets[0], progress: 0, state: 'locked', stage: 0 },
        ...sets.slice(1),
      ],
    },
  ]) {
    expect(
      advise({ meridian_resonance: { ...resonance, ...change } }),
    ).toMatchObject({
      active: 0,
      grand: 0,
      complete: false,
      next: null,
    });
  }
});

test('无节点时损坏的汇总不能被当作新档推荐，重复成员不能覆盖已知八脉的加成', () => {
  for (const meridian_resonance of [
    { total_level: -1 },
    { total_levels: NaN },
    { sets: 'bad' },
    { master: true },
  ]) {
    expect(advise({ meridian_resonance }).next).toBeNull();
  }
  const chart = readMeridianResonance({
    meridians: { ren: 1, du: 1 },
    meridian_resonance: {
      sets: [
        {
          id: 'rendu',
          progress: 1,
          state: 'nascent',
          target: 3,
          required: ['ren', 'ren'],
          bonus: { cultivate_pct: 80 },
        },
      ],
    },
  });
  expect(chart.summary).toEqual({ cultivate_pct: 5 });
});

test('共鸣所需经脉、档位与各档加成匹配服务端规则快照', () => {
  for (const [level, state] of [
    [1, 'nascent'],
    [rules.meridian.max_level, 'grand'],
  ]) {
    const meridians = Object.fromEntries(
      rules.meridian.specs.map(({ id }) => [id, level]),
    );
    const chart = readMeridianResonance({ meridians });
    expect(
      chart.sets.map(({ id, required, target, bonus }) => ({
        id,
        required,
        target,
        bonus,
      })),
    ).toEqual(
      rules.meridian_resonance.rules.map((rule) => ({
        id: rule.id,
        required: rule.required,
        target: rule.target,
        bonus: rule[state],
      })),
    );
  }
});

test('稀疏空档从初成开始，各组同差时按图鉴顺序推荐，不把重数总和当共鸣进度', () => {
  const report = advise({});
  expect(report.active).toBe(0);
  expect(report.grand).toBe(0);
  expect(report.plans.map(({ id, gap }) => [id, gap])).toEqual([
    ['rendu', 2],
    ['chongdai', 2],
    ['yinyang', 2],
    ['grand_cycle', 8],
  ]);
  expect(report.next).toMatchObject({
    state: 'locked',
    next: 'nascent',
    progress: 0,
    goal: 1,
    steps: [
      { id: 'ren', from: 0, to: 1 },
      { id: 'du', from: 0, to: 1 },
    ],
  });
  expect(report.nodes).toHaveLength(8);
  expect(report.nodes[0]).toEqual({
    id: 'ren',
    level: 0,
    active: 0,
    needed: 2,
  });
  expect(report.nodes[7]).toEqual({
    id: 'yinwei',
    level: 0,
    active: 0,
    needed: 1,
  });
});

test('先补最短路线，差额逐脉相加，同一重能同时开启冲带与大周天', () => {
  const report = advise({ meridians: partial });
  expect(report.active).toBe(2);
  expect(report.grand).toBe(1);
  expect(report.next.id).toBe('chongdai');
  expect(report.plans.map(({ id, gap }) => [id, gap])).toEqual([
    ['chongdai', 1],
    ['grand_cycle', 1],
    ['rendu', 3],
    ['yinyang', 0],
  ]);
  for (const plan of report.plans.slice(0, 2))
    expect(plan.steps).toEqual([{ id: 'dai', from: 0, to: 1 }]);
  expect(report.plans[2]).toMatchObject({
    state: 'nascent',
    next: 'grand',
    progress: 1,
    goal: 3,
    steps: [
      { id: 'du', from: 1, to: 3 },
      { id: 'ren', from: 2, to: 3 },
    ],
  });
  expect(report.nodes.find(({ id }) => id === 'dai')).toEqual({
    id: 'dai',
    level: 0,
    active: 0,
    needed: 2,
  });
  expect(advise({ meridians: { ...partial, dai: 1 } }).active).toBe(4);
});

test('大成替换初成，八脉满阶无下一档，散功后以当前稀疏表为准', () => {
  const hero = { meridian_summary: { levels: full } };
  const report = advise(hero);
  expect(report).toMatchObject({
    active: 4,
    grand: 4,
    complete: true,
    next: null,
  });
  expect(report.plans.every((p) => !p.next && !p.gap && !p.steps.length)).toBe(
    true,
  );
  expect(report.nodes.every((node) => node.needed === 0)).toBe(true);
  expect(readMeridianResonance(hero)).toMatchObject({
    summary: {
      cultivate_pct: 20,
      travel_pct: 10,
      feed_exp_pct: 10,
      basin_pct: 10,
    },
    total_level: 24,
    master: true,
  });
  expect(advise({ ...hero, meridians: {} }).active).toBe(0);
});

test('兼容 sheet 与旧档，保留服务端合法加成，缺少节点时不反推补齐路线', () => {
  const set = {
    id: 'rendu',
    stage: 1,
    state: 'nascent',
    progress: 2,
    target: 3,
    required: ['ren', 'du'],
    bonus: { cultivate_pct: 7 },
  };
  const sheet = { meridian_resonance: { total_levels: 5, sets: [set] } };
  expect(advise({ sheet })).toMatchObject({
    active: 1,
    canPlan: false,
    next: null,
    nodes: [],
  });
  const hero = { sheet: { ...sheet, meridian: { levels: { ren: 3, du: 2 } } } };
  expect(readMeridianResonance(hero).summary.cultivate_pct).toBe(7);
  expect(advise(hero).next).toMatchObject({
    id: 'rendu',
    progress: 2,
    gap: 1,
    next: 'grand',
    steps: [{ id: 'du', from: 2, to: 3 }],
  });
});

test('只有加成或等级表损坏时，未知缺口不能显示为零或给出虚构顺序', () => {
  for (const hero of [
    { meridian_resonance: { summary: { cultivate_pct: 5 } } },
    { meridian_summary: { levels: [] } },
    { sheet: { meridian: { levels: 'missing' } } },
  ]) {
    const report = advise(hero);
    expect(report.next).toBeNull();
    expect(report.plans.every((plan) => plan.gap === null)).toBe(true);
  }
});

test('忽略继承字段、未知节点、伪造满阶、错误阶段和异常数组原型', () => {
  const levels = Object.assign(Object.create({ ...full }), { du: 2, other: 3 });
  const sets = [
    {
      id: 'grand_cycle',
      progress: 3,
      stage: 2,
      target: 3,
      state: 'grand',
      master: true,
    },
  ];
  const hero = Object.assign(Object.create({ meridians: full }), {
    meridian_summary: { levels },
    meridian_resonance: {
      sets,
      summary: Object.create({ cultivate_pct: 99 }),
      master: true,
      total_level: Number.MAX_SAFE_INTEGER + 1,
    },
  });
  expect(readMeridianResonance(hero)).toMatchObject({
    master: false,
    summary: {},
    total_level: 2,
  });
  expect(advise(hero).next.steps).toEqual([{ id: 'ren', from: 0, to: 1 }]);
  const forged = Object.create([sets[0]]);
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  for (const list of [
    forged,
    revoked.proxy,
    [null, { id: '__proto__' }],
    'broken',
  ]) {
    expect(advise({ meridian_resonance: { sets: list } }).active).toBe(0);
  }
  expect(advise(revoked.proxy).next).toBeNull();
});

test('不把非有限、负值、小数、字符串或不安全整数当满阶、有效加成或精确缺口', () => {
  for (const bad of [
    Infinity,
    -Infinity,
    NaN,
    -1,
    1.5,
    '3',
    true,
    3n,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    const hero = {
      meridians: { ren: bad, du: 3 },
      meridian_resonance: { total_level: bad, summary: { travel_pct: bad } },
    };
    expect(readMeridianResonance(hero)).toMatchObject({
      total_level: 3,
      summary: {},
      levels: { ren: 0 },
    });
    expect(advise(hero)).toMatchObject({
      active: 0,
      canPlan: false,
      next: null,
    });
  }
});

test('图谱和顾问共用一次安全读取，抛错与重复引用不会二次触发 getter', () => {
  const fail = mock(() => {
    throw new Error('unreadable');
  });
  const count = mock(() => 2);
  const bonus = Object.defineProperty({}, 'cultivate_pct', { get: fail });
  const entry = {
    id: 'rendu',
    target: 3,
    state: 'nascent',
    progress: 2,
    bonus,
    get summary() {
      throw new Error('unused');
    },
  };
  const meridians = Object.defineProperty({ ren: 3 }, 'du', { get: count });
  const readMap = mock(() => meridians);
  const hero = Object.defineProperty(
    {
      meridian_resonance: { sets: [entry, entry], summary: bonus },
    },
    'meridians',
    { get: readMap },
  );
  render(<MeridianResonancePanel hero={hero} />);
  toggle();
  toggle();
  toggle();
  expect(find('report').findAllByType('dt')).toHaveLength(8);
  for (const getter of [fail, count, readMap])
    expect(getter).toHaveBeenCalledTimes(1);
  const broken = Object.defineProperty({}, 'ren', { get: fail });
  expect(advise({ meridians: broken }).next).toBeNull();
  expect(fail).toHaveBeenCalledTimes(2);
});

test('折叠不读取英雄，原生按钮关联报告，父级秒跳与再次展开复用结果，新快照才更新', () => {
  const read = mock(() => partial);
  const hero = Object.defineProperty({}, 'meridians', { get: read });
  function Parent({ second, snapshot }) {
    return (
      <>
        <time>{second}</time>
        <MeridianResonanceAdvisorPanel hero={snapshot} />
      </>
    );
  }
  render(<Parent second={1} snapshot={hero} />);
  const button = find('toggle');
  expect(button.type).toBe('button');
  expect(button.props).toMatchObject({
    type: 'button',
    'aria-expanded': false,
  });
  const region = tree.root.findByProps({ id: button.props['aria-controls'] });
  expect(region.props.hidden).toBe(true);
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(region.props.hidden).toBe(false);
  expect(button.props['aria-expanded']).toBe(true);
  const before = find('report').props;
  render(<Parent second={2} snapshot={hero} />);
  expect(find('report').props).toBe(before);
  toggle();
  toggle();
  expect(read).toHaveBeenCalledTimes(1);
  render(<Parent second={3} snapshot={{ meridians: full }} />);
  expect(JSON.stringify(tree.toJSON())).toContain(
    en.translation[prefix + 'complete'],
  );
  expect(find('report').findAllByType('ol')).toHaveLength(0);
});

for (const [lng, locale] of Object.entries(languages)) {
  test(lng + ' 无回退渲染建议、满阶和缺少明细状态', () => {
    render(
      <MeridianResonanceAdvisorPanel hero={{ meridians: partial }} />,
      lng,
    );
    toggle();
    const body = () => JSON.stringify(tree.toJSON());
    expect(body()).toContain(locale.translation[prefix + 'title']);
    expect(body()).toContain(
      locale.translation['wendao.meridianResonance.set.chongdai'],
    );
    expect(body()).toContain(locale.translation[prefix + 'first']);
    expect(body()).not.toMatch(/wendao\.|{{|}}|NaN|Infinity/);
    for (const [key, hero] of [
      ['complete', { meridians: full }],
      ['incomplete', { meridian_resonance: { total_level: 2 } }],
    ]) {
      render(<MeridianResonanceAdvisorPanel hero={hero} />, lng);
      expect(body()).toContain(locale.translation[prefix + key]);
    }
  });
}

test('伪造或串档的图谱不可替换当前经脉，也不能调用外部集合方法', () => {
  const hero = { meridians: { ren: 1 } };
  const expected = advise(hero);
  const fail = () => {
    throw Error('untrusted chart');
  };
  for (const chart of [
    null,
    {
      get sets() {
        return fail();
      },
    },
    { sets: { filter: fail } },
    readMeridianResonance({ meridians: {} }),
  ])
    expect(advise(hero, chart)).toEqual(expected);
});
