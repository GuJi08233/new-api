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
const post = mock();
let CaveStage, Journey, WendaoContext, WendaoConfirmProvider;
let DungeonTextProvider, SectTextProvider, rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  mock.module('@douyinfe/semi-ui', () => ({
    Button: 'button',
    Checkbox: 'label',
    Input: 'input',
    Tooltip: 'span',
    Modal: {},
    Spin: 'div',
    Empty: 'div',
    Select: 'select',
    Avatar: 'span',
    Badge: 'span',
    Banner: 'div',
    Card: 'div',
    Collapse: 'div',
    ConfigProvider: 'div',
    Divider: 'hr',
    Dropdown: 'div',
    InputNumber: 'input',
    Pagination: 'div',
    Popover: 'div',
    Progress: 'progress',
    Radio: 'input',
    RadioGroup: 'div',
    Switch: 'input',
    TabPane: 'div',
    Table: 'table',
    Tabs: 'div',
    Tag: 'span',
    Toast: {},
    Typography: {},
  }));
  mock.module('../../../../helpers', () => ({
    API: { post },
    showError: () => {},
  }));
  mock.module('../../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 1,
  }));
  mock.module('../../common/GameLayout', () => ({ default: 'div' }));
  ({ WendaoContext } = await import('../store'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ CaveStage } = await import('../index'));
  await import('./Cave');
  ({ default: Journey } = await import('../journey'));
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
  post.mockReset();
});

const rules = {
  chapters: 1,
  nodes: [],
  elixir: {},
  refine: { steps: [] },
  equip: {
    slots: ['weapon_charm', 'robe', 'pendant', 'boots'],
    max_bag: 40,
    dismantle_essence: [8, 18, 35, 70, 140],
  },
  potion_recipes: [],
};

const gear = (id, slot) => ({
  id,
  slot,
  quality: 0,
  realm: 0,
  element: 0,
  base: { stat: 'regen', val: 8 },
  affixes: [],
});

const hero = {
  realm: 0,
  nodes: {},
  stats: {},
  open: [],
  cards: [],
  worn: [],
  relics: [],
  keys: {},
  potions: {},
  cave: { forge: 2 },
  gear_bag: [gear(1, 'weapon_charm'), gear(2, 'robe'), gear(3, 'pendant')],
  equip: { weapon_charm: 1 },
  build_presets: [null, null, { equip: { robe: 2 } }],
  tide: { tide: { key: 'iron_vein', second_pct: 20 } },
};

const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
const click = (node) =>
  act(async () => {
    await node.props.onClick();
  });

