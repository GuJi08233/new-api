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
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../i18n/locales/zh-CN.json';
import { WendaoClockContext, WendaoContext } from './context';
import DailyGamesHubPanel from './DailyGamesHubPanel';
import PhoneSheet from './Sheet';
import { dailyGames, deriveDailyGamesHub, hubUtcDay } from './daily_games_hub';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

const prefix = 'games.wendao.dailyGamesHub.';
const day = '2026-03-01';
const now = Date.parse(day + 'T23:59:59Z') / 1000;
const today = hubUtcDay(now);
const board = { day, done: true };
const pending = { day, done: false };

function snapshot(hero = {}, sect = {}) {
  return {
    heroState: { loaded: true, hero: { now, ...hero } },
    sectState: { loaded: true, sect: { now, founded: true, ...sect } },
  };
}

test('30/30 张卡片逐项对应 dailyReceiptArchives、收据 JSON 字段、板块、标题和锚点', () => {
  const go = readFileSync(
    new URL('../../../../../../pkg/wendao/receipt.go', import.meta.url),
    'utf8',
  );
  const archive = go.match(
    /func \(s \*Save\) dailyReceiptArchives\(\)[\s\S]*?\n}/,
  )[0];
  const receipts = go.match(/type Receipt struct \{[\s\S]*?\n}/)[0];
  const names = [...archive.matchAll(/&s\.(\w+)Archive/g)].map(
    ([, name]) => name,
  );
  expect(names).toHaveLength(30);
  expect(new Set(names).size).toBe(30);
  expect(dailyGames).toHaveLength(30);
  const receiptIds = new Set();
  for (const name of names) {
    const field = receipts
      .split('\n')
      .find((line) => line.trim().startsWith(name + ' '));
    const id = field?.match(/json:"(\w+),omitempty"/)?.[1];
    expect(id, name).toBeDefined();
    receiptIds.add(id);
    const entry = dailyGames.find((game) => game.id === id);
    expect(entry, name).toBeDefined();
    const folder = entry.section === 'sect' ? '../sect' : entry.section;
    const card = readFileSync(
      new URL(`${folder}/${name}Card.jsx`, import.meta.url),
      'utf8',
    );
    expect(card, name).toContain(`t('${entry.title}')`);
    const anchor = entry.target.anchor ?? entry.target.sheetAnchor;
    expect(card, name).toContain(`className='${anchor}'`);
  }
  expect(receiptIds.size).toBe(30);
  expect(dailyGames.map(({ id }) => id).sort()).toEqual([...receiptIds].sort());
});

test('仅八项公开日盘可核实，未解出也可能已结算，累计印记与独立盘不计入进度', () => {
  const state = snapshot(
    {
      star_observatory: board,
      stele_cipher: { ...board, solved: false },
      pill_refine: pending,
      forge_temper: board,
      relic_dig: pending,
      realm_compass: pending,
      beast_lure_marks: { solves: 12 },
      heart_lamp: { solves: 6 },
      jade_sort: board,
      rune_sum: board,
      peak_sight: pending,
    },
    {
      market_appraise: pending,
      garden_brew: board,
      arena_drill: pending,
      lotus_balance: board,
    },
  );
  const { games, known, completed } = deriveDailyGamesHub(state, today);
  expect(known).toBe(8);
  expect(completed).toBe(4);
  const ids = (status) =>
    games
      .filter((game) => game.status === status)
      .map(({ id }) => id)
      .sort();
  expect(ids('done')).toEqual([
    'forge_temper',
    'garden_brew',
    'star_observatory',
    'stele_cipher',
  ]);
  expect(ids('pending')).toEqual([
    'market_appraise',
    'pill_refine',
    'realm_compass',
    'relic_dig',
  ]);
  expect(ids('unknown')).toHaveLength(22);
});

