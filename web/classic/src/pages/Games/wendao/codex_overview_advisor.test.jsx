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
import { expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import ja from '../../../i18n/locales/ja.json';
import { getCodexCategoryNames, getCodexText } from './journey/text';
import { CODEX_TARGETS } from './journey/codex_targets';
import {
  deriveCodexOverviewAdvisor as derive,
  readCodexItems,
  readCodexOverview,
} from './codex_overview_advisor';
import CodexOverviewAdvisorPanel from './CodexOverviewAdvisorPanel';

const prefix = 'games.wendao.codexOverviewAdvisor.';
const steps = Object.freeze({
  id: 'j_steps_10',
  category: 'journey',
  progress: 9,
  target: 10,
  done: false,
  claimed: false,
});
const win = Object.freeze({
  id: 'j_first_win',
  category: 'journey',
  progress: 1,
  target: 1,
  done: true,
  claimed: false,
});
const regions = Object.freeze({
  ...steps,
  id: 'w_five_regions',
  category: 'world',
  progress: 4,
  target: 5,
});
const items = Object.freeze([
  regions,
  { ...win, id: 's_found_sect', category: 'sect', claimed: true },
  win,
  steps,
  { ...steps, id: 'a_rift_floor3', category: 'abyss', progress: 1, target: 3 },
  { ...win, id: 'c_forge_spirit', category: 'cave' },
]);

test('按 Go AchieveOverview 的分类汇总，已达成待领取也算收录，未达成才是缺口', () => {
  const report = derive({
    total: 6,
    done: 3,
    claimed: 1,
    unclaimed: 2,
    titles: [],
    items,
  });
  expect(report).toMatchObject({
    total: 6,
    collected: 3,
    percent: 50,
    missing: 3,
    partial: false,
    nearest: {
      id: steps.id,
      category: 'journey',
      progress: 9,
      target: 10,
      gap: 1,
    },
  });
  expect(
    report.rows.map((r) => [
      r.category,
      r.collected,
      r.total,
      r.percent,
      r.missing,
      r.nearest?.id,
    ]),
  ).toEqual([
    ['journey', 1, 2, 50, 1, steps.id],
    ['cave', 1, 1, 100, 0, undefined],
    ['world', 0, 1, 0, 1, regions.id],
    ['sect', 1, 1, 100, 0, undefined],
    ['abyss', 0, 1, 0, 1, 'a_rift_floor3'],
  ]);
});

test('五类完整快照覆盖全部图鉴文案，待领取和已领取合计不超过 50 项', () => {
  const all = Object.entries(CODEX_TARGETS).flatMap(([category, targets]) =>
    Object.entries(targets).map(([id, target]) => ({
      id,
      category,
      target,
      progress: target,
      done: true,
      claimed: false,
    })),
  );
  expect(new Set(all.map(({ id }) => id))).toEqual(
    new Set(Object.keys(getCodexText((text) => text))),
  );
  all[0] = { ...all[0], claimed: true, claimed_at: 1700000000 };
  const report = derive({ items: all });
  expect(report).toMatchObject({
    total: 50,
    collected: 50,
    percent: 100,
    missing: 0,
    partial: false,
    nearest: null,
  });
  expect(report.rows.map(({ category, total }) => [category, total])).toEqual([
    ['journey', 15],
    ['cave', 17],
    ['world', 6],
    ['sect', 8],
    ['abyss', 4],
  ]);
  expect(derive({ items: [steps, ...all] })).toMatchObject({
    total: 50,
    collected: 49,
    percent: 98,
    missing: 1,
    partial: true,
    nearest: { id: steps.id, gap: 1 },
  });
});

test('按剩余量、完成比例、图鉴原序选择目标，不累加不同单位或信任汇总计数', () => {
  const far = { ...steps, id: 'j_steps_50', progress: 48, target: 50 };
  const tower = { ...regions, id: 'tower_floor_5', category: 'journey' };
  const report = derive({
    items: [far, tower, regions],
    done: 99,
    claimed: 99,
  });
  expect(report.nearest.id).toBe(tower.id);
  expect(report.rows[0].nearest.id).toBe(tower.id);
  expect(report.missing).toBe(3);
  expect(derive({ items: [regions, tower, steps] }).nearest.id).toBe(steps.id);
  expect(
    derive({ items: [steps, { ...far, progress: 49 }] }).nearest,
  ).toMatchObject({
    id: far.id,
    gap: 1,
  });
});

test('同 ID 的错分类和伪造目标不能遮蔽真实条目或改变优先级', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const forged = [
    { ...steps, category: 'cave', done: true, progress: 10 },
    { ...steps, target: max, progress: max - 1 },
    { ...steps, target: 1, progress: 1, done: true },
    { ...steps, claimed_at: 1700000000 },
  ];
  for (const row of forged) {
    expect(derive({ items: [row] })).toBeNull();
    expect(derive({ items: [row, steps, win], total: 2 })).toMatchObject({
      total: 2,
      collected: 1,
      percent: 50,
      partial: true,
      nearest: { id: steps.id, category: steps.category, target: 10, gap: 1 },
    });
  }
});

