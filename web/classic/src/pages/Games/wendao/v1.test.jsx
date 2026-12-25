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
import { MemoryRouter } from 'react-router-dom';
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
            checked={Boolean(checked)}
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
      Input: ({ value, onChange }) => (
        <input value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} />
      ),
      InputNumber: ({ value, onChange }) => (
        <input
          type='number'
          value={value ?? 0}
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
const tDirect = (key, values = {}) =>
  key.replace(/{{(\w+)}}/g, (_, name) => String(values[name] ?? `{{${name}}}`));

let Agenda;
let selectSummitRecommendation;
let splitGuideSteps;
let ContextStrip;
let HeroCard;
let CreateHero;
let BattleStage;
let Journey;
let DungeonTextProvider;
let SectTextProvider;
let WendaoConfirmProvider;
let WendaoContext;
let WendaoPanelContext;
let API;

let postMock;

beforeAll(async () => {
  ensureSemiMock();
  const helpersPath = require.resolve('../../../helpers');
  const cachedHelpers = require.cache[helpersPath];
  if (!cachedHelpers?.exports?.API) {
    mock.module('../../../helpers', () => ({
      showError: () => {},
      API: {
        get: () => Promise.resolve({ data: { success: true, data: {} } }),
        post: (...args) => postMock(...args),
      },
    }));
  }
  const utilsPath = require.resolve('../../../helpers/utils');
  if (!require.cache[utilsPath]?.exports?.getUserIdFromLocalStorage) {
    mock.module('../../../helpers/utils', () => ({
      getUserIdFromLocalStorage: () => 'v1-user',
    }));
  }
  const soundPath = require.resolve('../common/sound');
  if (!require.cache[soundPath]?.exports?.playSound) {
    mock.module('../common/sound', () => ({
      playSound: () => {},
      useGameSound: () => [true, () => {}],
    }));
  }

  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    nsSeparator: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  });

  ({ API } = await import('../../../helpers'));
  ({ DungeonTextProvider } = await import('../dungeon/parts'));
  ({ SectTextProvider } = await import('../sect/parts'));
  ({ WendaoConfirmProvider } = await import('./confirm'));
  ({ WendaoContext, WendaoPanelContext } = await import('./store'));
  ({ default: Agenda } = await import('./Agenda'));
  ({ selectSummitRecommendation, splitGuideSteps } =
    await import('./AgendaReport'));
  ({ ContextStrip } = await import('./PhoneShell'));
  ({ default: HeroCard } = await import('./journey/HeroCard'));
  ({ default: CreateHero } = await import('./journey/CreateHero'));
  ({ default: BattleStage } = await import('./journey/BattleStage'));
  ({ default: Journey } = await import('./journey'));
});

let rendered = null;
let origPost = null;

beforeEach(() => {
  postMock = mock(() => Promise.resolve({ data: { success: true, data: {} } }));
  origPost = API.post;
  API.post = (...args) => postMock(...args);
});

afterEach(async () => {
  if (rendered) {
    await act(async () => rendered.unmount());
    rendered = null;
  }
  API.post = origPost;
});

function makeHero(overrides = {}) {
  return {
    identity: 'loose',
    class: 'warrior',
    realm: 0,
    layer: 3,
    exp: 40,
    need: 120,
    rate: 30,
    bottleneck: false,
    break_key: 'key_foundation',
    break_key_node: 'c1_rift',
    break_chance: [80, 95],
    fight_max_hp: 100,
    fight_mods: { damage: 0, ward: 0 },
    relic_slots: 2,
    cards: [{ id: 'slash', up: false }],
    deck: [0],
    presets: [],
    relics: ['jade_pendant'],
    worn: ['jade_pendant'],
    potions: {},
    keys: {},
    nodes: { c1_oath: { clears: 1 } },
    open: ['c1_backhill'],
    ready: {},
    repeats_left: 5,
    salvage_left: 5,
    salvage: [10],
    stats: { wins: 0, losses: 0, breakthroughs: 0 },
    steps_open: false,
    steps: 0,
    battle: null,
    now: 1700000000,
    qi_ready: 0,
    alchemy: 1,
    companions: [],
    cave: {},
    room_cap: 3,
    block: 0,
    refine: {},
    bless: {},
    refine_bonus: {},
    relic_bonuses: [],
    furnaces: [],
    furnace_slots: 0,
    elixirs: {},
    buffs: {},
    mastery: {},
    tempered: 0,
    temper_cap: 30,
    golden: 0,
    beasts: [],
    beast_out: 0,
    lure_ready: 0,
    beast_slots: 0,
    weekly: null,
    sheet: {
      hp: [{ key: 'class', n: 100 }],
      hp_cap: 300,
      strength: [{ key: 'realm', n: 0 }],
      strength_cap: 30,
      block: [{ key: 'refine', n: 0 }],
      block_cap: 50,
      rate: [{ key: 'base', n: 30 }],
      meditation_pct: 0,
    },
    ...overrides,
  };
}

