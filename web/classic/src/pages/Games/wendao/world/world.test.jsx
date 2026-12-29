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
import { WendaoClockContext, useWendaoNow } from '../context';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import codexSnapshot from '../../../../../../../pkg/wendao/testdata/talisman_codex.json';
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
  spyOn,
  test,
} from 'bun:test';

const i18n = i18next.createInstance();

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
        data-testid={props['data-testid']}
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
        <div>{title}</div>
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

ensureModuleMock('@douyinfe/semi-ui', SEMI_KEYS, createSemiMock);

mock.module('../../../../helpers', () => ({
  showError: () => {},
  API: {
    get: () => Promise.resolve({ data: { success: true, data: {} } }),
    post: () => Promise.resolve({ data: { success: true, data: {} } }),
  },
}));
mock.module('../../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
}));
mock.module('../../common/sound', () => ({
  playSound: () => {},
  useGameSound: () => [true, () => {}],
}));

function createCanvasCtxSpy() {
  const fillTexts = [];
  const noop = () => {};
  return {
    fillTexts,
    save: noop,
    restore: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
    setTransform: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    rect: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    fill: noop,
    stroke: noop,
    setLineDash: noop,
    drawImage: noop,
    measureText: (txt) => ({ width: String(txt).length * 8 }),
    fillText(txt, x, y) {
      fillTexts.push({ txt: String(txt), x, y });
    },
  };
}

function makeFakeCanvas(width = 390, height = 480) {
  const ctx = createCanvasCtxSpy();
  const listeners = new Map();
  return {
    width,
    height,
    ctx,
    getContext: () => ctx,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width,
      height,
    }),
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
  };
}

const nodeText = (node) => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node.children) return node.children.map(nodeText).join('');
  if (node.props?.children !== undefined) return nodeText(node.props.children);
  return '';
};

let helpers;
let WendaoContext;
let WendaoPanelContext;
let WendaoConfirmProvider;
let DungeonTextProvider;
let SectTextProvider;
let World;
let MapPanel;
let StoryDialog;
let ArmsPanel;
let TravelPanel;
let TravelNotice;
let DuelRun;
let Fight;
let ClassPicker;
let createRenderer;
let createFight;
let trialSetup;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false });
  helpers = await import('../../../../helpers');
  ({ WendaoContext, WendaoPanelContext } = await import('../store'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ default: World } = await import('./World'));
  ({ default: MapPanel } = await import('../journey/MapPanel'));
  ({ default: StoryDialog } = await import('../journey/StoryDialog'));
  ({ default: ArmsPanel } = await import('./ArmsPanel'));
  ({ default: TravelPanel } = await import('./TravelPanel'));
  ({ default: TravelNotice } = await import('./TravelNotice'));
  ({ default: DuelRun } = await import('../duel/DuelRun'));
  ({ default: Fight } = await import('../doufa/Fight.jsx?real'));
  ({ default: ClassPicker } = await import('../doufa/ClassPicker'));
  ({ createRenderer } = await import('../doufa/render'));
  ({ createFight, trialSetup } = await import('../doufa/engine'));
});

const nativeGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  getComputedStyle: globalThis.getComputedStyle,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
};

let rendered = null;
const spies = [];

function createMockWindow(width = 1280) {
  return Object.assign(new EventTarget(), {
    innerWidth: width,
    innerHeight: 860,
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
  });
}

function createMockDocument() {
  return {
    hidden: false,
    fullscreenEnabled: true,
    fullscreenElement: null,
    documentElement: { classList: { contains: () => false } },
    body: { getAttribute: () => '' },
    createElement: (tag) => (tag === 'canvas' ? makeFakeCanvas(800, 544) : {}),
    addEventListener() {},
    removeEventListener() {},
  };
}

beforeEach(() => {
  globalThis.window = createMockWindow(1280);
  globalThis.document = createMockDocument();
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
});