test('传入的快照也要过滤继承值、坏行和重复项，缺少总数不能宣称全部完成', () => {
  const broken = mock(() => {
    throw new Error('snapshot');
  });
  expect(derive({}, Object.create({ items }))).toBeNull();
  expect(
    derive(
      {},
      {
        get items() {
          return broken();
        },
      },
    ),
  ).toBeNull();
  expect(broken).toHaveBeenCalledTimes(1);
  const snapshot = Object.freeze({
    items: Object.freeze([null, win, win, { ...win }, steps]),
    partial: false,
  });
  expect(derive({ total: 2 }, snapshot)).toMatchObject({
    total: 2,
    collected: 1,
    missing: 1,
    partial: true,
    nearest: { id: steps.id, gap: 1 },
  });
  expect(derive({ items: [win] })).toMatchObject({ partial: true });
  const partial = mock(() => {
    throw new Error('partial');
  });
  expect(
    derive(
      { total: 1 },
      Object.defineProperty({ items: [win] }, 'partial', {
        get: partial,
      }),
    ),
  ).toMatchObject({ partial: true });
  expect(partial).toHaveBeenCalledTimes(1);
});

test('无数据时不算百分比，缺行或旧版缺进度时不猜测目标', () => {
  for (const value of [
    undefined,
    null,
    0,
    {},
    [],
    { items: [] },
    { total: 50 },
  ])
    expect(derive(value)).toBeNull();
  expect(derive({ total: 50, items: [win] })).toMatchObject({
    total: 1,
    collected: 1,
    partial: true,
    nearest: null,
  });
  const legacy = {
    id: steps.id,
    category: steps.category,
    done: false,
    claimed: false,
  };
  expect(derive({ items: [legacy, win] })).toMatchObject({
    total: 2,
    missing: 1,
    nearest: null,
    percent: 50,
  });
});

test('畸形字段、伪造进度、未知分类及重复 id 不污染有效行和推荐', () => {
  const invalid = [
    NaN,
    Infinity,
    -Infinity,
    -1,
    1.5,
    2 ** 53,
    null,
    '9',
    true,
    1n,
    Symbol(),
  ];
  for (const field of ['progress', 'target']) {
    for (const bad of invalid)
      expect(derive({ items: [{ ...steps, [field]: bad }] })).toBeNull();
  }
  const bad = [
    null,
    3,
    [],
    {},
    { ...steps, target: 0, progress: 0 },
    { ...steps, progress: 11 },
    { ...steps, done: 'false' },
    { ...steps, done: true },
    { ...steps, claimed: true },
    { ...steps, claimed: 1 },
    { ...steps, category: 'all' },
    { ...steps, category: '__proto__' },
    ...['__proto__', 'constructor', 'prototype', 'toString', 'unknown', {}].map(
      (id) => ({ ...steps, id }),
    ),
  ];
  const report = derive({
    items: [...bad, steps, { ...steps, category: 'world' }, win, win],
  });
  expect(report).toMatchObject({
    total: 2,
    collected: 1,
    missing: 1,
    partial: true,
    percent: 50,
    nearest: { id: steps.id, category: 'journey' },
  });
  expect(report.rows).toHaveLength(1);
});

