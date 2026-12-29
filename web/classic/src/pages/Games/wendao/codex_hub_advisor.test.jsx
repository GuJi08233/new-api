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
import { WendaoContext } from './context';
import CodexHubModal from './CodexHubModal';
import CodexHubAdvisorPanel from './CodexHubAdvisorPanel';
import { deriveCodexHubAdvisor as advise } from './codex_hub_advisor';

const catalogue = [
  ['travel_atlas', 18],
  ['gazette', 14],
  ['affix_codex', 10],
  ['beast_bonds', 6],
  ['meridian', 24],
  ['dao_titles', 8],
  ['garden_almanac', 6],
  ['manuals', 3],
];

function hub(values = []) {
  return {
    dimensions: catalogue.map(([key, total], i) => ({
      key,
      total,
      collected: values[i] ?? 0,
    })),
  };
}

function achievements() {
  return {
    total: 4,
    done: 2,
    claimed: 1,
    unclaimed: 1,
    items: [
      {
        category: 'sect',
        id: 's_found_sect',
        done: true,
        claimed: true,
        claimed_at: 123,
      },
      {
        category: 'journey',
        id: 'j_first_win',
        done: true,
        claimed: false,
        progress: 1,
        target: 1,
      },
      {
        category: 'world',
        id: 'w_five_regions',
        done: false,
        claimed: false,
        progress: 4,
        target: 5,
      },
      {
        category: 'journey',
        id: 'j_steps_10',
        done: false,
        claimed: false,
        progress: 9,
        target: 10,
      },
    ],
  };
}

test('八馆汇总按件数加权，先舍入再定阶，算出刚好够下一档的最小缺口', () => {
  for (const [collected, percent, rank, gap] of [
    [0, 0, 0, 22],
    [21, 24, 0, 1],
    [22, 25, 1, 23],
    [44, 49, 1, 1],
    [45, 51, 2, 22],
    [66, 74, 2, 1],
    [67, 75, 3, 22],
    [88, 99, 3, 1],
    [89, 100, 4, null],
  ]) {
    let left = collected;
    const values = catalogue.map(([, total]) => {
      const n = Math.min(left, total);
      left -= n;
      return n;
    });
    const data = { ...hub(values), total: 89, collected, percent, rank };
    const report = advise(data);
    expect(report).toMatchObject({
      collected,
      total: 89,
      percent,
      rank,
      milestones: null,
    });
    expect(report.next).toEqual(gap === null ? null : { rank: rank + 1, gap });
    if (collected === 88)
      expect(report.priorities.map((r) => r.key)).toEqual(['manuals']);
    if (collected === 89) expect(report.priorities).toEqual([]);
  }
});

test('按缺口比例推荐至多三馆，同分依图鉴顺序，不采信导航提示或改变输入', () => {
  const data = hub([9, 7, 5, 6, 23, 8, 5, 2]);
  data.dimensions.reverse();
  const trap = mock(() => {
    throw new Error('private');
  });
  for (const row of data.dimensions) {
    Object.defineProperty(row, 'target', { get: trap });
    Object.freeze(row);
  }
  Object.defineProperty(data, 'next_hints', { get: trap });
  data.dimensions.map = trap;
  data.dimensions[Symbol.iterator] = trap;
  Object.freeze(data.dimensions);
  const report = advise(Object.freeze(data));
  expect(report.rows.map((row) => row.percent)).toEqual([
    50, 50, 50, 100, 96, 100, 83, 67,
  ]);
  expect(report.priorities.map(({ key, gap }) => [key, gap])).toEqual([
    ['meridian', 1],
    ['garden_almanac', 1],
    ['manuals', 1],
  ]);
  expect(
    advise(hub([9, 7, 5, 6, 24, 8, 6, 3])).priorities.map((r) => r.key),
  ).toEqual(['travel_atlas', 'gazette', 'affix_codex']);
  expect(trap).not.toHaveBeenCalled();
});

test('只认达成且未领的里程碑，最近目标先比缺口再比进度比例', () => {
  const data = achievements();
  const original = structuredClone(data);
  expect(advise(hub(), data).milestones).toEqual({
    ready: ['j_first_win'],
    nearest: { id: 'j_steps_10', progress: 9, target: 10, gap: 1 },
  });
  expect(data).toEqual(original);
  data.items[3].progress = 8;
  expect(advise(hub(), data).milestones.nearest.id).toBe('w_five_regions');
  data.items[1].claimed = true;
  data.claimed = 2;
  data.unclaimed = 0;
  expect(advise(hub(), data).milestones.ready).toEqual([]);
});