afterEach(async () => {
  await act(async () => rendered?.unmount());
  rendered = null;
  while (spies.length) spies.pop().mockRestore();
  for (const [key, value] of Object.entries(nativeGlobals)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

const SAMPLE_BOOK = {
  open: [true, true, false, false, false],
  bounties: [
    {
      id: 'b-0',
      kind: 'bounty',
      region: 0,
      tier: 1,
      tries: 2,
      done: false,
      reward: { stone: 40, herb: 20 },
    },
    {
      id: 'b-1',
      kind: 'bounty',
      region: 1,
      tier: 2,
      tries: 2,
      done: false,
      reward: { stone: 80, ore: 20 },
    },
  ],
  arms: {
    weapons: ['sword', 'flying_sword', 'spear'],
    skills: ['quake', 'nova'],
    loadout: { weapons: ['sword', 'flying_sword'], skill: 'quake' },
  },
  active: null,
};

const SAMPLE_TRAVEL = {
  now: 1000,
  available: [true, true, false, false, false],
  rates: [
    { exp: 120, res: { stone: 24, herb: 12, ore: 6 } },
    { exp: 180, res: { stone: 48, herb: 24, ore: 12 } },
  ],
  active: null,
};

const SAMPLE_MEDITATION = {
  now: 1000,
  available: [true, true, false, false, false],
  bonuses: [65, 70, 75, 80, 85],
  rates: [165, 170, 175, 180, 185],
  active: null,
};

function makeShellValue(overrides = {}) {
  return {
    inPhoneShell: true,
    info: {
      world: {
        contract_tries: 2,
        regions: [{ sect: 'qinglan' }, { sect: 'chixia' }, {}, {}, {}],
      },
    },
    now: 1060,
    focus: null,
    clearFocus: mock(() => {}),
    go: mock(() => {}),
    patchState: mock(() => {}),
    syncTravelHero: mock(() => Promise.resolve()),
    syncDuelState: mock(() => Promise.resolve()),
    refreshAgenda: mock(() => {}),
    setCombatLock: mock(() => {}),
    registerBackHandler: mock(() => () => {}),
    portalContainer: () => null,
    heroState: {
      hero: { class: 'warrior', realm: 1, layer: 1 },
      loaded: true,
      loading: false,
      error: '',
    },
    worldState: {
      travel: SAMPLE_TRAVEL,
      meditation: SAMPLE_MEDITATION,
      riftActive: false,
      duelBook: SAMPLE_BOOK,
      standing: { identity: 'loose', realm: 1 },
      loaded: true,
      loading: false,
      error: '',
    },
    ...overrides,
  };
}

// 手动推进真实战斗的动画帧和结算计时器，避免依赖机器速度或实际等待。
function mountFight(props) {
  const timers = new Map();
  let now = 0;
  let frame;
  globalThis.requestAnimationFrame = (fn) => {
    frame = fn;
    return 1;
  };
  globalThis.setTimeout = (fn, delay) => {
    timers.set(fn, now + delay);
    return fn;
  };
  globalThis.clearTimeout = (fn) => timers.delete(fn);
  const setup = { ...trialSetup('warrior'), hp: 1 };
  const battle = (seed) => (
    <I18nextProvider i18n={i18n}>
      <Fight seed={seed} setup={setup} {...props} />
    </I18nextProvider>
  );
  act(() => {
    rendered = create(battle(11), {
      createNodeMock: () => makeFakeCanvas(),
    });
  });
  return {
    byId: (id) => rendered.root.findByProps({ 'data-testid': 'doufa-' + id }),
    frame: (time) => frame(time),
    changeSeed: (seed) => act(() => rendered.update(battle(seed))),
    finish() {
      let time = performance.now();
      act(() => {
        for (let i = 0; !timers.size && i < 100; i++) {
          time += 250;
          frame(time);
        }
        frame(time + 250);
      });
      expect(timers.size).toBe(1);
    },
    advance(ms) {
      now += ms;
      for (const [fn, due] of timers) {
        if (due <= now) {
          timers.delete(fn);
          fn();
        }
      }
    },
  };
}

function pointer(pointerId, clientX) {
  return {
    pointerId,
    clientX,
    clientY: 10,
    preventDefault() {},
    currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
  };
}

describe('M3 World, Idle Activities & Portrait Real-Time Combat', () => {
  test('World honors focus target (region + view), opens PhoneSheet drawers, and patches unified store on travel start', async () => {
    const postSpy = spyOn(helpers.API, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          travel: {
            ...SAMPLE_TRAVEL,
            active: {
              token: 'tr-1',
              region: 1,
              started: 1060,
              elapsed: 0,
              cap_seconds: 43200,
              exp: 0,
              res: { stone: 0, herb: 0, ore: 0 },
              rate: SAMPLE_TRAVEL.rates[1],
            },
          },
        },
      },
    });
    spies.push(postSpy);

    const shell = makeShellValue({
      focus: { part: 'world', region: 1, view: 'travel', seq: 7 },
    });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <WendaoPanelContext.Provider
              value={{ panelKey: 'world', isActive: true }}
            >
              <World />
            </WendaoPanelContext.Provider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });

    expect(shell.clearFocus).toHaveBeenCalledTimes(1);
    const travelSheet = rendered.root.findByProps({
      'data-sheet-id': 'world-travel',
    });
    expect(travelSheet).toBeDefined();

    // 点击「在赤霞原开始游历」应调用 /travel/action 并立即 patchState + refreshAgenda
    const startBtn = travelSheet
      .findAllByType('button')
      .find((node) => String(node.props.children).includes('在赤霞原开始游历'));
    expect(startBtn).toBeDefined();
    await act(async () => {
      await startBtn.props.onClick();
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toBe('/api/game/wendao/travel/action');
    expect(postSpy.mock.calls[0][1].region).toBe(1);
    expect(shell.patchState).toHaveBeenCalledTimes(1);
    expect(shell.refreshAgenda).toHaveBeenCalledTimes(1);

    // 关闭游历抽屉并点击悬赏榜瓦片
    const closeBtn = rendered.root.findByProps({
      'data-testid': 'wendao-sheet-close',
    });
    await act(async () => closeBtn.props.onClick());
    expect(
      rendered.root.findAllByProps({ 'data-sheet-id': 'world-travel' }),
    ).toHaveLength(0);

    const bountyTile = rendered.root.findByProps({
      'data-testid': 'world-action-bounties',
    });
    await act(async () => bountyTile.props.onClick());
    expect(
      rendered.root.findByProps({ 'data-sheet-id': 'world-bounties' }),
    ).toBeDefined();
  });

  test('打坐顾问在游历中暂停修为和破境估算，结束游历后恢复', async () => {
    const { default: MeditationPanel } = await import('./MeditationPanel');
    const tr = i18next.createInstance();
    await tr.init({
      lng: 'zh-CN',
      resources: { 'zh-CN': zhCN },
      fallbackLng: false,
    });
    const hero = { realm: 1, layer: 3, exp: 200 };
    const panel = (travel, snapshot = hero, sect) => (
      <I18nextProvider i18n={tr}>
        <MeditationPanel
          meditation={SAMPLE_MEDITATION}
          hero={snapshot}
          sect={sect}
          region={0}
          travel={travel}
          compact
        />
      </I18nextProvider>
    );
    act(() => {
      rendered = create(panel({ region: 1, elapsed: 60 }));
    });
    const toggle = rendered.root.findByProps({
      'data-testid': 'meditation-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = rendered.root.findByProps({
      'data-testid': 'meditation-advisor-report',
    });
    expect(nodeText(report)).toContain('约得修为 0');
    expect(nodeText(report)).toContain('无法估算');
    act(() => rendered.update(panel(null)));
    expect(nodeText(report)).toContain('约得修为 1980');
    expect(nodeText(report)).toContain('还差修为 360 · 约 2.18 小时');
    const compact = { ...hero, travel: { region: 0 } };
    act(() => rendered.update(panel(undefined, compact)));
    expect(nodeText(report)).toContain('约得修为 0');
    expect(nodeText(rendered.root)).toContain('先结束游历');
    act(() => rendered.update(panel({ active: null }, compact)));
    expect(nodeText(report)).toContain('约得修为 1980');
    expect(nodeText(rendered.root)).not.toContain('先结束游历');

    const tide = { day: '2024-01-06', tide: { key: 'beast_harmony' } };
    const daily = { day: tide.day, reset_at: SAMPLE_MEDITATION.now + 3600 };
    act(() => rendered.update(panel(null, { ...hero, tide }, { daily })));
    expect(nodeText(report)).toContain('约得修为 2252.25');
    act(() =>
      rendered.update(
        panel(
          null,
          { ...hero, tide },
          { daily: { ...daily, day: '2024-01-05' } },
        ),
      ),
    );
    expect(nodeText(report)).toContain('约得修为 1980');
  });

  test('世界页共用一次性卦签与余额，服务器提前换日后旧签不能再改运', async () => {
    const tr = i18next.createInstance();
    await tr.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
    const day = '2024-02-29';
    const reset = Date.parse('2024-02-29T16:00:00Z') / 1000;
    const readLot = mock(() => ({
      day,
      lot: 1,
      blessing: 'travel',
      can_reroll: true,
      reroll_cost: 120,
    }));
    const readStone = mock(() => 120);
    const hero = {
      realm: 1,
      now: reset - 1,
      tide: { day },
      get divination() {
        return readLot();
      },
    };
    const res = {
      get stone() {
        return readStone();
      },
    };
    const sectState = { sect: { daily: { day, reset_at: reset } } };
    const page = (now, resources) => (
      <I18nextProvider i18n={tr}>
        <WendaoContext.Provider
          value={makeShellValue({
            now,
            sectState,
            heroState: { loaded: true, hero, res: resources },
          })}
        >
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(page(reset - 1, res));
    });
    act(() =>
      rendered.root
        .findByProps({ 'data-testid': 'divination-advisor-toggle' })
        .props.onClick(),
    );
    const card = rendered.root.findByProps({ className: 'wd-divination' });
    expect(nodeText(card)).toContain('2024-02-29 16:00 UTC');
    expect(nodeText(card)).toContain('灵石足够');
    expect(readLot).toHaveBeenCalledTimes(1);
    expect(readStone).toHaveBeenCalledTimes(1);
    const broken = {
      get stone() {
        throw new Error('balance unavailable');
      },
    };
    await act(async () => rendered.update(page(reset - 1, broken)));
    expect(nodeText(card)).toContain('灵石余额未知');
    expect(nodeText(card)).not.toContain('还差');
    expect(card.findAllByType('button')[0].props.disabled).toBe(true);
    await act(async () => rendered.update(page(reset, broken)));
    expect(nodeText(card)).toContain('此卦已过期');
    expect(nodeText(card)).not.toMatch(/10%|焚香|灵石足够/);
    expect(card.findAllByType('button')).toHaveLength(1);
    expect(readLot).toHaveBeenCalledTimes(1);
  });

  test('World hides travel before hero creation and passes compact atlas pages to the advisor', async () => {
    const shell = makeShellValue({
      focus: { part: 'world', view: 'travel', region: 'unknown', seq: 9 },
    });
    shell.worldState.atlas = {
      regions: [
        { region: 0, found: 1 },
        { region: 1, found: 2 },
      ],
    };
    const world = (heroState) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={{ ...shell, heroState }}>
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(world({ loaded: true, hero: null }));
    });
    const toggle = { 'data-testid': 'travel-advisor-toggle' };
    expect(rendered.root.findAllByProps(toggle)).toHaveLength(0);
    await act(async () => rendered.update(world(shell.heroState)));
    act(() => rendered.root.findByProps(toggle).props.onClick());
    const report = rendered.root.findByProps({
      'data-testid': 'travel-advisor-report',
    });
    expect(report.findAllByType('li')).toHaveLength(5);
    const [priority] = report.findAllByProps({ className: 'wd-ta-pick' });
    expect(nodeText(priority.findByType('strong'))).toBe('赤霞原');
    expect(nodeText(report)).not.toMatch(/NaN|Infinity|undefined/);
    const summary = rendered.root.findByProps({
      className: 'wd-atlas-summary',
    });
    act(() => summary.props.onClick());
    const guide = rendered.root.findByProps({
      'data-testid': 'atlas-advisor-toggle',
    });
    act(() => guide.props.onClick());
    const goals = rendered.root.findAllByProps({ className: 'wd-aa-goal' });
    expect(goals).toHaveLength(1);
    expect(nodeText(goals[0].findByType('p'))).toBe('赤霞原');
    const pages = rendered.root.findByProps({ className: 'wd-atlas-pages' });
    expect(pages.findAllByType('article')).toHaveLength(2);
    expect(pages.findAllByType('li')).toHaveLength(0);
  });

  test('玉盘归位的跨日 401 由当日读盘核对，不触发全局登出', async () => {
    const shell = makeShellValue();
    const clock = spyOn(Date, 'now').mockReturnValue(
      Date.parse('2026-12-29T23:59:59Z'),
    );
    const pending = Promise.withResolvers();
    const get = spyOn(helpers.API, 'get')
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({
        data: {
          success: true,
          data: {
            day: '2026-12-30',
            initial: [0, 1, 3, 4, 2, 6, 7, 5, 8],
            par: 4,
            done: false,
            solves: 0,
          },
        },
      });
    const showError = spyOn(helpers, 'showError');
    spies.push(clock, get, showError);
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <World />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(get).not.toHaveBeenCalled();
    const toggle = rendered.root.findByProps({
      className: 'cv-qi-slide-toggle',
    });
    await act(async () => toggle.props.onClick());
    expect(get.mock.calls[0][0]).toBe('/api/game/wendao/qi-slide');
    clock.mockReturnValue(Date.parse('2026-12-30T00:00:01Z'));
    await act(async () => pending.reject({ response: { status: 401 } }));
    expect(get.mock.calls[0][1].signal.aborted).toBe(true);
    expect(get).toHaveBeenCalledTimes(2);
    expect(showError).not.toHaveBeenCalled();
    expect(
      rendered.root.findAllByProps({ className: 'cv-qi-slide-cell' }),
    ).toHaveLength(9);
  });

  test('打坐抽屉兼容精简旧档，心跳保留手顺，关闭抽屉取消结算', async () => {
    const shell = makeShellValue({
      worldState: { duelBook: {} },
      heroState: {
        loaded: true,
        hero: {
          realm: 0,
          now: 1704067200,
          meditation: { region: 0, token: 'old' },
        },
      },
    });
    const view = {
      day: '2024-01-01',
      done: false,
      initial: [0, 2, 1, 2, 1],
      par: 2,
      solves: 0,
      milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
    };
    const get = spyOn(helpers.API, 'get').mockResolvedValue({
      data: { success: true, data: view },
    });
    const pending = Promise.withResolvers();
    const post = spyOn(helpers.API, 'post').mockReturnValue(pending.promise);
    spies.push(get, post);
    const world = (value) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={value}>
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(world(shell));
    });
    expect(get).not.toHaveBeenCalled();
    const tile = rendered.root.findByProps({
      'data-testid': 'world-action-meditation',
    });
    expect(nodeText(tile)).not.toContain('undefined');
    await act(async () => tile.props.onClick());
    expect(get.mock.calls[0][0]).toBe('/api/game/wendao/vein-breath');
    const sheet = rendered.root.findByProps({
      'data-sheet-id': 'world-meditation',
    });
    expect(nodeText(sheet)).toContain('离开灵脉');
    expect(nodeText(sheet)).not.toContain('{{');
    const buttons = sheet
      .findByProps({ className: 'wd-breath-ring' })
      .findAllByType('button');
    act(() => buttons[0].props.onClick());
    const props = buttons[0].props;
    // 新信封显式空闲时优先于旧 hero.meditation，省略倍率与可用地域也不影响预演。
    act(() =>
      rendered.update(
        world({
          ...shell,
          worldState: {
            duelBook: {},
            meditation: { now: 1704067201, active: null },
          },
        }),
      ),
    );
    expect(nodeText(sheet)).not.toContain('离开灵脉');
    expect(nodeText(sheet)).not.toContain('undefined');
    expect(buttons[0].props).toBe(props);
    act(() => buttons[1].props.onClick());
    const submit = sheet.findByProps({ className: 'wd-breath-submit' });
    expect(submit.props.disabled).toBe(false);
    act(() => {
      submit.props.onClick();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/api/game/wendao/vein-breath/settle');
    expect(post.mock.calls[0][1].moves).toEqual([0, 1]);
    const signal = post.mock.calls[0][2].signal;
    expect(signal.aborted).toBe(false);
    act(() =>
      sheet
        .findByProps({ 'data-testid': 'wendao-sheet-close' })
        .props.onClick(),
    );
    expect(signal.aborted).toBe(true);
    await act(async () => pending.reject(new Error('aborted')));
    expect(get).toHaveBeenCalledTimes(1);
    expect(shell.syncTravelHero).not.toHaveBeenCalled();
  });

  test('世界页珍宝阁保留旧档的首通目标，丹药库存变动时更新同一版货架建议', async () => {
    const shell = makeShellValue();
    shell.info.journey = { nodes: [null, ...codexSnapshot.rules.nodes] };
    shell.heroState.hero = {
      ...shell.heroState.hero,
      relics: [],
      open: ['c1_chief'],
      treasure_shop: {
        day: '2026-12-25',
        version: 3,
        full: [false, false],
        offers: [
          {
            item: 'pill_qi',
            count: 3,
            base_stone: 180,
            price_stone: 90,
            bought: false,
          },
          {
            item: 'break_chest',
            count: 1,
            base_stone: 320,
            price_stone: 192,
            bought: false,
          },
        ],
      },
    };
    const world = (qi) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider
          value={{
            ...shell,
            heroState: { ...shell.heroState, res: { stone: 282 }, pills: { qi } },
          }}
        >
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(world(95));
    });
    const toggle = rendered.root.findByProps({
      'data-testid': 'treasure-advisor-toggle',
    });
    await act(async () => toggle.props.onClick());
    const exchange = rendered.root.findByProps({
      'data-testid': 'treasure-advisor-exchange',
    });
    expect(exchange.findAllByProps({ className: 'is-pick' })).toHaveLength(2);
    expect(
      rendered.root.findByType('ol').findAllByType('li')[0].props['data-testid'],
    ).toBe('treasure-advisor-item-whetstone');
    await act(async () => rendered.update(world(96)));
    const pick = exchange.findByProps({ className: 'is-pick' });
    expect(nodeText(pick)).toContain('wendao.treasureShop.item.break_chest');
    expect(shell.patchState).not.toHaveBeenCalled();
  });

  test('世界灵脉采集按顺序提交当天节点，并合入主角和库存', async () => {
    const shell = makeShellValue({ now: 1704067200 });
    const view = {
      day: '2024-01-01',
      nodes: [0, 1, 2, 3, 4].map((element) => ({ element, abundance: 2 })),
      count: 0,
      perfect: 0,
      claimed: false,
      milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
    };
    shell.heroState.hero.leyline_gather = view;
    const gain = { stone: 79, herb: 50, ore: 30 };
    const result = {
      day: view.day,
      picks: [0, 2, 1],
      elements: [0, 2, 1],
      abundance: 6,
      links: 2,
      bonus_pct: 65,
      perfect: true,
      gain,
      essence: 10,
    };
    const answer = {
      hero: {
        ...shell.heroState.hero,
        essence: 10,
        leyline_gather: {
          ...view,
          claimed: true,
          count: 1,
          perfect: 1,
          result,
        },
      },
      res: gain,
      leyline_gather_result: result,
    };
    const send = spyOn(helpers.API, 'post').mockResolvedValue({
      data: { success: true, data: answer },
    });
    spies.push(send);
    const world = (state) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={state}>
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(world(shell));
    });
    const card = rendered.root.findByProps({ className: 'wd-leyline' });
    const buttons = card.findAllByType('button');
    const select = buttons[0].props.onClick;
    act(() => rendered.update(world({ ...shell, now: shell.now + 1 })));
    expect(buttons[0].props.onClick).toBe(select);
    act(() => {
      for (const index of [0, 2, 1]) buttons[index].props.onClick();
    });
    await act(async () => buttons[6].props.onClick());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
    expect(send.mock.calls[0][1]).toEqual({
      action: 'leyline_gather',
      expected_day: view.day,
      picks: [0, 2, 1],
      request_id: expect.stringMatching(/.+/),
    });
    expect(shell.patchState).toHaveBeenCalledWith(answer);
    act(() => {
      rendered.update(
        world({ ...shell, heroState: { ...shell.heroState, ...answer } }),
      );
    });
    const settled = card.findAllByType('button');
    expect(settled).toHaveLength(5);
    expect(settled.every((button) => button.props.disabled)).toBe(true);
  });

  const starView = {
    day: '2024-01-01',
    row_counts: [1, 1, 1],
    col_counts: [1, 1, 1],
    attempts: [],
    done: false,
    hits: 0,
    solves: 0,
    milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
  };
  const worldWithStars = (state) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <World />
      </WendaoContext.Provider>
    </I18nextProvider>
  );

  test('观星只向大世界专属端点发坐标与日键，跨日收据不覆盖新盘', async () => {
    const shell = makeShellValue({ now: 1704153599 });
    const view = starView;
    shell.heroState.hero.star_observatory = view;
    const response = {
      replayed: true,
      hero: {
        ...shell.heroState.hero,
        star_observatory: { ...view, day: '2024-01-02' },
      },
      star_observatory_result: {
        day: view.day,
        done: true,
        stars: [0, 4, 8],
        reward: { stone: 68, exp: 50 },
      },
    };
    const send = spyOn(helpers.API, 'post').mockResolvedValue({
      data: { success: true, data: response },
    });
    spies.push(send);
    act(() => {
      rendered = create(worldWithStars(shell));
    });
    const card = rendered.root.findByProps({ className: 'wd-observatory' });
    act(() => card.findByType('button').props.onClick());
    const cell = card.findByProps({ 'data-cell': 0 });
    const select = cell.props.onClick;
    act(() =>
      rendered.update(worldWithStars({ ...shell, now: shell.now + 1 })),
    );
    expect(cell.props.onClick).toBe(select);
    await act(async () => select());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(
      '/api/game/wendao/world/star-observatory',
    );
    expect(send.mock.calls[0][1]).toEqual({
      cell: 0,
      expected_day: view.day,
      request_id: expect.stringMatching(/^.{1,64}$/),
    });
    expect(shell.patchState).toHaveBeenCalledWith(response);
    expect(shell.syncTravelHero).toHaveBeenCalled();
    act(() => {
      rendered.update(
        worldWithStars({
          ...shell,
          heroState: { ...shell.heroState, hero: response.hero },
        }),
      );
    });
    expect(card.findAllByProps({ 'data-kind': 'unknown' })).toHaveLength(9);
    expect(
      card.findAllByProps({ className: 'wd-observatory-report' }),
    ).toHaveLength(0);
  });

  test.each(['换日', '卸载', '同日已有更多探测'])(
    '观星响应迟于%s，不能回写主角或旧星位',
    async (change) => {
      const shell = makeShellValue({ now: 1704153500 });
      shell.heroState.hero.star_observatory = starView;
      let finish;
      const send = spyOn(helpers.API, 'post').mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      spies.push(send);
      act(() => {
        rendered = create(worldWithStars(shell));
      });
      const card = rendered.root.findByProps({ className: 'wd-observatory' });
      act(() => card.findByType('button').props.onClick());
      let request;
      act(() => {
        request = card.findByProps({ 'data-cell': 0 }).props.onClick();
      });
      expect(send).toHaveBeenCalledTimes(1);
      if (change === '卸载') {
        act(() => rendered.unmount());
      } else {
        const current =
          change === '换日'
            ? { ...starView, day: '2024-01-02' }
            : {
                ...starView,
                hits: 2,
                attempts: [0, 4].map((cell) => ({
                  cell,
                  hit: true,
                  line_hint: 0,
                })),
              };
        act(() =>
          rendered.update(
            worldWithStars({
              ...shell,
              heroState: {
                ...shell.heroState,
                hero: { ...shell.heroState.hero, star_observatory: current },
              },
            }),
          ),
        );
      }
      shell.syncTravelHero.mockClear();
      await act(async () => {
        finish({
          data: {
            success: true,
            data: {
              hero: {
                ...shell.heroState.hero,
                star_observatory: {
                  ...starView,
                  hits: 1,
                  attempts: [{ cell: 0, hit: true, line_hint: 0 }],
                },
              },
            },
          },
        });
        await request;
      });
      expect(shell.patchState).not.toHaveBeenCalled();
      if (change === '同日已有更多探测') {
        expect(shell.syncTravelHero).toHaveBeenCalledWith({ summary: true });
      } else {
        expect(shell.syncTravelHero).not.toHaveBeenCalled();
      }
    },
  );

  test('古碑试译走历练接口，重放旧收据时只展示今天的残卷', async () => {
    const shell = makeShellValue({ now: 1704153599 });
    const view = {
      day: '2024-01-01',
      attempts: [],
      done: false,
      solved: false,
      solves: 0,
      milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
    };
    shell.heroState.hero.stele_cipher = view;
    const guess = [3, 2, 4, 0];
    const response = {
      replayed: true,
      hero: {
        ...shell.heroState.hero,
        stele_cipher: { ...view, day: '2024-01-02', solves: 1 },
      },
      stele_cipher_result: {
        day: view.day,
        done: true,
        solved: true,
        attempts: [{ guess, bulls: 4, cows: 0 }],
        answer: guess,
        reward: { bonus_pct: 70, gain: { stone: 68 }, essence: 9 },
      },
    };
    const send = spyOn(helpers.API, 'post').mockResolvedValue({
      data: { success: true, data: response },
    });
    spies.push(send);
    const world = (state) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={state}>
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    act(() => {
      rendered = create(
        world({ ...shell, heroState: { loading: true, loaded: false } }),
      );
    });
    act(() => {
      rendered.update(world({ ...shell, heroState: { loaded: true } }));
    });
    act(() => {
      rendered.update(world(shell));
    });
    const card = rendered.root.findByProps({ className: 'wd-stele' });
    const buttons = card.findAllByType('button');
    act(() => {
      for (const index of guess) buttons[index].props.onClick();
    });
    await act(async () => buttons[6].props.onClick());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
    expect(send.mock.calls[0][1]).toEqual({
      action: 'stele_cipher',
      expected_day: view.day,
      guess,
      request_id: expect.stringMatching(/^.{1,64}$/),
    });
    expect(shell.patchState).toHaveBeenCalledWith(response);
    expect(shell.syncTravelHero).toHaveBeenCalled();
    act(() => {
      rendered.update(
        world({
          ...shell,
          now: shell.now + 1,
          heroState: { ...shell.heroState, hero: response.hero },
        }),
      );
    });
    expect(card.findAllByType('li')).toHaveLength(0);
    expect(card.findAllByType('button')[6].props.disabled).toBe(true);
    expect(card.findAllByProps({ className: 'wd-stele-report' })).toHaveLength(
      0,
    );
  });

  test('古碑断网重发沿用原编号，校准后仍可原样提交', async () => {
    const shell = makeShellValue({ now: 1704067200, notify: mock() });
    const view = {
      day: '2024-01-01',
      attempts: [],
      done: false,
      solved: false,
      solves: 0,
      milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
    };
    shell.heroState.hero.stele_cipher = view;
    const guess = [0, 1, 2, 3];
    const response = {
      hero: {
        ...shell.heroState.hero,
        stele_cipher: { ...view, attempts: [{ guess, bulls: 2, cows: 2 }] },
      },
    };
    const send = spyOn(helpers.API, 'post')
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockResolvedValue({ data: { success: true, data: response } });
    spies.push(send);
    act(() => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <World />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    const card = rendered.root.findByProps({ className: 'wd-stele' });
    const buttons = card.findAllByType('button');
    act(() => {
      for (const index of guess) buttons[index].props.onClick();
    });
    await act(async () => {
      const submit = buttons[6].props.onClick;
      await Promise.all([submit(), submit()]);
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(shell.notify).toHaveBeenCalledWith('网络异常，请稍后重试', 'error');
    expect(shell.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(shell.patchState).not.toHaveBeenCalled();
    await act(async () => buttons[6].props.onClick());
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[1][1]).toEqual(send.mock.calls[0][1]);
    expect(send.mock.calls[2][1]).toEqual(send.mock.calls[0][1]);
    expect(shell.patchState).toHaveBeenCalledWith(response);
  });

  test('直达悬赏补齐换榜时间，按地域显示且主角游历和换日都会阻止接取', async () => {
    const tr = i18next.createInstance();
    await tr.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
    const day = '2026-12-29';
    const reset = Date.parse(day + 'T16:00:00Z') / 1000;
    const flag = mock(() => true);
    const quote = mock(() => 80);
    const daily = { day, reset_at: reset };
    const bounties = [
      { ...SAMPLE_BOOK.bounties[0], id: 'b1' },
      {
        ...SAMPLE_BOOK.bounties[1],
        id: 'b2',
        reward: Object.defineProperty({}, 'stone', { get: quote }),
      },
    ];
    const duelBook = Object.freeze({
      day,
      bounties,
      open: Object.defineProperty([true, true], 1, { get: flag }),
    });
    const syncSectState = mock();
    const shell = makeShellValue({
      focus: { part: 'world', view: 'bounties', region: 1, seq: 9 },
      syncSectState,
      worldState: { loaded: true, duelBook },
    });
    const page = (now, sect, travel) => (
      <I18nextProvider i18n={tr}>
        <WendaoContext.Provider
          value={{
            ...shell,
            now,
            sectState: { sect },
            heroState: { loaded: true, hero: { realm: 1, travel } },
          }}
        >
          <World />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(page(reset - 3601));
    });
    expect(syncSectState).toHaveBeenCalledTimes(1);
    const toggle = rendered.root.findByProps({
      'data-testid': 'contracts-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = rendered.root.findByProps({
      'data-testid': 'contracts-advisor-report',
    });
    const accept = rendered.root.findByProps({ className: 'dl-accept' });
    const sect = { daily };
    act(() => rendered.update(page(reset - 3601, sect, { region: 1 })));
    expect(accept.props.disabled).toBe(true);
    expect(nodeText(report)).not.toContain('接取优先级');
    act(() => rendered.update(page(reset - 3600, sect)));
    expect(nodeText(report)).toContain('距换榜最多一小时');
    expect(nodeText(report)).toContain('每波约 26.67 灵石');
    expect(
      report.findAllByProps({ className: 'wd-contract-card' }),
    ).toHaveLength(1);
    expect(accept.props.disabled).toBe(false);
    expect(syncSectState).toHaveBeenCalledTimes(1);
    act(() => rendered.update(page(reset, sect)));
    expect(accept.props.disabled).toBe(true);
    expect(nodeText(report)).toContain('榜单已过期');
    expect(quote).toHaveBeenCalledTimes(1);
    expect(flag).toHaveBeenCalledTimes(1);
  });

  test('世界悬赏榜三招共用历练收据与主角视图', async () => {
    const shell = makeShellValue({
      now: 1704067200,
      focus: { part: 'world', view: 'bounties', seq: 8 },
    });
    shell.heroState.hero.spar_bounty = {
      day: '2024-01-01',
      style: 'wind',
      omens: ['star', 'ember', 'jade'],
      claimed: false,
      wins: 0,
    };
    const answer = { hero: { ...shell.heroState.hero }, events: [] };
    const send = spyOn(helpers.API, 'post').mockResolvedValue({
      data: { success: true, data: answer },
    });
    spies.push(send);
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <World />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    const sheet = rendered.root.findByProps({
      'data-sheet-id': 'world-bounties',
    });
    const buttons = sheet
      .findByProps({ className: 'df-spar' })
      .findAllByType('button');
    act(() => {
      for (const i of [1, 5, 6]) buttons[i].props.onClick();
    });
    await act(async () => buttons[9].props.onClick());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
    expect(send.mock.calls[0][1]).toEqual({
      action: 'spar_bounty',
      moves: [1, 2, 0],
      expected_day: '2024-01-01',
      request_id: expect.stringMatching(/.+/),
    });
    expect(shell.patchState).toHaveBeenCalledWith(answer);
  });

  test('TravelNotice supports both { travel, meditation, onGoWorld } envelopes and legacy { active } props', async () => {
    const onGoWorld = mock(() => {});
    const shell = makeShellValue();

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <TravelNotice
              travel={{ active: { region: 1, token: 't1' } }}
              meditation={{ active: null }}
              onGoWorld={onGoWorld}
            />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });

    const btn = rendered.root.findByType('button');
    await act(async () => btn.props.onClick());
    expect(onGoWorld).toHaveBeenCalledWith('travel', 1);

    // 传入空信封时不应显示提示
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <TravelNotice
              travel={{ active: null }}
              meditation={{ active: null }}
            />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(rendered.toJSON()).toBeNull();

    // 传入打坐且未提供 onGoWorld 时自动通过 go() 跳到世界灵脉视图
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <TravelNotice
              active={null}
              meditation={{ region: 2, token: 'm1' }}
            />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    const medBtn = rendered.root.findByType('button');
    await act(async () => medBtn.props.onClick());
    expect(shell.go).toHaveBeenCalledWith({
      part: 'world',
      view: 'meditation',
      region: 2,
    });
  });

  test('ArmsPanel keeps the planner idle on one-second heartbeats and never calculates collapsed quotes', async () => {
    const tr = i18next.createInstance();
    await tr.init({
      lng: 'zh-CN',
      resources: { 'zh-CN': zhCN },
      fallbackLng: false,
    });
    let now = 1000;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const { hero, rules, sects, res, rare } = codexSnapshot;
    const readCost = mock(() => rules.refine.steps[0].cost);
    const steps = rules.refine.steps.slice();
    steps[0] = {
      ...steps[0],
      get cost() {
        return readCost();
      },
    };
    const info = {
      journey: { ...rules, refine: { ...rules.refine, steps } },
      sect: { path: { sects } },
    };
    const saved = { weapons: ['talisman', 'sword'], skill: 'quake' };
    function Heartbeat({ stone }) {
      const time = useWendaoNow();
      const state = {
        info,
        now: time,
        heroState: {
          hero: { ...hero, now: time, arms: { ...hero.arms } },
          res: { ...res, stone },
          rare: { ...rare },
        },
      };
      return (
        <WendaoContext.Provider value={state}>
          <time>{time}</time>
          <ArmsPanel book={{ arms: { ...hero.arms, loadout: { ...saved } } }} />
        </WendaoContext.Provider>
      );
    }
    const page = (stone) => (
      <I18nextProvider i18n={tr}>
        <WendaoClockContext.Provider value={clock}>
          <Heartbeat stone={stone} />
        </WendaoClockContext.Provider>
      </I18nextProvider>
    );
    const byId = (id) =>
      rendered.root.findByProps({ 'data-testid': 'talisman-codex-' + id });
    act(() => {
      rendered = create(page(0));
    });
    act(() => rendered.update(page(3000)));
    expect(readCost).not.toHaveBeenCalled();
    for (const expanded of [false, true]) {
      if (expanded) act(() => byId('toggle').props.onClick());
      const before = byId('panel').props;
      const seal = rendered.root.findByProps({ className: 'wd-seal-toggle' });
      const sealProps = seal.props;
      const reads = readCost.mock.calls.length;
      expect(reads > 0).toBe(expanded);
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(rendered.root.findByType('time').children).toEqual([String(now)]);
      expect(listeners.size).toBe(1);
      expect(byId('panel').props).toBe(before);
      expect(seal.props).toBe(sealProps);
      expect(readCost.mock.calls.length).toBe(reads);
    }
    act(() => byId('weapons').props.onClick());
    expect(byId('item-sword').props['aria-expanded']).toBe(false);
    act(() => byId('item-sword').props.onClick());
    expect(
      nodeText(rendered.root.findByProps({ className: 'wd-tc-detail' })),
    ).toContain('相比符箓');
    const whip = () =>
      rendered.root.findByProps({ 'data-testid': 'comprehend-arm_whip' });
    expect(whip().props.disabled).toBe(false);
    expect(nodeText(byId('item-staff'))).toContain('尚未解锁');
    const before = byId('panel').props;
    act(() => rendered.update(page(0)));
    expect(byId('panel').props).not.toBe(before);
    expect(whip().props.disabled).toBe(true);
    // The same weapon is still available for merit through Wanhua.
    expect(nodeText(byId('item-whip'))).toContain('材料齐备');
    act(() => byId('item-whip').props.onClick());
    const detail = nodeText(
      rendered.root.findByProps({ className: 'wd-tc-detail' }),
    );
    expect(detail).toContain('缺 600');
    expect(detail).toContain('贡献 300 / 260');
    expect(detail).not.toMatch(/wendao[.]|NaN|Infinity|[{][{]/);
    act(() => byId('toggle').props.onClick());
    const reads = readCost.mock.calls.length;
    act(() => rendered.update(page(2000)));
    expect(readCost.mock.calls.length).toBe(reads);
  });

  test('ArmsPanel 精简快照按需读盘，结印期间锁定保存，卸载后忽略迟到写响应', async () => {
    const shell = makeShellValue({ now: 1704067200 });
    const board = {
      day: '2024-01-01',
      initial_mask: 238,
      par: 3,
      done: false,
      solves: 0,
      milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
    };
    const read = spyOn(helpers.API, 'get').mockResolvedValue({
      data: { success: true, data: board },
    });
    const deferred = Promise.withResolvers();
    const write = spyOn(helpers.API, 'post').mockImplementation(
      () => deferred.promise,
    );
    spies.push(read, write);
    act(() => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <ArmsPanel book={SAMPLE_BOOK} compact />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(read).not.toHaveBeenCalled();
    const findButton = (label) =>
      rendered.root
        .findAllByType('button')
        .find((b) => nodeText(b).includes(label));
    act(() => findButton('长枪').props.onClick());
    const save = findButton('保存配置');
    expect(save.props.disabled).toBe(false);
    const toggle = rendered.root.findByProps({ className: 'wd-seal-toggle' });
    await act(async () => toggle.props.onClick());
    expect(read.mock.calls[0][0]).toBe('/api/game/wendao/talisman-seal');
    expect(read.mock.calls[0][1].signal.aborted).toBe(false);
    act(() => rendered.root.findByProps({ 'data-cell': 4 }).props.onClick());
    const submit = () =>
      rendered.root
        .findAllByType('button')
        .find((b) => b.props.className === 'wd-seal-submit')
        .props.onClick();
    act(() => submit());
    let pending;
    act(() => {
      pending = submit();
      save.props.onClick();
    });
    expect(save.props.disabled).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0]).toBe(
      '/api/game/wendao/talisman-seal/settle',
    );
    expect(write.mock.calls[0][1]).toEqual({
      expected_day: board.day,
      moves: [4],
      request_id: expect.any(String),
    });
    act(() => rendered.unmount());
    deferred.resolve({
      data: {
        success: true,
        data: {
          talisman_seal_result: {
            ...board,
            done: true,
            grade: 'plain',
            moves: [4],
            reference_moves: [0, 4, 8],
            reward: { stone: 20, herb: 10, essence: 2 },
          },
        },
      },
    });
    await pending;
    expect(shell.patchState).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
  });

  test('ArmsPanel supports self-contained { book, onUpdated, compact, onClose } contract and weapon slot ordering', async () => {
    const postSpy = spyOn(helpers.API, 'post').mockResolvedValue({
      data: { success: true, data: { book: SAMPLE_BOOK } },
    });
    spies.push(postSpy);
    const shell = makeShellValue();
    const onUpdated = mock(() => {});
    const onClose = mock(() => {});

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <ArmsPanel
              book={SAMPLE_BOOK}
              compact
              onUpdated={onUpdated}
              onClose={onClose}
            />
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });

    // 选择第 3 把法宝「长枪」应替换掉第 2 槽，使槽位变为 ['sword', 'spear']
    const spearBtn = rendered.root
      .findAllByType('button')
      .find((b) => nodeText(b).includes('长枪'));
    expect(spearBtn).toBeDefined();
    await act(async () => spearBtn.props.onClick());

    const saveBtn = rendered.root
      .findAllByType('button')
      .find((b) => nodeText(b) === '保存配置');
    expect(saveBtn.props.disabled).toBe(false);

    await act(async () => {
      await saveBtn.props.onClick();
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toBe('/api/game/wendao/duel/arms');
    expect(postSpy.mock.calls[0][1]).toEqual({
      weapons: ['sword', 'spear'],
      skill: 'quake',
    });
    expect(shell.patchState).toHaveBeenCalledTimes(1);
    expect(shell.refreshAgenda).toHaveBeenCalledTimes(1);
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['原配置', null, true],
    ['悬赏榜', 'bounties', true],
    ['重开配置', 'arms', true],
    ['切页返回再开配置', 'return', true],
    ['原配置失败', null, false],
    ['重开配置后旧请求失败', 'arms', false],
  ])('世界斗法配置保存的结果只影响原抽屉 · %s', async (_, next, success) => {
    const request = Promise.withResolvers();
    spies.push(spyOn(helpers.API, 'post').mockReturnValue(request.promise));
    const shell = makeShellValue();
    const page = (isActive) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={shell}>
          <WendaoPanelContext.Provider value={{ panelKey: 'world', isActive }}>
            <World />
          </WendaoPanelContext.Provider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    await act(async () => {
      rendered = create(page(true));
    });
    const click = (id) =>
      act(async () =>
        rendered.root.findByProps({ 'data-testid': id }).props.onClick(),
      );
    await click('world-action-arms');
    const panel = rendered.root.findByProps({ 'data-sheet-id': 'world-arms' });
    const buttons = panel.findAllByType('button');
    await act(async () =>
      buttons.find((b) => nodeText(b).includes('长枪')).props.onClick(),
    );
    let saving;
    act(() => {
      saving = buttons.find((b) => nodeText(b) === '保存配置').props.onClick();
    });
    if (next === 'return') {
      await act(async () => rendered.update(page(false)));
      await act(async () => rendered.update(page(true)));
      await click('world-action-arms');
    } else if (next) {
      await click('wendao-sheet-close');
      await click(`world-action-${next}`);
    }
    const loadout = { weapons: ['sword', 'spear'], skill: 'quake' };
    const book = { ...SAMPLE_BOOK, arms: { ...SAMPLE_BOOK.arms, loadout } };
    await act(async () => {
      request.resolve({
        data: success
          ? { success, data: { book } }
          : { success, message: '保存失败' },
      });
      await saving;
    });
    if (success) expect(shell.patchState).toHaveBeenCalledWith({ book });
    else expect(shell.patchState).not.toHaveBeenCalled();
    const sheets = rendered.root.findAllByProps({
      'data-testid': 'wendao-sheet',
    });
    const expected = next === 'bounties' ? 'world-bounties' : 'world-arms';
    expect(sheets.map((s) => s.props['data-sheet-id'])).toEqual(
      !next && success ? [] : [expected],
    );
    if (!success) {
      expect(nodeText(sheets[0]).includes('保存失败')).toBe(!next);
    }
  });

  test('TravelPanel advances progress using shared store now without standalone intervals and caps at cap_seconds', async () => {
    const intervalSpy = spyOn(globalThis, 'setInterval');
    spies.push(intervalSpy);
    const activeTravel = {
      ...SAMPLE_TRAVEL,
      active: {
        token: 'tr-2',
        region: 0,
        started: 1000,
        elapsed: 60,
        cap_seconds: 3600,
        exp: 50,
        res: { stone: 10, herb: 5, ore: 2 },
        rate: SAMPLE_TRAVEL.rates[0],
      },
    };
    const shell = makeShellValue({ now: 2800 });
    let atlasReads = 0;
    const atlas = {
      get regions() {
        atlasReads++;
        return [{ region: 0, found: 1 }];
      },
    };

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <SectTextProvider>
              <TravelPanel
                travel={activeTravel}
                atlas={atlas}
                region={0}
                now={2800}
                compact
                onStart={() => {}}
                onFinish={() => {}}
              />
            </SectTextProvider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });

    expect(intervalSpy).not.toHaveBeenCalled();
    const bar = rendered.root.findByProps({ role: 'progressbar' });
    expect(bar.props['aria-valuenow']).toBe(1800);

    // 超过 cap_seconds 时严格封顶在 3600
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <SectTextProvider>
              <TravelPanel
                travel={activeTravel}
                atlas={atlas}
                region={0}
                now={99999}
                compact
                onStart={() => {}}
                onFinish={() => {}}
              />
            </SectTextProvider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
    ).toBe(3600);
    expect(atlasReads).toBe(1);
    expect(nodeText(rendered.root)).not.toContain('收益已达 12 小时上限');
  });

  test('compact active travel keeps a bounded clock and never substitutes another region’s rate', () => {
    const shell = makeShellValue();
    const renderPanel = (travel, time) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={shell}>
          <SectTextProvider>
            <TravelPanel travel={travel} region={1} now={time} compact />
          </SectTextProvider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
    const active = {
      region: 0,
      started: 1000,
      exp: Infinity,
      res: { stone: -1, herb: NaN, ore: Infinity },
      elapsed: NaN,
    };
    act(() => {
      rendered = create(renderPanel({ ...SAMPLE_TRAVEL, active }, 2800));
    });
    const root = rendered.root;
    const bar = root.findByProps({ role: 'progressbar' });
    expect(bar.props['aria-valuemax']).toBe(43200);
    expect(bar.props['aria-valuenow']).toBe(1800);
    expect(nodeText(root)).not.toMatch(/NaN|Infinity|∞|\+-1|每小时：修为/);
    const toggle = root.findByProps({ 'data-testid': 'travel-advisor-toggle' });
    act(() => toggle.props.onClick());
    const report = root.findByProps({ 'data-testid': 'travel-advisor-report' });
    const initial = report.props;
    expect(nodeText(report)).toContain('180');
    act(() => {
      rendered.update(
        renderPanel(
          {
            ...SAMPLE_TRAVEL,
            active: {
              ...active,
              cap_seconds: Infinity,
              rate: { exp: 122.625, res: { stone: -1, ore: NaN } },
            },
          },
          2801,
        ),
      );
    });
    expect(bar.props['aria-valuemax']).toBe(43200);
    expect(bar.props['aria-valuenow']).toBe(1801);
    expect(nodeText(root)).toContain('每小时：修为 122.625 · 灵石 —');
    expect(nodeText(root)).not.toMatch(/NaN|Infinity|∞|undefined/);
    expect(report.props).toBe(initial);
  });

  test('DuelRun runs inside PhoneOverlay with combatLock and uses phone-contained useWendaoConfirm on forfeit', async () => {
    const setup = trialSetup('warrior');
    const postSpy = spyOn(helpers.API, 'post').mockImplementation((url) => {
      if (url.endsWith('/giveup')) {
        return Promise.resolve({
          data: { success: true, data: { book: SAMPLE_BOOK } },
        });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    });
    spies.push(postSpy);

    const shell = makeShellValue();
    const onDone = mock(() => {});

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider getContainer={() => null}>
            <WendaoContext.Provider value={shell}>
              <SectTextProvider>
                <DuelRun
                  active={{ seed: 42, setup, token: 'tok-overlay' }}
                  kind='bounty'
                  id='b-0'
                  title='青岚山 · 清剿'
                  onDone={onDone}
                />
              </SectTextProvider>
            </WendaoContext.Provider>
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });

    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-immersive-overlay' }),
    ).toBeDefined();
    expect(shell.setCombatLock).toHaveBeenCalledWith(true);

    // 触发战斗放弃，弹出手机壳内确认框而非外部 Modal
    const retreatButtons = rendered.root.findAllByProps({
      'data-testid': 'doufa-retreat-btn',
    });
    if (retreatButtons.length > 0) {
      await act(async () => retreatButtons[0].props.onClick());
    } else {
      const fightNode = rendered.root.find(
        (n) => typeof n.props?.onExit === 'function',
      );
      await act(async () => fightNode.props.onExit());
    }

    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toBeDefined();
    const confirmOk = rendered.root.findByProps({
      'data-testid': 'wendao-confirm-ok',
    });
    await act(async () => {
      await confirmOk.props.onClick();
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toBe('/api/game/wendao/duel/giveup');
    expect(postSpy.mock.calls[0][1]).toEqual(
      expect.objectContaining({ battle_token: 'tok-overlay' }),
    );
    expect(shell.patchState).toHaveBeenCalledTimes(1);
    expect(shell.refreshAgenda).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('DuelRun 核对时忽略迟到的放弃确认和重复结算，失败仍可原样重试', async () => {
    const check = Promise.withResolvers();
    const post = spyOn(helpers.API, 'post')
      .mockReturnValueOnce(check.promise)
      .mockResolvedValue({ data: { success: true, data: {} } });
    spies.push(post);
    const room = { seed: 11, setup: trialSetup('warrior'), token: true };
    const onDone = mock(() => {});
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider>
            <WendaoContext.Provider value={makeShellValue()}>
              <SectTextProvider>
                <DuelRun active={room} onDone={onDone} />
              </SectTextProvider>
            </WendaoContext.Provider>
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });
    const { onExit, onEnd } = rendered.root.find(
      (node) => typeof node.props.onExit === 'function',
    ).props;
    act(() => onExit());
    act(() => {
      onEnd({ inputs: [0] });
      onEnd({ inputs: [0] });
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/api/game/wendao/duel/clear',
    ]);
    await act(async () => {
      check.resolve({ data: { success: false, message: '核对失败' } });
    });
    const retry = rendered.root
      .findAllByType('button')
      .find((b) => nodeText(b) === '重新提交');
    await act(async () => retry.props.onClick());
    expect(post).toHaveBeenCalledTimes(2);
    expect(
      post.mock.calls[1][1].request_id === post.mock.calls[0][1].request_id,
    ).toBe(true);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  test('Fight renders portrait top HUD, single non-overlapping boss bar, desktop touch-pad toggle, and phone-scoped pause without fullscreen escape', async () => {
    const setup = trialSetup('warrior');
    const shell = makeShellValue();

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <Fight
              seed={7}
              setup={setup}
              title='试剑台'
              phoneMode
              onFinish={() => {}}
              onRetreat={() => {}}
              retreatLabel='退走'
            />
          </WendaoContext.Provider>
        </I18nextProvider>,
        {
          createNodeMock: (el) => {
            if (el.type === 'canvas') return makeFakeCanvas(390, 480);
            if (el.type === 'div') {
              return {
                getBoundingClientRect: () => ({
                  left: 0,
                  top: 0,
                  width: 390,
                  height: 480,
                }),
              };
            }
            return null;
          },
        },
      );
    });

    // 手机壳内不显示浏览器全屏按钮
    expect(rendered.root.findAllByProps({ 'aria-label': '全屏' })).toHaveLength(
      0,
    );

    // 桌面细指针默认隐藏触控板，点击手柄切换按钮即可呼出停靠式触控面板
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'doufa-touch-deck' }),
    ).toHaveLength(0);
    const toggleBtn = rendered.root.findByProps({
      'data-testid': 'doufa-touchpad-toggle',
    });
    await act(async () => toggleBtn.props.onClick());
    expect(
      rendered.root.findByProps({ 'data-testid': 'doufa-touch-deck' }),
    ).toBeDefined();
    expect(
      rendered.root.findByProps({ 'data-testid': 'doufa-joystick' }),
    ).toBeDefined();

    // 暂停遮罩渲染在手机战斗壳内
    const pauseBtn = rendered.root.findByProps({
      'data-testid': 'doufa-pause-btn',
    });
    await act(async () => pauseBtn.props.onClick());
    expect(
      rendered.root.findByProps({ 'data-testid': 'doufa-pause-overlay' }),
    ).toBeDefined();
  });

  test('Fight flushes the final dummy HUD on a long frame and finishes once', () => {
    const onFinish = mock(() => {});
    const game = mountFight({
      setup: {
        ...trialSetup('warrior'),
        room: 'altar',
        waves: [[{ foe: 'training_dummy', n: 1 }]],
        beast: { kind: 'baihu', power: 80, stage: 1 },
      },
      durationTicks: 1800,
      onFinish,
    });
    // The last beast hit lands after frame 120. Frame 123 crosses 30s.
    const start = performance.now();
    act(() => {
      for (let i = 1; i <= 123; i++) game.frame(start + i * 244);
    });
    const metrics = game.byId('dps-hud').findAllByType('strong').map(nodeText);
    expect(metrics[0]).toBe(i18n.t('剩余 {{sec}}s', { sec: '0.0' }));
    act(() => {
      game.frame(start + 31000);
      game.byId('dummy-stop').props.onClick();
    });
    game.advance(349);
    expect(onFinish).not.toHaveBeenCalled();
    game.advance(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
    const [result] = onFinish.mock.calls[0];
    expect(result).toMatchObject({
      tick: 1800,
      timedOut: true,
      stoppedEarly: false,
    });
    expect(result.dealt).toBeGreaterThan(0);
    expect(metrics.slice(1)).toEqual([
      String(result.dealt),
      (result.dealt / 30).toFixed(1),
      i18n.t('{{n}} 连击', { n: result.combo }),
      String(result.hits),
      String(result.maxHit),
    ]);
  });

  test.each([
    ['onFinish', 'onRetreat'],
    ['onEnd', 'onExit'],
  ])(
    'Fight 终局后拦截撤退、暂停和旧退出回调，900ms 只触发一次 %s',
    (end, exit) => {
      const onEnd = mock(() => {});
      const onExit = mock(() => {});
      const game = mountFight({ [end]: onEnd, [exit]: onExit });
      act(() => game.byId('pause-btn').props.onClick());
      const [resume, leave] = game
        .byId('pause-overlay')
        .findAllByType('button');
      const lateExit = leave.props.onClick;
      act(() => resume.props.onClick());
      game.finish();
      const hp = rendered.root.findByProps({ className: 'df-vital-bar is-hp' });
      expect(nodeText(hp)).toMatch(/\b0\//);
      game.advance(899);
      act(() => game.byId('retreat-btn').props.onClick());
      expect(
        rendered.root.findAllByProps({ 'data-testid': 'doufa-pause-overlay' }),
      ).toHaveLength(0);
      for (const code of ['Escape', 'KeyP']) {
        act(() => {
          window.dispatchEvent(Object.assign(new Event('keydown'), { code }));
        });
        expect(
          rendered.root.findAllByProps({
            'data-testid': 'doufa-pause-overlay',
          }),
        ).toHaveLength(0);
      }
      act(() => game.byId('pause-btn').props.onClick());
      act(() => lateExit());
      expect(
        rendered.root.findAllByProps({ 'data-testid': 'doufa-pause-overlay' }),
      ).toHaveLength(0);
      expect(onExit).not.toHaveBeenCalled();
      expect(onEnd).not.toHaveBeenCalled();
      game.advance(1);
      expect(onEnd).toHaveBeenCalledTimes(1);
    },
  );

  test('Fight 换局清除暂停和摇杆占用，旧指针不影响新指针', () => {
    const game = mountFight({});
    act(() => game.byId('touchpad-toggle').props.onClick());
    const stick = () => game.byId('joystick').props;
    act(() => stick().onPointerDown(pointer(1, 15)));
    game.changeSeed(22);
    act(() => stick().onPointerDown(pointer(2, 45)));
    act(() => {
      stick().onPointerMove(pointer(1, 90));
      stick().onPointerUp(pointer(1, 90));
      stick().onPointerCancel(pointer(3, 90));
    });
    expect(
      rendered.root.findByProps({ className: 'df-stick' }).props.style.left,
    ).toBe(45);
    expect(
      rendered.root.findByProps({ className: 'df-knob' }).props.style.transform,
    ).toBe('translate(0px, 0px)');
    act(() => game.byId('pause-btn').props.onClick());
    game.changeSeed(33);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'doufa-pause-overlay' }),
    ).toHaveLength(0);
    game.finish();
  });

  test('Fight 隐藏触控面板直接取消移动和攻击，重开后可接管摇杆', () => {
    const onEnd = mock(() => {});
    const game = mountFight({ onEnd });
    const toggle = () =>
      act(() => game.byId('touchpad-toggle').props.onClick());
    toggle();
    const stick = game.byId('joystick').props;
    act(() => {
      stick.onPointerDown(pointer(1, 15));
      stick.onPointerMove(pointer(1, 55));
      rendered.root
        .findByProps({ className: 'df-btn df-btn-attack' })
        .props.onPointerDown(pointer(2, 20));
    });
    toggle();
    toggle();
    act(() => game.byId('joystick').props.onPointerDown(pointer(3, 45)));
    expect(
      rendered.root.findByProps({ className: 'df-stick' }).props.style.left,
    ).toBe(45);
    game.finish();
    game.advance(900);
    expect(onEnd.mock.calls[0][0].inputs[0]).toBe(0);
  });

  test('Fight 换局和卸载均取消尚未触发的结算', () => {
    const onFinish = mock(() => {});
    const game = mountFight({ onFinish });
    game.finish();
    game.changeSeed(22);
    game.advance(900);
    expect(onFinish).not.toHaveBeenCalled();
    game.finish();
    act(() => rendered.unmount());
    game.advance(900);
    expect(onFinish).not.toHaveBeenCalled();
  });

  test('Fight adapts to desktop viewports by enabling fullscreen button when phoneMode is not forced', async () => {
    const setup = trialSetup('warrior');
    const shell = makeShellValue();

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <Fight
              seed={9}
              setup={setup}
              title='试剑台'
              onFinish={() => {}}
              onRetreat={() => {}}
              retreatLabel='退走'
            />
          </WendaoContext.Provider>
        </I18nextProvider>,
        {
          createNodeMock: (el) => {
            if (el.type === 'canvas') return makeFakeCanvas(1120, 640);
            if (el.type === 'div') {
              return {
                getBoundingClientRect: () => ({
                  left: 0,
                  top: 0,
                  width: 1120,
                  height: 640,
                }),
              };
            }
            return null;
          },
        },
      );
    });

    expect(rendered.root.findAllByProps({ 'aria-label': '全屏' })).toHaveLength(
      1,
    );
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'doufa-touch-deck' }),
    ).toHaveLength(0);
  });

  test('createRenderer portrait camera-follow clamps tightly with dockedControls and suppresses duplicate bottom canvas boss bar when externalHud is enabled', () => {
    const canvas = makeFakeCanvas(390, 480);
    const fight = createFight(11, {
      ...trialSetup('warrior'),
      waves: [[{ foe: 'goblin_chief', n: 1 }]],
    });
    // 立即推入一只首领进场测试单一血条抑制
    fight.foes.push({
      id: 99,
      kind: 'goblin_chief',
      x: 700 * 100,
      y: 272 * 100,
      hp: 300,
      maxHp: 300,
      phase: 0,
      state: 0,
      vx: 0,
      vy: 0,
      face: 0,
      hurt: 0,
      slow: 0,
      cool: 0,
    });
    const renderer = createRenderer(canvas, {
      reduced: true,
      portrait: true,
      dockedControls: true,
      externalHud: true,
      labels: {
        hp: (hp, max) => `HP ${hp}/${max}`,
        mp: (n) => `MP ${n}`,
        wave: (n, total) => `${n}/${total}`,
        foe: (k) => k,
      },
    });
    renderer.resize(390, 480);
    renderer.draw(fight, []);

    expect(renderer.view.follow).toBe(true);
    expect(renderer.view.zoom).toBeGreaterThanOrEqual(0.68);
    expect(renderer.view.camX).toBeGreaterThanOrEqual(0);
    // externalHud=true 时画布不再绘制重复的底部首领血条文字
    expect(
      canvas.ctx.fillTexts.some((entry) => entry.txt.includes('goblin_chief')),
    ).toBe(false);
  });

  test('ClassPicker supports optional classes subset and disabled prop', async () => {
    const onChange = mock(() => {});
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <ClassPicker
            value='warrior'
            classes={['warrior', 'mage']}
            disabled
            onChange={onChange}
          />
        </I18nextProvider>,
      );
    });
    const radios = rendered.root.findAllByProps({ role: 'radio' });
    expect(radios).toHaveLength(2);
    expect(radios[0].props.disabled).toBe(true);
  });

  test('World renders TideBanner with active Celestial Tide buff, reward previews, and claims daily world encounter', async () => {
    const sampleTide = {
      day: '2026-12-25',
      tide: {
        key: 'star_surge',
        index: 0,
        effect_key: 'cultivate',
        bonus_pct: 15,
      },
      encounter: {
        key: 'stargaze_terrace',
        tide: 'star_surge',
        choices: [
          { option: 'a', key: 'absorb', exp: 160, essence: 16 },
          { option: 'b', key: 'inscribe', reward: { stone: 125, rep: 4 } },
        ],
      },
      done: false,
      count: 2,
    };

    const postSpy = spyOn(helpers.API, 'post').mockResolvedValue({
      data: {
        success: true,
        data: {
          hero: {
            class: 'warrior',
            realm: 1,
            layer: 1,
            tide: { ...sampleTide, done: true, count: 3 },
          },
          res: { stone: 325, herb: 100, ore: 20, rep: 14 },
          events: [{ k: 'tide_encounter', s: 'star_surge' }],
        },
      },
    });
    spies.push(postSpy);

    const shell = makeShellValue({
      heroState: {
        hero: { class: 'warrior', realm: 1, layer: 1, tide: sampleTide },
        res: { stone: 200, herb: 100, ore: 20, rep: 10 },
        loaded: true,
        loading: false,
        error: '',
      },
    });

    const page = (state) => (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={state}>
          <WendaoPanelContext.Provider
            value={{ panelKey: 'world', isActive: true }}
          >
            <World />
          </WendaoPanelContext.Provider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );

    // 保活同一页，经历首次加载和跨日换签，提交时必须使用当前奇遇。
    act(() => {
      rendered = create(page({ ...shell, heroState: { loading: true } }));
    });
    expect(
      rendered.root.findByProps({ className: 'wd-part-loading' }),
    ).toBeDefined();
    const previousTide = {
      day: '2026-12-24',
      tide: { key: 'alchemy_flame' },
      encounter: { key: 'wandering_alchemist', choices: [] },
    };
    act(() => {
      rendered.update(
        page({
          ...shell,
          heroState: {
            ...shell.heroState,
            hero: { ...shell.heroState.hero, tide: previousTide },
          },
        }),
      );
    });
    expect(nodeText(rendered.root)).toContain('游方丹师换火');
    act(() => rendered.update(page(shell)));

    const banner = rendered.root.findByProps({
      'data-testid': 'world-tide-banner',
    });
    expect(nodeText(banner)).toContain('星辉灵潮');
    expect(nodeText(banner)).toContain('闭关与灵脉打坐修为 +15%');
    expect(nodeText(banner)).toContain('观星台悟道');
    expect(nodeText(banner)).toContain('修为 +160');
    expect(nodeText(banner)).toContain('器魂 +16');
    expect(nodeText(banner)).toContain('灵石 +125');

    const pickA = rendered.root.findByProps({
      'data-testid': 'world-tide-pick-a',
    });
    await act(async () => {
      await pickA.props.onClick();
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
    expect(postSpy.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        action: 'resolve_tide_encounter',
        option: 'a',
        day: sampleTide.day,
        encounter_key: sampleTide.encounter.key,
      }),
    );
    expect(shell.patchState).toHaveBeenCalledTimes(1);
    expect(shell.refreshAgenda).toHaveBeenCalledTimes(1);

    // 更新为已结缘状态后展示完成提示并隐藏抉择按钮
    const resolvedShell = makeShellValue({
      heroState: {
        hero: {
          class: 'warrior',
          realm: 1,
          layer: 1,
          tide: { ...sampleTide, done: true, count: 3 },
        },
        res: { stone: 325, herb: 100, ore: 20, rep: 14 },
        loaded: true,
        loading: false,
        error: '',
      },
    });

    act(() => rendered.update(page(resolvedShell)));

    expect(
      rendered.root.findByProps({ 'data-testid': 'world-tide-resolved' }),
    ).toBeDefined();
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'world-tide-pick-a' }),
    ).toHaveLength(0);
  });

  test('World renders regional mystery cards for Chixia, Beiming & Wanyao and preserves return origin on jump', async () => {
    const regionalJourneyNodes = [
      { id: 'c2_arrive', chapter: 1, kind: 'story', requires: [], exp: 0, first: {}, repeat: {} },
      { id: 'c2_boss', chapter: 1, kind: 'boss', requires: ['c2_arrive'], exp: 250, first: {}, repeat: {} },
      { id: 'cx_ruin', chapter: 1, kind: 'story', side: 'chixia_furnace', requires: ['c2_arrive'], options: [{ key: 'rekindle', reward: {} }, { key: 'quench', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'cx_ember', chapter: 1, kind: 'story', side: 'chixia_furnace', requires: ['cx_ruin'], options: [{ key: 'amber_flame', reward: {} }, { key: 'crimson_forge', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'cx_legacy', chapter: 1, kind: 'story', side: 'chixia_furnace', requires: ['cx_ember', 'c2_boss'], exp: 0, first: { stone: 60, herb: 40 }, repeat: {} },
      { id: 'c3_arrive', chapter: 2, kind: 'story', requires: [], exp: 0, first: {}, repeat: {} },
      { id: 'c3_drake', chapter: 2, kind: 'boss', requires: ['c3_arrive'], exp: 250, first: {}, repeat: {} },
      { id: 'bm_stele', chapter: 2, kind: 'story', side: 'beiming_blade', requires: ['c3_arrive'], options: [{ key: 'listen', reward: {} }, { key: 'draw', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'bm_echo', chapter: 2, kind: 'story', side: 'beiming_blade', requires: ['bm_stele'], options: [{ key: 'still_frost', reward: {} }, { key: 'shatter_ice', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'bm_oath', chapter: 2, kind: 'story', side: 'beiming_blade', requires: ['bm_echo', 'c3_drake'], exp: 0, first: { stone: 100, ore: 50 }, repeat: {} },
      { id: 'c4_arrive', chapter: 3, kind: 'story', requires: [], exp: 0, first: {}, repeat: {} },
      { id: 'c4_boss', chapter: 3, kind: 'boss', requires: ['c4_arrive'], exp: 250, first: {}, repeat: {} },
      { id: 'wy_shrine', chapter: 3, kind: 'story', side: 'wanyao_bell', requires: ['c4_arrive'], options: [{ key: 'ring', reward: {} }, { key: 'offer', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'wy_mist', chapter: 3, kind: 'story', side: 'wanyao_bell', requires: ['wy_shrine'], options: [{ key: 'follow_chime', reward: {} }, { key: 'follow_scent', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'wy_pact', chapter: 3, kind: 'story', side: 'wanyao_bell', requires: ['wy_mist', 'c4_boss'], exp: 0, first: { stone: 150, herb: 60 }, repeat: {} },
    ];

    const shell = makeShellValue({
      info: {
        world: {
          contract_tries: 2,
          regions: [{ sect: 'qinglan' }, { sect: 'chixia' }, {}, {}, {}],
        },
        journey: { chapters: 5, nodes: regionalJourneyNodes },
      },
      focus: { part: 'world', region: 1, seq: 11 },
      heroState: {
        hero: {
          class: 'warrior',
          realm: 3,
          layer: 1,
          nodes: {
            c2_arrive: { clears: 1 },
            cx_ruin: { clears: 1, pick: 'rekindle' },
            c3_arrive: { clears: 1 },
            c3_drake: { clears: 1 },
            bm_stele: { clears: 1, pick: 'draw' },
            bm_echo: { clears: 1, pick: 'shatter_ice' },
            bm_oath: { clears: 1 },
          },
          open: ['cx_ember', 'c4_arrive'],
        },
        loaded: true,
        loading: false,
        error: '',
      },
      worldState: {
        travel: SAMPLE_TRAVEL,
        meditation: SAMPLE_MEDITATION,
        riftActive: false,
        duelBook: { ...SAMPLE_BOOK, open: [true, true, true, true, false] },
        standing: { identity: 'loose', realm: 3 },
        loaded: true,
        loading: false,
        error: '',
      },
    });

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={shell}>
            <WendaoPanelContext.Provider
              value={{ panelKey: 'world', isActive: true }}
            >
              <World />
            </WendaoPanelContext.Provider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });

    // 赤霞原显示「残炉寻火」1/3 并携带返回来源跳转至火髓试炼
    const cxCard = rendered.root.findByProps({
      'data-testid': 'world-regional-rumor-chixia_furnace',
    });
    expect(nodeText(cxCard)).toContain('残炉寻火');
    expect(nodeText(cxCard)).toContain('1 / 3');
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'world-regional-enter-chixia_furnace' })
        .props.onClick();
    });
    expect(shell.go).toHaveBeenCalledWith({
      part: 'journey',
      tab: 'map',
      chapter: 1,
      node: 'cx_ember',
      layer: 'chixia_furnace',
      from: { part: 'world', region: 1 },
    });

    // 切换至北冥寒渊显示「冰碑听剑」3/3 与「破冰剑啸」徽记
    const pills = rendered.root
      .findByProps({ 'data-testid': 'world-region-pills' })
      .findAllByType('button');
    await act(async () => pills[2].props.onClick());
    const bmCard = rendered.root.findByProps({
      'data-testid': 'world-regional-rumor-beiming_blade',
    });
    expect(nodeText(bmCard)).toContain('冰碑听剑');
    expect(nodeText(bmCard)).toContain('3 / 3');
    expect(nodeText(bmCard)).toContain('破冰剑啸');

    // 切换至万妖林显示「青狐问铃」0/3 未解锁前置提示
    await act(async () => pills[3].props.onClick());
    const wyCard = rendered.root.findByProps({
      'data-testid': 'world-regional-rumor-wanyao_bell',
    });
    expect(nodeText(wyCard)).toContain('青狐问铃');
    expect(nodeText(wyCard)).toContain('0 / 3');
    expect(nodeText(wyCard)).toContain('先到万妖林口');
  });

  test('MapPanel filters new regional quests from main chapters and auto-switches to 3-node submap layer', async () => {
    const nodes = [
      { id: 'c2_arrive', chapter: 1, kind: 'story', requires: [], exp: 0, first: {}, repeat: {} },
      { id: 'c2_boss', chapter: 1, kind: 'boss', requires: ['c2_arrive'], enemies: ['flame_lord'], scale: [98, 90], exp: 250, first: {}, repeat: {} },
      { id: 'cx_ruin', chapter: 1, kind: 'story', side: 'chixia_furnace', requires: ['c2_arrive'], options: [{ key: 'rekindle', reward: {} }, { key: 'quench', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'cx_ember', chapter: 1, kind: 'story', side: 'chixia_furnace', requires: ['cx_ruin'], options: [{ key: 'amber_flame', reward: {} }, { key: 'crimson_forge', reward: {} }], exp: 0, first: {}, repeat: {} },
      { id: 'cx_legacy', chapter: 1, kind: 'story', side: 'chixia_furnace', requires: ['cx_ember', 'c2_boss'], exp: 0, first: { stone: 60, herb: 40 }, repeat: {} },
    ];
    const info = { chapters: 5, companion_max: 2, nodes };
    const hero = {
      identity: 'loose',
      class: 'warrior',
      realm: 1,
      layer: 1,
      nodes: { c2_arrive: { clears: 1 }, cx_ruin: { clears: 1, pick: 'rekindle' } },
      open: ['c2_boss', 'cx_ember'],
      ready: {},
      repeats_left: 10,
      companions: [],
    };
    const onReturnOrigin = mock(() => {});

    const renderMap = (extra = {}) => (
      <I18nextProvider i18n={i18n}>
        <WendaoConfirmProvider>
          <DungeonTextProvider>
            <SectTextProvider>
              <MapPanel
                info={info}
                hero={hero}
                now={1000}
                busy={false}
                selected={null}
                nodeSheetOpen={false}
                onSelect={() => {}}
                onCloseNode={() => {}}
                onVisit={() => Promise.resolve(null)}
                onFight={() => {}}
                onStory={() => {}}
                {...extra}
              />
            </SectTextProvider>
          </DungeonTextProvider>
        </WendaoConfirmProvider>
      </I18nextProvider>
    );

    // 主图过滤 cx_* 节点，第二章主线分母只计主线(1/2)
    await act(async () => {
      rendered = create(renderMap({}));
    });
    expect(
      rendered.root.findAllByProps({ 'data-node-id': 'cx_ruin' }),
    ).toHaveLength(0);
    expect(nodeText(rendered.root)).toContain('赤霞原 · 1/2');

    // focus.node=cx_ember 自动切入「残炉寻火」三节点子图层并支持原路返回世界
    await act(async () => {
      rendered.update(
        renderMap({
          selected: 'cx_ember',
          focus: { part: 'journey', node: 'cx_ember', seq: 21 },
          returnOrigin: { part: 'world', region: 1 },
          onReturnOrigin,
        }),
      );
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'regional-submap-canvas-chixia_furnace',
      }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'regional-landmark-cx_ember' }),
    ).toHaveLength(1);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'regional-return-world' })
        .props.onClick();
    });
    expect(onReturnOrigin).toHaveBeenCalledWith({ part: 'world', region: 1 });
  });

  test('StoryDialog regional_branch puzzle shows clue, rejects wrong branch, submits matching branch, and guards missing pick', async () => {
    globalThis.window.matchMedia = () => ({ matches: true });
    const onDone = mock(() => Promise.resolve(true));
    const onClose = mock(() => {});
    const lines = [{ who: 'narrator', text: '石台中央悬着地心火髓。' }];
    const choices = [
      { key: 'amber_flame', label: '琥珀文火' },
      { key: 'crimson_forge', label: '赤铜武火' },
    ];

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <StoryDialog
            lines={lines}
            chapter={1}
            title='火髓试炼'
            doneLabel='确认'
            choices={choices}
            puzzle={{
              kind: 'regional_branch',
              side: 'chixia_furnace',
              startPick: 'rekindle',
              review: false,
            }}
            onDone={onDone}
            onClose={onClose}
          />
        </I18nextProvider>,
      );
    });

    // 回看线索
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'regional-puzzle-clue-btn' })
        .props.onClick();
    });
    expect(
      nodeText(
        rendered.root.findByProps({ 'data-testid': 'regional-puzzle-clue' }),
      ),
    ).toContain('琥珀文火');

    // 误选跨路线选项被本地拦截并提示线索
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'regional-choice-crimson_forge' })
        .props.onClick();
    });
    expect(onDone).not.toHaveBeenCalled();
    expect(
      rendered.root.findByProps({ 'data-testid': 'regional-puzzle-error' }),
    ).toBeDefined();
    expect(
      rendered.root.findByProps({ 'data-testid': 'regional-puzzle-hint' }),
    ).toBeDefined();

    // 选择匹配路线正常提交
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'regional-choice-amber_flame' })
        .props.onClick();
    });
    expect(onDone).toHaveBeenCalledWith('amber_flame');

    // 缺少前置抉择时安全提示并禁用选项按钮
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <StoryDialog
            lines={lines}
            chapter={1}
            title='火髓试炼'
            doneLabel='确认'
            choices={choices}
            puzzle={{
              kind: 'regional_branch',
              side: 'chixia_furnace',
              startPick: '',
              review: false,
            }}
            onDone={onDone}
            onClose={onClose}
          />
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'regional-choice-amber_flame',
      }),
    ).toHaveLength(0);
    expect(nodeText(rendered.root)).toContain('无法读取前置抉择记录');
  });
});
