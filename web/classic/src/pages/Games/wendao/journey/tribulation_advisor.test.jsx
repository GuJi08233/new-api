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
import TribulationPanel from './TribulationPanel';
import TribulationAdvisorPanel from './TribulationAdvisorPanel';
import { deriveTribulationAdvisor as advise } from './tribulation_advisor';

const seal = Object.freeze({
  perfect: false,
  stone: 100,
  essence: 4,
  lingzhi: 1,
});
const spring = { key: 'spring', target: 'rooms', n: 3 };
const brew = { key: 'brew', target: 'alchemy' };

function snapshot() {
  return {
    realm: 1,
    view: {
      trials: Array.from({ length: 6 }, () => ({
        step: 0,
        strike: 0,
        temper: 0,
        body_chance: 90,
      })),
      ward_stone: 40,
      ward_bonus: 8,
    },
    prep: {
      realm: 1,
      strike: 1,
      locked: false,
      complete: false,
      grade: 'A',
      readiness: 90,
      resistance: 0,
      hp_margin: 166,
      hp_cap: 600,
      defense_margin: 2,
      defense_cap: 5,
      tips: [{ key: 'steady', target: 'tribulation' }, brew, spring],
    },
    pills: {},
    stone: 27,
  };
}

test('未突破、已得印、等待下一境、六印齐全与补渡旧境各自独立', () => {
  const s = snapshot();
  expect(advise({ realm: 0 })).toEqual({ state: 'locked', realm: 1 });
  s.view.trials[0].seal = seal;
  expect(advise(s)).toEqual({ state: 'locked', realm: 2 });
  s.realm = 6;
  expect(advise({ ...s, selected: 1 })).toEqual({
    state: 'sealed',
    realm: 1,
    next: 2,
  });
  expect(advise(s)).toMatchObject({ state: 'ready', realm: 2, prep: null });
  s.prep = { complete: true, readiness: 100 };
  expect(advise(s).state).toBe('ready');
  for (const trial of s.view.trials) trial.seal = seal;
  expect(advise(s)).toEqual({ state: 'complete' });
});

test('首雷前两种布阵材料独立核算，稳渡优先，同效用丹，缺料时匹配后端建议', () => {
  const s = snapshot();
  s.view.ward_stone = 61;
  s.view.ward_bonus = 4;
  expect(advise(s)).toMatchObject({
    state: 'ready',
    strike: 1,
    chance: 90,
    risk: 10,
    stock: { heal: 0, pillGap: 1, cost: 61, stone: 27, stoneGap: 34, bonus: 4 },
    prep: { hpGap: 434, defenseGap: 3, grade: 'A' },
    order: ['steady', 'brew', 'spring'],
  });
  s.prep.tips = [
    { key: 'brew', target: 'map' },
    { key: 'gather', target: 'map', n: 999 },
    { ...spring, n: 435 },
  ];
  expect(advise(s)).toMatchObject({
    stock: { stoneGap: 34 },
    order: ['steady', 'gather'],
  });
  s.stone = 61;
  expect(advise(s).order).toEqual(['steady', 'stone']);
  s.pills = { heal: 1 };
  s.prep.hp_margin = 600;
  s.prep.defense_margin = 5;
  s.prep.tips = [spring];
  expect(advise(s)).toMatchObject({
    stock: { pillGap: 0, stoneGap: 0 },
    prep: { hpGap: 0, defenseGap: 0 },
    order: ['steady', 'heal'],
  });
});

test('高风险第三雷只认当前硬抗报价，已开劫不可补阵，气血、护心与库存不改变成功率', () => {
  const s = snapshot();
  s.view.trials[0] = { strike: 3, body_chance: 37 };
  Object.assign(s.prep, { strike: 3, readiness: 37, grade: 'C', tips: [] });
  s.stone = Number.MAX_SAFE_INTEGER;
  s.pills = { heal: 7 };
  expect(advise(s)).toMatchObject({
    state: 'active',
    strike: 3,
    risk: 63,
    chance: 37,
    warded: false,
    prep: { grade: 'C' },
    stock: null,
    order: ['steady'],
  });
  s.view.trials[0] = { strike: 3, body_chance: 96, warded: true };
  Object.assign(s.prep, {
    readiness: 96,
    grade: 'S',
    resistance: 8,
    hp_margin: 600,
  });
  expect(advise(s)).toMatchObject({
    chance: 96,
    risk: 4,
    warded: true,
    prep: { grade: 'S', resistance: 8 },
    order: ['steady'],
  });
  for (const chance of [0, 100]) {
    s.view.trials[0] = { strike: 2, body_chance: chance };
    expect(advise(s)).toMatchObject({ chance, risk: 100 - chance, prep: null });
  }
});

