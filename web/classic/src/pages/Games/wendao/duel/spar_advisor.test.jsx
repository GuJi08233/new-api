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
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zh from '../../../../i18n/locales/zh-CN.json';
import { WendaoClockContext } from '../context';
import SparAdvisorPanel from './SparAdvisorPanel';
import { deriveSparAdvisor } from './spar_advisor';

const day = Date.UTC(2026, 11, 31) / 86400000;
const book = { day: '2026-12-31', spar_wins: 1, spar_limit: 3 };
const hero = { realm: 2, layer: 5, class: 'warrior' };
const target = { user_id: 7, rank: 1, realm: 3, layer: 1, class: 'mage' };
const data = { board: 'realm', me: { user_id: 42 }, realm: [target] };
const snapshot = { hero, world: { duelBook: book }, data, board: 'realm' };
const advise = (patch, today = day) =>
  deriveSparAdvisor({ ...snapshot, ...patch }, today);
const withBook = (duelBook) => ({ world: { duelBook } });
const withRows = (...realm) => ({ data: { ...data, realm } });

test.each([
  // class, realm, layer, HP %, damage %, spirit stones
  ['warrior', 0, 1, 95, 85, 120],
  ['mage', 0, 1, 80, 94, 120],
  ['ranger', 0, 1, 85, 90, 120],
  ['warrior', 2, 5, 147, 123, 200],
  ['mage', 3, 9, 162, 155, 240],
  // TestSparHetiSnapshotAndReward in pkg/wendao/duel_test.go
  ['ranger', 5, 1, 195, 165, 320],
  ['ranger', 6, 1, 217, 180, 360],
  ['warrior', 6, 9, 243, 191, 360],
  ['mage', 6, 9, 228, 200, 360],
])(
  'SparSetup / SparReward · %s %i/%i',
  (style, realm, layer, hp, damage, stone) => {
    const [match] = advise(
      withRows({ ...target, class: style, realm, layer }),
    ).candidates;
    expect(match.scale).toEqual({ hp, damage });
    expect(match.reward).toEqual({ stone, rep: 15, essence: 15 });
  },
);

test('修为差以镜像减我方，同境两层内为中等，跨境优先看境界', () => {
  for (const [realm, layer, risk] of [
    [1, 9, -1],
    [2, 2, -1],
    [2, 3, 0],
    [2, 7, 0],
    [2, 8, 1],
    [3, 1, 1],
  ]) {
    const [match] = advise(withRows({ ...target, realm, layer })).candidates;
    expect(match.gap).toEqual({ realms: realm - 2, layers: layer - 5, risk });
  }
  expect(advise({ hero: {} }).candidates[0].gap).toBeNull();
});

test('只承认同一 UTC 日的有效领奖计数，显式零与缺省分开', () => {
  for (const wins of [0, 1, 2, 3]) {
    expect(advise(withBook({ ...book, spar_wins: wins })).daily).toEqual({
      wins,
      limit: 3,
      remaining: 3 - wins,
    });
  }
  for (const value of [
    undefined,
    null,
    false,
    '',
    '1',
    '3',
    Number.MAX_SAFE_INTEGER + 1,
    -1,
    0.5,
    4,
    NaN,
    Infinity,
    -Infinity,
    {},
    [],
    1n,
  ]) {
    expect(advise(withBook({ ...book, spar_wins: value })).daily).toBeNull();
    expect(advise(withBook({ ...book, spar_limit: value })).daily).toBeNull();
  }
  for (const value of [
    undefined,
    null,
    [],
    new Date(),
    {},
    { ...book, day: '2026-02-31' },
  ]) {
    expect(advise(withBook(value)).daily).toBeNull();
  }
  for (const today of [
    null,
    day - 1,
    day + 1,
    -1,
    Infinity,
    NaN,
    Number.MAX_SAFE_INTEGER,
  ]) {
    expect(advise({}, today).daily).toBeNull();
  }
  expect(deriveSparAdvisor(null)).toMatchObject({
    daily: null,
    candidates: [],
    player: null,
  });
});

