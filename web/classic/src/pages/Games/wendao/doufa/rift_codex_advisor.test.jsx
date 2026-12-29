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
import zhCN from '../../../../i18n/locales/zh-CN.json';
import RiftCodexPanel from './RiftCodexPanel';
import RiftCodexAdvisorPanel from './RiftCodexAdvisorPanel';
import { deriveRiftCodex, riftSimulation } from './rift_codex';
import { deriveRiftCodexAdvisor } from './rift_codex_advisor';

function snapshot() {
  const { simulation, blessings, recommendation } = deriveRiftCodex({
    classId: 'ranger',
    history: [{ class: 'ranger', floor: 1, cleared: 0 }],
    floors: 2,
    cleared: 9,
    tribulation: 1,
  });
  return { simulation, blessings, core: recommendation.core, level: 3 };
}

function freezeSnapshot(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value))
    return value;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeSnapshot(child);
  return value;
}

test('冻结图鉴按推荐核心推演四系，仅补到下一档，不修改或重排原始数据', () => {
  const input = freezeSnapshot(structuredClone(snapshot()));
  const report = deriveRiftCodexAdvisor(input);
  expect(report.core).toEqual(['ward', 'balance', 'jade_barrier']);
  expect(report.schools).toEqual([
    {
      tag: 'sword',
      count: 0,
      needTwo: 2,
      needThree: 3,
      suggestions: ['fury', 'edge'],
    },
    {
      tag: 'thunder',
      count: 0,
      needTwo: 2,
      needThree: 3,
      suggestions: ['lotus', 'void_focus'],
    },
    {
      tag: 'vital',
      count: 2,
      needTwo: 0,
      needThree: 1,
      suggestions: ['spring'],
    },
    { tag: 'wind', count: 1, needTwo: 1, needThree: 2, suggestions: ['dash'] },
  ]);
  expect(input).toEqual(snapshot());
  const core = input.blessings.filter(({ id }) =>
    ['edge', 'reach', 'fury'].includes(id),
  );
  const complete = deriveRiftCodexAdvisor({ ...input, core });
  expect(complete.schools[0]).toEqual({
    tag: 'sword',
    count: 3,
    needTwo: 0,
    needThree: 0,
    suggestions: [],
  });
});

test('按试算选择标记当前档，读取同重四档的实际敌人倍率和取整前加成，封顶后不再叠加', () => {
  const input = snapshot();
  const report = deriveRiftCodexAdvisor(input);
  expect(report.floor).toBe(3);
  expect(
    report.levels.map(({ selected, hpPct, dmgPct, bonus }) => [
      selected,
      hpPct,
      dmgPct,
      bonus,
    ]),
  ).toEqual([
    [false, 160, 124, 0],
    [false, 175, 136, 20],
    [false, 190, 148, 40],
    [true, 205, 160, 60],
  ]);
  const capped = deriveRiftCodexAdvisor({
    ...input,
    simulation: riftSimulation(73, 72, 0),
  });
  expect(capped.levels[3]).toMatchObject({
    hpPct: 1000,
    dmgPct: 1000,
    bonus: 60,
  });
});

test('伪造可达标记或范围内的错误倍率也不能生成推演', () => {
  const input = snapshot();
  for (const [cleared, floors] of [
    [2, 2],
    [7, 0],
  ]) {
    const simulation = {
      ...riftSimulation(cleared, floors, 1),
      reachable: true,
    };
    expect(deriveRiftCodexAdvisor({ ...input, simulation })).toBeNull();
  }
  for (const field of ['hpPct', 'dmgPct']) {
    const simulation = structuredClone(input.simulation);
    simulation.byTribulation[0][field]++;
    expect(deriveRiftCodexAdvisor({ ...input, simulation })).toBeNull();
  }
});

test('试算起始劫数与当前比较档独立校验，拒绝非法起始劫数', () => {
  const input = snapshot();
  for (const tribulation of [NaN, Infinity, -1, 4, 1.5, '1']) {
    const simulation = { ...input.simulation, tribulation };
    expect(deriveRiftCodexAdvisor({ ...input, simulation })).toBeNull();
  }
});