test('已布阵只接受与本次避雷阵报价一致的预演，不影响硬抗报价', () => {
  const s = snapshot();
  s.view.trials[0] = { strike: 1, warded: true, body_chance: 98 };
  Object.assign(s.prep, { readiness: 98, grade: 'S' });
  for (const resistance of [undefined, 0, 7, 99]) {
    s.prep.resistance = resistance;
    expect(advise(s)).toMatchObject({
      chance: 98,
      risk: 2,
      prep: null,
      order: ['steady'],
    });
  }
  s.prep.resistance = 8;
  expect(advise(s).prep.resistance).toBe(8);
  s.view.ward_bonus = 101;
  expect(advise(s).prep).toBeNull();
});

test('等待疗伤时不推荐立即开劫，到期后按首雷报价重新筹备', () => {
  const s = snapshot();
  s.view.trials[0].ready_at = 120;
  expect(advise(s)).toMatchObject({ state: 'waiting', order: [] });
  expect(advise({ ...s, waiting: false })).toMatchObject({
    state: 'ready',
    order: ['steady', 'brew', 'spring'],
  });
});

test('拒绝畸形快照、稀疏或超长试炼、伪道印和越界报价，不修剪成可用概率', () => {
  const s = snapshot();
  const trials = s.view.trials;
  const sparse = trials.slice();
  delete sparse[3];
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  const invalid = [
    NaN,
    Infinity,
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    null,
    '1',
    true,
    {},
  ];
  for (const input of [
    null,
    [],
    {},
    revoked.proxy,
    { ...s, realm: 7 },
    { ...s, selected: 2 },
    { ...s, waiting: 'false' },
    { ...s, view: revoked.proxy },
  ])
    expect(advise(input)).toEqual({ state: 'incomplete' });
  for (const bad of [
    null,
    revoked.proxy,
    sparse,
    trials.slice(1),
    [...trials, {}],
  ]) {
    expect(advise({ ...s, view: { trials: bad } })).toEqual({
      state: 'incomplete',
    });
  }
  for (const patch of [
    { strike: 4 },
    { warded: true },
    { warded: 'false' },
    { ready_at: -1 },
    { seal: {} },
    { seal: { ...seal, stone: Infinity } },
    ...[101, ...invalid].map((body_chance) => ({ body_chance })),
  ]) {
    trials[0] = { strike: 0, body_chance: 90, ...patch };
    expect(advise(s)).toEqual({ state: 'incomplete' });
  }
});

test('无效材料或预演不产生筹备加成、负缺口或不可信建议，真实雷次报价保留', () => {
  const s = snapshot();
  const invalid = [
    NaN,
    -Infinity,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    '2',
    null,
    true,
  ];
  for (const bad of invalid) {
    for (const input of [
      { ...s, stone: bad },
      { ...s, pills: { heal: bad } },
      { ...s, view: { ...s.view, ward_stone: bad } },
      { ...s, view: { ...s.view, ward_bonus: bad } },
    ]) {
      expect(advise(input)).toMatchObject({
        chance: 90,
        stock: null,
        order: ['steady', 'spring'],
      });
    }
  }
  for (const patch of [{ ward_bonus: 101 }, { ward_stone: 0 }])
    expect(advise({ ...s, view: { ...s.view, ...patch } }).stock).toBeNull();
  for (const patch of [
    { readiness: 101 },
    { readiness: NaN },
    { grade: '__proto__' },
    { defense_margin: 6 },
    { hp_cap: Infinity },
    { hp_margin: -1 },
    { realm: 2 },
    { strike: 2 },
    { locked: true },
    { resistance: 101 },
  ]) {
    expect(advise({ ...s, prep: { ...s.prep, ...patch } })).toMatchObject({
      chance: 90,
      prep: null,
      order: ['steady', 'gather'],
    });
  }
});

