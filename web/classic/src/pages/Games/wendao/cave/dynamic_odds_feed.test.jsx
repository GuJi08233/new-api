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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';

const i18n = i18next.createInstance();
let DungeonTextProvider, SectTextProvider, Forge, Furnace;
let furnaceClaims, heroEventLines, rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  // Bun 同进程运行多个文件时会复用首次加载的模块导出，需覆盖洞府其他套件的 Semi 组件。
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: 'span',
    Badge: 'span',
    Banner: 'div',
    Button: 'button',
    Card: 'div',
    Checkbox: 'label',
    Collapse: 'div',
    ConfigProvider: 'div',
    Divider: 'hr',
    Dropdown: 'div',
    Empty: 'div',
    Input: 'input',
    InputNumber: 'input',
    Modal: {},
    Pagination: 'div',
    Popover: 'div',
    Progress: 'progress',
    Radio: 'input',
    RadioGroup: 'div',
    Select: 'select',
    Spin: 'div',
    Switch: 'input',
    TabPane: 'div',
    Table: 'table',
    Tabs: 'div',
    Tag: 'span',
    Toast: {},
    Tooltip: 'span',
    Typography: {},
  }));
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ default: Forge } = await import('./Forge'));
  ({ default: Furnace } = await import('./Furnace'));
  ({ furnaceClaims } = await import('./text'));
  ({ heroEventLines } = await import('../journey/lines'));
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function mount(node) {
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <DungeonTextProvider>
          <SectTextProvider>{node}</SectTextProvider>
        </DungeonTextProvider>
      </I18nextProvider>,
    );
  });
  return rendered.root;
}

const forgeInfo = {
  refine: {},
  equip: {
    slots: ['weapon_charm'],
    catalysts: [{ key: '' }, { key: 'zhuguo' }],
    max_bag: 40,
    forge_costs: [{ stone: 2400, ore: 1200 }],
    odds: { '': [[4, 16, 32, 32, 16]] },
  },
};
const smith = { realm: 6, cave: { forge: 14 }, worn: [], relics: [] };
const balance = { stone: 2040, ore: 1020 };

test('玄铁脉涌日显示八五折价格，余额刚好可锻造，切换灵药时沿用阴维福缘', async () => {
  const hero = {
    ...smith,
    forge_cost: { stone: 2040, ore: 1020 },
    forge_odds: { '': [0, 7, 30, 41, 22], zhuguo: [0, 1, 32, 45, 22] },
  };
  const submit = mock(async () => null);
  const root = mount(
    <Forge
      info={forgeInfo}
      hero={hero}
      res={balance}
      rare={{ zhuguo: 1 }}
      act={submit}
    />,
  );
  const byId = (id) => root.findByProps({ 'data-testid': id });
  const chip = (name) =>
    root.findByProps({ className: name }).children.join('');
  expect(chip('sc-chip is-stone')).toContain((2040).toLocaleString());
  expect(chip('sc-chip is-ore')).toContain((1020).toLocaleString());
  expect(chip('eq-odd-chip is-q0')).toContain(' 0%');
  expect(chip('eq-odd-chip is-q4')).toContain(' 22%');
  act(() => byId('forge-catalyst-zhuguo').props.onClick());
  expect(chip('eq-odd-chip is-q3')).toContain(' 45%');
  const button = byId('forge-gear-submit');
  expect(button.props.disabled).toBe(false);
  await act(async () => button.props.onClick());
  expect(submit).toHaveBeenCalledWith('forge_gear', {
    item: 'weapon_charm',
    option: 'zhuguo',
  });
});

test('旧主角视图按静态报价禁用余额不足的锻造按钮', () => {
  const root = mount(<Forge info={forgeInfo} hero={smith} res={balance} />);
  expect(
    root.findByProps({ 'data-testid': 'forge-gear-submit' }).props.disabled,
  ).toBe(true);
  expect(
    root.findByProps({ className: 'eq-odd-chip is-q4' }).children.join(''),
  ).toContain(' 16%');
});

test('地火丹旺日按每炉实时收取分显示概率，阵法与秘卷快照只计算一次', () => {
  const elixir = {
    furnace_score: 4,
    stoke_bonus: 15,
    mastery_score: 2,
    mastery_max: 10,
    grade_high: 110,
    grade_mid: 70,
    fires: [{ key: 'steady', score: 0, time_pct: 100 }],
    recipes: [
      {
        id: 'cuiti',
        furnace: 1,
        hours: 1,
        yield: 2,
        graded: true,
        effect: [2, 3, 4],
      },
    ],
  };
  const brew = { recipe: 'cuiti', fire: 'steady', start: 0, end: 3600 };
  const hero = {
    cave: { furnace: 10 },
    furnace_slots: 3,
    furnace_base_score: 52,
    furnaces: [
      { ...brew, score: 64, array_score: 6, manual_quality: 6 },
      { ...brew, start: 1, score: 52 },
      { ...brew, start: 2 }, // 旧数据缺分，按丹室等级和中火回退。
    ],
    elixirs: {},
    buffs: {},
    mastery: {},
  };
  const root = mount(
    <Furnace
      info={{ elixir }}
      hero={hero}
      claims={furnaceClaims(hero, elixir, 4000)}
      now={4000}
      res={{}}
    />,
  );
  const rows = root.findAllByProps({ className: 'cv-odds' });
  const column = (className) =>
    rows.map((row) => row.findByProps({ className }).children.join(''));
  expect(column('jn-muted')).toEqual([
    '分数 64',
    '分数 52',
    '分数 40',
    '分数 52',
  ]);
  expect(column('cv-grade is-g2')).toEqual([
    '上品 54%',
    '上品 42%',
    '上品 30%',
    '上品 42%',
  ]);
});

test.each([
  [1, 140],
  [2, 120],
])('一键喂满反馈实际 %i 次和吸收的 %i 点经验', (count, exp) => {
  const events = [
    { k: 'hero_beast_fed', s: 'baihu', n: exp, v: 9 },
    { k: 'hero_beast_feed_batch', s: 'baihu', n: count, v: 9 },
  ];
  const { lines, gains } = heroEventLines(events, i18n.t, {}, {});
  expect(lines).toEqual([`一键喂满今日次数 × ${count}`]);
  expect(gains).toEqual([`灵兽经验 +${exp}`]);
});
