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

import { WendaoClockContext } from '../context';
import meridianRules from './meridian_rules.fixture.json';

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
          data-testid={props['data-testid']}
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
let Cave;
let StatSheet;

beforeAll(async () => {
  ensureSemiMock();
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: {
      'zh-CN': {
        translation: { 'games.wendao.furnaceAdvisor.fire': '{{fire}} · {{n}}%' },
      },
    },
    interpolation: { escapeValue: false },
  });
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ default: Cave } = await import('./Cave'));
  ({ default: StatSheet } = await import('../journey/StatSheet'));
});

function makeCaveInfo() {
  return {
    cave: {
      rooms: ['quiet', 'spring', 'furnace', 'forge', 'den'],
      max_level: 10,
      quiet_pct: 5,
      spring_hp: 10,
      furnace_slots: [0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3],
      beast_slots: [0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3],
      costs: {
        quiet: Array(10).fill({ stone: 10 }),
        spring: Array(10).fill({ stone: 10 }),
        furnace: Array(10).fill({ stone: 10 }),
        forge: Array(10).fill({ stone: 10 }),
        den: Array(10).fill({ stone: 10 }),
      },
    },
    elixir: {
      slots: [0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3],
      max_stack: 99,
      golden_max: 5,
      furnace_score: 5,
      stoke_bonus: 15,
      mastery_score: 2,
      mastery_max: 10,
      grade_high: 85,
      grade_mid: 50,
      fires: [
        { key: 'gentle', score: 0, time_pct: 120, explode: 0 },
        { key: 'steady', score: 10, time_pct: 100, explode: 0 },
        { key: 'fierce', score: 25, time_pct: 80, explode: 15 },
      ],
      recipes: [
        {
          id: 'jingang',
          furnace: 1,
          graded: true,
          yield: 1,
          hours: 2,
          cost: { herb: 20 },
          effect: [10, 15, 22],
          battles: [3, 4, 5],
        },
      ],
    },
    refine: {
      bless: 5,
      strength_max: 10,
      kinds: { heart_jade: 'vital' },
      steps: [{ cost: { ore: 10 }, chance: 80 }],
      vital_hp: 5,
      guard_block: 3,
      edge_per: 2,
    },
    beast: {
      slots: [0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3],
      max_bond: 100,
      max_name: 8,
      den_level_cap: 5,
      stage_levels: [10, 20, 30],
      max_awaken: 3,
      awaken_power_pct: [0, 12, 25, 40],
      awaken_costs: [
        { stone: 1200, essence: 80, rare: 'zhuguo', rare_n: 1 },
        { stone: 2400, essence: 160, rare: 'lingzhi', rare_n: 1 },
        { stone: 4500, essence: 280, rare: 'lotus', rare_n: 2 },
      ],
      feeds_per_day: 6,
      lure_cooldown: 28800,
      hatch: 14400,
      exp_need: [0, 100, 200],
      evolutions: [{ cost: { stone: 50 }, rare: 'spirit_dew', rare_n: 1 }],
      feeds: [
        { key: 'herb', exp: 20, cost: { herb: 10 } },
        { key: 'qi', exp: 50, pill: 'qi' },
        { key: 'peiyuan', exp: 90, pill: 'peiyuan' },
      ],
      baits: [{ key: 'plain', cost: { herb: 20 }, fox_pct: 0 }],
    },
    ...meridianRules,
  };
}

function makeHero() {
  return {
    realm: 1,
    essence: 120,
    meridians: { ren: 1 },
    meridian_summary: {
      levels: { ren: 1 },
      total_levels: 1,
      max_levels: 24,
      spent_essence: 15,
      mods: { vigor: 12, regen: 8 },
      cultivate_pct: 0,
      beast_pct: 0,
      forge_luck_pct: 0,
    },
    room_cap: 5,
    cave: { quiet: 1, spring: 1, furnace: 2, forge: 1, den: 2 },
    furnace_slots: 1,
    furnaces: [
      {
        recipe: 'jingang',
        fire: 'steady',
        start: 100,
        end: 200,
        stoke_from: 130,
        stoke_to: 160,
        stoked: false,
        score: 20,
      },
    ],
    mastery: {},
    tempered: 0,
    temper_cap: 10,
    golden: 0,
    qi_ready: 0,
    bottleneck: false,
    buffs: { jingang: { power: 15, left: 2 } },
    elixirs: { jingang: [1, 0, 0] },
    relics: ['heart_jade'],
    worn: ['heart_jade'],
    refine: {},
    bless: {},
    refine_bonus: { hp: 0, block: 0, strength: 0 },
    beast_slots: 2,
    beast_out: 0,
    lure_ready: 0,
    beasts: [
      {
        id: 1,
        kind: 'azure_deer',
        name: '青鹿',
        stage: 0,
        level: 3,
        cap: 10,
        exp: 20,
        bond: 10,
        aptitude: 2,
        power: 10,
        played_today: false,
        fed_today: 0,
        mods: { vigor: 10 },
      },
    ],
  };
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.children);
}

function wrap(node) {
  return (
    <I18nextProvider i18n={i18n}>
      <WendaoConfirmProvider>
        <DungeonTextProvider>
          <SectTextProvider>{node}</SectTextProvider>
        </DungeonTextProvider>
      </WendaoConfirmProvider>
    </I18nextProvider>
  );
}