test('仅读自身属性，原型上的物品、道印、雷次、数组槽位和提示不生效', () => {
  const inherited = mock(() => {
    throw new Error('polluted');
  });
  const s = snapshot();
  s.pills = Object.create({
    get heal() {
      return inherited();
    },
  });
  Object.setPrototypeOf(s.view.trials[0], {
    get seal() {
      return inherited();
    },
    warded: true,
  });
  s.prep.tips = [
    Object.create(brew),
    { key: 'constructor', target: 'rooms', n: 3 },
  ];
  expect(advise(s)).toMatchObject({
    warded: false,
    order: ['steady', 'gather'],
  });
  const trials = s.view.trials;
  delete trials[1];
  Object.setPrototypeOf(trials, {
    get 1() {
      return inherited();
    },
  });
  expect(advise(s)).toEqual({ state: 'incomplete' });
  expect(advise(Object.create(s))).toEqual({ state: 'incomplete' });
  expect(inherited).not.toHaveBeenCalled();
});

test('共享对象的 getter 仅求值一次，异常 getter 或代理陷阱安全退出', () => {
  const s = snapshot();
  const readSeal = mock(() => null);
  const readChance = mock(() => 90);
  const readTip = mock(() => 'brew');
  const trial = Object.freeze({
    get seal() {
      return readSeal();
    },
    get body_chance() {
      return readChance();
    },
    strike: 0,
  });
  const tip = Object.freeze({
    get key() {
      return readTip();
    },
    target: 'alchemy',
  });
  s.view.trials = Object.freeze(Array(6).fill(trial));
  s.prep.tips = Object.freeze([tip, tip, tip]);
  expect(advise(Object.freeze(s)).order).toEqual(['steady', 'brew']);
  for (const read of [readSeal, readChance, readTip])
    expect(read).toHaveBeenCalledTimes(1);
  const fail = mock(() => {
    throw new Error('broken snapshot');
  });
  for (const input of [
    {
      ...s,
      get view() {
        return fail();
      },
    },
    {
      ...s,
      pills: {
        get heal() {
          return fail();
        },
      },
    },
    { ...s, prep: new Proxy(s.prep, { getOwnPropertyDescriptor: fail }) },
  ]) {
    fail.mockClear();
    expect(advise(input)).toEqual({ state: 'incomplete' });
    expect(fail).toHaveBeenCalledTimes(1);
  }
});

const languages = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
const prefix = 'games.wendao.tribulationAdvisor.';
let tree;
let i18n;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(child, lng = 'zh-CN') {
  if (!tree) {
    i18n = i18next.createInstance();
    i18n.init({
      lng,
      resources: { [lng]: languages[lng] },
      interpolation: { escapeValue: false },
      fallbackLng: false,
    });
  }
  const element = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
}

const find = (part) =>
  tree.root.findByProps({ 'data-testid': 'tribulation-advisor-' + part });
const toggle = () => act(() => find('toggle').props.onClick());

function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

test('默认折叠不读快照，按需派生且复用，快照变化只在再次展开时读取', () => {
  const s = snapshot();
  const get = mock(() => s.view.trials);
  const view = {
    ...s.view,
    get trials() {
      return get();
    },
  };
  const panel = (stone) => (
    <TribulationAdvisorPanel {...s} view={view} stone={stone} />
  );
  render(panel(27));
  const button = find('toggle');
  const body = tree.root.findByProps({ id: button.props['aria-controls'] });
  expect(button.type).toBe('button');
  expect(button.props.type).toBe('button');
  expect(button.props['aria-expanded']).toBe(false);
  expect(body.props.hidden).toBe(true);
  expect(get).not.toHaveBeenCalled();
  toggle();
  expect(button.props['aria-expanded']).toBe(true);
  expect(body.props.hidden).toBe(false);
  expect(content(find('report'))).toContain('还差 13');
  const previous = find('report').props;
  render(panel(27));
  expect(find('report').props).toBe(previous);
  toggle();
  toggle();
  expect(get).toHaveBeenCalledTimes(1);
  toggle();
  render(panel(40));
  expect(get).toHaveBeenCalledTimes(1);
  toggle();
  expect(get).toHaveBeenCalledTimes(2);
  expect(content(find('report'))).toContain('足够布阵');
  expect(tree.root.findAllByType('button')).toHaveLength(1);
});

