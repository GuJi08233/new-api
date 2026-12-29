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
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from 'bun:test';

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
    const Button = ({ children, onClick, disabled, loading, ...props }) => (
      <button
        type='button'
        data-testid={props['data-testid']}
        aria-label={props['aria-label']}
        onClick={onClick}
        disabled={disabled || loading}
      >
        {children}
      </button>
    );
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
    const Tabs = ({ children }) => <div>{children}</div>;
    Tabs.TabPane = ({ children }) => <div>{children}</div>;
    const Radio = ({ children, value }) => (
      <label>
        <input type='radio' value={value} readOnly />
        {children}
      </label>
    );
    Radio.Group = ({ children }) => <div>{children}</div>;
    return {
      Avatar: () => null,
      Badge: ({ children }) => <span>{children}</span>,
      Banner: ({ description, children }) => (
        <div>
          {description}
          {children}
        </div>
      ),
      Button,
      Card: ({ children }) => <div>{children}</div>,
      Checkbox: ({ children, checked, onChange }) => (
        <label>
          <input
            type='checkbox'
            checked={Boolean(checked)}
            onChange={(e) =>
              onChange?.({ target: { checked: e.target.checked } })
            }
          />
          {children}
        </label>
      ),
      Collapse,
      ConfigProvider: ({ children }) => <>{children}</>,
      Divider: () => <hr />,
      Dropdown,
      Empty: ({ description }) => <div>{description}</div>,
      Input: (props) => <input {...props} />,
      InputNumber: (props) => <input type='number' {...props} />,
      Modal: ({ visible, children }) =>
        visible ? <div>{children}</div> : null,
      Pagination: () => null,
      Popover: ({ children }) => <>{children}</>,
      Progress: () => null,
      Radio,
      RadioGroup: Radio.Group,
      Select,
      Spin: ({ children }) => <div>{children}</div>,
      Switch: () => null,
      TabPane: Tabs.TabPane,
      Table: () => null,
      Tabs,
      Tag: ({ children }) => <span>{children}</span>,
      Toast: {
        info: () => {},
        success: () => {},
        warning: () => {},
        error: () => {},
      },
      Tooltip: ({ children }) => <>{children}</>,
      Typography: { Text: ({ children }) => <span>{children}</span> },
    };
  });
  globalThis[flag] = true;
}

let postOnceSpy = mock(async () => ({ data: {} }));
let gameGetSpy = mock(async () => ({ data: {} }));

let CodexPanel;
let RoadPanel;
let TopHud;
let MapPanel;
let RankingsPanel;
let MySparProfileCard;
let WendaoContext;
let DungeonTextProvider;
let SectTextProvider;
let i18n;