test('空、缺馆、重复、稀疏、越界及进度矛盾的总汇均不产生建议', () => {
  for (const value of [
    undefined,
    null,
    true,
    1,
    'hub',
    {},
    [],
    { dimensions: [] },
  ])
    expect(advise(value)).toBeNull();
  for (const change of [
    (h) => h.dimensions.pop(),
    (h) => (h.dimensions.length = 1_000_000),
    (h) => delete h.dimensions[1],
    (h) => (h.dimensions[1] = h.dimensions[0]),
    (h) => (h.dimensions[1].key = 'travel_atlas'),
    (h) => (h.dimensions[2].key = '__proto__'),
    (h) => (h.dimensions[2].key = 'constructor'),
    (h) => (h.dimensions[2].key = { toString: () => 'affix_codex' }),
    (h) => (h.dimensions[0].total = 0),
    (h) => (h.dimensions[0].total = 17),
    (h) => (h.dimensions[0].collected = 19),
    (h) => (h.dimensions[0].collected = '1'),
    (h) => (h.dimensions[0].collected = -1),
    (h) => (h.dimensions[1].collected = 0.5),
    (h) => (h.dimensions[1].percent = 1),
    (h) => (h.total = Number.MAX_SAFE_INTEGER + 1),
    (h) => (h.total = undefined),
    (h) => (h.dimensions[2].percent = undefined),
    (h) => (h.collected = NaN),
    (h) => (h.percent = Infinity),
    (h) => (h.rank = 1),
    (h) => (h.total = 88),
  ]) {
    const data = hub();
    change(data);
    expect(advise(data), String(change)).toBeNull();
  }
});

test('无明细、记录矛盾或缺失时不推测可领状态，独立保留已核实的分馆', () => {
  for (const change of [
    (a) => (a.partial = true),
    (a) => delete a.total,
    (a) => delete a.done,
    (a) => delete a.claimed,
    (a) => delete a.unclaimed,
    (a) => delete a.items,
    (a) => delete a.items[1],
    (a) => (a.items[2] = a.items[1]),
    (a) => delete a.items[1].done,
    (a) => delete a.items[1].claimed,
    (a) => {
      delete a.items[1].progress;
      delete a.items[1].target;
    },
    (a) => (a.items[1].done = false),
    (a) => (a.items[1].claimed = 'false'),
    (a) => (a.items[1].claimed_at = 111),
    (a) => (a.items[2].target = 999),
    (a) => (a.items[2].progress = Number.MAX_SAFE_INTEGER + 1),
    (a) => (a.items[0].id = '__proto__'),
    (a) => (a.total = 5),
    (a) => (a.unclaimed = 2),
    (a) => (a.claimed = 0),
    (a) => (a.done = 1),
  ]) {
    const data = achievements();
    change(data);
    expect(advise(hub(), data), String(change)).toMatchObject({
      total: 89,
      milestones: null,
    });
  }
});

test('汇总自身混入明细时不二次读取状态，也不把计数误当成可领标记', () => {
  const done = mock(() => 1).mockReturnValueOnce(true);
  const claimed = mock(() => 0).mockReturnValueOnce(false);
  const data = Object.defineProperties(
    { ...achievements().items[1], total: 1, unclaimed: 1 },
    { done: { get: done }, claimed: { get: claimed } },
  );
  data.items = [data];
  const report = advise(hub(), data);
  expect(done.mock.calls.length).toBeLessThanOrEqual(1);
  expect(claimed.mock.calls.length).toBeLessThanOrEqual(1);
  expect(report.milestones).toBeNull();
});

test('两种图鉴共用对象或数组时不重复读取同一个总数或槽位', () => {
  for (const select of [(h) => h, (h) => h.dimensions[0]]) {
    const source = hub();
    const data = achievements();
    const overview = select(source);
    const get = mock(() => data.total).mockReturnValueOnce(
      overview.total ?? 89,
    );
    Object.defineProperty(Object.assign(overview, data), 'total', { get });
    const report = advise(source, overview);
    expect(get).toHaveBeenCalledTimes(1);
    expect(report.milestones).toBeNull();
  }
  const source = hub();
  const row = source.dimensions[0];
  const get = mock(() => row);
  Object.defineProperty(source.dimensions, 0, { get });
  expect(advise(source, { items: source.dimensions }).milestones).toBeNull();
  expect(get).toHaveBeenCalledTimes(1);
});

