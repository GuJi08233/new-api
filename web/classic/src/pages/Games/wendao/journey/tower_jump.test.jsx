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
  // gamePost 按需加载请求模块，等请求发出再核对连点次数。
  await act(async () => {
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

test('跃层后的里程碑按本周档位提交一次，成功更新礼箱，跨周冲突只刷新', async () => {
  const box = {
    tier: 2,
    floor: 3,
    claimed: false,
    claimable: true,
    reward: { stone: 80, herb: 20 },
    exp: 50,
  };
  const progress = {
    ...tower,
    floor: tower.jump_to,
    can_jump: false,
    milestones: [
      {
        tier: 1,
        floor: 1,
        claimed: false,
        claimable: true,
        reward: { stone: 40, herb: 10 },
        exp: 25,
      },
      box,
      { tier: 3, floor: 5, claimed: true, claimable: false },
    ],
  };
  const store = await mount(progress);
  const pending = Promise.withResolvers();
  post.mockReturnValueOnce(pending.promise);
  let action;
  await act(async () => {
    action = byId('tower-milestone-2').props.onClick();
    byId('tower-milestone-2').props.onClick();
  });
  expect(byId('tower-milestone-1').props.disabled).toBe(true);
  expect(post).toHaveBeenCalledTimes(1);
  const [url, body] = post.mock.calls[0];
  expect(url).toBe('/api/game/wendao/hero/action');
  expect(body).toEqual({
    action: 'tower_milestone_claim',
    tier: 2,
    expected_week: tower.week,
    request_id: expect.any(String),
  });
  expect(body.request_id.length).toBeGreaterThan(0);
  const milestones = [
    progress.milestones[0],
    { ...box, claimed: true, claimable: false },
    progress.milestones[2],
  ];
  const data = {
    hero: { ...store.heroState.hero, tower: { ...progress, milestones } },
    events: [{ k: 'hero_tower_milestone', n: 3, stone: 80, herb: 20, exp: 50 }],
  };
  await act(async () => {
    pending.resolve({ data: { success: true, data } });
    await action;
  });
  expect(textOf(byId('tower-milestone-2'))).toContain('已领取');
  expect(store.notify).toHaveBeenCalledWith(
    '已开启第 3 层里程碑箱 · 灵石 +80 · 灵草 +20 · 闭关灵气 +50',
    'success',
  );
  post.mockResolvedValueOnce({
    data: { success: false, message: '周次已变化' },
  });
  await act(async () => {
    await byId('tower-milestone-1').props.onClick();
  });
  expect(store.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledTimes(2);
});

test('塔页停留到周界时撤下旧箱，刷新后只展示新周进度', async () => {
  const box = {
    tier: 1,
    floor: 1,
    claimed: false,
    claimable: true,
    reward: { stone: 40, herb: 10 },
    exp: 25,
  };
  const progress = {
    ...tower,
    floor: 1,
    ends: 100,
    can_jump: false,
    intel: { floor: 2, tags: ['waves', 'ranged'], tip: 'focus' },
    milestones: [box],
  };
  const store = await mount(progress);
  const hero = store.heroState.hero;
  store.now = 99;
  await act(async () => store.patchState({ hero }));
  expect(byId('tower-milestone-1').props.disabled).toBe(false);
  expect(store.syncTravelHero).not.toHaveBeenCalled();
  store.now = 100;
  await act(async () => store.patchState({ hero }));
  expect(store.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(
    rendered.root.findAllByProps({ 'data-testid': 'tower-intel' }),
  ).toHaveLength(0);
  const refresh = rendered.root.findByProps({ className: 'jn-intel-refresh' });
  expect(textOf(refresh)).toContain('刷新塔层');
  await act(async () => refresh.props.onClick());
  expect(store.syncTravelHero).toHaveBeenCalledTimes(2);
  await act(async () => {
    store.patchState({
      hero: {
        ...hero,
        tower: {
          ...tower,
          week: '2026-W47',
          ends: 200,
          milestones: [{ ...box, claimable: false }],
        },
      },
    });
  });
  expect(textOf(byId('tower-milestone-1'))).toContain('已过 0 / 1 层');
  expect(byId('tower-milestone-1').props.disabled).toBe(true);
  expect(post).not.toHaveBeenCalled();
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