beforeAll(async () => {
  ensureSemiMock();
  mock.module('../../../helpers', () => ({
    showError: () => {},
    API: {
      get: async (url) => {
        const res = await gameGetSpy(url);
        return { data: { success: true, data: res?.data ?? {} } };
      },
      post: async (url, body) => {
        const { request_id: _rid, ...rest } = body || {};
        const res = await postOnceSpy(url, rest);
        return { data: { success: true, data: res?.data ?? {} } };
      },
    },
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  mock.module('../common/sound', () => ({
    playSound: () => {},
  }));
  mock.module('../common/effects', () => ({
    useStageTheme: () => 'light',
    AnimatedBalance: ({ value }) => <span>{value}</span>,
    SoundToggle: () => <button type='button' aria-label='sound' />,
    WinBanner: () => null,
    announceWin: () => {},
    celebrate: () => {},
    setCelebrateContainer: () => {},
  }));
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  const storeMod = await import('./store');
  WendaoContext = storeMod.WendaoContext;
  CodexPanel = (await import('./CodexPanel')).default;
  RoadPanel = (await import('./RoadPanel')).default;
  TopHud = (await import('./TopHud')).default;
  MapPanel = (await import('./journey/MapPanel')).default;
  const rankingsMod = await import('./RankingsPanel');
  RankingsPanel = rankingsMod.default;
  MySparProfileCard = rankingsMod.MySparProfileCard;
  DungeonTextProvider = (await import('../dungeon/parts')).DungeonTextProvider;
  SectTextProvider = (await import('../sect/parts')).SectTextProvider;
});

beforeEach(() => {
  postOnceSpy = mock(async () => ({ data: {} }));
  gameGetSpy = mock(async () => ({ data: {} }));
});

afterEach(() => {
  postOnceSpy.mockReset();
  gameGetSpy.mockReset();
});

const makeAchieveOverview = () => ({
  total: 50,
  done: 3,
  claimed: 1,
  unclaimed: 2,
  titles: ['seal_forger'],
  items: [
    {
      id: 'j_first_win',
      category: 'journey',
      done: true,
      claimed: false,
      progress: 1,
      target: 1,
      reward: { stone: 120, herb: 60 },
      title: '',
    },
    {
      id: 'j_reseal',
      category: 'journey',
      done: true,
      claimed: true,
      claimed_at: 1700000000,
      progress: 1,
      target: 1,
      reward: { stone: 2000, rep: 120 },
      pills: { marrow: 1 },
      title: 'seal_forger',
    },
    {
      id: 'c_forge_spirit',
      category: 'cave',
      done: true,
      claimed: false,
      progress: 1,
      target: 1,
      reward: { stone: 500, ore: 300 },
      essence: 60,
      title: '',
    },
    {
      id: 'a_rift_floor3',
      category: 'abyss',
      done: false,
      claimed: false,
      progress: 1,
      target: 3,
      reward: { stone: 2000, ore: 800 },
      rare: { lingzhi: 1 },
      title: 'rift_breaker',
    },
  ],
});

const makeRoadView = () => ({
  month: '2026-12',
  points: 350,
  max_points: 1000,
  tier: 3,
  best_tier: 3,
  claimed: 1,
  claimable: 2,
  tiers: Array.from({ length: 10 }, (_, idx) => ({
    tier: idx,
    points: (idx + 1) * 100,
    reward: { stone: 300 + idx * 100 },
    essence: idx > 0 ? 30 + idx * 10 : 0,
    gear_drop: idx === 9,
    unlocked: idx < 3,
    claimed: idx === 0,
  })),
});

const makeContext = (overrides = {}) => ({
  heroState: {
    loaded: true,
    loading: false,
    error: '',
    res: { stone: 9000, herb: 1000, ore: 800, rep: 200 },
    hero: {
      class: 'ranger',
      realm: 4,
      layer: 9,
      exp: 0,
      need: 1000,
      rate: 100,
      now: 1700000000,
      steps_open: true,
      steps: 50,
      title: 'seal_forger',
      achieves: makeAchieveOverview(),
      road: makeRoadView(),
      keys: {},
      nodes: {},
      open: [],
      ready: {},
    },
  },
  sectState: { sect: null },
  balance: 0,
  agenda: { todos: [] },
  now: 1700000000,
  openSheet: mock(() => {}),
  patchState: mock(() => {}),
  syncTravelHero: mock(async () => {}),
  refreshAgenda: mock(() => {}),
  notify: mock(() => {}),
  triggerCelebrate: mock(() => {}),
  hasActiveRules: false,
  exitToGames: mock(() => {}),
  ...overrides,
});

const wrap = (ctx, node) => (
  <I18nextProvider i18n={i18n}>
    <WendaoContext.Provider value={ctx}>{node}</WendaoContext.Provider>
  </I18nextProvider>
);

describe('仙途图鉴与归墟海先行篇前端交互', () => {
  test('TopHud 显示当前佩戴称号印记与未领图鉴红点，点击可打开图鉴抽屉', () => {
    const ctx = makeContext();
    let renderer;
    act(() => {
      renderer = create(wrap(ctx, <TopHud />));
    });

    const titleNode = renderer.root.findByProps({
      'data-testid': 'wendao-hud-title',
    });
    expect(titleNode.children.join('')).toBe('重铸封印');

    const badge = renderer.root.findByProps({
      'data-testid': 'wendao-hud-codex-badge',
    });
    expect(badge.children.join('')).toBe('2');

    const codexBtn = renderer.root.findByProps({
      'data-testid': 'wendao-hud-codex',
    });
    act(() => {
      codexBtn.props.onClick();
    });
    expect(ctx.openSheet).toHaveBeenCalledWith('codex');

    const roadBadge = renderer.root.findByProps({
      'data-testid': 'wendao-hud-road-badge',
    });
    expect(roadBadge.children.join('')).toBe('2');

    const roadBtn = renderer.root.findByProps({
      'data-testid': 'wendao-hud-road',
    });
    act(() => {
      roadBtn.props.onClick();
    });
    expect(ctx.openSheet).toHaveBeenCalledWith('road');
  });

  test('RoadPanel 渲染 10 档免费月度通行证，支持单档领取与一键领取全部已达档位', async () => {
    const ctx = makeContext();
    postOnceSpy = mock(async (_url, body) => ({
      data: {
        hero: ctx.heroState.hero,
        events: [{ k: 'road_claim', n: body.index === -1 ? 2 : 1 }],
      },
    }));

    let renderer;
    act(() => {
      renderer = create(wrap(ctx, <RoadPanel />));
    });

    const tierItems = renderer.root
      .findByProps({ 'data-testid': 'road-tier-list' })
      .findAll((n) => n.type === 'li');
    expect(tierItems).toHaveLength(10);

    // 单档领取第 2 档 (index = 1)
    const claimTier1 = renderer.root.findByProps({
      'data-testid': 'road-claim-1',
    });
    await act(async () => {
      await claimTier1.props.onClick();
    });
    expect(postOnceSpy).toHaveBeenCalledWith('/api/game/wendao/hero/action', {
      action: 'claim_road',
      expected_month: '2026-12',
      index: 1,
    });
    expect(ctx.patchState).toHaveBeenCalled();

    // 一键领取全部已达档位 (index = -1)
    const claimAllBtn = renderer.root.findByProps({
      'data-testid': 'road-claim-all',
    });
    await act(async () => {
      await claimAllBtn.props.onClick();
    });
    expect(postOnceSpy).toHaveBeenCalledWith('/api/game/wendao/hero/action', {
      action: 'claim_road',
      expected_month: '2026-12',
      index: -1,
    });
    expect(ctx.triggerCelebrate).toHaveBeenCalled();
  });

  test('仙途图鉴解析全部 50 项里程碑和 43 个称号，展示圣兽觉醒称号说明', () => {
    // SaveSchema 23 的图鉴视图标识，独立于前端文案表。
    const specs = [
      ['j_first_win', 'journey', ''],
      ['j_qinglan_lamp', 'journey', 'lamp_keeper'],
      ['j_golden_core', 'journey', 'golden_core'],
      ['j_reseal', 'journey', 'seal_forger'],
      ['j_steps_10', 'journey', 'steadfast_heart'],
      ['j_steps_50', 'journey', 'clear_conscience'],
      ['j_guixu_stele', 'journey', 'guixu_pioneer'],
      ['void_ascend', 'journey', 'void_ascender'],
      ['gx_throne', 'journey', 'star_walker'],
      ['tower_floor_5', 'journey', 'spire_scout'],
      ['tower_floor_15', 'journey', 'spire_warden'],
      ['road_tier_5', 'journey', 'dao_devotee'],
      ['leviathan_slayer', 'journey', 'tide_vanquisher'],
      ['body_merge', 'journey', 'body_sovereign'],
      ['star_emperor', 'journey', 'primordial_dao'],
      ['c_forge_spirit', 'cave', ''],
      ['c_forge_immortal', 'cave', 'immortal_smith'],
      ['c_element_set', 'cave', 'element_master'],
      ['c_elixir_high', 'cave', 'pill_sage'],
      ['c_beast_evolve', 'cave', 'beast_tamer'],
      ['gear_enhance5', 'cave', 'divine_smith'],
      ['meridian_open', 'cave', 'meridian_initiate'],
      ['meridian_master', 'cave', 'meridian_master'],
      ['beast_dex_3', 'cave', 'beast_walker'],
      ['beast_dex_all', 'cave', 'beast_sovereign'],
      ['beast_awaken', 'cave', 'beast_shaper'],
      ['beast_awaken_max', 'cave', 'beast_ascendant'],
      ['build_preset', 'cave', 'myriad_dao'],
      ['gear_enchant', 'cave', 'rune_artisan'],
      ['cave_themes', 'cave', 'sanctum_lord'],
      ['gear_ascend', 'cave', 'immortal_forger'],
      ['cave_realm_cap', 'cave', 'sanctum_apex'],
      ['w_five_regions', 'world', 'realm_walker'],
      ['w_contract_done', 'world', ''],
      ['w_arms_collector', 'world', 'armory_sage'],
      ['w_weekly_triumph', 'world', ''],
      ['tide_traveler', 'world', 'tide_observer'],
      ['world_explorer', 'world', 'realm_wanderer'],
      ['s_found_sect', 'sect', 'sect_founder'],
      ['s_appoint_officer', 'sect', ''],
      ['s_chronicle', 'sect', 'chronicler'],
      ['s_alliance_raid', 'sect', ''],
      ['s_outpost_lineage', 'sect', 'lineage_keeper'],
      ['arena_season', 'sect', 'sword_champion'],
      ['grand_array', 'sect', 'array_grandmaster'],
      ['expedition_clear', 'sect', 'expedition_marshal'],
      ['a_rift_floor1', 'abyss', ''],
      ['a_rift_floor2', 'abyss', 'rift_walker'],
      ['a_rift_floor3', 'abyss', 'rift_breaker'],
      ['rift_tribulation', 'abyss', 'tribulation_walker'],
    ];
    const items = specs.map(([id, category, title]) => ({
      id,
      category,
      title,
      done: true,
      claimed: true,
    }));
    const titles = items.map((item) => item.title).filter(Boolean);
    const ctx = makeContext();
    ctx.heroState.hero.achieves = { items, titles, total: items.length };
    ctx.heroState.hero.title = 'beast_ascendant';
    let renderer;
    act(() => {
      renderer = create(wrap(ctx, <CodexPanel />));
    });

    const root = renderer.root;
    const cards = root.findAllByType('li');
    expect(cards).toHaveLength(50);
    for (const card of cards) {
      const name = card.findByType('strong').children.join('');
      const desc = card.findByType('p').children.join('');
      expect(name).toMatch(/\p{Script=Han}/u);
      expect(desc).toMatch(/\p{Script=Han}/u);
    }
    expect(titles).toHaveLength(43);
    for (const title of titles) {
      const chip = root.findByProps({ 'data-testid': `codex-title-${title}` });
      expect(chip.findByType('span').children.join('')).toMatch(
        /\p{Script=Han}/u,
      );
    }
    for (const [id, name, title] of [
      ['beast_awaken', '圣兽初醒', '化形师'],
      ['beast_awaken_max', '觉醒圆满', '万兽天尊'],
    ]) {
      const card = root.findByProps({ 'data-testid': `codex-item-${id}` });
      expect(card.findByType('strong').children.join('')).toBe(name);
      expect(
        card
          .findByProps({ className: 'wd-codex-title-badge' })
          .children.join(''),
      ).toBe(`称号 · ${title}`);
    }
    expect(
      root.findByProps({ className: 'wd-codex-hint' }).children.join(''),
    ).toBe('与圣兽同修，令其觉醒之力臻于圆满。');
    act(() => renderer.unmount());
  });

  test('图鉴过滤异常奖励，切换分类和展开顾问不会再读快照 getter', () => {
    const ctx = makeContext();
    const { achieves } = ctx.heroState.hero;
    const active = mock(() => {
      throw new Error('bad title');
    });
    Object.defineProperty(ctx.heroState.hero, 'title', { get: active });
    const bad = mock(() => {
      throw new Error('bad reward');
    });
    const stone = mock(() => 120);
    const reward = Object.create({ herb: 999999 });
    Object.defineProperties(reward, {
      stone: { get: stone },
      ore: { get: bad },
      rep: { value: Symbol() },
    });
    const row = achieves.items[0];
    const pills = mock(() => ({ marrow: 2, constructor: 9 }));
    Object.defineProperties(row, {
      reward: { value: reward },
      pills: { get: pills },
      rare: { value: new Proxy({}, { ownKeys: bad }) },
      essence: { value: Infinity },
    });
    const tree = create(wrap(ctx, <CodexPanel />));
    try {
      const find = (id) => tree.root.findByProps({ 'data-testid': id });
      for (const id of [
        'codex-overview-advisor-toggle',
        'codex-tab-cave',
        'codex-tab-all',
      ]) {
        act(() => find(id).props.onClick());
      }
      const chips = find('codex-item-j_first_win').findAllByProps({
        className: 'wd-codex-reward-chip na-tabular-nums',
      });
      expect(chips.map((chip) => chip.children.join(''))).toEqual([
        expect.stringContaining('+120'),
        expect.stringContaining('×2'),
      ]);
      for (const get of [bad, stone, pills, active])
        expect(get).toHaveBeenCalledTimes(1);
    } finally {
      act(() => tree.unmount());
    }
  });

  test('CodexPanel 支持分类筛选、一键领取奖励并切换佩戴称号', async () => {
    const ctx = makeContext();
    postOnceSpy = mock(async (_url, body) => ({
      data: {
        hero: {
          ...ctx.heroState.hero,
          title:
            body.action === 'set_title' ? body.item : ctx.heroState.hero.title,
        },
      },
    }));

    let renderer;
    act(() => {
      renderer = create(wrap(ctx, <CodexPanel />));
    });

    // 默认「全部」包含 4 条样例记录，可领取排在最前
    const listBefore = renderer.root
      .findByProps({ 'data-testid': 'codex-milestone-list' })
      .findAll((n) => n.type === 'li');
    expect(listBefore).toHaveLength(4);
    expect(listBefore[0].props['data-testid']).toBe('codex-item-j_first_win');

    // 切换到「洞府」分类
    const caveTab = renderer.root.findByProps({
      'data-testid': 'codex-tab-cave',
    });
    act(() => {
      caveTab.props.onClick();
    });
    const caveItems = renderer.root
      .findByProps({ 'data-testid': 'codex-milestone-list' })
      .findAll((n) => n.type === 'li');
    expect(caveItems).toHaveLength(1);
    expect(caveItems[0].props['data-testid']).toBe('codex-item-c_forge_spirit');

    // 点击领取洞府里程碑
    const claimBtn = renderer.root.findByProps({
      'data-testid': 'codex-claim-c_forge_spirit',
    });
    await act(async () => {
      await claimBtn.props.onClick();
    });
    expect(postOnceSpy).toHaveBeenCalledWith('/api/game/wendao/hero/action', {
      action: 'claim_achieve',
      item: 'c_forge_spirit',
    });
    expect(ctx.patchState).toHaveBeenCalled();

    // 点击卸下称号（恢复默认）
    const clearBtn = renderer.root.findByProps({
      'data-testid': 'codex-title-clear',
    });
    await act(async () => {
      await clearBtn.props.onClick();
    });
    expect(postOnceSpy).toHaveBeenCalledWith('/api/game/wendao/hero/action', {
      action: 'set_title',
      item: '',
    });
  });

  test('图鉴只读取主角自己的道号与佩戴字段，损坏字段不影响旧称号', () => {
    const ctx = makeContext();
    const hero = ctx.heroState.hero;
    const rows = [
      { id: 'dao_initiate', progress: 1, target: 1, unlocked: true },
    ];
    const broken = mock(() => {
      throw Error('unavailable title');
    });
    Object.defineProperty(hero, 'dao_titles', { get: broken });
    const renderer = create(wrap(ctx, <CodexPanel />));
    const active = () =>
      renderer.root.findByProps({ 'data-testid': 'codex-active-title' })
        .children;
    expect(active()).toEqual(['重铸封印']);
    expect(broken).toHaveBeenCalledTimes(1);
    expect(renderer.root.findAllByType('article')).toHaveLength(0);
    const next = { ...hero, dao_titles: rows };
    Object.defineProperty(next, 'title', { get: broken });
    // The store publishes a new provider value whenever heroState changes.
    ctx.heroState = { ...ctx.heroState, hero: next };
    act(() => renderer.update(wrap({ ...ctx }, <CodexPanel />)));
    expect(broken).toHaveBeenCalledTimes(2);
    expect(active()).toEqual(['未佩戴（沿用默认）']);
    expect(renderer.root.findByProps({ 'aria-pressed': false })).toBeDefined();
    for (const title of ['__proto__', 'unknown', ['dao_initiate']]) {
      ctx.heroState = {
        ...ctx.heroState,
        hero: Object.assign(Object.create({ dao_titles: rows }), {
          ...hero,
          title,
        }),
      };
      act(() => renderer.update(wrap({ ...ctx }, <CodexPanel />)));
      expect(active()).toEqual(['未佩戴（沿用默认）']);
      expect(renderer.root.findAllByType('article')).toHaveLength(0);
    }
    ctx.heroState = Object.defineProperty({ loaded: true }, 'hero', {
      get: broken,
    });
    act(() => renderer.update(wrap({ ...ctx }, <CodexPanel />)));
    expect(broken).toHaveBeenCalledTimes(3);
    expect(renderer.root.findByType('p').children).toEqual([
      '选定道途踏入仙途后，即可开启仙途图鉴与称号',
    ]);
    renderer.unmount();
  });

  test('CodexPanel 佩戴或卸下成就碑道号均发送 equip_title，并回写主角', async () => {
    const ctx = makeContext();
    const id = 'dao_initiate';
    ctx.heroState.hero.dao_titles = [
      { id, progress: 1, target: 1, unlocked: true },
    ];
    postOnceSpy = mock(async (_url, { title }) => ({
      data: { hero: { ...ctx.heroState.hero, title } },
    }));
    const renderer = create(wrap(ctx, <CodexPanel />));
    for (const title of [id, '']) {
      const button = renderer.root.findByProps({ 'aria-pressed': !title });
      await act(async () => {
        await button.props.onClick();
      });
      expect(postOnceSpy).toHaveBeenLastCalledWith(
        '/api/game/wendao/hero/action',
        { action: 'equip_title', title },
      );
      const [data] = ctx.patchState.mock.calls.at(-1);
      expect(data.hero.title).toBe(title);
      ctx.heroState = { ...ctx.heroState, ...data };
      act(() => renderer.update(wrap({ ...ctx }, <CodexPanel />)));
    }
    renderer.unmount();
  });

  test('重放旧佩戴请求时同步最新称号，不提示已佩戴过期道号', async () => {
    const ctx = makeContext();
    ctx.heroState.hero.dao_titles = [
      { id: 'dao_initiate', progress: 1, target: 1, unlocked: true },
    ];
    const current = {
      replayed: true,
      hero: {
        ...ctx.heroState.hero,
        title: 'dao_roamer',
        dao_titles: [
          ...ctx.heroState.hero.dao_titles,
          { id: 'dao_roamer', progress: 9, target: 9, unlocked: true },
        ],
      },
    };
    postOnceSpy = mock(async () => ({ data: current }));
    const renderer = create(wrap(ctx, <CodexPanel />));
    await act(async () => {
      await renderer.root.findByProps({ 'aria-pressed': false }).props.onClick();
    });
    expect(ctx.patchState).toHaveBeenCalledWith(current);
    expect(ctx.notify).not.toHaveBeenCalled();
    renderer.unmount();
  });

  test('MapPanel 在第五章后独立渲染归墟海先行篇子图层，不污染第五章主线分母，且展示问心登顶共鸣徽记', () => {
    const info = {
      chapters: 5,
      companion_max: 2,
      nodes: [
        {
          id: 'c5_boss',
          chapter: 4,
          kind: 'boss',
          requires: [],
          enemies: ['patriarch'],
          scale: [120, 105],
          exp: 1000,
          first: {},
          repeat: {},
        },
        {
          id: 'c5_epilogue',
          chapter: 4,
          kind: 'story',
          requires: ['c5_boss'],
          exp: 0,
          first: {},
          repeat: {},
        },
        {
          id: 'gx_letter',
          chapter: 4,
          kind: 'story',
          side: 'guixu_sea',
          requires: ['c5_epilogue'],
          exp: 0,
          first: { stone: 800 },
          repeat: {},
        },
        {
          id: 'gx_tide',
          chapter: 4,
          kind: 'combat',
          side: 'guixu_sea',
          requires: ['gx_letter'],
          enemies: ['abyss_guard', 'void_walker'],
          scale: [132, 115],
          exp: 400,
          first: { stone: 3200 },
          repeat: {},
        },
        {
          id: 'gx_beacon',
          chapter: 4,
          kind: 'elite',
          side: 'guixu_sea',
          requires: ['gx_tide'],
          enemies: ['soul_lord'],
          scale: [132, 120],
          exp: 1000,
          first: { stone: 7500 },
          repeat: {},
        },
        {
          id: 'gx_warden',
          chapter: 4,
          kind: 'boss',
          side: 'guixu_sea',
          requires: ['gx_beacon'],
          enemies: ['array_warden'],
          scale: [122, 105],
          exp: 2500,
          first: { stone: 18000 },
          repeat: {},
        },
        {
          id: 'gx_stele',
          chapter: 4,
          kind: 'story',
          side: 'guixu_sea',
          requires: ['gx_warden'],
          exp: 0,
          first: { stone: 6000 },
          repeat: {},
          options: [
            { key: 'inscribe', reward: { stone: 3000 } },
            { key: 'preserve', reward: { herb: 2500 } },
          ],
        },
        {
          id: 'gx_trench',
          chapter: 5,
          kind: 'combat',
          side: 'guixu_sea',
          requires: ['gx_stele'],
          enemies: ['abyss_guard', 'soul_eater'],
          scale: [140, 120],
          exp: 48000,
          first: { stone: 4800 },
          repeat: {},
        },
        {
          id: 'gx_leviathan',
          chapter: 5,
          kind: 'elite',
          side: 'guixu_sea',
          requires: ['gx_trench'],
          enemies: ['leviathan'],
          scale: [140, 125],
          exp: 120000,
          first: { stone: 10500 },
          repeat: {},
        },
        {
          id: 'gx_throne',
          chapter: 5,
          kind: 'boss',
          side: 'guixu_sea',
          requires: ['gx_leviathan'],
          enemies: ['array_warden'],
          scale: [130, 110],
          exp: 300000,
          first: { stone: 26000 },
          repeat: {},
        },
        {
          id: 'gx_void_gate',
          chapter: 6,
          kind: 'elite',
          side: 'guixu_sea',
          requires: ['gx_throne'],
          enemies: ['abyss_guard', 'void_walker', 'soul_lord'],
          scale: [148, 130],
          exp: 450000,
          first: { stone: 18000 },
          repeat: {},
        },
        {
          id: 'gx_star_emperor',
          chapter: 6,
          kind: 'boss',
          side: 'guixu_sea',
          requires: ['gx_void_gate'],
          enemies: ['array_warden'],
          scale: [138, 115],
          exp: 1125000,
          first: { stone: 42000 },
          repeat: {},
        },
      ],
    };
    const hero = {
      identity: 'loose',
      realm: 4,
      layer: 9,
      steps: 50,
      steps_open: true,
      nodes: {
        c5_boss: { clears: 1 },
        c5_epilogue: { clears: 1 },
        gx_letter: { clears: 1 },
      },
      open: ['gx_tide'],
      ready: {},
      companions: [],
      repeats_left: 10,
    };

    const onSelect = mock(() => {});
    const ctx = makeContext();
    let renderer;
    act(() => {
      renderer = create(
        wrap(
          ctx,
          <DungeonTextProvider>
            <SectTextProvider>
              <MapPanel
                info={info}
                hero={hero}
                now={1700000000}
                busy={false}
                selected='c5_epilogue'
                onSelect={onSelect}
                onCloseNode={() => {}}
                onVisit={() => {}}
                onFight={() => {}}
                onStory={() => {}}
              />
            </SectTextProvider>
          </DungeonTextProvider>,
        ),
      );
    });

    // 第五章主图只计主线节点 (2/2)，不含归墟海子图层 5 节点
    const progressEl = renderer.root.findByProps({
      className: 'jn-map-progress na-tabular-nums',
    });
    expect(progressEl.children.join('')).toContain('2/2');

    // 点击切换到归墟海先行篇子图层
    const guixuTab = renderer.root.findByProps({
      'data-testid': 'journey-layer-guixu',
    });
    act(() => {
      guixuTab.props.onClick();
    });

    // 验证子图层画布、问心登顶共鸣徽记和全部 10 个节点渲染完整（含炼虚深海三节点与合体星宫二幕两节点）
    expect(
      renderer.root.findByProps({ 'data-testid': 'guixu-submap-canvas' }),
    ).toBeTruthy();
    expect(
      renderer.root.findByProps({ 'data-testid': 'guixu-summit-badge' }),
    ).toBeTruthy();
    for (const id of [
      'gx_letter',
      'gx_tide',
      'gx_beacon',
      'gx_warden',
      'gx_stele',
      'gx_trench',
      'gx_leviathan',
      'gx_throne',
      'gx_void_gate',
      'gx_star_emperor',
    ]) {
      expect(
        renderer.root.findByProps({ 'data-testid': `gx-landmark-${id}` }),
      ).toBeTruthy();
    }

    // 化神境(realm=4)下，炼虚深海节点明确展示「需突破炼虚境」门槛，星宫二幕展示「需突破合体境」门槛
    const trenchStep = renderer.root.findByProps({
      'data-testid': 'gx-step-gx_trench',
    });
    const trenchStatus = trenchStep.findByProps({
      className: 'ql-step-status',
    });
    expect(trenchStatus.children.join('')).toContain('需突破炼虚境');

    const voidGateStep = renderer.root.findByProps({
      'data-testid': 'gx-step-gx_void_gate',
    });
    const voidGateStatus = voidGateStep.findByProps({
      className: 'ql-step-status',
    });
    expect(voidGateStatus.children.join('')).toContain('需突破合体境');

    // 点选守阵古尊触发 onSelect('gx_warden')
    const wardenLandmark = renderer.root.findByProps({
      'data-testid': 'gx-landmark-gx_warden',
    });
    act(() => {
      wardenLandmark.props.onClick();
    });
    expect(onSelect).toHaveBeenCalledWith('gx_warden');
  });

  test('MapPanel 太初星君首通奖励与满包提示', () => {
    const info = {
      chapters: 5,
      companion_max: 2,
      equip: { max_bag: 40 },
      nodes: [
        {
          id: 'gx_star_emperor',
          chapter: 6,
          kind: 'boss',
          side: 'guixu_sea',
          requires: ['gx_void_gate'],
          enemies: ['array_warden'],
          scale: [138, 115],
          exp: 1125000,
          first: { stone: 42000 },
          repeat: { stone: 7200 },
          first_essence: 200,
          first_gear_min_quality: 3,
        },
      ],
    };
    const renderDetail = (clears, gearCount, maxBag = 40) => {
      const hero = {
        identity: 'loose',
        realm: 6,
        layer: 9,
        steps: 50,
        steps_open: true,
        nodes: {
          c5_epilogue: { clears: 1 },
          gx_star_emperor: clears > 0 ? { clears } : undefined,
        },
        open: clears > 0 ? [] : ['gx_star_emperor'],
        ready: {},
        companions: [],
        gear_bag: Array.from({ length: gearCount }, (_, index) => ({
          id: index + 1,
        })),
        repeats_left: 10,
      };
      const panelInfo = { ...info, equip: { max_bag: maxBag } };
      let renderer;
      act(() => {
        renderer = create(
          wrap(
            makeContext(),
            <DungeonTextProvider>
              <SectTextProvider>
                <MapPanel
                  info={panelInfo}
                  hero={hero}
                  now={1700000000}
                  busy={false}
                  selected='gx_star_emperor'
                  nodeSheetOpen={true}
                  onSelect={() => {}}
                  onCloseNode={() => {}}
                  onVisit={() => {}}
                  onFight={() => {}}
                  onStory={() => {}}
                />
              </SectTextProvider>
            </DungeonTextProvider>,
          ),
        );
      });
      return renderer;
    };

    const oneSlot = renderDetail(0, 39);
    const oneSlotText = JSON.stringify(oneSlot.toJSON());
    expect(oneSlotText).toContain('器魂 +200');
    expect(oneSlotText).toContain('保底灵宝或以上');
    expect(oneSlotText).not.toContain('行囊已满，首通法器将自动熔炼为器魂。可先整理行囊再开战。');

    const fullBag = renderDetail(0, 40);
    expect(fullBag.root.findByProps({ 'data-testid': 'journey-first-clear-bag-warning' })).toBeTruthy();
    expect(JSON.stringify(fullBag.toJSON())).toContain('行囊已满，首通法器将自动熔炼为器魂。可先整理行囊再开战。');
    expect(fullBag.root.findByProps({ 'data-testid': 'wendao-sheet-close' })).toBeTruthy();

    const customCapacity = renderDetail(0, 5, 5);
    expect(customCapacity.root.findByProps({ 'data-testid': 'journey-first-clear-bag-warning' })).toBeTruthy();

    const cleared = renderDetail(1, 40);
    expect(() =>
      cleared.root.findByProps({ 'data-testid': 'journey-first-clear-bag-warning' }),
    ).toThrow();
    const clearedText = JSON.stringify(cleared.toJSON());
    expect(clearedText).not.toContain('保底灵宝或以上');
    expect(clearedText).not.toContain('器魂 +200');
  });

  test('MySparProfileCard 展示本人镜影战帖概况（境界、称号、法器评分、出战灵兽共鸣与出战配置）', () => {
    const t = (key, values = {}) =>
      key.replace(/{{(\w+)}}/g, (_, name) => String(values[name] ?? ''));
    const hero = {
      class: 'ranger',
      realm: 5,
      layer: 3,
      title: 'meridian_master',
      equip_summary: {
        score: 860,
        sets: [
          { element: 0, pieces: 4 },
          { element: 4, pieces: 2 },
        ],
      },
      beast_out: 2,
      beast_resonance: true,
      beasts: [
        {
          id: 2,
          kind: 'baihu',
          name: '霜牙',
          level: 18,
          stage: 1,
          hatch: 0,
          resonance: true,
        },
      ],
      arms: {
        loadout: {
          weapons: ['flying_sword', 'whip'],
          skill: 'shadow_step',
        },
      },
    };
    let renderer;
    act(() => {
      renderer = create(<MySparProfileCard hero={hero} t={t} />);
    });
    const textContent = JSON.stringify(renderer.toJSON());
    expect(textContent).toContain('我的战帖概况');
    expect(textContent).toContain('炼虚 3 层');
    expect(textContent).toContain('周天大成');
    expect(textContent).toContain('860');
    expect(textContent).toContain('金4件套');
    expect(textContent).toContain('霜牙');
    expect(textContent).toContain('五行共鸣');
    expect(textContent).toContain('捆仙索');
    expect(textContent).toContain('踏影连斩');
  });

  test('MySparProfileCard 同件数套装优先展示元素编号较小的一套', () => {
    const gold = { element: 0, pieces: 2 };
    const earth = { element: 4, pieces: 2 };
    for (const sets of [
      [gold, earth],
      [earth, gold],
    ]) {
      const hero = { equip_summary: { sets } };
      let renderer;
      act(() => {
        renderer = create(<MySparProfileCard hero={hero} t={i18n.t} />);
      });
      expect(JSON.stringify(renderer.toJSON())).toContain('金2件套');
    }
  });

  test('榜单可分别查看道友与本人的道牒，关闭后不会复用他人的内容', async () => {
    gameGetSpy = mock(async (url) => {
      if (url.startsWith('/api/game/wendao/rankings')) {
        return {
          data: {
            self: 42,
            realm: [{ rank: 1, user_id: 99, class: 'mage', name: '玄剑道友' }],
          },
        };
      }
      return {
        data: { gear_score: url.endsWith('?user_id=99') ? 1234 : 5678 },
      };
    });
    let renderer;
    await act(async () => {
      renderer = create(
        wrap(makeContext(), <RankingsPanel visible onClose={() => {}} />),
      );
    });
    const find = (id) => renderer.root.findByProps({ 'data-testid': id });
    await act(async () => find('rankings-dao-card-99').props.onClick());
    expect(gameGetSpy).toHaveBeenCalledWith(
      '/api/game/wendao/dao-card?user_id=99',
    );
    expect(
      find('dao-card-modal')
        .findAllByType('strong')
        .some((node) => node.children.join('') === '1234'),
    ).toBe(true);
    act(() =>
      find('dao-card-modal')
        .findByProps({ className: 'wd-dao-card-close' })
        .props.onClick(),
    );
    await act(async () => find('rankings-dao-card-button').props.onClick());
    expect(gameGetSpy).toHaveBeenCalledWith('/api/game/wendao/dao-card');
    expect(
      find('dao-card-modal')
        .findAllByType('strong')
        .some((node) => node.children.join('') === '5678'),
    ).toBe(true);
    act(() => renderer.unmount());
  });

  test('他人道牒入口只接受自有的安全正整数，点击时沿用已展示的用户 ID', async () => {
    const row = { class: 'mage', name: '玄剑道友' };
    const changing = { ...row, user_id: 99, rank: 1 };
    const inherited = Object.assign(Object.create({ user_id: 88 }), row, {
      rank: 2,
    });
    const realm = [
      changing,
      inherited,
      ...['77', 3.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN, -1].map(
        (user_id, i) => ({ ...row, user_id, rank: i + 3 }),
      ),
    ];
    gameGetSpy = mock(async (url) =>
      url.startsWith('/api/game/wendao/rankings')
        ? { data: { self: 42, realm } }
        : { data: { alliance_name: 'Private River' } },
    );
    let renderer;
    await act(async () => {
      renderer = create(
        wrap(makeContext(), <RankingsPanel visible onClose={() => {}} />),
      );
    });
    try {
      const buttons = renderer.root.findAllByProps({
        className: 'wd-dao-card-player',
      });
      expect(buttons.map((button) => button.props['data-testid'])).toEqual([
        'rankings-dao-card-99',
      ]);
      changing.user_id = 'self';
      await act(async () => buttons[0].props.onClick());
      expect(gameGetSpy).toHaveBeenLastCalledWith(
        '/api/game/wendao/dao-card?user_id=99',
      );
      expect(renderer.root.findByType('textarea').props.value).not.toContain(
        'Private River',
      );
    } finally {
      act(() => renderer.unmount());
    }
  });

  test('切换到本人道牒时不读取上一张公开道牒的仙盟字段，等待新响应时保留顾问按钮', async () => {
    const privateRead = mock(() => 'Other alliance');
    const other = Object.defineProperty({ gear_score: 1234 }, 'alliance_name', {
      get: privateRead,
    });
    let resolveSelf;
    const self = new Promise((resolve) => {
      resolveSelf = resolve;
    });
    gameGetSpy = mock(async (url) => {
      if (url.startsWith('/api/game/wendao/rankings')) {
        return {
          data: {
            self: 42,
            realm: [{ rank: 1, user_id: 99, class: 'mage', name: '玄剑道友' }],
          },
        };
      }
      return url.endsWith('?user_id=99') ? { data: other } : self;
    });
    let renderer;
    await act(async () => {
      renderer = create(
        wrap(makeContext(), <RankingsPanel visible onClose={() => {}} />),
      );
    });
    const find = (id) => renderer.root.findByProps({ 'data-testid': id });
    try {
      await act(async () => find('rankings-dao-card-99').props.onClick());
      const toggle = find('dao-card-advisor-toggle');
      act(() => toggle.props.onClick());
      await act(async () => find('rankings-dao-card-button').props.onClick());
      expect(privateRead).not.toHaveBeenCalled();
      expect(find('dao-card-modal').findAllByType('textarea')).toHaveLength(0);
      expect(find('dao-card-advisor-toggle')).toBe(toggle);
      expect(toggle.props['aria-disabled']).toBe(true);
      act(() => toggle.props.onClick());
      expect(toggle.props['aria-expanded']).toBe(false);
      await act(async () =>
        resolveSelf({ data: { alliance_name: 'My alliance' } }),
      );
      expect(find('dao-card-advisor-toggle')).toBe(toggle);
      expect(toggle.props['aria-disabled']).toBeUndefined();
      expect(
        find('dao-card-modal').findByProps({
          className: 'wd-dao-card-affiliation',
        }).children,
      ).toEqual(['My alliance']);
      expect(privateRead).not.toHaveBeenCalled();
    } finally {
      act(() => renderer.unmount());
    }
  });

  test('RankingsPanel 渲染法器榜、星渊榜与渡劫榜页签、套装/层数/劫数徽章与对手切磋按钮', async () => {
    gameGetSpy = mock(async () => ({
      data: {
        self: 42,
        my_ranks: {
          realm: 1,
          gear: 2,
          tower: 2,
          rift: 1,
          tribulation: 2,
          arena: 0,
          alliance_id: 0,
        },
        realm: [],
        gear: [
          {
            rank: 1,
            user_id: 99,
            name: '玄剑道友',
            class: 'ranger',
            realm: 5,
            layer: 4,
            score: 1280,
            set_element: 0,
            set_pieces: 4,
            title: 'array_grandmaster',
          },
          {
            rank: 2,
            user_id: 42,
            name: '本人',
            class: 'ranger',
            realm: 4,
            layer: 9,
            score: 860,
            set_element: 3,
            set_pieces: 2,
            title: 'seal_forger',
          },
        ],
        tower: [
          {
            rank: 1,
            user_id: 95,
            name: '星渊尊客',
            class: 'mage',
            realm: 5,
            layer: 8,
            title: 'seal_forger',
            best_floor: 18,
            week_floor: 15,
            week: '2026-W52',
          },
          {
            rank: 2,
            user_id: 42,
            name: '本人',
            class: 'ranger',
            realm: 4,
            layer: 9,
            title: 'seal_forger',
            best_floor: 12,
            week_floor: 0,
            week: '2026-W51',
          },
        ],
        rift: [],
        tribulation: [
          {
            rank: 1,
            user_id: 88,
            name: '渡劫老祖',
            class: 'mage',
            rift_class: 'mage',
            best_tribulation: 3,
            best_floors: 4,
            runs: 12,
            earned: 1500,
          },
          {
            rank: 2,
            user_id: 42,
            name: '本人',
            class: 'ranger',
            rift_class: 'ranger',
            best_tribulation: 1,
            best_floors: 2,
            runs: 5,
            earned: 420,
          },
          {
            rank: 3,
            user_id: 77,
            name: '无主散客',
            class: '',
            rift_class: 'warrior',
            best_tribulation: 0,
            best_floors: 1,
            runs: 2,
            earned: 90,
          },
        ],
        arena: [],
        alliance: [],
      },
    }));

    const ctx = makeContext();
    let renderer;
    await act(async () => {
      renderer = create(
        wrap(ctx, <RankingsPanel visible onClose={() => {}} />),
      );
    });

    // 切换到「法器榜」
    const gearTab = renderer.root.findByProps({
      'data-testid': 'rank-tab-gear',
    });
    act(() => {
      gearTab.props.onClick();
    });
    const gearRow99 = renderer.root.findByProps({
      'data-testid': 'rank-gear-row-99',
    });
    const gearRow42 = renderer.root.findByProps({
      'data-testid': 'rank-gear-row-42',
    });
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-gear-set-99' })
        .children.join(''),
    ).toContain('金4件套');
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-gear-title-99' })
        .children.join(''),
    ).toBe('阵法宗师');
    // 对手有「切磋」按钮，本人行没有
    expect(
      gearRow99.findAll(
        (n) => n.type === 'button' && n.children.join('').includes('切磋'),
      ),
    ).toHaveLength(1);
    expect(
      gearRow42.findAll(
        (n) => n.type === 'button' && n.children.join('').includes('切磋'),
      ),
    ).toHaveLength(0);

    // 切换到「星渊榜」
    const towerTab = renderer.root.findByProps({
      'data-testid': 'rank-tab-tower',
    });
    act(() => {
      towerTab.props.onClick();
    });
    const towerRow95 = renderer.root.findByProps({
      'data-testid': 'rank-tower-row-95',
    });
    const towerRow42 = renderer.root.findByProps({
      'data-testid': 'rank-tower-row-42',
    });
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-tower-best-95' })
        .children.join(''),
    ).toContain('最高第 18 层');
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-tower-week-95' })
        .children.join(''),
    ).toContain('本周第 15 层');
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-tower-week-42' })
        .children.join(''),
    ).toContain('本周待攀登');
    expect(
      towerRow95.findAll(
        (n) => n.type === 'button' && n.children.join('').includes('切磋'),
      ),
    ).toHaveLength(1);
    expect(
      towerRow42.findAll(
        (n) => n.type === 'button' && n.children.join('').includes('切磋'),
      ),
    ).toHaveLength(0);

    // 切换到「渡劫榜」
    const tribTab = renderer.root.findByProps({
      'data-testid': 'rank-tab-tribulation',
    });
    act(() => {
      tribTab.props.onClick();
    });
    const tribRow88 = renderer.root.findByProps({
      'data-testid': 'rank-trib-row-88',
    });
    const tribRow77 = renderer.root.findByProps({
      'data-testid': 'rank-trib-row-77',
    });
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-trib-badge-88' })
        .children.join(''),
    ).toContain('3 劫通关');
    expect(
      renderer.root
        .findByProps({ 'data-testid': 'rank-trib-badge-77' })
        .children.join(''),
    ).toContain('常世试炼');
    // 有主角的对手(88)显示切磋；无主角的纯秘境玩家(77)不显示切磋
    expect(
      tribRow88.findAll(
        (n) => n.type === 'button' && n.children.join('').includes('切磋'),
      ),
    ).toHaveLength(1);
    expect(
      tribRow77.findAll(
        (n) => n.type === 'button' && n.children.join('').includes('切磋'),
      ),
    ).toHaveLength(0);
  });
});
