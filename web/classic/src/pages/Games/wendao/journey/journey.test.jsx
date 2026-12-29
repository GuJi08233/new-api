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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import { createFight, step } from '../doufa/engine';
import { WendaoClockContext } from '../context';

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

function ensureSemiMock() {
  const resolved = require.resolve('@douyinfe/semi-ui');
  const flag = Symbol.for(`wendao.test.mockSuperset:${resolved}`);
  const cached = require.cache[resolved];
  if (
    !globalThis[flag] &&
    cached?.exports &&
    SEMI_KEYS.some((key) => !(key in cached.exports))
  ) {
    delete require.cache[resolved];
  }
  mock.module('@douyinfe/semi-ui', () => {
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
  });
  globalThis[flag] = true;
}

const i18n = i18next.createInstance();
let DungeonTextProvider;
let SectTextProvider;
let WendaoConfirmProvider;
let WendaoContext;
let WendaoPanelContext;
let BattleStage;
let Collection;
let DoufaPractice;
let Fight;
let Gear;
let HeroCard;
let Journey;
let TowerPanel;
let heroEventLines;

beforeAll(async () => {
  ensureSemiMock();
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
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ WendaoContext, WendaoPanelContext } = await import('../store'));
  ({ default: BattleStage } = await import('./BattleStage'));
  ({ default: Collection } = await import('./Collection'));
  ({ default: DoufaPractice } = await import('../doufa'));
  ({ default: Fight } = await import('../doufa/Fight'));
  ({ default: Gear } = await import('./Gear'));
  ({ default: HeroCard } = await import('./HeroCard'));
  ({ default: Journey } = await import('./index'));
  ({ default: TowerPanel } = await import('./TowerPanel'));
  ({ heroEventLines } = await import('./lines'));
});

function makeJourneyInfo() {
  return {
    balance: 100,
    symbol: '灵玉',
    journey: {
      chapters: 5,
      nodes: [
        {
          id: 'c1_oath',
          chapter: 0,
          kind: 'story',
          requires: [],
          enemies: [],
          exp: 20,
          first: { stone: 10 },
          repeat: {},
        },
        {
          id: 'c1_backhill',
          chapter: 0,
          kind: 'combat',
          requires: ['c1_oath'],
          enemies: ['wolf'],
          scale: [100, 100],
          exp: 40,
          first: { stone: 20 },
          repeat: { stone: 5 },
        },
      ],
      break_keys: ['key_foundation'],
      upgrade_cost: [0, 20, 40, 80],
      max_cards: 60,
      salvage_daily: 3,
      daily_repeat_rewards: 5,
      companion_max: 2,
      potion_recipes: [],
      max_potion_stack: 5,
      steps: [
        {
          step: 1,
          kind: 'combat',
          enemies: ['wolf'],
          hp: 100,
          dmg: 100,
          exp: 50,
          reward: { stone: 30 },
        },
      ],
      weekly: {
        chest: 'break',
        signs: [
          { key: 'iron', bare: false },
          { key: 'bare', bare: true },
        ],
      },
      tower: {
        unlock_steps: 10,
        unlock_node: 'c5_epilogue',
        boss_every: 5,
        bosses: [
          'flame_lord',
          'abyss_drake',
          'fox_emperor',
          'patriarch',
          'array_warden',
          'mirror_cultivator',
        ],
        affixes: [
          {
            key: 'swift_tide',
            dmg_bonus: 15,
            hero_mods: { speed: 12, dodge: 10 },
          },
          {
            key: 'iron_bastion',
            hp_bonus: 25,
            hero_mods: { ward: 1, vigor: 25 },
          },
          { key: 'ember_storm', dmg_bonus: 20, hero_mods: { damage: 15 } },
          {
            key: 'mirror_echo',
            hp_bonus: 15,
            dmg_bonus: 10,
            hero_mods: { regen: 15, focus: 10 },
          },
          {
            key: 'star_grace',
            hp_bonus: 10,
            hero_mods: { damage: 10, haste: 10 },
          },
        ],
      },
      refine: {
        bless: 5,
        strength_max: 10,
        kinds: { heart_jade: 'vital' },
        steps: [{ cost: { stone: 10 }, chance: 80 }],
        vital_hp: 5,
        guard_block: 3,
        edge_per: 2,
      },
      equip: { max_bag: 40 },
    },
  };
}

function makeHero(overrides = {}) {
  return {
    class: 'warrior',
    realm: 0,
    layer: 1,
    exp: 10,
    need: 100,
    rate: 12,
    now: 1700000000,
    bottleneck: false,
    break_key: 'key_foundation',
    break_chance: [70, 95],
    keys: {},
    nodes: { c1_oath: { clears: 1 } },
    open: ['c1_backhill'],
    ready: {},
    repeats_left: 5,
    companions: [],
    cards: [
      {
        id: 'strike',
        kind: 'attack',
        cost: 1,
        rarity: 1,
        up: false,
        upgrade: true,
        fx: [{ k: 'dmg', v: 6 }],
      },
    ],
    salvage: [15],
    salvage_left: 3,
    relics: ['heart_jade'],
    worn: [],
    relic_slots: 2,
    refine: {},
    bless: {},
    refine_bonus: { hp: 0, block: 0, strength: 0 },
    relic_bonuses: [],
    potions: {},
    potion_slots: 2,
    alchemy: 1,
    cave: { quiet: 1, spring: 0, furnace: 0, forge: 1, den: 0 },
    steps: 0,
    steps_open: false,
    tower: {
      unlocked: true,
      week: '2026-W52',
      ends: 1700500000,
      floor: 4,
      best_floor: 9,
      best_week: '2026-W51',
      total_clear: 13,
      affixes: ['swift_tide', 'iron_bastion'],
      next_floor: {
        floor: 5,
        kind: 'boss',
        boss: true,
        enemies: ['flame_lord'],
        hp: 287,
        dmg: 207,
        affixes: ['swift_tide', 'iron_bastion'],
        exp: 2400,
        reward: { stone: 205 },
        essence: 32,
        pill: 'break',
        rare: 'zhuguo',
        gear_drop: true,
      },
      ladder: [
        {
          floor: 4,
          kind: 'combat',
          enemies: ['abyss_guard', 'void_walker'],
          hp: 265,
          dmg: 193,
          exp: 1080,
          reward: { stone: 180 },
          essence: 28,
        },
        {
          floor: 5,
          kind: 'boss',
          boss: true,
          enemies: ['flame_lord'],
          hp: 287,
          dmg: 207,
          exp: 2400,
          reward: { stone: 205 },
          essence: 32,
          pill: 'break',
          rare: 'zhuguo',
          gear_drop: true,
        },
      ],
    },
    weekly: {
      week: '2026-W50',
      chapter: 0,
      ends: 1700500000,
      cleared: [false, false, false],
      weeks: 0,
      trials: [
        {
          kind: 'combat',
          sign: 'iron',
          enemies: ['wolf'],
          hp: 100,
          dmg: 100,
          reward: { stone: 20 },
        },
      ],
    },
    stats: { wins: 1, losses: 0, breakthroughs: 0 },
    fight_max_hp: 100,
    fight_mods: { damage: 0, ward: 0 },
    sheet: { hp: [], strength: [], block: [], rate: [] },
    ...overrides,
  };
}

