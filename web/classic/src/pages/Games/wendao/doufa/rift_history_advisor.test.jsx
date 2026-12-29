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
import { afterEach, beforeAll, expect, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import RiftHistoryPanel from './RiftHistoryPanel';
import { deriveRiftHistoryAdvisor } from './rift_history_advisor';

const stopped = Object.freeze({
  at: 100,
  class: 'mage',
  floor: 1,
  cleared: 2,
  crystals: 4,
  synergies: Object.freeze([]),
  abandoned: false,
  won: false,
});
const win = Object.freeze({
  at: 101,
  class: 'ranger',
  floor: 2,
  cleared: 8,
  crystals: 39,
  synergies: Object.freeze(['sword', 'wind']),
  abandoned: false,
  won: true,
});
const retreat = Object.freeze({
  ...win,
  abandoned: true,
  won: false,
});

test('按结算标记统计通关率，撤退只计入总局数和纪录，止步频次不含撤退', () => {
  const history = Object.freeze([
    stopped,
    { ...win, at: 104, cleared: 13 },
    { ...stopped, at: 102 },
    { ...retreat, at: 103, floor: 3 },
    win,
  ]);
  expect(deriveRiftHistoryAdvisor(history)).toEqual({
    total: 5,
    won: 2,
    stopped: 2,
    retreats: 1,
    rate: 40,
    bestFloor: 3,
    bestRooms: 13,
    commonStop: { floor: 1, count: 2 },
    trend: { previous: 50, recent: 50 },
    advice: 'compare',
  });
});

test('同秒结算保留不同战报与写入顺序，完全重复的对象和副本只计一次', () => {
  const copy = { ...win, synergies: [...win.synergies] };
  expect(
    deriveRiftHistoryAdvisor([win, copy, win, retreat, stopped]),
  ).toMatchObject({
    total: 3,
    rate: 33,
    won: 1,
    stopped: 1,
    retreats: 1,
    trend: null,
  });
  const runs = [
    win,
    { ...win, synergies: [] },
    retreat,
    { ...retreat, class: 'mage' },
  ];
  expect(deriveRiftHistoryAdvisor(runs).trend).toEqual({
    previous: 0,
    recent: 100,
  });
  expect(deriveRiftHistoryAdvisor(runs.reverse()).trend).toEqual({
    previous: 100,
    recent: 0,
  });
});

test('以战史展示的羁绊集合去重，乱序、重复和未知标签不额外计胜', () => {
  const tags = Object.freeze(['wind', 'sword', 'wind', 'unknown']);
  const history = Object.freeze([
    win,
    Object.freeze({ ...win, synergies: tags }),
    Object.freeze({ ...win, synergies: ['thunder'] }),
    stopped,
  ]);
  expect(deriveRiftHistoryAdvisor(history)).toMatchObject({
    total: 3,
    won: 2,
    rate: 67,
    trend: null,
  });
});

test('只比较去重后最近四局，撤退计入对应两局的分母', () => {
  const history = Object.freeze([
    stopped,
    { ...win, at: 104 },
    { ...retreat, at: 103 },
    { ...win, at: 102 },
    win,
  ]);
  expect(deriveRiftHistoryAdvisor(history)).toMatchObject({
    rate: 60,
    retreats: 1,
    stopped: 1,
    trend: { previous: 100, recent: 50 },
  });
});

test('常见止步重数并列取最近一局，不以重数反推通关，也不读取第五局之外的数据', () => {
  const history = [
    stopped,
    { ...stopped, at: 101, floor: 2 },
    null,
    null,
    null,
  ];
  let extraReads = 0;
  Object.defineProperty(history, 5, {
    get() {
      extraReads++;
      return win;
    },
  });
  expect(deriveRiftHistoryAdvisor(history)).toMatchObject({
    total: 2,
    rate: 0,
    commonStop: { floor: 2, count: 1 },
  });
  expect(extraReads).toBe(0);
});

test('空战史和畸形行不产生虚假胜负、非有限百分比或不安全纪录', () => {
  for (const input of [null, undefined, {}, 'abc', [], [null, 1, [], {}]]) {
    expect(deriveRiftHistoryAdvisor(input)).toBeNull();
  }
  for (const field of ['at', 'floor', 'cleared', 'crystals']) {
    for (const value of [-1, 0.5, NaN, Infinity, 2 ** 53, '1', null]) {
      expect(deriveRiftHistoryAdvisor([{ ...win, [field]: value }])).toBeNull();
    }
  }
  for (const invalid of [
    { floor: 0 },
    { class: '__proto__' },
    { class: 'constructor' },
    { won: 'true' },
    { abandoned: 1 },
    { abandoned: true, won: true },
    { synergies: {} },
    { synergies: [null] },
  ]) {
    expect(
      deriveRiftHistoryAdvisor([{ ...win, ...invalid }, stopped]),
    ).toMatchObject({
      total: 1,
      rate: 0,
      bestFloor: 1,
    });
  }
  expect(
    deriveRiftHistoryAdvisor([
      { ...stopped, cleared: 0, crystals: 0, synergies: null },
    ]),
  ).toMatchObject({ total: 1, bestRooms: 0 });
});

test('只读取自有数组槽位和字段，不触发原型 getter 或快照提供的方法', () => {
  let reads = 0;
  const inherited = {
    get won() {
      reads++;
      return true;
    },
  };
  const row = Object.setPrototypeOf({ ...win }, inherited);
  const history = [row, , Object.create(win), stopped];
  Object.setPrototypeOf(history, {
    get 1() {
      reads++;
      return win;
    },
  });
  history.slice = () => {
    throw new Error('unexpected slice');
  };
  delete row.won;
  expect(deriveRiftHistoryAdvisor(history)).toMatchObject({
    total: 1,
    rate: 0,
  });
  expect(reads).toBe(0);
});

test('数组槽位读取失败不影响相邻行，共用羁绊数组只读取一次', () => {
  let slotReads = 0;
  let tagReads = 0;
  const synergies = [];
  Object.defineProperty(synergies, 0, {
    get() {
      tagReads++;
      return 'wind';
    },
  });
  const history = [{ ...win, synergies }, null, { ...retreat, synergies }];
  Object.defineProperty(history, 1, {
    get() {
      slotReads++;
      throw new Error('bad slot');
    },
  });
  expect(deriveRiftHistoryAdvisor(history)).toMatchObject({
    total: 2,
    rate: 50,
    retreats: 1,
    commonStop: null,
  });
  expect(slotReads).toBe(1);
  expect(tagReads).toBe(1);
});

test('羁绊回指战史时跳过循环行，不重读战史的异常槽位', () => {
  let reads = 0;
  const history = [];
  Object.defineProperty(history, 0, {
    get() {
      reads++;
      throw new Error('bad slot');
    },
  });
  history.push({ ...win, synergies: history }, stopped);
  expect(deriveRiftHistoryAdvisor(Object.freeze(history))).toMatchObject({
    total: 1,
    won: 0,
    stopped: 1,
  });
  expect(reads).toBe(1);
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

function mount(history) {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <RiftHistoryPanel history={history} />
      </I18nextProvider>,
    );
  });
  return tree.root;
}

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