test('拒绝不可达组合、非安全整数、缺失或错位的倍率、未知与重复祝福', () => {
  const input = snapshot();
  const { simulation, blessings, core } = input;
  const rows = simulation.byTribulation;
  const withRows = (byTribulation) => ({
    ...input,
    simulation: { ...simulation, byTribulation },
  });
  const withScore = (score) => ({
    ...input,
    blessings: [{ ...blessings[0], score }, ...blessings.slice(1)],
  });
  for (const value of [null, '1', 0.5, -1, NaN, Infinity, 2 ** 53]) {
    expect(deriveRiftCodexAdvisor({ ...input, level: value })).toBeNull();
    expect(deriveRiftCodexAdvisor(withScore(value))).toBeNull();
    expect(
      deriveRiftCodexAdvisor(
        withRows([{ ...rows[0], hpPct: value }, ...rows.slice(1)]),
      ),
    ).toBeNull();
    expect(
      deriveRiftCodexAdvisor({
        ...input,
        simulation: { ...simulation, floors: value },
      }),
    ).toBeNull();
  }
  for (const invalid of [
    null,
    undefined,
    {},
    [],
    Object.create(input),
    { ...input, level: 4 },
    { ...input, simulation: riftSimulation(2, 2, 0) },
    { ...input, simulation: { ...simulation, cleared: 2 ** 53 } },
    withRows(rows.slice(1)),
    withRows([rows[1], rows[0], rows[2], rows[3]]),
    withRows([{ ...rows[0], dmgPct: 1001 }, ...rows.slice(1)]),
    withRows([{ ...rows[0], floors: 3 }, ...rows.slice(1)]),
    withRows([Object.create(rows[0]), ...rows.slice(1)]),
    withRows([rows[0], , rows[2], rows[3]]),
    withScore(101),
    { ...input, core: [core[0], core[0], core[1]] },
    { ...input, core: [core[0], core[1], { id: '__proto__' }] },
    { ...input, core: [core[0], core[1], Object.create(core[2])] },
    { ...input, blessings: new Array(blessings.length) },
    { ...input, blessings: [...blessings, blessings[0]] },
    { ...input, blessings: [blessings[1], ...blessings.slice(1)] },
    {
      ...input,
      blessings: [{ id: 'constructor', score: 90 }, ...blessings.slice(1)],
    },
  ])
    expect(deriveRiftCodexAdvisor(invalid)).toBeNull();
});

test('不取原型槽位或调用快照方法，共用祝福的字段和数组槽只读取一次', () => {
  const input = snapshot();
  const expected = deriveRiftCodexAdvisor(input);
  for (const record of [
    input,
    input.simulation,
    ...input.simulation.byTribulation,
    ...input.blessings,
  ])
    Object.setPrototypeOf(record, null);
  expect(deriveRiftCodexAdvisor(input)).toEqual(expected);
  const inherited = mock(() => input.core[1]);
  const sparse = [input.core[0], , input.core[2]];
  Object.setPrototypeOf(
    sparse,
    Object.defineProperty({}, 1, { get: inherited }),
  );
  expect(deriveRiftCodexAdvisor({ ...input, core: sparse })).toBeNull();
  expect(inherited).not.toHaveBeenCalled();

  const item = input.core[0];
  const id = item.id;
  const readId = mock(() => id);
  const readSlot = mock(() => item);
  const unexpected = mock(() => {
    throw new Error('unexpected method');
  });
  Object.defineProperty(item, 'id', { get: readId });
  Object.defineProperty(input.core, 0, { get: readSlot });
  input.blessings.map = unexpected;
  input.blessings[Symbol.iterator] = unexpected;
  Object.defineProperty(input, 'tiers', { get: unexpected });
  expect(deriveRiftCodexAdvisor(input).core[0]).toBe(id);
  expect(readId).toHaveBeenCalledTimes(1);
  expect(readSlot).toHaveBeenCalledTimes(1);
  expect(unexpected).not.toHaveBeenCalled();
});