test('单榜和旧版全榜排除本人，活动镜像只按有效榜单编号匹配，越界和混榜不投影', () => {
  const rows = [
    { ...hero, user_id: 42, rank: 1 },
    { ...target, rank: 2 },
  ];
  for (const board of ['gear', 'tower', 'realm']) {
    for (const response of [
      { self: 42, [board]: rows },
      { board, me: { user_id: 42 }, [board]: rows },
    ]) {
      const report = advise({
        ...withBook({ ...book, active: { kind: 'spar', id: '7' } }),
        board,
        data: response,
      });
      expect(report.candidates).toHaveLength(1);
      expect(report.candidates[0]).toMatchObject({ rank: 2, current: true });
      expect(report.conflicts).toEqual(['battle']);
    }
  }
  for (const response of [
    { ...data, me: {} },
    { ...data, board: 'gear' },
    { ...data, realm: new Array(21) },
    { ...data, realm: { length: 1, 0: target } },
    { ...data, realm: [target, { ...target, rank: 2 }] },
    { ...data, realm: [{ ...target, rank: 2 }] },
  ]) {
    expect(advise({ data: response }).candidates).toEqual([]);
  }
});

test('异常目标不产生倍率、奖励或低风险建议，不影响同榜的可核对目标', () => {
  for (const patch of [
    { realm: -1 },
    { realm: 7 },
    { realm: null },
    { realm: NaN },
    { layer: 0 },
    { layer: 10 },
    { layer: 2.5 },
    { layer: Infinity },
    { class: '__proto__' },
    { class: 'constructor' },
    { class: ['mage'] },
    { class: null },
  ]) {
    const report = advise(
      withRows({ ...target, ...patch }, { ...target, rank: 2, user_id: 9 }),
    );
    expect(report.partial).toBe(true);
    expect(report.candidates.map((item) => item.rank)).toEqual([2]);
  }
});

test('只取自有数据属性，跳过原型、访问器、抛错描述符和已撤销代理', () => {
  const trap = mock(() => {
    throw new Error('must not run');
  });
  const own = (source, key) =>
    Object.defineProperty({ ...source }, key, { get: trap });
  const inherited = Object.create(own(book, 'spar_wins'));
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const hostile = new Proxy(
    {},
    {
      getOwnPropertyDescriptor: () => {
        throw new Error('bad descriptor');
      },
    },
  );
  for (const source of [
    inherited,
    own(book, 'spar_wins'),
    hostile,
    revoked.proxy,
  ]) {
    expect(advise(withBook(source)).daily).toBeNull();
  }
  const rows = [target];
  Object.defineProperty(rows, 0, { get: trap });
  expect(advise({ data: { ...data, realm: rows } }).candidates).toEqual([]);
  expect(advise(withRows(own(target, 'class'))).candidates).toEqual([]);
  expect(advise({ hero: own(hero, 'layer') }).player).toBeNull();
  expect(deriveSparAdvisor(own(snapshot, 'world'), day).daily).toBeNull();
  expect(
    advise({ data: { ...data, realm: revoked.proxy } }).candidates,
  ).toEqual([]);
  expect(trap).not.toHaveBeenCalled();
});

test('别名共用单次描述符读取，不触发普通取值，也不展开无关字段', () => {
  const reads = new Set();
  const shared = new Proxy(
    { ...target, ...hero },
    {
      get() {
        throw new Error('unexpected read');
      },
      getOwnPropertyDescriptor(source, key) {
        if (reads.has(key)) throw new Error('second read');
        reads.add(key);
        return Reflect.getOwnPropertyDescriptor(source, key);
      },
    },
  );
  const report = advise({ hero: shared, ...withRows(shared) });
  expect(report.candidates[0].gap).toEqual({ realms: 0, layers: 0, risk: 0 });
  expect(reads.has('name')).toBe(false);
});

test('战斗、游历与闭关占用覆盖主角快照与世界视图，缺失数据不推断空闲', () => {
  expect(advise({ hero: { ...hero, battle: {} } }).conflicts).toEqual([
    'battle',
  ]);
  for (const kind of ['travel', 'meditation']) {
    expect(advise({ hero: { ...hero, [kind]: {} } }).conflicts).toEqual([kind]);
    expect(
      advise({ world: { duelBook: book, [kind]: { active: {} } } }).conflicts,
    ).toEqual([kind]);
    expect(
      advise({ world: { duelBook: book, [kind]: { active: 'yes' } } })
        .uncertain,
    ).toBe(true);
  }
  expect(advise({ world: {} }).uncertain).toBe(true);
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});
let tree;
afterEach(() => {
  act(() => tree?.unmount());
});