describe('Cave 洞府一级标签（M2 F18）', () => {
  let rendered = null;

  afterEach(async () => {
    if (rendered) {
      await act(async () => {
        rendered.unmount();
      });
      rendered = null;
    }
  });

  test('器室复用同一份行囊和报价，读不到穿戴摘要时仍能展开器谱', () => {
    const info = makeCaveInfo();
    info.equip = { max_bag: 40, catalysts: [{ key: '' }, { key: 'lotus' }] };
    const bag = mock(() => [{ id: 1, slot: 'robe', quality: 3 }]);
    const summary = mock(() => {
      throw new Error('unreadable summary');
    });
    const equip = mock(() => ({ robe: 1 }));
    const tide = mock(() => ({ tide: { key: 'iron_vein', second_pct: 20 } }));
    const chance = mock(() => 61);
    const row = Object.defineProperty([0, 0, 0, 61, 39], 3, { get: chance });
    const lotus = mock(() => row);
    const odds = mock(() =>
      Object.defineProperty({ '': row }, 'lotus', { get: lotus }),
    );
    const hero = Object.defineProperties(makeHero(), {
      gear_bag: { get: bag },
      tide: { get: tide },
      equip_summary: { get: summary },
      equip: { get: equip },
      forge_odds: { get: odds },
    });
    act(() => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={hero}
            res={{ stone: 440, ore: 220 }}
            rare={{ lotus: 1 }}
            pills={{}}
            now={250}
            busy={false}
            act={mock()}
            focus={{ view: 'forge' }}
          />,
        ),
      );
    });
    const find = (id) =>
      rendered.root.findByProps({ 'data-testid': 'forge-' + id });
    expect(lotus).not.toHaveBeenCalled();
    for (const id of [
      'codex-toggle',
      'codex-advisor-toggle',
      'catalyst-lotus',
    ]) {
      act(() => find(id).props.onClick());
    }
    expect(
      find('codex-advisor-report').findByType('progress').props.value,
    ).toBe(1);
    for (const get of [bag, summary, equip, tide, odds, lotus, chance]) {
      expect(get).toHaveBeenCalledTimes(1);
    }
  });

  test('炼器顾问跟随灵药选择，独立于图鉴，仍只由原按钮提交部位和灵药', async () => {
    const actFn = mock(async () => null);
    const info = makeCaveInfo();
    info.equip = {
      slots: ['weapon_charm', 'boots'],
      catalysts: [{ key: '' }, { key: 'lotus' }],
      max_bag: 40,
    };
    const hero = {
      ...makeHero(),
      forge_pity: { points: 4, max: 5 },
      gear_bag: [],
    };
    const page = (now, lotus) =>
      wrap(
        <Cave
          info={{ ...info }}
          hero={{ ...hero, now }}
          res={{ stone: 440, ore: 220, herb: now }}
          rare={{ lotus }}
          pills={{}}
          now={now}
          busy={false}
          act={actFn}
          focus={{ view: 'forge' }}
        />,
      );
    act(() => {
      rendered = create(page(250, 1));
    });
    const byId = (id) =>
      rendered.root.findByProps({ 'data-testid': 'forge-' + id });
    expect(byId('advisor-toggle').props['aria-expanded']).toBe(false);
    act(() => byId('advisor-toggle').props.onClick());
    expect(byId('codex-toggle').props['aria-expanded']).toBe(false);
    const report = byId('advisor-report').props;
    act(() => rendered.update(page(251, 1)));
    expect(byId('advisor-report').props).toBe(report);
    act(() => byId('slot-boots').props.onClick());
    act(() => byId('catalyst-lotus').props.onClick());
    expect(textOf(byId('advisor-decision'))).toBe(
      'games.wendao.forgeAdvisor.skipHerb',
    );
    act(() => rendered.update(page(252, 2)));
    expect(textOf(byId('advisor-decision'))).toBe(
      'games.wendao.forgeAdvisor.finish',
    );
    expect(actFn).not.toHaveBeenCalled();
    expect(byId('gear-submit').props.disabled).toBe(false);
    await act(async () => byId('gear-submit').props.onClick());
    expect(actFn.mock.calls).toEqual([
      ['forge_gear', { item: 'boots', option: 'lotus' }],
    ]);
  });

  test('器室使用当前穿戴与宗门库存预演注灵和洗练，不提交游戏操作', async () => {
    const actFn = mock(() => {});
    const info = makeCaveInfo();
    info.equip = {
      slots: ['weapon_charm', 'robe', 'pendant', 'boots'],
      max_bag: 40,
    };
    const hero = {
      ...makeHero(),
      equip: { robe: 7 },
      essence: 22,
      gear_bag: [
        {
          id: 7,
          slot: 'robe',
          element: 2,
          quality: 1,
          realm: 0,
          base: { stat: 'vigor', val: 20 },
          affixes: [
            { stat: 'speed', val: 3 },
            { stat: 'damage', val: 4 },
          ],
        },
      ],
    };
    const page = (now, ore = 70) =>
      wrap(
        <Cave
          info={{ ...info }}
          hero={{ ...hero, now }}
          res={{ stone: 140, ore, herb: now }}
          rare={{}}
          pills={{}}
          now={now}
          busy={false}
          act={actFn}
          focus={{ view: 'forge' }}
        />,
      );
    await act(async () => {
      rendered = create(page(250));
    });
    const find = (key) =>
      rendered.root.findByProps({ 'data-testid': 'gear-set-codex-' + key });
    expect(find('toggle').props['aria-expanded']).toBe(false);
    const folded = find('panel').props;
    act(() => rendered.update(page(251)));
    expect(find('panel').props).toBe(folded);
    act(() => find('toggle').props.onClick());
    expect(textOf(find('set-2'))).toContain('1 / 4');
    act(() => find('plan').props.onClick());
    expect(find('slot-robe').props['aria-pressed']).toBe(true);
    expect(textOf(find('panel'))).toContain('玄铁 70 / 70');
    act(() => find('reforge-1').props.onClick());
    expect(textOf(find('panel'))).toContain('器魂 22 / 32');
    const expanded = find('panel').props;
    act(() => rendered.update(page(252)));
    expect(find('panel').props).toBe(expanded);
    act(() => rendered.update(page(253, 69)));
    expect(textOf(find('panel'))).toContain('玄铁 69 / 70');
    expect(find('reforge-1').props['aria-pressed']).toBe(true);
    expect(actFn).not.toHaveBeenCalled();
  });

  test('未开辟器室且装备字段缺失时仍可打开图鉴', () => {
    const info = { ...makeCaveInfo(), equip: { sets: [null], catalysts: {} } };
    const hero = {
      ...makeHero(),
      cave: null,
      gear_bag: [null, { id: 1, slot: 'boots', affixes: 'bad' }],
      equip: { boots: 1 },
    };
    const page = (gear_bag) =>
      wrap(
        <Cave
          info={info}
          hero={{ ...hero, gear_bag }}
          res={{}}
          rare={{}}
          pills={{}}
          now={250}
          focus={{ view: 'forge' }}
        />,
      );
    act(() => {
      rendered = create(page(hero.gear_bag));
    });
    const find = (key) =>
      rendered.root.findByProps({ 'data-testid': 'gear-set-codex-' + key });
    act(() => find('toggle').props.onClick());
    act(() => find('plan').props.onClick());
    expect(textOf(find('recommendation'))).toBe('wendao.gearSetCodex.locked');
    expect(find('slot-boots').props.disabled).toBe(true);
    const advisor = (key) =>
      rendered.root.findByProps({ 'data-testid': 'forge-advisor-' + key });
    act(() => advisor('toggle').props.onClick());
    expect(textOf(advisor('decision'))).toBe('games.wendao.forgeAdvisor.build');
    expect(textOf(advisor('report'))).not.toMatch(/NaN|Infinity|undefined/);
    const reforge = rendered.root.findByProps({
      'data-testid': 'forge-tab-reforge',
    });
    act(() => reforge.props.onClick());
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'reforge-gear-1' }),
    ).toHaveLength(0);
    act(() => rendered.update(page({})));
    expect(textOf(find('panel'))).not.toMatch(/NaN|Infinity|undefined/);
  });

  test('四栏分段控制显示丹室/灵兽角标并正确响应 focus.view 切换', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeCaveInfo();
    const hero = makeHero();

    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={hero}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'forge', seq: 1 }}
          />,
        ),
      );
    });

    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-view-forge' }).props[
        'aria-selected'
      ],
    ).toBe(true);
    // 丹室有 1 炉已成丹，灵兽有 1 嬉戏 + 1 可引兽 = 2
    const furnaceTab = rendered.root.findByProps({
      'data-testid': 'cave-view-furnace',
    });
    const beastsTab = rendered.root.findByProps({
      'data-testid': 'cave-view-beasts',
    });
    expect(
      furnaceTab.findByProps({ className: 'cv-view-badge na-tabular-nums' })
        .props.children,
    ).toBe(1);
    expect(
      beastsTab.findByProps({ className: 'cv-view-badge na-tabular-nums' })
        .props.children,
    ).toBe(2);
  });

  test('演阵只在兽苑开放，斗法期间锁定三路阵眼', () => {
    const hero = {
      ...makeHero(),
      beast_formation: {
        day: '1970-01-01',
        enemies: [3, 1, 4],
        claimed: false,
        count: 0,
        perfect: 0,
        milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
      },
    };
    const props = {
      info: makeCaveInfo(),
      res: {},
      pills: {},
      rare: {},
      now: 250,
      busy: false,
      act: mock(),
    };
    const title = { 'aria-label': 'wendao.beastFormation.title' };
    act(() => {
      rendered = create(wrap(<Cave {...props} hero={hero} />));
    });
    expect(rendered.root.findAllByProps(title)).toHaveLength(0);
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'cave-view-beasts' })
        .props.onClick();
    });
    const card = rendered.root.findByProps(title);
    expect(card.findAllByProps({ role: 'group' })).toHaveLength(3);
    expect(
      card.findAllByProps({ 'aria-pressed': false, disabled: false }),
    ).toHaveLength(15);
    act(() => {
      rendered.update(wrap(<Cave {...props} hero={{ ...hero, battle: {} }} />));
    });
    expect(card.findAllByType('button').every((b) => b.props.disabled)).toBe(
      true,
    );
  });

  test('丹室服丹覆盖与灵兽放生均走壳内 useWendaoConfirm 弹窗', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeCaveInfo();
    const hero = makeHero();

    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={hero}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'furnace', seq: 1 }}
          />,
        ),
      );
    });

    // 服下丹囊中的金刚丹触发覆盖确认
    const takeBtn = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '服下');
    expect(takeBtn).toBeTruthy();
    await act(async () => {
      takeBtn.props.onClick();
    });
    expect(actFn).not.toHaveBeenCalled();
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.onClick();
    });
    expect(actFn).not.toHaveBeenCalled();
    await act(async () => {
      takeBtn.props.onClick();
    });
    expect(
      rendered.root.findByProps({ className: 'wd-confirm-body' }).props
        .children,
    ).toContain('+15，还剩 2 场');
    // 弹窗打开后药力更新，确认的仍是弹窗里看到的值。
    hero.buffs.jingang.left = 1;
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledTimes(1);
    expect(actFn).toHaveBeenCalledWith('elixir', {
      item: 'jingang',
      grade: 0,
      expected_buff: { power: 15, left: 2 },
    });

    // 切到灵兽栏点击放生触发壳内确认
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'cave-view-beasts' })
        .props.onClick();
    });
    const releaseBtn = rendered.root
      .findAllByType('button')
      .find((btn) => btn.props.children === '放生');
    expect(releaseBtn).toBeTruthy();
    await act(async () => {
      releaseBtn.props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('release', { beast: 1 });
  });

  test('斗法时经脉仅供预览，切换顾问目标不改变星图选脉和战后冲穴报价', async () => {
    const actFn = mock(async () => ({ events: [] }));
    const info = { ...makeCaveInfo(), cave_quotes: true };
    const hero = makeHero();
    const page = (battle) =>
      wrap(
        <Cave
          info={info}
          hero={{ ...hero, battle }}
          res={{ stone: 500 }}
          pills={{}}
          rare={{}}
          now={250}
          busy={false}
          act={actFn}
          focus={{ part: 'cave', view: 'meridian', seq: 1 }}
        />,
      );
    const byId = (id) =>
      rendered.root.findByProps({ 'data-testid': 'meridian-' + id });
    await act(async () => {
      rendered = create(page({ token: 'active' }));
    });
    expect(byId('open-btn').props.disabled).toBe(true);
    expect(byId('reset-btn').props.disabled).toBe(true);
    await act(async () => byId('advisor-toggle').props.onClick());
    await act(async () => byId('advisor-goal-chongdai').props.onClick());
    expect(
      byId('advisor-report').findByProps({ role: 'status' }).children,
    ).toEqual(['历练斗法进行中']);
    expect(byId('advisor-node-chong').findAllByType('b')).toHaveLength(0);
    await act(async () => byId('codex-toggle').props.onClick());
    expect(
      byId('codex-channel-ren').findAllByType('p').map((p) => p.children[0]),
    ).toContain('wendao.caveAdvisor.afterBattle');
    await act(async () => rendered.update(page(null)));
    expect(byId('advisor-goal-chongdai').props['aria-pressed']).toBe(true);
    expect(byId('advisor-node-chong').findByType('b').children).toEqual([
      'games.wendao.meridianAdvisor.first',
    ]);
    expect(byId('open-btn').props.disabled).toBe(false);
    expect(byId('reset-btn').props.disabled).toBe(false);
    expect(actFn).not.toHaveBeenCalled();
    await act(async () => byId('open-btn').props.onClick());
    expect(actFn.mock.calls).toEqual([
      ['open_meridian', { item: 'ren', expected_level: 1 }],
    ]);
  });

  test('经脉星图展示八脉、境界门槛、一键贯通与散功重修确认', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeCaveInfo();
    const hero = makeHero();

    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={hero}
            res={{ stone: 500, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0, marrow: 1 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'meridian', seq: 2 }}
          />,
        ),
      );
    });

    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-view-meridian' }).props[
        'aria-selected'
      ],
    ).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-testid': 'meridian-star-chart' }),
    ).toBeTruthy();
    expect(
      rendered.root.findByProps({ 'data-testid': 'meridian-resonance-panel' }),
    ).toBeTruthy();

    const planner = rendered.root.findByProps({
      'data-testid': 'meridian-codex-toggle',
    });
    expect(planner.props['aria-expanded']).toBe(false);
    await act(async () => planner.props.onClick());
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'meridian-codex-channel-yinwei',
      }),
    ).toHaveLength(1);
    expect(actFn).not.toHaveBeenCalled();

    // 默认选中 ren（1/3 重），点击「贯通此脉」触发 open_meridian
    const openBtn = rendered.root.findByProps({
      'data-testid': 'meridian-open-btn',
    });
    expect(openBtn.props.disabled).toBe(false);
    await act(async () => {
      await openBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('open_meridian', { item: 'ren' });

    // 切换至高阶经脉 yangwei（需元婴境，当前筑基境被锁）
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'meridian-node-yangwei' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'meridian-locked-note' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'meridian-open-btn' }),
    ).toHaveLength(0);

    // 点击「散功重修（返还全部器魂）」弹出壳内确认并触发 reset_meridians
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'meridian-reset-btn' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('reset_meridians', { use_pill: false });

    // 勾选洗髓丹后再次重修，传入 use_pill: true
    const checkbox = rendered.root
      .findByProps({ 'data-testid': 'meridian-reset-bar' })
      .findByType('input');
    await act(async () => {
      checkbox.props.onChange({ target: { checked: true } });
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'meridian-reset-btn' })
        .props.onClick();
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('reset_meridians', { use_pill: true });
  });

  test('StatSheet 展示奇经八脉属性分解行与闭关经脉增速', async () => {
    const sheet = {
      hp: [{ key: 'class', n: 80 }],
      hp_cap: 300,
      strength: [{ key: 'realm', n: 3 }],
      strength_cap: 20,
      block: [],
      block_cap: 100,
      rate: [
        { key: 'base', n: 10 },
        { key: 'realm', n: 8 },
        { key: 'array', n: 12 },
        { key: 'quiet', n: 6 },
        { key: 'meridian', n: 20 },
      ],
      meditation_pct: 0,
      meridian: {
        levels: { ren: 2, yangwei: 1, yinwei: 2 },
        total_levels: 5,
        max_levels: 24,
        spent_essence: 285,
        mods: { vigor: 44, damage: 4, regen: 16 },
        cultivate_pct: 20,
        beast_pct: 15,
        forge_luck_pct: 8,
      },
    };

    await act(async () => {
      rendered = create(
        wrap(
          <StatSheet
            sheet={sheet}
            rate={110}
            hp={160}
            mods={{ damage: 19, ward: 0 }}
            beastMods={null}
            relicBonuses={[]}
          />,
        ),
      );
    });

    const row = rendered.root.findByProps({
      'data-testid': 'stat-sheet-meridian',
    });
    const rowText = textOf(row);
    expect(rowText).toContain('奇经八脉');
    expect(rowText).toContain('已贯通 5 / 24 重');
    expect(rowText).toContain('生命 +44');
    expect(rowText).toContain('出战灵兽力道 +15%');
    expect(rowText).toContain('自然闭关 +20%');
    expect(rowText).toContain('锻造高品福缘 +8%');
    expect(textOf(rendered.root)).toContain('经脉 20%');

    const resonating = {
      ...sheet,
      rate: [...sheet.rate, { key: 'meridian_resonance', n: 5 }],
      meridian: {
        ...sheet.meridian,
        levels: { ...sheet.meridian.levels, du: 1 },
        total_levels: 6,
      },
    };
    await act(async () => {
      rendered.update(
        wrap(
          <StatSheet
            sheet={resonating}
            rate={114}
            hp={160}
            mods={{ damage: 25, ward: 0 }}
          />,
        ),
      );
    });
    expect(textOf(rendered.root)).toContain('经脉 25%');
    expect(textOf(rendered.root)).toContain('自然闭关 +20%');
  });

  test('圣兽按视图显示觉醒消耗与规则增幅，首阶提交显式 0，后续提交当前阶数', async () => {
    const actFn = mock();
    const info = makeCaveInfo();
    const hero = makeHero();
    const beast = { ...hero.beasts[0], kind: 'lu', stage: 2 };
    const props = {
      info,
      act: actFn,
      res: { stone: 1200 },
      rare: { zhuguo: 1 },
      pills: {},
      busy: false,
      now: 250,
      focus: { part: 'cave', view: 'beasts', seq: 1 },
      hero: {
        ...hero,
        essence: 80,
        beasts: [{ ...beast, next_awaken_cost: info.beast.awaken_costs[0] }],
      },
    };
    await act(async () => {
      rendered = create(wrap(<Cave {...props} />));
    });
    const panel = rendered.root.findByProps({
      'data-testid': 'beast-awaken-1',
    });
    const button = panel.findByProps({ 'data-testid': 'beast-awaken-btn-1' });
    expect(textOf(panel)).toContain('觉醒 0 阶');
    expect(textOf(panel)).toContain('力道 +0%');
    expect(textOf(panel)).toContain('下一阶力道 +12%');
    expect(textOf(panel)).toContain('灵石 × 1200');
    expect(textOf(panel)).toContain('器魂 × 80');
    expect(textOf(panel)).toContain('朱果 × 1');
    expect(button.props['aria-label']).toBe('觉醒青鹿至 1 阶');
    expect(button.props.disabled).toBe(false);
    await act(async () => button.props.onClick());
    expect(actFn).toHaveBeenCalledWith('awaken_beast', {
      beast: 1,
      expected_awaken: 0,
    });

    // 视图给出的实际消耗优先于规则表，增幅预览也必须随服务器规则变化。
    const next = { ...info.beast.awaken_costs[1], stone: 2100 };
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            {...props}
            info={{
              ...info,
              beast: { ...info.beast, awaken_power_pct: [0, 12, 27, 40] },
            }}
            hero={{
              ...hero,
              essence: 160,
              beasts: [{ ...beast, awaken: 1, next_awaken_cost: next }],
            }}
            res={{ stone: 2100 }}
            rare={{ lingzhi: 1 }}
          />,
        ),
      );
    });
    expect(textOf(panel)).toContain('觉醒 1 阶');
    expect(textOf(panel)).toContain('力道 +12%');
    expect(textOf(panel)).toContain('下一阶力道 +27%');
    expect(textOf(panel)).toContain('灵石 × 2100');
    expect(textOf(panel)).toContain('九叶灵芝 × 1');
    expect(button.props.disabled).toBe(false);
    await act(async () => button.props.onClick());
    expect(actFn).toHaveBeenLastCalledWith('awaken_beast', {
      beast: 1,
      expected_awaken: 1,
    });
  });

  test.each([
    [4490, 280, 2, '灵石 × 4500还缺 10'],
    [4500, 200, 2, '器魂 × 280还缺 80'],
    [4500, 280, 1, '七彩莲 × 2还缺 1'],
  ])(
    '觉醒按规则表检查灵石 %i、器魂 %i、七彩莲 %i 的缺口',
    async (stone, essence, lotus, shortage) => {
      const hero = makeHero();
      hero.essence = essence;
      hero.beasts[0] = { ...hero.beasts[0], kind: 'lu', stage: 2, awaken: 2 };
      await act(async () => {
        rendered = create(
          wrap(
            <Cave
              info={makeCaveInfo()}
              hero={hero}
              res={{ stone }}
              rare={{ lotus }}
              pills={{}}
              now={250}
              busy={false}
              act={mock()}
              focus={{ part: 'cave', view: 'beasts', seq: 1 }}
            />,
          ),
        );
      });
      const panel = rendered.root.findByProps({
        'data-testid': 'beast-awaken-1',
      });
      expect(textOf(panel)).toContain('下一阶力道 +40%');
      expect(textOf(panel)).toContain(shortage);
      expect(panel.findByType('button').props.disabled).toBe(true);
    },
  );

  test('未进化至圣兽时禁用觉醒，满阶不再预览或扣费，孵化中不显示觉醒', async () => {
    const hero = makeHero();
    const beast = { ...hero.beasts[0], kind: 'lu', next_awaken_cost: null };
    hero.beasts = [
      { ...beast, stage: 1, awaken: 0 },
      { ...beast, id: 2, stage: 2, awaken: 3, max_awaken: 3 },
      { id: 3, hatch: 500 },
    ];
    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={makeCaveInfo()}
            hero={hero}
            res={{ stone: 5000 }}
            rare={{ zhuguo: 2 }}
            pills={{}}
            now={250}
            busy={false}
            act={mock()}
            focus={{ part: 'cave', view: 'beasts', seq: 1 }}
          />,
        ),
      );
    });
    const young = rendered.root.findByProps({
      'data-testid': 'beast-awaken-1',
    });
    expect(textOf(young)).toContain('进化至圣兽（2 阶）后可觉醒');
    expect(young.findByType('button').props.disabled).toBe(true);
    const maxed = rendered.root.findByProps({
      'data-testid': 'beast-awaken-2',
    });
    expect(textOf(maxed)).toContain('觉醒 3 阶');
    expect(textOf(maxed)).toContain('力道 +40%');
    expect(textOf(maxed)).toContain('觉醒已满阶');
    expect(textOf(maxed)).not.toContain('下一阶');
    expect(maxed.findAllByType('button')).toHaveLength(0);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'beast-awaken-3' }),
    ).toHaveLength(0);
  });

  test('兽苑展示万灵图鉴与羁绊、灵兽洗髓按钮及资源不足禁用态', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = {
      ...makeCaveInfo(),
      beast_bonds: {
        max_aptitude: 5,
        refine_pill: 'marrow',
        refine_essence: 40,
        bonds: [
          { id: 'element_trio', mods: { vigor: 15 }, power_pct: 10 },
          {
            id: 'element_full',
            mods: { damage: 8, regen: 10 },
            power_pct: 20,
          },
          { id: 'fox_aura', mods: { focus: 6 }, power_pct: 10 },
          { id: 'sage_chorus', mods: { damage: 10, vigor: 30 }, power_pct: 15 },
        ],
      },
    };
    const hero = {
      ...makeHero(),
      essence: 80,
      beast_dex: { baihu: 3, lu: 2, gui: 1, hu: 3 },
      beast_bonds: {
        owned_count: 4,
        total_count: 6,
        active_ids: ['element_trio', 'fox_aura', 'sage_chorus'],
        mods: { vigor: 45, damage: 10, focus: 6 },
        power_pct: 35,
        bonds: [
          {
            id: 'element_trio',
            active: true,
            progress: 3,
            target: 3,
            mods: { vigor: 15 },
            power_pct: 10,
          },
          {
            id: 'element_full',
            active: false,
            progress: 3,
            target: 5,
            mods: { damage: 8, regen: 10 },
            power_pct: 20,
          },
          {
            id: 'fox_aura',
            active: true,
            progress: 1,
            target: 1,
            mods: { focus: 6 },
            power_pct: 10,
          },
          {
            id: 'sage_chorus',
            active: true,
            progress: 2,
            target: 2,
            mods: { damage: 10, vigor: 30 },
            power_pct: 15,
          },
        ],
      },
      beasts: [
        {
          id: 1,
          kind: 'baihu',
          name: '白虎',
          stage: 1,
          level: 12,
          cap: 20,
          exp: 20,
          bond: 20,
          aptitude: 3,
          power: 24,
          played_today: false,
          fed_today: 0,
          mods: { damage: 8, haste: 12 },
        },
        {
          id: 2,
          kind: 'hu',
          name: '九尾灵狐',
          stage: 2,
          level: 25,
          cap: 30,
          exp: 0,
          bond: 100,
          aptitude: 5,
          power: 60,
          played_today: true,
          fed_today: 0,
          mods: { damage: 17, focus: 25, regen: 26 },
        },
      ],
    };

    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={hero}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0, marrow: 1 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'beasts', seq: 3 }}
          />,
        ),
      );
    });

    const panel = rendered.root.findByProps({
      'data-testid': 'beast-dex-panel',
    });
    const panelText = textOf(panel);
    expect(panelText).toContain('万灵图鉴与羁绊');
    expect(panelText).toContain('图鉴 4 / 6 · 羁绊 3 / 4');
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'beast-dex-baihu' })),
    ).toContain('圣兽');
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'beast-dex-lu' })),
    ).toContain('成兽');
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'beast-dex-gui' })),
    ).toContain('幼兽');
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'beast-dex-que' })),
    ).toContain('未收录');

    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'beast-bond-element_trio' }),
      ),
    ).toContain('已激活');
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'beast-bond-element_full' }),
      ),
    ).toContain('未激活 3 / 5');

    // 资质 3 的白虎显示灵兽洗髓按钮，点击触发 refine_beast_aptitude；天品(5)九尾灵狐不显示洗髓栏
    const refineBtn = rendered.root.findByProps({
      'data-testid': 'beast-refine-btn-1',
    });
    expect(refineBtn.props.disabled).toBe(false);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'beast-refine-bar-2' }),
    ).toHaveLength(0);
    await act(async () => {
      refineBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('refine_beast_aptitude', { beast: 1 });

    // 洗髓丹或器魂不足时按钮禁用
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            info={info}
            hero={{ ...hero, essence: 30 }}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0, marrow: 1 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'beasts', seq: 3 }}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'beast-refine-btn-1' }).props
        .disabled,
    ).toBe(true);
  });

  test('StatSheet 展示万灵羁绊属性分解行', async () => {
    const sheet = {
      hp: [{ key: 'class', n: 80 }],
      hp_cap: 300,
      strength: [{ key: 'realm', n: 3 }],
      strength_cap: 20,
      block: [],
      block_cap: 100,
      rate: [
        { key: 'base', n: 10 },
        { key: 'realm', n: 8 },
        { key: 'array', n: 0 },
        { key: 'quiet', n: 0 },
      ],
      meditation_pct: 0,
      beast_bond: {
        owned_count: 6,
        total_count: 6,
        active_ids: ['element_trio', 'element_full', 'fox_aura', 'sage_chorus'],
        bonds: [{}, {}, {}, {}],
        mods: { vigor: 45, damage: 18, regen: 10, focus: 6 },
        power_pct: 55,
      },
    };

    await act(async () => {
      rendered = create(
        wrap(
          <StatSheet
            sheet={sheet}
            rate={80}
            hp={160}
            mods={{ damage: 18, ward: 0 }}
            beastMods={null}
            relicBonuses={[]}
          />,
        ),
      );
    });

    const row = rendered.root.findByProps({
      'data-testid': 'stat-sheet-beast-bond',
    });
    const rowText = textOf(row);
    expect(rowText).toContain('万灵羁绊');
    expect(rowText).toContain('已激活 4 / 4 项');
    expect(rowText).toContain('生命 +45');
    expect(rowText).toContain('伤害 +18%');
    expect(rowText).toContain('回灵 +10%');
    expect(rowText).toContain('法术冷却 -6%');
    expect(rowText).toContain('灵兽灵技威力 +55%');
  });

  test('洞府顶部灵脉聚宝盆展示未解锁门槛、凝聚进度与一键收取灵蕴', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeCaveInfo();
    const baseHero = makeHero();

    // 1. 洞府总等级不足 4 级：显示锁定门槛提示，无收取按钮
    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={{
              ...baseHero,
              basin: {
                unlocked: false,
                total_levels: 3,
                need_levels: 4,
                cap_seconds: 86400,
                min_seconds: 600,
              },
            }}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={1000}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'cave-basin-lock' })),
    ).toContain('洞府 3 / 4 级');
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'cave-basin-collect' }),
    ).toHaveLength(0);

    // 2. 已解锁但凝聚未满 10 分钟：按钮禁用并展示等待提示
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            info={info}
            hero={{
              ...baseHero,
              basin: {
                unlocked: true,
                total_levels: 7,
                need_levels: 4,
                basin_at: 1000,
                elapsed: 180,
                cap_seconds: 86400,
                min_seconds: 600,
                fill_pct: 0,
                full: false,
                can_collect: false,
                rates: { stone: 54, herb: 27, ore: 26, essence: 9 },
                pending: { stone: 2, herb: 1, ore: 1, essence: 0 },
              },
            }}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={1180}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-basin-collect' }).props
        .disabled,
    ).toBe(true);
    expect(
      textOf(rendered.root.findByProps({ 'data-testid': 'cave-basin-wait' })),
    ).toContain('再凝聚 7 分钟可收取');

    // 3. 凝聚达到 12 小时（50%）：展示累计灵石/灵草/玄铁/器魂并点击收取触发 collect_basin
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            info={info}
            hero={{
              ...baseHero,
              basin: {
                unlocked: true,
                total_levels: 7,
                need_levels: 4,
                basin_at: 1000,
                elapsed: 43200,
                cap_seconds: 86400,
                min_seconds: 600,
                fill_pct: 50,
                full: false,
                can_collect: true,
                rates: { stone: 54, herb: 27, ore: 26, essence: 9 },
                pending: { stone: 648, herb: 324, ore: 312, essence: 108 },
              },
            }}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={1000 + 43200}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-basin-bar' }).props[
        'aria-valuenow'
      ],
    ).toBe(50);
    const pendingText = textOf(
      rendered.root.findByProps({ 'data-testid': 'cave-basin-pending' }),
    );
    expect(pendingText).toContain('灵石 +648');
    expect(pendingText).toContain('灵草 +324');
    expect(pendingText).toContain('玄铁 +312');
    expect(pendingText).toContain('器魂 +108');

    const collectBtn = rendered.root.findByProps({
      'data-testid': 'cave-basin-collect',
    });
    expect(collectBtn.props.disabled).toBe(false);
    await act(async () => {
      collectBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('collect_basin');
  });

  test('洞天画境 5 主题切换条展示解锁门槛、灵韵加成并触发 unlock/set 操作', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = {
      ...makeCaveInfo(),
      cave_themes: {
        default: 'qinglan',
        bonus_per_theme: 3,
        max_bonus_pct: 12,
        themes: [
          { key: 'qinglan', min_realm: 0, cost: {}, default: true },
          { key: 'chixia', min_realm: 1, cost: { stone: 300, herb: 150 } },
          { key: 'beiming', min_realm: 2, cost: { stone: 500, ore: 250 } },
          { key: 'wanyao', min_realm: 3, cost: { stone: 700, herb: 350 } },
          { key: 'guixu', min_realm: 4, cost: { stone: 1000 }, essence: 50 },
        ],
      },
    };
    const baseHero = makeHero();

    // 1. 默认青岚幽谷（筑基境，可解锁赤霞丹峰；金丹门槛的北冥雪阁按钮禁用）
    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={{
              ...baseHero,
              realm: 1,
              cave_theme: 'qinglan',
              cave_themes: ['qinglan'],
              cave_sanctum: {
                active: 'qinglan',
                unlocked: ['qinglan'],
                unlocked_count: 1,
                total_count: 5,
                basin_bonus_pct: 0,
              },
            }}
            res={{ stone: 500, herb: 200, ore: 300 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-art-svg' }).props[
        'data-theme'
      ],
    ).toBe('qinglan');
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'cave-sanctum-bonus' }),
      ),
    ).toContain('聚宝盆 +0%');

    const unlockChixia = rendered.root.findByProps({
      'data-testid': 'cave-theme-unlock-chixia',
    });
    expect(unlockChixia.props.disabled).toBe(false);
    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-theme-unlock-beiming' })
        .props.disabled,
    ).toBe(true);
    await act(async () => {
      unlockChixia.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('unlock_cave_theme', { item: 'chixia' });

    // 2. 已解锁赤霞与北冥（+6% 灵韵），当前启用赤霞并可一键切换至北冥
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            info={info}
            hero={{
              ...baseHero,
              realm: 2,
              cave_theme: 'chixia',
              cave_themes: ['qinglan', 'chixia', 'beiming'],
              cave_sanctum: {
                active: 'chixia',
                unlocked: ['qinglan', 'chixia', 'beiming'],
                unlocked_count: 3,
                total_count: 5,
                basin_bonus_pct: 6,
              },
              basin: {
                unlocked: true,
                total_levels: 7,
                need_levels: 4,
                basin_at: 100,
                elapsed: 3600,
                cap_seconds: 86400,
                min_seconds: 600,
                fill_pct: 4,
                full: false,
                can_collect: true,
                theme_bonus_pct: 6,
                rates: { stone: 57, herb: 29, ore: 28, essence: 10 },
                pending: { stone: 57, herb: 29, ore: 28, essence: 10 },
              },
            }}
            res={{ stone: 500, herb: 200, ore: 300 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={3700}
            busy={false}
            act={actFn}
          />,
        ),
      );
    });

    expect(
      rendered.root.findByProps({ 'data-testid': 'cave-art-svg' }).props[
        'data-theme'
      ],
    ).toBe('chixia');
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'cave-art-fx-chixia' }),
    ).toHaveLength(1);
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'cave-sanctum-bonus' }),
      ),
    ).toContain('聚宝盆 +6%');
    expect(
      textOf(
        rendered.root.findByProps({ 'data-testid': 'cave-basin-theme-bonus' }),
      ),
    ).toContain('洞天灵韵 +6%');

    const applyBeiming = rendered.root.findByProps({
      'data-testid': 'cave-theme-apply-beiming',
    });
    await act(async () => {
      applyBeiming.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('set_cave_theme', { item: 'beiming' });
  });

  test('精简兽苑快照只依赖食盒接口，折叠时不读盘，补齐规则后仍可操作', async () => {
    const hero = makeHero();
    delete hero.beasts;
    const get = mock(async () => ({
      data: {
        day: '2026-12-25',
        done: false,
        probes: [],
        solves: 0,
        milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
      },
    }));
    const graft = { get, post: mock() };
    const page = (snapshot, info) =>
      wrap(
        <Cave
          graft={graft}
          info={info}
          hero={snapshot}
          res={{}}
          focus={{ view: 'beasts' }}
          act={mock()}
        />,
      );
    await act(async () => {
      rendered = create(page(hero, { ...makeCaveInfo(), beast: undefined }));
    });
    const toggle = rendered.root.findByProps({ className: 'wd-lure-toggle' });
    expect(get).not.toHaveBeenCalled();
    await act(async () => toggle.props.onClick());
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe('/api/game/wendao/beast-lure');
    const tiles = rendered.root.findByProps({ className: 'wd-lure-tiles' });
    act(() => tiles.findAllByType('button')[1].props.onClick());
    await act(async () => rendered.update(page(makeHero(), makeCaveInfo())));
    expect(get).toHaveBeenCalledTimes(1);
    expect(
      rendered.root.findByProps({ 'data-slot': 0 }).props['data-element'],
    ).toBe(1);
    expect(graft.post).not.toHaveBeenCalled();
  });

  test('兽苑倒计时和操作回调更新不重绘展开的顾问，库存更新能刷新方案', async () => {
    const info = makeCaveInfo();
    const hero = makeHero();
    hero.beasts[0].kind = 'lu';
    hero.lure_ready = 800;
    let now = 100;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const latest = mock();
    const res = { herb: 100 };
    const focus = { view: 'beasts' };
    const page = (send, marrow = 0) =>
      wrap(
        <WendaoClockContext.Provider value={clock}>
          <Cave
            info={info}
            hero={hero}
            res={res}
            pills={{ marrow }}
            act={send}
            focus={focus}
          />
        </WendaoClockContext.Provider>,
      );
    await act(async () => {
      rendered = create(page(mock()));
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    const yard = rendered.root.findByProps({
      className: 'cv-furnace cv-beast-yard',
    });
    const nodes = yard.findAll((node) => typeof node.type === 'string');
    expect(nodes.indexOf(byId('beast-advisor-panel'))).toBeLessThan(
      nodes.indexOf(byId('beast-dex-panel')),
    );
    await act(async () => byId('beast-advisor-toggle').props.onClick());
    const panel = byId('beast-advisor-panel').props;
    const row = byId('beast-advisor-beast-1').props;
    const patrol = byId('beast-patrol-panel').props;
    const card = byId('beast-batch-bar-1').props;
    for (let i = 0; i < 3; i++) {
      const previous = yard.props;
      await act(async () => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(yard.props).not.toBe(previous);
      expect(byId('beast-advisor-panel').props).toBe(panel);
      expect(byId('beast-advisor-beast-1').props).toBe(row);
      expect(byId('beast-patrol-panel').props).toBe(patrol);
      expect(byId('beast-batch-bar-1').props).toBe(card);
    }
    await act(async () => rendered.update(page(latest)));
    expect(byId('beast-advisor-panel').props).toBe(panel);
    expect(byId('beast-patrol-panel').props).toBe(patrol);
    await act(async () => rendered.update(page(latest, 1)));
    expect(byId('beast-advisor-beast-1').props).not.toBe(row);
    expect(latest).not.toHaveBeenCalled();
    await act(async () => byId('beast-refine-btn-1').props.onClick());
    expect(latest).toHaveBeenCalledWith('refine_beast_aptitude', { beast: 1 });
  });

  test('丹炉顾问跟随图录火候，切换清单不提交操作，原开炉参数不变', async () => {
    const actFn = mock();
    const hero = { ...makeHero(), furnaces: [], buffs: {} };
    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={makeCaveInfo()}
            hero={hero}
            res={{ herb: 80 }}
            act={actFn}
            focus={{ view: 'furnace' }}
          />,
        ),
      );
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    const toggle = byId('furnace-advisor-toggle');
    expect(toggle.props['aria-expanded']).toBe(false);
    await act(async () => toggle.props.onClick());
    const report = byId('furnace-advisor-report');
    expect(textOf(report)).toContain('wendao.alchemyCodex.fire.steady · 100%');
    await act(async () => byId('alchemy-codex-fire-fierce').props.onClick());
    expect(textOf(report)).toContain('wendao.alchemyCodex.fire.fierce · 85%');
    await act(async () => report.findAllByType('button')[1].props.onClick());
    expect(report.findByType('article').props['data-recipe']).toBe('jingang');
    expect(actFn).not.toHaveBeenCalled();
    const brew = byId('furnace-recipe-jingang').findByType('button');
    expect(brew.props.disabled).toBeFalsy();
    await act(async () => brew.props.onClick());
    expect(actFn).toHaveBeenCalledTimes(1);
    expect(actFn).toHaveBeenCalledWith('brew', {
      item: 'jingang',
      fire: 'fierce',
    });
  });

  test('精简丹室缺少规则、库存或包含未知丹方时可展开，恢复后仍可开炉', async () => {
    const info = makeCaveInfo();
    const { elixir } = info;
    const actFn = mock();
    const page = (rules, fields) =>
      wrap(
        <Cave
          info={{ ...info, elixir: rules }}
          hero={{ cave: { furnace: 2 }, ...fields }}
          res={{ herb: 80 }}
          act={actFn}
          focus={{ view: 'furnace' }}
        />,
      );
    await act(async () => {
      rendered = create(page(undefined));
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    await act(async () => byId('furnace-advisor-toggle').props.onClick());
    expect(textOf(rendered.root)).toContain(
      'games.wendao.furnaceAdvisor.incomplete',
    );
    const unknown = { ...elixir.recipes[0], id: '__proto__' };
    const partial = {
      ...elixir,
      fires: [],
      recipes: [null, unknown, { ...elixir.recipes[0], battles: undefined }],
    };
    await act(async () => {
      rendered.update(
        page(partial, {
          furnace_slots: Infinity,
          buffs: { unknown: {}, jingang: { power: 10, left: 1 } },
          elixirs: { jingang: [1, Infinity, NaN] },
          alchemy_bonuses: { sources: [null] },
        }),
      );
    });
    expect(textOf(rendered.root)).not.toMatch(/NaN|Infinity|undefined/);
    const dose = rendered.root.findByProps({ className: 'cv-bag-item' });
    expect(dose.findByType('button').props.disabled).toBe(true);
    expect(
      rendered.root.findAllByProps({
        'data-testid': 'furnace-recipe-__proto__',
      }),
    ).toHaveLength(0);
    await act(async () => {
      rendered.update(page(elixir, { furnaces: [], elixirs: {}, buffs: {} }));
    });
    expect(
      byId('furnace-advisor-report').findByType('article').props['data-best'],
    ).toBe(true);
    expect(
      byId('furnace-recipe-jingang').findByType('button').props.disabled,
    ).toBeFalsy();
    expect(actFn).not.toHaveBeenCalled();
  });

  test('缺少早先的炉位或丹囊快照时，收丹仍使用服务端炉位下标', async () => {
    const hero = makeHero();
    hero.furnaces = [null, hero.furnaces[0]];
    hero.furnace_slots = 2;
    delete hero.elixirs;
    const actFn = mock();
    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={makeCaveInfo()}
            hero={hero}
            res={{ herb: 80 }}
            now={300}
            act={actFn}
            focus={{ view: 'furnace' }}
          />,
        ),
      );
    });
    const done = rendered.root.findByProps({ className: 'cv-brew is-done' });
    const collect = done.findByType('button');
    expect(collect.props.disabled).toBeFalsy();
    await act(async () => collect.props.onClick());
    expect(actFn).toHaveBeenCalledWith('collect', { index: 1 });
  });

  test('丹室跨过调火窗口时图录保持静止，切换火候能同步开炉区', async () => {
    const info = makeCaveInfo();
    const hero = makeHero();
    const res = { herb: 80 };
    const actFn = mock();
    let now = 129;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    await act(async () => {
      rendered = create(
        wrap(
          <WendaoClockContext.Provider value={clock}>
            <Cave
              info={info}
              hero={hero}
              res={res}
              act={actFn}
              focus={{ view: 'furnace' }}
            />
          </WendaoClockContext.Provider>,
        ),
      );
    });
    const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
    const initial = byId('alchemy-codex-panel').props;
    await act(async () => byId('furnace-advisor-toggle').props.onClick());
    const report = byId('furnace-advisor-report').props;
    const badge = () =>
      byId('cave-view-furnace').findAllByProps({
        className: 'cv-view-badge na-tabular-nums',
      });
    expect(badge()).toHaveLength(0);
    for (const second of [130, 131, 160, 161]) {
      await act(async () => {
        now = second;
        for (const listener of listeners) listener();
      });
      expect(badge()).toHaveLength(second <= 160 ? 1 : 0);
      expect(byId('alchemy-codex-panel').props).toBe(initial);
      expect(byId('furnace-advisor-report').props).toBe(report);
    }
    await act(async () => byId('alchemy-codex-fire-fierce').props.onClick());
    expect(byId('alchemy-codex-fire-fierce').props['aria-pressed']).toBe(true);
    expect(
      rendered.root.findByProps({ role: 'radio', 'aria-checked': true }).props
        .className,
    ).toContain('is-fierce');
    await act(async () => byId('alchemy-codex-select-jingang').props.onClick());
    expect(byId('furnace-recipe-jingang').props.className).toContain(
      'is-selected',
    );
    expect(actFn).not.toHaveBeenCalled();
  });

  test.each([
    [4, 4, 0, '上品 0%', '上品 0%'],
    [14, 14, 0, '上品 4%', '上品 4%'],
    [20, 14, 6, '上品 10%', '上品 4%'],
    [14, 20, 0, '上品 4%', '上品 10%'],
  ])(
    '丹室已开炉品质 %i、待开炉基准 %i，丹道与离火阵只计一次',
    async (score, base, arrayScore, brewed, preview) => {
      const info = makeCaveInfo();
      info.elixir = {
        ...info.elixir,
        furnace_score: 4,
        grade_high: 110,
        grade_mid: 70,
        fires: [{ key: 'steady', score: 0, time_pct: 100, explode: 0 }],
      };
      const hero = makeHero();
      hero.cave.furnace = 1;
      hero.furnace_base_score = base;
      hero.furnaces = [{ ...hero.furnaces[0], score, array_score: arrayScore }];
      await act(async () => {
        rendered = create(
          wrap(
            <Cave
              info={info}
              hero={hero}
              res={{ herb: 100 }}
              now={150}
              focus={{ view: 'furnace' }}
            />,
          ),
        );
      });
      if (base > 4) {
        const bonus = `丹室品质 +${base - 4}`;
        expect(
          rendered.root.findAll((node) => node.children.includes(bonus)),
        ).toHaveLength(1);
      }
      const odds = rendered.root.findAllByProps({ className: 'cv-odds' });
      expect(
        odds.map((row) =>
          row.findByProps({ className: 'cv-grade is-g2' }).children.join(''),
        ),
      ).toEqual([brewed, preview]);
    },
  );

  test('丹囊只差一颗也要保留整炉，只有可能命中的品级才会阻止收丹', async () => {
    const info = makeCaveInfo();
    info.elixir.grade_high = 110;
    info.elixir.recipes[0].yield = 2;
    const hero = makeHero();
    hero.furnace_slots = 2;
    hero.furnaces = [
      { ...hero.furnaces[0], score: 11 },
      { ...hero.furnaces[0], start: 80, score: 10 },
    ];
    const actFn = mock();
    const view = (stock) =>
      wrap(
        <Cave
          info={info}
          hero={{ ...hero, elixirs: { jingang: stock } }}
          res={{ herb: 100 }}
          now={250}
          busy={false}
          act={actFn}
          focus={{ view: 'furnace' }}
        />,
      );
    await act(async () => {
      rendered = create(view([0, 0, 98]));
    });
    const [blocked, ready] = rendered.root.findAllByProps({
      className: 'cv-brew is-done',
    });
    expect(blocked.findByType('button').props.disabled).toBe(true);
    expect(blocked.findByType('button').children.join('')).toBe('已达上限');
    expect(
      blocked.findByProps({ className: 'cv-room-desc' }).children.join(''),
    ).toContain('上品 98 + 2 > 99');
    expect(ready.findByType('button').props.disabled).toBe(false);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'furnace-claim-all-btn' }),
    ).toHaveLength(0);
    const tab = rendered.root.findByProps({
      'data-testid': 'cave-view-furnace',
    });
    expect(
      tab.findByProps({ className: 'cv-view-badge na-tabular-nums' }).props
        .children,
    ).toBe(1);
    await act(async () => {
      ready.findByType('button').props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('collect', { index: 1 });

    // 两炉单收都能放下，第一炉出中品时第二炉会保留。
    await act(async () => {
      rendered.update(view([0, 97, 0]));
    });
    const batch = rendered.root.findByProps({
      'data-testid': 'furnace-claim-all-btn',
    });
    expect(batch.props.children).toBe('一键收丹（≤2）');
  });

  test.each([98, 99])(
    '两炉九转金丹共享上品库存 %i，不能提示可收两炉',
    async (have) => {
      const info = makeCaveInfo();
      info.elixir.recipes = [
        { ...info.elixir.recipes[0], id: 'jiuzhuan', graded: false },
      ];
      const hero = makeHero();
      hero.furnace_slots = 2;
      hero.furnaces = [80, 100].map((start) => ({
        ...hero.furnaces[0],
        recipe: 'jiuzhuan',
        start,
      }));
      hero.elixirs = { jiuzhuan: [99, 99, have] };
      await act(async () => {
        rendered = create(
          wrap(
            <Cave
              info={info}
              hero={hero}
              res={{ herb: 100 }}
              now={250}
              busy={false}
              focus={{ view: 'furnace' }}
            />,
          ),
        );
      });
      const cards = rendered.root.findAllByProps({
        className: 'cv-brew is-done',
      });
      expect(
        cards.map((card) => card.findByType('button').props.disabled),
      ).toEqual([have === 99, have === 99]);
      expect(
        rendered.root.findAllByProps({
          'data-testid': 'furnace-claim-all-btn',
        }),
      ).toHaveLength(0);
    },
  );

  test('丹室满 2 炉成丹显示「一键收取全部丹炉」并触发 claim_all_elixirs', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeCaveInfo();
    const baseHero = makeHero();

    // 仅 1 炉完成时不显示一键收取按钮
    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={baseHero}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'furnace', seq: 10 }}
          />,
        ),
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'furnace-claim-all-btn' }),
    ).toHaveLength(0);

    // 2 炉完成时显示一键收取全部丹炉 (2) 并触发 claim_all_elixirs
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            info={info}
            hero={{
              ...baseHero,
              furnace_slots: 3,
              furnaces: [
                ...baseHero.furnaces,
                {
                  recipe: 'jingang',
                  fire: 'gentle',
                  start: 50,
                  end: 180,
                  stoke_from: 90,
                  stoke_to: 140,
                  stoked: true,
                  score: 35,
                  manual_quality: 4,
                },
                {
                  recipe: 'jingang',
                  fire: 'steady',
                  start: 200,
                  end: 500,
                  stoke_from: 300,
                  stoke_to: 400,
                  stoked: false,
                  score: 20,
                  manual_quality: 0,
                },
              ],
            }}
            res={{ stone: 100, herb: 100, ore: 100 }}
            pills={{ qi: 1, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'furnace', seq: 10 }}
          />,
        ),
      );
    });

    expect(textOf(rendered.root)).toContain('开炉时的秘卷加成：品质 +4');
    expect(textOf(rendered.root)).toContain('开炉时的秘卷加成：品质 +0');
    const claimAllBtn = rendered.root.findByProps({
      'data-testid': 'furnace-claim-all-btn',
    });
    expect(textOf(claimAllBtn)).toContain('一键收取全部丹炉 (2)');
    await act(async () => {
      claimAllBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('claim_all_elixirs');
  });

  test('兽苑「一键喂满今日次数」支持切换喂养项并按剩余次数/上限禁用', async () => {
    const actFn = mock(() => Promise.resolve({ events: [] }));
    const info = makeCaveInfo();
    const baseHero = makeHero();
    const hero = {
      ...baseHero,
      tide: { tide: { effect_key: 'beast', bonus_pct: 25 } },
      beast_bonds: { summary: { feed_exp_pct: 10 } },
      meridian_resonance: { summary: { feed_exp_pct: 5 } },
      beasts: [
        {
          ...baseHero.beasts[0],
          id: 1,
          kind: 'lu',
          fed_today: 2,
        },
      ],
    };

    await act(async () => {
      rendered = create(
        wrap(
          <Cave
            info={info}
            hero={hero}
            res={{ stone: 100, herb: 500, ore: 100 }}
            pills={{ qi: 3, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'beasts', seq: 11 }}
          />,
        ),
      );
    });

    // 灵潮先取整，再叠加羁绊和共鸣。50 × 1.25 → 63，63 × 1.15 → 72。
    expect(textOf(rendered.root)).toContain('灵草 29、聚气丹 72、培元丹 130');
    // 默认使用灵草一键喂满剩余 4 次
    const batchBtn = rendered.root.findByProps({
      'data-testid': 'beast-feed-batch-1',
    });
    expect(batchBtn.props.disabled).toBe(false);
    await act(async () => {
      batchBtn.props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('feed_beast_batch', {
      beast: 1,
      item: 'herb',
      count: 4,
    });

    // 切换为聚气丹后再次点击一键喂满
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'beast-batch-pick-1-qi' })
        .props.onClick();
    });
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'beast-feed-batch-1' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('feed_beast_batch', {
      beast: 1,
      item: 'qi',
      count: 4,
    });

    // 今日喂满(6/6)时按钮禁用
    await act(async () => {
      rendered.update(
        wrap(
          <Cave
            info={info}
            hero={{
              ...hero,
              beasts: [{ ...hero.beasts[0], fed_today: 6 }],
            }}
            res={{ stone: 100, herb: 500, ore: 100 }}
            pills={{ qi: 3, peiyuan: 0 }}
            rare={{}}
            now={250}
            busy={false}
            act={actFn}
            focus={{ part: 'cave', view: 'beasts', seq: 11 }}
          />,
        ),
      );
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'beast-feed-batch-1' }).props
        .disabled,
    ).toBe(true);
  });

  test('玉简归序仅在洞府屋子页展示，默认折叠', () => {
    act(() => {
      rendered = create(
        wrap(
          <Cave
            info={makeCaveInfo()}
            hero={makeHero()}
            res={{}}
            pills={{}}
            rare={{}}
            now={250}
            busy={false}
            act={mock()}
          />,
        ),
      );
    });
    const toggle = { className: 'cv-jade-toggle' };
    expect(rendered.root.findByProps(toggle).props['aria-expanded']).toBe(false);
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'cave-view-beasts' })
        .props.onClick();
    });
    expect(rendered.root.findAllByProps(toggle)).toHaveLength(0);
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'cave-view-rooms' })
        .props.onClick();
    });
    expect(rendered.root.findByProps(toggle).props['aria-expanded']).toBe(false);
  });

});
