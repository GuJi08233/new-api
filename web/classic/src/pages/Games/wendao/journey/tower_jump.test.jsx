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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
const post = mock();
let Journey, WendaoContext, WendaoConfirmProvider, heroEventLines, rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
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
  ({ WendaoContext } = await import('../store'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ default: Journey } = await import('./index'));
  ({ heroEventLines } = await import('./lines'));
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
  post.mockReset();
});

const tower = {
  unlocked: true,
  week: '2026-W46',
  floor: 0,
  best_floor: 18,
  can_jump: true,
  jump_to: 15,
  jump_stone: 4200,
  jump_essence: 660,
};
const event = { k: 'hero_tower_jump', n: 15, stone: 4200, essence: 660 };
const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

async function mount(progress = tower, language = i18n) {
  const hero = {
    realm: 0,
    nodes: {},
    stats: {},
    open: [],
    cards: [],
    companions: [],
    worn: [],
    relics: [],
    keys: {},
    potions: {},
    tower: progress,
  };
  const store = {
    inPhoneShell: true,
    info: { journey: { chapters: 1, nodes: [], potion_recipes: [] } },
    focus: { part: 'journey', tab: 'tower', seq: 1 },
    heroState: { loaded: true, hero, res: {}, rare: {} },
    patchState: mock((data) => rendered.update(stage(data.hero))),
    notify: mock(),
    syncTravelHero: mock(),
  };
  function stage(current) {
    const heroState = { ...store.heroState, hero: current };
    return (
      <I18nextProvider i18n={language}>
        <WendaoContext.Provider value={{ ...store, heroState }}>
          <WendaoConfirmProvider>
            <Journey />
          </WendaoConfirmProvider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
  }
  await act(async () => {
    rendered = create(stage(hero));
  });
  return store;
}

test('星枢跃层展示历史纪录、锚点和扫荡所得，携带预览周次与收据并拦截连点', async () => {
  const store = await mount();
  const banner = textOf(byId('tower-jump'));
  expect(banner).toContain('星枢跃层');
  expect(banner).toContain('历史最高第 18 层 → 一键跃至第 15 层');
  expect(banner).toContain(`灵石 +${(4200).toLocaleString()} · 器魂 +660`);
  expect(banner).toContain('历史首通奖励不重复发放');

  const pending = Promise.withResolvers();
  post.mockReturnValueOnce(pending.promise);
  let action;
  act(() => {
    action = byId('tower-jump-btn').props.onClick();
    byId('tower-jump-btn').props.onClick();
  });
  expect(byId('tower-jump-btn').props.loading).toBe(true);
  expect(byId('tower-jump-btn').props.disabled).toBe(true);
  expect(post).toHaveBeenCalledTimes(1);
  const [url, body] = post.mock.calls[0];
  expect(url).toBe('/api/game/wendao/hero/action');
  expect(body).toEqual({
    action: 'tower_jump',
    expected_week: tower.week,
    request_id: expect.any(String),
  });
  const data = {
    hero: {
      ...store.heroState.hero,
      tower: {
        ...tower,
        can_jump: false,
        floor: 15,
        next_floor: { floor: 16, kind: 'combat', enemies: [] },
      },
    },
    events: [event],
  };
  await act(async () => {
    pending.resolve({ data: { success: true, data } });
    await action;
  });
  expect(store.patchState).toHaveBeenCalledWith(data);
  expect(store.syncTravelHero).not.toHaveBeenCalled();
  expect(
    rendered.root.findAllByProps({ 'data-testid': 'tower-jump' }),
  ).toHaveLength(0);
  expect(textOf(byId('tower-current-floor'))).toBe('第 15 层');
  expect(textOf(byId('tower-challenge-btn'))).toBe('挑战第 16 层');
});

test('跨周冲突刷新主角状态，不自动领取下一周的扫荡奖励', async () => {
  const store = await mount();
  const message = '周次已变化';
  post.mockResolvedValueOnce({ data: { success: false, message } });
  await act(async () => {
    await byId('tower-jump-btn').props.onClick();
  });
  expect(store.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(store.notify).toHaveBeenCalledWith(message, 'error');
  expect(byId('tower-jump-btn').props.loading).toBe(false);
  expect(store.patchState).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
});

test('本周已通层或旧响应缺少资格标记时隐藏跃层入口', async () => {
  await mount({ ...tower, floor: 1, can_jump: false });
  expect(byId('tower-panel')).toBeDefined();
  expect(
    rendered.root.findAllByProps({ 'data-testid': 'tower-jump' }),
  ).toHaveLength(0);
  act(() => rendered.unmount());
  await mount({ unlocked: true, floor: 0, best_floor: 18 });
  expect(
    rendered.root.findAllByProps({ 'data-testid': 'tower-jump' }),
  ).toHaveLength(0);
});

test('hero_tower_jump 流水一次显示目标层与实际入账的两种材料', () => {
  expect(heroEventLines([event], i18n.t, {}, {})).toEqual({
    lines: [
      `星枢跃层 · 已跃至第 15 层，扫荡获得灵石 +${(4200).toLocaleString()}、器魂 +660`,
    ],
    gains: [],
  });
});

test('旧语言包没有跃层词条时，横幅和流水仍显示层数与材料，不泄露原始键', async () => {
  const legacy = i18next.createInstance();
  await legacy.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
  });
  await mount(tower, legacy);
  const banner = textOf(byId('tower-jump'));
  expect(banner).not.toContain('wendao.towerJump');
  expect(banner).toContain('一键跃至第 15 层');
  expect(banner).toContain('器魂 +660');
  expect(heroEventLines([event], legacy.t, {}, {})).toEqual(
    heroEventLines([event], i18n.t, {}, {}),
  );
});