function mount(props, seconds = (day + 1) * 86400 - 1) {
  const listeners = new Set();
  const clock = {
    getSnapshot: () => seconds,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const ownerDocument = { activeElement: null };
  const toggle = {
    focus: mock(() => {
      ownerDocument.activeElement = toggle;
    }),
  };
  const picker = { ownerDocument };
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <WendaoClockContext.Provider value={clock}>
          <SparAdvisorPanel {...snapshot} {...props} />
        </WendaoClockContext.Provider>
      </I18nextProvider>,
      {
        createNodeMock: ({ type }) =>
          type === 'button' ? toggle : type === 'select' ? picker : null,
      },
    );
  });
  const button = () => tree.root.findByType('button');
  expect(button().props['aria-expanded']).toBe(false);
  expect(button().props.type).toBe('button');
  expect(tree.root.findAllByType('select')).toHaveLength(0);
  const click = () => act(() => button().props.onClick());
  click();
  return {
    button,
    click,
    toggle,
    picker,
    ownerDocument,
    text: () => JSON.stringify(tree.toJSON()),
    midnight() {
      act(() => {
        seconds++;
        for (const listener of listeners) listener();
      });
    },
  };
}

test('切换榜上预览只影响本地对比，优先展示当前对手并提示冲突', () => {
  const ui = mount({
    ...withRows(target, { ...hero, user_id: 8, rank: 2 }),
    ...withBook({ ...book, active: { kind: 'spar', id: '8' } }),
  });
  expect(ui.text()).toContain('今日已领奖胜场 1 / 3');
  expect(ui.text()).toContain('剩余有奖次数 2');
  expect(ui.text()).toContain('战斗或斗法进行中');
  expect(ui.text()).toContain('预计灵石 200 · 声望 15 · 器魂 15');
  expect(ui.text()).toContain('UTC 00:00');
  const select = tree.root.findByType('select');
  expect(select.props.value).toBe(2);
  expect(ui.text()).toContain('流派相同');
  act(() => select.props.onChange({ target: { value: '1' } }));
  expect(ui.text()).toContain('镜像 · 元婴 1 层 · 法修');
  expect(ui.text()).toContain('境界 +1 · 层数 -4');
  expect(ui.text()).toContain('预计镜像生命 146% · 伤害 139%');
  expect(ui.text()).toContain('预计灵石 240');
  expect(ui.text()).toContain('风险较高');
  expect(ui.text()).toContain('流派不同');
  expect(tree.root.findAllByType('button')).toHaveLength(1);
});

test('服务器先于 UTC 换日，旧契约的胜场、奖励与当前对手即时失效', () => {
  const reset = (day + 1) * 86400 - 8 * 3600;
  const ui = mount(
    {
      ...withBook({ ...book, active: { kind: 'spar', id: '7' } }),
      sectState: { sect: { daily: { day: book.day, reset_at: reset } } },
    },
    reset - 1,
  );
  expect(ui.text()).toContain('剩余有奖次数 2');
  expect(ui.text()).toContain('当前对手');
  ui.midnight();
  expect(ui.button().props['aria-expanded']).toBe(true);
  expect(ui.text()).toContain('今日领奖数据暂缺');
  expect(ui.text()).not.toMatch(
    /已领奖胜场|剩余有奖次数|预计灵石|当前对手|战斗或斗法进行中/,
  );
  expect(ui.text()).toContain('预计镜像生命 146%');
});

test('服务器日期冲突或换日时间不可核对时，不显示已领、可领或奖满', () => {
  const trap = mock(() => {
    throw new Error('unreadable reset');
  });
  const reset = (day + 1) * 86400;
  for (const daily of [
    { day: '2027-01-01', reset_at: reset + 86400 },
    { day: book.day },
    { day: book.day, reset_at: reset + 1 },
    { day: book.day, reset_at: reset + 86400 },
    { day: book.day, reset_at: String(reset) },
    { day: book.day, reset_at: Number.MAX_SAFE_INTEGER + 1 },
    Object.defineProperty({ day: book.day }, 'reset_at', { get: trap }),
  ]) {
    const report = advise({ sectState: { sect: { daily } } });
    expect(report.daily).toBeNull();
  }
  expect(trap).not.toHaveBeenCalled();
});

test('服务器换日后仍保留主角自身的战斗占用，折叠重开不恢复过期数字', () => {
  const reset = (day + 1) * 86400 - 8 * 3600;
  const ui = mount(
    {
      hero: { ...hero, battle: {} },
      sectState: { sect: { daily: { day: book.day, reset_at: reset } } },
    },
    reset - 1,
  );
  ui.click();
  ui.midnight();
  ui.click();
  expect(ui.text()).toContain('战斗或斗法进行中');
  expect(ui.text()).toContain('今日领奖数据暂缺');
  expect(ui.text()).not.toMatch(/剩余有奖次数|预计灵石/);
});

test('宗门日历未加载时，更新过的主角天象也能排除过期契约', () => {
  const ui = mount({
    hero: { ...hero, tide: { day: '2027-01-01' } },
    ...withBook({ ...book, spar_wins: 3 }),
  });
  expect(ui.text()).toContain('今日领奖数据暂缺');
  expect(ui.text()).not.toMatch(/剩余有奖次数 0|已达上限/);
});