function makeInfo() {
  return {
    chapters: 5,
    companion_max: 2,
    nodes: [
      {
        id: 'c1_oath',
        chapter: 0,
        kind: 'story',
        requires: [],
        first: {},
        repeat: {},
        exp: 0,
        enemies: [],
        scale: [100, 100],
      },
      {
        id: 'c1_backhill',
        chapter: 0,
        kind: 'combat',
        requires: ['c1_oath'],
        first: { stone: 20 },
        repeat: { stone: 10 },
        exp: 30,
        enemies: ['slime'],
        scale: [100, 100],
      },
      {
        id: 'c1_town',
        chapter: 0,
        kind: 'story',
        requires: ['c1_backhill'],
        first: {},
        repeat: {},
        exp: 0,
        enemies: [],
        scale: [100, 100],
      },
      {
        id: 'c1_rift',
        chapter: 0,
        kind: 'boss',
        requires: ['c1_town'],
        first: { stone: 80 },
        repeat: { stone: 20 },
        exp: 90,
        enemies: ['boss'],
        scale: [100, 100],
        key: 'key_foundation',
      },
    ],
    steps: Array.from({ length: 50 }, (_, idx) => ({
      step: idx + 1,
      kind: (idx + 1) % 10 === 0 ? 'boss' : 'combat',
      enemies: ['slime'],
      hp: 100,
      dmg: 100,
      exp: 50,
      reward: { stone: 10 },
    })),
    weekly: {
      chest: 'break',
      signs: [{ key: 'swift', bare: false }],
    },
  };
}

function makeStore(overrides = {}) {
  const hero = 'hero' in overrides ? overrides.hero : makeHero();
  return {
    inPhoneShell: true,
    info: { journey: makeInfo() },
    infoReady: true,
    infoError: '',
    heroState: {
      loaded: true,
      loading: false,
      error: '',
      hero,
      res: overrides.res || { stone: 500, herb: 100, ore: 50, fame: 0 },
      pills: overrides.pills || { qi: 1, break: 1 },
      rare: {},
      syncedAt: 1700000000,
    },
    worldState: {
      loaded: true,
      loading: false,
      error: '',
      duelBook: overrides.duelBook || {
        arms: { loadout: { weapons: ['sword'], skill: 'wave' } },
        active: null,
      },
      travel: overrides.travel || null,
      meditation: overrides.meditation || null,
      riftActive: overrides.riftActive || false,
    },
    agenda: overrides.agenda || {
      goal: { key: 'node', part: 'journey', tab: 'map', s: 'c1_backhill', n: 0 },
      todos: [],
      guide: [],
    },
    now: 1700000000,
    focus: overrides.focus || null,
    go: mock(() => {}),
    patchState: mock(() => {}),
    syncTravelHero: mock(() => Promise.resolve()),
    syncDuelState: mock(() => Promise.resolve()),
    refreshAgenda: mock(() => {}),
    openSheet: mock(() => {}),
    closeSheet: mock(() => {}),
    closeAllSheets: mock(() => {}),
    combatLock: false,
    setCombatLock: mock(() => {}),
    notify: mock(() => {}),
    triggerCelebrate: mock(() => {}),
    exitToGames: mock(() => {}),
    portalContainer: () => null,
    registerBackHandler: () => () => {},
    sheetStack: [],
    ...overrides,
  };
}

