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
import info from './meridian_rules.fixture.json';
import { deriveMeridianCodex, meridianView } from './meridian_codex';
import {
  deriveMeridianCodexAdvisor as advise,
  readMeridianCodexSnapshot,
} from './meridian_codex_advisor';
import MeridianCodexPanel from './MeridianCodexPanel';
import MeridianCodexAdvisorPanel from './MeridianCodexAdvisorPanel';

const languages = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
const prefix = 'games.wendao.meridianCodexAdvisor.';
const base = meridianView({
  info,
  hero: { meridians: {}, realm: 3, essence: 15 },
  res: { stone: 120 },
});
const full = Object.fromEntries(base.specs.map(({ id }) => [id, 3]));

function planQuotes(result) {
  return result.plans.map(({ id, target, steps, cost, missing }) => [
    id,
    target,
    steps,
    cost.stone,
    cost.essence,
    missing.stone,
    missing.essence,
  ]);
}

test('空重数表从零起步，初成和大周天分别扣一次库存，旧版缺省规则等价', () => {
  const result = advise(base);
  expect(result).toMatchObject({ totalLevel: 0, maxLevels: 24, percent: 0 });
  expect(result.nodes.map(({ id }) => id)).toEqual(Object.keys(full));
  expect(planQuotes(result)).toEqual([
    ['rendu', 1, 2, 240, 30, 120, 15],
    ['chongdai', 1, 2, 360, 40, 240, 25],
    ['yinyang', 1, 2, 640, 80, 520, 65],
    ['grand_cycle', 1, 8, 2200, 270, 2080, 255],
  ]);
  expect(result.recommendation).toMatchObject({
    id: 'ren',
    from: 0,
    ready: true,
  });
  const legacy = { ...base };
  delete legacy.resonanceRules;
  expect(advise(legacy)).toEqual(result);
  expect(advise({ ...base, resonanceRules: undefined })).toEqual(result);
});

test('按组内最低重数逐阶补齐，二重收集与三重大成分别试算，不累加同一脉', () => {
  const result = advise({
    ...base,
    levels: { ...full, ren: 2, du: 1, yangqiao: 1 },
    stone: 500,
    essence: 100,
  });
  expect(result).toMatchObject({
    totalLevel: 19,
    maxLevels: 24,
    percent: 79.2,
  });
  expect(planQuotes(result)).toEqual([
    ['all', 2, 2, 880, 115, 380, 15],
    ['rendu', 3, 3, 1220, 165, 720, 65],
    ['yinyang', 3, 2, 1670, 215, 1170, 115],
    ['grand_cycle', 3, 5, 2890, 380, 2390, 280],
  ]);
  expect(result.recommendation).toMatchObject({
    id: 'du',
    from: 1,
    to: 2,
    cost: { stone: 260, essence: 35 },
  });
  expect(
    result.plans[1].gaps.map(({ id, from, to }) => [id, from, to]),
  ).toEqual([
    ['du', 1, 3],
    ['ren', 2, 3],
  ]);
});

test('最后一重只计算阴维脉，境界、斗法和任一材料不足均不能建议立即冲穴', () => {
  const view = {
    ...base,
    levels: { ...full, yinwei: 2 },
    stone: 1500,
    essence: 190,
  };
  const report = advise(view);
  expect(report.plans).toHaveLength(1);
  expect(report.plans[0]).toMatchObject({
    id: 'grand_cycle',
    target: 3,
    locked: false,
    steps: 1,
    cost: { stone: 1500, essence: 190 },
    missing: { stone: 0, essence: 0 },
  });
  expect(report.recommendation.id).toBe('yinwei');
  for (const [change, locked, stone, essence] of [
    [{ realm: 2 }, true, 0, 0],
    [{ inBattle: true }, false, 0, 0],
    [{ stone: 1499 }, false, 1, 0],
    [{ essence: 189 }, false, 0, 1],
    [{ stone: 0, essence: 0 }, false, 1500, 190],
  ]) {
    const blocked = advise({ ...view, ...change });
    expect(blocked.recommendation).toBeNull();
    expect(blocked.plans[0]).toMatchObject({
      locked,
      missing: { stone, essence },
    });
  }
  expect(advise({ ...view, levels: full })).toMatchObject({
    totalLevel: 24,
    percent: 100,
    plans: [],
    recommendation: null,
  });
});