test('冻结的无原型快照只认显式未领且进度达标的明细，忽略奖励字段', () => {
  const record = (row) => Object.assign(Object.create(null), row);
  const data = achievements();
  const trap = mock(() => {
    throw new Error('reward');
  });
  data.items = Object.freeze(
    data.items.map((row) =>
      Object.freeze(
        Object.defineProperty(record(row), 'reward', { get: trap }),
      ),
    ),
  );
  const dimensions = hub().dimensions.map((row) => Object.freeze(record(row)));
  const source = Object.freeze(
    record({ dimensions: Object.freeze(dimensions) }),
  );
  const report = advise(source, Object.freeze(record(data)));
  expect(report.milestones.ready).toEqual(['j_first_win']);
  expect(trap).not.toHaveBeenCalled();
});

test('不从原型补齐字段和稀疏槽位，也不执行继承的 getter', () => {
  const trap = mock(() => {
    throw new Error('private');
  });
  for (const field of [
    (h) => [h, 'dimensions'],
    (h) => [h.dimensions, 0],
    (h) => [h.dimensions[1], 'key'],
    (h) => [h.dimensions[2], 'total'],
    (h) => [h.dimensions[3], 'collected'],
    (_, a) => [a, 'items'],
    (_, a) => [a, 'unclaimed'],
    (_, a) => [a.items, 1],
    (_, a) => [a.items[1], 'done'],
    (_, a) => [a.items[1], 'claimed'],
  ]) {
    const data = hub();
    const a = achievements();
    const [source, key] = field(data, a);
    const proto = Object.create(Object.getPrototypeOf(source));
    Object.defineProperty(proto, key, { get: trap });
    delete source[key];
    Object.setPrototypeOf(source, proto);
    expect(advise(data, a)?.milestones?.ready).toBeUndefined();
  }
  expect(trap).not.toHaveBeenCalled();
});

test('异常 getter、撤销代理与自有属性检查失败均安全降级，每个字段只读一次', () => {
  const data = hub();
  const a = achievements();
  const fields = [
    [data, 'dimensions'],
    [data.dimensions, 0],
    [data.dimensions[0], 'key'],
    [data.dimensions[0], 'collected'],
    [data.dimensions[0], 'total'],
    [a, 'total'],
    [a, 'done'],
    [a, 'claimed'],
    [a, 'unclaimed'],
    [a, 'items'],
    [a.items, 1],
    [a.items[1], 'id'],
    [a.items[1], 'category'],
    [a.items[1], 'target'],
    [a.items[1], 'progress'],
    [a.items[1], 'done'],
    [a.items[1], 'claimed'],
  ];
  const getters = fields.map(([source, key]) => {
    const value = source[key];
    const get = mock(() => value);
    Object.defineProperty(source, key, { get, configurable: true });
    return get;
  });
  expect(advise(data, a).milestones.ready).toEqual(['j_first_win']);
  for (const get of getters) expect(get).toHaveBeenCalledTimes(1);
  for (const [source, key] of fields) {
    const get = mock(() => {
      throw new Error('private');
    });
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    Object.defineProperty(source, key, { get });
    expect(advise(data, a)?.milestones?.ready).toBeUndefined();
    expect(get).toHaveBeenCalledTimes(1);
    Object.defineProperty(source, key, descriptor);
  }
  const { proxy, revoke } = Proxy.revocable(data.dimensions, {});
  revoke();
  expect(advise({ dimensions: proxy })).toBeNull();
  expect(
    advise(
      new Proxy(data, {
        getOwnPropertyDescriptor() {
          throw new Error('private');
        },
      }),
    ),
  ).toBeNull();
});

const resources = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

async function mount(node, lng = 'en') {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng,
    resources,
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
  const page = (content) => (
    <I18nextProvider i18n={i18n}>{content}</I18nextProvider>
  );
  act(() => {
    tree = create(page(node));
  });
  const find = (id) =>
    tree.root.findByProps({ 'data-testid': 'codex-hub-' + id });
  const button = find('advisor-toggle');
  return {
    i18n,
    find,
    button,
    toggle: () => act(() => button.props.onClick()),
    update: (content) => act(() => tree.update(page(content))),
    text: () => JSON.stringify(tree.toJSON()),
  };
}

