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
import { MemoryRouter } from 'react-router-dom';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from 'bun:test';

const i18n = i18next.createInstance();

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

function createWindowStub() {
  const listeners = new Map();
  return {
    location: { pathname: '/', href: 'http://localhost/' },
    matchMedia: () => ({ matches: false }),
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
      for (const fn of [...(listeners.get(target.type) || [])]) {
        fn(target);
      }
      return target;
    },
  };
}

let getHandler;
let postHandler;
let WendaoPhoneShell;
let clampPortalPopups;
let resolveActiveTravel;
let resolveActiveMeditation;
let PhoneSheet;
let WendaoLayout;
let WendaoContext;
let WendaoPanelContext;
let WendaoStoreProvider;
let useWendao;
let KeepAliveStage;
let CaveStage;
let DungeonTextProvider;
let SectTextProvider;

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

  mock.module('../common/GameLayout', () => ({
    default: ({ children }) => <div>{children}</div>,
  }));

  // 原位恢复真实 useGameInfo，避免受 recovery.test.jsx 桩影响且不破坏 helpers 绑定。
  const realUseGameInfo = await import('../common/useGameInfo?real');
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: realUseGameInfo.useGameInfo,
  }));

  // 仅当 recovery.test.jsx 提前留下不含 SectTextProvider 的局部桩时升级 sect/parts 导出表。
  const sectPartsPath = require.resolve('../sect/parts');
  const sectPartsFlag = Symbol.for(`wendao.test.mockSuperset:${sectPartsPath}`);
  const cachedSectParts = require.cache[sectPartsPath];
  if (
    !globalThis[sectPartsFlag] &&
    cachedSectParts?.exports &&
    !('SectTextProvider' in cachedSectParts.exports)
  ) {
    delete require.cache[sectPartsPath];
  }
  const realSectParts = await import('../sect/parts?real');
  mock.module('../sect/parts', () => realSectParts);
  globalThis[sectPartsFlag] = true;

  ({
    default: WendaoPhoneShell,
    clampPortalPopups,
    resolveActiveTravel,
    resolveActiveMeditation,
  } = await import('./PhoneShell'));
  ({ default: PhoneSheet } = await import('./Sheet'));
  ({ WendaoLayout } = await import('./shell'));
  ({ WendaoContext, WendaoPanelContext, WendaoStoreProvider, useWendao } =
    await import('./store'));
  ({ KeepAliveStage, CaveStage } = await import('./index'));
  await import('./cave/Cave');
  ({ DungeonTextProvider } = await import('../dungeon/parts'));
  ({ SectTextProvider } = await import('../sect/parts'));
});

afterAll(async () => {
  const realGameLayout = await import('../common/GameLayout?real');
  mock.module('../common/GameLayout', () => realGameLayout);
});

let rendered;
const nativeGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  localStorage: globalThis.localStorage,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  Element: globalThis.Element,
  MutationObserver: globalThis.MutationObserver,
  IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node.children) return textOf(node.children);
  return '';
}