test('优先比较未锁定目标的实际缺口，按图鉴脉序打破平局，不改写冻结快照', () => {
  const view = structuredClone({
    ...base,
    stone: 140,
    essence: 10,
    levels: { ren: 1, chong: 1 },
  });
  view.specs[1].costs[0] = { stone: 20, essence: 80 };
  view.specs[3].costs[0] = { stone: 140, essence: 10 };
  view.specs.reverse();
  view.resonanceRules.reverse();
  const before = structuredClone(view);
  function freeze(value) {
    if (!value || typeof value !== 'object') return;
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  freeze(view);
  const result = advise(view);
  expect(result.plans[0].id).toBe('chongdai');
  expect(result.recommendation.id).toBe('dai');
  expect(advise({ ...view, realm: 0 }).plans[0].id).toBe('rendu');
  expect(
    advise({ ...view, levels: {}, stone: 1000, essence: 300 }).nodes.map(
      ({ id }) => id,
    ),
  ).toEqual(Object.keys(full));
  expect(view).toEqual(before);
});

test('缺少报价、库存、战斗状态或完整规则时不给出免费方案或满阶结论', () => {
  for (const input of [
    undefined,
    null,
    'x',
    [],
    {},
    { specs: [] },
    Object.create(base),
  ]) {
    expect(advise(input)).toBeNull();
  }
  for (const change of [
    { levels: null },
    { levels: [] },
    { levels: { ren: undefined } },
    { levels: { ...full, ren: 4 } },
    { realm: 7 },
    { inBattle: 0 },
    { maxLevel: 2 },
    { specs: base.specs.slice(1) },
    { resonanceRules: [] },
    { resonanceRules: null },
    { resonanceRules: base.resonanceRules.slice(1) },
    { specs: [base.specs[1], ...base.specs.slice(1)] },
  ])
    expect(advise({ ...base, ...change })).toBeNull();
  for (const value of [
    null,
    undefined,
    -1,
    0.5,
    NaN,
    Infinity,
    '3',
    true,
    3n,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    for (const field of ['maxLevel', 'stone', 'essence', 'realm']) {
      expect(advise({ ...base, [field]: value })).toBeNull();
    }
    expect(advise({ ...base, levels: { ...full, ren: value } })).toBeNull();
    const view = structuredClone(base);
    view.specs[0].costs[0].essence = value;
    expect(advise(view)).toBeNull();
    view.specs[0].costs[0].essence = 15;
    view.specs[0].min_realm = value;
    expect(advise(view)).toBeNull();
  }
});

test('拒绝稀疏数组、伪造门槛、多余扣费项和累加溢出', () => {
  for (const damage of [
    (v) => delete v.specs[2],
    (v) => delete v.specs[1].costs[1],
    (v) => delete v.resonanceRules[0],
    (v) => delete v.resonanceRules[3].required[7],
    (v) => {
      v.resonanceRules[0].target = 1;
    },
    (v) => {
      v.resonanceRules[1].required = ['dai', 'dai'];
    },
    (v) => {
      v.resonanceRules[1] = v.resonanceRules[0];
    },
    (v) => {
      v.specs[0].costs[0].stone = 0;
    },
    (v) => {
      v.specs[0].costs[0].coin = 1;
    },
    (v) => {
      v.specs[0].costs[0].stone = Number.MAX_SAFE_INTEGER - 15;
    },
    (v) => {
      v.specs[0].costs.length = 1000000;
    },
  ]) {
    const view = structuredClone(base);
    damage(view);
    expect(advise(view)).toBeNull();
  }
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  expect(advise({ ...base, specs: revoked.proxy })).toBeNull();
  for (const key of ['specs', 'resonanceRules', 'levels']) {
    expect(advise(meridianView({ ...base, [key]: revoked.proxy }))).toBeNull();
  }
});

test('原型字段、数组继承槽位和自带迭代器都不能参与推演', () => {
  const inherited = mock(() => 3);
  const proto = Object.defineProperty({}, 'ren', { get: inherited });
  expect(advise({ ...base, levels: Object.create(proto) })).toBeNull();
  const view = structuredClone(base);
  view.specs[0].costs[0] = Object.create(view.specs[0].costs[0]);
  expect(advise(view)).toBeNull();
  const specs = base.specs.slice();
  specs[Symbol.iterator] = inherited;
  expect(advise({ ...base, specs })).toEqual(advise(base));
  delete specs[0];
  Object.setPrototypeOf(
    specs,
    Object.defineProperty([], '0', { get: inherited }),
  );
  expect(advise({ ...base, specs })).toBeNull();
  expect(inherited).not.toHaveBeenCalled();
});

test('无原型快照可用，图鉴和顾问都不访问原型上的选项、旧数据或加成', () => {
  const view = Object.assign(Object.create(null), base, {
    levels: Object.assign(Object.create(null), { ren: 1, du: 1 }),
  });
  const expected = advise(view);
  expect(expected.totalLevel).toBe(2);
  const inherited = mock(() => {
    throw new Error('inherited data');
  });
  const keys = [
    'effects',
    'hero',
    'rules',
    'damage',
    'cultivate_pct',
    'immediate',
    'resonance',
  ];
  let report;
  let codex;
  try {
    for (const key of keys)
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: inherited,
      });
    report = advise(view);
    codex = deriveMeridianCodex(
      readMeridianCodexSnapshot(view, { effects: true }),
    );
  } finally {
    for (const key of keys) delete Object.prototype[key];
  }
  expect(inherited).not.toHaveBeenCalled();
  expect(report).toEqual(expected);
  expect(codex.resonanceSummary).toEqual({ cultivate_pct: 5 });
  expect(codex.channels[1].next.gain.mods.damage).toBe(6);
});