test('缺省、非法日历、过期、回拨、未加载与异常布尔值均不得冒充今日进度', () => {
  const unloaded = snapshot({ relic_dig: board });
  unloaded.heroState.loaded = false;
  for (const state of [
    undefined,
    null,
    {},
    unloaded,
    snapshot({ now: now + 1, relic_dig: board }),
    snapshot({ now: now - 86400, stele_cipher: board }),
    snapshot({ now: String(now), pill_refine: pending }),
    snapshot({}, { founded: false, garden_brew: pending }),
    snapshot({}, { now: null, market_appraise: board }),
    ...[
      null,
      [],
      {},
      { day },
      { done: true },
      { day, solved: true },
      { day, done: 0 },
      { day, done: 'false' },
      { day, done: null },
      { day: '2026-02-29', done: true },
      { day: '2026-03-02', done: true },
      { day: '2026-02-28', done: false },
      { day: day + 'T00:00:00Z', done: true },
      { ...board, clock_stale: true },
      { ...board, clock_stale: null },
      { ...board, reset_at: now - 1 },
      { ...board, reset_at: 'invalid' },
    ].map((view) => snapshot({ forge_temper: view }, { garden_brew: view })),
  ]) {
    const result = deriveDailyGamesHub(state, today);
    expect(result.known).toBe(0);
    expect(result.games.every(({ status }) => status === 'unknown')).toBe(true);
  }
  for (const bad of [
    null,
    undefined,
    NaN,
    -1,
    1.5,
    Infinity,
    String(now),
    253402300800,
  ]) {
    expect(hubUtcDay(bad)).toBeNull();
    expect(deriveDailyGamesHub(snapshot({ relic_dig: board }), bad).known).toBe(
      0,
    );
  }
});

test('日盘与结算条件冲突、计数损坏或视图过期时不显示完成状态', () => {
  const broken = snapshot(
    {
      forge_temper: { ...board, steps: ['gentle'] },
      star_observatory: { ...pending, hits: 3, attempts: [{}, {}, {}] },
      stele_cipher: { ...pending, solved: true },
      realm_compass: { ...board, attempts: [{}], solved: false },
      pill_refine: { ...pending, probes: [{}, {}, {}] },
      relic_dig: { ...pending, full: NaN },
    },
    {
      garden_brew: { ...pending, attempts: [{}, {}, {}, {}] },
      market_appraise: { ...board, count: Infinity },
    },
  );
  for (const state of [
    broken,
    snapshot({ clock_stale: true, forge_temper: board }),
    snapshot({}, { reset_at: now, garden_brew: pending }),
    snapshot({ relic_dig: { ...pending, probes: null } }),
    snapshot({ relic_dig: { ...pending, probes: [], traps_hit: 1 } }),
    snapshot({ relic_dig: { ...board, traps_hit: NaN } }),
    snapshot({ star_observatory: { ...board, attempts: [{}] } }),
    snapshot({ star_observatory: { ...board, hits: NaN } }),
    snapshot({ stele_cipher: { ...board, solves: -Infinity } }),
  ]) {
    const report = deriveDailyGamesHub(state, today);
    expect(report.games.filter((game) => game.status !== 'unknown')).toEqual(
      [],
    );
    expect(report.known).toBe(0);
  }
});

test('只有试丹和灵丹调和可在结算后仍有库存已满标记', () => {
  const full = { ...board, full: true };
  const state = snapshot(
    {
      star_observatory: full,
      stele_cipher: full,
      pill_refine: full,
      forge_temper: full,
      relic_dig: full,
      realm_compass: full,
    },
    { market_appraise: full, garden_brew: full },
  );
  const { games, known, completed } = deriveDailyGamesHub(state, today);
  expect(known).toBe(2);
  expect(completed).toBe(2);
  expect(games.filter((g) => g.status === 'done').map((g) => g.id)).toEqual([
    'pill_refine',
    'garden_brew',
  ]);
});

test('达到次数上限、正常提前结算、仅试探尚未结算可区分', () => {
  const state = snapshot(
    {
      forge_temper: { ...board, steps: ['gentle', 'steady', 'quench'] },
      star_observatory: { ...board, hits: 3, attempts: [{}, {}, {}] },
      stele_cipher: { ...board, solved: false, attempts: [{}, {}, {}, {}] },
      realm_compass: { ...pending, solved: false, attempts: [] },
      pill_refine: { ...pending, probes: [{}, {}] },
      relic_dig: { ...pending, probes: [{}, {}, {}] },
    },
    {
      garden_brew: { ...board, solved: true, attempts: [{}] },
      market_appraise: { ...pending, probes: [{}, {}] },
    },
  );
  expect(deriveDailyGamesHub(state, today)).toMatchObject({
    known: 8,
    completed: 4,
  });
});

