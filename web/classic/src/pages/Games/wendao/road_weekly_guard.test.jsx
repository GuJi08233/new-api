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
import zhCN from '../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
const post = mock();
let RoadPanel,
  TrialsPanel,
  WendaoContext,
  WendaoConfirmProvider,
  SectTextProvider;
let rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
  // Bun 在同一进程复用首次导入的具名导出，需覆盖图鉴和历练套件使用的组件。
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
  mock.module('../../../helpers', () => ({
    API: { post },
    showError: () => {},
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 1,
  }));
  ({ WendaoContext } = await import('./store'));
  ({ WendaoConfirmProvider } = await import('./confirm'));
  ({ SectTextProvider } = await import('../sect/parts'));
  ({ default: RoadPanel } = await import('./RoadPanel'));
  ({ default: TrialsPanel } = await import('./journey/TrialsPanel'));
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
  post.mockReset();
});

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
const click = (node) =>
  act(async () => {
    await node.props.onClick();
  });

function mountRoad(bagSize, grandClaimed = false, overrides = {}) {
  const road = {
    month: '2026-12',
    points: 1000,
    tier: 10,
    claimable: grandClaimed ? 9 : 10,
    tiers: Array.from({ length: 10 }, (_, tier) => ({
      tier,
      unlocked: true,
      claimed: grandClaimed && tier === 9,
      gear_drop: tier === 9,
    })),
  };
  const ctx = {
    info: { journey: { equip: { max_bag: 40 } } },
    heroState: {
      loaded: true,
      hero: {
        road,
        gear_bag: Array.from({ length: bagSize }, (_, id) => ({ id: id + 1 })),
      },
    },
    notify: mock(),
    patchState: mock(),
    refreshAgenda: mock(),
    syncTravelHero: mock(),
    triggerCelebrate: mock(),
    ...overrides,
  };
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={ctx}>
          <WendaoConfirmProvider>
            <RoadPanel />
          </WendaoConfirmProvider>
        </WendaoContext.Provider>
      </I18nextProvider>,
    );
  });
  return ctx;
}

test('路引和顾问共用一次快照读取，坏档位不影响其他档位，也不触发领取', async () => {
  const good = Object.freeze({
    tier: 0,
    points: 100,
    claimed: false,
    unlocked: true,
  });
  const bad = Object.freeze({
    tier: 1,
    points: 200,
    get claimed() {
      throw new Error('missing state');
    },
  });
  const tiers = mock(() =>
    Object.freeze([
      good,
      bad,
      good,
      { tier: 2, points: 100 },
      { id: 3, points: 100, unlocked: true, claimed: false },
    ]),
  );
  const road = mock(() => ({
    points: 200,
    get tiers() {
      return tiers();
    },
  }));
  const journey = mock(() => ({ road: {} }));
  mountRoad(0, false, {
    info: {
      get journey() {
        return journey();
      },
    },
    heroState: {
      loaded: true,
      hero: {
        get road() {
          return road();
        },
      },
    },
  });
  expect(byId('road-claim-0')).toBeDefined();
  await click(byId('road-advisor-toggle'));
  expect(textOf(byId('road-advisor-report'))).toContain(
    '已领 0 · 待领 1 · 未解锁 0',
  );
  expect(road).toHaveBeenCalledTimes(1);
  expect(journey).toHaveBeenCalledTimes(1);
  expect(tiers).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
});

test('法器编号耗尽时即使还有空位也要先确认路引熔炼', async () => {
  mountRoad(0, false, {
    heroState: {
      loaded: true,
      hero: {
        gear_bag: [],
        road: {
          month: '2026-12',
          points: 1000,
          gear_ids_exhausted: true,
          claimable: 1,
          tiers: [{ tier: 9, unlocked: true, claimed: false, gear_drop: true }],
        },
      },
    },
  });
  post.mockResolvedValue({ data: { success: true, data: { events: [] } } });
  act(() => {
    byId('road-claim-9').props.onClick();
  });
  expect(post).not.toHaveBeenCalled();
  expect(textOf(byId('wendao-confirm-dialog'))).toContain('熔炼');
  expect(textOf(byId('wendao-confirm-dialog'))).not.toContain('腾出一格');
  await click(byId('wendao-confirm-ok'));
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1].confirm_overflow).toBe(true);
});