test('抛错的规则表不能回退旧规则，重复引用的报价和失败的 getter 最多读取一次', () => {
  const fail = mock(() => {
    throw new Error('unreadable');
  });
  expect(
    advise({
      ...base,
      get resonanceRules() {
        return fail();
      },
    }),
  ).toBeNull();
  expect(fail).toHaveBeenCalledTimes(1);
  const view = structuredClone(base);
  const price = mock(() => 120);
  const shared = {
    get stone() {
      return price();
    },
    essence: 15,
  };
  view.specs[0].costs[0] = view.specs[1].costs[0] = shared;
  expect(advise(view).plans[0].cost).toEqual({ stone: 240, essence: 30 });
  expect(price).toHaveBeenCalledTimes(1);
  Object.defineProperty(shared, 'stone', { get: fail });
  expect(advise(view)).toBeNull();
  expect(fail).toHaveBeenCalledTimes(2);
});

test('图鉴输入保留真实零值，异常字段不能经显示用默认值或旧重数恢复为可推演', () => {
  const hero = { meridians: {}, realm: 0, essence: 15 };
  const raw = { info, hero, res: { stone: 120 } };
  const read = (change) =>
    readMeridianCodexSnapshot(meridianView({ ...raw, ...change }), {
      effects: true,
    });
  expect(advise(read({})).recommendation.id).toBe('ren');
  expect(advise(read({ res: { stone: 0 } })).plans[0].missing.stone).toBe(240);
  for (const change of [
    { hero: { ...hero, realm: NaN } },
    { hero: { ...hero, essence: -1 } },
    { hero: { ...hero, meridians: [], meridian_summary: { levels: full } } },
    { res: { stone: Number.MAX_SAFE_INTEGER + 1 } },
    { res: {} },
    { res: { stone: null }, stone: 120 },
    { inBattle: {} },
    { info: { ...info, meridian: { ...info.meridian, max_level: 4 } } },
  ]) {
    const snapshot = read(change);
    expect(deriveMeridianCodex(snapshot).channels).toHaveLength(8);
    expect(advise(snapshot)).toBeNull();
    expect(advise(meridianView(snapshot))).toBeNull();
  }
});