test('不执行访问器，不读取原型、数组、撤销代理或异常 descriptor，不影响其他卡片', () => {
  const fail = mock(() => {
    throw new Error('must not read');
  });
  const revoked = Proxy.revocable(board, {});
  revoked.revoke();
  const poison = new Proxy(board, {
    getOwnPropertyDescriptor() {
      throw new Error('bad descriptor');
    },
  });
  const fake = Object.defineProperty({ day }, 'done', { get: fail });
  const state = snapshot(
    {
      pill_refine: Object.create(board),
      forge_temper: Object.assign([], board),
      star_observatory: fake,
      realm_compass: poison,
      relic_dig: revoked.proxy,
      stele_cipher: Object.assign(Object.create(null), pending),
    },
    {
      garden_brew: Object.defineProperty({ ...board }, 'clock_stale', {
        get: fail,
      }),
    },
  );
  Object.defineProperty(state.sectState.sect, 'market_appraise', { get: fail });
  expect(deriveDailyGamesHub(state, today)).toMatchObject({
    known: 1,
    completed: 0,
  });
  expect(deriveDailyGamesHub(Object.create(state), today).known).toBe(0);
  const guarded = Object.defineProperty({}, 'heroState', { get: fail });
  expect(deriveDailyGamesHub(guarded, today).known).toBe(0);
  const noNavigation = Object.defineProperty({}, 'go', { get: fail });
  expect(deriveDailyGamesHub(noNavigation, today).go).toBeNull();
  expect(deriveDailyGamesHub(Object.create({ go: fail }), today).go).toBeNull();
  expect(fail).not.toHaveBeenCalled();
});

test('原型上的 done 和 value 不能将缺失值或访问器变成已完成', () => {
  const state = snapshot({
    relic_dig: { day },
    forge_temper: Object.defineProperty({ day }, 'done', {
      get() {
        throw new Error('unexpected getter');
      },
    }),
  });
  const prototype = Object.prototype;
  const saved = Object.getOwnPropertyDescriptors(prototype);
  let result;
  try {
    Object.defineProperty(prototype, 'done', {
      value: true,
      configurable: true,
    });
    Object.defineProperty(prototype, 'value', {
      value: true,
      configurable: true,
    });
    result = deriveDailyGamesHub(state, today);
  } finally {
    for (const key of ['value', 'done']) {
      if (Object.hasOwn(saved, key))
        Object.defineProperty(prototype, key, saved[key]);
      else delete prototype[key];
    }
  }
  expect(result.known).toBe(0);
});

test('缺失字段不取继承的访问器，进度计数和日期的访问器也不执行', () => {
  const getter = mock(() => {
    throw new Error('unexpected read');
  });
  const state = snapshot({
    forge_temper: Object.defineProperty({ ...board }, 'steps', { get: getter }),
    relic_dig: { day },
    star_observatory: Object.defineProperty({ ...board }, 'hits', {
      get: getter,
    }),
    realm_compass: Object.defineProperty({ done: true }, 'day', {
      get: getter,
    }),
    stele_cipher: pending,
  });
  const saved = Object.getOwnPropertyDescriptor(Object.prototype, 'done');
  let report;
  try {
    Object.defineProperty(Object.prototype, 'done', {
      get: getter,
      configurable: true,
    });
    report = deriveDailyGamesHub(state, today);
  } finally {
    if (saved) Object.defineProperty(Object.prototype, 'done', saved);
    else delete Object.prototype.done;
  }
  expect(getter).not.toHaveBeenCalled();
  expect(report).toMatchObject({ known: 1, completed: 0 });
});