test('父面板切换目标境界后采用对应雷次和报价，屏蔽旧预演，心跳不重绘且不执行游戏操作', () => {
  const s = snapshot();
  s.realm = 2;
  s.view.trials[1] = { strike: 3, body_chance: 72, temper: 3, step: 3 };
  const send = mock();
  const panel = (now) => (
    <TribulationPanel {...s} now={now} act={send} onGo={send} />
  );
  render(panel(100));
  toggle();
  const before = find('report').props;
  render(panel(101));
  expect(find('report').props).toBe(before);
  expect(content(find('report'))).toContain('备战评级 A');
  act(() =>
    tree.root.findByProps({ 'aria-label': '金丹紫电劫' }).props.onClick(),
  );
  const text = content(find('report'));
  expect(text).toContain('金丹紫电劫');
  expect(text).toContain('第三雷');
  expect(text).toContain('72%');
  expect(text).toContain('28%');
  expect(text).not.toContain('备战评级');
  expect(text).not.toContain('回春丹');
  expect(send).not.toHaveBeenCalled();
});

test('父面板和顾问共享一次快照读取，折叠和心跳不提前查询硬抗报价', () => {
  const s = snapshot();
  const trial = s.view.trials[0];
  const seal = mock(() => null);
  const chance = mock(() => 93);
  Object.assign(trial, { step: 2, strike: 2, warded: true });
  Object.defineProperties(trial, {
    seal: { get: seal },
    body_chance: { get: chance },
  });
  const trials = mock(() => Array(6).fill(trial));
  Object.defineProperty(s.view, 'trials', { get: trials });
  const panel = (now) => <TribulationPanel {...s} now={now} />;
  render(panel(1));
  render(panel(2));
  expect(chance).not.toHaveBeenCalled();
  toggle();
  expect(content(find('report'))).toContain('93%');
  act(() =>
    tree.root.findByProps({ className: 'jn-thunder-heading' }).props.onClick(),
  );
  render(panel(3));
  expect(content(tree.root.findByProps({ 'data-prep': 'body' }))).toContain(
    '93%',
  );
  for (const read of [seal, chance, trials])
    expect(read).toHaveBeenCalledTimes(1);
});

test('父面板忽略继承的道印、冷却和丹药，拒绝原型上的试炼槽位', () => {
  const s = snapshot();
  const fail = mock(() => {
    throw new Error('polluted');
  });
  Object.setPrototypeOf(s.view.trials[0], {
    get seal() {
      return fail();
    },
    ready_at: 300,
  });
  s.pills = Object.create({ heal: 9 });
  render(<TribulationPanel {...s} now={100} />);
  toggle();
  expect(content(find('report'))).toContain('回春丹 0 / 1');
  expect(find('report').findAllByType('ol')).toHaveLength(1);
  act(() =>
    tree.root.findByProps({ className: 'jn-thunder-heading' }).props.onClick(),
  );
  expect(tree.root.findByProps({ 'data-prep': 'heal' }).props.disabled).toBe(
    true,
  );
  const trials = s.view.trials.slice();
  delete trials[2];
  Object.setPrototypeOf(trials, {
    get 2() {
      return fail();
    },
  });
  render(<TribulationPanel {...s} view={{ ...s.view, trials }} now={101} />);
  expect(tree.toJSON()).toBeNull();
  expect(fail).not.toHaveBeenCalled();
});

test('父面板不在渲染中调用快照提供的数组方法，异常 getter 不重试或崩溃', () => {
  const s = snapshot();
  const fail = mock(() => {
    throw new Error('broken');
  });
  s.view.trials.some = fail;
  s.view.trials.map = fail;
  Object.defineProperty(s.view.trials[0], 'body_chance', { get: fail });
  render(<TribulationPanel {...s} now={100} />);
  expect(fail).not.toHaveBeenCalled();
  toggle();
  expect(content(find('report'))).toContain(i18n.t(prefix + 'incomplete'));
  render(<TribulationPanel {...s} now={101} />);
  expect(fail).toHaveBeenCalledTimes(1);
  const view = {
    get trials() {
      return fail();
    },
  };
  render(<TribulationPanel {...s} view={view} now={102} />);
  render(<TribulationPanel {...s} view={view} now={103} />);
  expect(tree.toJSON()).toBeNull();
  expect(fail).toHaveBeenCalledTimes(2);
});

