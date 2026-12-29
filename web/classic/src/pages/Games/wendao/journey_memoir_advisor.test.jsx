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
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import ja from '../../../i18n/locales/ja.json';
import ru from '../../../i18n/locales/ru.json';
import vi from '../../../i18n/locales/vi.json';
import zh from '../../../i18n/locales/zh-CN.json';
import tw from '../../../i18n/locales/zh-TW.json';
import JourneyMemoirAdvisorPanel from './JourneyMemoirAdvisorPanel';
import {
  deriveJourneyMemoirAdvisor as advise,
  readJourneyMemoir,
} from './journey_memoir_advisor';

function memoir() {
  return {
    persona: 'sword',
    title: 'dao_starwalker',
    radar: { realm: 66, relic: 10, beast: 0, sect: 20, experience: 2 },
    chapters: [
      { id: 'realm', done: true, stats: { realm: 4, layer: 6 } },
      { id: 'tree', done: true, stats: { level: 2 } },
      { id: 'relic', done: true, stats: { refine: 0, ascended: 1 } },
      { id: 'alchemy', done: false, stats: { mastery: 0 } },
      { id: 'beast', done: false, stats: { species: 0, awaken: 0 } },
      { id: 'atlas', done: false, stats: { found: 0, total: 18 } },
      { id: 'sect', done: true, stats: { hall: 4, records: 0 } },
      { id: 'riddle', done: false, stats: { streak: 0 } },
      { id: 'alliance', done: false, stats: { level: 0 } },
      { id: 'tower', done: false, stats: { best: 0 } },
    ],
  };
}

function completedMemoir() {
  const data = memoir();
  for (const [index, stat] of [
    [3, 'mastery'],
    [4, 'species'],
    [5, 'found'],
    [7, 'streak'],
    [8, 'level'],
    [9, 'best'],
  ]) {
    data.chapters[index].done = true;
    data.chapters[index].stats[stat] = 1;
  }
  return data;
}

test('十章按手札顺序计跨度和密度，目标优先补齐跨度内的首个缺章', () => {
  const data = memoir();
  const before = structuredClone(data);
  const report = advise(data);
  expect(report).toMatchObject({
    first: { number: 1, id: 'realm' },
    last: { number: 7, id: 'sect' },
    done: 4,
    span: 7,
    density: 57,
    next: { number: 4, id: 'alchemy' },
  });
  expect(report.gaps.map((n) => n.id)).toEqual(['alchemy', 'beast', 'atlas']);
  expect(report.ahead.map((n) => n.id)).toEqual([
    'riddle',
    'alliance',
    'tower',
  ]);
  expect(data).toEqual(before);
  data.chapters[2].stats = { refine: 1, ascended: 0 };
  expect(advise(data)).toEqual(report);
  data.chapters[2].stats.refine = 0;
  data.chapters[2].done = false;
  expect(advise(data).next.id).toBe('relic');
});

test('空档、初入仙途与十章齐全分别处理，不推测时间或额外目标', () => {
  const data = memoir();
  data.persona = 'wanderer';
  data.title = '';
  for (const key of Object.keys(data.radar)) data.radar[key] = 0;
  for (const row of data.chapters) {
    row.done = false;
    for (const key of Object.keys(row.stats)) {
      if (key !== 'total') row.stats[key] = 0;
    }
  }
  expect(advise(data)).toEqual({ noHero: true });
  // An empty save cannot have partial progress, even below a chapter threshold.
  for (const change of [
    (m) => (m.title = 'dao_starwalker'),
    (m) => (m.persona = 'sword'),
    (m) => (m.radar.sect = 1),
    (m) => (m.chapters[0].stats.realm = 1),
    (m) => (m.chapters[1].stats.level = 1),
    (m) => (m.chapters[4].stats.awaken = 1),
  ]) {
    const invalid = structuredClone(data);
    change(invalid);
    expect(advise(invalid), String(change)).toBeNull();
  }
  data.radar.realm = 1;
  data.chapters[0].done = true;
  data.chapters[0].stats.layer = 1;
  data.chapters[1].stats.level = 1;
  const fresh = advise(data);
  expect(fresh).toMatchObject({
    span: 1,
    density: 100,
    done: 1,
    gaps: [],
    next: { id: 'tree' },
    treeLevel: 1,
  });
  expect(fresh.ahead).toHaveLength(9);
  expect(advise(completedMemoir())).toMatchObject({
    span: 10,
    density: 100,
    done: 10,
    gaps: [],
    ahead: [],
    next: null,
  });
});

test('主角必有灵树和境界分，未开宗时没有传功记录或论道连胜', () => {
  const data = memoir();
  const tree = data.chapters[1];
  const sect = data.chapters[6];
  const riddle = data.chapters[7];
  tree.done = false;
  tree.stats.level = 0;
  expect(advise(data)).toBeNull();
  tree.stats.level = 1;
  data.radar.realm = 0;
  expect(advise(data)).toBeNull();
  data.radar.realm = 66;
  data.radar.sect = 0;
  sect.done = false;
  sect.stats.hall = 0;
  expect(advise(data).next.id).toBe('tree');
  sect.stats.records = 1;
  expect(advise(data)).toBeNull();
  sect.stats.records = 0;
  riddle.done = true;
  riddle.stats.streak = 1;
  expect(advise(data)).toBeNull();
});

