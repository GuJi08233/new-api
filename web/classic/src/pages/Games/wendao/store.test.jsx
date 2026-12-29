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

import React, { useContext, useEffect, useState } from 'react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from 'bun:test';
import { dailyGames } from './daily_games_hub';
import DailyGamesHubPanel from './DailyGamesHubPanel';

const i18n = i18next.createInstance();

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const ok = (data) => Promise.resolve({ data: { success: true, data } });

function ensureModuleMock(specifier, requiredKeys, factory) {
  const resolved = require.resolve(specifier);
  const flag = Symbol.for(`wendao.test.mockSuperset:${resolved}`);
  const cached = require.cache[resolved];
  if (
    !globalThis[flag] &&
    cached?.exports &&
    requiredKeys.some((key) => !(key in cached.exports))
  ) {
    delete require.cache[resolved];
  }
  mock.module(specifier, factory);
  globalThis[flag] = true;
}

const SEMI_KEYS = [
  'Avatar',
  'Badge',
  'Banner',
  'Button',
  'Card',
  'Checkbox',
  'Collapse',
  'ConfigProvider',
  'Divider',
  'Dropdown',
  'Empty',
  'Input',
  'InputNumber',
  'Modal',
  'Pagination',
  'Popover',
  'Progress',
  'Radio',
  'RadioGroup',
  'Select',
  'Spin',
  'Switch',
  'TabPane',
  'Table',
  'Tabs',
  'Tag',
  'Toast',
  'Tooltip',
  'Typography',
];

function createSemiMock() {
  const Select = ({ children, value, onChange }) => (
    <select value={value} onChange={(e) => onChange?.(e.target.value)}>
      {children}
    </select>
  );
  Select.Option = ({ children, value }) => (
    <option value={value}>{children}</option>
  );
  const Dropdown = ({ children }) => <>{children}</>;
  Dropdown.Menu = ({ children }) => <div>{children}</div>;
  Dropdown.Item = ({ children, onClick }) => (
    <button type='button' onClick={onClick}>
      {children}
    </button>
  );
  const Collapse = ({ children }) => <div>{children}</div>;
  Collapse.Panel = ({ children }) => <div>{children}</div>;
  const TabPane = ({ children }) => <div>{children}</div>;
  const Tabs = ({ children }) => <div>{children}</div>;
  Tabs.TabPane = TabPane;
  const Radio = ({ children, value }) => (
    <label>
      <input type='radio' value={value} readOnly />
      {children}
    </label>
  );
  const RadioGroup = ({ children }) => <div>{children}</div>;
  Radio.Group = RadioGroup;

  return {
    Avatar: () => null,
    Badge: ({ children }) => <span>{children}</span>,
    Banner: ({ description, children }) => (
      <div>
        {description}
        {children}
      </div>
    ),
    Button: ({ children, onClick, disabled, ...props }) => (
      <button
        type='button'
        aria-label={props['aria-label']}
        aria-pressed={props['aria-pressed']}
        onClick={onClick}
        disabled={disabled}
      >
        {children}
      </button>
    ),
    Card: ({ children }) => <div>{children}</div>,
    Checkbox: ({ children, checked, disabled, onChange }) => (
      <label>
        <input
          type='checkbox'
          checked={checked}
          disabled={disabled}
          onChange={(e) =>
            onChange?.({ target: { checked: e.target.checked } })
          }
        />
        {children}
      </label>
    ),
    Collapse,
    ConfigProvider: ({ children }) => <>{children}</>,
    Divider: () => null,
    Dropdown,
    Empty: ({ title, children }) => (
      <div>
        {title}
        {children}
      </div>
    ),
    Input: ({ value, onChange, ...props }) => (
      <input
        value={value}
        placeholder={props.placeholder}
        onChange={(e) => onChange?.(e.target.value)}
      />
    ),
    InputNumber: ({ value, onChange }) => (
      <input
        type='number'
        value={value}
        onChange={(e) => onChange?.(Number(e.target.value))}
      />
    ),
    Modal: { confirm: () => ({ destroy() {} }) },
    Pagination: () => null,
    Popover: ({ children }) => <>{children}</>,
    Progress: () => null,
    Radio,
    RadioGroup,
    Select,
    Spin: ({ children }) => <div data-testid='semi-spin'>{children}</div>,
    Switch: ({ checked, onChange }) => (
      <input
        type='checkbox'
        checked={Boolean(checked)}
        onChange={(e) => onChange?.(e.target.checked)}
      />
    ),
    TabPane,
    Table: () => null,
    Tabs,
    Tag: ({ children }) => <span>{children}</span>,
    Toast: {
      info: () => {},
      error: () => {},
      warning: () => {},
      success: () => {},
    },
    Tooltip: ({ children }) => <>{children}</>,
    Typography: {
      Text: ({ children }) => <span>{children}</span>,
      Title: ({ children }) => <h3>{children}</h3>,
      Paragraph: ({ children }) => <p>{children}</p>,
    },
  };
}

function createWindowStub(initialHref = 'http://localhost/') {
  const listeners = new Map();
  const parsed0 = new URL(initialHref);
  const stack = [
    {
      href: parsed0.href,
      state: { usr: null, key: 'default', idx: 0 },
    },
  ];
  let idx = 0;

  const syncLocation = (loc, href) => {
    const u = new URL(href);
    loc.href = u.href;
    loc.origin = u.origin;
    loc.pathname = u.pathname;
    loc.search = u.search;
    loc.hash = u.hash;
  };

  const win = {
    location: {
      href: parsed0.href,
      origin: parsed0.origin,
      pathname: parsed0.pathname,
      search: parsed0.search,
      hash: parsed0.hash,
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(
        type,
        list.filter((item) => item !== fn),
      );
    },
    dispatchEvent(event) {
      const target = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...event,
      };
      // 原生回调之间 React 可提交更新，派发过程中已移除的监听不再执行。
      for (const fn of [...(listeners.get(target.type) || [])]) {
        if (!listeners.get(target.type).includes(fn)) continue;
        act(() => {
          fn(target);
        });
      }
      return target;
    },
  };

  const history = {
    get _stack() {
      return stack;
    },
    get _idx() {
      return idx;
    },
    get length() {
      return stack.length;
    },
    get state() {
      return stack[idx]?.state ?? null;
    },
    pushState(state, _title, url) {
      const nextHref = url
        ? new URL(url, win.location.href).href
        : win.location.href;
      stack.splice(idx + 1);
      stack.push({ href: nextHref, state });
      idx = stack.length - 1;
      syncLocation(win.location, nextHref);
    },
    replaceState(state, _title, url) {
      const nextHref = url
        ? new URL(url, win.location.href).href
        : win.location.href;
      stack[idx] = { href: nextHref, state };
      syncLocation(win.location, nextHref);
    },
    go(delta) {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= stack.length) return;
      idx = nextIdx;
      syncLocation(win.location, stack[idx].href);
      win.dispatchEvent({ type: 'popstate', state: stack[idx].state });
    },
    back() {
      this.go(-1);
    },
  };

  win.history = history;
  return win;
}