test('图鉴入口只读一次自有字段，抛错或继承的英雄与库存不能生成建议', () => {
  const inherited = mock(() => 120);
  const res = Object.create(
    Object.defineProperty({}, 'stone', { get: inherited }),
  );
  const levels = mock(() => ({ ren: 1 }));
  const hero = { realm: 3, essence: 15, meridians: {} };
  const player = Object.defineProperty({ ...hero }, 'meridians', {
    get: levels,
  });
  expect(advise(meridianView({ info, hero: player, res }))).toBeNull();
  expect(inherited).not.toHaveBeenCalled();
  expect(levels).toHaveBeenCalledTimes(1);
  const fail = mock(() => {
    throw new Error('failed read');
  });
  for (const field of ['battle', 'meridians', 'realm', 'essence']) {
    const broken = Object.defineProperty(
      { ...hero, meridian_summary: { levels: full } },
      field,
      { get: fail },
    );
    expect(
      advise(meridianView({ info, hero: broken, res: { stone: 120 } })),
    ).toBeNull();
    expect(fail).toHaveBeenCalledTimes(1);
    fail.mockClear();
  }
});

test('图鉴兼容自有 rules 包装，拒绝继承、抛错和与单组不一致的总门槛', () => {
  const rules = mock(() => base.resonanceRules);
  const wrapper = Object.defineProperty({ target: 3 }, 'rules', { get: rules });
  const input = { ...base, resonanceRules: wrapper };
  const snapshot = readMeridianCodexSnapshot(input, { effects: true });
  expect(advise(snapshot)).toEqual(advise(base));
  expect(deriveMeridianCodex(snapshot).resonance).toHaveLength(4);
  expect(rules).toHaveBeenCalledTimes(1);
  expect(
    advise({ ...base, resonanceRules: Object.create(wrapper) }),
  ).toBeNull();
  expect(rules).toHaveBeenCalledTimes(1);
  const fail = mock(() => {
    throw new Error('failed read');
  });
  const broken = Object.defineProperty({}, 'rules', { get: fail });
  expect(advise({ ...base, resonanceRules: broken })).toBeNull();
  expect(fail).toHaveBeenCalledTimes(1);
  expect(
    advise({
      ...base,
      resonanceRules: { rules: base.resonanceRules, target: 2 },
    }),
  ).toBeNull();
});

let tree;
let i18n;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(child, lng = 'en', options) {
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
    else tree = create(page, options);
  });
}

const find = (name) =>
  tree.root.findByProps({ 'data-testid': 'meridian-codex-advisor-' + name });
const toggle = () => act(() => find('toggle').props.onClick());

test('刷新移除顾问时，仅在顾问按钮持有焦点时将焦点交回图鉴开关', () => {
  const ownerDocument = { activeElement: null };
  const codexButton = { focus: mock() };
  const advisorButton = { ownerDocument };
  const page = (specs) => <MeridianCodexPanel {...base} specs={specs} />;
  render(page(base.specs), 'en', {
    createNodeMock: ({ props }) => {
      if (props['data-testid'] === 'meridian-codex-toggle') return codexButton;
      if (props['data-testid'] === 'meridian-codex-advisor-toggle')
        return advisorButton;
      return null;
    },
  });
  act(() =>
    tree.root
      .findByProps({ 'data-testid': 'meridian-codex-toggle' })
      .props.onClick(),
  );
  ownerDocument.activeElement = advisorButton;
  toggle();
  render(page(base.specs.slice()));
  expect(codexButton.focus).not.toHaveBeenCalled();
  render(page(base.specs.slice(1)));
  expect(codexButton.focus).toHaveBeenCalledTimes(1);
  ownerDocument.activeElement = null;
  render(page(base.specs));
  render(page([]));
  expect(codexButton.focus).toHaveBeenCalledTimes(1);
});