for (const index of [9, -1]) {
  const id = index === 9 ? 'road-claim-9' : 'road-claim-all';
  const count = index === 9 ? 1 : 10;
  test(`路引 ${index} 满包先确认，取消不提交，确认后只展示一次折算器魂`, async () => {
    const ctx = mountRoad(40);
    post.mockResolvedValue({
      data: {
        success: true,
        data: {
          events: [
            { k: 'road_claim', n: count },
            { k: 'hero_gear_overflow', s: 'robe', v: 3, n: 78 },
            { k: 'hero_essence', n: 78 },
          ],
        },
      },
    });
    act(() => {
      byId(id).props.onClick();
    });
    expect(byId('wendao-confirm-dialog').props.role).toBe('alertdialog');
    expect(textOf(byId('wendao-confirm-dialog'))).toContain('熔炼为器魂');
    await click(byId('wendao-confirm-cancel'));
    expect(post).not.toHaveBeenCalled();

    act(() => {
      byId(id).props.onClick();
    });
    expect(post).not.toHaveBeenCalled();
    await click(byId('wendao-confirm-ok'));
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({
      action: 'claim_road',
      index,
      expected_month: '2026-12',
      confirm_overflow: true,
      request_id: expect.any(String),
    });
    const message = ctx.notify.mock.calls[0][0];
    expect(message).toContain('道袍');
    expect(message.match(/器魂 \+78/g)).toHaveLength(1);
    expect(ctx.triggerCelebrate).toHaveBeenCalledTimes(1);
  });

  test(`路引 ${index} 剩一格直接领取，不预先授权满包熔炼`, async () => {
    const ctx = mountRoad(39);
    post.mockResolvedValue({
      data: {
        success: true,
        data: {
          events: [
            { k: 'road_claim', n: count },
            { k: 'hero_gear_drop', s: 'boots', v: 4, n: 40 },
          ],
        },
      },
    });
    await click(byId(id));
    expect(post.mock.calls[0][1]).toEqual({
      action: 'claim_road',
      index,
      expected_month: '2026-12',
      request_id: expect.any(String),
    });
    expect(ctx.notify.mock.calls[0][0]).toContain('仙器');
    expect(ctx.notify.mock.calls[0][0]).toContain('步履');
  });
}

test('终赏已领时满包全领无需确认，重放同步进度且不虚报档数或庆祝', async () => {
  const ctx = mountRoad(40, true);
  const data = { replayed: true, events: [], hero: { road: { claimable: 0 } } };
  post.mockResolvedValue({ data: { success: true, data } });
  await click(byId('road-claim-all'));
  expect(post.mock.calls[0][1]).not.toHaveProperty('confirm_overflow');
  expect(ctx.patchState).toHaveBeenCalledWith(data);
  expect(ctx.refreshAgenda).toHaveBeenCalledTimes(1);
  expect(ctx.notify).toHaveBeenCalledTimes(1);
  expect(ctx.notify).toHaveBeenCalledWith(
    '路引奖励已领取，进度已同步。',
    'info',
  );
  expect(ctx.triggerCelebrate).not.toHaveBeenCalled();
});

test('路引单领其他档不受满包影响，锁内错月拒绝后刷新', async () => {
  const ctx = mountRoad(40);
  post.mockResolvedValue({ data: { success: false, message: '已过期' } });
  await click(byId('road-claim-0'));
  expect(post.mock.calls[0][1]).toMatchObject({
    index: 0,
    expected_month: '2026-12',
  });
  expect(post.mock.calls[0][1]).not.toHaveProperty('confirm_overflow');
  expect(ctx.syncTravelHero).toHaveBeenCalledTimes(1);
  expect(ctx.triggerCelebrate).not.toHaveBeenCalled();
});

const trialInfo = {
  weekly: { signs: [{ key: 'bare', bare: true }], chest: 'marrow' },
};
const weekly = {
  week: '2026-W45',
  ends: 100,
  chapter: 0,
  cleared: [false],
  trials: [
    { kind: 'combat', sign: 'bare', enemies: ['slime'], reward: { stone: 60 } },
  ],
};

function trials(props) {
  return (
    <I18nextProvider i18n={i18n}>
      <SectTextProvider>
        <TrialsPanel info={trialInfo} hero={{ weekly }} {...props} />
      </SectTextProvider>
    </I18nextProvider>
  );
}

test('周日开战绑定页面周次，截止时禁用旧挑战并仅刷新一次', async () => {
  const props = { onTrial: mock(), onRefresh: mock() };
  act(() => {
    rendered = create(trials({ ...props, now: 99 }));
  });
  const challenge = () =>
    rendered.root
      .findAllByType('button')
      .find((button) => button.children.includes('挑战'));
  await click(challenge());
  expect(props.onTrial).toHaveBeenCalledWith({
    index: 1,
    team: [],
    expected_week: '2026-W45',
  });
  expect(props.onRefresh).not.toHaveBeenCalled();
  act(() => rendered.update(trials({ ...props, now: 100 })));
  expect(challenge().props.disabled).toBe(true);
  await click(challenge());
  expect(props.onTrial).toHaveBeenCalledTimes(1);
  act(() => rendered.update(trials({ ...props, now: 101 })));
  expect(props.onRefresh).toHaveBeenCalledTimes(1);
});

test('旧周试炼未结算时提示结算后换周，不重复刷新', () => {
  const onRefresh = mock();
  const hero = {
    weekly: { ...weekly, ends: 0 },
    battle: { trial: 1, week: weekly.week },
  };
  act(() => {
    rendered = create(trials({ hero, now: 101, onRefresh }));
  });
  expect(textOf(rendered.root)).toContain('结算后换周');
  expect(rendered.root.findByType('button').props.disabled).toBe(true);
  expect(onRefresh).not.toHaveBeenCalled();
});