function wrap(store, node) {
  return (
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={store}>
          <WendaoPanelContext.Provider value={{ isActive: true }}>
            <WendaoConfirmProvider>
              <DungeonTextProvider>
                <SectTextProvider>{node}</SectTextProvider>
              </DungeonTextProvider>
            </WendaoConfirmProvider>
          </WendaoPanelContext.Provider>
        </WendaoContext.Provider>
      </I18nextProvider>
    </MemoryRouter>
  );
}

describe('Wendao V1 · A1 创角前试剑与幂等确认', () => {
  test('选法修试剑保持起手配置不回落体修、不触发接口、返回保留流派并跳过已读序章，确认后才创建', async () => {
    const onCreate = mock(() => {});
    const onExit = mock(() => {});
    const store = makeStore({ hero: null });

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <CreateHero busy={false} onCreate={onCreate} onExit={onExit} />,
        ),
      );
    });

    // 跳过序章进入选道途（先跳到末句，再点「选择道途」）
    const skipPrologue = rendered.root
      .findAllByType('button')
      .find((btn) => String(btn.props.children).includes('跳过'));
    expect(skipPrologue).toBeTruthy();
    await act(async () => {
      skipPrologue.props.onClick();
    });
    const enterPick = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '选择道途');
    expect(enterPick).toBeTruthy();
    await act(async () => {
      enterPick.props.onClick();
    });

    // 明确警示语与并列按钮
    expect(JSON.stringify(rendered.toJSON())).toContain(
      '主角流派选定后无法更换，九幽秘境每轮可以另选',
    );
    expect(
      rendered.root.findByProps({ 'data-testid': 'create-hero-try' }),
    ).toBeTruthy();
    expect(
      rendered.root.findByProps({ 'data-testid': 'create-hero-start' }),
    ).toBeTruthy();

    // 选中法修(第 2 张流派卡)
    const radios = rendered.root.findAllByProps({ role: 'radio' });
    expect(radios).toHaveLength(3);
    await act(async () => {
      radios[1].props.onClick();
    });
    expect(radios[1].props['aria-checked']).toBe(true);

    // 点击「试一试」进入同一创角层内的本地试剑，使用法修配置（不是体修）且不触发任何创建/接口写请求
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'create-hero-try' })
        .props.onClick();
    });
    const trialJson = JSON.stringify(rendered.toJSON());
    expect(trialJson).toContain('试剑中 · 不消耗道具，不发奖励');
    expect(trialJson).toContain('法修起手配置');
    expect(
      rendered.root.findByProps({ 'data-testid': 'doufa-trial-hint' }),
    ).toBeTruthy();
    expect(
      rendered.root.findByProps({ 'data-testid': 'doufa-trial-skip' }),
    ).toBeTruthy();
    // 禁止叠出嵌套 PhoneOverlay
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'wendao-immersive-overlay',
      }),
    ).toHaveLength(0);
    expect(onCreate).not.toHaveBeenCalled();
    expect(postMock).not.toHaveBeenCalled();

    // 点击「回去选道途」回到选择页，保留法修且不重播序章
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'doufa-trial-back-pick' })
        .props.onClick();
    });
    const radiosAfter = rendered.root.findAllByProps({ role: 'radio' });
    expect(radiosAfter[1].props['aria-checked']).toBe(true);
    expect(onCreate).not.toHaveBeenCalled();

    // 点击「踏上修仙路」先进入明确确认步骤，确认后才提交所选法修
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'create-hero-start' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'create-hero-confirm-step' }),
    ).toBeTruthy();
    expect(onCreate).not.toHaveBeenCalled();

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'create-hero-confirm' })
        .props.onClick();
    });
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate).toHaveBeenCalledWith('mage');
  });

  test('创建遇到网络不明错误时先同步主角，重试沿用同一个 request_id', async () => {
    const store = makeStore({ hero: null });
    const reqIds = [];
    let attempt = 0;
    postMock = mock((url, body) => {
      if (url === '/api/game/wendao/hero/action' && body.action === 'create') {
        reqIds.push(body.request_id);
        attempt++;
        // 前两次（含 gamePostOnce 自动重试一次）均模拟网络断线，第三次成功
        if (attempt <= 2) {
          return Promise.reject(new Error('network down'));
        }
        return Promise.resolve({
          data: { success: true, data: { hero: makeHero({ class: 'ranger' }) } },
        });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    });

    await act(async () => {
      rendered = create(wrap(store, <Journey />));
    });

    // 跳过序章 -> 点「选择道途」 -> 选剑修 -> 点踏上修仙路 -> 确认
    const skipBtn = rendered.root
      .findAllByType('button')
      .find((btn) => String(btn.props.children).includes('跳过'));
    await act(async () => {
      skipBtn.props.onClick();
    });
    const enterPickBtn = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '选择道途');
    await act(async () => {
      enterPickBtn.props.onClick();
    });
    const radios = rendered.root.findAllByProps({ role: 'radio' });
    await act(async () => {
      radios[2].props.onClick();
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'create-hero-start' })
        .props.onClick();
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'create-hero-confirm' })
        .props.onClick();
    });

    // 网络失败后先同步一次主角状态
    expect(store.syncTravelHero).toHaveBeenCalledTimes(1);

    // 再次点确认重试，必须复用同一个 request_id
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'create-hero-confirm' })
        .props.onClick();
    });
    expect(reqIds.length).toBe(3);
    expect(new Set(reqIds).size).toBe(1);
    expect(store.patchState).toHaveBeenCalledTimes(1);
  });
});