beforeEach(() => {
  getHandler = () => ok({});
  postHandler = () => ok({});
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.window = createWindowStub();
  globalThis.document = {
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
});

afterEach(async () => {
  await act(async () => rendered?.unmount());
  rendered = null;
  for (const [key, value] of Object.entries(nativeGlobals)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

function makeContext(overrides = {}) {
  return {
    inPhoneShell: true,
    info: {
      balance: 25,
      symbol: '币',
      journey: {},
      world: {},
      sect: {},
      abyss: {},
    },
    setInfo: () => {},
    reload: () => {},
    balance: 25,
    setBalance: () => {},
    symbol: '币',
    part: 'journey',
    setPart: mock(),
    mountedParts: new Set(['journey']),
    focus: null,
    clearFocus: mock(),
    go: mock(),
    agenda: {
      goal: { key: 'create', part: 'journey' },
      todos: [
        {
          key: 'furnace_done',
          part: 'journey',
          tab: 'cave',
          view: 'furnace',
          n: 1,
        },
        { key: 'lure', part: 'journey', tab: 'cave', view: 'beasts', n: 1 },
        { key: 'hero_break', part: 'journey', n: 1 },
        { key: 'bounties', part: 'world', n: 2 },
      ],
      guide: [],
    },
    agendaError: '',
    agendaReady: true,
    loadAgenda: mock(),
    refreshAgenda: mock(),
    ackReturn: mock(),
    unseenReturn: null,
    now: 1700001800,
    heroState: {
      hero: {
        class: 'sword',
        realm: 0,
        layer: 9,
        exp: 50,
        need: 100,
        rate: 60,
        now: 1700000000,
        bottleneck: true,
        break_key: 'zhuji',
        keys: { zhuji: 1 },
        fight_mods: {},
        sheet: {},
      },
      res: { stone: 340, herb: 12, ore: 8, rep: 3 },
      pills: { qi: 1 },
      rare: { zhuguo: 2 },
      syncedAt: 1700000000,
      loaded: true,
      loading: false,
      error: '',
    },
    worldState: {
      travel: null,
      meditation: null,
      riftActive: false,
      duelBook: null,
      standing: null,
      loaded: true,
      loading: false,
      error: '',
    },
    sectState: {
      sect: null,
      standing: null,
      outposts: null,
      lineage: null,
      loaded: false,
      loading: false,
      error: '',
    },
    riftState: {
      session: null,
      best: 0,
      loaded: false,
      loading: false,
      error: '',
    },
    patchState: mock(),
    syncTravelHero: mock(),
    syncDuelState: mock(),
    syncSectState: mock(),
    syncRiftState: mock(),
    portalContainer: () => null,
    confirm: mock(),
    notify: mock(),
    openSheet: mock(),
    closeSheet: mock(),
    closeAllSheets: mock(),
    activeSheet: null,
    sheetStack: [],
    registerBackHandler: () => () => {},
    combatLock: false,
    setCombatLock: mock(),
    immersiveNode: null,
    setImmersive: mock(),
    hasActiveRules: true,
    setPartHasSide: mock(),
    triggerWinBanner: mock(),
    triggerCelebrate: mock(),
    exitToGames: mock(),
    ...overrides,
  };
}

describe('WendaoPhoneShell、TopHud、ContextStrip、BottomDock 与 PhoneSheet 契约', () => {
  test('暴露全部约定 data-testid 地标并正确按洞府切分底部角标', async () => {
    const ctx = makeContext();
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell>
                <main className='wd-stage' data-testid='wendao-stage'>
                  <section data-testid='wendao-panel-journey'>body</section>
                </main>
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    for (const id of [
      'wendao-phone-shell',
      'wendao-phone-portals',
      'wendao-top-hud',
      'wendao-exit-btn',
      'wendao-hud-hero',
      'wendao-hud-resources',
      'wendao-hud-agenda',
      'wendao-hud-rankings',
      'wendao-hud-rules',
      'wendao-context-strip',
      'wendao-stage',
      'wendao-panel-journey',
      'wendao-bottom-dock',
      'wendao-tab-journey',
      'wendao-tab-cave',
      'wendao-tab-world',
      'wendao-tab-sect',
      'wendao-tab-abyss',
    ]) {
      expect(rendered.root.findAllByProps({ 'data-testid': id })).toHaveLength(
        1,
      );
    }

    const caveTab = rendered.root.findByProps({
      'data-testid': 'wendao-tab-cave',
    });
    const journeyTab = rendered.root.findByProps({
      'data-testid': 'wendao-tab-journey',
    });
    expect(
      caveTab.findByProps({
        className: 'wd-dock-badge na-tabular-nums is-urgent',
      }).props.children,
    ).toBe(2);
    expect(
      journeyTab.findByProps({
        className: 'wd-dock-badge na-tabular-nums is-urgent',
      }).props.children,
    ).toBe(1);

    const heroBtn = rendered.root.findByProps({
      'data-testid': 'wendao-hud-hero',
    });
    expect(
      heroBtn.findAllByProps({ className: 'wd-hud-avatar is-break-ready' }),
    ).toHaveLength(1);

    act(() => {
      caveTab.props.onClick();
    });
    expect(ctx.setPart).toHaveBeenCalledWith('cave');

    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-exit-btn' })
        .props.onClick();
    });
    expect(ctx.exitToGames).toHaveBeenCalledTimes(1);
  });

  test('TopHud 无角色、部分字段缺失与满境瓶颈（D6b）均不产生 NaN，并按 1s 时钟推算百分比', async () => {
    const noHeroCtx = makeContext({
      heroState: {
        hero: null,
        res: null,
        pills: null,
        rare: null,
        syncedAt: 0,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={noHeroCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const json = JSON.stringify(rendered.toJSON());
    expect(json).toContain('踏入仙途');
    expect(json).not.toContain('NaN');

    // 部分 hero 缺少 exp/rate：渲染 0%，零 NaN
    const partialHeroCtx = makeContext({
      now: 1700001800,
      heroState: {
        hero: {
          class: 'sword',
          realm: 0,
          layer: 1,
          need: 100,
        },
        res: { stone: 0 },
        pills: {},
        rare: {},
        syncedAt: 1700000000,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={partialHeroCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root
        .findByProps({ 'data-testid': 'wendao-hud-hero' })
        .findByProps({ className: 'wd-hud-exp-fill' }).props.style.width,
    ).toBe('0%');
    expect(JSON.stringify(rendered.toJSON())).not.toContain('NaN');

    // 满境瓶颈 need === 0：渲染 100%
    const maxBottleneckCtx = makeContext({
      now: 1700001800,
      heroState: {
        hero: {
          class: 'sword',
          realm: 4,
          layer: 9,
          exp: 0,
          need: 0,
          rate: 0,
          bottleneck: true,
          keys: {},
        },
        res: { stone: 0 },
        pills: {},
        rare: {},
        syncedAt: 1700000000,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={maxBottleneckCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root
        .findByProps({ 'data-testid': 'wendao-hud-hero' })
        .findByProps({ className: 'wd-hud-exp-fill' }).props.style.width,
    ).toBe('100%');

    // 有角色且非瓶颈：按 1800 秒(0.5h × 60/h = +30 -> 80/100 = 80%) 推进
    const cultivatingCtx = makeContext({
      now: 1700001800,
      heroState: {
        hero: {
          class: 'mage',
          realm: 1,
          layer: 4,
          exp: 50,
          need: 100,
          rate: 60,
          now: 1700000000,
          bottleneck: false,
          break_key: 'jindan',
          keys: {},
        },
        res: { stone: 0 },
        pills: {},
        rare: {},
        syncedAt: 1700000000,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={cultivatingCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const heroBtn = rendered.root.findByProps({
      'data-testid': 'wendao-hud-hero',
    });
    expect(
      heroBtn.findAllByProps({ className: 'wd-hud-avatar is-break-ready' }),
    ).toHaveLength(0);
    const fill = heroBtn.findByProps({ className: 'wd-hud-exp-fill' });
    expect(fill.props.style.width).toBe('80%');
  });

  test('HUD 新手目标独占动态条，点击后定位当前历练节点、洞府分区和宗门身份页', async () => {
    const steps = [
      'create_hero',
      'first_battle',
      'cave_awakening',
      'craft_or_brew',
      'enter_sect',
    ];
    const targets = [
      [2, 'journey', 'map', { tab: 'map', node: 'c1_oath' }],
      [2, 'journey', 'map', { tab: 'map', node: 'c1_backhill' }],
      [3, 'cave', 'rooms', { view: 'rooms' }],
      [4, 'cave', 'furnace', { view: 'furnace' }],
      [5, 'sect', 'overview', { tab: 'overview' }],
    ];
    let current = targets[0];
    postHandler = () => {
      const [step, part, view, { node }] = current;
      return ok({
        goal: {
          key: 'node',
          part: 'journey',
          tab: 'map',
          s: node ?? 'c1_town',
          n: 0,
        },
        todos: [],
        guide: [],
        newbie_track: {
          step,
          total: steps.length,
          done_count: step - 1,
          current_key: steps[step - 1],
          target_part: part,
          target_view: view,
          completed: false,
          steps: steps.map((key, i) => ({ key, done: i < step - 1 })),
        },
      });
    };
    let store;
    function Probe() {
      store = useWendao();
      return null;
    }
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoStoreProvider>
              <WendaoPhoneShell>
                <Probe />
              </WendaoPhoneShell>
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root.findAllByProps({ className: 'wd-context-action' }),
    ).toHaveLength(0);
    for (const target of targets) {
      if (target !== current) {
        current = target;
        await act(async () => {
          await store.loadAgenda();
        });
      }
      const button = rendered.root.findByProps({ className: 'wd-newbie-go' });
      act(() => button.props.onClick());
      const [, part, , focus] = target;
      expect(store.part).toBe(part);
      expect(store.focus).toMatchObject({ part, ...focus });
    }
    act(() =>
      rendered.root
        .findByProps({ className: 'wd-newbie-collapse' })
        .props.onClick(),
    );
    expect(
      rendered.root.findAllByProps({ className: 'wd-context-action' }),
    ).toHaveLength(1);
  });

  test('ContextStrip 战斗优先于游历/目标，支持一键跳转与折叠展开', async () => {
    const ctx = makeContext({
      heroState: {
        hero: {
          class: 'sword',
          realm: 0,
          layer: 2,
          exp: 0,
          need: 100,
          rate: 20,
          now: 1700000000,
          keys: {},
          battle: { token: 'b-1' },
          travel: {
            token: 'tr-1',
            region: 1,
            started: 1700000000,
            elapsed: 1800,
            cap_seconds: 43200,
          },
        },
        res: { stone: 0 },
        pills: {},
        rare: {},
        syncedAt: 1700000000,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const strip = rendered.root.findByProps({
      'data-testid': 'wendao-context-strip',
    });
    expect(strip.props.className).toContain('is-urgent');
    const actionBtn = strip.findByProps({ className: 'wd-context-action' });
    expect(textOf(actionBtn)).toContain('有一场仗还没打完');
    act(() => {
      actionBtn.props.onClick();
    });
    expect(ctx.go).toHaveBeenCalledWith({ part: 'journey' });

    const toggleBtn = strip.findByProps({ className: 'wd-context-toggle' });
    expect(toggleBtn.props['aria-expanded']).toBe(true);
    act(() => {
      toggleBtn.props.onClick();
    });
    expect(
      rendered.root
        .findByProps({ 'data-testid': 'wendao-context-strip' })
        .findByProps({ className: 'wd-context-toggle' }).props['aria-expanded'],
    ).toBe(false);
  });

  test('ContextStrip 兼容真实后端 TravelView/MeditationView 信封、started 计时与 cap_seconds 封顶（B1 / D1）', async () => {
    const idleTravelView = {
      now: 1700003600,
      available: [true, true, false, false, false],
      rates: [{ exp: 80, res: { stone: 24 } }],
    };
    const idleMeditationView = {
      now: 1700003600,
      available: [true, true, false, false, false],
      bonuses: [65, 70, 75, 80, 85],
      rates: [100, 110, 120, 130, 140],
    };
    const idleHero = {
      class: 'sword',
      realm: 1,
      layer: 2,
      exp: 20,
      need: 100,
      rate: 60,
      now: 1700003600,
      keys: {},
    };

    expect(
      resolveActiveTravel(idleHero, { travel: idleTravelView }),
    ).toBeNull();
    expect(
      resolveActiveMeditation(idleHero, { meditation: idleMeditationView }),
    ).toBeNull();

    // 1. 空闲玩家拿到真实 TravelView/MeditationView 信封（无 active）-> 展示主目标而非虚假「正在青岚山游历」
    const idleCtx = makeContext({
      now: 1700003600,
      heroState: {
        hero: idleHero,
        res: { stone: 100 },
        pills: {},
        rare: {},
        syncedAt: 1700003600,
        loaded: true,
        loading: false,
        error: '',
      },
      worldState: {
        travel: idleTravelView,
        meditation: idleMeditationView,
        riftActive: false,
        duelBook: null,
        standing: null,
        loaded: true,
        loading: false,
        error: '',
      },
      agenda: {
        goal: { key: 'create', part: 'journey' },
        todos: [],
        guide: [],
      },
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={idleCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const idleText = textOf(
      rendered.root.findByProps({ 'data-testid': 'wendao-context-strip' }),
    );
    expect(idleText).not.toContain('游历');
    expect(idleText).not.toContain('青岚山');
    expect(idleText).toContain('选一条道途');

    // 2. 打坐中且存在空闲 TravelView 信封 -> 展示灵脉打坐与 +70% 加成，点击跳转到世界打坐页
    const medCtx = makeContext({
      now: 1700003600,
      heroState: idleCtx.heroState,
      worldState: {
        ...idleCtx.worldState,
        meditation: {
          ...idleMeditationView,
          active: {
            token: 'm-1',
            region: 1,
            started: 1700000000,
            bonus_pct: 70,
          },
        },
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={medCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const medStrip = rendered.root.findByProps({
      'data-testid': 'wendao-context-strip',
    });
    const medText = textOf(medStrip);
    expect(medText).toContain('赤霞原');
    expect(medText).toContain('灵脉打坐');
    expect(medText).toContain('+70%');
    expect(medText).not.toContain('游历');
    act(() => {
      medStrip.findByProps({ className: 'wd-context-action' }).props.onClick();
    });
    expect(medCtx.go).toHaveBeenCalledWith({
      part: 'world',
      region: 1,
      view: 'meditation',
    });

    // 3. 真实游历中（started + elapsed + cap_seconds）：1 小时显示 1 小时 0 分，超过 12 小时封顶为 12 小时 0 分
    const activeTravel = {
      token: 'tr-1',
      region: 1,
      started: 1700000000,
      elapsed: 3600,
      cap_seconds: 43200,
      rate: { exp: 80, res: { stone: 24 } },
    };
    const travelCtx = makeContext({
      now: 1700003600,
      heroState: idleCtx.heroState,
      worldState: {
        ...idleCtx.worldState,
        travel: { ...idleTravelView, active: activeTravel },
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={travelCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      textOf(
        rendered.root.findByProps({
          className: 'wd-context-meta na-tabular-nums',
        }),
      ),
    ).toBe('1 小时 0 分');

    const cappedCtx = makeContext({
      ...travelCtx,
      now: 1700100000,
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={cappedCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      textOf(
        rendered.root.findByProps({
          className: 'wd-context-meta na-tabular-nums',
        }),
      ),
    ).toBe('12 小时 0 分');
  });

  test('TopHud 与 QuickBagContent 优先显示最新 heroState 资源而非陈旧 sectState.sect（B2c / Blocking #3）', async () => {
    const ctx = makeContext({
      activeSheet: { id: 'bag', payload: null, key: 1 },
      heroState: {
        hero: {
          class: 'sword',
          realm: 1,
          layer: 2,
          exp: 50,
          need: 100,
          rate: 60,
          now: 1700000000,
          keys: {},
        },
        res: { stone: 888, herb: 44, ore: 22, rep: 9 },
        pills: { qi: 5 },
        rare: { zhuguo: 3 },
        syncedAt: 1700000000,
        loaded: true,
        loading: false,
        error: '',
      },
      sectState: {
        sect: {
          res: { stone: 100, herb: 1, ore: 1, rep: 1 },
          pills: { qi: 0 },
          rare: { zhuguo: 0 },
        },
        standing: null,
        outposts: null,
        lineage: null,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const hudResText = textOf(
      rendered.root.findByProps({ 'data-testid': 'wendao-hud-resources' }),
    );
    expect(hudResText).toContain('888');
    expect(hudResText).not.toContain('100');

    const bagSheet = rendered.root.findByProps({
      'data-testid': 'wendao-sheet',
      'data-sheet-id': 'bag',
    });
    const bagText = textOf(bagSheet);
    expect(bagText).toContain('888');
    expect(bagText).toContain('44');
    expect(bagText).toContain('5');
  });

  test('QuickHeroContent 加载中展示 Spin、失败展示重试按钮、仅确认无角色时展示「选一条道途」', async () => {
    const syncTravelHero = mock();
    const loadingCtx = makeContext({
      activeSheet: { id: 'hero', payload: null, key: 1 },
      syncTravelHero,
      heroState: {
        hero: null,
        res: null,
        pills: null,
        rare: null,
        syncedAt: 0,
        loaded: false,
        loading: true,
        error: '',
      },
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={loadingCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const loadingSheet = rendered.root.findByProps({
      'data-testid': 'wendao-sheet',
      'data-sheet-id': 'hero',
    });
    expect(
      loadingSheet.findAllByProps({ 'data-testid': 'semi-spin' }),
    ).toHaveLength(1);
    expect(textOf(loadingSheet)).not.toContain('选一条道途');

    // 错误状态：展示 alert 与重试按钮，点击触发 syncTravelHero
    const errCtx = makeContext({
      ...loadingCtx,
      heroState: {
        ...loadingCtx.heroState,
        loading: false,
        error: '读取角色失败',
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={errCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const errSheet = rendered.root.findByProps({
      'data-testid': 'wendao-sheet',
      'data-sheet-id': 'hero',
    });
    expect(textOf(errSheet.findByProps({ role: 'alert' }))).toBe(
      '读取角色失败',
    );
    const retryBtn = errSheet
      .findAllByType('button')
      .find((btn) => textOf(btn) === '重试');
    expect(retryBtn).toBeDefined();
    act(() => {
      retryBtn.props.onClick();
    });
    expect(syncTravelHero).toHaveBeenCalledTimes(1);

    // 已完成加载但未建角色：展示「选一条道途」
    const emptyCtx = makeContext({
      ...loadingCtx,
      heroState: {
        ...loadingCtx.heroState,
        loaded: true,
        loading: false,
        error: '',
      },
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={emptyCtx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      textOf(
        rendered.root.findByProps({
          'data-testid': 'wendao-sheet',
          'data-sheet-id': 'hero',
        }),
      ),
    ).toContain('选一条道途');
  });

  test('WendaoLayout 仅在当前激活标签打开 rules 抽屉时投射 side，沉浸式遮罩渲染 wendao-immersive-overlay', async () => {
    const setPartHasSide = mock();
    const ctx = makeContext({
      activeSheet: { id: 'rules', payload: null, key: 1 },
      setPartHasSide,
      immersiveNode: <div>fight-canvas</div>,
    });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage'>
                  <WendaoPanelContext.Provider
                    value={{ panelKey: 'journey', isActive: true }}
                  >
                    <WendaoLayout side={<div>journey-rules</div>}>
                      <div>journey-content</div>
                    </WendaoLayout>
                  </WendaoPanelContext.Provider>
                  <WendaoPanelContext.Provider
                    value={{ panelKey: 'sect', isActive: false }}
                  >
                    <WendaoLayout side={<div>sect-rules</div>}>
                      <div>sect-content</div>
                    </WendaoLayout>
                  </WendaoPanelContext.Provider>
                </main>
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    expect(setPartHasSide).toHaveBeenCalledWith('journey', true);
    expect(setPartHasSide).toHaveBeenCalledWith('sect', true);
    const rulesSheets = rendered.root.findAllByProps({
      'data-testid': 'wendao-sheet',
      'data-sheet-id': 'rules',
    });
    expect(rulesSheets).toHaveLength(1);
    expect(textOf(rulesSheets[0])).toContain('journey-rules');
    expect(textOf(rulesSheets[0])).not.toContain('sect-rules');

    const overlay = rendered.root.findByProps({
      'data-testid': 'wendao-immersive-overlay',
    });
    expect(textOf(overlay)).toContain('fight-canvas');
  });

  test('独立 PhoneSheet 支持 data-sheet-id、关闭按钮与 Escape 逐层退出，WendaoPhoneShell 支持对象/函数/缺省 portalRef', async () => {
    const onCloseBottom = mock();
    const onCloseTop = mock();
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <div>
            <PhoneSheet
              open
              title='底抽屉'
              sheetId='bottom'
              onClose={onCloseBottom}
            >
              <div>bottom-body</div>
            </PhoneSheet>
            <PhoneSheet open title='顶抽屉' sheetId='top' onClose={onCloseTop}>
              <div>top-body</div>
            </PhoneSheet>
          </div>
        </I18nextProvider>,
      );
    });

    act(() => {
      window.dispatchEvent({ type: 'keydown', key: 'Escape' });
    });
    expect(onCloseTop).toHaveBeenCalledTimes(1);
    expect(onCloseBottom).toHaveBeenCalledTimes(0);

    const topSheet = rendered.root.findByProps({
      'data-testid': 'wendao-sheet',
      'data-sheet-id': 'top',
    });
    act(() => {
      topSheet
        .findByProps({ 'data-testid': 'wendao-sheet-close' })
        .props.onClick();
    });
    expect(onCloseTop).toHaveBeenCalledTimes(2);

    // 验证 WendaoPhoneShell 正确填充对象 ref、函数 ref，且缺省 portalRef 安全挂载
    const objRef = { current: null };
    const fnRef = mock();
    const ctx = makeContext();
    await act(async () => {
      rendered.unmount();
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell portalRef={objRef}>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
        {
          createNodeMock: (el) =>
            el.props['data-testid'] === 'wendao-phone-portals'
              ? { tag: 'portal-obj' }
              : null,
        },
      );
    });
    expect(objRef.current).toEqual({ tag: 'portal-obj' });

    await act(async () => {
      rendered.unmount();
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell portalRef={fnRef}>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
        {
          createNodeMock: (el) =>
            el.props['data-testid'] === 'wendao-phone-portals'
              ? { tag: 'portal-fn' }
              : null,
        },
      );
    });
    expect(fnRef).toHaveBeenCalledWith({ tag: 'portal-fn' });

    // 验证缺省 portalRef 时同样正常挂载
    await act(async () => {
      rendered.unmount();
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-phone-portals' }),
    ).toHaveLength(1);

    // 验证 PhoneSheet 首帧挂载时 portalContainer 初始为 null 后在布局阶段变为 Element 时触发重新挂载进 portal
    class FakeElement {
      constructor() {
        this.nodeType = 1;
        this.children = [];
        this.createNodeMock = () => null;
      }
    }
    globalThis.Element = FakeElement;
    const lateHost = new FakeElement();
    let portalCalls = 0;
    const sheetCtx = makeContext({
      portalContainer: () => {
        portalCalls += 1;
        return portalCalls === 1 ? null : lateHost;
      },
    });
    await act(async () => {
      rendered.unmount();
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={sheetCtx}>
            <PhoneSheet
              open
              title='late-sheet'
              sheetId='late'
              onClose={() => {}}
            >
              <div>late-body</div>
            </PhoneSheet>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(portalCalls).toBeGreaterThanOrEqual(3);
    expect(lateHost.children).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'late',
      }),
    ).toHaveLength(1);
  });

  test('生产 KeepAliveStage 懒挂载面板、切换隐藏保留子组件状态并透传 WendaoPanelContext', async () => {
    const posts = [];
    getHandler = (url) => {
      if (url === '/api/game/wendao') {
        return ok({
          balance: 10,
          symbol: '币',
          journey: {},
          world: {},
          sect: {},
          abyss: {},
        });
      }
      return ok({
        hero: null,
        res: null,
        pills: null,
        rare: null,
        travel: null,
        meditation: null,
        rift_active: false,
      });
    };
    postHandler = (url) => {
      posts.push(url);
      return ok({
        goal: { key: 'create', part: 'journey' },
        todos: [],
        guide: [],
      });
    };

    let journeyMounts = 0;
    let caveMounts = 0;
    let journeyCtx = null;
    let caveCtx = null;
    let storeApi = null;
    const activePanelRef = { current: null };

    function StoreProbe() {
      storeApi = useWendao();
      return null;
    }

    function JourneyPanel() {
      const [count, setCount] = useState(0);
      journeyCtx = useContext(WendaoPanelContext);
      useEffect(() => {
        journeyMounts += 1;
      }, []);
      return (
        <button
          type='button'
          data-testid='journey-counter'
          onClick={() => setCount((c) => c + 1)}
        >
          {count}
        </button>
      );
    }

    function CavePanel() {
      caveCtx = useContext(WendaoPanelContext);
      useEffect(() => {
        caveMounts += 1;
      }, []);
      return <div data-testid='cave-body'>cave-panel</div>;
    }

    const testComponents = {
      journey: JourneyPanel,
      cave: CavePanel,
      world: () => <div>world-panel</div>,
      sect: () => <div>sect-panel</div>,
      abyss: () => <div>abyss-panel</div>,
    };

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=journey']}>
            <WendaoStoreProvider activePanelRef={activePanelRef}>
              <StoreProbe />
              <KeepAliveStage
                activePanelRef={activePanelRef}
                components={testComponents}
              />
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    // 初始仅挂载 journey，未懒挂载 cave
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-stage' }),
    ).toHaveLength(1);
    const journeyPanel0 = rendered.root.findByProps({
      'data-testid': 'wendao-panel-journey',
    });
    expect(journeyPanel0.props.hidden).toBe(false);
    expect(journeyPanel0.props['aria-hidden']).toBe(false);
    expect(journeyCtx).toEqual({ panelKey: 'journey', isActive: true });
    expect(journeyMounts).toBe(1);
    expect(caveMounts).toBe(0);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-panel-cave' }),
    ).toHaveLength(0);

    // 递增 journey 内部状态
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'journey-counter' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'journey-counter' }).props
        .children,
    ).toBe(1);

    // 切换到 cave：懒挂载 cave，journey 隐藏但不卸载，且不产生额外 /agenda/sync
    await act(async () => {
      storeApi.setPart('cave');
    });
    expect(caveMounts).toBe(1);
    expect(caveCtx).toEqual({ panelKey: 'cave', isActive: true });
    expect(journeyCtx).toEqual({ panelKey: 'journey', isActive: false });
    const cavePanel1 = rendered.root.findByProps({
      'data-testid': 'wendao-panel-cave',
    });
    const journeyPanel1 = rendered.root.findByProps({
      'data-testid': 'wendao-panel-journey',
    });
    expect(cavePanel1.props.hidden).toBe(false);
    expect(cavePanel1.props['aria-hidden']).toBe(false);
    expect(journeyPanel1.props.hidden).toBe(true);
    expect(journeyPanel1.props['aria-hidden']).toBe(true);
    expect(posts).toEqual(['/api/game/wendao/agenda/sync']);

    // 切回 journey：journey 未重挂载且计数器保持 1，cave 保持已挂载但隐藏
    await act(async () => {
      storeApi.setPart('journey');
    });
    expect(journeyMounts).toBe(1);
    expect(caveMounts).toBe(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'journey-counter' }).props
        .children,
    ).toBe(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-panel-journey' }).props
        .hidden,
    ).toBe(false);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-panel-cave' }).props
        .hidden,
    ).toBe(true);
  });

  test('游艺录前往三张主区域卡片，等目标挂载后滚动一次并清除跳转', async () => {
    let store;
    function Probe() {
      store = useWendao();
      return null;
    }
    const components = { journey: Probe, cave: Probe, sect: Probe };
    const peak = { scrollIntoView: mock() };
    const rune = { scrollIntoView: mock() };
    const lotus = { scrollIntoView: mock() };
    const panels = {
      'wendao-panel-journey': { 'jn-peak': [peak] },
      'wendao-panel-cave': { 'cv-rune-sum': [rune] },
      'wendao-panel-sect': {},
    };
    let onMount;
    globalThis.MutationObserver = class {
      constructor(callback) {
        this.callback = callback;
      }
      observe() {
        onMount = this.callback;
      }
      disconnect() {
        onMount = null;
      }
    };
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoStoreProvider>
              <WendaoPhoneShell>
                <KeepAliveStage components={components} />
              </WendaoPhoneShell>
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
        {
          createNodeMock: ({ props }) => {
            const cards = panels[props['data-testid']];
            if (!cards) return null;
            return { getElementsByClassName: (name) => cards[name] || [] };
          },
        },
      );
    });
    const trigger = rendered.root.findByProps({
      'data-testid': 'wendao-hud-daily-games',
    });
    for (const [id, part, card] of [
      ['peak_sight', 'journey', peak],
      ['rune_sum', 'cave', rune],
      ['lotus_balance', 'sect', lotus],
    ]) {
      act(() => trigger.props.onClick());
      const item = rendered.root.findByProps({ 'data-game': id });
      act(() => item.findByType('button').props.onClick());
      expect(trigger.props['aria-expanded']).toBe(false);
      expect(store.part).toBe(part);
      if (id === 'lotus_balance') {
        expect(store.focus).toMatchObject({
          tab: 'garden',
          anchor: 'sc-lotus',
        });
        expect(card.scrollIntoView).not.toHaveBeenCalled();
        panels['wendao-panel-sect']['sc-lotus'] = [lotus];
        act(() => onMount());
        expect(onMount).toBeNull();
      }
      expect(card.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(card.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
      expect(store.focus).toBeNull();
    }
  });

  test('CaveStage 领取灵光带上请求编号，回写后收起卡片并提示收获', async () => {
    const ctx = makeContext({ part: 'cave', notify: mock() });
    ctx.info.journey.cave = { rooms: [] };
    ctx.info.journey.elixir = { recipes: [], fires: [], max_stack: 99 };
    const hero = { ...ctx.heroState.hero, cave: {}, furnaces: [] };
    const spark = {
      id: '41',
      kind: 'immortal',
      expires_at: ctx.now + 1800,
      remaining: 2,
      limit: 6,
    };
    const stage = (hero) => {
      const heroState = { ...ctx.heroState, hero, loaded: true };
      return (
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={{ ...ctx, heroState }}>
            <DungeonTextProvider>
              <SectTextProvider>
                <CaveStage />
              </SectTextProvider>
            </DungeonTextProvider>
          </WendaoContext.Provider>
        </I18nextProvider>
      );
    };
    ctx.patchState = (data) => rendered.update(stage(data.hero));
    postHandler = mock(() =>
      ok({
        hero,
        events: [
          {
            k: 'hero_spark',
            n: 0,
            s: spark.kind,
            stone: 60,
            herb: 30,
            ore: 20,
          },
        ],
      }),
    );
    await act(async () => {
      rendered = create(stage({ ...hero, spark }));
      await new Promise((r) => setTimeout(r, 0));
    });
    const safe = rendered.root.findByProps({ className: 'wd-spark-safe' });
    await act(async () => {
      await safe.props.onClick();
    });
    expect(postHandler).toHaveBeenCalledTimes(1);
    const [url, body] = postHandler.mock.calls[0];
    expect(url).toBe('/api/game/wendao/hero/action');
    expect(body).toEqual({
      action: 'claim_spark',
      spark_id: '41',
      choice: 0,
      request_id: expect.any(String),
    });
    expect(body.request_id).toBeTruthy();
    expect(
      rendered.root.findAllByProps({ className: 'wd-spark' }),
    ).toHaveLength(0);
    expect(ctx.notify).toHaveBeenCalledWith(
      'wendao.spark.harvest.safe',
      'success',
    );
  });

  test('CaveStage 淬锋走器室接口，错误就地显示，迟到的昨日响应不能覆盖今日炉况', async () => {
    const ctx = makeContext({
      part: 'cave',
      focus: { part: 'cave', view: 'forge' },
    });
    ctx.info.journey.elixir = { recipes: [], fires: [], max_stack: 99 };
    const board = {
      day: '2023-11-14',
      steps: [],
      temperature: 50,
      purity: 40,
      impurity: 30,
      hint: 'cold',
      done: false,
      solves: 0,
      milestones: [1, 3, 10, 25].map((at) => ({ at, lit: false })),
    };
    const hero = {
      ...ctx.heroState.hero,
      cave: {},
      furnaces: [],
      forge_temper: board,
    };
    const stage = (hero) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider
          value={{ ...ctx, heroState: { ...ctx.heroState, hero } }}
        >
          <DungeonTextProvider>
            <SectTextProvider>
              <CaveStage />
            </SectTextProvider>
          </DungeonTextProvider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    const delayed = Promise.withResolvers();
    postHandler = mock()
      .mockResolvedValueOnce({
        data: { success: false, message: '炉况已变化' },
      })
      .mockReturnValueOnce(delayed.promise);
    await act(async () => {
      rendered = create(stage(hero));
    });
    const move = () =>
      rendered.root.findByProps({ 'data-technique': 'gentle' });
    await act(async () => {
      await Promise.all([move().props.onClick(), move().props.onClick()]);
    });
    expect(postHandler).toHaveBeenCalledTimes(1);
    expect(postHandler.mock.calls[0].slice(0, 2)).toEqual([
      '/api/game/wendao/cave/forge/temper',
      {
        action: 'gentle',
        expected_day: board.day,
        request_id: 'forge-temper:2023-11-14:1',
      },
    ]);
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(textOf(rendered.root.findByProps({ role: 'alert' }))).toBe(
      '炉况已变化',
    );
    let pending;
    act(() => {
      pending = move().props.onClick();
    });
    expect(move().props.disabled).toBe(true);
    act(() => {
      rendered.update(
        stage({
          ...hero,
          now: hero.now + 86400,
          forge_temper: { ...board, day: '2023-11-15' },
        }),
      );
    });
    await act(async () => {
      delayed.resolve(ok({ hero, forge_temper_result: board }));
      await pending;
    });
    expect(ctx.patchState).not.toHaveBeenCalled();
    expect(ctx.refreshAgenda).not.toHaveBeenCalled();
    expect(move().props.disabled).toBe(false);
    expect(textOf(rendered.root)).not.toContain('炉况已变化');
    const next = {
      ...board,
      day: '2023-11-15',
      steps: ['gentle'],
      temperature: 56,
      impurity: 28,
      purity: 56,
    };
    const reply = {
      hero: { ...hero, now: hero.now + 86401, forge_temper: next },
      forge_temper_result: next,
      events: [{ k: 'hero_forge_trial', n: 1, s: next.hint }],
    };
    postHandler.mockReturnValueOnce(ok(reply));
    await act(async () => {
      await move().props.onClick();
    });
    expect(postHandler.mock.calls.at(-1)[1]).toEqual({
      action: 'gentle',
      expected_day: next.day,
      request_id: 'forge-temper:2023-11-15:1',
    });
    expect(ctx.patchState).toHaveBeenCalledWith(reply);
    expect(ctx.refreshAgenda).toHaveBeenCalledTimes(1);
  });

  test('CaveStage 觉醒请求携带显式零阶和幂等编号，被拒后同步最新状态', async () => {
    const { WendaoConfirmProvider } = await import('./confirm');
    const ctx = makeContext({ focus: { part: 'cave', view: 'beasts' } });
    ctx.info.journey.elixir = { max_stack: 99, recipes: [] };
    ctx.info.journey.beast = {
      baits: [],
      feeds: [
        { key: 'herb', exp: 20 },
        { key: 'qi', exp: 50 },
        { key: 'peiyuan', exp: 90 },
      ],
      stage_levels: [10, 20, 30],
      evolutions: [],
      feeds_per_day: 6,
      exp_need: [],
      max_bond: 100,
      max_awaken: 3,
      awaken_power_pct: [0, 12, 25, 40],
    };
    ctx.heroState = {
      loaded: true,
      res: { stone: 1200 },
      rare: { zhuguo: 1 },
      hero: {
        cave: { den: 4 },
        furnaces: [],
        essence: 80,
        beast_slots: 1,
        beasts: [
          {
            id: 17,
            kind: 'lu',
            stage: 2,
            level: 20,
            cap: 20,
            bond: 80,
            aptitude: 5,
            fed_today: 0,
            awaken: 0,
            next_awaken_cost: {
              stone: 1200,
              essence: 80,
              rare: 'zhuguo',
              rare_n: 1,
            },
          },
        ],
      },
    };
    ctx.syncTravelHero = mock(async () => {});
    const sent = [];
    postHandler = async (url, body) => {
      sent.push({ url, body });
      return { data: { success: false, message: '觉醒阶数已变化' } };
    };
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={ctx}>
            <WendaoConfirmProvider>
              <DungeonTextProvider>
                <SectTextProvider>
                  <CaveStage />
                </SectTextProvider>
              </DungeonTextProvider>
            </WendaoConfirmProvider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
      await new Promise((r) => setTimeout(r, 0));
    });
    const button = rendered.root.findByProps({
      'data-testid': 'beast-awaken-btn-17',
    });
    expect(button.props.disabled).toBe(false);
    await act(async () => {
      await Promise.all([button.props.onClick(), button.props.onClick()]);
    });
    expect(sent).toEqual([
      {
        url: '/api/game/wendao/hero/action',
        body: {
          action: 'awaken_beast',
          beast: 17,
          expected_awaken: 0,
          request_id: expect.any(String),
        },
      },
    ]);
    expect(sent[0].body.request_id).toBeTruthy();
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(textOf(rendered.root)).toContain('觉醒阶数已变化');
  });

  test('CaveStage 服丹被拒后只同步一次，再次点击才按最新药力确认覆盖', async () => {
    const { WendaoConfirmProvider } = await import('./confirm');
    const ctx = makeContext({ focus: { part: 'cave', view: 'furnace' } });
    ctx.info.journey.elixir = {
      fires: [{ key: 'steady', score: 10, time_pct: 100 }],
      recipes: [
        {
          id: 'jingang',
          furnace: 2,
          effect: [8, 12, 16],
          battles: [3, 3, 3],
          cost: {},
        },
      ],
    };
    const hero = {
      cave: { furnace: 2 },
      furnaces: [],
      furnace_slots: 1,
      mastery: {},
      elixirs: { jingang: [1, 0, 0] },
    };
    const stage = (buffs) => {
      const heroState = { ...ctx.heroState, hero: { ...hero, buffs } };
      return (
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={{ ...ctx, heroState }}>
            <WendaoConfirmProvider>
              <DungeonTextProvider>
                <SectTextProvider>
                  <CaveStage />
                </SectTextProvider>
              </DungeonTextProvider>
            </WendaoConfirmProvider>
          </WendaoContext.Provider>
        </I18nextProvider>
      );
    };
    const latest = { power: 16, left: 3 };
    ctx.syncTravelHero = mock(async () => {
      rendered.update(stage({ jingang: latest }));
    });
    const sent = [];
    postHandler = async (url, body) => {
      sent.push(body);
      if (sent.length === 1) {
        return { data: { success: false, message: '药力已变化' } };
      }
      return ok({ events: [] });
    };
    await act(async () => {
      rendered = create(stage({}));
      await new Promise((r) => setTimeout(r, 0));
    });
    const take = () =>
      rendered.root
        .findAllByType('button')
        .find((btn) => textOf(btn) === '服下')
        .props.onClick();
    await act(async () => {
      take();
    });
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(textOf(rendered.root)).toContain('药力已变化');
    expect(rendered.root.findAllByProps({ role: 'alertdialog' })).toHaveLength(
      0,
    );
    const dose = { action: 'elixir', item: 'jingang', grade: 0 };
    expect(sent).toEqual([{ ...dose, request_id: expect.any(String) }]);
    await act(async () => {
      take();
    });
    const dialog = rendered.root.findByProps({ role: 'alertdialog' });
    expect(textOf(dialog)).toContain('+16，还剩 3 场');
    expect(sent).toHaveLength(1);
    await act(async () => {
      await dialog
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({
      ...dose,
      expected_buff: latest,
      request_id: expect.any(String),
    });
    expect(sent[1].request_id).not.toBe(sent[0].request_id);
  });

  test('CaveStage 在 React 18 并发模式下 /travel 失败后停止重试并展示可手动点击的重试按钮（D2）', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    let travelCalls = 0;
    let errorMessage = '服务暂不可用';
    getHandler = (url) => {
      if (url === '/api/game/wendao') {
        return ok({
          balance: 10,
          symbol: '币',
          journey: {},
          world: {},
          sect: {},
          abyss: {},
        });
      }
      if (url === '/api/game/wendao/travel') {
        travelCalls += 1;
        return new Promise((resolve) => {
          setTimeout(() => {
            resolve({ data: { success: false, message: errorMessage } });
          }, 5);
        });
      }
      return ok({});
    };
    postHandler = () =>
      ok({
        goal: { key: 'create', part: 'journey' },
        todos: [],
        guide: [],
      });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=cave']}>
            <WendaoStoreProvider>
              <DungeonTextProvider>
                <SectTextProvider>
                  <CaveStage />
                </SectTextProvider>
              </DungeonTextProvider>
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
        { unstable_isConcurrent: true },
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });

    // 无无限重试循环：最多发出 1-2 次请求并停在错误态
    expect(travelCalls).toBeLessThanOrEqual(2);
    const alert = rendered.root.findByProps({ role: 'alert' });
    expect(textOf(alert)).toBe('服务暂不可用');

    // 点击重试按钮触发恰好 +1 次请求，且服务端空错误信息时回退兜底提示并不再循环
    const callsBeforeRetry = travelCalls;
    errorMessage = '';
    const retryBtn = rendered.root
      .findAllByType('button')
      .find((btn) => textOf(btn) === '重试');
    expect(retryBtn).toBeDefined();
    await act(async () => {
      retryBtn.props.onClick();
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(travelCalls).toBe(callsBeforeRetry + 1);
    expect(textOf(rendered.root.findByProps({ role: 'alert' }))).toBe(
      '加载失败，请刷新重试',
    );
  });

  test('R2-D2：首帧直接打开的子组件 <PhoneSheet open> 立即经 createPortal 挂载进 .wd-phone-portals 而非滞留内联', async () => {
    class FakeElement {
      constructor(tag) {
        this.tag = tag;
        this.nodeType = 1;
        this.children = [];
        this.createNodeMock = () => null;
      }
    }
    globalThis.Element = FakeElement;

    const portalNode = new FakeElement('portals');
    const portalRef = { current: null };
    const ctx = makeContext({
      portalContainer: () => portalRef.current,
    });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell showChrome portalRef={portalRef}>
                <main data-testid='wendao-stage'>
                  <PhoneSheet
                    open
                    title='局部抽屉'
                    sheetId='local-test'
                    onClose={() => {}}
                  >
                    <div>local-sheet-body</div>
                  </PhoneSheet>
                </main>
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
        {
          createNodeMock: (el) =>
            el.props['data-testid'] === 'wendao-phone-portals'
              ? portalNode
              : null,
        },
      );
    });

    expect(portalRef.current).toBe(portalNode);
    expect(portalNode.children).toHaveLength(1);
    expect(portalNode.children[0].props.className).toBe('wd-sheet-layer');
    const portaledPanel = portalNode.children[0].children.find(
      (node) => node?.props?.['data-sheet-id'] === 'local-test',
    );
    expect(portaledPanel).toBeDefined();
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'local-test',
      }),
    ).toHaveLength(1);
  });

  test('R2-D4：空闲 TravelView / MeditationView 信封优先覆盖陈旧 hero.travel / hero.meditation', async () => {
    const staleHero = {
      class: 'sword',
      realm: 1,
      layer: 2,
      exp: 50,
      need: 100,
      rate: 60,
      now: 1700001000,
      keys: {},
      travel: {
        token: 'tr-stale',
        region: 0,
        started: 1700000000,
        elapsed: 1000,
        cap_seconds: 43200,
      },
      meditation: {
        token: 'm-stale',
        region: 1,
        started: 1700000000,
        bonus_pct: 70,
      },
    };
    const idleTravelView = {
      now: 1700002000,
      available: [true],
      rates: [],
    };
    const idleMeditationView = {
      now: 1700002000,
      available: [true],
      bonuses: [65, 70],
      rates: [100, 110],
    };

    expect(
      resolveActiveTravel(staleHero, { travel: idleTravelView }),
    ).toBeNull();
    expect(
      resolveActiveMeditation(staleHero, { meditation: idleMeditationView }),
    ).toBeNull();

    const ctx = makeContext({
      now: 1700002000,
      heroState: {
        hero: staleHero,
        res: { stone: 100 },
        pills: {},
        rare: {},
        syncedAt: 1700001000,
        loaded: true,
        loading: false,
        error: '',
      },
      worldState: {
        travel: idleTravelView,
        meditation: idleMeditationView,
        riftActive: false,
        duelBook: null,
        standing: null,
        loaded: true,
        loading: false,
        error: '',
      },
      agenda: {
        goal: { key: 'create', part: 'journey' },
        todos: [],
        guide: [],
      },
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });
    const stripText = textOf(
      rendered.root.findByProps({ 'data-testid': 'wendao-context-strip' }),
    );
    expect(stripText).not.toContain('游历');
    expect(stripText).not.toContain('打坐');
    expect(stripText).toContain('选一条道途');
  });

  test('R2-D5：.df-arena 激活时 BottomDock 进入锁定态并阻止 ReturnReport 盖在战斗之上', async () => {
    const observers = [];
    globalThis.MutationObserver = class FakeMutationObserver {
      constructor(cb) {
        this.cb = cb;
        observers.push(this);
      }
      observe() {}
      disconnect() {}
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
    getHandler = (url) => {
      if (url === '/api/game/wendao') {
        return ok({
          balance: 10,
          symbol: '币',
          journey: {},
          world: {},
          sect: {},
          abyss: {},
        });
      }
      return ok({
        hero: null,
        res: null,
        pills: null,
        rare: null,
        travel: null,
        meditation: null,
        rift_active: false,
      });
    };
    postHandler = () =>
      ok({
        goal: { key: 'create', part: 'journey' },
        todos: [],
        guide: [],
        back: {
          id: 'ret-1',
          seen: false,
          away_sec: 7200,
          exp: 120,
          res: { stone: 50 },
        },
      });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/games/wendao?part=journey']}>
            <WendaoStoreProvider activePanelRef={activePanelRef}>
              <WendaoPhoneShell showChrome>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoStoreProvider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    // 无 .df-arena 时：ReturnReport 正常打开，BottomDock 未锁定
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-bottom-dock' }).props
        .className,
    ).not.toContain('is-combat-locked');
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'return-report',
      }),
    ).toHaveLength(1);

    // 注入 .df-arena：BottomDock 锁定且 ReturnReport 被抑制关闭
    hasArena = true;
    await act(async () => {
      observers[observers.length - 1].trigger();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-bottom-dock' }).props
        .className,
    ).toContain('is-combat-locked');
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-tab-cave' }).props[
        'aria-disabled'
      ],
    ).toBe('true');
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'return-report',
      }),
    ).toHaveLength(0);

    // 移除 .df-arena：BottomDock 解锁且 ReturnReport 恢复显示
    hasArena = false;
    await act(async () => {
      observers[observers.length - 1].trigger();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-bottom-dock' }).props
        .className,
    ).not.toContain('is-combat-locked');
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'return-report',
      }),
    ).toHaveLength(1);
  });

  test('R2-P1：clampPortalPopups 精确纠偏左右溢出的 Semi 悬浮层并保持已合规弹层不受影响', () => {
    const makePopup = (rect) => ({
      style: { marginLeft: '' },
      dataset: {},
      getBoundingClientRect: () => rect,
    });

    // 1. 桌面 1440×900 壳 (505..935)：右溢 +58px -> -66px；右上角 SoundToggle (848..912) -> 不偏移
    const rightOverflow = makePopup({
      left: 663,
      right: 993,
      width: 330,
      height: 56,
    });
    const soundTooltip = makePopup({
      left: 848,
      right: 912,
      width: 64,
      height: 56,
    });
    const desktopPortal = {
      getBoundingClientRect: () => ({ left: 505, right: 935, width: 430 }),
      querySelectorAll: () => [rightOverflow, soundTooltip],
    };
    clampPortalPopups(desktopPortal);
    expect(rightOverflow.style.marginLeft).toBe('-66px');
    expect(rightOverflow.dataset.wdClampX).toBe('-66');
    expect(soundTooltip.style.marginLeft).toBe('');
    expect(soundTooltip.dataset.wdClampX).toBeUndefined();

    // 2. 移动端 390×844 壳 (0..390)：左溢 -89px -> +97px；右边缘 Select (223..357) -> 不偏移
    const leftOverflow = makePopup({
      left: -89,
      right: 269,
      width: 358,
      height: 56,
    });
    const rightSelect = makePopup({
      left: 223,
      right: 357,
      width: 134,
      height: 144,
    });
    const mobilePortal = {
      getBoundingClientRect: () => ({ left: 0, right: 390, width: 390 }),
      querySelectorAll: () => [leftOverflow, rightSelect],
    };
    clampPortalPopups(mobilePortal);
    expect(leftOverflow.style.marginLeft).toBe('97px');
    expect(leftOverflow.dataset.wdClampX).toBe('97');
    expect(rightSelect.style.marginLeft).toBe('');
    expect(rightSelect.dataset.wdClampX).toBeUndefined();

    // 3. 悬浮层回到安全区域后重测：清除旧 marginLeft 与 wdClampX 标记
    leftOverflow.getBoundingClientRect = () => ({
      left: 40,
      right: 280,
      width: 240,
      height: 56,
    });
    clampPortalPopups(mobilePortal);
    expect(leftOverflow.style.marginLeft).toBe('');
    expect(leftOverflow.dataset.wdClampX).toBeUndefined();
  });

  test('WendaoPhoneShell 根据 showChrome 切换 has-chrome 类，并在 TopHud 保留桌面标签与全部 data-testid', async () => {
    const ctx = makeContext({ hasActiveRules: true });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell showChrome>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const shellWithChrome = rendered.root.findByProps({
      'data-testid': 'wendao-phone-shell',
    });
    expect(shellWithChrome.props.className).toContain('has-chrome');
    const hub = rendered.root.findByProps({
      'data-testid': 'wendao-hud-daily-games',
    });
    expect(hub.props['aria-expanded']).toBe(false);
    act(() => hub.props.onClick());
    const directory = rendered.root.findByProps({
      'data-testid': 'daily-games-hub',
    });
    act(() =>
      directory
        .findByProps({ 'data-game': 'sword_stance' })
        .findByType('button')
        .props.onClick(),
    );
    expect(ctx.go).toHaveBeenCalledWith({
      part: 'journey',
      tab: 'doufa',
      sheetId: 'journey-practice',
      sheetAnchor: 'df-sword',
    });
    expect(hub.props['aria-expanded']).toBe(false);
    expect(
      rendered.root.findAllByProps({
        className: 'wd-hud-brand wd-hud-brand-desktop',
      }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ className: 'wd-hud-btn-label' }).length,
    ).toBeGreaterThanOrEqual(4);

    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <WendaoContext.Provider value={ctx}>
              <WendaoPhoneShell showChrome={false}>
                <main data-testid='wendao-stage' />
              </WendaoPhoneShell>
            </WendaoContext.Provider>
          </MemoryRouter>
        </I18nextProvider>,
      );
    });

    const shellWithoutChrome = rendered.root.findByProps({
      'data-testid': 'wendao-phone-shell',
    });
    expect(shellWithoutChrome.props.className).not.toContain('has-chrome');
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-hud-daily-games' }),
    ).toHaveLength(0);
  });
});