test('仅使用自有字段和数组索引，忽略继承项、危险代理、超长稀疏表与被覆盖的迭代器', () => {
  expect(derive(Object.create({ items }))).toBeNull();
  const inherited = Object.create(steps);
  const sparse = [inherited, , win];
  Object.setPrototypeOf(sparse, { 1: steps });
  const iterator = mock(() => {
    throw new Error('unexpected iterator');
  });
  Object.defineProperty(sparse, Symbol.iterator, { get: iterator });
  expect(derive({ items: sparse })).toMatchObject({ total: 1, collected: 1 });
  expect(iterator).not.toHaveBeenCalled();
  const huge = new Array(2 ** 32 - 1);
  const probe = mock(() => steps);
  Object.defineProperty(huge, 0, { get: probe });
  expect(derive({ items: huge })).toBeNull();
  expect(probe).not.toHaveBeenCalled();
  const proxy = Proxy.revocable([], {});
  proxy.revoke();
  expect(derive({ items: proxy.proxy })).toBeNull();
  expect(derive({ items: [proxy.proxy, steps] }).nearest.id).toBe(steps.id);
});

test('重复引用和异常 getter 每个字段只读取一次，坏行不阻断其他分类', () => {
  const broken = mock(() => {
    throw new Error('invalid snapshot');
  });
  const bad = Object.defineProperty({ ...win }, 'done', { get: broken });
  const progress = mock(() => steps.progress);
  const good = Object.defineProperty({ ...steps }, 'progress', {
    get: progress,
  });
  const source = [bad, bad, good, good, null];
  const slot = mock(() => {
    throw new Error('invalid slot');
  });
  Object.defineProperty(source, 4, { get: slot });
  const rows = mock(() => source);
  const total = mock(() => {
    throw new Error('invalid total');
  });
  const snapshot = Object.defineProperties(
    {},
    {
      items: { get: rows },
      total: { get: total },
    },
  );
  expect(derive(snapshot)).toMatchObject({
    partial: true,
    total: 1,
    nearest: { id: steps.id, gap: 1 },
  });
  for (const get of [rows, total, progress, broken, slot])
    expect(get).toHaveBeenCalledTimes(1);
});

test('宿主概览拒绝超出图鉴上限的汇总和继承的佩戴称号', () => {
  const hero = Object.assign(Object.create({ title: 'seal_forger' }), {
    achieves: {
      total: 51,
      done: 51,
      claimed: 52,
      unclaimed: Number.MAX_SAFE_INTEGER,
    },
  });
  expect(readCodexOverview(hero)).toMatchObject({
    activeTitle: '',
    total: null,
    doneCount: 0,
    claimedCount: 0,
    unclaimedCount: 0,
  });
});

test('总图鉴和顾问共用同一批条目，保留称号与奖励，忽略继承的汇总字段', () => {
  const first = { ...win, title: 'seal_forger', reward: { stone: 120 } };
  const progress = mock(() => first.progress);
  const entry = Object.defineProperty({ ...first }, 'progress', {
    get: progress,
  });
  const rows = mock(() => [entry, steps]);
  const achieves = Object.assign(Object.create({ unclaimed: 77 }), {
    total: 2,
    done: 1,
    claimed: 0,
    titles: ['seal_forger', '__proto__'],
  });
  Object.defineProperty(achieves, 'items', { get: rows });
  const hero = { achieves };
  const overview = readCodexOverview(hero);
  expect(overview).toMatchObject({
    doneCount: 1,
    claimedCount: 0,
    unclaimedCount: 0,
    unlockedTitles: ['seal_forger'],
  });
  const snapshot = readCodexItems(overview.source);
  expect(snapshot.items[0].title).toBe(first.title);
  expect(snapshot.items[0].reward).toEqual(first.reward);
  expect(derive(achieves, snapshot)).toMatchObject({
    total: 2,
    collected: 1,
    nearest: { id: steps.id },
    partial: false,
  });
  expect(rows).toHaveBeenCalledTimes(1);
  expect(progress).toHaveBeenCalledTimes(1);
});