test('战史和复盘共用一次读取，异常 getter 只跳过损坏的战报，折叠可卸载报告', () => {
  const reads = {};
  const row = {};
  for (const [field, value] of Object.entries(win)) {
    Object.defineProperty(row, field, {
      get() {
        reads[field] = (reads[field] ?? 0) + 1;
        return value;
      },
    });
  }
  let errors = 0;
  const broken = {
    ...stopped,
    get floor() {
      errors++;
      throw new Error('bad floor');
    },
  };
  const history = [broken, broken, row, row, stopped];
  const root = mount(history);
  expect(reads).toEqual({});
  act(() => root.findByType('button').props.onClick());
  expect(root.findAllByType('li')).toHaveLength(3);
  const toggle = root.findByProps({
    'data-testid': 'rift-history-advisor-toggle',
  });
  const body = root.findByProps({ id: toggle.props['aria-controls'] });
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(body.props.hidden).toBe(true);
  expect(textOf(body)).toBe('');
  act(() => toggle.props.onClick());
  expect(body.props.hidden).toBe(false);
  expect(textOf(body)).toContain('50%');
  expect(textOf(body)).toContain('对比止步局与通关局');
  act(() => toggle.props.onClick());
  expect(textOf(body)).toBe('');
  expect(errors).toBe(1);
  for (const field of Object.keys(win)) expect(reads[field], field).toBe(1);
});

test('收起再展开战史复用同一快照，替换战史后列表和复盘一起更新', () => {
  let reads = 0;
  const history = Object.freeze([
    {
      ...win,
      get won() {
        if (++reads > 1) throw new Error('read twice');
        return true;
      },
    },
  ]);
  const root = mount(history);
  const log = root.findByType('button');
  act(() => log.props.onClick());
  act(() => log.props.onClick());
  act(() => log.props.onClick());
  expect(reads).toBe(1);
  expect(textOf(root.findByType('li'))).toContain('通关');
  const toggle = root.findByProps({
    'data-testid': 'rift-history-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  const body = root.findByProps({ id: toggle.props['aria-controls'] });
  expect(textOf(body)).toContain('100%');
  act(() => {
    tree.update(
      <I18nextProvider i18n={i18n}>
        <RiftHistoryPanel history={[retreat]} />
      </I18nextProvider>,
    );
  });
  expect(textOf(root.findByType('li'))).toContain('撤退');
  expect(textOf(body)).toContain('通关 0 · 止步 0 · 撤退 1');
});

test.each([
  ['空战史', [], ['暂无可复盘的秘境战报']],
  ['全通关', [win], ['100%', '全部通关', '有 4 局战报后']],
  ['撤退', [retreat], ['撤退也计入总局数', '止步 0']],
  ['止步', [stopped], ['第 1 重，共 1 次', '对照下方流派指南']],
  [
    '近期通关率提升',
    [{ ...win, at: 104 }, { ...win, at: 103 }, retreat, stopped],
    ['此前两局 0% → 最近两局 100%', '通关 2 · 止步 1 · 撤退 1'],
  ],
])('复盘按实际战报显示提示 · %s', (_, history, fragments) => {
  const root = mount(history);
  act(() => root.findByType('button').props.onClick());
  const toggle = root.findByProps({
    'data-testid': 'rift-history-advisor-toggle',
  });
  act(() => toggle.props.onClick());
  const text = textOf(root.findByProps({ id: toggle.props['aria-controls'] }));
  for (const fragment of fragments) expect(text).toContain(fragment);
  expect(text).not.toMatch(/NaN|Infinity|undefined|games\.wendao|{{/);
});