test('折叠不读快照，切语言或重开复用失败结果，跨日与替换快照后恢复', async () => {
  const data = hub();
  const getter = mock(() => {
    throw new Error('private');
  });
  const invalid = {
    get dimensions() {
      return getter();
    },
  };
  const panel = (hub, day) => <CodexHubAdvisorPanel hub={hub} day={day} />;
  const { button, find, toggle, update, text, i18n } = await mount(
    panel(invalid, 0),
  );
  const label = find('advisor-panel').props['aria-labelledby'];
  expect(tree.root.findByProps({ id: label }).children).toEqual([
    'Codex completion guide',
  ]);
  expect(button.props.type).toBe('button');
  expect(button.props['aria-expanded']).toBe(false);
  const region = tree.root.findByProps({ id: button.props['aria-controls'] });
  expect(region.props.hidden).toBe(true);
  expect(region.children).toHaveLength(0);
  expect(getter).not.toHaveBeenCalled();
  toggle();
  expect(button.props['aria-expanded']).toBe(true);
  expect(region.props.hidden).toBe(false);
  expect(text()).toContain(i18n.t('games.wendao.codexHubAdvisor.incomplete'));
  expect(text()).not.toContain('private');
  toggle();
  toggle();
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(text()).toContain('分馆数据不完整');
  expect(getter).toHaveBeenCalledTimes(1);
  update(panel(invalid, 1));
  expect(button.props['aria-expanded']).toBe(false);
  expect(region.props.hidden).toBe(true);
  expect(getter).toHaveBeenCalledTimes(1);
  toggle();
  expect(getter).toHaveBeenCalledTimes(2);
  toggle();
  const dimensions = data.dimensions;
  const read = mock(() => dimensions);
  Object.defineProperty(data, 'dimensions', { get: read });
  update(panel(data, 1));
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(text()).toContain('再收集 22 项');
  expect(text()).toContain('暂无可核实的里程碑记录');
  toggle();
  toggle();
  expect(read).toHaveBeenCalledTimes(1);
  update(panel(hub(catalogue.map(([, n]) => n)), 1));
  expect(text()).toContain('八大图鉴已尽数点亮');
  expect(tree.root.findAllByType('ol')).toHaveLength(0);
});

test.each(Object.keys(resources))(
  '%s 各馆、可领和最近目标均已本地化，唯一控件是开合按钮',
  async (lng) => {
    const data = hub([17, 13, 10, 5, 24, 8, 5, 0]);
    const a = achievements();
    a.items[1].lng = 'private';
    data.dimensions[0].name = 'private';
    const { toggle, i18n, text } = await mount(
      <CodexHubAdvisorPanel hub={data} achieves={a} />,
      lng,
    );
    toggle();
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(tree.root.findAllByType('a')).toHaveLength(0);
    expect(tree.root.findAllByType('dt')).toHaveLength(8);
    expect(tree.root.findAllByType('li')).toHaveLength(3);
    expect(text()).toContain(i18n.t('wendao.codexHub.dimension.meridian'));
    expect(text()).toContain(
      i18n.t('games.wendao.codexHubAdvisor.ready', {
        n: 1,
        name: i18n.t('首战告捷'),
      }),
    );
    expect(text()).toContain(
      i18n.t('games.wendao.codexHubAdvisor.nearest', {
        name: i18n.t('问心十阶'),
        progress: 9,
        target: 10,
        gap: 1,
      }),
    );
    expect(text()).not.toMatch(
      /wendao\.|{{|}}|private|NaN|Infinity|undefined|semi-/,
    );
  },
);

test('弹窗折叠不读里程碑 getter，跨日保留开关节点并等到再次展开才读取', async () => {
  const invalid = mock(() => {
    throw new Error('private');
  });
  const hero = Object.defineProperty({ codex_hub: hub() }, 'achieves', {
    get: invalid,
  });
  const page = (now) => (
    <WendaoContext.Provider value={{ heroState: { hero }, now }}>
      <CodexHubModal open />
    </WendaoContext.Provider>
  );
  const { button, find, toggle, update, i18n, text } = await mount(page(86398));
  update(page(86399));
  expect(invalid).not.toHaveBeenCalled();
  toggle();
  expect(text()).toContain(i18n.t('games.wendao.codexHubAdvisor.unknown'));
  toggle();
  toggle();
  expect(invalid).toHaveBeenCalledTimes(1);
  update(page(86400));
  expect(find('advisor-toggle')).toBe(button);
  expect(button.props['aria-expanded']).toBe(false);
  expect(invalid).toHaveBeenCalledTimes(1);
  toggle();
  expect(invalid).toHaveBeenCalledTimes(2);
});

