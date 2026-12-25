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
let CaveStage, WendaoContext, WendaoConfirmProvider;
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
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
  post.mockReset();
});

const rules = {
  cave_quotes: true,
  cave: {
    rooms: ['quiet'],
    max_level: 14,
    quiet_pct: 6,
    costs: {
      quiet: [
        { stone: 200, herb: 60 },
        { stone: 360, herb: 108 },
      ],
    },
  },
  elixir: {},
  meridian: {
    specs: ['ren', 'du', 'chong'].map((id) => ({
      id,
      min_realm: 0,
      costs: [
        { stone: 120, essence: 15 },
        { stone: 260, essence: 35 },
        { stone: 480, essence: 65 },
      ],
    })),
  },
};

async function mountCave(view, hero, latest, journey = rules) {
  const ctx = {
    inPhoneShell: true,
    info: { journey },
    focus: { part: 'cave', view },
    patchState: mock(),
    refreshAgenda: mock(),
    syncTravelHero: mock(async () => rendered.update(stage(latest))),
  };
  function stage(state) {
    const heroState = {
      loaded: true,
      hero: { cave: {}, room_cap: 2, essence: 200, ...state },
      res: { stone: 1000, herb: 500 },
      pills: { marrow: 1 },
    };
    return (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={{ ...ctx, heroState }}>
          <WendaoConfirmProvider>
            <DungeonTextProvider>
              <SectTextProvider>
                <CaveStage />
              </SectTextProvider>
            </DungeonTextProvider>
          </WendaoConfirmProvider>
        </WendaoContext.Provider>
      </I18nextProvider>
    );
  }
  post.mockResolvedValueOnce({ data: { success: false, message: '报价过期' } });
  post.mockResolvedValue({ data: { success: true, data: { events: [] } } });
  await act(async () => {
    rendered = create(stage(hero));
    await new Promise((r) => setTimeout(r, 0));
  });
  return ctx;
}

const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
const click = (node) =>
  act(async () => {
    await node.props.onClick();
  });

test.each([
  ['rooms', 'build_room', 'quiet', { cave: { quiet: 1 } }],
  ['meridian', 'open_meridian', 'ren', { meridians: { ren: 1 } }],
])(
  '%s 提交零级报价，被拒后同步一次，再次点击才按新等级提交',
  async (view, action, item, latest) => {
    const ctx = await mountCave(view, {}, latest);
    const button = () =>
      view === 'rooms'
        ? rendered.root
            .findByProps({ className: 'cv-room-foot' })
            .findByType('button')
        : byId('meridian-open-btn');

    await click(button());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/api/game/wendao/hero/action');
    expect(post.mock.calls[0][1]).toEqual({
      action,
      item,
      expected_level: 0,
      request_id: expect.any(String),
    });
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(ctx.patchState).not.toHaveBeenCalled();
    expect(ctx.refreshAgenda).not.toHaveBeenCalled();
    expect(
      rendered.root.findByProps({ 'aria-live': 'polite' }).findByType('span')
        .children,
    ).toEqual(['报价过期']);

    await click(button());
    expect(post.mock.calls[1][1]).toEqual({
      action,
      item,
      expected_level: 1,
      request_id: expect.any(String),
    });
    expect(ctx.patchState).toHaveBeenCalledTimes(1);
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  },
);

test('散功按打开确认时的全部已开经脉提交，过期后关闭弹窗并重新确认', async () => {
  const levels = { ren: 2, du: 1, chong: 0 };
  const ctx = await mountCave(
    'meridian',
    { meridians: levels },
    {
      meridians: { ren: 2, du: 1, chong: 1 },
    },
  );
  await act(async () => {
    byId('meridian-reset-bar')
      .findByType('input')
      .props.onChange({ target: { checked: true } });
  });
  await click(byId('meridian-reset-btn'));
  expect(post).not.toHaveBeenCalled();
  levels.chong = 1;
  await click(byId('wendao-confirm-ok'));
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]).toEqual({
    action: 'reset_meridians',
    expected_meridians: { ren: 2, du: 1 },
    use_pill: true,
    request_id: expect.any(String),
  });
  expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(ctx.patchState).not.toHaveBeenCalled();
  expect(rendered.root.findAllByProps({ role: 'alertdialog' })).toHaveLength(0);

  await click(byId('meridian-reset-btn'));
  await click(byId('wendao-confirm-ok'));
  expect(post.mock.calls[1][1].expected_meridians).toEqual({
    ren: 2,
    du: 1,
    chong: 1,
  });
  expect(ctx.patchState).toHaveBeenCalledTimes(1);
});