function makeStore(overrides = {}) {
  const info = makeJourneyInfo();
  const hero = 'hero' in overrides ? overrides.hero : makeHero();
  return {
    inPhoneShell: true,
    info,
    setInfo: mock(() => {}),
    reload: mock(() => {}),
    balance: 100,
    symbol: '灵玉',
    part: 'journey',
    focus: null,
    clearFocus: mock(() => {}),
    go: mock(() => {}),
    now: 1700000010,
    heroState: {
      hero,
      res: { stone: 100, herb: 50, ore: 20, rep: 0 },
      pills: { qi: 2, peiyuan: 0, break: 1 },
      rare: {},
      syncedAt: 1700000000,
      loaded: true,
      loading: false,
      error: '',
    },
    worldState: {
      travel: null,
      meditation: null,
      riftActive: false,
      duelBook: {
        arms: {
          weapons: ['sword', 'blade'],
          skills: ['slash'],
          loadout: { weapons: ['sword'], skill: 'slash' },
        },
      },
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
    patchState: mock(() => {}),
    syncTravelHero: mock(() => Promise.resolve()),
    syncDuelState: mock(() => Promise.resolve()),
    refreshAgenda: mock(() => {}),
    openSheet: mock(() => {}),
    closeSheet: mock(() => {}),
    closeAllSheets: mock(() => {}),
    activeSheet: null,
    sheetStack: [],
    registerBackHandler: mock(() => () => {}),
    setPartHasSide: mock(() => {}),
    combatLock: false,
    setCombatLock: mock(() => {}),
    notify: mock(() => {}),
    triggerCelebrate: mock(() => {}),
    triggerWinBanner: mock(() => {}),
    portalContainer: () => null,
    exitToGames: mock(() => {}),
    ...overrides,
  };
}

function wrap(store, node, isActive = true) {
  return (
    <I18nextProvider i18n={i18n}>
      <WendaoConfirmProvider>
        <WendaoContext.Provider value={store}>
          <WendaoPanelContext.Provider
            value={{ panelKey: 'journey', isActive }}
          >
            <DungeonTextProvider>
              <SectTextProvider>{node}</SectTextProvider>
            </DungeonTextProvider>
          </WendaoPanelContext.Provider>
        </WendaoContext.Provider>
      </WendaoConfirmProvider>
    </I18nextProvider>
  );
}

test('角色属性来源兼容精简快照，二次展开才显示战力诊断并读取当前境界', () => {
  const store = makeStore();
  const hero = store.heroState.hero;
  const page = (snapshot) =>
    wrap(store, <HeroCard hero={snapshot} elapsed={0} now={store.now} />);
  let tree;
  try {
    act(() => {
      tree = create(page(hero));
    });
    const find = (id) =>
      tree.root.findAllByProps({ 'data-testid': 'stat-advisor-' + id });
    expect(find('panel')).toHaveLength(0);
    act(() =>
      tree.root.findByProps({ className: 'jn-hero-stats' }).props.onClick(),
    );
    expect(find('toggle')[0].props['aria-expanded']).toBe(false);
    expect(find('report')).toHaveLength(0);
    act(() => find('toggle')[0].props.onClick());
    expect(find('report')).toHaveLength(1);
    expect(JSON.stringify(tree.toJSON())).not.toMatch(/NaN|Infinity/);
    act(() =>
      tree.update(
        page({
          ...hero,
          realm: 1,
          sheet: { strength: [{ key: 'realm', n: 1 }] },
          fight_mods: { damage: 5 },
          tribulation: { trials: [{}] },
        }),
      ),
    );
    expect(
      tree.root
        .findByProps({ 'data-source': 'base' })
        .findByType('strong')
        .children.join(''),
    ).toBe('20 · 100%');
    expect(tree.root.findByProps({ 'data-advice': 'seals' })).toBeTruthy();
    act(() => tree.update(page({ ...hero, sheet: undefined })));
    expect(find('report')).toHaveLength(1);
    expect(store.go).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
  }
});

describe('DoufaPractice', () => {
  const originalDocument = globalThis.document;
  let rendered;

  afterEach(() => {
    act(() => rendered?.unmount());
    rendered = null;
    if (originalDocument === undefined) delete globalThis.document;
  });

  function mountPractice(hero) {
    // Fight listens for fullscreen changes even without a canvas.
    globalThis.document ??= new EventTarget();
    act(() => {
      rendered = create(wrap(makeStore(), <DoufaPractice hero={hero} />));
    });
    const byId = (id) =>
      rendered.root.findByProps({ 'data-testid': 'doufa-' + id });
    return {
      byId,
      click: (id) => act(() => byId(id).props.onClick()),
      start() {
        act(() =>
          rendered.root
            .findByProps({ theme: 'solid', block: true })
            .props.onClick(),
        );
        return rendered.root.findByType(Fight).props;
      },
    };
  }

  test.each([
    ['summaries', undefined, 11, 15],
    ['fight_mods', { damage: 20 }, 20, 0],
  ])(
    'combines beast power bonuses with mods from %s',
    (_, fightMods, damage, vigor) => {
      const game = mountPractice({
        fight_mods: fightMods,
        equip_summary: { total_mods: { damage: 4 } },
        meridian_summary: { beast_pct: 15, mods: { damage: 7 } },
        beast_bonds: { power_pct: 10, mods: { vigor: 15 } },
        beast_mods: { focus: 3 },
        beast_out: 1,
        beasts: [{ id: 1, kind: 'baihu', power: 42 }],
      });
      game.click('encounter-training_dummy');
      game.click('hero-build-toggle');
      const { setup } = game.start();
      expect(setup.mods).toMatchObject({ damage, vigor, focus: 3 });
      expect(setup.beast.power).toBe(53);
    },
  );

  test('gear workbench sends the uncommitted build to the 30 second dummy', async () => {
    const store = makeStore({
      hero: makeHero({
        class: 'warrior',
        gear_bag: [
          { id: 1, slot: 'robe', element: 0, base: { stat: 'vigor', val: 20 } },
          { id: 2, slot: 'boots', element: 0, base: { stat: 'speed', val: 8 } },
        ],
        beasts: [{ id: 3, kind: 'baihu', power: 12, mods: { damage: 5 } }],
        build_presets: [
          {
            equip: { robe: 1, boots: 2 },
            beast: 3,
            weapons: ['fan'],
            skill: 'nova',
          },
        ],
      }),
    });
    store.worldState.duelBook.arms = {
      weapons: ['sword', 'fan'],
      skills: ['quake', 'nova'],
      loadout: { weapons: ['sword'], skill: 'quake' },
    };
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    const click = (id) =>
      act(() =>
        rendered.root.findByProps({ 'data-testid': id }).props.onClick(),
      );
    click('journey-action-gear');
    click('workbench-toggle');
    click('workbench-mode-0');
    click('workbench-practice');
    globalThis.document ??= new EventTarget();
    act(() =>
      rendered.root
        .findByProps({ theme: 'solid', block: true })
        .props.onClick(),
    );
    const { setup, durationTicks } = rendered.root.findByType(Fight).props;
    expect(durationTicks).toBe(1800);
    expect(setup).toMatchObject({
      weapons: ['fan'],
      skill: 'nova',
      mods: { vigor: 20, speed: 8, damage: 13, pierce: 1 },
      beast: { kind: 'baihu', resonance: true },
    });
    expect(store.patchState).not.toHaveBeenCalled();
    act(() => rendered.root.findByType(Fight).props.onExit());
    click('wendao-sheet-close');
    expect(
      rendered.root.findByProps({ 'data-testid': 'workbench-mode-0' }).props[
        'aria-pressed'
      ],
    ).toBe(true);
  });

  test('keeps boss scales while the dummy stays at 50000 HP', () => {
    const game = mountPractice();
    game.click('encounter-leviathan');
    game.click('scale-hp-200');
    game.click('scale-dmg-150');
    game.click('encounter-training_dummy');
    for (const stat of ['hp', 'dmg']) {
      expect(game.byId(`scale-${stat}-100`).props).toMatchObject({
        disabled: true,
        'aria-pressed': true,
      });
    }
    const dummy = game.start();
    const fight = createFight(11, dummy.setup);
    for (let i = 0; i < 50; i++) step(fight, 0);
    expect(fight.foes[0].hp).toBe(50000);
    expect(dummy.setup).not.toHaveProperty('scale');
    act(() => dummy.onExit());
    game.click('encounter-leviathan');
    expect(game.start().setup.scale).toEqual({ hp: 200, dmg: 150 });
  });

  test('only complete dummy runs set records, while manual stops still show the recap', () => {
    const game = mountPractice();
    game.click('encounter-training_dummy');
    const { durationTicks } = game.start();
    expect(durationTicks).toBe(1800);

    const finish = (result) => {
      act(() => rendered.root.findByType(Fight).props.onFinish(result));
      const [best] = rendered.root.findAllByProps({
        'data-testid': 'doufa-result-record',
      });
      return best?.findAllByType('span').map((node) => node.children[0]);
    };
    const retry = (result) => {
      const button = rendered.root.findByProps({
        children: i18n.t('再来一次'),
      });
      act(() => button.props.onClick());
      return finish(result);
    };
    const early = { stoppedEarly: true, tick: 60, dealt: 4000, peakCombo: 20 };
    expect(finish(early)).toBeUndefined();
    expect(
      game.byId('damage-recap').findByProps({ children: early.dealt }),
    ).toBeTruthy();

    const timeout = { timedOut: true, tick: durationTicks };
    expect(retry({ ...timeout, dealt: 0 })).toBeUndefined();
    const [record, badge] = retry({ ...timeout, dealt: 3000, peakCombo: 5 });
    expect(record).toContain('100');
    expect(badge).toBe(i18n.t('刷新最佳秒伤'));
    expect(retry(early)).toEqual([record]);
    expect(retry({ ...early, ...timeout })).toEqual([record]);
    expect(retry({ tick: durationTicks, dealt: 6000 })).toEqual([record]);
    expect(
      retry({ timedOut: true, tick: durationTicks - 1, dealt: 6000 }),
    ).toEqual([record]);
    expect(retry({ won: true, tick: 1500, dealt: 50000 })).toEqual([
      expect.stringContaining('2000'),
      badge,
    ]);
  });
});

test('每日读盘适配器只将自有数据属性上的 401 标为登录失效', async () => {
  const { API } = await import('../../../../helpers');
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  const status = mock(() => 401);
  const get = spyOn(API, 'get');
  const read = () => dailyPuzzleApi.get('/api/game/wendao/four-palace', i18n.t);
  try {
    for (const error of [
      Object.create({ response: { status: 401 } }),
      { response: Object.create({ status: 401 }) },
      { response: Object.defineProperty({}, 'status', { get: status }) },
      Object.defineProperty({}, 'response', { get: status }),
    ]) {
      get.mockRejectedValueOnce(error);
      expect(await read()).toEqual({
        network: true,
        error: '加载失败，请刷新重试',
      });
    }
    expect(status).not.toHaveBeenCalled();
    get.mockRejectedValueOnce({ response: { status: 401 } });
    expect(await read()).toEqual({ auth: true });
  } finally {
    get.mockRestore();
  }
});

test.each(['get', 'post'])(
  '每日 %s 适配器不接受继承的成功标志或调用载荷访问器',
  async (method) => {
    const { API } = await import('../../../../helpers');
    const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
    const payload = { day: '2026-12-29' };
    const getter = mock(() => payload);
    const send = spyOn(API, method);
    const run = () =>
      dailyPuzzleApi[method](
        '/api/game/wendao/four-palace',
        method === 'get' ? i18n.t : {},
      );
    try {
      for (const data of [
        Object.assign(Object.create({ success: true }), { data: payload }),
        Object.defineProperty({ success: true }, 'data', { get: getter }),
      ]) {
        send.mockResolvedValueOnce({ data });
        expect((await run()).data).toBeUndefined();
      }
      expect(getter).not.toHaveBeenCalled();
      send.mockResolvedValueOnce({ data: { success: true, data: payload } });
      expect(await run()).toEqual({ data: payload });
    } finally {
      send.mockRestore();
    }
  },
);

describe('Journey 移动端单屏重构（M2 F11–F17, F19）', () => {
  let rendered = null;

  afterEach(async () => {
    if (rendered) {
      await act(async () => {
        rendered.unmount();
      });
      rendered = null;
    }
  });

  test('四宫道阵仅展开时读盘，切离历练取消请求，返回时保持折叠', async () => {
    const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
    const pending = Promise.withResolvers();
    const get = spyOn(dailyPuzzleApi, 'get').mockReturnValue(pending.promise);
    const store = makeStore();
    const toggle = () =>
      rendered.root.findByProps({ className: 'jn-palace-toggle' });
    try {
      await act(async () => {
        rendered = create(wrap(store, <Journey />));
      });
      expect(toggle().props['aria-expanded']).toBe(false);
      expect(get).not.toHaveBeenCalled();
      await act(async () => toggle().props.onClick());
      expect(get).toHaveBeenCalledTimes(1);
      const [url, , { signal }] = get.mock.calls[0];
      expect(url).toBe('/api/game/wendao/four-palace');
      expect(signal.aborted).toBe(false);
      await act(async () => rendered.update(wrap(store, <Journey />, false)));
      expect(signal.aborted).toBe(true);
      await act(async () => rendered.update(wrap(store, <Journey />)));
      await act(async () => pending.resolve({ auth: true }));
      expect(toggle().props['aria-expanded']).toBe(false);
      expect(get).toHaveBeenCalledTimes(1);
      expect(store.syncTravelHero).not.toHaveBeenCalled();
    } finally {
      get.mockRestore();
    }
  });

  test('探幽罗盘通过历练动作勘探，失败刷新后原格重试沿用收据编号', async () => {
    const { API } = await import('../../../../helpers');
    const view = {
      day: '2023-11-14',
      attempts: [],
      solves: 0,
      milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
      solved: false,
      done: false,
    };
    const store = makeStore({ hero: makeHero({ realm_compass: view }) });
    await act(async () => {
      rendered = create(
        wrap(
          {
            ...store,
            heroState: {
              ...store.heroState,
              hero: null,
              loaded: false,
              loading: true,
            },
          },
          <Journey />,
        ),
      );
    });
    expect(rendered.root.findAllByProps({ 'data-cell': 2 })).toHaveLength(0);
    await act(async () => rendered.update(wrap(store, <Journey />, false)));
    expect(rendered.root.findByProps({ 'data-cell': 2 }).props.disabled).toBe(
      true,
    );
    await act(async () => rendered.update(wrap(store, <Journey />)));
    expect(rendered.root.findByProps({ 'data-cell': 2 }).props.disabled).toBe(
      false,
    );
    const data = {
      hero: {
        ...store.heroState.hero,
        realm_compass: {
          ...view,
          attempts: [{ row: 0, col: 2, dist: 3, dir: 'S', vein_hit: false }],
        },
      },
    };
    const post = spyOn(API, 'post')
      .mockResolvedValueOnce({ data: { success: false, message: 'full' } })
      .mockResolvedValueOnce({ data: { success: true, data } });
    try {
      const probe = () =>
        rendered.root.findByProps({ 'data-cell': 2 }).props.onClick();
      await act(async () => {
        await probe();
      });
      expect(store.syncTravelHero).toHaveBeenCalledTimes(1);
      expect(store.patchState).not.toHaveBeenCalled();
      await act(async () => {
        await probe();
      });
      expect(post).toHaveBeenCalledTimes(2);
      expect(post.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
      expect(post.mock.calls[0][1]).toEqual({
        action: 'realm_compass',
        expected_day: view.day,
        row: 0,
        col: 2,
        request_id: expect.stringMatching(/^.{1,64}$/),
      });
      expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
      expect(store.patchState).toHaveBeenCalledWith(data);
    } finally {
      post.mockRestore();
    }
  });

  test('遗府按操作选择专用路由，重放收据只触发当天战报同步', async () => {
    const { API } = await import('../../../../helpers');
    const view = { day: '2023-11-14', done: false, probes: [], traps_hit: 0 };
    const store = makeStore({ hero: makeHero({ relic_dig: view }) });
    const next = {
      ...view,
      probes: [{ cell: 0, type: 'core', dist_to_core: 0, adj_traps: 1 }],
    };
    const data = { hero: makeHero({ relic_dig: next }) };
    const post = spyOn(API, 'post')
      .mockResolvedValueOnce({ data: { success: true, data } })
      .mockResolvedValueOnce({
        data: { success: true, data: { replayed: true } },
      });
    try {
      await act(async () => {
        rendered = create(wrap(store, <Journey />));
      });
      const submit = () =>
        rendered.root
          .findByProps({ className: 'wd-relic-submit' })
          .props.onClick();
      act(() => rendered.root.findByProps({ 'data-cell': 0 }).props.onClick());
      await act(async () => {
        await submit();
      });
      expect(post.mock.calls[0].slice(0, 2)).toEqual([
        '/api/game/wendao/relic-dig/probe',
        { cell: 0, expected_day: view.day, request_id: expect.any(String) },
      ]);
      expect(store.patchState).toHaveBeenCalledWith(data);
      const updated = {
        ...store,
        heroState: { ...store.heroState, hero: data.hero },
      };
      await act(async () => rendered.update(wrap(updated, <Journey />)));
      await act(async () => {
        await submit();
      });
      expect(post.mock.calls[1].slice(0, 2)).toEqual([
        '/api/game/wendao/relic-dig/settle',
        { target: 0, expected_day: view.day, request_id: expect.any(String) },
      ]);
      expect(store.patchState).toHaveBeenCalledTimes(1);
      expect(store.syncTravelHero).toHaveBeenCalledWith({
        summary: true,
        signal: expect.any(AbortSignal),
      });
    } finally {
      post.mockRestore();
    }
  });

  test.each(['utc', 'summary', 'unmount', 'before-render'])(
    '遗府迟到结算在 %s 后不得回写昨日战报',
    async (change) => {
      const { API } = await import('../../../../helpers');
      let now = Date.parse('2023-11-14T23:59:58Z') / 1000;
      const listeners = new Set();
      const clock = {
        getSnapshot: () => now,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
      const view = { day: '2023-11-14', done: false, probes: [], traps_hit: 0 };
      const store = makeStore({ hero: makeHero({ now, relic_dig: view }) });
      const report = {
        ...view,
        done: true,
        target: 0,
        tier: 'supreme',
        board: [
          'core',
          'trap',
          'trap',
          'stone',
          'stone',
          'stone',
          'stone',
          'vein',
          'vein',
        ],
        reward: { gain: { stone: 68, herb: 34, ore: 20 }, essence: 8 },
      };
      const data = {
        hero: makeHero({ now, relic_dig: report }),
        relic_dig_result: report,
      };
      let finish;
      const post = spyOn(API, 'post').mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      const page = (state) => (
        <WendaoClockContext.Provider value={clock}>
          {wrap(state, <Journey />)}
        </WendaoClockContext.Provider>
      );
      try {
        await act(async () => {
          rendered = create(page(store));
        });
        act(() =>
          rendered.root.findByProps({ 'data-cell': 0 }).props.onClick(),
        );
        act(() =>
          rendered.root
            .findByProps({ className: 'wd-relic-modes' })
            .findAllByType('button')[1]
            .props.onClick(),
        );
        const grid = () =>
          rendered.root.findByProps({ className: 'wd-relic-grid' }).props;
        const selected = grid();
        act(() => {
          now += 1;
          for (const listener of listeners) listener();
        });
        expect(grid()).toBe(selected);
        let pending;
        const open = rendered.root.findByProps({ className: 'wd-relic-submit' })
          .props.onClick;
        act(() => {
          pending = open();
          open();
        });
        expect(post).toHaveBeenCalledTimes(1);
        if (change === 'unmount') {
          act(() => rendered.unmount());
          rendered = null;
        } else {
          now += 1;
          act(() => {
            if (change === 'before-render') return;
            if (change === 'summary') {
              const hero = makeHero({
                now,
                relic_dig: { ...view, day: '2023-11-15' },
              });
              rendered.update(
                page({ ...store, heroState: { ...store.heroState, hero } }),
              );
            }
            for (const listener of listeners) listener();
          });
        }
        await act(async () => {
          finish({ data: { success: true, data } });
          await pending;
        });
        expect(store.patchState).not.toHaveBeenCalled();
        expect(store.syncTravelHero).toHaveBeenCalledTimes(
          change === 'utc' || change === 'before-render' ? 1 : 0,
        );
        if (rendered) {
          expect(
            rendered.root.findAllByProps({ className: 'wd-relic-report' }),
          ).toHaveLength(0);
          expect(
            rendered.root.findAllByProps({ 'data-kind': 'sealed' }),
          ).toHaveLength(change === 'summary' ? 9 : 0);
        }
      } finally {
        post.mockRestore();
      }
    },
  );

  test('斗法协议版本只随节点、问心阶和试炼开局发送', async () => {
    const { API } = await import('../../../../helpers');
    const { default: MapPanel } = await import('./MapPanel');
    const { default: StepsPanel } = await import('./StepsPanel');
    const { default: TrialsPanel } = await import('./TrialsPanel');
    const hero = makeHero({
      steps_open: true,
      nodes: { c1_oath: { clears: 1 }, c1_backhill: { clears: 1 } },
    });
    await act(async () => {
      rendered = create(wrap(makeStore({ hero }), <Journey />));
    });
    const post = spyOn(API, 'post').mockResolvedValue({
      data: { success: true, data: {} },
    });
    try {
      await act(async () => {
        await rendered.root
          .findByType(MapPanel)
          .props.onFight('c1_backhill', []);
      });
      for (const [tab, panel, callback, args] of [
        ['steps', StepsPanel, 'onClimb', [[]]],
        [
          'trials',
          TrialsPanel,
          'onTrial',
          [{ index: 1, team: [], expected_week: hero.weekly.week }],
        ],
        ['tower', TowerPanel, 'onChallenge', [[]]],
      ]) {
        await act(async () => {
          rendered.root
            .findByProps({ 'data-testid': `journey-action-${tab}` })
            .props.onClick();
        });
        await act(async () => {
          await rendered.root.findByType(panel).props[callback](...args);
        });
      }
      const bodies = post.mock.calls.map(([, { request_id, ...body }]) => body);
      expect(bodies).toEqual([
        { action: 'fight', node: 'c1_backhill', team: [], duel_version: 1 },
        { action: 'climb', team: [], duel_version: 1 },
        {
          action: 'trial',
          index: 1,
          team: [],
          expected_week: '2026-W50',
          duel_version: 1,
        },
        {
          action: 'tower',
          team: [],
          expected_tower_week: '2026-W52',
          expected_tower_floor: 5,
        },
      ]);
    } finally {
      post.mockRestore();
    }
  });

  test('精简快照下展开顾问不影响换章、推进、再战和突破入口', async () => {
    const store = makeStore({
      hero: {
        realm: 1,
        layer: 9,
        exp: 1040,
        bottleneck: true,
        keys: { core_fire: 1 },
        break_key: 'core_fire',
        nodes: { c1_backhill: { clears: 1 } },
        open: ['c1_backhill', 'c2_arrive'],
      },
    });
    store.info.journey = {
      nodes: [
        { id: 'c1_backhill', chapter: 0, kind: 'combat' },
        { id: 'c2_arrive', chapter: 1, kind: 'story' },
      ],
    };
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    act(() => byId('map-advisor-toggle').props.onClick());
    expect(
      byId('journey-action-hero').findByProps({
        className: 'jn-dock-badge is-urgent',
      }).children,
    ).toEqual(['可突破']);
    act(() => byId('journey-action-hero').props.onClick());
    expect(store.openSheet).toHaveBeenCalledWith('hero');
    const chapters = rendered.root.findAllByProps({ role: 'tab' });
    expect(chapters[1].props['aria-selected']).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-node-id': 'c2_arrive' }).props
        .className,
    ).toContain('is-open');
    expect(byId('journey-frontier-btn').props.className).toContain('is-story');
    act(() => chapters[0].props.onClick());
    expect(byId('journey-frontier-btn').props.className).toContain('is-repeat');
    act(() => byId('journey-frontier-btn').props.onClick());
    const detail = rendered.root.findByProps({
      'data-sheet-id': 'journey-node',
    });
    const repeat = detail
      .findAllByType('button')
      .find((button) => button.children.includes('再战'));
    expect(repeat.props.disabled).toBeFalsy();
    expect(byId('map-advisor-toggle').props['aria-expanded']).toBe(true);
  });

  test('实际历练页心跳和父组件更新不重绘顾问，跨过采集冷却才重算', async () => {
    const advisor = await import('./map_advisor');
    const derive = spyOn(advisor, 'deriveMapAdvisor');
    let now = 1700000000;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const store = makeStore({
      hero: makeHero({
        ready: { c1_herbs: now + 3 },
        nodes: { c1_herbs: { clears: 1 } },
        open: ['c1_herbs'],
        qi_ready: now + 2,
      }),
    });
    store.info.journey.nodes.push({
      id: 'c1_herbs',
      chapter: 0,
      kind: 'gather',
      requires: [],
      repeat: { herb: 60 },
    });
    const page = () => (
      <WendaoClockContext.Provider value={clock}>
        {wrap({ ...store, now }, <Journey />)}
      </WendaoClockContext.Provider>
    );
    const tick = () =>
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
    const byId = (part) =>
      rendered.root.findByProps({ 'data-testid': 'map-advisor-' + part });
    try {
      await act(async () => {
        rendered = create(page());
      });
      expect(derive).toHaveBeenCalledTimes(0);
      act(() => byId('toggle').props.onClick());
      const first = byId('panel').props;
      expect(byId('report').findAllByType('table')).toHaveLength(0);
      tick();
      act(() => rendered.update(page()));
      tick();
      expect(byId('panel').props).toBe(first);
      expect(derive).toHaveBeenCalledTimes(1);
      tick();
      expect(
        byId('report').findByType('table').findByType('b').children.join(''),
      ).toBe('+60');
      expect(derive).toHaveBeenCalledTimes(2);
      act(() => byId('toggle').props.onClick());
      tick();
      expect(derive).toHaveBeenCalledTimes(2);
    } finally {
      derive.mockRestore();
    }
  });

  test('显式秒钟只在采集解锁时刷新顾问，重复资源耗尽后仍可采集半额修为', async () => {
    const { default: MapPanel } = await import('./MapPanel');
    const store = makeStore();
    const hero = {
      realm: 0,
      layer: 1,
      exp: 0,
      nodes: { c1_herbs: { clears: 1 } },
      open: ['c1_herbs'],
      ready: { c1_herbs: 12 },
      repeats_left: 0,
    };
    const info = {
      nodes: [
        {
          id: 'c1_herbs',
          chapter: 0,
          kind: 'gather',
          exp: 15,
          repeat: { herb: 60 },
        },
      ],
    };
    const visit = mock(() => {});
    const page = (now) =>
      wrap(
        store,
        <MapPanel
          info={info}
          hero={hero}
          now={now}
          nodeSheetOpen
          onVisit={visit}
        />,
      );
    act(() => {
      rendered = create(page(10));
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    act(() => byId('map-advisor-toggle').props.onClick());
    const panel = byId('map-advisor-panel').props;
    act(() => rendered.update(page(11)));
    expect(byId('map-advisor-panel').props).toBe(panel);
    expect(byId('map-advisor-report').findAllByType('table')).toHaveLength(0);
    act(() => rendered.update(page(12)));
    expect(
      byId('map-advisor-report')
        .findByType('table')
        .findByType('b')
        .children.join(''),
    ).toBe('+7.5');
    const detail = rendered.root.findByProps({
      'data-sheet-id': 'journey-node',
    });
    expect(detail.findAllByProps({ className: 'sc-cost' })).toHaveLength(0);
    expect(detail.findByProps({ className: 'jn-reward' }).children).toContain(
      '修为 +7.5',
    );
    const gather = detail
      .findAllByType('button')
      .find((button) => button.children.includes('采集'));
    act(() => gather.props.onClick());
    expect(visit).toHaveBeenCalledWith('c1_herbs');
  });

  test('消费统一 Store 展示可平移地图与 7 项操作栏，点节点在 PhoneSheet 打开详情，无旧洞府页签', async () => {
    const store = makeStore();
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });

    // 已加载时不重复拉取 /travel 或 /duel/state
    expect(store.syncTravelHero).not.toHaveBeenCalled();
    expect(store.syncDuelState).not.toHaveBeenCalled();

    // 地图与 7 项快捷操作栏齐全
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'journey-map-viewport' }),
    ).toHaveLength(1);
    for (const id of [
      'journey-action-hero',
      'journey-action-steps',
      'journey-action-trials',
      'journey-action-tower',
      'journey-action-cards',
      'journey-action-gear',
      'journey-action-practice',
      'journey-action-arms',
    ]) {
      expect(rendered.root.findAllByProps({ 'data-testid': id })).toHaveLength(
        1,
      );
    }

    // 点选地图节点弹出 journey-node 底部抽屉
    const nodeBtn = rendered.root.findByProps({
      'data-node-id': 'c1_backhill',
    });
    await act(async () => {
      nodeBtn.props.onClick();
    });
    const nodeSheet = rendered.root.findByProps({
      'data-testid': 'wendao-sheet',
      'data-sheet-id': 'journey-node',
    });
    expect(nodeSheet).toBeTruthy();

    // 点角色按钮打开顶栏全局 hero 抽屉
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'journey-action-hero' })
        .props.onClick();
    });
    expect(store.openSheet).toHaveBeenCalledWith('hero');

    // 点周天试炼打开全高 PhoneSheet
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'journey-action-trials' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'journey-trials',
      }),
    ).toHaveLength(1);

    // 点试剑台在全高 PhoneSheet 打开配置（开战后再由 DoufaPractice 唤起单一 PhoneOverlay），并收起其他抽屉
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'journey-action-practice' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'journey-practice',
      }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'journey-trials',
      }),
    ).toHaveLength(0);
  });

  test('保活切页清掉节点、功法和试剑台抽屉，保留地图选中项', async () => {
    const store = makeStore();
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    const node = () => rendered.root.findByProps({ 'data-node-id': 'c1_oath' });
    for (const view of ['node', 'cards', 'practice']) {
      const trigger =
        view === 'node'
          ? node()
          : rendered.root.findByProps({
              'data-testid': `journey-action-${view}`,
            });
      await act(async () => trigger.props.onClick());
      expect(
        rendered.root.findAllByProps({ 'data-sheet-id': `journey-${view}` }),
      ).toHaveLength(1);
      await act(async () => rendered.update(wrap(store, <Journey />, false)));
      await act(async () => rendered.update(wrap(store, <Journey />)));
      expect(
        rendered.root.findAllByProps({ 'data-testid': 'wendao-sheet' }),
      ).toHaveLength(0);
      expect(node().props.className).toContain('is-selected');
    }
  });

  test.each([
    ['功法', 'cards'],
    ['重开配置', 'arms'],
    ['原配置', null],
  ])('历练保存成功只关闭原配置 · %s', async (_, next) => {
    const { API } = await import('../../../../helpers');
    const request = Promise.withResolvers();
    const post = spyOn(API, 'post').mockReturnValue(request.promise);
    const store = makeStore();
    const loadout = { weapons: ['sword', 'blade'], skill: 'slash' };
    const book = { arms: { ...store.worldState.duelBook.arms, loadout } };
    try {
      await act(async () => {
        rendered = create(wrap(store, <Journey />));
      });
      const click = (id) =>
        act(async () =>
          rendered.root.findByProps({ 'data-testid': id }).props.onClick(),
        );
      await click('journey-action-arms');
      const panel = rendered.root.findByProps({
        'data-sheet-id': 'journey-arms',
      });
      await act(async () =>
        panel.findByProps({ 'aria-pressed': false }).props.onClick(),
      );
      const save = panel
        .findByProps({ className: 'df-actions' })
        .findByType('button');
      let saving;
      // gamePost 异步加载请求模块，先等请求发出，保留未完成的响应以验证切页行为。
      await act(async () => {
        saving = save.props.onClick();
      });
      expect(post.mock.calls[0][1]).toEqual(loadout);
      if (next) {
        await click('wendao-sheet-close');
        await click(`journey-action-${next}`);
      }
      await act(async () => {
        request.resolve({ data: { success: true, data: { book } } });
        await saving;
      });
      expect(store.patchState).toHaveBeenCalledWith({ book });
      const sheets = rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
      });
      expect(sheets.map((s) => s.props['data-sheet-id'])).toEqual(
        next ? [`journey-${next}`] : [],
      );
    } finally {
      post.mockRestore();
    }
  });

  test('focus 跳转兼容旧 cave 重定向、trial/trials、节点抽屉与突破机缘打开角色抽屉', async () => {
    const legacyStore = makeStore({
      focus: { part: 'journey', tab: 'cave', view: 'forge', seq: 1 },
    });
    await act(async () => {
      rendered = create(wrap(legacyStore, <Journey />));
    });
    expect(legacyStore.go).toHaveBeenCalledWith({
      part: 'cave',
      view: 'forge',
    });

    await act(async () => {
      rendered.unmount();
    });
    rendered = null;

    const trialStore = makeStore({
      focus: { part: 'journey', tab: 'trial', seq: 2 },
    });
    await act(async () => {
      rendered = create(wrap(trialStore, <Journey />));
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'journey-trials',
      }),
    ).toHaveLength(1);

    await act(async () => {
      rendered.unmount();
    });
    rendered = null;

    // 突破目标携带着非节点 key ID 时应打开角色抽屉而不是空节点抽屉
    const breakStore = makeStore({
      focus: { part: 'journey', node: 'key_foundation', seq: 3 },
    });
    await act(async () => {
      rendered = create(wrap(breakStore, <Journey />));
    });
    expect(breakStore.openSheet).toHaveBeenCalledWith('hero');
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'journey-node',
      }),
    ).toHaveLength(0);
  });

  test('无主角时在 PhoneOverlay 内渲染全屏 CreateHero 与序章剧情', async () => {
    const store = makeStore({ hero: null });
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-immersive-overlay',
      }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'journey-action-dock' }),
    ).toHaveLength(0);
  });

  test('法宝抽屉保活期间分别更新出战配置、主角评分和器室跳转', async () => {
    const store = makeStore();
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    act(() => byId('journey-action-gear').props.onClick());
    act(() => byId('workbench-toggle').props.onClick());
    expect(byId('workbench-weapon-0').props.value).toBe('sword');

    const arms = {
      weapons: ['sword', 'fan'],
      skills: ['nova'],
      loadout: { weapons: ['fan'], skill: 'nova' },
    };
    const equipped = {
      ...store,
      worldState: { ...store.worldState, duelBook: { arms } },
    };
    act(() => rendered.update(wrap(equipped, <Journey />)));
    expect(byId('workbench-weapon-0').props.value).toBe('fan');
    expect(byId('workbench-skill').props.value).toBe('nova');

    const hero = { ...store.heroState.hero, gear_rating: { score: 86 } };
    const updated = { ...equipped, heroState: { ...store.heroState, hero } };
    act(() => rendered.update(wrap(updated, <Journey />)));
    expect(byId('gear-rating-score').children).toEqual(['86']);
    expect(byId('workbench-weapon-0').props.value).toBe('fan');

    const go = mock(() => {});
    act(() => rendered.update(wrap({ ...updated, go }, <Journey />)));
    const forge = rendered.root
      .findAllByType('button')
      .find((button) => button.props.children === '去器室锻造');
    act(() => forge.props.onClick());
    expect(go).toHaveBeenCalledWith({ part: 'cave', view: 'forge' });
    expect(store.go).not.toHaveBeenCalled();
  });

  test('精简装备快照能打开顾问和工作台，跳过坏行且保留原穿戴编号', () => {
    const store = makeStore();
    const action = mock();
    const robe = {
      id: 17,
      slot: 'robe',
      quality: 3,
      element: 2,
      enhance: 5,
      realm: 0,
      base: { stat: 'vigor', val: 40 },
      affixes: [],
    };
    const hero = {
      gear_bag: [null, robe, { ...robe, id: 42, quality: 4, score: 600 }],
      equip: { robe: 17 },
      cave: { forge: 1 },
      essence: 180,
    };
    const page = (snapshot) =>
      wrap(
        store,
        <Gear hero={snapshot} info={{}} res={{ stone: 1200 }} act={action} />,
      );
    act(() => {
      rendered = create(page(null));
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    act(() => byId('gear-advisor-toggle').props.onClick());
    act(() => rendered.update(page(hero)));
    const cost = byId('gear-advisor-report')
      .findAllByType('span')
      .find((node) => node.children.includes('七彩莲'));
    expect(cost.children).toContain('2');
    expect(cost.findByType('em').children).toEqual([
      'games.wendao.gearAdvisor.short',
    ]);
    act(() => byId('workbench-toggle').props.onClick());
    expect(byId('workbench-robe').props.value).toBe(17);
    expect(byId('gear-advisor-toggle').props['aria-expanded']).toBe(true);
    expect(action).not.toHaveBeenCalled();
    const wear = byId('bag-gear-42')
      .findAllByType('button')
      .find((button) => button.children.includes('穿戴'));
    act(() => wear.props.onClick());
    expect(action).toHaveBeenCalledWith('equip_gear', { index: 42 });
  });

  test('合并出战配置时不触发评分 getter，打开装备抽屉后只读一次', async () => {
    const read = mock(() => {
      throw Error('unavailable gear rating');
    });
    const hero = Object.freeze(
      Object.defineProperty(makeHero(), 'gear_rating', {
        enumerable: true,
        get: read,
      }),
    );
    const store = makeStore({ hero });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    expect(read).not.toHaveBeenCalled();
    act(() => byId('journey-action-gear').props.onClick());
    act(() => byId('gear-rating-advisor-toggle').props.onClick());
    const report = byId('gear-rating-advisor-report');
    expect(report.findAllByType('ol')).toHaveLength(0);
    const arms = { ...store.worldState.duelBook.arms };
    const worldState = { ...store.worldState, duelBook: { arms } };
    act(() => rendered.update(wrap({ ...store, worldState }, <Journey />)));
    act(() => rendered.update(wrap({ ...store, worldState: {} }, <Journey />)));
    expect(read).toHaveBeenCalledTimes(1);
  });

  test('装备页只读一次损坏的法器评分，顾问保持只读且不使用显示兜底值', () => {
    const store = makeStore();
    const action = mock();
    const read = mock(() => {
      throw Error('unavailable');
    });
    const hero = Object.defineProperty({}, 'gear_rating', { get: read });
    const page = () => wrap(store, <Gear hero={hero} act={action} />);
    act(() => {
      rendered = create(page());
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    expect(byId('gear-rating-score').children).toEqual(['0']);
    act(() => byId('gear-rating-advisor-toggle').props.onClick());
    act(() => rendered.update(page()));
    const report = byId('gear-rating-advisor-report');
    expect(report.findAllByType('ol')).toHaveLength(0);
    expect(report.findAllByType('dl')).toHaveLength(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
  });

  test('装备页的衣橱和顾问只读一次幻形与余额，损坏图鉴或余额不阻断预览', () => {
    const store = makeStore();
    const action = mock();
    const view = mock(() => ({
      skins: [{ id: 'crimson_flame', progress: 4, stone: 60, unlocked: false }],
    }));
    const broken = mock(() => {
      throw Error('unavailable');
    });
    const hero = {
      gear_bag: [null],
      get transmog() {
        return view();
      },
      get affix_codex() {
        return broken();
      },
    };
    const balance = mock(() => (balance.mock.calls.length === 1 ? 59 : 60));
    const res = {
      get stone() {
        return balance();
      },
    };
    const page = (resources) =>
      wrap(store, <Gear hero={hero} res={resources} act={action} />);
    act(() => {
      rendered = create(page(res));
    });
    const find = (props) => rendered.root.findByProps(props);
    act(() => find({ className: 'wd-tm-toggle' }).props.onClick());
    act(() =>
      find({ 'data-testid': 'transmog-advisor-toggle' }).props.onClick(),
    );
    const apply = find({ className: 'wd-tm-apply' });
    expect(apply.props.disabled).toBe(true);
    expect(find({ 'data-testid': 'transmog-advisor-report' })).toBeDefined();
    act(() => rendered.update(page(res)));
    expect(balance).toHaveBeenCalledTimes(1);
    expect(broken).toHaveBeenCalledTimes(1);
    act(() => rendered.update(page({ stone: 60 })));
    expect(apply.props.disabled).toBe(false);
    act(() =>
      rendered.update(
        page({
          get stone() {
            return broken();
          },
        }),
      ),
    );
    expect(apply.props.disabled).toBe(true);
    expect(broken).toHaveBeenCalledTimes(2);
    const invalid = Proxy.revocable({}, {});
    invalid.revoke();
    act(() => rendered.update(page(invalid.proxy)));
    expect(apply.props.disabled).toBe(true);
    expect(view).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
  });

  test('配装顾问保留行囊缺行警告，原方案按钮能保存、应用和清除且不提交坏方案', async () => {
    const store = makeStore();
    const action = mock(async () => true);
    const hero = {
      gear_bag: [null, { id: 7, slot: 'robe', element: 2 }],
      equip: { robe: 7 },
      arms: { weapons: ['sword'], skills: ['quake'] },
      beasts: [null],
      beast_patrols: [null],
      build_presets: [
        { name: '水', weapons: ['sword'], skill: 'quake', equip: { robe: 7 } },
        null,
        { name: {}, weapons: 3, skill: {}, equip: { robe: 7, boots: 7 } },
      ],
    };
    act(() => {
      rendered = create(
        wrap(store, <Gear hero={hero} info={{}} act={action} />),
      );
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    act(() => byId('workbench-toggle').props.onClick());
    act(() => byId('build-advisor-toggle').props.onClick());
    expect(
      byId('build-advisor-report')
        .findAllByType('li')
        .some((n) => n.children.includes('games.wendao.buildAdvisor.partial')),
    ).toBe(true);
    expect(byId('build-preset-apply-2').props.disabled).toBe(true);
    expect(byId('build-preset-apply-0').props.disabled).toBe(false);
    expect(action).not.toHaveBeenCalled();
    act(() =>
      byId('build-preset-name-1').props.onChange({
        target: { value: '  玄水  ' },
      }),
    );
    for (const id of ['apply-0', 'save-1', 'delete-0']) {
      await act(async () => {
        await byId('build-preset-' + id).props.onClick();
      });
    }
    expect(action.mock.calls).toEqual([
      ['apply_build_preset', { index: 0 }],
      ['save_build_preset', { index: 1, name: '玄水' }],
      ['delete_build_preset', { index: 0 }],
    ]);
  });

  test('精简收藏仍能切换三种筛选、搜索和参悟，坏行不改变操作下标', () => {
    const store = makeStore();
    const actFn = mock(() => {});
    const hero = {
      cards: [
        null,
        { id: 'w_strike', kind: 'attack', up: true },
        { id: 'w_strike', up: true },
        {
          id: 'w_defend',
          rarity: 1,
          upgrade: true,
          type: '__proto__',
          fx: [null, { k: 'block', n: Infinity }],
        },
      ],
      salvage_left: NaN,
    };
    const page = (info) =>
      wrap(
        store,
        <Collection hero={hero} info={info} res={{ stone: 20 }} act={actFn} />,
      );
    act(() => {
      rendered = create(page({ max_cards: Infinity }));
    });
    const cells = () =>
      rendered.root.findAllByProps({ className: 'jn-card-cell' });
    const scope = (value) =>
      act(() => {
        rendered.root
          .findByProps({ buttonSize: 'small' })
          .props.onChange({ target: { value } });
      });
    expect(cells()).toHaveLength(3);
    expect(
      rendered.root.findAllByProps({ className: 'jn-card-copies' }),
    ).toHaveLength(2);
    act(() =>
      rendered.root
        .findByProps({ 'data-testid': 'collection-advisor-toggle' })
        .props.onClick(),
    );
    scope('up');
    expect(cells()).toHaveLength(2);
    scope('can');
    expect(cells()).toHaveLength(1);
    act(() => cells()[0].children[0].props.onClick());
    const upgrade = () =>
      rendered.root
        .findAllByType('button')
        .find((btn) => btn.props.children === '参悟');
    expect(upgrade().props.disabled).toBe(true);
    expect(JSON.stringify(rendered.toJSON())).not.toMatch(
      /NaN|Infinity|undefined|\[object Object\]/,
    );
    act(() => rendered.update(page(store.info.journey)));
    expect(upgrade().props.disabled).toBe(false);
    act(() => upgrade().props.onClick());
    expect(actFn).toHaveBeenCalledWith('upgrade', { card: 3 });
    scope('all');
    act(() =>
      rendered.root
        .findByProps({ placeholder: '搜索功法' })
        .props.onChange('金钟'),
    );
    expect(cells()).toHaveLength(1);
    expect(cells()[0].children[0].props.card.id).toBe('w_defend');
  });

  test('Collection 使用壳内 useWendaoConfirm 拆解/丢掉功法，Gear 跳往洞府器室主标签', async () => {
    const store = makeStore();
    const actFn = mock(() => Promise.resolve({ ok: true }));
    const onGo = mock(() => {});
    const info = store.info.journey;
    const hero = store.heroState.hero;

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <>
            <Collection
              info={info}
              hero={hero}
              res={store.heroState.res}
              busy={false}
              act={actFn}
            />
            <Gear
              info={info}
              hero={hero}
              res={store.heroState.res}
              busy={false}
              act={actFn}
              onGo={onGo}
            />
          </>,
        ),
      );
    });

    // 选中第一张功法并点丢掉 -> 弹出壳内 wendao-confirm-dialog
    const cardBtn = rendered.root.findByProps({ className: 'jn-card-cell' })
      .children[0];
    await act(async () => {
      cardBtn.props.onClick();
    });
    const forgetBtn = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '丢掉');
    expect(forgetBtn).toBeTruthy();
    await act(async () => {
      forgetBtn.props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('forget', { card: 0 });

    // Gear 的「去器室祭炼」直接跳到 { part: 'cave', view: 'forge' }
    const forgeJump = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '去器室祭炼');
    expect(forgeJump).toBeTruthy();
    await act(async () => {
      forgeJump.props.onClick();
    });
    expect(onGo).toHaveBeenCalledWith({ part: 'cave', view: 'forge' });
  });

  test('BattleStage 退走确认走 useWendaoConfirm，战败复盘精准跳转到角色/洞府/功法/法宝', async () => {
    const store = makeStore();
    const onFlee = mock(() => {});
    const onGo = mock(() => {});
    const onBack = mock(() => {});
    const battleHero = makeHero({
      battle: { node: 'c1_backhill', token: 'tok-1' },
    });

    // 刷新后无 fight 种子的退走确认走壳内弹窗
    await act(async () => {
      rendered = create(
        wrap(
          store,
          <BattleStage
            hero={battleHero}
            busy={false}
            fight={null}
            ended={null}
            onClear={mock(() => {})}
            onFlee={onFlee}
            onBack={onBack}
            onGo={onGo}
          />,
        ),
      );
    });
    const fleeBtn = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '退走');
    await act(async () => {
      fleeBtn.props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(onFlee).toHaveBeenCalledTimes(1);

    // 战败复盘的跳转覆盖角色、洞府器室与功法
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <BattleStage
            hero={makeHero()}
            busy={false}
            fight={null}
            ended={{
              won: false,
              fled: false,
              ticks: 180,
              kills: 1,
              damage_dealt: 80,
              damage_taken: 100,
              events: [
                { k: 'hero_review', s: 'close' },
                { k: 'hero_tip', s: 'break', n: 1 },
                { k: 'hero_tip', s: 'refine_vital', n: 3 },
                { k: 'hero_tip', s: 'upgrade', n: 2 },
              ],
            }}
            onClear={mock(() => {})}
            onFlee={onFlee}
            onBack={onBack}
            onGo={onGo}
          />,
        ),
      );
    });
    const jumpBtns = rendered.root
      .findAllByType('button')
      .filter((btn) => btn.props.children === '去看看');
    expect(jumpBtns).toHaveLength(3);
    for (const btn of jumpBtns) {
      await act(async () => {
        btn.props.onClick();
      });
    }
    expect(onGo).toHaveBeenNthCalledWith(1, { part: 'journey', tab: 'hero' });
    expect(onGo).toHaveBeenNthCalledWith(2, { part: 'cave', view: 'forge' });
    expect(onGo).toHaveBeenNthCalledWith(3, { part: 'journey', tab: 'cards' });
  });

  test('落败结算丢弃畸形统计，保留有效零值、顾问与返回地图操作', () => {
    const onBack = mock();
    const ended = {
      won: false,
      ticks: Infinity,
      kills: 0,
      damage_dealt: -1,
      damage_taken: 2 ** 53,
      events: [{ k: 'hero_review', s: 'close' }],
    };
    act(() => {
      rendered = create(
        wrap(
          makeStore(),
          <BattleStage hero={makeHero()} ended={ended} onBack={onBack} />,
        ),
      );
    });
    const stats = rendered.root.findByProps({
      className: 'df-stats na-tabular-nums',
    });
    expect(stats.findAllByType('li').map((li) => li.children.join(''))).toEqual(
      ['击败 0'],
    );
    expect(
      rendered.root.findByProps({
        'data-testid': 'defeat-review-advisor-toggle',
      }).props['aria-expanded'],
    ).toBe(false);
    const back = rendered.root.findByProps({
      'data-testid': 'battle-recap-back',
    });
    expect(back.props.type).toBe('button');
    act(() => back.props.onClick());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  test('星渊无尽塔 TowerPanel 展示本周词缀、首领层奖励预览与一键挑战，未解锁时显示门槛提示', async () => {
    const store = makeStore();
    const onChallenge = mock(() => {});
    const info = store.info.journey;
    const hero = store.heroState.hero;

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <TowerPanel
            info={info}
            hero={hero}
            now={store.now}
            busy={false}
            onChallenge={onChallenge}
          />,
        ),
      );
    });

    expect(
      rendered.root.findByProps({ 'data-testid': 'tower-week' }).children,
    ).toContain('2026-W52');
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'tower-affix-swift_tide' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'tower-affix-iron_bastion',
      }),
    ).toHaveLength(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'tower-current-floor' })
        .children,
    ).toEqual(['第 4 层']);
    expect(
      rendered.root.findByProps({ 'data-testid': 'tower-best-floor' }).children,
    ).toEqual(['第 9 层']);

    // 点击「挑战第 5 层」触发 onChallenge
    const challengeBtn = rendered.root.findByProps({
      'data-testid': 'tower-challenge-btn',
    });
    expect(challengeBtn.props.children).toBe('挑战第 5 层');
    await act(async () => {
      challengeBtn.props.onClick();
    });
    expect(onChallenge).toHaveBeenCalledWith([]);

    // 未解锁状态显示解锁条件提示
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <TowerPanel
            info={info}
            hero={makeHero({ tower: { unlocked: false } })}
            now={store.now}
            busy={false}
            onChallenge={onChallenge}
          />,
        ),
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'tower-locked' }),
    ).toHaveLength(1);
  });

  test('周天精简快照保留倒计时、选人和原始关号，心跳只刷新倒计时', async () => {
    const { default: TrialsPanel } = await import('./TrialsPanel');
    const store = makeStore();
    const onTrial = mock();
    const listeners = new Set();
    let now = 98;
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const weekly = {
      week: '2026-W45',
      ends: 100,
      cleared: [false, false, false],
      trials: [null, { sign: 'iron' }, { kind: 'boss', sign: 'bare' }],
    };
    const companions = [
      { id: 3, ready: true, realm: 2 },
      { id: 4, ready: true },
    ];
    const page = (roster = companions, max = 2) =>
      wrap(
        store,
        <WendaoClockContext.Provider value={clock}>
          <TrialsPanel
            info={{ companion_max: max }}
            hero={{ weekly, companions: roster, now }}
            onTrial={onTrial}
            onRefresh={store.syncTravelHero}
          />
        </WendaoClockContext.Provider>,
      );
    act(() => {
      rendered = create(page());
    });
    const byClass = (className) => rendered.root.findByProps({ className });
    const click = (label) =>
      act(() => {
        rendered.root
          .findAllByType('button')
          .find((b) => b.children.includes(label))
          .props.onClick();
      });
    const countdown = () => byClass('jn-muted jn-trial-ends').children.at(-1);
    const report = () =>
      rendered.root.findByProps({ 'data-testid': 'trials-advisor-report' });
    expect(rendered.root.findAllByProps({ className: 'jn-team' })).toHaveLength(
      1,
    );
    expect(countdown().children).toEqual(['2 秒后换下一周的三关']);
    click('选最强');
    act(() =>
      rendered.root
        .findByProps({ 'data-testid': 'trials-advisor-toggle' })
        .props.onClick(),
    );
    const expanded = report().props;
    expect(onTrial).not.toHaveBeenCalled();
    act(() => {
      now++;
      for (const listener of listeners) listener();
      rendered.update(page());
    });
    expect(countdown().children).toEqual(['1 秒后换下一周的三关']);
    expect(report().props).toBe(expanded);
    click('挑战');
    expect(onTrial).toHaveBeenLastCalledWith({
      index: 2,
      team: [3, 4],
      expected_week: weekly.week,
    });
    act(() => rendered.update(page(companions, 1)));
    click('挑战');
    expect(onTrial).toHaveBeenLastCalledWith({
      index: 2,
      team: [3],
      expected_week: weekly.week,
    });
    act(() =>
      rendered.update(
        page([{ ...companions[0], ready: false }, companions[1]], 1),
      ),
    );
    click('挑战');
    expect(onTrial).toHaveBeenLastCalledWith({
      index: 2,
      team: [4],
      expected_week: weekly.week,
    });
    act(() => {
      byClass('jn-detail jn-trial is-boss')
        .findByType('button')
        .props.onClick();
    });
    expect(onTrial).toHaveBeenLastCalledWith({
      index: 3,
      team: [],
      expected_week: weekly.week,
    });
    act(() => {
      now++;
      for (const listener of listeners) listener();
    });
    expect(store.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'trials-advisor-panel' }),
    ).toHaveLength(0);
    click('挑战');
    expect(onTrial).toHaveBeenCalledTimes(4);
  });

  test('历练入口能打开周天进度缺失的旧快照，未知通关状态不提交挑战', async () => {
    const store = makeStore({
      hero: makeHero({
        weekly: {
          week: '2026-W45',
          trials: [{ kind: 'combat', sign: 'future' }],
        },
      }),
    });
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    const dock = rendered.root.findByProps({
      'data-testid': 'journey-action-trials',
    });
    expect(
      dock.findAllByProps({
        className: 'jn-dock-badge is-urgent na-tabular-nums',
      }),
    ).toHaveLength(0);
    act(() => dock.props.onClick());
    const card = rendered.root.findByProps({
      className: 'jn-detail jn-trial is-combat',
    });
    expect(card.findByProps({ className: 'jn-team' })).toBeDefined();
    expect(
      card.findAllByType('button').find((b) => b.children.includes('挑战'))
        .props.disabled,
    ).toBe(true);
  });

  test('星渊塔复盘在倒计时和历练心跳时保持静止，跨周隐藏旧快照', () => {
    const store = makeStore();
    const hero = store.heroState.hero;
    let now = hero.tower.ends - 3;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const panel = () =>
      wrap(
        store,
        <WendaoClockContext.Provider value={clock}>
          <TowerPanel
            info={{ ...store.info.journey, balance: now }}
            hero={{ ...hero, now, exp: hero.exp + now - store.now }}
            onRefresh={store.syncTravelHero}
          />
        </WendaoClockContext.Provider>,
      );
    act(() => {
      rendered = create(panel());
    });
    const advisor = rendered.root.findByProps({
      'data-testid': 'tower-advisor',
    });
    const toggle = advisor.findByType('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const report = advisor.findByProps({
      'data-testid': 'tower-advisor-report',
    });
    const initial = report.props;
    for (let i = 0; i < 3; i++) {
      act(() => {
        now++;
        for (const listener of listeners) listener();
        rendered.update(panel());
      });
      if (now < hero.tower.ends) expect(report.props).toBe(initial);
    }
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'tower-advisor' }),
    ).toHaveLength(0);
    expect(store.syncTravelHero).toHaveBeenCalledTimes(1);
  });

  test('星渊塔复盘与挑战只计实际选中且仍空闲的随行，忽略异常条目和陈旧阶梯', () => {
    const store = makeStore();
    const hero = store.heroState.hero;
    const onChallenge = mock(() => {});
    const ally = {
      id: 8,
      name: [0, 0, 0],
      element: 0,
      realm: 2,
      layer: 1,
      damage_pct: 5,
      hp: 9,
    };
    const tower = {
      ...hero.tower,
      ladder: [
        null,
        { floor: '5' },
        { floor: 5, enemies: ['constructor'], hp: 'bad' },
      ],
    };
    const panel = (ready) =>
      wrap(
        store,
        <TowerPanel
          info={store.info.journey}
          hero={{
            ...hero,
            tower,
            fight_max_hp: 140,
            companions: [
              null,
              { id: 9, ready: 'true', name: {} },
              { ...ally, ready },
            ],
          }}
          onChallenge={onChallenge}
        />,
      );
    act(() => {
      rendered = create(panel(true));
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    act(() => byId('tower-advisor').findByType('button').props.onClick());
    const stats = () =>
      byId('tower-advisor-report')
        .findAllByType('b')
        .map((node) => node.children.join(''));
    expect(stats()).toEqual(['+0%', '1', '165']);
    expect(
      byId('tower-preview')
        .findAllByType('span')
        .some((node) => node.children.includes('生命 ×287% · 伤害 ×207%')),
    ).toBe(true);
    act(() =>
      rendered.root.findByProps({ className: 'jn-member' }).props.onClick(),
    );
    expect(stats()).toEqual(['+5%', '1', '174']);
    act(() => byId('tower-challenge-btn').props.onClick());
    expect(onChallenge).toHaveBeenLastCalledWith([8]);
    act(() => rendered.update(panel(false)));
    expect(stats()).toEqual(['+0%', '1', '165']);
    act(() => byId('tower-challenge-btn').props.onClick());
    expect(onChallenge).toHaveBeenLastCalledWith([]);
  });

  test('星渊塔异常层号禁止挑战，满层仍能领取本周已达标的宝箱', () => {
    const store = makeStore();
    const hero = store.heroState.hero;
    const actHero = mock(() => {});
    const panel = (tower) =>
      wrap(
        store,
        <TowerPanel
          info={store.info.journey}
          hero={{ ...hero, tower }}
          act={actHero}
        />,
      );
    act(() => {
      rendered = create(
        panel({
          ...hero.tower,
          floor: '4',
          best_floor: -1,
          can_jump: 'true',
          affixes: 'invalid',
          ladder: {},
        }),
      );
    });
    for (const id of ['tower-jump', 'tower-preview', 'tower-challenge-btn'])
      expect(rendered.root.findAllByProps({ 'data-testid': id })).toHaveLength(
        0,
      );
    act(() =>
      rendered.update(
        panel({
          unlocked: true,
          week: '2026-W52',
          completed: true,
          floor: Number('368934881474191029'),
          milestones: [
            {
              tier: 3,
              floor: 5,
              claimed: false,
              claimable: true,
              exp: 'invalid',
            },
          ],
        }),
      ),
    );
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'tower-challenge-btn' }),
    ).toHaveLength(0);
    const box = rendered.root.findByProps({
      'data-testid': 'tower-milestone-3',
    });
    expect(box.props.disabled).toBeFalsy();
    act(() => box.props.onClick());
    expect(actHero).toHaveBeenCalledWith('tower_milestone_claim', {
      tier: 3,
      expected_week: '2026-W52',
    });
  });

  test('星渊塔首通满包预警严格区分 39/40、40/40，并禁止从已通关层误开战', async () => {
    const store = makeStore();
    const onChallenge = mock(() => {});
    const info = store.info.journey;
    const bag = Array.from({ length: 39 }, (_, id) => ({ id }));
    const mountTower = (gearBag) => {
      rendered = create(
        wrap(
          store,
          <TowerPanel
            info={info}
            hero={makeHero({ gear_bag: gearBag })}
            now={store.now}
            busy={false}
            onChallenge={onChallenge}
          />,
        ),
      );
    };

    await act(async () => mountTower(bag));
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'tower-first-clear-bag-warning',
      }),
    ).toHaveLength(0);

    await act(async () => {
      rendered.unmount();
      mountTower([...bag, { id: 39 }]);
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'tower-first-clear-bag-warning',
      }),
    ).toHaveLength(1);

    const doneRung = rendered.root
      .findAllByType('button')
      .find((button) => button.props['aria-label'] === '第 4 层');
    await act(async () => doneRung.props.onClick());
    const challengeBtn = rendered.root.findByProps({
      'data-testid': 'tower-challenge-btn',
    });
    expect(challengeBtn.props.children).toBe('切回第 5 层');
    await act(async () => challengeBtn.props.onClick());
    expect(onChallenge).not.toHaveBeenCalled();
    expect(
      rendered.root.findByProps({ 'data-testid': 'tower-challenge-btn' }).props
        .children,
    ).toBe('挑战第 5 层');
  });

  test('抚灵只列实收亲密、成长与瓶颈前的零星修为，旧修为事件仍按整数显示', () => {
    const summary = heroEventLines(
      [
        { k: 'hero_beast_pet', s: 'gui', v: 1, n: 1, exp: 3 },
        { k: 'hero_exp', exp: 0.5 },
        { k: 'hero_beast_pet', s: 'hu', v: 2 },
        { k: 'hero_exp', n: 10 },
      ],
      i18n.t,
      {},
      {},
    );
    expect(summary.gains).toEqual([
      '亲密 +1',
      '灵兽经验 +3',
      `修为 +${(0.5).toLocaleString()}`,
      '修为 +10',
    ]);
  });

  test('灵兽觉醒流水显示种类、编号与新阶数，未知事件和种类不泄露标识', () => {
    const summary = heroEventLines(
      [
        { k: 'res', s: 'stone', n: -1200 },
        { k: 'hero_essence', n: -80 },
        { k: 'rare', s: 'zhuguo', n: -1 },
        { k: 'hero_beast_awaken', s: 'baihu', n: 1, v: 17 },
        { k: 'hero_beast_awaken', s: 'future_kind', n: 3, v: 8 },
        { k: 'hero_future_event', s: 'future_kind' },
      ],
      i18n.t,
      {},
      { resources: { stone: '灵石' }, rares: { zhuguo: '朱果' } },
    );
    expect(summary.lines).toEqual([
      '白虎（#17）觉醒至 1 阶',
      '未知灵兽（#8）觉醒至 3 阶',
    ]);
    expect(summary.gains).toEqual([
      `灵石 -${(1200).toLocaleString()}`,
      '朱果 -1',
      '器魂 -80',
    ]);
  });

  test('heroEventLines 汇总星渊塔、满包熔炼、聚宝盆、批量熔炼与散功事件且器魂不重复', () => {
    const summary = heroEventLines(
      [
        { k: 'hero_tower', n: 5, v: 1 },
        { k: 'hero_essence', n: 32 },
        { k: 'hero_gear_overflow', s: 'robe', n: 17, v: 2 },
        { k: 'hero_essence', n: 17 },
        { k: 'basin', n: 0, v: 0 },
        { k: 'batch_dismantle', n: 2, v: 0 },
        { k: 'meridian_reset', n: 9 },
      ],
      i18n.t,
      {},
      {},
    );
    expect(summary.gains).toEqual(['器魂 +49']);
    const lines = summary.lines.join(' · ');
    expect(lines).toContain('星渊塔 · 第 5 层首领通关');
    expect(lines).toContain('行囊已满');
    expect(lines).toContain('聚宝盆收取灵石 +0');
    expect(lines).toContain('批量熔炼 2 件法器，获得器魂 +0');
    expect(lines).toContain('散功重修，返还器魂 +9');
  });

  test('Journey 支持从操作栏与 focus tab 打开星渊无尽塔抽屉', async () => {
    const store = makeStore({
      focus: { part: 'journey', tab: 'tower', seq: 9 },
    });
    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-sheet',
        'data-sheet-id': 'journey-tower',
      }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'tower-panel' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findByProps({ className: 'wd-tseal-toggle' }).props[
        'aria-expanded'
      ],
    ).toBe(false);
  });

  test.each([
    ['未解锁', undefined],
    ['仅返回层数', { unlocked: true, floor: 0 }],
  ])(
    '无尽塔%s时可独立推演九宫，心跳保留选牌，战斗中禁止提交',
    async (_, tower) => {
      const initial = [1, 8, 3, 6, 7, 5, 4, 9, 2];
      const get = mock(async () => ({
        data: {
          day: '2026-12-25',
          initial,
          par: 3,
          done: false,
          solves: 0,
          milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
        },
      }));
      const post = mock();
      const onRefresh = mock();
      const panel = (now, battle) => (
        <I18nextProvider i18n={i18n}>
          <TowerPanel
            hero={{ now, tower, battle }}
            sealApi={{ get, post }}
            onRefresh={onRefresh}
          />
        </I18nextProvider>
      );
      const errors = spyOn(console, 'error');
      let tree;
      try {
        act(() => {
          tree = create(panel(100));
        });
        expect(get).not.toHaveBeenCalled();
        await act(async () =>
          tree.root
            .findByProps({ className: 'wd-tseal-toggle' })
            .props.onClick(),
        );
        const cell = tree.root.findByProps({ 'data-cell': 1 });
        act(() => cell.props.onClick());
        const selected = cell.props;
        expect(selected['aria-pressed']).toBe(true);
        act(() => tree.update(panel(101)));
        expect(cell.props).toBe(selected);
        act(() => tree.update(panel(102, { active: true })));
        expect(cell.props.disabled).toBe(true);
        const submit = tree.root.findByProps({ className: 'wd-tseal-submit' });
        expect(submit.props.disabled).toBe(true);
        act(() => tree.update(panel(103)));
        expect(submit.props.disabled).toBe(false);
        expect(cell.props['aria-pressed']).toBe(true);
        expect(get).toHaveBeenCalledTimes(1);
        expect(post).not.toHaveBeenCalled();
        expect(onRefresh).not.toHaveBeenCalled();
        expect(errors.mock.calls.flat().join(' ')).not.toContain('same key');
      } finally {
        errors.mockRestore();
        act(() => tree?.unmount());
      }
      expect(get.mock.calls[0][2].signal.aborted).toBe(true);
    },
  );
});