test('冻结快照保留安全整数上界，超界时拒绝盘点', () => {
  const data = completedMemoir();
  for (const [i, key] of [
    [2, 'ascended'],
    [7, 'streak'],
    [9, 'best'],
  ]) {
    const row = data.chapters[i];
    row.stats[key] = Number.MAX_SAFE_INTEGER + 1;
    expect(advise(data)).toBeNull();
    row.stats[key] = Number.MAX_SAFE_INTEGER;
  }
  for (const row of data.chapters) {
    Object.freeze(row.stats);
    Object.freeze(row);
  }
  Object.freeze(data.chapters);
  Object.freeze(data.radar);
  Object.freeze(data);
  expect(readJourneyMemoir(data)).toEqual(data);
  expect(advise(data)).toMatchObject({ done: 10, next: null, density: 100 });
});

test('异常字段、错序、重复、稀疏数组和矛盾的达成标记均不产生建议', () => {
  for (const value of [
    null,
    undefined,
    true,
    1,
    'memoir',
    [],
    {},
    Object.create(null),
  ]) {
    expect(advise(value)).toBeNull();
  }
  for (const change of [
    (m) => (m.persona = '__proto__'),
    (m) => (m.title = { toString: () => 'private' }),
    (m) => (m.radar.experience = Infinity),
    (m) => (m.radar.sect = 101),
    (m) => (m.radar.relic = -1),
    (m) => (m.radar.realm = 0.1),
    (m) => (m.chapters.length = 1_000_000),
    (m) => m.chapters.pop(),
    (m) => delete m.chapters[2],
    (m) => m.chapters.reverse(),
    (m) => (m.chapters[4] = m.chapters[3]),
    (m) => (m.chapters[1].id = 'constructor'),
    (m) => (m.chapters[2].done = 1),
    (m) => (m.chapters[4].stats = []),
    (m) => (m.chapters[0].stats.realm = 7),
    (m) => (m.chapters[0].stats.layer = 10),
    (m) => (m.chapters[1].stats.level = 1),
    (m) => (m.chapters[2].stats.refine = '1'),
    (m) => (m.chapters[3].stats.mastery = NaN),
    (m) => (m.chapters[4].stats.awaken = -1),
    (m) => (m.chapters[5].stats.total = 0),
    (m) => (m.chapters[5].stats.found = 19),
    (m) => (m.chapters[6].stats.records = 4),
    (m) => (m.chapters[7].stats.streak = 0.5),
    (m) => (m.chapters[8].stats.level = 6),
    (m) => (m.chapters[9].stats.best = Number.MAX_SAFE_INTEGER + 1),
    (m) =>
      (m.chapters[0] = {
        id: 'realm',
        done: false,
        stats: { realm: 0, layer: 0 },
      }),
  ]) {
    const data = memoir();
    change(data);
    expect(advise(data), String(change)).toBeNull();
  }
});

test('拒绝从原型补全的字段和数组项，不执行原型 getter 或读入透传字段', () => {
  const spy = mock(() => {
    throw new Error('private');
  });
  for (const field of [
    (m) => [m, 'chapters'],
    (m) => [m.radar, 'sect'],
    (m) => [m.chapters, 3],
    (m) => [m.chapters[3], 'done'],
    (m) => [m.chapters[0].stats, 'layer'],
  ]) {
    const data = memoir();
    const [object, key] = field(data);
    const proto = Object.create(Object.getPrototypeOf(object));
    Object.defineProperty(proto, key, { get: spy });
    delete object[key];
    Object.setPrototypeOf(object, proto);
    expect(advise(data)).toBeNull();
  }
  const data = memoir();
  const stats = data.chapters[1].stats;
  Object.setPrototypeOf(stats, null);
  Object.defineProperty(stats, '__proto__', { get: spy, enumerable: true });
  Object.defineProperty(data, 'private', { get: spy, enumerable: true });
  stats.lng = 'secret';
  stats.reward = 'secret';
  data.chapters.map = spy;
  data.chapters[Symbol.iterator] = spy;
  expect(readJourneyMemoir(data)).toEqual(memoir());
  expect(advise(data)).toEqual(advise(memoir()));
  expect(spy).not.toHaveBeenCalled();
});

test('原始快照各层字段与被多个章节共用的属性只读一次', () => {
  const data = memoir();
  data.chapters[8].stats = data.chapters[1].stats;
  data.chapters[8].done = true;
  const calls = [];
  for (const [source, key] of [
    [data, 'radar'],
    [data.radar, 'realm'],
    [data, 'chapters'],
    [data.chapters, 1],
    [data.chapters[1], 'id'],
    [data.chapters[1], 'stats'],
    [data.chapters[1], 'done'],
    [data.chapters[1].stats, 'level'],
  ]) {
    const value = source[key];
    const getter = mock(() => value);
    Object.defineProperty(source, key, { get: getter });
    calls.push(getter);
  }
  expect(advise(data)).toMatchObject({ done: 5, span: 9, density: 56 });
  for (const getter of calls) expect(getter).toHaveBeenCalledTimes(1);
});