test('旧规则没有 cave_quotes 时，散功被拒也刷新并清除上次的成功提示', async () => {
  const legacy = { ...rules };
  delete legacy.cave_quotes;
  const ctx = await mountCave(
    'meridian',
    { meridians: { ren: 1 } },
    { meridians: { ren: 3 } },
    legacy,
  );
  post.mockReset();
  post.mockResolvedValueOnce({
    data: {
      success: true,
      data: { events: [{ k: 'res', s: 'stone', n: -260 }] },
    },
  });
  post.mockResolvedValueOnce({ data: { success: false, message: '报价过期' } });
  await click(byId('meridian-open-btn'));
  expect(rendered.root.findAllByProps({ role: 'status' })).toHaveLength(1);

  await click(byId('meridian-reset-btn'));
  await click(byId('wendao-confirm-ok'));
  expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(ctx.patchState).toHaveBeenCalledTimes(1);
  expect(ctx.refreshAgenda).toHaveBeenCalledTimes(1);
  expect(rendered.root.findAllByProps({ role: 'alertdialog' })).toHaveLength(0);
  expect(rendered.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  expect(byId('meridian-node-ren').props['aria-label']).toContain('3/3');
});

test('灵树等级过期后刷新快照，下次连摇使用新等级与独立收据', async () => {
  const tree = {
    charges: 12,
    max_charges: 12,
    next_charge_at: 0,
    recharge_seconds: 1800,
    today: 0,
    pity: 0,
    pity_limit: 10,
    level: 1,
    max_level: 10,
    exp: 0,
    exp_need: 5,
    pool: {
      common_pct: 72,
      spirit_pct: 24,
      gold_pct: 4,
      yield_pct: 100,
      rare: ['zhuguo'],
    },
  };
  const ctx = await mountCave(
    'rooms',
    { spirit_tree: tree, now: 100 },
    {
      spirit_tree: { ...tree, level: 2, charges: 7, next_charge_at: 1900 },
      now: 100,
    },
  );
  const five = () =>
    rendered.root
      .findByProps({ className: 'cv-tree-actions' })
      .findAllByType('button')[1];
  await click(five());
  const first = post.mock.calls[0][1];
  expect(first).toEqual({
    action: 'shake_spirit_tree',
    count: 5,
    expected_level: 1,
    request_id: expect.any(String),
  });
  expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(ctx.patchState).not.toHaveBeenCalled();
  await click(five());
  expect(post.mock.calls[1][1]).toEqual({
    ...first,
    expected_level: 2,
    request_id: expect.any(String),
  });
  expect(post.mock.calls[1][1].request_id).not.toBe(first.request_id);
  expect(ctx.patchState).toHaveBeenCalledTimes(1);
});

test.each([0, 1])(
  '聚宝树断网后同步到已摇 %d 次，手动重试只为下一摇换号',
  async (used) => {
    const fortune = { day: '2026-12-25', used: 0, remaining: 3, limit: 3 };
    const ctx = await mountCave(
      'rooms',
      { fortune_tree: fortune },
      { fortune_tree: { ...fortune, used, remaining: 3 - used } },
    );
    post.mockReset();
    post.mockImplementation(async () => {
      if (post.mock.calls.length <= 2) throw new Error('Network Error');
      return { data: { success: true, data: { events: [] } } };
    });
    const shake = () => rendered.root.findByProps({ className: 'wd-ft-shake' });
    await click(shake());
    expect(post).toHaveBeenCalledTimes(2);
    const first = post.mock.calls[0][1];
    expect(first).toEqual({
      action: 'shake_fortune_tree',
      expected_day: fortune.day,
      request_id: expect.any(String),
    });
    expect(post.mock.calls[1][1]).toEqual(first);
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(ctx.patchState).not.toHaveBeenCalled();

    await click(shake());
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls[2][1].request_id === first.request_id).toBe(
      used === 0,
    );
    expect(ctx.patchState).toHaveBeenCalledTimes(1);
  },
);