test('总览与顾问共用一次读取，展开不跳转，原提示仍关闭并直达原入口', async () => {
  const data = hub([17]);
  const row = data.dimensions[0];
  const get = mock(() => 17);
  Object.defineProperty(row, 'collected', { get });
  const part = mock(() => {
    throw new Error('second read');
  }).mockReturnValueOnce('world');
  const target = mock(() =>
    Object.defineProperty({ view: 'travel' }, 'part', { get: part }),
  );
  Object.defineProperty(row, 'target', { get: target });
  data.next_hints = [row];
  const go = mock((to) => to.part);
  const close = mock();
  const hero = { codex_hub: data, achieves: achievements() };
  const { toggle, find, text } = await mount(
    <WendaoContext.Provider value={{ heroState: { hero }, go }}>
      <CodexHubModal open onClose={close} />
    </WendaoContext.Provider>,
  );
  toggle();
  expect(text()).toContain('Collected 17 / 89 (19%)');
  expect(text()).toContain('Ten Steps of the Heart');
  expect(get).toHaveBeenCalledTimes(1);
  expect(target).not.toHaveBeenCalled();
  expect(go).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  act(() => find('hint-travel_atlas').props.onClick());
  expect(close).toHaveBeenCalledTimes(1);
  expect(go).toHaveBeenCalledTimes(1);
  expect(go).toHaveBeenCalledWith({ part: 'world', view: 'travel' });
  expect(target).toHaveBeenCalledTimes(1);
  expect(part).toHaveBeenCalledTimes(1);
});

test('汇总与分馆冲突时宿主也不显示全收集，跳转字段异常不关闭弹窗', async () => {
  const data = { ...hub(), collected: 89, total: 89 };
  const close = mock();
  const broken = mock(() => {
    throw new Error('view');
  });
  data.dimensions[0].target = Object.defineProperty({ part: 'world' }, 'view', {
    get: broken,
  });
  const { find, i18n, text, update } = await mount(
    <CodexHubModal open hub={data} onClose={close} />,
  );
  expect(text()).not.toContain(i18n.t('wendao.codexHub.allComplete'));
  act(() => find('dimension-travel_atlas').props.onClick());
  expect(broken).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  const complete = hub(catalogue.map(([, total]) => total));
  update(<CodexHubModal open hub={{ ...data, ...complete }} />);
  expect(text()).toContain(i18n.t('wendao.codexHub.allComplete'));
});

test('损坏分馆不会使宿主崩溃或使顾问误报全收集', async () => {
  const data = hub();
  const get = mock(() => {
    throw new Error('private');
  });
  Object.defineProperty(data.dimensions, 3, { get });
  const { toggle, find, i18n, text } = await mount(
    <CodexHubModal open hub={data} />,
  );
  toggle();
  expect(get).toHaveBeenCalledTimes(1);
  expect(text()).not.toContain(i18n.t('wendao.codexHub.allComplete'));
  const report = find('advisor-report');
  expect(report.findByType('p').children).toEqual([
    i18n.t('games.wendao.codexHubAdvisor.incomplete'),
  ]);
});

test('折叠时不取顶层图鉴或继承的里程碑，日期回拨也不自动重开', async () => {
  const inherited = mock(() => achievements());
  const read = mock(() => hub());
  const readDay = mock(() => 1);
  const input = Object.create(
    {
      get achieves() {
        return inherited();
      },
    },
    { hub: { get: read }, day: { value: 1 } },
  );
  function Panel({ input }) {
    return CodexHubAdvisorPanel.type(input);
  }
  const deferred = Object.defineProperty({}, 'day', { get: readDay });
  const ui = await mount(<Panel input={deferred} />);
  expect(readDay).not.toHaveBeenCalled();
  ui.update(<Panel input={input} />);
  expect(read).not.toHaveBeenCalled();
  ui.toggle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(inherited).not.toHaveBeenCalled();
  ui.update(<Panel input={{ day: 2 }} />);
  ui.update(<Panel input={input} />);
  expect(ui.button.props['aria-expanded']).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);
});