test('超额后清楚显示无奖，不留下单场收益预期', () => {
  const ui = mount(withBook({ ...book, spar_wins: 3 }));
  expect(ui.text()).toContain('剩余有奖次数 0');
  expect(ui.text()).toContain('继续切磋不再发奖');
  expect(ui.text()).not.toContain('预计灵石');
});

test('缺省快照不伪造 0 次、风险或获奖数字', () => {
  const ui = mount({ data: undefined, world: undefined });
  expect(ui.text()).toContain('今日领奖数据暂缺');
  expect(ui.text()).toContain('对手数据暂缺');
  expect(ui.text()).not.toMatch(
    /已领奖胜场 0|剩余有奖次数 0|风险较低|预计灵石|NaN|Infinity/,
  );
});

test.each([true, false])(
  '换日收起，仅在预览控件有焦点时回退到展开按钮（%s）',
  (inside) => {
    const ui = mount();
    const outside = {};
    ui.ownerDocument.activeElement = inside ? ui.picker : outside;
    ui.midnight();
    expect(ui.button().props['aria-expanded']).toBe(false);
    expect(tree.root.findAllByType('select')).toHaveLength(0);
    expect(ui.ownerDocument.activeElement).toBe(inside ? ui.toggle : outside);
    expect(ui.toggle.focus).toHaveBeenCalledTimes(inside ? 1 : 0);
    ui.click();
    expect(ui.text()).toContain('今日领奖数据暂缺');
    expect(ui.text()).not.toContain('剩余有奖次数 2');
    expect(ui.text()).not.toContain('预计灵石');
    expect(ui.text()).toContain('预计镜像生命 146%');
  },
);

test('R35-GP 七语文案位于保护区之后，插值和字形完整', () => {
  const prefix = 'games.wendao.sparAdvisor.';
  const source = readFileSync(
    new URL('./SparAdvisorPanel.jsx', import.meta.url),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*'(games\.wendao\.sparAdvisor\.\w+)'/g),
      ([, key]) => key,
    ),
  );
  expect(used.size).toBe(26);
  const markers = (line) => (line.match(/{{\w+}}/g) || []).sort();
  for (const lang of ['en', 'fr', 'ja', 'ru', 'vi', 'zh-CN', 'zh-TW']) {
    const file = new URL(
      '../../../../i18n/locales/' + lang + '.json',
      import.meta.url,
    );
    const { translation } = JSON.parse(readFileSync(file, 'utf8'));
    const reset = translation[prefix + 'reset'];
    expect(reset, lang).toMatch(/UTC 00:00|00:00 UTC/);
    expect(reset, lang).toMatch(
      /服务器|伺服器|サーバー|server|serveur|сервер|máy chủ/iu,
    );
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    for (const key of labels) {
      const value = translation[key];
      expect(markers(value), key).toEqual(markers(zh.translation[key]));
      const text = value.replace(/{{\w+}}/g, '').trim();
      expect(text, key).not.toBe('');
      expect(text, key).not.toMatch(/[{}]|游戏币|遊戲幣|\bcoins?\b/iu);
      if (lang === 'ja')
        expect(text, key).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(text, key).not.toMatch(
          /[镜与顾问领奖胜场余数据暂计悬赏对达继续发战斗进结后游历闭关时览单层预伤灵声风较为观击择仅两级实际库]/u,
        );
    }
  }
});

test('负零不能冒充有效的零胜或境界，空洞排行榜不读取原型行', () => {
  expect(advise(withBook({ ...book, spar_wins: -0 })).daily).toBeNull();
  expect(advise(withRows({ ...target, realm: -0 })).candidates).toEqual([]);
  const rows = Array(1);
  Object.setPrototypeOf(rows, [target]);
  expect(advise({ data: { ...data, realm: rows } }).candidates).toEqual([]);
});

test('只读取一次活动对象类型，变化的代理不产生互相矛盾的占用与对手标记', () => {
  const getPrototypeOf = mock(() => {
    throw Error('second inspection');
  }).mockImplementationOnce(() => Object.prototype);
  const active = new Proxy({ kind: 'spar', id: '7' }, { getPrototypeOf });
  const report = advise(withBook({ ...book, active }));
  expect(report.conflicts).toContain('battle');
  expect(report.candidates[0].current).toBe(true);
  expect(report.duelOnly).toBe(true);
  expect(getPrototypeOf).toHaveBeenCalledTimes(1);
});