test.each([503, 429, 401])(
  '校阵断网且自动重试返回 %d，手动重试沿用原收据',
  async (status) => {
    const tuning = {
      day: '2026-12-24',
      target: 2,
      nodes: [0, 1, 0, 4, 3],
      solved: false,
      solves: 0,
      stone: 18,
      milestones: [],
    };
    const hero = { array_tuning: tuning };
    const ctx = await mountCave('rooms', hero, hero);
    post.mockReset();
    const result = {
      hero: { array_tuning: { ...tuning, solved: true, solves: 1 } },
      events: [{ k: 'res', s: 'stone', n: 18 }],
      replayed: true,
    };
    post.mockImplementation(async () => {
      if (post.mock.calls.length === 1) throw new Error('Network Error');
      if (post.mock.calls.length === 2) {
        throw Object.assign(new Error('Retry failed'), {
          response: { status },
        });
      }
      return { data: { success: true, data: result } };
    });
    const controls = () =>
      rendered.root
        .findByProps({ className: 'cv-array' })
        .findAllByType('button');
    const steps = [0, 3, 3, 4];
    for (const i of steps) await click(controls()[i]);
    expect(post).not.toHaveBeenCalled();
    await click(controls()[6]);
    expect(post).toHaveBeenCalledTimes(2);
    const [url, request] = post.mock.calls[0];
    expect(url).toBe('/api/game/wendao/hero/action');
    expect(request).toEqual({
      action: 'tune_array',
      steps,
      expected_day: tuning.day,
      request_id: expect.any(String),
    });
    expect(request.request_id.length).toBeGreaterThan(0);
    expect(post.mock.calls[1][1]).toEqual(request);
    expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
    expect(ctx.patchState).not.toHaveBeenCalled();
    await click(controls()[6]);
    expect(post.mock.calls[2][1]).toEqual(request);
    expect(ctx.patchState).toHaveBeenCalledWith(result);
  },
);
test('兽苑嗅探提交第零格和请求编号，旧盘被拒后同步当天盘面，不自动消耗新次数', async () => {
  const hunt = {
    day: '2026-12-24',
    remaining: 5,
    limit: 5,
    total: 3,
    found: 0,
    cells: [],
  };
  const hero = { beast_hunt: hunt, beasts: [], beast_slots: 0 };
  const ctx = await mountCave(
    'beasts',
    hero,
    { ...hero, beast_hunt: { ...hunt, day: '2026-12-25' } },
    { ...rules, beast: { stage_levels: [10, 20, 30], den_level_cap: 3 } },
  );
  const firstCell = () =>
    rendered.root
      .findByProps({ className: 'wd-hunt-map' })
      .findAllByType('button')[0];
  await click(firstCell());
  expect(post).toHaveBeenCalledTimes(1);
  const [url, body] = post.mock.calls[0];
  expect(url).toBe('/api/game/wendao/hero/action');
  expect(body).toEqual({
    action: 'beast_sniff',
    cell: 0,
    expected_day: hunt.day,
    request_id: expect.any(String),
  });
  expect(body.request_id).toBeTruthy();
  expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(ctx.patchState).not.toHaveBeenCalled();

  await click(firstCell());
  const next = post.mock.calls[1][1];
  expect(next.expected_day).toBe('2026-12-25');
  expect(next.request_id).not.toBe(body.request_id);
  expect(ctx.patchState).toHaveBeenCalledTimes(1);
});