describe('Wendao V1 · A2 自由择路与旧版 path 兼容', () => {
  test('旧版 path 步骤不计入完成分母与下一步，散修首胜后展示可收起的「选择修行方式」与金丹开宗要求', async () => {
    const legacyGuide = [
      { key: 'hero', done: true, part: 'journey' },
      { key: 'win', done: true, part: 'journey', tab: 'map' },
      { key: 'path', done: false, part: 'sect' },
      { key: 'break', done: false, part: 'journey' },
      { key: 'abyss', done: false, part: 'abyss' },
    ];
    const { steps, legacyPath } = splitGuideSteps(legacyGuide);
    expect(steps.map((s) => s.key)).toEqual(['hero', 'win', 'break', 'abyss']);
    expect(legacyPath?.key).toBe('path');

    const onGo = mock(() => {});
    const looseHero = makeHero({
      identity: 'loose',
      realm: 2,
      stats: { wins: 3, losses: 0, breakthroughs: 2 },
    });
    const store = makeStore({ hero: looseHero, res: { stone: 600 } });
    const agenda = {
      goal: { key: 'node', part: 'journey', tab: 'map', s: 'c1_town', n: 0 },
      todos: [],
      guide: legacyGuide,
    };

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <Agenda
            agenda={agenda}
            onGo={onGo}
            hero={looseHero}
            res={{ stone: 600 }}
          />,
        ),
      );
    });

    const textJson = JSON.stringify(rendered.toJSON());
    // 分母为 4 而非 5，下一步为筑基而非拜师
    expect(textJson).toContain('2');
    expect(textJson).toContain('突破到筑基');
    expect(textJson).toContain('选择修行方式');
    expect(textJson).toContain('1,000 灵石');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'agenda-path-continue' })
        .props.onClick();
    });
    expect(onGo).toHaveBeenLastCalledWith({
      part: 'journey',
      tab: 'map',
      node: 'c1_town',
    });

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'agenda-path-sects' })
        .props.onClick();
    });
    expect(onGo).toHaveBeenLastCalledWith({ part: 'sect' });

    // 可收起
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'agenda-path-toggle' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'agenda-path-sects' }),
    ).toHaveLength(0);

    // 门派弟子与掌门不显示散修可选择路卡
    const discipleHero = makeHero({
      identity: 'disciple',
      path: { sect: 'taixu', rank: 0 },
      stats: { wins: 3, losses: 0, breakthroughs: 0 },
    });
    await act(async () => {
      rendered.update(
        wrap(store, <Agenda agenda={agenda} onGo={onGo} hero={discipleHero} />),
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'agenda-path-optional' }),
    ).toHaveLength(0);
  });
});