test('异常 getter、已撤销代理和无法检查自有属性的代理安全降级', () => {
  for (const field of [
    (m) => [m, 'title'],
    (m) => [m.radar, 'experience'],
    (m) => [m.chapters, 4],
    (m) => [m.chapters[4], 'stats'],
    (m) => [m.chapters[4].stats, 'species'],
  ]) {
    const data = memoir();
    const [source, key] = field(data);
    const getter = mock(() => {
      throw new Error('private');
    });
    Object.defineProperty(source, key, { get: getter });
    expect(advise(data)).toBeNull();
    expect(getter).toHaveBeenCalledTimes(1);
  }
  const data = memoir();
  const { proxy, revoke } = Proxy.revocable(data.chapters, {});
  revoke();
  expect(advise({ ...data, chapters: proxy })).toBeNull();
  const radar = new Proxy(data.radar, {
    getOwnPropertyDescriptor() {
      throw new Error('private');
    },
  });
  expect(advise({ ...data, radar })).toBeNull();
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const resources = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };

async function mount(data, lng = 'en') {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng,
    resources,
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
  const panel = (value) => (
    <I18nextProvider i18n={i18n}>
      <JourneyMemoirAdvisorPanel memoir={value} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(panel(data));
  });
  const button = tree.root.findByType('button');
  return {
    button,
    toggle: () => act(() => button.props.onClick()),
    update: (value) => act(() => tree.update(panel(value))),
    content: () => JSON.stringify(tree.toJSON()),
    i18n,
  };
}

test('折叠不读数据，失败的快照重开或切换语言不重读，替换后恢复盘点', async () => {
  const data = memoir();
  const getter = mock(() => {
    throw new Error('private');
  });
  Object.defineProperty(data, 'chapters', { get: getter });
  const { button, toggle, update, content, i18n } = await mount(data);
  expect(getter).not.toHaveBeenCalled();
  expect(button.props['aria-expanded']).toBe(false);
  const region = tree.root.findByProps({ id: button.props['aria-controls'] });
  expect(region.props.hidden).toBe(true);
  expect(region.children).toHaveLength(0);
  toggle();
  expect(region.props.hidden).toBe(false);
  expect(button.props['aria-expanded']).toBe(true);
  expect(content()).toContain(
    i18n.t('games.wendao.journeyMemoirAdvisor.incomplete'),
  );
  expect(content()).not.toMatch(/private|Next milestone/);
  toggle();
  toggle();
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(content()).toContain('手札数据不完整');
  expect(getter).toHaveBeenCalledTimes(1);
  update(memoir());
  expect(content()).toContain('下个纪念目标 · 丹炉初成');
  expect(content()).toContain('跨度内达成 4 / 7 章（57%）');
  toggle();
  update(completedMemoir());
  expect(content()).not.toContain('十章已齐');
  toggle();
  expect(content()).toContain('十章已齐');
  expect(content()).not.toContain('下个纪念目标');
});

test('九个待达成章节分别对应真实条件，全部达成只提示留念', async () => {
  const { toggle, update, content, i18n } = await mount(completedMemoir());
  toggle();
  expect(content()).toContain('All ten chapters are complete');
  for (let index = 1; index < 10; index++) {
    const data = completedMemoir();
    const row = data.chapters[index];
    row.done = false;
    for (const key of Object.keys(row.stats)) {
      if (key !== 'total') row.stats[key] = 0;
    }
    if (row.id === 'tree') row.stats.level = 1;
    if (row.id === 'sect') {
      data.chapters[7].done = false;
      data.chapters[7].stats.streak = 0;
    }
    update(data);
    expect(content()).toContain(
      'Next milestone · ' + i18n.t('wendao.memoir.chapter.' + row.id),
    );
    expect(content()).toContain(
      row.id === 'tree'
        ? 'Spirit tree Lv. 1 · Reach Lv. 2'
        : i18n.t('games.wendao.journeyMemoirAdvisor.' + row.id),
    );
    if (row.id === 'sect') expect(content()).toContain('Found your own sect');
    if (row.id === 'riddle') expect(content()).toContain('daily riddle');
  }
});

test.each(Object.keys(resources))(
  '%s 仅展示翻译后的章节与目标，不输出私有字段',
  async (lng) => {
    const data = memoir();
    data.title = 'private';
    data.chapters[3].stats.lng = 'secret';
    const { toggle, content, i18n } = await mount(data, lng);
    toggle();
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(tree.root.findAllByType('li')).toHaveLength(6);
    expect(content()).toContain(
      i18n.t('games.wendao.journeyMemoirAdvisor.alchemy'),
    );
    expect(content()).toContain(i18n.t('wendao.memoir.chapter.sect'));
    expect(content()).not.toMatch(
      /wendao\.|{{|}}|private|secret|NaN|Infinity|undefined/,
    );
  },
);