test('折叠不读进度，切换语言和重开复用同一次读取，报告仅提供展开按钮', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en, ja },
    interpolation: { escapeValue: false },
  });
  const progress = mock(() => steps.progress);
  const source = [
    Object.defineProperty({ ...steps }, 'progress', { get: progress }),
    win,
  ];
  const page = (rows, total) => (
    <I18nextProvider i18n={i18n}>
      <CodexOverviewAdvisorPanel items={rows} total={total} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(source, 2));
    });
    const toggle = () => tree.root.findByType('button');
    const report = () =>
      tree.root.findByProps({ 'data-testid': 'codex-overview-advisor-report' });
    const contents = () => JSON.stringify(tree.toJSON());
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(progress).not.toHaveBeenCalled();
    expect(contents()).not.toContain('codex-overview-advisor-report');
    act(() => toggle().props.onClick());
    expect(toggle().props['aria-expanded']).toBe(true);
    expect(toggle().props['aria-controls']).toBe(report().parent.props.id);
    expect(report().findAllByType('button')).toHaveLength(0);
    expect(report().findAllByType('progress')).toHaveLength(1);
    for (const language of ['en', 'ja']) {
      await act(async () => {
        await i18n.changeLanguage(language);
      });
      const t = i18n.t.bind(i18n);
      const entry = getCodexText(t)[steps.id];
      expect(contents()).toContain(
        t(prefix + 'priority', {
          category: getCodexCategoryNames(t).journey,
          name: entry.name,
        }),
      );
      expect(contents()).toContain(entry.desc);
      expect(contents()).toContain(t(prefix + 'rate', { percent: 50 }));
    }
    act(() => toggle().props.onClick());
    act(() => toggle().props.onClick());
    expect(progress).toHaveBeenCalledTimes(1);
    act(() => tree.update(page([win], 50)));
    expect(contents()).toContain(i18n.t(prefix + 'partial'));
    expect(contents()).not.toContain(i18n.t(prefix + 'complete'));
    act(() => tree.update(page([win], 1)));
    expect(contents()).toContain(i18n.t(prefix + 'complete'));
    act(() => tree.update(page([], 0)));
    expect(contents()).toContain(i18n.t(prefix + 'empty'));
  } finally {
    act(() => tree?.unmount());
  }
});

test('同一奖励对象只读一次，未知称号和道号不进入旧图鉴衣柜', () => {
  const stone = mock(() => 120);
  const ore = mock(() => {
    throw Error('ore');
  });
  const reward = Object.defineProperties(Object.create(null), {
    stone: { get: stone },
    ore: { get: ore },
  });
  const titles = ['future_title', 'dao_initiate', 'star_walker'];
  const snapshot = readCodexItems([
    { ...win, reward, title: titles[0] },
    { ...steps, reward, title: titles[1] },
  ]);
  for (const item of snapshot.items) {
    expect(item.reward).toEqual({ stone: 120 });
    expect(item.title).toBe('');
  }
  expect(readCodexOverview({ achieves: { titles } }).unlockedTitles).toEqual([
    'star_walker',
  ]);
  for (const read of [stone, ore]) expect(read).toHaveBeenCalledTimes(1);
});

test('已领与待领奖励的有效副本冲突时，不能按顺序决定可领项', () => {
  const claimed = { ...win, claimed: true };
  for (const copies of [
    [win, claimed],
    [claimed, win],
  ]) {
    const rows = [...copies, steps, { ...win }];
    expect(readCodexItems(rows).items.map((row) => row.id)).toEqual([steps.id]);
    expect(derive({ items: rows })).toMatchObject({
      partial: true,
      total: 1,
      collected: 0,
    });
  }
});