test('群峰观澜默认读盘只认自有的数值 401，不执行响应访问器', async () => {
  const { API } = await import('../../../../helpers');
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  const get = spyOn(API, 'get');
  const status = mock(() => 401);
  const read = () =>
    dailyPuzzleApi.get('/api/game/wendao/peak-sight', (k) => k);
  try {
    for (const error of [
      Object.create({ response: { status: 401 } }),
      { response: Object.create({ status: 401 }) },
      { response: Object.defineProperty({}, 'status', { get: status }) },
      { response: { status: '401' } },
    ]) {
      get.mockRejectedValueOnce(error);
      expect((await read()).network).toBe(true);
    }
    expect(status).not.toHaveBeenCalled();
    get.mockRejectedValueOnce({ response: { status: 401 } });
    expect(await read()).toEqual({ auth: true });
  } finally {
    get.mockRestore();
  }
});

test.each(['get', 'post'])(
  '群峰观澜默认 %s 不接收继承的成功标记、盘面或访问器',
  async (method) => {
    const { API } = await import('../../../../helpers');
    const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
    const send = spyOn(API, method);
    const data = { day: '2026-12-31' };
    const getter = mock(() => data);
    const success = { success: true, data };
    const url = '/api/game/wendao/peak-sight';
    const request = () =>
      dailyPuzzleApi[method](url, method === 'get' ? (k) => k : {});
    try {
      for (const response of [
        Object.create({ data: success }),
        { data: Object.assign(Object.create({ success: true }), { data }) },
        { data: Object.assign(Object.create({ data }), { success: true }) },
        {
          data: Object.defineProperty({ success: true }, 'data', {
            get: getter,
          }),
        },
      ]) {
        send.mockResolvedValueOnce(response);
        expect((await request()).data).toBeUndefined();
      }
      expect(getter).not.toHaveBeenCalled();
      send.mockResolvedValueOnce({ data: success });
      expect(await request()).toEqual({ data });
    } finally {
      send.mockRestore();
    }
  },
);