test('折叠的图鉴和顾问不解构继承的参数，展开时也不采信原型库存', () => {
  const inherited = mock(() => 120);
  const keys = ['stone', 'snapshot', 'toggleRef'];
  const props = { ...base };
  delete props.stone;
  try {
    for (const key of keys)
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: inherited,
      });
    render(<MeridianCodexAdvisorPanel {...props} />);
    render(<MeridianCodexPanel {...props} />);
    expect(inherited).not.toHaveBeenCalled();
    const codex = tree.root.findByProps({
      'data-testid': 'meridian-codex-toggle',
    });
    act(() => codex.props.onClick());
    toggle();
  } finally {
    for (const key of keys) delete Object.prototype[key];
  }
  expect(inherited).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).toContain(
    en.translation[prefix + 'incomplete'],
  );
  expect(find('report').findAllByType('ol')).toHaveLength(0);
});

test('图鉴和顾问直接读取完整翻译键，忽略原型上的同名字段', () => {
  const inherited = mock(() => 'wrong name');
  const levels = Object.assign(Object.create(null), { ren: 1 });
  const keys = ['ren', 'rendu', 'immediate', 'resonance', 'cost'];
  try {
    for (const key of keys)
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: inherited,
      });
    render(<MeridianCodexPanel {...base} levels={levels} />);
    const codex = tree.root.findByProps({
      'data-testid': 'meridian-codex-toggle',
    });
    act(() => codex.props.onClick());
    toggle();
  } finally {
    for (const key of keys) delete Object.prototype[key];
  }
  expect(inherited).not.toHaveBeenCalled();
  expect(find('report').findAllByType('dt')[0].children).toEqual(['Ren']);
  expect(JSON.stringify(tree.toJSON())).not.toContain('wrong name');
});

test('折叠和关闭时更新快照均不读取重数，原生按钮标记开合、控件和标题', () => {
  const read = mock(() => 1);
  const levels = Object.defineProperty({}, 'ren', { get: read });
  render(<MeridianCodexAdvisorPanel {...base} levels={levels} />);
  const button = find('toggle');
  expect(button.type).toBe('button');
  expect(button.props).toMatchObject({
    type: 'button',
    'aria-expanded': false,
  });
  const content = tree.root.findByProps({ id: button.props['aria-controls'] });
  expect(content.props.hidden).toBe(true);
  expect(button.findByType('strong').props.id).toBe(
    find('panel').props['aria-labelledby'],
  );
  for (const icon of button.findAllByType('svg'))
    expect(icon.props['aria-hidden']).toBe(true);
  expect(tree.root.findAllByType('dl')).toHaveLength(0);
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(content.props.hidden).toBe(false);
  expect(button.props['aria-expanded']).toBe(true);
  expect(find('report').findAllByType('dt')).toHaveLength(8);
  expect(find('report').findAllByType('dd')).toHaveLength(8);
  expect(find('panel').findAllByType('button')).toHaveLength(1);
  expect(find('report').findAllByProps({ 'data-priority': true })).toHaveLength(
    1,
  );
  toggle();
  toggle();
  expect(read).toHaveBeenCalledTimes(1);
  toggle();
  render(<MeridianCodexAdvisorPanel {...base} levels={levels} stone={119} />);
  expect(read).toHaveBeenCalledTimes(1);
  toggle();
  expect(read).toHaveBeenCalledTimes(2);
  expect(find('report').findAllByProps({ 'data-priority': true })).toHaveLength(
    0,
  );
});

