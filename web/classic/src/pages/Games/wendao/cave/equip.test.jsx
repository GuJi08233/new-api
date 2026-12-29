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
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';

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
  mock.module('@douyinfe/semi-ui', () => ({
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
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </button>
    ),
    Card: ({ children }) => <div>{children}</div>,
    Checkbox: ({ children }) => <label>{children}</label>,
    Collapse: Object.assign(({ children }) => <div>{children}</div>, {
      Panel: ({ children }) => <div>{children}</div>,
    }),
    ConfigProvider: ({ children }) => <>{children}</>,
    Divider: () => null,
    Dropdown: Object.assign(({ children }) => <>{children}</>, {
      Menu: ({ children }) => <div>{children}</div>,
      Item: ({ children }) => <div>{children}</div>,
    }),
    Empty: ({ title, children }) => (
      <div>
        {title}
        {children}
      </div>
    ),
    Input: () => <input />,
    InputNumber: () => <input type='number' />,
    Modal: { confirm: () => ({ destroy() {} }) },
    Pagination: () => null,
    Popover: ({ children }) => <>{children}</>,
    Progress: () => null,
    Radio: Object.assign(({ children }) => <label>{children}</label>, {
      Group: ({ children }) => <div>{children}</div>,
    }),
    RadioGroup: ({ children }) => <div>{children}</div>,
    Select: Object.assign(({ children }) => <select>{children}</select>, {
      Option: ({ children }) => <option>{children}</option>,
    }),
    Spin: ({ children }) => <div>{children}</div>,
    Switch: () => <input type='checkbox' />,
    TabPane: ({ children }) => <div>{children}</div>,
    Table: () => null,
    Tabs: Object.assign(({ children }) => <div>{children}</div>, {
      TabPane: ({ children }) => <div>{children}</div>,
    }),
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
  }));
  globalThis[flag] = true;
}

function ensureLeafMock(specifier, requiredKey, factory) {
  const resolved = require.resolve(specifier);
  const cached = require.cache[resolved];
  if (cached?.exports && requiredKey in cached.exports) {
    return;
  }
  mock.module(specifier, factory);
}

const i18n = i18next.createInstance();
let DungeonTextProvider;
let SectTextProvider;
let Forge;
let Beasts;
let Gear;
let StatSheet;
let ArmsPanel;
let WendaoConfirmProvider;
let WendaoContext;
let roomEffect;