describe('Wendao V1 · A3 首战直达落枫镇与角色突破清晰度', () => {
  test('后山首胜仅在 c1_town 开放时展示主按钮「去落枫镇」与「返回地图」，未开放时不显示', async () => {
    const store = makeStore();
    const onGoTown = mock(() => {});
    const onBack = mock(() => {});

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <BattleStage
            hero={makeHero({ open: ['c1_backhill', 'c1_town'] })}
            busy={false}
            fight={null}
            ended={{
              won: true,
              fled: false,
              firstBackhillWin: true,
              ticks: 180,
              kills: 4,
              damage_dealt: 120,
              damage_taken: 10,
              events: [{ k: 'hero_clear', s: 'c1_backhill' }],
            }}
            onClear={() => {}}
            onFlee={() => {}}
            onBack={onBack}
            onGo={() => {}}
            onGoTown={onGoTown}
          />,
        ),
      );
    });

    const townBtn = rendered.root.findByProps({
      'data-testid': 'battle-recap-go-town',
    });
    expect(townBtn.props.children).toBe('去落枫镇');
    expect(
      rendered.root.findByProps({ 'data-testid': 'battle-recap-back' }).props
        .children,
    ).toBe('返回地图');
    await act(async () => {
      townBtn.props.onClick();
    });
    expect(onGoTown).toHaveBeenCalledTimes(1);

    // 若 c1_town 已被另一端走过（不在 hero.open 中），不再展示「去落枫镇」
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <BattleStage
            hero={makeHero({ open: ['c1_backhill'] })}
            busy={false}
            fight={null}
            ended={{
              won: true,
              fled: false,
              firstBackhillWin: true,
              ticks: 180,
              kills: 4,
              damage_dealt: 120,
              damage_taken: 10,
              events: [],
            }}
            onClear={() => {}}
            onFlee={() => {}}
            onBack={onBack}
            onGo={() => {}}
            onGoTown={onGoTown}
          />,
        ),
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'battle-recap-go-town' }),
    ).toHaveLength(0);
  });

  test('HeroCard 覆盖未圆满缺口、缺机缘节点直达、有无机缘丹成功率与失败代价及化神上限隐藏失效入口', async () => {
    const store = makeStore();
    const onBreak = mock(() => {});
    const onJumpNode = mock(() => {});
    const onJumpCultivate = mock(() => {});

    // 1. 未圆满：显示修为缺口、去静室修行与获取机缘入口
    await act(async () => {
      rendered = create(
        wrap(
          store,
          <HeroCard
            hero={makeHero({ layer: 7, exp: 40, need: 120, bottleneck: false })}
            pills={{ qi: 1, break: 1 }}
            elapsed={0}
            now={1700000000}
            busy={false}
            onBreak={onBreak}
            onQi={() => {}}
            onJumpNode={onJumpNode}
            onJumpCultivate={onJumpCultivate}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'hero-break-shortfall' }),
    ).toBeTruthy();
    expect(JSON.stringify(rendered.toJSON())).toContain('80');
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'hero-cultivate-jump' })
        .props.onClick();
      rendered.root
        .findByProps({ 'data-testid': 'hero-break-key-jump' })
        .props.onClick();
    });
    expect(onJumpCultivate).toHaveBeenCalledTimes(1);
    expect(onJumpNode).toHaveBeenCalledWith('c1_rift');

    // 2. 九层圆满但无机缘来源（break_key_node 为空）：隐藏失效跳转按钮
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <HeroCard
            hero={makeHero({
              layer: 9,
              exp: 120,
              need: 120,
              bottleneck: true,
              break_key: 'key_foundation',
              break_key_node: '',
              keys: {},
            })}
            pills={{ break: 1 }}
            elapsed={0}
            now={1700000000}
            busy={false}
            onBreak={onBreak}
            onQi={() => {}}
            onJumpNode={onJumpNode}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'hero-break-missing-key' }),
    ).toBeTruthy();
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'hero-break-key-jump' }),
    ).toHaveLength(0);

    // 3. 条件齐备：展示服丹前后成功率与失败代价，勾选破境丹后触发 onBreak(true)
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <HeroCard
            hero={makeHero({
              layer: 9,
              exp: 120,
              need: 120,
              bottleneck: true,
              break_key: 'key_foundation',
              break_chance: [80, 95],
              keys: { key_foundation: 1 },
            })}
            pills={{ break: 2 }}
            elapsed={0}
            now={1700000000}
            busy={false}
            onBreak={onBreak}
            onQi={() => {}}
          />,
        ),
      );
    });
    const readyJson = JSON.stringify(rendered.toJSON());
    expect(readyJson).toContain('80%');
    expect(readyJson).toContain('95%');
    expect(readyJson).toContain('40%');
    expect(readyJson).toContain('不会丢失机缘');

    const checkbox = rendered.root.findByType('input');
    await act(async () => {
      checkbox.props.onChange({ target: { checked: true } });
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'hero-break-submit' })
        .props.onClick();
    });
    expect(onBreak).toHaveBeenCalledWith(true);

    // 4. 化神上限（break_key 为空）：隐藏所有突破与修为缺口按钮
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <HeroCard
            hero={makeHero({
              realm: 4,
              layer: 9,
              exp: 999,
              need: 999,
              bottleneck: true,
              break_key: '',
              break_key_node: '',
              break_chance: [0, 0],
            })}
            pills={{ break: 3 }}
            elapsed={0}
            now={1700000000}
            busy={false}
            onBreak={onBreak}
            onQi={() => {}}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'hero-break-max' }),
    ).toBeTruthy();
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'hero-break-submit' }),
    ).toHaveLength(0);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'hero-cultivate-jump' }),
    ).toHaveLength(0);
  });
});