async function mount(entry, latest = hero) {
  const forge = entry === 'forge';
  const ctx = {
    inPhoneShell: true,
    info: { journey: rules },
    focus: forge
      ? { part: 'cave', view: 'forge' }
      : { part: 'journey', tab: 'gear', seq: 1 },
    patchState: mock(),
    refreshAgenda: mock(),
    notify: mock(),
    syncTravelHero: mock(async () => rendered.update(stage(latest))),
  };
  function stage(state) {
    const heroState = { loaded: true, hero: state, res: {}, rare: {} };
    return (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={{ ...ctx, heroState }}>
          <WendaoConfirmProvider>
            {forge ? (
              <DungeonTextProvider>
                <SectTextProvider>
                  <CaveStage />
                </SectTextProvider>
              </DungeonTextProvider>
            ) : (
              <Journey />
            )}
          </WendaoConfirmProvider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
  }
  await act(async () => {
    rendered = create(stage(hero));
    await new Promise((r) => setTimeout(r, 0));
  });
  if (forge) await click(byId('forge-tab-reforge'));
  return { ctx, update: (state) => act(() => rendered.update(stage(state))) };
}

for (const entry of ['forge', 'gear']) {
  const bulk = (part) => byId(`${entry}-bulk-${part}`);

  test(`${entry} 冻结目标与灵潮返还，冲突后同步一次并等待重新确认`, async () => {
    const latest = {
      ...hero,
      gear_bag: [gear(4, 'boots'), ...hero.gear_bag],
      build_presets: [],
      tide: null,
    };
    const { ctx, update } = await mount(entry, latest);
    const message = '操作已过期，请刷新页面后重新确认';
    post.mockResolvedValueOnce({ data: { success: false, message } });
    post.mockResolvedValue({ data: { success: true, data: { events: [] } } });

    await click(bulk('trigger'));
    expect(post).not.toHaveBeenCalled();
    const confirmed = textOf(bulk('preview'));
    // 确认期间只同步到部分变化，冲突后才能看到完整的新行囊和方案。
    update(
      entry === 'forge'
        ? { ...latest, build_presets: hero.build_presets }
        : { ...latest, gear_bag: hero.gear_bag },
    );
    expect(textOf(bulk('confirm'))).toBe('确认熔炼（1件 · +10魂）');
    expect(textOf(bulk('preview'))).toBe(confirmed);
    expect(textOf(bulk('preview'))).toContain('灵石 +30 · 玄铁 +15');
    expect(textOf(bulk('preview'))).toContain('#3');
    expect(textOf(bulk('preview'))).not.toContain('#2');
    expect(textOf(bulk('preview'))).not.toContain('#4');
    await click(bulk('confirm'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
    expect(post.mock.calls[0][1]).toEqual({
      action: 'batch_dismantle_gear',
      grade: 0,
      dismantle_preview: { ids: [3], stone: 30, iron: 15, essence: 10 },
      request_id: expect.any(String),
    });
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(ctx.patchState).not.toHaveBeenCalled();
    if (entry === 'gear') {
      expect(ctx.notify).toHaveBeenCalledWith(message, 'error');
    } else {
      expect(
        rendered.root.findByProps({ 'aria-live': 'polite' }).findByType('span')
          .children,
      ).toEqual([message]);
    }

    await click(bulk('trigger'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(textOf(bulk('confirm'))).toBe('确认熔炼（3件 · +24魂）');
    await click(bulk('confirm'));
    expect(post.mock.calls[1][1].dismantle_preview).toEqual({
      ids: [2, 3, 4],
      stone: 90,
      iron: 45,
      essence: 24,
    });
    expect(ctx.patchState).toHaveBeenCalledTimes(1);
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  });

  test(`${entry} 穿戴字段重排、同价法器替换后仍展示并提交原编号`, async () => {
    const boots = gear(4, 'boots');
    const latest = {
      ...hero,
      gear_bag: [...hero.gear_bag.slice(0, 2), boots, gear(5, 'pendant')],
      equip: { boots: 4, weapon_charm: 1 },
    };
    const { update } = await mount(entry, latest);
    update({
      ...hero,
      gear_bag: [...hero.gear_bag, boots],
      equip: { weapon_charm: 1, boots: 4 },
    });
    await click(bulk('trigger'));
    update(latest);
    expect(textOf(bulk('preview'))).toContain('#3');
    expect(textOf(bulk('preview'))).not.toContain('#5');
    post.mockResolvedValueOnce({
      data: { success: false, message: '操作已过期' },
    });
    await click(bulk('confirm'));
    expect(post.mock.calls[0][1].dismantle_preview).toEqual({
      ids: [3],
      stone: 30,
      iron: 15,
      essence: 10,
    });
    await click(bulk('trigger'));
    expect(textOf(bulk('preview'))).toContain('#5');
  });

  test(`${entry} 切档、换装及切换页签或筛选都退出确认`, async () => {
    const { update } = await mount(entry);
    await click(bulk('trigger'));
    await click(bulk('grade-1'));
    await click(bulk('trigger'));
    update({ ...hero, equip: {} });
    await click(bulk('trigger'));
    if (entry === 'forge') {
      await click(byId('forge-tab-forge_gear'));
      await click(byId('forge-tab-reforge'));
    } else {
      const robe = rendered.root
        .findAllByType('button')
        .find((button) => button.children[0] === '道袍');
      await click(robe);
    }
    await click(bulk('trigger'));
    expect(textOf(bulk('confirm'))).toBe('确认熔炼（2件 · +20魂）');
    expect(post).not.toHaveBeenCalled();
  });
}