test('别名共享同一份 descriptor 快照，读取失败后也不重试', () => {
  const counts = new Map();
  const prototype = mock(Reflect.getPrototypeOf);
  const shared = new Proxy(board, {
    getPrototypeOf: prototype,
    get() {
      throw new Error('unsafe property read');
    },
    getOwnPropertyDescriptor(target, key) {
      counts.set(key, (counts.get(key) || 0) + 1);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const fail = mock(() => {
    throw new Error('unavailable');
  });
  const bad = new Proxy(board, { getOwnPropertyDescriptor: fail });
  const state = snapshot(
    { relic_dig: shared, star_observatory: bad, stele_cipher: bad },
    { garden_brew: shared },
  );
  const result = deriveDailyGamesHub(state, today);
  expect(result.known).toBe(2);
  expect(result.completed).toBe(2);
  expect(prototype).toHaveBeenCalledTimes(1);
  expect(counts.get('done')).toBe(1);
  expect([...counts.values()].every((n) => n === 1)).toBe(true);
  expect(new Set(fail.mock.calls.map(([, key]) => key)).size).toBe(
    fail.mock.calls.length,
  );
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function renderHub(state, options) {
  let seconds = now;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => seconds,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={state}>
          <WendaoClockContext.Provider value={clock}>
            <DailyGamesHubPanel />
          </WendaoClockContext.Provider>
        </WendaoContext.Provider>
      </I18nextProvider>,
      options,
    );
  });
  return () =>
    act(() => {
      seconds++;
      for (const listener of listeners) listener();
    });
}

const trigger = () =>
  tree.root.findByProps({ 'data-testid': 'wendao-hud-daily-games' });
const cards = () => tree.root.findAllByType('li');
const click = (button) => act(() => button.props.onClick());
const label = (key) =>
  tree.root
    .findAllByType('button')
    .find((button) => button.children.includes(i18n.t(prefix + key)));
const body = () => JSON.stringify(tree.toJSON());

test('没有共享时钟时不执行外壳的 now 访问器，也不沿用日盘进度', () => {
  const readNow = mock(() => {
    throw new Error('no trusted clock');
  });
  const state = Object.defineProperty(snapshot({ relic_dig: board }), 'now', {
    get: readNow,
  });
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={state}>
          <DailyGamesHubPanel />
        </WendaoContext.Provider>
      </I18nextProvider>,
    );
  });
  click(trigger());
  expect(readNow).not.toHaveBeenCalled();
  expect(body()).toContain('今日进度数据暂缺');
  expect(body()).toContain('共 30 项 · 30 项待查看');
});

test('无快照时完整展示五个板块和 UTC 说明，不将待查看混入未完成', () => {
  renderHub({});
  expect(cards()).toHaveLength(0);
  click(trigger());
  expect(body()).toContain('今日进度数据暂缺');
  expect(body()).toContain('共 30 项 · 30 项待查看');
  expect(body()).toContain('UTC 00:00');
  expect(body()).toContain('仅发修仙资源，零游戏币');
  expect(body()).not.toMatch(/0\s*\/\s*30/);
  expect(cards()[0].findByType('button').props.disabled).toBe(true);
  for (const [section, n] of Object.entries({
    world: 7,
    cave: 9,
    sect: 7,
    journey: 6,
    doufa: 1,
    all: 30,
  })) {
    click(label(section));
    expect(cards()).toHaveLength(n);
    for (const card of cards()) {
      expect(card.findByType('strong').children).toEqual(['待查看']);
      if (section !== 'all')
        expect(card.findByType('span').children).toEqual([
          i18n.t(prefix + section),
        ]);
    }
  }
  click(label('pendingOnly'));
  expect(cards()).toHaveLength(0);
  expect(body()).toContain(i18n.t(prefix + 'empty'));
});

test('两个筛选取交集，顶部全局进度独立于筛选，关闭和重新打开重置筛选', () => {
  const verified = {
    star_observatory: board,
    stele_cipher: pending,
    relic_dig: pending,
  };
  renderHub(snapshot(verified));
  click(trigger());
  const total = cards().length;
  const unknown = total - Object.keys(verified).length;
  expect(total).toBe(30);
  click(label('pendingOnly'));
  expect(cards().map((card) => card.props['data-game'])).toEqual([
    'stele_cipher',
    'relic_dig',
  ]);
  click(label('world'));
  expect(cards()).toHaveLength(1);
  expect(cards()[0].props['data-game']).toBe('stele_cipher');
  expect(body()).toContain('今日已完成 1 项，已核实 3 项');
  expect(body()).toContain(`共 ${total} 项 · ${unknown} 项待查看`);
  click(tree.root.findByProps({ 'data-testid': 'wendao-sheet-close' }));
  expect(trigger().props['aria-expanded']).toBe(false);
  click(trigger());
  expect(cards()).toHaveLength(total);
});