describe('Wendao V1 · A4 落败复盘、本地试剑与回到本关', () => {
  test('复盘提供「去试剑」（练习不影响正式进度）与「回到本关」，且有新局时不遮挡当前战斗', async () => {
    const store = makeStore();
    const onPractice = mock(() => {});
    const onReturnStage = mock(() => {});
    const returnTarget = {
      token: 'tok-trial',
      kind: 'trial',
      node: '',
      step: 0,
      trial: 2,
      week: '2026-W50',
      prevClears: 0,
    };

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <BattleStage
            hero={makeHero()}
            busy={false}
            fight={null}
            ended={{
              won: false,
              fled: false,
              returnTarget,
              ticks: 180,
              kills: 1,
              damage_dealt: 60,
              damage_taken: 100,
              events: [{ k: 'hero_review', s: 'slow' }],
            }}
            onClear={() => {}}
            onFlee={() => {}}
            onBack={() => {}}
            onGo={() => {}}
            onPractice={onPractice}
            onReturnStage={onReturnStage}
          />,
        ),
      );
    });

    expect(JSON.stringify(rendered.toJSON())).toContain('练习不影响正式进度');
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'defeat-review-practice' })
        .props.onClick();
      rendered.root
        .findByProps({ 'data-testid': 'defeat-review-return' })
        .props.onClick();
    });
    expect(onPractice).toHaveBeenCalledTimes(1);
    expect(onReturnStage).toHaveBeenCalledWith(returnTarget);

    // 若 hero.battle 已是另一场新战斗，旧 ended 不得遮挡新局
    await act(async () => {
      rendered.update(
        wrap(
          store,
          <BattleStage
            hero={makeHero({ battle: { node: 'c1_backhill', token: 'tok-new' } })}
            busy={false}
            fight={null}
            ended={{
              won: false,
              fled: false,
              returnTarget,
              ticks: 180,
              kills: 1,
              damage_dealt: 60,
              damage_taken: 100,
              events: [{ k: 'hero_review', s: 'slow' }],
            }}
            onClear={() => {}}
            onFlee={() => {}}
            onBack={() => {}}
            onGo={() => {}}
            onPractice={onPractice}
            onReturnStage={onReturnStage}
          />,
        ),
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'defeat-review-return' }),
    ).toHaveLength(0);
    expect(JSON.stringify(rendered.toJSON())).toContain('这一场已经开始过了');
  });
});