let getHandler;
let postHandler;
let todoDockPart;
let WendaoConfirmContext;
let WendaoConfirmProvider;
let WendaoStoreProvider;
let normalizeWendaoTarget;
let todoPartOf;
let useWendao;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    nsSeparator: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  });

  ensureModuleMock('../common/sound', ['playSound', 'useGameSound'], () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));

  ensureModuleMock('@douyinfe/semi-ui', SEMI_KEYS, createSemiMock);

  mock.module('../../../helpers', () => ({
    showError: () => {},
    API: {
      get: (url, config) => getHandler(url, config),
      post: (url, body, config) => postHandler(url, body, config),
    },
  }));

  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));

  // 原位恢复真实 useGameInfo，不删除 helpers / common/api 的 require.cache，保证随机执行顺序下跨文件零污染。
  const realUseGameInfo = await import('../common/useGameInfo?real');
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: realUseGameInfo.useGameInfo,
  }));

  ({ todoDockPart } = await import('./Agenda'));
  ({ WendaoConfirmContext, WendaoConfirmProvider } = await import('./confirm'));
  ({ WendaoStoreProvider, normalizeWendaoTarget, todoPartOf, useWendao } =
    await import('./store'));
});

let rendered;
let latest;
const nativeGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  localStorage: globalThis.localStorage,
  history: globalThis.history,
  MutationObserver: globalThis.MutationObserver,
};

function CaptureStore() {
  latest = useWendao();
  return null;
}

const DEFAULT_INFO = {
  balance: 10,
  symbol: '币',
  journey: {},
  world: {},
  sect: {},
  abyss: {},
};

const DEFAULT_AGENDA = {
  goal: { key: 'create', part: 'journey' },
  todos: [],
  guide: [],
};

beforeEach(() => {
  latest = null;
  getHandler = () => ok({});
  postHandler = () => ok({});
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
  const win = createWindowStub();
  globalThis.window = win;
  globalThis.history = win.history;
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };
});