beforeAll(async () => {
  ensureSemiMock();
  ensureLeafMock('../../../../helpers', 'API', () => ({
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  ensureLeafMock(
    '../../../../helpers/utils',
    'getUserIdFromLocalStorage',
    () => ({
      getUserIdFromLocalStorage: () => 42,
    }),
  );
  ensureLeafMock('../../common/sound', 'playSound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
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
  ({ WendaoContext } = await import('../store'));
  ({ default: Forge } = await import('./Forge'));
  ({ default: Beasts } = await import('./Beasts'));
  ({ default: Gear } = await import('../journey/Gear'));
  ({ default: StatSheet } = await import('../journey/StatSheet'));
  ({ default: ArmsPanel } = await import('../world/ArmsPanel'));
  ({ roomEffect } = await import('./text'));
});

function makeEquipInfo() {
  const mkOdds = (arr) => Array.from({ length: 10 }, () => arr);
  return {
    max_potion_stack: 5,
    potion_recipes: [],
    refine: {
      bless: 10,
      strength_max: 3,
      hp: 3,
      block: 2,
      edge_step: 5,
      kinds: { warrior_heart: 'edge' },
      steps: [{ level: 1, cost: { stone: 100, ore: 50 }, chance: 100 }],
    },
    equip: {
      slots: ['weapon_charm', 'robe', 'pendant', 'boots'],
      qualities: 5,
      max_bag: 40,
      forge_costs: [
        { stone: 120, ore: 60 },
        { stone: 220, ore: 110 },
      ],
      reforge_essence: [10, 20, 35, 60, 100],
      reforge_stone: [60, 120, 220, 380, 600],
      dismantle_essence: [8, 18, 35, 70, 140],
      catalysts: [
        { key: '' },
        { key: 'zhuguo', rare: 'zhuguo' },
        { key: 'lingzhi', rare: 'lingzhi' },
        { key: 'lotus', rare: 'lotus' },
      ],
      odds: {
        '': mkOdds([35, 38, 20, 6, 1]),
        zhuguo: mkOdds([20, 43, 26, 10, 1]),
        lingzhi: mkOdds([15, 24, 34, 20, 7]),
        lotus: mkOdds([10, 18, 6, 45, 21]),
      },
      sets: [
        {
          element: 0,
          two: { damage: 8, pierce: 1 },
          four: { damage: 16, pierce: 1, reach: 15 },
        },
        {
          element: 1,
          two: { vigor: 25, regen: 20 },
          four: { vigor: 50, regen: 40, ward: 1 },
        },
      ],
    },
  };
}

function makeGearHero(overrides = {}) {
  const g1 = {
    id: 1,
    slot: 'weapon_charm',
    quality: 3,
    element: 0,
    realm: 1,
    enhance: 2,
    score: 268,
    base: { stat: 'damage', val: 19 },
    affixes: [
      { stat: 'haste', val: 6 },
      { stat: 'pierce', val: 1 },
    ],
  };
  const g2 = {
    id: 2,
    slot: 'robe',
    quality: 2,
    element: 0,
    realm: 1,
    enhance: 0,
    score: 128,
    base: { stat: 'vigor', val: 38 },
    affixes: [{ stat: 'ward', val: 1 }],
  };
  const g3 = {
    id: 3,
    slot: 'weapon_charm',
    quality: 4,
    element: 1,
    realm: 1,
    enhance: 0,
    score: 222,
    base: { stat: 'damage', val: 23 },
    affixes: [{ stat: 'speed', val: 10 }],
  };
  const equipSummary = {
    equipped: { weapon_charm: g1, robe: g2 },
    sets: [{ element: 0, count: 2, pieces: 2, mods: { damage: 8, pierce: 1 } }],
    gear_mods: { damage: 24, haste: 7, pierce: 1, vigor: 38, ward: 1 },
    set_mods: { damage: 8, pierce: 1 },
    total_mods: { damage: 32, haste: 7, pierce: 2, vigor: 38, ward: 1 },
    score: 453,
    active_element: 0,
  };
  return {
    realm: 1,
    cave: { forge: 4 },
    relics: ['warrior_heart'],
    worn: ['warrior_heart'],
    relic_slots: 3,
    potion_slots: 2,
    alchemy: 1,
    potions: {},
    keys: {},
    refine: {},
    bless: {},
    refine_bonus: { hp: 0, block: 0, strength: 0 },
    relic_bonuses: [],
    gear_bag: [g1, g2, g3],
    equip: { weapon_charm: 1, robe: 2 },
    essence: 120,
    equip_summary: equipSummary,
    sheet: {
      hp: [{ key: 'class', n: 80 }],
      hp_cap: 500,
      strength: [{ key: 'realm', n: 1 }],
      strength_cap: 30,
      block: [{ key: 'refine', n: 0 }],
      block_cap: 120,
      rate: [
        { key: 'base', n: 10 },
        { key: 'realm', n: 2 },
        { key: 'array', n: 0 },
        { key: 'quiet', n: 0 },
      ],
      meditation_pct: 0,
      equip: equipSummary,
    },
    ...overrides,
  };
}

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (Array.isArray(node.children)) return node.children.map(textOf).join('');
  return '';
}

function wrap(node) {
  return (
    <I18nextProvider i18n={i18n}>
      <DungeonTextProvider>
        <SectTextProvider>{node}</SectTextProvider>
      </DungeonTextProvider>
    </I18nextProvider>
  );
}

describe('本命法器前端 UI（Forge / Gear / StatSheet）', () => {
  let rendered = null;

  afterEach(async () => {
    if (rendered) {
      await act(async () => {
        rendered.unmount();
      });
      rendered = null;
    }
  });

  test('Forge 器室支持锻造法器、洗练熔炼与旧法宝祭炼三栏切换', async () => {
    const forgedItem = {
      id: 9,
      slot: 'robe',
      quality: 3,
      element: 2,
      realm: 1,
      base: { stat: 'vigor', val: 48 },
      affixes: [{ stat: 'regen', val: 20 }],
    };
    const actFn = mock((action) => {
      if (action === 'forge_gear') {
        return Promise.resolve({
          events: [{ k: 'hero_gear_forge', s: 'robe', n: 9, v: 3 }],
          hero: { gear_bag: [forgedItem] },
        });
      }
      return Promise.resolve({ events: [] });
    });
    const info = makeEquipInfo();
    const hero = makeGearHero();

    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={hero}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            rare={{ zhuguo: 2, lingzhi: 1, lotus: 0 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    // 选择道袍 + 九叶灵芝催化剂并锻造
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-slot-robe' })
        .props.onClick();
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-catalyst-lingzhi' })
        .props.onClick();
    });
    const oddsText = textOf(
      rendered.root.findByProps({ 'data-testid': 'forge-odds-row' }),
    );
    expect(oddsText).toContain('仙器');
    expect(oddsText).toContain('7');

    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'forge-gear-submit' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('forge_gear', {
      item: 'robe',
      option: 'lingzhi',
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'forge-gear-preview' }),
    ).toHaveLength(1);

    // 切到洗练熔炼：洗练已穿戴法器 & 熔炼未穿戴法器
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-reforge' })
        .props.onClick();
    });
    const card3 = rendered.root.findByProps({
      'data-testid': 'reforge-gear-3',
    });
    await act(async () => {
      await card3.findAllByType('button')[0].props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('reforge_gear', { index: 3 });
    const card3After = rendered.root.findByProps({
      'data-testid': 'reforge-gear-3',
    });
    await act(async () => {
      await card3After.findAllByType('button')[1].props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('dismantle_gear', { index: 3 });

    // 切到法宝祭炼：旧祭炼功能完整保留
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-refine' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'forge-refine-panel' }),
    ).toHaveLength(1);
    const refineBtn = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '祭炼');
    expect(refineBtn).toBeTruthy();
    await act(async () => {
      await refineBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('refine', { item: 'warrior_heart' });
  });

  test('器室 10/11/14 级的祭炼上限统一截断到规则的 +10', async () => {
    const info = makeEquipInfo();
    info.refine.steps = Array.from({ length: 10 }, (_, index) => ({
      level: index + 1,
      cost: { stone: 100, ore: 50 },
      chance: 100,
    }));
    const expected = {
      10: '法宝最多祭炼到 +10',
      11: '法宝最多祭炼到 +10',
      14: '法宝最多祭炼到 +10',
    };
    for (const level of [10, 11, 14]) {
      expect(roomEffect(i18n.t, info, 'forge', level)).toBe(expected[level]);
    }

    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={makeGearHero({ cave: { forge: 14 } })}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            rare={{ zhuguo: 2, lingzhi: 1, lotus: 0 }}
            busy={false}
            act={mock(() => Promise.resolve({ events: [] }))}
          />,
        ),
      );
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-refine' })
        .props.onClick();
    });
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'forge-refine-panel' }),
      ),
    ).toContain('器室 14 级：法宝最多祭炼到 +10');
  });

  test('refine 与锻造收到 replayed 空事件时清掉旧反馈，不显示失败闪光', async () => {
    const forgedItem = {
      id: 9,
      slot: 'weapon_charm',
      quality: 3,
      element: 0,
      realm: 1,
      enhance: 0,
      base: { stat: 'damage', val: 48 },
      affixes: [{ stat: 'regen', val: 20 }],
    };
    let forgeCalls = 0;
    let refineCalls = 0;
    const actFn = mock((action) => {
      if (action === 'forge_gear') {
        forgeCalls += 1;
        return Promise.resolve(
          forgeCalls === 1
            ? {
                events: [{ k: 'hero_gear_forge', n: forgedItem.id }],
                hero: { gear_bag: [forgedItem] },
              }
            : { replayed: true, events: [] },
        );
      }
      if (action === 'refine') {
        refineCalls += 1;
        return Promise.resolve(
          refineCalls === 1
            ? { events: [{ k: 'hero_refine', s: 'warrior_heart', n: 1 }] }
            : { replayed: true, events: [] },
        );
      }
      return Promise.resolve({ events: [] });
    });
    const info = makeEquipInfo();
    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={makeGearHero()}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            rare={{ zhuguo: 2, lingzhi: 1, lotus: 0 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });
    const forgeSubmit = rendered.root.findByProps({
      'data-testid': 'forge-gear-submit',
    });
    await act(async () => forgeSubmit.props.onClick());
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'forge-gear-preview' }),
    ).toHaveLength(1);
    await act(async () => forgeSubmit.props.onClick());
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'forge-gear-preview' }),
    ).toHaveLength(0);

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-refine' })
        .props.onClick();
    });
    const refineButton = () =>
      rendered.root
        .findAllByType('button')
        .find((button) => button.props.children === '祭炼');
    await act(async () => refineButton().props.onClick());
    expect(
      rendered.root.findAll(
        (node) =>
          typeof node.props.className === 'string' &&
          node.props.className.includes('is-flash-ok'),
      ),
    ).toHaveLength(1);
    await act(async () => refineButton().props.onClick());
    expect(
      rendered.root.findAll(
        (node) =>
          typeof node.props.className === 'string' &&
          node.props.className.includes('is-flash-fail'),
      ),
    ).toHaveLength(0);
  });

  test('Gear 列表过滤损坏行后，试穿仍排除与其同编号的法器', () => {
    const hero = makeGearHero();
    hero.gear_bag.push({ id: 3 });
    act(() => {
      rendered = create(
        wrap(
          <Gear
            info={makeEquipInfo()}
            hero={hero}
            res={{}}
            busy={false}
            act={mock()}
          />,
        ),
      );
    });
    const picker = rendered.root.findByProps({
      'data-testid': 'artifact-compare-select',
    });
    expect(picker.props.disabled).toBe(true);
    expect(
      picker.findAllByType('option').map((option) => option.props.value),
    ).toEqual([0]);
  });

  test('Gear 行囊展示四槽位纸娃娃、五行套装徽章、属性对比与一键操作', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeEquipInfo();
    const hero = makeGearHero();

    await act(async () => {
      rendered = create(
        wrap(
          <Gear
            info={info}
            hero={hero}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    // 四槽位完整渲染，且激活的 2 件金系套装与总加成可见
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'paperdoll-weapon_charm' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'paperdoll-boots' }),
    ).toHaveLength(1);
    const setsText = textOf(
      rendered.root.findByProps({ 'data-testid': 'gear-active-sets' }),
    );
    expect(setsText).toContain('庚金剑意');
    expect(setsText).toContain('2件');

    // 试穿只读，确认后与行囊穿戴复用同一个操作。
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'artifact-compare-select' })
        .props.onChange({ target: { value: '3' } });
    });
    expect(actFn).not.toHaveBeenCalled();
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'artifact-compare-equip' })
        .props.onClick();
    });
    expect(actFn.mock.calls).toEqual([['equip_gear', { index: 3 }]]);
    actFn.mockClear();

    // 行囊中未穿戴的 3 号仙器兵印带属性差值，点击穿戴触发 equip_gear
    const bagCard3 = rendered.root.findByProps({
      'data-testid': 'bag-gear-3',
    });
    const diffChips = bagCard3.findAll(
      (node) =>
        typeof node.props.className === 'string' &&
        node.props.className.includes('eq-diff-chip'),
    );
    expect(diffChips.length).toBeGreaterThan(0);

    const equipBtn = bagCard3
      .findAllByType('button')
      .find((btn) => btn.props.children === '穿戴');
    expect(equipBtn).toBeTruthy();
    await act(async () => {
      equipBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('equip_gear', { index: 3 });

    // 纸娃娃上点击卸下触发 unequip_gear
    const unequipBtn = rendered.root
      .findByProps({ 'data-testid': 'paperdoll-robe' })
      .findAllByType('button')
      .find((btn) => btn.props.children === '卸下');
    expect(unequipBtn).toBeTruthy();
    await act(async () => {
      unequipBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('unequip_gear', { item: 'robe' });
  });

  test('StatSheet 展示本命法器与五行套装属性分解行', async () => {
    const hero = makeGearHero();

    await act(async () => {
      rendered = create(
        wrap(
          <StatSheet
            sheet={hero.sheet}
            rate={20}
            hp={150}
            mods={hero.equip_summary.total_mods}
            beastMods={null}
            relicBonuses={[]}
          />,
        ),
      );
    });

    const row = rendered.root.findByProps({
      'data-testid': 'stat-sheet-equip',
    });
    const text = textOf(row);
    expect(text).toContain('本命法器与套装');
    expect(text).toContain('已穿戴 2 / 4 件');
    expect(text).toContain('评分 453');
    expect(text).toContain('庚金剑意');
  });

  test('Forge 支持注灵强化(+0..+5)、评分展示与锁定词条洗练', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeEquipInfo();
    const hero = makeGearHero();
    hero.essence = 500;

    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={hero}
            res={{ stone: 5000, ore: 3000, herb: 500 }}
            rare={{}}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-reforge' })
        .props.onClick();
    });

    // g1 显示 +2 强化徽章与评分 268
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'gear-enhance-badge-1' }),
      ),
    ).toBe('+2');
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'gear-score-1' })),
    ).toContain('268');

    // 点击锁定第 1 条词条并执行锁词洗练
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'lock-affix-1-0' })
        .props.onClick();
    });
    const card1Text = textOf(
      rendered.root.findByProps({ 'data-testid': 'reforge-gear-1' }),
    );
    expect(card1Text).toContain('已锁定词条');
    expect(card1Text).toContain('96'); // 60 * 1.6 = 96 essence

    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'reforge-submit-1' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('reforge_gear', {
      index: 1,
      option: '0',
    });

    // 一键注灵强化触发 enhance_gear
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'enhance-gear-1' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('enhance_gear', { index: 1 });
  });

  test('Beasts 展示灵兽战场主动灵技、冷却与五行共鸣徽章', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = {
      beast: {
        max_bond: 100,
        max_name: 8,
        den_level_cap: 3,
        stage_levels: [10, 20, 30],
        feeds_per_day: 6,
        lure_cooldown: 28800,
        hatch: 14400,
        exp_need: Array.from({ length: 31 }, () => 100),
        evolutions: [
          { cost: { stone: 2000, herb: 1000 }, rare: 'zhuguo', rare_n: 2 },
        ],
        feeds: [
          { key: 'herb', exp: 60, cost: { herb: 100 } },
          { key: 'qi', exp: 400, pill: 'qi' },
          { key: 'peiyuan', exp: 700, pill: 'peiyuan' },
        ],
        baits: [{ key: 'plain', cost: { stone: 300, herb: 200 }, fox_pct: 0 }],
      },
    };
    const hero = {
      cave: { den: 5 },
      beast_slots: 2,
      beast_out: 1,
      lure_ready: 0,
      equip_summary: { sets: [{ element: 0, count: 2, pieces: 2 }] },
      beasts: [
        {
          id: 1,
          kind: 'baihu',
          name: '',
          aptitude: 4,
          level: 12,
          cap: 15,
          exp: 20,
          stage: 1,
          bond: 30,
          power: 24,
          played_today: false,
          fed_today: 0,
          mods: { damage: 8, haste: 12 },
          element: 0,
          resonance: true,
          skill_cd: 240,
        },
        {
          id: 2,
          kind: 'que',
          name: '',
          aptitude: 3,
          level: 5,
          cap: 10,
          exp: 10,
          stage: 0,
          bond: 10,
          power: 12,
          played_today: false,
          fed_today: 0,
          mods: { damage: 5, speed: 8 },
          element: 3,
          resonance: false,
          skill_cd: 300,
        },
      ],
    };

    await act(async () => {
      rendered = create(
        <WendaoConfirmProvider>
          {wrap(
            <Beasts
              info={info}
              hero={hero}
              res={{ stone: 1000, herb: 1000 }}
              pills={{ qi: 1, peiyuan: 0 }}
              rare={{}}
              now={1000}
              busy={false}
              act={actFn}
            />,
          )}
        </WendaoConfirmProvider>,
      );
    });

    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'beast-resonance-1' })),
    ).toContain('五行共鸣已激活');
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'beast-resonance-2' }),
    ).toHaveLength(0);

    const skill1 = textOf(
      rendered.root.findByProps({ 'data-testid': 'beast-skill-1' }),
    );
    expect(skill1).toContain('金刃疾袭');
    expect(skill1).toContain('4.0');
    const skill2 = textOf(
      rendered.root.findByProps({ 'data-testid': 'beast-skill-2' }),
    );
    expect(skill2).toContain('离火羽雨');
    expect(skill2).toContain('5.0');
  });

  test('ArmsPanel 展示参悟绝学条带并支持消耗器魂灵石直接参悟捆仙索', async () => {
    const onComprehend = mock(() => Promise.resolve());
    const shell = {
      info: {
        journey: {
          arm_comprehend: [
            {
              id: 'arm_whip',
              kind: 'weapon',
              target: 'whip',
              min_realm: 2,
              essence: 80,
              stone: 600,
            },
            {
              id: 'skill_shadow_step',
              kind: 'skill',
              target: 'shadow_step',
              min_realm: 3,
              alt_node: 'gx_warden',
              essence: 140,
              stone: 1200,
            },
            {
              id: 'skill_meteor_fall',
              kind: 'skill',
              target: 'meteor_fall',
              min_realm: 3,
              alt_node: 'gx_warden',
              essence: 140,
              stone: 1200,
            },
          ],
        },
      },
      heroState: {
        hero: { realm: 2, essence: 200, nodes: {} },
        res: { stone: 2000 },
      },
      worldState: {},
    };
    const arms = {
      weapons: ['sword', 'talisman'],
      skills: ['quake'],
      loadout: { weapons: ['sword', 'talisman'], skill: 'quake' },
    };

    await act(async () => {
      rendered = create(
        <WendaoContext.Provider value={shell}>
          {wrap(<ArmsPanel arms={arms} onComprehend={onComprehend} />)}
        </WendaoContext.Provider>,
      );
    });

    const stripText = textOf(
      rendered.root.findByProps({ 'data-testid': 'arms-comprehend-strip' }),
    );
    expect(stripText).toContain('捆仙索');
    expect(stripText).toContain('踏影连斩');
    expect(stripText).toContain('陨星坠');

    // 金丹境可参悟捆仙索，但踏影连斩需元婴境或击败守阵古尊
    const whipBtn = rendered.root.findByProps({
      'data-testid': 'comprehend-arm_whip',
    });
    const shadowBtn = rendered.root.findByProps({
      'data-testid': 'comprehend-skill_shadow_step',
    });
    expect(whipBtn.props.disabled).toBe(false);
    expect(shadowBtn.props.disabled).toBe(true);

    await act(async () => {
      await whipBtn.props.onClick();
    });
    expect(onComprehend).toHaveBeenCalledWith('arm_whip');
  });

  test('Gear 展示 3 槽位流派配装方案、方案保护标签与一键切换/保存/清除', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeEquipInfo();
    const hero = makeGearHero();
    hero.beasts = [
      { id: 11, kind: 'baihu', name: '雪牙' },
      { id: 12, kind: 'que', name: '' },
    ];
    hero.build_presets = [
      {
        name: '攻伐剑修',
        equip: { weapon_charm: 3, robe: 2 },
        weapons: ['sword', 'flying_sword'],
        skill: 'blades',
        beast: 11,
      },
      null,
      { name: '巡游中', beast: 12 },
    ];
    hero.beast_patrols = [{ id: 1, beast_id: 12 }];

    await act(async () => {
      rendered = create(
        wrap(
          <Gear
            info={info}
            hero={hero}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    // 3 个方案槽位完整渲染，第 1 格展示名称、法器数、武器、法术、灵兽
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'build-preset-slot-0' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'build-preset-slot-2' }),
    ).toHaveLength(1);
    const slot0Text = textOf(
      rendered.root.findByProps({ 'data-testid': 'build-preset-slot-0' }),
    );
    expect(slot0Text).toContain('攻伐剑修');
    expect(slot0Text).toContain('法器 2/4');
    expect(slot0Text).toContain('长剑 / 飞剑');
    expect(slot0Text).toContain('剑阵');
    expect(slot0Text).toContain('雪牙');

    // 行囊中被方案引用的 3 号、2 号法器带「方案保护」标签，未被方案引用的 1 号不带
    expect(
      textOf(
        rendered.root.findByProps({
          'data-testid': 'bag-preset-protected-3',
        }),
      ),
    ).toContain('方案保护');
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'bag-preset-protected-1',
      }),
    ).toHaveLength(0);

    // 只有引用巡游灵兽的方案禁用切换。
    expect(
      rendered.root.findByProps({ 'data-testid': 'build-preset-apply-2' }).props
        .disabled,
    ).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-testid': 'build-preset-apply-0' }).props
        .disabled,
    ).toBe(false);

    // 一键切换方案 0
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'build-preset-apply-0' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('apply_build_preset', { index: 0 });

    // 给空槽位 1 命名并保存当前配置
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'build-preset-name-1' })
        .props.onChange({ target: { value: '玄盾续航' } });
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'build-preset-save-1' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('save_build_preset', {
      index: 1,
      name: '玄盾续航',
    });

    // 清除方案 0
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'build-preset-delete-0' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('delete_build_preset', { index: 0 });
  });

  test('Gear 与 Forge 支持一键批量熔炼预览（跳过穿戴与方案保护、计入玄铁脉涌）并确认执行', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeEquipInfo();
    const hero = makeGearHero();
    hero.gear_bag = [
      // id=1: 穿戴中，凡品 -> 跳过
      {
        id: 1,
        slot: 'weapon_charm',
        quality: 0,
        element: 0,
        realm: 0,
        enhance: 0,
        base: { stat: 'damage', val: 4 },
        affixes: [],
      },
      // id=2: 方案保护中，凡品 -> 跳过
      {
        id: 2,
        slot: 'robe',
        quality: 0,
        element: 0,
        realm: 0,
        enhance: 0,
        base: { stat: 'vigor', val: 10 },
        affixes: [],
      },
      // id=3: 可熔炼，凡品 realm=0 -> 8 魂 (iron_vein +20% -> 10 魂)
      {
        id: 3,
        slot: 'pendant',
        quality: 0,
        element: 1,
        realm: 0,
        enhance: 0,
        base: { stat: 'regen', val: 8 },
        affixes: [],
      },
      // id=4: 可熔炼，良品 realm=1 -> 18 + 2 = 20 魂 (iron_vein +20% -> 24 魂)
      {
        id: 4,
        slot: 'boots',
        quality: 1,
        element: 2,
        realm: 1,
        enhance: 0,
        base: { stat: 'speed', val: 8 },
        affixes: [],
      },
      // id=5: 可熔炼，上品 realm=0 -> 35 魂 (iron_vein +20% -> 42 魂)
      {
        id: 5,
        slot: 'boots',
        quality: 2,
        element: 3,
        realm: 0,
        enhance: 0,
        base: { stat: 'speed', val: 10 },
        affixes: [],
      },
    ];
    hero.equip = { weapon_charm: 1 };
    hero.equip_summary = {
      equipped: { weapon_charm: hero.gear_bag[0] },
      sets: [],
      total_mods: {},
      score: 36,
    };
    hero.build_presets = [{ name: '保留套', equip: { robe: 2 } }];
    hero.tide = { tide: { key: 'iron_vein', second_pct: 20 } };

    // 1. Gear.jsx 批量熔炼：默认仅凡品(1 件, 10 魂)，切到良品及以下(2 件, 34 魂)并确认
    await act(async () => {
      rendered = create(
        wrap(
          <Gear
            info={info}
            hero={hero}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'gear-bulk-preview' })),
    ).toContain('可熔炼 1 件（预计 +10 器魂');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'gear-bulk-grade-1' })
        .props.onClick();
    });
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'gear-bulk-preview' })),
    ).toContain('可熔炼 2 件（预计 +34 器魂');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'gear-bulk-trigger' })
        .props.onClick();
    });
    expect(actFn).not.toHaveBeenCalled();

    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'gear-bulk-confirm' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('batch_dismantle_gear', {
      grade: 1,
      dismantle_preview: { ids: [3, 4], stone: 100, iron: 50, essence: 34 },
    });

    // 2. Forge.jsx 洗练熔炼栏：切到上品及以下(3 件, 10 + 24 + 42 = 76 魂)并确认
    await act(async () => {
      rendered.unmount();
    });
    rendered = null;
    actFn.mockClear();

    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={hero}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            rare={{}}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-reforge' })
        .props.onClick();
    });

    expect(
      textOf(
        rendered.root.findByProps({
          'data-testid': 'reforge-preset-protected-2',
        }),
      ),
    ).toContain('方案保护');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-bulk-grade-2' })
        .props.onClick();
    });
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'forge-bulk-preview' }),
      ),
    ).toContain('可熔炼 3 件（预计 +76 器魂');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-bulk-trigger' })
        .props.onClick();
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'forge-bulk-confirm' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('batch_dismantle_gear', {
      grade: 2,
      dismantle_preview: { ids: [3, 4, 5], stone: 160, iron: 81, essence: 76 },
    });
  });

  test('Forge 与 Gear 展示灵纹印记徽章、6 道灵纹附魔选择器与灵韵继承转移面板', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeEquipInfo();
    info.equip.enchant_min_forge = 2;
    info.equip.enchant_essence = 35;
    info.equip.enchant_stone = 200;
    info.equip.enchant_rare = 'zhuguo';
    info.equip.enchant_score = 18;
    info.equip.inherit_stone_per_level = 50;
    info.equip.enchants = [
      { key: 'edge', stat: 'damage', val: 6 },
      { key: 'swift', stat: 'speed', val: 6 },
      { key: 'spirit', stat: 'regen', val: 10 },
      { key: 'guard', stat: 'vigor', val: 18 },
      { key: 'haste', stat: 'haste', val: 5 },
      { key: 'focus', stat: 'focus', val: 5 },
    ];

    const hero = makeGearHero();
    hero.cave.forge = 3;
    hero.essence = 100;
    hero.gear_bag = [
      // id=1: 已穿戴兵印 +1，已有破军纹附魔
      {
        id: 1,
        slot: 'weapon_charm',
        quality: 4,
        element: 0,
        realm: 2,
        enhance: 1,
        enchant: 'edge',
        score: 300,
        base: { stat: 'damage', val: 26 },
        affixes: [{ stat: 'haste', val: 6 }],
      },
      // id=2: 同槽位未穿戴兵印 +4（合法供体，质量 2 realm 1 -> 基础拆解 35+2=37 -> 返还 18 魂，灵石 200）
      {
        id: 2,
        slot: 'weapon_charm',
        quality: 2,
        element: 1,
        realm: 1,
        enhance: 4,
        score: 240,
        base: { stat: 'damage', val: 15 },
        affixes: [{ stat: 'speed', val: 6 }],
      },
      // id=3: 同槽位 +5 但受方案保护（不得作为供体）
      {
        id: 3,
        slot: 'weapon_charm',
        quality: 3,
        element: 2,
        realm: 1,
        enhance: 5,
        score: 350,
        base: { stat: 'damage', val: 19 },
        affixes: [{ stat: 'focus', val: 6 }],
      },
      // id=4: 异槽位道袍 +5（不得跨槽位继承给兵印）
      {
        id: 4,
        slot: 'robe',
        quality: 2,
        element: 0,
        realm: 1,
        enhance: 5,
        score: 260,
        base: { stat: 'vigor', val: 38 },
        affixes: [{ stat: 'ward', val: 1 }],
      },
    ];
    hero.equip = { weapon_charm: 1 };
    hero.equip_summary = {
      equipped: { weapon_charm: hero.gear_bag[0] },
      sets: [],
      total_mods: { damage: 35, haste: 7 },
      score: 300,
    };
    hero.build_presets = [{ name: '保留方案', equip: { weapon_charm: 3 } }];

    // 1. Forge.jsx 洗练熔炼栏：展示灵纹印记、打开 6 道灵纹附魔并替换附魔、执行灵韵继承
    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={hero}
            res={{ stone: 1000, ore: 500, herb: 200 }}
            rare={{ zhuguo: 2 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-reforge' })
        .props.onClick();
    });

    // 已附魔 1 号兵印展示发光灵纹印记徽章
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'forge-enchant-badge-1' }),
      ),
    ).toContain('破军纹');

    // 打开 1 号法器的灵纹附魔面板，验证 6 道灵纹与消耗预览，选择凝神纹并提交
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-enchant-toggle-1' })
        .props.onClick();
    });
    const enchantPanel = rendered.root.findByProps({
      'data-testid': 'forge-enchant-panel-1',
    });
    const panelText = textOf(enchantPanel);
    expect(panelText).toContain('破军纹');
    expect(panelText).toContain('追风纹');
    expect(panelText).toContain('聚灵纹');
    expect(panelText).toContain('镇魂纹');
    expect(panelText).toContain('迅雷纹');
    expect(panelText).toContain('凝神纹');
    expect(panelText).toContain('器魂 35');
    expect(panelText).toContain('灵石 200');
    expect(panelText).toContain('朱果 ×1');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-enchant-rune-1-focus' })
        .props.onClick();
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'forge-enchant-submit-1' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('enchant_gear', {
      index: 1,
      option: 'focus',
    });

    // 灵韵继承面板：仅 2 号(+4)可作为 1 号(+1)的同槽位供体，3 号(方案保护)和 4 号(道袍)均被排除
    const inheritPanel = rendered.root.findByProps({
      'data-testid': 'forge-inherit-panel',
    });
    expect(
      inheritPanel.findAllByProps({ 'data-testid': 'forge-inherit-donor-2' }),
    ).toHaveLength(1);
    expect(
      inheritPanel.findAllByProps({ 'data-testid': 'forge-inherit-donor-3' }),
    ).toHaveLength(0);
    expect(
      inheritPanel.findAllByProps({ 'data-testid': 'forge-inherit-donor-4' }),
    ).toHaveLength(0);
    const previewText = textOf(
      inheritPanel.findByProps({ 'data-testid': 'forge-inherit-preview' }),
    );
    expect(previewText).toContain('+1 → +4');
    expect(previewText).toContain('灵石 200');
    expect(previewText).toContain('返还器魂 +18');

    await act(async () => {
      await inheritPanel
        .findByProps({ 'data-testid': 'forge-inherit-submit' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('inherit_gear', {
      index: 1,
      target: 2,
      inherit_preview: {
        target_enhance: 1,
        target_enchant: 'edge',
        donor_enhance: 4,
        donor_enchant: '',
        stone_cost: 200,
      },
    });

    // 2. Gear.jsx：纸娃娃与行囊展示灵纹印记，且支持灵纹附魔与灵韵继承
    await act(async () => {
      rendered.unmount();
    });
    rendered = null;
    actFn.mockClear();

    await act(async () => {
      rendered = create(
        wrap(
          <Gear
            info={info}
            hero={hero}
            res={{ stone: 1000, ore: 500, herb: 200 }}
            rare={{ zhuguo: 2 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    expect(
      textOf(
        rendered.root.findByProps({
          'data-testid': 'paperdoll-enchant-badge-weapon_charm',
        }),
      ),
    ).toContain('破军纹');
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'bag-enchant-badge-1' }),
      ),
    ).toContain('破军纹');

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'gear-enchant-toggle-2' })
        .props.onClick();
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'gear-enchant-rune-2-guard' })
        .props.onClick();
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'gear-enchant-submit-2' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('enchant_gear', {
      index: 2,
      option: 'guard',
    });

    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'gear-inherit-submit' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('inherit_gear', {
      index: 1,
      target: 2,
      inherit_preview: {
        target_enhance: 1,
        target_enchant: 'edge',
        donor_enhance: 4,
        donor_enchant: '',
        stone_cost: 200,
      },
    });
  });

  test('Forge 洗练熔炼栏为 +5 灵宝展示「灵宝蜕仙」预览与按钮，支持触发 ascend_gear', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeEquipInfo();
    info.equip.ascend_essence = 180;
    info.equip.ascend_stone = 1200;
    info.equip.ascend_rare = 'lotus';
    info.equip.ascend_rare_count = 2;

    const spiritMax = {
      id: 11,
      slot: 'weapon_charm',
      quality: 3,
      element: 0,
      realm: 5,
      enhance: 5,
      enchant: 'edge',
      score: 420,
      base: { stat: 'damage', val: 31 },
      affixes: [
        { stat: 'haste', val: 8 },
        { stat: 'pierce', val: 1 },
      ],
    };
    const spiritLow = {
      id: 12,
      slot: 'robe',
      quality: 3,
      element: 1,
      realm: 5,
      enhance: 4,
      score: 300,
      base: { stat: 'vigor', val: 80 },
      affixes: [{ stat: 'ward', val: 1 }],
    };
    const immortalMax = {
      id: 13,
      slot: 'boots',
      quality: 4,
      element: 2,
      realm: 6,
      enhance: 5,
      score: 520,
      base: { stat: 'speed', val: 28 },
      affixes: [{ stat: 'dodge', val: 10 }],
    };
    const hero = {
      ...makeGearHero(),
      realm: 6,
      cave: { forge: 14 },
      essence: 300,
      gear_bag: [spiritMax, spiritLow, immortalMax],
      equip: { weapon_charm: 11 },
    };

    await act(async () => {
      rendered = create(
        wrap(
          <Forge
            info={info}
            hero={hero}
            res={{ stone: 2000, ore: 1000, herb: 500 }}
            rare={{ lotus: 3 }}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'forge-tab-reforge' })
        .props.onClick();
    });

    // 仅 +5 灵宝显示灵宝蜕仙条，+4 灵宝与仙器均不显示
    const ascendBar = rendered.root.findByProps({
      'data-testid': 'ascend-gear-bar-11',
    });
    expect(textOf(ascendBar)).toContain('灵宝蜕仙');
    expect(textOf(ascendBar)).toContain('180');
    expect(textOf(ascendBar)).toContain('1200');
    expect(textOf(ascendBar)).toContain('七彩莲');
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'ascend-gear-bar-12' }),
    ).toHaveLength(0);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'ascend-gear-bar-13' }),
    ).toHaveLength(0);

    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'ascend-gear-11' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('ascend_gear', { index: 11 });
  });

  test('万宝阁器魂(essence)归入资源分类并展示正确中文名', async () => {
    const { goodsCategory } = await import('../../sect/Market');
    const { goodsName } = await import('../../sect/parts');
    const { getResourceNames } = await import('../../sect/text');
    expect(goodsCategory('essence')).toBe('resource');
    const t = (k) => k;
    const text = {
      resources: getResourceNames(t),
      pills: {},
      rares: {},
      weapons: {},
      skills: {},
    };
    expect(goodsName(text, 'essence')).toBe('器魂');
  });
});