test('错境预演不读取详情，过期的阵法加成不显示在预演卡或顾问中', () => {
  const s = snapshot();
  s.realm = 2;
  const stale = mock(() => {
    throw new Error('stale');
  });
  const prep = {
    realm: 2,
    get grade() {
      return stale();
    },
  };
  render(<TribulationPanel {...s} prep={prep} now={100} />);
  toggle();
  expect(stale).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ className: 'jn-prep' })).toHaveLength(0);
  expect(content(find('report'))).not.toContain('备战评级');

  s.view.trials[0] = { strike: 1, step: 1, body_chance: 98, warded: true };
  Object.assign(s.prep, { readiness: 98, grade: 'S', resistance: 7 });
  render(<TribulationPanel {...s} now={101} />);
  act(() =>
    tree.root.findByProps({ 'aria-label': '筑基青霄劫' }).props.onClick(),
  );
  expect(tree.root.findAllByProps({ className: 'jn-prep' })).toHaveLength(0);
  expect(content(find('report'))).toContain('98%');
  expect(content(find('report'))).toContain('2%');
  expect(content(find('report'))).not.toContain('备战评级');
});

test('畸形操作序号、时间或概率不产生可执行报价，不强制转换快照对象', () => {
  const valueOf = mock(() => {
    throw new Error('coercion');
  });
  for (const patch of [
    { step: Number.MAX_SAFE_INTEGER + 1 },
    { step: -1 },
    { body_chance: 101 },
    { body_chance: { valueOf } },
    { ready_at: { valueOf } },
    { ready_at: 1 },
  ]) {
    const s = snapshot();
    Object.assign(s.view.trials[0], { strike: 1, ...patch });
    render(<TribulationPanel {...s} now={100} />);
    const heading = tree.root.findByProps({ className: 'jn-thunder-heading' });
    if (!heading.props['aria-expanded']) act(() => heading.props.onClick());
    expect(
      tree.root.findAllByProps({ className: 'jn-thunder-rite' }),
    ).toHaveLength(0);
  }
  expect(valueOf).not.toHaveBeenCalled();
});

test.each(Object.keys(languages))(
  '%s 所有状态均使用本地文案，无缺键或残留插值',
  (lang) => {
    const s = snapshot();
    render(<TribulationAdvisorPanel {...s} />, lang);
    expect(content(find('toggle'))).toBe(
      languages[lang].translation[prefix + 'title'],
    );
    toggle();
    const report = (props) => {
      render(<TribulationAdvisorPanel {...props} />, lang);
      const text = content(find('report'));
      expect(text).not.toMatch(/wendao\.|[{}]|NaN|Infinity|undefined|\[object/);
      expect(text).toContain(i18n.t(prefix + 'readOnly'));
      return text;
    };
    expect(report(s)).toContain(i18n.t(prefix + 'short', { n: 13 }));
    expect(report({ ...s, realm: 0 })).toContain(
      i18n.t('wendao.tribulationPrep.locked'),
    );
    expect(report({ ...s, view: {} })).toContain(i18n.t(prefix + 'incomplete'));
    expect(report({ ...s, waiting: true })).toContain(
      i18n.t(prefix + 'recovery'),
    );
    expect(report({ ...s, pills: { heal: 1 } })).toContain(
      i18n.t('wendao.tribulationPrep.tip.heal', { bonus: 8 }),
    );
    expect(report({ ...s, stone: 40 })).toContain(
      i18n.t('wendao.tribulationPrep.tip.stone', { n: 40, bonus: 8 }),
    );
    expect(report({ ...s, prep: null })).toContain(
      i18n.t('wendao.tribulationPrep.tip.gather', { n: 13 }),
    );
    const active = {
      ...s,
      view: {
        ...s.view,
        trials: [{ strike: 1, body_chance: 90 }, ...s.view.trials.slice(1)],
      },
    };
    expect(report(active)).toContain(i18n.t(prefix + 'unwarded'));
    const warded = {
      ...s,
      prep: { ...s.prep, resistance: 8, readiness: 98, grade: 'S' },
      view: {
        ...s.view,
        trials: [
          { strike: 1, body_chance: 98, warded: true },
          ...s.view.trials.slice(1),
        ],
      },
    };
    expect(report(warded)).toContain(i18n.t(prefix + 'included', { n: 8 }));
    const sealed = {
      ...s,
      realm: 2,
      selected: 1,
      view: { ...s.view, trials: [{ seal }, ...s.view.trials.slice(1)] },
    };
    expect(report(sealed)).toContain(i18n.t('wendao.tribulation.realm.2'));
    const complete = {
      ...s,
      realm: 6,
      view: { trials: Array(6).fill({ seal }) },
    };
    expect(report(complete)).toContain(
      i18n.t('wendao.tribulationPrep.complete'),
    );
  },
);