afterEach(async () => {
  await act(async () => rendered?.unmount());
  rendered = null;
  for (const [key, value] of Object.entries(nativeGlobals)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

describe('normalizeWendaoTarget 与 todoPartOf / todoDockPart 洞府升格规则', () => {
  test('游艺录的全部跳转保留原有锚点、子页和页签', () => {
    for (const { id, target } of dailyGames) {
      expect(normalizeWendaoTarget(target), id).toEqual(target);
    }
  });

  test('旧 journey/cave 目标统一升格为 cave 主标签并校验合法 view', () => {
    expect(
      normalizeWendaoTarget({ part: 'journey', tab: 'cave', view: 'furnace' }),
    ).toEqual({
      part: 'cave',
      view: 'furnace',
    });
    expect(normalizeWendaoTarget({ part: 'journey', tab: 'cave' })).toEqual({
      part: 'cave',
      view: 'rooms',
    });
    expect(normalizeWendaoTarget({ part: 'cave', view: 'beasts' })).toEqual({
      part: 'cave',
      view: 'beasts',
    });
    expect(normalizeWendaoTarget({ part: 'cave', view: 'bogus' })).toEqual({
      part: 'cave',
      view: 'rooms',
    });
    expect(
      normalizeWendaoTarget({ part: 'world', region: 0, view: 'travel' }),
    ).toEqual({
      part: 'world',
      region: 0,
      view: 'travel',
    });
    expect(normalizeWendaoTarget({ part: 'unknown', tab: 'x' })).toEqual({
      part: 'journey',
      tab: 'x',
    });
    expect(normalizeWendaoTarget(null)).toBeNull();
  });

  test('5 项洞府待办归到 cave，非洞府历练待办保留在 journey，缺省或非法 part 兜底回退 journey', () => {
    expect(todoDockPart).toBe(todoPartOf);
    for (const key of [
      'furnace_done',
      'furnace_stoke',
      'furnace_idle',
      'beast_play',
      'lure',
    ]) {
      const todo = { key, part: 'journey', tab: 'cave' };
      expect(todoPartOf(todo)).toBe('cave');
      expect(todoDockPart(todo)).toBe('cave');
    }
    for (const key of ['hero_break', 'qi', 'gather', 'trial', 'side']) {
      const todo = { key, part: 'journey' };
      expect(todoPartOf(todo)).toBe('journey');
      expect(todoDockPart(todo)).toBe('journey');
    }
    expect(todoDockPart({ key: 'bounties', part: 'world' })).toBe('world');
    expect(todoDockPart({ key: 'garden', part: 'sect' })).toBe('sect');
    expect(todoDockPart({ key: 'abyss_reward', part: 'abyss' })).toBe('abyss');
    expect(todoDockPart(null)).toBe('journey');
    expect(todoDockPart({})).toBe('journey');
    expect(todoDockPart({ key: 'x', part: 'bogus' })).toBe('journey');
  });
});

describe('WendaoStoreProvider 2-RTT 启动、保活切签、细粒度 patchState 与单调时钟', () => {
  test('agenda 同一窗口复用在途同步 Promise，完成后下一次调用才发新请求', async () => {
    const first = deferred();
    const second = deferred();
    let calls = 0;
    postHandler = (url) => {
      if (url !== '/api/game/wendao/agenda/sync') return ok({});
      calls += 1;
      return calls === 1 ? first.promise : second.promise;
    };
    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const firstA = latest.loadAgenda({ syncHud: true });
    const firstB = latest.loadAgenda({ syncHud: true });
    expect(firstB).toBe(firstA);
    expect(calls).toBe(1);
    await act(async () => {
      first.resolve(await ok(DEFAULT_AGENDA));
      await firstA;
    });

    const secondA = latest.loadAgenda();
    const secondB = latest.loadAgenda();
    expect(secondB).toBe(secondA);
    expect(calls).toBe(2);
    await act(async () => {
      second.resolve(await ok(DEFAULT_AGENDA));
      await secondA;
    });
  });

  test('迟到的已读确认只移除匹配的报告，保留最新待办和后续报告', async () => {
    const ack = deferred();
    let agenda = { ...DEFAULT_AGENDA, back: { id: 'A' } };
    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = (url) =>
      url.endsWith('/agenda/ack') ? ack.promise : ok(agenda);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    let pending;
    await act(async () => {
      pending = latest.ackReturn('A');
    });
    agenda = {
      ...DEFAULT_AGENDA,
      back: { id: 'B' },
      todos: [{ key: 'trial' }],
    };
    await act(async () => {
      await latest.loadAgenda();
    });
    await act(async () => {
      ack.resolve(await ok(DEFAULT_AGENDA));
      await pending;
    });
    expect(latest.agenda).toEqual(agenda);
    await act(async () => {
      await latest.ackReturn('B');
    });
    expect(latest.agenda.back).toBeUndefined();
    expect(latest.agenda.todos).toEqual(agenda.todos);
  });

  test('RTT 1 并发请求 /wendao 与 /agenda/sync，RTT 2 立即同步 /travel，切签不发 /agenda/sync', async () => {
    const infoGate = deferred();
    const agendaGate = deferred();
    const gets = [];
    const posts = [];

    getHandler = (url) => {
      gets.push(url);
      if (url === '/api/game/wendao') return infoGate.promise;
      if (url === '/api/game/wendao/travel') {
        return ok({
          hero: {
            class: 'sword',
            realm: 1,
            layer: 3,
            exp: 50,
            need: 100,
            rate: 60,
            now: 1700000100,
            keys: {},
          },
          res: { stone: 120, herb: 30, ore: 10, rep: 5 },
          pills: { qi: 2 },
          rare: { zhuguo: 1 },
          travel: {
            now: 1700000100,
            available: [true, false, false, false, false],
            rates: [{ exp: 60, res: { stone: 24 } }],
          },
          meditation: {
            now: 1700000100,
            available: [true, false, false, false, false],
            bonuses: [65, 70, 75, 80, 85],
            rates: [100, 110, 120, 130, 140],
          },
          rift_active: false,
        });
      }
      return ok({});
    };
    postHandler = (url) => {
      posts.push(url);
      if (url === '/api/game/wendao/agenda/sync') return agendaGate.promise;
      return ok({});
    };

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=journey']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(gets).toEqual(['/api/game/wendao']);
    expect(posts).toEqual(['/api/game/wendao/agenda/sync']);

    await act(async () => {
      infoGate.resolve(
        await ok({
          ...DEFAULT_INFO,
          balance: 88,
        }),
      );
      agendaGate.resolve(await ok(DEFAULT_AGENDA));
    });

    expect(gets).toEqual(['/api/game/wendao', '/api/game/wendao/travel']);
    expect(latest.agendaReady).toBe(true);
    expect(latest.balance).toBe(88);
    expect(latest.heroState.loaded).toBe(true);
    expect(latest.heroState.res.stone).toBe(120);
    expect(latest.now).toBe(1700000100);

    await act(async () => {
      latest.setPart('cave');
    });
    await act(async () => {
      latest.setPart('world');
    });
    await act(async () => {
      latest.setPart('sect');
    });
    await act(async () => {
      latest.setPart('abyss');
    });

    expect(posts).toEqual(['/api/game/wendao/agenda/sync']);
    expect(latest.part).toBe('abyss');
    expect([...latest.mountedParts].sort()).toEqual([
      'abyss',
      'cave',
      'journey',
      'sect',
      'world',
    ]);
  });

  test('遗府回拉排在旧心跳之后，取消读盘不会写回过期战报或取消其他面板的同步', async () => {
    const travel = '/api/game/wendao/travel';
    const old = deferred();
    const read = deferred();
    const signals = [];
    const hero = { now: 1700000000, relic_dig: { done: false } };
    getHandler = (url, config) => {
      if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
      if (url === travel) return ok({ hero });
      signals.push(config.signal);
      if (signals.length === 1) return old.promise;
      if (signals.length === 2) return read.promise;
      return ok({ summary: true, hero: { exp: 12 } });
    };
    postHandler = () => ok(DEFAULT_AGENDA);
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const controller = new AbortController();
    let heartbeat, recovery, other;
    act(() => {
      heartbeat = latest.syncTravelHero({ summary: true });
      recovery = latest.syncTravelHero({
        summary: true,
        signal: controller.signal,
      });
    });
    expect(signals).toEqual([undefined]);
    await act(async () => {
      old.resolve(await ok({ summary: true, hero }));
      await heartbeat;
    });
    expect(signals).toHaveLength(2);
    expect(signals[1]).toBe(controller.signal);
    await act(async () => {
      other = latest.syncTravelHero({ summary: true });
      controller.abort();
      read.resolve(
        await ok({
          summary: true,
          hero: { relic_dig: { done: true } },
          res: { stone: 99 },
        }),
      );
      expect(await recovery).toBe(false);
      await other;
    });
    expect(signals).toHaveLength(3);
    expect(signals[2]).toBeUndefined();
    expect(latest.heroState.hero).toEqual({ ...hero, exp: 12 });
    expect(latest.heroState.res).toBeNull();
    expect(latest.heroState.loading).toBe(false);
    expect(latest.worldState.loading).toBe(false);
  });

  test('封印同步排队和回包时复核账号，拒绝迟到的资源与 401', async () => {
    const hero = { now: 1700000000, exp: 7, tower: { floor: 5 } };
    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({ hero });
    postHandler = () => ok(DEFAULT_AGENDA);
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const read = deferred();
    const get = mock(() => read.promise);
    getHandler = get;
    let current = true;
    let auth;
    const options = {
      signal: new AbortController().signal,
      isCurrent: (response) => {
        auth = response?.auth;
        return current && !auth;
      },
    };
    await act(async () => {
      const first = latest.syncTravelHero(options);
      const queued = latest.syncTravelHero(options);
      current = false;
      read.resolve(await ok({ hero: { exp: 99 }, res: { stone: 100 } }));
      expect(await first).toBe(false);
      expect(await queued).toBe(false);
    });
    expect(get).toHaveBeenCalledTimes(1);
    expect(latest.heroState.hero).toEqual(hero);
    expect(latest.heroState.res).toBeNull();
    current = true;
    getHandler = async () => {
      throw Object.assign(new Error('unauthorized'), {
        response: { status: 401 },
      });
    };
    await act(async () => {
      expect(await latest.syncTravelHero(options)).toBe(false);
    });
    expect(auth).toBe(true);
    expect(latest.heroState.loading).toBe(false);
    expect(latest.worldState.loading).toBe(false);
    expect(latest.heroState.hero).toEqual(hero);
  });

  test('启动取完整主角，后续待办同步只合并世界摘要并清除结束的活动', async () => {
    const travel = '/api/game/wendao/travel';
    const gets = [];
    const active = { token: 'trip', region: 0 };
    const nodes = { start: { clears: 1 } };
    getHandler = (url) => {
      if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
      gets.push(url);
      if (url === travel) {
        return ok({
          hero: { nodes, cards: [1], travel: active, exp: 5 },
          travel: { active },
          atlas: { found: 3, claimable: 1 },
        });
      }
      return ok({
        summary: true,
        hero: { exp: 42, travel: null, tide: { day: '2026-12-01' } },
        res: { stone: 120 },
        travel: { available: [true] },
      });
    };
    postHandler = () => ok(DEFAULT_AGENDA);
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(latest.heroState.hero.travel).toEqual(active);
    expect(latest.worldState.atlas).toEqual({ found: 3, claimable: 1 });
    await act(async () => {
      latest.patchState({ atlas: { found: 3, claimable: 0 } });
    });
    await act(async () => {
      await latest.loadAgenda({ syncHud: true });
    });
    expect(gets).toEqual([travel, travel + '?summary=1']);
    expect(latest.heroState.hero).toEqual({
      nodes,
      cards: [1],
      exp: 42,
      travel: null,
      tide: { day: '2026-12-01' },
    });
    expect(latest.heroState.res.stone).toBe(120);
    expect(latest.worldState.travel.active).toBeUndefined();
    expect(latest.worldState.atlas).toEqual({ found: 3, claimable: 0 });
  });

  test('patchState 保留真实 TravelView/MeditationView 信封并仅同步 .active，且不破坏空信封', async () => {
    const travelEnvelope = {
      now: 1700000100,
      available: [true, true, false, false, false],
      rates: [{ exp: 80, res: { stone: 24, herb: 12, ore: 6 } }],
      active: {
        token: 'tr-1',
        region: 1,
        started: 1700000000,
        elapsed: 100,
        cap_seconds: 43200,
        rate: { exp: 80, res: { stone: 24 } },
      },
    };
    const meditationEnvelope = {
      now: 1700000100,
      available: [true, true, false, false, false],
      bonuses: [65, 70, 75, 80, 85],
      rates: [100, 110, 120, 130, 140],
    };
    const baseHero = {
      class: 'sword',
      realm: 1,
      layer: 2,
      exp: 50,
      need: 100,
      rate: 60,
      now: 1700000100,
      keys: {},
    };

    getHandler = (url) => {
      if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
      if (url === '/api/game/wendao/travel') {
        return ok({
          hero: { ...baseHero, travel: travelEnvelope.active },
          res: { stone: 100 },
          pills: {},
          rare: {},
          travel: travelEnvelope,
          meditation: meditationEnvelope,
          rift_active: false,
        });
      }
      return ok({});
    };
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(latest.worldState.travel.active.token).toBe('tr-1');

    // hero 补丁不含 travel，且同时含 standing：应清零 .active 并完整保留 TravelView/MeditationView 信封
    act(() => {
      latest.patchState({
        hero: { ...baseHero, exp: 80 },
        standing: { kind: 'rogue' },
      });
    });
    expect(latest.worldState.travel.available).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(latest.worldState.travel.rates).toEqual(travelEnvelope.rates);
    expect(latest.worldState.travel.active).toBeNull();
    expect(latest.worldState.meditation.bonuses).toEqual([65, 70, 75, 80, 85]);

    // hero 补丁带入新 travel progress：应写回 .active 且保持信封结构
    act(() => {
      latest.patchState({
        hero: {
          ...baseHero,
          travel: {
            token: 'tr-2',
            region: 0,
            started: 1700000200,
            elapsed: 0,
            cap_seconds: 43200,
          },
        },
      });
    });
    expect(latest.worldState.travel.available).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(latest.worldState.travel.active.token).toBe('tr-2');

    // 当顶层信封为 null 时，仅 patch hero 不会将信封替换为裸 progress
    act(() => {
      latest.patchState({ travel: null });
    });
    act(() => {
      latest.patchState({
        hero: {
          ...baseHero,
          travel: { token: 'tr-3', region: 0, started: 1700000300 },
        },
      });
    });
    expect(latest.worldState.travel).toBeNull();
  });

  test('迟到的只读 GET /travel 与 GET /sect/outpost 不可回退单调时钟 now 或覆盖新资源', async () => {
    const staleTravel = deferred();
    const staleSect = deferred();
    let travelCount = 0;

    getHandler = (url) => {
      if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
      if (url === '/api/game/wendao/travel') {
        travelCount += 1;
        if (travelCount === 1) {
          return ok({
            hero: {
              class: 'warrior',
              realm: 0,
              layer: 1,
              exp: 10,
              need: 100,
              rate: 20,
              now: 1700000000,
              keys: {},
            },
            res: { stone: 50 },
            pills: {},
            rare: {},
            travel: null,
            meditation: null,
            rift_active: false,
          });
        }
        return staleTravel.promise;
      }
      if (url === '/api/game/wendao/sect/outpost') {
        return staleSect.promise;
      }
      return ok({});
    };
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    let inflightTravel;
    let inflightSect;
    act(() => {
      inflightTravel = latest.syncTravelHero();
      inflightSect = latest.syncSectState();
    });
    act(() => {
      latest.patchState({
        hero: {
          class: 'warrior',
          realm: 0,
          layer: 2,
          exp: 20,
          need: 100,
          rate: 20,
          now: 1700000500,
          keys: {},
        },
        res: { stone: 999 },
        balance: 42,
        standing: { kind: 'sect' },
        session: { status: 'playing' },
      });
    });

    expect(latest.now).toBe(1700000500);
    expect(latest.heroState.res.stone).toBe(999);
    expect(latest.balance).toBe(42);
    expect(latest.worldState.standing).toEqual({ kind: 'sect' });
    expect(latest.sectState.standing).toEqual({ kind: 'sect' });
    expect(latest.worldState.riftActive).toBe(true);

    // 迟到的旧 GET /travel 与旧 GET /sect/outpost 携带旧时间戳 1699999000 与旧灵石 1，均不得回退时钟与灵石
    await act(async () => {
      staleTravel.resolve(
        await ok({
          hero: {
            class: 'warrior',
            realm: 0,
            layer: 1,
            exp: 0,
            need: 100,
            rate: 20,
            now: 1699999000,
            keys: {},
          },
          res: { stone: 1 },
          pills: {},
          rare: {},
          travel: null,
          meditation: null,
          rift_active: false,
        }),
      );
      staleSect.resolve(
        await ok({
          sect: {
            name: '青云宗',
            now: 1699999000,
            res: { stone: 2 },
            pills: { qi: 3 },
            rare: {},
          },
          standing: { kind: 'rogue' },
          outposts: [],
          lineage: null,
        }),
      );
      await Promise.all([inflightTravel, inflightSect]);
    });

    expect(latest.now).toBeGreaterThanOrEqual(1700000500);
    expect(latest.heroState.res.stone).toBe(999);
    expect(latest.worldState.riftActive).toBe(true);
    expect(latest.sectState.loaded).toBe(true);
    expect(latest.sectState.sect.name).toBe('青云宗');
    expect(latest.sectState.sect.res.stone).toBe(999);
    expect(latest.sectState.sect.pills.qi).toBe(3);
  });

  test('细粒度写序号防误伤首次同步（B2b / D3c）且 syncTravelHero 同步镜像最新资源到 sectState.sect（B2c）', async () => {
    const bootTravel = deferred();
    const firstSect = deferred();
    let travelCount = 0;

    getHandler = (url) => {
      if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
      if (url === '/api/game/wendao/travel') {
        travelCount += 1;
        if (travelCount === 1) return bootTravel.promise;
        return ok({
          hero: {
            class: 'sword',
            realm: 1,
            layer: 2,
            exp: 60,
            need: 100,
            rate: 60,
            now: 1700000300,
            keys: {},
          },
          res: { stone: 777, herb: 44 },
          pills: { qi: 6 },
          rare: { zhuguo: 2 },
          travel: null,
          meditation: null,
          rift_active: false,
        });
      }
      if (url === '/api/game/wendao/sect/outpost') {
        return firstSect.promise;
      }
      return ok({});
    };
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    // B2b：首次 GET /travel 在途时，无关 patch（standing / session / sect.res）不得把 heroState/worldState/sectState 误标为 loaded
    act(() => {
      latest.patchState({
        standing: { kind: 'rogue' },
        session: { status: 'playing' },
      });
    });
    expect(latest.worldState.loaded).toBe(false);
    expect(latest.sectState.loaded).toBe(false);

    act(() => {
      latest.patchState({
        sect: { res: { stone: 300 }, pills: { qi: 3 }, rare: {} },
      });
    });
    expect(latest.heroState.loaded).toBe(false);
    expect(latest.heroState.res.stone).toBe(300);

    // 首次 GET /travel 返回：不应丢弃 hero，且保留较新的 stone=300 与 qi=3
    await act(async () => {
      bootTravel.resolve(
        await ok({
          hero: {
            class: 'sword',
            realm: 1,
            layer: 2,
            exp: 10,
            need: 100,
            rate: 60,
            now: 1700000100,
            keys: {},
          },
          res: { stone: 120 },
          pills: { qi: 1 },
          rare: {},
          travel: null,
          meditation: null,
          rift_active: false,
        }),
      );
      await Promise.resolve();
    });
    expect(latest.heroState.loaded).toBe(true);
    expect(latest.heroState.hero.class).toBe('sword');
    expect(latest.heroState.res.stone).toBe(300);
    expect(latest.heroState.pills.qi).toBe(3);

    // D3c：首次 syncSectState 在途时 patchState({ res }) 不应丢弃 sect 首次水合，且覆盖较新 res
    let sectPromise;
    act(() => {
      sectPromise = latest.syncSectState();
    });
    act(() => {
      latest.patchState({ res: { stone: 500 } });
    });
    await act(async () => {
      firstSect.resolve(
        await ok({
          sect: {
            name: '青云',
            now: 1700000200,
            res: { stone: 100, herb: 20 },
            pills: { qi: 4 },
            rare: {},
          },
          standing: { kind: 'sect' },
          outposts: [],
          lineage: null,
        }),
      );
      await sectPromise;
    });
    expect(latest.sectState.loaded).toBe(true);
    expect(latest.sectState.sect.name).toBe('青云');
    expect(latest.sectState.sect.res.stone).toBe(500);
    expect(latest.sectState.sect.pills.qi).toBe(4);

    // B2c：再次 syncTravelHero 返回最新 res/pills/rare 时同步镜像到已加载的 sectState.sect
    await act(async () => {
      await latest.syncTravelHero();
    });
    expect(latest.heroState.res.stone).toBe(777);
    expect(latest.sectState.sect.res.stone).toBe(777);
    expect(latest.sectState.sect.pills.qi).toBe(6);
    expect(latest.sectState.sect.rare.zhuguo).toBe(2);
  });

  test('深链规范化（含 ?part=cave&view=furnace 与非法 view）、抽屉栈 Escape 逐层出栈与 combatLock 拦截切签', async () => {
    const notify = mock();
    getHandler = (url) =>
      url === '/api/game/wendao'
        ? ok(DEFAULT_INFO)
        : ok({
            hero: null,
            res: null,
            pills: null,
            rare: null,
            travel: null,
            meditation: null,
            rift_active: false,
          });
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter
            initialEntries={['/games/wendao?part=journey&tab=cave&view=beasts']}
          >
            <WendaoStoreProvider notifyApi={notify}>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(latest.part).toBe('cave');
    expect(latest.focus).toMatchObject({ part: 'cave', view: 'beasts' });

    act(() => {
      latest.openSheet('agenda');
      latest.openSheet('rankings');
    });
    expect(latest.activeSheet.id).toBe('rankings');

    act(() => {
      const ev1 = window.dispatchEvent({ type: 'keydown', key: 'Escape' });
      expect(ev1.defaultPrevented).toBe(true);
    });
    expect(latest.activeSheet.id).toBe('agenda');

    act(() => {
      const ev2 = window.dispatchEvent({ type: 'keydown', key: 'Escape' });
      expect(ev2.defaultPrevented).toBe(true);
    });
    expect(latest.activeSheet).toBeNull();

    act(() => {
      const ev3 = window.dispatchEvent({ type: 'keydown', key: 'Escape' });
      expect(ev3.defaultPrevented).toBe(false);
    });

    act(() => {
      latest.openSheet('agenda');
    });
    act(() => {
      latest.go({ part: 'journey', tab: 'cave', view: 'forge' });
    });
    expect(latest.activeSheet).toBeNull();
    expect(latest.part).toBe('cave');
    expect(latest.focus).toMatchObject({ part: 'cave', view: 'forge' });

    act(() => {
      latest.setCombatLock(true);
    });
    act(() => {
      latest.setPart('sect');
      latest.go({ part: 'world', region: 0 });
    });
    expect(latest.part).toBe('cave');
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[0][1]).toBe('warning');

    // 验证规范深链 ?part=cave&view=furnace 注入 focus，非法 view 不注入 focus
    await act(async () => rendered.unmount());
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter
            initialEntries={['/games/wendao?part=cave&view=furnace']}
          >
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(latest.part).toBe('cave');
    expect(latest.focus).toMatchObject({ part: 'cave', view: 'furnace' });

    await act(async () => rendered.unmount());
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=cave&view=bogus']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(latest.part).toBe('cave');
    expect(latest.focus).toBeNull();
  });

  test('游戏不可用时 unavailable 透出且迟到的 /agenda/sync 不触发 GET /travel（D6d），空报错回退提示文案（D6c）', async () => {
    const agendaGate = deferred();
    const gets = [];
    getHandler = (url) => {
      gets.push(url);
      return Promise.resolve({
        data: { success: false, message: '游戏维护中' },
      });
    };
    postHandler = () => agendaGate.promise;

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=unknown']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(latest.unavailable).toBe('游戏维护中');
    expect(latest.info).toBeNull();
    expect(latest.part).toBe('journey');

    // 迟到的 POST /agenda/sync 成功返回也不应再发 GET /travel
    await act(async () => {
      agendaGate.resolve(await ok(DEFAULT_AGENDA));
    });
    expect(gets).toEqual(['/api/game/wendao']);

    // D6c：POST /agenda/sync 返回空错误消息时设置非空兜底提示
    await act(async () => rendered.unmount());
    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = () =>
      Promise.resolve({ data: { success: false, message: '' } });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(latest.agendaReady).toBe(false);
    expect(latest.agendaError).toBe('加载失败，请刷新重试');
  });
});

describe('单哨兵 Browser Back 守卫、.df-arena 观测、确认提交保护与优先级调度', () => {
  test('游艺录关闭后的异步 popstate 保留目标板块，下一次前往不重放旧跳转', async () => {
    const win = createWindowStub('http://localhost/games/wendao?part=journey');
    globalThis.window = win;
    globalThis.history = win.history;
    globalThis.document.defaultView = win;
    // history.back() 在浏览器中稍后才派发 popstate。
    win.history.back = mock();
    const visits = [];
    function TrackPart() {
      const { part } = useWendao();
      useEffect(() => {
        visits.push(part);
      }, [part]);
      return null;
    }
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <BrowserRouter window={win} useTransitions={false}>
            <WendaoStoreProvider>
              <CaptureStore />
              <TrackPart />
              <DailyGamesHubPanel />
            </WendaoStoreProvider>
          </BrowserRouter>
        </I18nextProvider>,
      );
    });
    const trigger = rendered.root.findByProps({
      'data-testid': 'wendao-hud-daily-games',
    });
    for (const [id, part, anchor] of [
      ['rune_sum', 'cave', 'cv-rune-sum'],
      ['lotus_balance', 'sect', 'sc-lotus'],
      ['peak_sight', 'journey', 'jn-peak'],
    ]) {
      act(() => trigger.props.onClick());
      const card = rendered.root.findByProps({ 'data-game': id });
      act(() => card.findByType('button').props.onClick());
      expect(win.history.back).toHaveBeenCalledTimes(1);
      win.history.back.mockClear();
      win.history.go(-1);
      expect(win.location.search, id).toBe('?part=' + part);
      expect(latest.part, id).toBe(part);
      expect(latest.focus, id).toMatchObject({ part, anchor });
      act(() => latest.clearFocus());
    }
    expect(visits).toEqual(['journey', 'cave', 'sect', 'journey']);
  });

  test('BrowserRouter replaceState 保留 __wendaoGuard，切签不泄漏哨兵、不回退旧 URL 且不卡死后续哨兵（B3 / D4b）', async () => {
    const win = createWindowStub('http://localhost/games/wendao?part=journey');
    globalThis.window = win;
    globalThis.history = win.history;
    globalThis.document.defaultView = win;

    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <BrowserRouter window={win}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </BrowserRouter>
        </I18nextProvider>,
      );
    });

    expect(win.history._idx).toBe(0);

    // 注册 backHandler -> 压入哨兵
    const onBack = mock();
    let unregister;
    await act(async () => {
      unregister = latest.registerBackHandler(onBack, 100);
    });
    expect(win.history._idx).toBe(1);
    expect(
      Boolean(
        win.history.state?.__wendaoGuard ||
        win.history.state?.usr?.__wendaoGuard,
      ),
    ).toBe(true);

    // 哨兵活跃期间 setPart('cave') -> BrowserRouter replaceState 保留 __wendaoGuard，URL 切到 ?part=cave
    await act(async () => {
      latest.setPart('cave');
    });
    expect(win.history._idx).toBe(1);
    expect(win.location.search).toBe('?part=cave');
    expect(
      Boolean(
        win.history.state?.__wendaoGuard ||
        win.history.state?.usr?.__wendaoGuard,
      ),
    ).toBe(true);

    // 关闭 backHandler -> 自动弹回基历史项(_idx === 0)并同步基项 URL 为 ?part=cave（不回退 journey）
    await act(async () => {
      unregister();
    });
    expect(win.history._idx).toBe(0);
    expect(win.location.search).toBe('?part=cave');
    expect(latest.part).toBe('cave');

    // 随后打开新抽屉 -> 仍能压入新哨兵（hasHistoryGuardRef 未卡死），Browser Back 关闭抽屉
    await act(async () => {
      latest.openSheet('agenda');
    });
    expect(win.history._idx).toBe(1);
    expect(latest.activeSheet.id).toBe('agenda');

    await act(async () => {
      win.history.back();
    });
    expect(win.history._idx).toBe(0);
    expect(latest.activeSheet).toBeNull();

    // 脏哨兵期间直接按 Browser Back：触发 handler 退出且基项 URL 保留新 tab（?part=world）
    const onBack2 = mock();
    let unreg2;
    await act(async () => {
      unreg2 = latest.registerBackHandler(() => {
        onBack2();
        unreg2();
      }, 100);
    });
    await act(async () => {
      latest.setPart('world');
    });
    expect(win.history._idx).toBe(1);
    expect(win.location.search).toBe('?part=world');

    await act(async () => {
      win.history.back();
    });
    expect(onBack2).toHaveBeenCalledTimes(1);
    expect(win.history._idx).toBe(0);
    expect(win.location.search).toBe('?part=world');
    expect(latest.part).toBe('world');

    // 外部覆盖清空 history.state.__wendaoGuard 后卸载守卫：仍须重置 hasHistoryGuardRef，后续打开抽屉正常压栈
    let unreg3;
    await act(async () => {
      unreg3 = latest.registerBackHandler(() => {}, 100);
    });
    expect(win.history._idx).toBe(1);
    win.history.replaceState({ usr: null }, '', win.location.href);
    await act(async () => {
      unreg3();
    });
    await act(async () => {
      latest.openSheet('bag');
    });
    expect(win.history._idx).toBe(2);
    expect(
      Boolean(
        win.history.state?.__wendaoGuard ||
        win.history.state?.usr?.__wendaoGuard,
      ),
    ).toBe(true);
  });

  test('传统 .df-arena 战斗节点出现时响应式压入哨兵并拦截 popstate（D4a）', async () => {
    const win = createWindowStub('http://localhost/games/wendao?part=journey');
    globalThis.window = win;
    globalThis.history = win.history;

    const observers = [];
    globalThis.MutationObserver = class FakeMutationObserver {
      constructor(cb) {
        this.cb = cb;
        observers.push(this);
      }
      observe() {}
      disconnect() {
        this.disconnected = true;
      }
      trigger() {
        this.cb();
      }
    };

    let hasArena = false;
    const activePanelRef = {
      current: {
        querySelector: (sel) => (sel === '.df-arena' && hasArena ? {} : null),
      },
    };
    const notify = mock();
    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=journey']}>
            <WendaoStoreProvider
              notifyApi={notify}
              activePanelRef={activePanelRef}
            >
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(win.history._idx).toBe(0);
    expect(latest.combatLock).toBe(false);
    expect(observers.length).toBeGreaterThan(0);

    // 模拟遗留 Fight 挂载 .df-arena（未显式调用 setCombatLock）：对外 combatLock 同步变为 true（R2-D5）
    hasArena = true;
    await act(async () => {
      observers[observers.length - 1].trigger();
    });
    expect(win.history._idx).toBe(1);
    expect(latest.combatLock).toBe(true);

    // 战斗中按返回键：弹出警告轻提示并重新压入哨兵
    await act(async () => {
      win.history.back();
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][1]).toBe('warning');
    expect(win.history._idx).toBe(1);

    // .df-arena 上叠加抽屉时按返回键：先关抽屉，因战斗仍在进行继续保留哨兵
    await act(async () => {
      latest.openSheet('agenda');
    });
    await act(async () => {
      win.history.back();
    });
    expect(latest.activeSheet).toBeNull();
    expect(win.history._idx).toBe(1);

    // 战斗结束后自动弹出哨兵并解除对外 combatLock
    hasArena = false;
    await act(async () => {
      observers[observers.length - 1].trigger();
    });
    expect(win.history._idx).toBe(0);
    expect(latest.combatLock).toBe(false);
  });

  test('confirm 异步提交期间返回键被拒时保留哨兵，提交解除后正常撤出（D4c）', async () => {
    const win = createWindowStub('http://localhost/games/wendao?part=journey');
    globalThis.window = win;
    globalThis.history = win.history;

    let allowCancel = false;
    const cancelConfirmRef = {
      current: () => allowCancel,
    };
    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=journey']}>
            <WendaoStoreProvider
              confirmOpen
              cancelConfirmRef={cancelConfirmRef}
            >
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(win.history._idx).toBe(1);

    // submitting 中 cancelConfirmRef 返回 false -> 重新压回哨兵
    await act(async () => {
      win.history.back();
    });
    expect(win.history._idx).toBe(1);

    // 允许取消时返回 true -> 撤出哨兵
    allowCancel = true;
    await act(async () => {
      win.history.back();
    });
    expect(win.history._idx).toBe(0);
  });

  test('backHandler 严格按 priority 高低与同级 LIFO 调度，全局 sheetStack 位于 100 之上', async () => {
    const win = createWindowStub('http://localhost/games/wendao?part=journey');
    globalThis.window = win;
    globalThis.history = win.history;

    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=journey']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const order = [];
    let unreg140;
    let unreg120;
    let unreg100;
    let unreg0;

    await act(async () => {
      unreg140 = latest.registerBackHandler(() => {
        order.push('p140');
        unreg140();
      }, 140);
      unreg120 = latest.registerBackHandler(() => {
        order.push('p120');
        unreg120();
      }, 120);
      unreg100 = latest.registerBackHandler(() => {
        order.push('p100');
        unreg100();
      }, 100);
      unreg0 = latest.registerBackHandler(() => {
        order.push('p0');
        unreg0();
      }, 0);
      latest.openSheet('agenda');
    });

    // 1. 最高优先级 140 先于后注册的 120 退出
    await act(async () => {
      win.history.back();
    });
    expect(order).toEqual(['p140']);
    expect(win.history._idx).toBe(1);

    // 2. 次高优先级 120（> 100）先于全局 sheetStack 退出
    await act(async () => {
      window.dispatchEvent({ type: 'keydown', key: 'Escape' });
    });
    expect(order).toEqual(['p140', 'p120']);
    expect(latest.activeSheet.id).toBe('agenda');

    // 3. 全局 sheetStack 先于局部 priority=100 抽屉退出
    await act(async () => {
      win.history.back();
    });
    expect(latest.activeSheet).toBeNull();
    expect(order).toEqual(['p140', 'p120']);
    expect(win.history._idx).toBe(1);

    // 4. 局部 priority=100 先于后注册的 priority=0 子视图退出
    await act(async () => {
      win.history.back();
    });
    expect(order).toEqual(['p140', 'p120', 'p100']);
    expect(win.history._idx).toBe(1);

    // 5. 最后退出 priority=0 并释放哨兵
    await act(async () => {
      win.history.back();
    });
    expect(order).toEqual(['p140', 'p120', 'p100', 'p0']);
    expect(win.history._idx).toBe(0);
  });

  test('R2-D1：多级子视图 backHandler 未卸载或返回时唤起 confirm()，均立即补压哨兵供第二次返回生效', async () => {
    const win = createWindowStub('http://localhost/games/wendao?part=sect');
    globalThis.window = win;
    globalThis.history = win.history;
    globalThis.document.defaultView = win;

    getHandler = (url) =>
      url === '/api/game/wendao' ? ok(DEFAULT_INFO) : ok({});
    postHandler = () => ok(DEFAULT_AGENDA);

    // Subcase A (D4d-A)：2 级子视图栈 ['neighbors', 'visit']，Back #1 退到 1 级且 handler 仍挂载 -> 补压哨兵，Back #2 退到 0 级
    const events = [];
    let currentDepth = 0;

    function MultiStepSubView() {
      const { registerBackHandler } = useWendao();
      const [stack, setStack] = useState(['neighbors', 'visit']);
      currentDepth = stack.length;
      const active = stack.length > 0;

      useEffect(() => {
        if (!active) return undefined;
        return registerBackHandler(() => {
          setStack((prev) => {
            if (prev.length === 0) return prev;
            events.push(`pop:${prev[prev.length - 1]}`);
            return prev.slice(0, -1);
          });
        }, 10);
      }, [active, registerBackHandler]);

      return null;
    }

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <BrowserRouter window={win}>
            <WendaoStoreProvider>
              <CaptureStore />
              <MultiStepSubView />
            </WendaoStoreProvider>
          </BrowserRouter>
        </I18nextProvider>,
      );
    });

    expect(currentDepth).toBe(2);
    expect(win.history._idx).toBe(1);

    await act(async () => {
      win.history.back();
    });
    expect(currentDepth).toBe(1);
    expect(events).toEqual(['pop:visit']);
    expect(win.history._idx).toBe(1);

    await act(async () => {
      win.history.back();
    });
    expect(currentDepth).toBe(0);
    expect(events).toEqual(['pop:visit', 'pop:neighbors']);
    expect(win.history._idx).toBe(0);

    // Subcase B (D4d-B)：本地抽屉返回时打开 confirm()（含保持挂载与同步关闭两种情形），均补压哨兵使 Back #2 取消 confirm()
    await act(async () => rendered.unmount());

    const winB = createWindowStub('http://localhost/games/wendao?part=sect');
    globalThis.window = winB;
    globalThis.history = winB.history;
    globalThis.document.defaultView = winB;

    let confirmPromise = null;
    let sheetOpenNow = true;
    const cancelConfirmRef = { current: null };

    function GuardedSheet({ closeOnBack }) {
      const { registerBackHandler, confirm } = useWendao();
      const [open, setOpen] = useState(true);
      sheetOpenNow = open;
      useEffect(() => {
        if (!open) return undefined;
        return registerBackHandler(() => {
          if (closeOnBack) setOpen(false);
          confirmPromise = confirm({
            title: '放弃编辑？',
            onOk: () => setOpen(false),
          });
        }, 100);
      }, [closeOnBack, confirm, open, registerBackHandler]);
      return null;
    }

    function ConfirmBridge({ confirmOpen, closeSheetOnBack }) {
      const openConfirm = useContext(WendaoConfirmContext);
      return (
        <WendaoStoreProvider
          confirmApi={openConfirm}
          confirmOpen={confirmOpen}
          cancelConfirmRef={cancelConfirmRef}
        >
          <CaptureStore />
          <GuardedSheet closeOnBack={closeSheetOnBack} />
        </WendaoStoreProvider>
      );
    }

    function ConfirmOnBackHarness({ closeSheetOnBack }) {
      const [confirmOpen, setConfirmOpen] = useState(false);
      return (
        <WendaoConfirmProvider
          onOpenChange={setConfirmOpen}
          cancelRef={cancelConfirmRef}
        >
          <ConfirmBridge
            confirmOpen={confirmOpen}
            closeSheetOnBack={closeSheetOnBack}
          />
        </WendaoConfirmProvider>
      );
    }

    // 情形 B1：返回时打开 confirm() 且抽屉暂不关闭
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <BrowserRouter window={winB}>
            <ConfirmOnBackHarness closeSheetOnBack={false} />
          </BrowserRouter>
        </I18nextProvider>,
      );
    });
    expect(winB.history._idx).toBe(1);

    await act(async () => {
      winB.history.back();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    expect(winB.history._idx).toBe(1);

    // Back #2 取消 confirm()，抽屉仍开且保持哨兵
    await act(async () => {
      winB.history.back();
    });
    expect(await confirmPromise).toBe(false);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(0);
    expect(sheetOpenNow).toBe(true);
    expect(winB.history._idx).toBe(1);

    // 情形 B2：返回时同步关闭抽屉并打开 confirm() -> 仍补压哨兵，Back #2 取消 confirm() 并撤出哨兵
    await act(async () => rendered.unmount());
    const winC = createWindowStub('http://localhost/games/wendao?part=sect');
    globalThis.window = winC;
    globalThis.history = winC.history;
    globalThis.document.defaultView = winC;

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <BrowserRouter window={winC}>
            <ConfirmOnBackHarness closeSheetOnBack />
          </BrowserRouter>
        </I18nextProvider>,
      );
    });
    expect(winC.history._idx).toBe(1);

    await act(async () => {
      winC.history.back();
    });
    expect(sheetOpenNow).toBe(false);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    expect(winC.history._idx).toBe(1);

    await act(async () => {
      winC.history.back();
    });
    expect(await confirmPromise).toBe(false);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(0);
    expect(winC.history._idx).toBe(0);
  });

  test('R2-D3：anchorClock 绝不因并发返回相等 serverSec 而把已跳秒的 now 倒退', async () => {
    const origDateNow = Date.now;
    const origSetInterval = globalThis.setInterval;
    const origClearInterval = globalThis.clearInterval;
    let fakeMs = 1700000500 * 1000;
    const tickCallbacks = [];

    Date.now = () => fakeMs;
    globalThis.setInterval = (cb, ms) => {
      if (ms === 1000) tickCallbacks.push(cb);
      return tickCallbacks.length;
    };
    globalThis.clearInterval = () => {};

    try {
      const sectGate = deferred();
      getHandler = (url) => {
        if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
        if (url === '/api/game/wendao/sect/outpost') return sectGate.promise;
        return ok({
          hero: {
            class: 'sword',
            realm: 1,
            layer: 1,
            exp: 10,
            need: 100,
            rate: 60,
            now: 1700000500,
            keys: {},
          },
          res: { stone: 100 },
          pills: {},
          rare: {},
          travel: null,
          meditation: null,
          rift_active: false,
        });
      };
      postHandler = () => ok(DEFAULT_AGENDA);

      await act(async () => {
        rendered = create(
          <I18nextProvider i18n={i18n}>
            <MemoryRouter initialEntries={['/games/wendao']}>
              <WendaoStoreProvider>
                <CaptureStore />
              </WendaoStoreProvider>
            </MemoryRouter>
          </I18nextProvider>,
        );
      });

      expect(latest.now).toBe(1700000500);
      expect(tickCallbacks.length).toBeGreaterThan(0);

      // 在 T=0 发出并发 syncSectState，随后推进 3 秒时钟跳到 1700000503
      let sectReq;
      act(() => {
        sectReq = latest.syncSectState();
      });

      fakeMs += 3000;
      act(() => {
        tickCallbacks[tickCallbacks.length - 1]();
      });
      expect(latest.now).toBe(1700000503);

      // 迟到的 syncSectState 返回 sect.now === 1700000500（与初始锚点相等但落后实时 3 秒）：不可倒退 now 或时钟偏移
      await act(async () => {
        sectGate.resolve(
          await ok({
            sect: {
              name: '青云宗',
              now: 1700000500,
              res: { stone: 100 },
              pills: {},
              rare: {},
            },
            standing: { kind: 'sect' },
            outposts: [],
            lineage: null,
          }),
        );
        await sectReq;
      });
      expect(latest.now).toBeGreaterThanOrEqual(1700000503);

      fakeMs += 1000;
      act(() => {
        tickCallbacks[tickCallbacks.length - 1]();
      });
      expect(latest.now).toBe(1700000504);
    } finally {
      Date.now = origDateNow;
      globalThis.setInterval = origSetInterval;
      globalThis.clearInterval = origClearInterval;
    }
  });

  test('R2-D4：syncDuelState / syncRiftState / patchState({ travel }) 返回空闲信封时同步清空陈旧 hero.travel 与 hero.meditation', async () => {
    const oldTravel = {
      token: 'tr-old',
      region: 0,
      started: 1700000000,
      elapsed: 600,
      cap_seconds: 43200,
    };
    const oldMed = {
      token: 'm-old',
      region: 1,
      started: 1700000000,
      bonus_pct: 70,
    };
    const idleTravelView = {
      now: 1700002000,
      available: [true, true, false, false, false],
      rates: [],
    };
    const idleMedView = {
      now: 1700002000,
      available: [true, true, false, false, false],
      bonuses: [65, 70, 75, 80, 85],
      rates: [100, 110, 120, 130, 140],
    };

    getHandler = (url) => {
      if (url === '/api/game/wendao') return ok(DEFAULT_INFO);
      if (url === '/api/game/wendao/travel') {
        return ok({
          hero: {
            class: 'sword',
            realm: 1,
            layer: 2,
            exp: 50,
            need: 100,
            rate: 60,
            now: 1700000600,
            keys: {},
            travel: oldTravel,
            meditation: oldMed,
          },
          res: { stone: 100 },
          pills: {},
          rare: {},
          travel: { ...idleTravelView, active: oldTravel },
          meditation: { ...idleMedView, active: oldMed },
          rift_active: false,
        });
      }
      if (url === '/api/game/wendao/duel/state') {
        return ok({
          book: { active: null },
          standing: { kind: 'rogue' },
          travel: idleTravelView,
          meditation: idleMedView,
        });
      }
      if (url === '/api/game/wendao/rift/state') {
        return ok({
          session: null,
          best: 3,
          travel: idleTravelView,
          meditation: idleMedView,
        });
      }
      return ok({});
    };
    postHandler = () => ok(DEFAULT_AGENDA);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao']}>
            <WendaoStoreProvider>
              <CaptureStore />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(latest.heroState.hero.travel.token).toBe('tr-old');
    expect(latest.worldState.travel.active.token).toBe('tr-old');

    // syncDuelState 返回不含 hero 的空闲 TravelView / MeditationView -> 同时清空 worldState 与 heroState.hero
    await act(async () => {
      await latest.syncDuelState();
    });
    expect(latest.worldState.travel.active).toBeUndefined();
    expect(latest.heroState.hero.travel).toBeNull();
    expect(latest.heroState.hero.meditation).toBeNull();

    // 重新置回活跃游历，再通过 syncRiftState 返回空闲信封 -> 同步清空
    act(() => {
      latest.patchState({
        hero: { ...latest.heroState.hero, travel: oldTravel },
        travel: { ...idleTravelView, active: oldTravel },
      });
    });
    expect(latest.heroState.hero.travel.token).toBe('tr-old');

    await act(async () => {
      await latest.syncRiftState();
    });
    expect(latest.worldState.travel.active).toBeUndefined();
    expect(latest.heroState.hero.travel).toBeNull();

    // 无 hero 字段的 patchState({ travel: idleTravelView }) 同样清空陈旧 hero.travel
    act(() => {
      latest.patchState({
        hero: { ...latest.heroState.hero, travel: oldTravel },
        travel: { ...idleTravelView, active: oldTravel },
      });
    });
    act(() => {
      latest.patchState({ travel: idleTravelView });
    });
    expect(latest.heroState.hero.travel).toBeNull();
  });
});