test('每项只关闭并调用一次 go，保留洞府子页、宗门页签、世界抽屉和历练斗法路径', () => {
  const go = mock();
  const write = mock();
  renderHub({
    go,
    patchState: write,
    syncTravelHero: write,
    syncSectState: write,
  });
  // 每个入口独立核对板块、子页、卡片锚点和可选的抽屉 ID。
  const destinations = {
    star_observatory: ['world', null, 'wd-observatory'],
    stele_cipher: ['world', null, 'wd-stele'],
    qi_slide: ['world', null, 'cv-qi-slide'],
    lantern_hall: ['world', null, 'wd-lantern'],
    heart_lamp: ['world', 'meditation', 'wd-lamp', 'world-meditation'],
    vein_breath: ['world', 'meditation', 'wd-breath', 'world-meditation'],
    talisman_seal: ['world', 'arms', 'wd-seal', 'world-arms'],
    jade_sort: ['cave', 'rooms', 'cv-jade'],
    rune_sum: ['cave', 'rooms', 'cv-rune-sum'],
    yin_yang_flip: ['cave', 'rooms', 'cv-flip'],
    spirit_graft: ['cave', 'rooms', 'wd-graft'],
    pill_refine: ['cave', 'furnace', 'wd-pill-refine'],
    pill_balance: ['cave', 'furnace', 'cv-balance'],
    forge_temper: ['cave', 'forge', 'wd-temper'],
    beast_lure: ['cave', 'beasts', 'wd-lure'],
    meridian_flow: ['cave', 'meridian', 'wd-flow'],
    bell_chime: ['sect', 'overview', 'sc-bell-chime'],
    rune_nonogram: ['sect', 'overview', 'sc-rune'],
    array_align: ['sect', 'overview', 'sc-array-align'],
    garden_brew: ['sect', 'garden', 'sc-brew'],
    lotus_balance: ['sect', 'garden', 'sc-lotus'],
    market_appraise: ['sect', 'market', 'sc-appraise'],
    arena_drill: ['sect', 'arena', 'sc-drill'],
    relic_dig: ['journey', 'map', 'wd-relic'],
    four_palace: ['journey', 'map', 'jn-palace'],
    peak_sight: ['journey', 'map', 'jn-peak'],
    realm_compass: ['journey', 'map', 'wd-compass'],
    tower_seal: ['journey', 'tower', 'wd-tseal', 'journey-tower'],
    tribulation_ward: ['journey', 'hero', 'wd-ward', 'hero'],
    sword_stance: ['journey', 'doufa', 'df-sword', 'journey-practice'],
  };
  expect(Object.keys(destinations)).toHaveLength(30);
  for (const [index, { id, title }] of dailyGames.entries()) {
    const [part, page, anchor, sheetId] = destinations[id];
    const pageKey = part === 'world' || part === 'cave' ? 'view' : 'tab';
    click(trigger());
    const item = tree.root.findByProps({ 'data-game': id });
    expect(item.findByType('h3').children).toEqual([i18n.t(title)]);
    expect(item.findByType('p').children).toEqual([i18n.t(prefix + id)]);
    click(item.findByType('button'));
    expect(go).toHaveBeenCalledTimes(index + 1);
    expect(go, id).toHaveBeenLastCalledWith({
      part,
      ...(page && { [pageKey]: page }),
      ...(sheetId ? { sheetId, sheetAnchor: anchor } : { anchor }),
    });
    expect(tree.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
  }
  expect(write).not.toHaveBeenCalled();
});

test('同一打坐抽屉按目标分别滚动至心灯与引气，不在其他抽屉消费跳转', () => {
  const original = globalThis.document;
  const clearFocus = mock();
  const lamp = { scrollIntoView: mock() };
  const breath = { scrollIntoView: mock() };
  const layer = { parentElement: null };
  const dialog = {
    closest: () => layer,
    querySelectorAll: () => [],
    getElementsByClassName: (key) =>
      ({ 'wd-lamp': [lamp], 'wd-breath': [breath] })[key] || [],
    focus: mock(),
  };
  const sheet = (id, sheetId) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider
        value={{
          clearFocus,
          focus: dailyGames.find((g) => g.id === id).target,
        }}
      >
        <PhoneSheet open sheetId={sheetId} />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  try {
    globalThis.document = {
      addEventListener: mock(),
      removeEventListener: mock(),
    };
    act(() => {
      tree = create(sheet('heart_lamp', 'world-arms'), {
        createNodeMock: ({ props }) =>
          props.role === 'dialog' ? dialog : null,
      });
    });
    expect(clearFocus).not.toHaveBeenCalled();
    act(() => tree.update(sheet('heart_lamp', 'world-meditation')));
    expect(lamp.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(breath.scrollIntoView).not.toHaveBeenCalled();
    act(() => tree.update(sheet('vein_breath', 'world-meditation')));
    expect(breath.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(lamp.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(clearFocus).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    tree = null;
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});

test('UTC 换日与前往时经 PhoneSheet 释放背景并将焦点交还入口，新一天不沿用旧进度', () => {
  const original = globalThis.document;
  const doc = { addEventListener: mock(), removeEventListener: mock() };
  const entry = {
    isConnected: true,
    getClientRects: () => [1],
    closest: () => null,
    focus: mock(() => {
      doc.activeElement = entry;
    }),
  };
  const phone = {};
  const layer = { parentElement: phone };
  phone.children = [entry, layer];
  const dialog = {
    closest: (selector) => (selector === '.wd-phone' ? phone : layer),
    querySelectorAll: () => [],
    focus: () => {
      doc.activeElement = dialog;
    },
  };
  const go = mock();
  try {
    globalThis.document = doc;
    const tick = renderHub(
      { ...snapshot({ relic_dig: board }), go },
      {
        createNodeMock: ({ props }) =>
          props.role === 'dialog' ? dialog : null,
      },
    );
    const open = () =>
      act(() => trigger().props.onClick({ currentTarget: entry }));
    open();
    expect(doc.activeElement).toBe(dialog);
    expect(entry.inert).toBe(true);
    expect(body()).toContain('今日已完成 1 项');
    tick();
    expect(go).not.toHaveBeenCalled();
    expect(trigger().props['aria-expanded']).toBe(false);
    expect(doc.activeElement).toBe(entry);
    expect(entry.inert).toBe(false);
    open();
    expect(body()).toContain('今日进度数据暂缺');
    click(cards()[0].findByType('button'));
    expect(doc.activeElement).toBe(entry);
    expect(entry.inert).toBe(false);
    expect(go).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    tree = null;
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});

for (const lang of ['zh-CN', 'zh-TW', 'en', 'ja', 'fr', 'ru', 'vi']) {
  test(lang + ' 扁平译文位于保护区之后，含所有卡片名、玩法和一致的变量', () => {
    const { translation } = JSON.parse(
      readFileSync(
        new URL(`../../../i18n/locales/${lang}.json`, import.meta.url),
        'utf8',
      ),
    );
    const keys = Object.keys(translation);
    const additions = keys.filter((key) => key.startsWith(prefix));
    expect(keys.indexOf('黄忠')).toBeGreaterThanOrEqual(0);
    expect(keys.indexOf(additions[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    expect(additions.sort()).toEqual(
      Object.keys(zh.translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
    );
    for (const key of additions) {
      const text = translation[key];
      expect(text.trim()).not.toBe('');
      expect((text.match(/{{\w+}}/g) || []).sort()).toEqual(
        (zh.translation[key].match(/{{\w+}}/g) || []).sort(),
      );
      if (lang === 'ja') expect(text, key).toMatch(/[ぁ-んァ-ン]/);
      if (lang === 'zh-TW')
        expect(text, key).not.toMatch(
          /[经脉图鉴优冲级贯数顺总灵锁从单额鸣规仅览库战发游戏币带门转阵阴阳钟筛项进验实资两栏号连续与复笼标绝对挡后让侧见边缘]/,
        );
    }
    for (const { id, title } of dailyGames) {
      expect(translation[title]?.trim(), title).toBeTruthy();
      expect(translation[prefix + id]?.trim(), id).toBeTruthy();
    }
    expect(translation[prefix + 'lotus_balance']).toMatch(/0.*1/);
    expect(translation[prefix + 'rune_sum']).toMatch(/1.*4.*\+.*−/);
    expect(translation[prefix + 'peak_sight']).toMatch(/1.*4/);
    // 盘面大小不是可探查次数，三枚原石最多探两次，九间石室最多探三次。
    expect(
      translation[prefix + 'market_appraise'].match(/\d+/g)?.sort(),
    ).toEqual(['2', '3']);
    expect(translation[prefix + 'relic_dig'].match(/\d+/g)?.sort()).toEqual([
      '3',
      '9',
    ]);
  });
}
