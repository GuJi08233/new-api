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
let Cave;

beforeAll(async () => {
  ensureSemiMock();
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ default: Cave } = await import('./Cave'));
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
      max_bond: 100,
      max_name: 8,
      den_level_cap: 5,
      stage_levels: [10, 20],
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
  };
}

function makeHero() {
  return {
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
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(actFn).toHaveBeenCalledWith('elixir', { item: 'jingang', grade: 0 });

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
});