test('异常 getter 和失效代理使整份推演不可用，不重试或泄露部分结果', () => {
  for (const [source, key] of [
    [(x) => x, 'level'],
    [(x) => x.simulation, 'reachable'],
    [(x) => x.simulation, 'tribulation'],
    [(x) => x.simulation.byTribulation, 2],
    [(x) => x.simulation.byTribulation[0], 'hpPct'],
    [(x) => x.core, 0],
    [(x) => x.core[0], 'id'],
    [(x) => x.blessings[0], 'score'],
  ]) {
    const input = snapshot();
    const read = mock(() => {
      throw new Error('unreadable');
    });
    Object.defineProperty(source(input), key, { get: read });
    expect(deriveRiftCodexAdvisor(input)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  }
  const broken = Proxy.revocable([], {});
  broken.revoke();
  expect(
    deriveRiftCodexAdvisor({ ...snapshot(), core: broken.proxy }),
  ).toBeNull();
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function mount(element, locale = i18n) {
  act(() => {
    tree = create(<I18nextProvider i18n={locale}>{element}</I18nextProvider>);
  });
  return tree.root;
}

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
const click = (node) => act(() => node.props.onClick());
const byId = (root, id) => root.findByProps({ 'data-testid': id });

test('缺失核心时折叠与展开均不读取原型上的推荐，展开只显示不可用', () => {
  const { core, ...props } = snapshot();
  const inherited = mock(() => core);
  const original = Object.getOwnPropertyDescriptor(Object.prototype, 'core');
  let root;
  try {
    Object.defineProperty(Object.prototype, 'core', {
      configurable: true,
      get: inherited,
    });
    root = mount(<RiftCodexAdvisorPanel {...props} />);
    click(root.findByType('button'));
  } finally {
    if (original) Object.defineProperty(Object.prototype, 'core', original);
    else delete Object.prototype.core;
  }
  expect(inherited).not.toHaveBeenCalled();
  expect(textOf(root)).toContain('暂无有效推演');
  expect(root.findAllByType('dl')).toHaveLength(0);
});

test('折叠零读取，唯一按钮只切换可访问的详情，重开复用快照且不触发任何外部动作', () => {
  const input = snapshot();
  const read = mock(() => true);
  Object.defineProperty(input.simulation, 'reachable', { get: read });
  const action = mock(() => {});
  const root = mount(
    <RiftCodexAdvisorPanel
      {...input}
      onSelect={action}
      onAction={action}
      onStart={action}
      onChange={action}
      onClaim={action}
    />,
  );
  const section = root.findByType('section');
  const toggle = root.findByType('button');
  const body = root.findByProps({ id: toggle.props['aria-controls'] });
  expect(toggle.props.type).toBe('button');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(body.props.hidden).toBe(true);
  expect(body.children).toHaveLength(0);
  expect(read).not.toHaveBeenCalled();
  const title = toggle.findByProps({ id: section.props['aria-labelledby'] });
  expect(textOf(title)).toContain('羁绊补齐建议');
  for (const icon of toggle.findAllByType('svg'))
    expect(icon.props['aria-hidden']).toBe(true);
  click(toggle);
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(body.props.hidden).toBe(false);
  expect(root.findAllByType('button')).toHaveLength(1);
  expect(
    body.findAll((node) =>
      ['a', 'button', 'select', 'input', 'textarea'].includes(node.type),
    ),
  ).toHaveLength(0);
  expect(textOf(body)).toContain('假设集齐推荐核心 · 护心 · 太和 · 玄玉护体');
  expect(textOf(body)).toContain('2 件已齐 · 3 件还差 1 件');
  expect(textOf(body)).toContain('下一档可优先补选 回元');
  expect(textOf(body)).toContain('游戏币不受劫数加成');
  click(toggle);
  expect(body.children).toHaveLength(0);
  click(toggle);
  expect(read).toHaveBeenCalledTimes(1);
  expect(action).not.toHaveBeenCalled();
});

test('折叠时不触发损坏字段，展开失败仅显示不可用，替换快照后恢复', () => {
  const broken = snapshot();
  const read = mock(() => {
    throw new Error('broken score');
  });
  Object.defineProperty(broken.core[0], 'score', { get: read });
  const root = mount(<RiftCodexAdvisorPanel {...broken} />);
  const toggle = root.findByType('button');
  expect(read).not.toHaveBeenCalled();
  click(toggle);
  expect(textOf(root)).toContain('暂无有效推演');
  expect(root.findAllByType('dl')).toHaveLength(0);
  click(toggle);
  click(toggle);
  expect(read).toHaveBeenCalledTimes(1);
  act(() =>
    tree.update(
      <I18nextProvider i18n={i18n}>
        <RiftCodexAdvisorPanel {...snapshot()} />
      </I18nextProvider>,
    ),
  );
  expect(root.findAllByType('dl')).toHaveLength(2);
});

test('只跟随图鉴当前输入和比较档，筛选、原试算结果及游戏币档位不受开关影响', () => {
  const root = mount(
    <RiftCodexPanel
      classId='mage'
      floors={2}
      cleared={9}
      tribulation={1}
      tiers={[{ score: 1, coins: 0.5 }]}
    />,
  );
  click(byId(root, 'rift-codex-toggle'));
  const shield = byId(root, 'rift-codex-category-shield');
  click(shield);
  const panel = byId(root, 'rift-codex-advisor-panel');
  const toggle = byId(root, 'rift-codex-advisor-toggle');
  const preview = root.findByProps({ className: 'wd-rift-codex-loot-preview' });
  const before = textOf(preview);
  expect(toggle.props['aria-expanded']).toBe(false);
  click(toggle);
  const selected = () => textOf(panel.findByProps({ 'aria-current': 'true' }));
  expect(selected()).toContain('一劫（当前试算）');
  expect(textOf(preview)).toBe(before);
  expect(textOf(panel)).toContain('2 件已齐 · 3 件已齐');
  const select = root.findByType('select');
  act(() => select.props.onChange({ currentTarget: { value: '2' } }));
  expect(selected()).toContain('二劫（当前试算）');
  expect(selected()).toContain('生命 190% · 伤害 148%');
  const rows = root
    .findByProps({ className: 'wd-rift-codex-loot-table' })
    .findAllByType('button');
  act(() => rows[3].props.onClick({ currentTarget: { value: '3' } }));
  expect(selected()).toContain('三劫（当前试算）');
  expect(selected()).toContain('道韵与宗门材料 +60%');
  expect(textOf(preview)).toContain('游戏币档位 0.5');
  expect(textOf(panel)).not.toContain('游戏币档位');
  const [floors] = root.findAllByType('input');
  const change = (value) =>
    act(() => floors.props.onChange({ target: { value } }));
  for (const invalid of ['', '9']) {
    change(invalid);
    expect(textOf(panel)).toContain('暂无有效推演');
    expect(panel.findAllByType('dl')).toHaveLength(0);
  }
  change('1');
  expect(textOf(panel)).toContain('第 2 重');
  expect(selected()).toContain('生命 175% · 伤害 148%');
  click(toggle);
  expect(select.props.value).toBe(3);
  expect(floors.props.value).toBe('1');
  expect(shield.props['aria-pressed']).toBe(true);
  expect(root.findAllByProps({ 'data-category': 'shield' })).toHaveLength(3);
});

test.each([
  ['zh-CN', '假设'],
  ['zh-TW', '假設'],
  ['en', 'If '],
  ['fr', 'Si '],
  ['ja', '場合'],
  ['ru', 'Если '],
  ['vi', 'Nếu '],
])(
  '顾问 %s 在保护区后提供完整插值、当地字形及可读的劫数、四系和祝福名',
  async (lang, condition) => {
    const { default: resource } = await import(
      `../../../../i18n/locales/${lang}.json`
    );
    const locale = i18next.createInstance();
    await locale.init({
      lng: lang,
      fallbackLng: false,
      resources: { [lang]: resource },
      interpolation: { escapeValue: false },
    });
    const prefix = 'games.wendao.riftCodexAdvisor.';
    const keys = Object.keys(resource.translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(labels).toHaveLength(12);
    expect(labels).toEqual(
      Object.keys(zhCN.translation).filter((key) => key.startsWith(prefix)),
    );
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    const variables = (value) => (value.match(/{{\w+}}/g) || []).sort();
    for (const key of labels) {
      const value = resource.translation[key];
      expect(variables(value)).toEqual(variables(zhCN.translation[key]));
      const label = value.replace(/{{\w+}}/g, '').trim();
      expect(label.length).toBeGreaterThan(0);
      if (lang === 'ja')
        expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(label).not.toMatch(
          /[韵与门齐设荐伤还敌强数础显戏币试档优补选对较羁绊议暂请战场]/,
        );
      if (!['ja', 'zh-TW', 'zh-CN'].includes(lang))
        expect(label).not.toMatch(/\p{Script=Han}/u);
    }
    const root = mount(<RiftCodexAdvisorPanel {...snapshot()} />, locale);
    click(root.findByType('button'));
    const text = textOf(root);
    expect(resource.translation[prefix + 'core']).toContain(condition);
    for (const tag of ['sword', 'thunder', 'vital', 'wind'])
      expect(text).toContain(locale.t(`wendao.riftSynergy.${tag}`));
    for (const key of ['常境', '三劫', '玄玉护体', '疾风'])
      expect(text).toContain(resource.translation[key]);
    expect(text).not.toMatch(
      /wendao\.|[{}]|NaN|Infinity|undefined|jade_barrier|void_focus/,
    );
    if (lang === 'ja') expect(text).not.toMatch(/[a-z]/i);
    else if (!lang.startsWith('zh-'))
      expect(text).not.toMatch(/\p{Script=Han}/u);
  },
);