test('图鉴、顾问共用安全读取，失败时只显示提示，保留原有八脉卡并且不触发任何动作', () => {
  const fail = mock(() => {
    throw new Error('broken quote');
  });
  const action = mock();
  const view = structuredClone(base);
  Object.defineProperty(view.specs[0].costs[0], 'essence', { get: fail });
  const price = mock(() => view.specs[1].costs);
  Object.defineProperty(view.specs[2], 'costs', { get: price });
  render(<MeridianCodexPanel {...view} act={action} />);
  expect(fail).not.toHaveBeenCalled();
  expect(price).not.toHaveBeenCalled();
  const codex = tree.root.findByProps({
    'data-testid': 'meridian-codex-toggle',
  });
  act(() => codex.props.onClick());
  expect(find('toggle').props['aria-expanded']).toBe(false);
  toggle();
  expect(find('report').findAllByType('ol')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain(
    en.translation[prefix + 'incomplete'],
  );
  toggle();
  toggle();
  act(() => codex.props.onClick());
  act(() => codex.props.onClick());
  toggle();
  expect(fail).toHaveBeenCalledTimes(1);
  expect(price).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByType('article')).toHaveLength(8);
  render(<MeridianCodexPanel {...base} act={action} />);
  expect(find('report').findAllByType('dt')).toHaveLength(8);
  expect(tree.root.findAllByType('article')).toHaveLength(8);
  expect(JSON.stringify(tree.toJSON())).toContain('Cultivation +5%');
  act(() => codex.props.onClick());
  expect(tree.root.findAllByType('article')).toHaveLength(0);
  expect(action).not.toHaveBeenCalled();
});

for (const [lng, { translation }] of Object.entries(languages)) {
  test(
    lng + ' 在受保护区后提供完整译文，正常、战斗、满阶和异常状态无回退',
    () => {
      const keys = Object.keys(translation);
      const entries = keys.filter((key) => key.startsWith(prefix));
      expect(entries.sort()).toEqual(
        Object.keys(en.translation)
          .filter((key) => key.startsWith(prefix))
          .sort(),
      );
      for (const key of entries) {
        expect(keys.indexOf(key)).toBeGreaterThan(keys.indexOf('黄忠'));
        const value = translation[key];
        expect(value.trim()).not.toBe('');
        expect((value.match(/{{\w+}}/g) ?? []).sort()).toEqual(
          (en.translation[key].match(/{{\w+}}/g) ?? []).sort(),
        );
        if (lng === 'ja') expect(value).toMatch(/[ぁ-んァ-ン]/);
        if (lng === 'zh-TW')
          expect(value).not.toMatch(
            /[经脉图鉴优冲级贯数顺总灵锁从单额鸣规仅览库战发游戏币带]/,
          );
      }
      const body = () => JSON.stringify(tree.toJSON());
      render(
        <MeridianCodexAdvisorPanel
          {...base}
          levels={{ ...full, du: 1 }}
          stone={260}
          essence={35}
        />,
        lng,
      );
      toggle();
      expect(body()).toContain(translation[prefix + 'title']);
      expect(body()).toContain(i18n.t(prefix + 'milestone', { target: 2 }));
      expect(body()).toContain(
        i18n.t(prefix + 'first', {
          name: translation['wendao.meridianResonance.node.du'],
          level: 2,
          stone: 260,
          essence: 35,
        }),
      );
      expect(body()).toContain(
        i18n.t('games.wendao.meridianAdvisor.shortfall', {
          stone: 480,
          essence: 65,
        }),
      );
      expect(body()).not.toMatch(/wendao\.|{{|}}|NaN|Infinity/);
      for (const [props, key] of [
        [{ ...base, inBattle: true }, prefix + 'battle'],
        [{ ...base, levels: full }, 'wendao.meridianCodex.allMaxed'],
        [{}, prefix + 'incomplete'],
      ]) {
        render(<MeridianCodexAdvisorPanel {...props} />, lng);
        expect(body()).toContain(translation[key]);
        expect(body()).toContain(translation[prefix + 'readOnly']);
        expect(
          find('report').findAllByProps({ 'data-priority': true }),
        ).toHaveLength(0);
        expect(body()).not.toMatch(/wendao\.|{{|}}|NaN|Infinity/);
      }
    },
  );
}

test.each(['en', 'fr'])('%s 不把经脉加成排除的秘境误称为另一处裂隙', (lang) => {
  const { translation } = languages[lang];
  expect(translation[prefix + 'readOnly']).toContain(translation['九幽秘境']);
});