describe('Wendao V1 · A5 登顶后共用推荐选择器', () => {
  const baseText = {
    regions: { qinglan: { name: '青岚山' }, chixia: { name: '赤霞原' } },
  };
  const summitGoal = { key: 'summit', part: 'journey', tab: 'steps' };

  test('严格按优先级返回：进行中活动 > 周天试炼 > 支线 > 悬赏 > 回顾问心阶与查看世界，且保留「问心无愧」', () => {
    const allTodos = [
      { key: 'trial', part: 'journey', tab: 'trial', n: 2 },
      { key: 'side', part: 'journey', tab: 'map', s: 'ql_well', n: 1 },
      { key: 'bounties', part: 'world', view: 'bounties', region: 1, n: 2 },
    ];

    // 1. 进行中活动优先（游历）
    const recActive = selectSummitRecommendation({
      agenda: { goal: summitGoal, todos: allTodos },
      hero: makeHero({ steps: 50, travel: { region: 1, started: 100 } }),
      worldState: {},
      t: tDirect,
      text: baseText,
    });
    expect(recActive.title).toBe('问心无愧');
    expect(recActive.primary.key).toBe('travel');
    expect(recActive.primary.target).toEqual({
      part: 'world',
      region: 1,
      view: 'travel',
    });

    // 2. 周天试炼优先于支线与悬赏
    const recTrial = selectSummitRecommendation({
      agenda: { goal: summitGoal, todos: allTodos },
      hero: makeHero({ steps: 50 }),
      worldState: {},
      t: tDirect,
      text: baseText,
    });
    expect(recTrial.primary.key).toBe('trial');
    expect(recTrial.primary.target).toEqual({ part: 'journey', tab: 'trial' });

    // 3. 只有支线与悬赏时优先支线
    const recSide = selectSummitRecommendation({
      agenda: { goal: summitGoal, todos: allTodos.slice(1) },
      hero: makeHero({ steps: 50 }),
      worldState: {},
      t: tDirect,
      text: baseText,
    });
    expect(recSide.primary.key).toBe('side');
    expect(recSide.primary.target).toEqual({
      part: 'journey',
      tab: 'map',
      node: 'ql_well',
    });

    // 4. 只有悬赏时推荐悬赏
    const recBounty = selectSummitRecommendation({
      agenda: { goal: summitGoal, todos: allTodos.slice(2) },
      hero: makeHero({ steps: 50 }),
      worldState: {},
      t: tDirect,
      text: baseText,
    });
    expect(recBounty.primary.key).toBe('bounties');
    expect(recBounty.primary.target).toEqual({
      part: 'world',
      view: 'bounties',
      region: 1,
    });

    // 5. 全清回退：回顾问心阶 + 查看世界，绝不编造第 51 阶
    const recFallback = selectSummitRecommendation({
      agenda: { goal: summitGoal, todos: [] },
      hero: makeHero({ steps: 50 }),
      worldState: {},
      t: tDirect,
      text: baseText,
    });
    expect(recFallback.isFallback).toBe(true);
    expect(recFallback.primary.label).toBe('回顾问心阶');
    expect(recFallback.primary.target).toEqual({
      part: 'journey',
      tab: 'steps',
    });
    expect(recFallback.secondary.label).toBe('查看世界');
    expect(recFallback.secondary.target).toEqual({ part: 'world', region: 0 });
    expect(JSON.stringify(recFallback)).not.toContain('51');
  });

  test('PhoneShell ContextStrip 与 Agenda 渲染完全一致的登顶推荐与全清双按钮', async () => {
    const summitAgenda = { goal: summitGoal, todos: [], guide: [] };
    const onGo = mock(() => {});
    const store = makeStore({
      hero: makeHero({ realm: 4, steps: 50, steps_open: true }),
      agenda: summitAgenda,
      go: onGo,
    });

    await act(async () => {
      rendered = create(
        wrap(
          store,
          <>
            <ContextStrip />
            <Agenda agenda={summitAgenda} onGo={onGo} />
          </>,
        ),
      );
    });

    const json = JSON.stringify(rendered.toJSON());
    expect(json).toContain('问心无愧');
    expect(json).toContain('回顾问心阶');
    expect(json).toContain('查看世界');
    expect(json).not.toContain('51');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'agenda-summit-world' })
        .props.onClick();
    });
    expect(onGo).toHaveBeenCalledWith({ part: 'world', region: 0 });
  });
});
