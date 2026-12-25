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
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, mock, test } from 'bun:test';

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
  const Select = ({ children, value, onChange }) => (
    <select value={value ?? ''} onChange={(e) => onChange?.(e.target.value)}>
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
  }));
  globalThis[flag] = true;
}

function ensureLeafMock(specifier, requiredKey, factory) {
  const resolved = require.resolve(specifier);
  const cached = require.cache[resolved];
  if (cached?.exports && requiredKey in cached.exports) return;
  mock.module(specifier, factory);
}

let AllianceBossPanel;
let AllianceArrayMural;
let previewBossBonus;
let AllianceMemberList;
let AllianceVaultShelf;
beforeAll(async () => {
  ensureSemiMock();
  ensureLeafMock('../../../helpers', 'API', () => ({
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  ensureLeafMock('../../../helpers/utils', 'getUserIdFromLocalStorage', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  ensureLeafMock('../common/sound', 'playSound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));
  ({
    default: AllianceBossPanel,
    AllianceArrayMural,
    previewBossBonus,
  } = await import('./AllianceBossPanel'));
  ({ AllianceMemberList, AllianceVaultShelf } = await import('./Alliance'));
});

const t = (key, values = {}) =>
  key.replace(/{{(\w+)}}/g, (_, name) => String(values[name] ?? `{{${name}}}`));

const resources = { stone: '灵石', herb: '灵草', ore: '玄铁', rep: '声望' };

async function renderWeeklyReport(weeklyReport) {
  const { create } = await import('react-test-renderer');
  const { I18nextProvider } = await import('react-i18next');
  const { createInstance } = await import('i18next');
  const { default: zhCN } = await import('../../../i18n/locales/zh-CN.json');
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const rendered = create(
    <I18nextProvider i18n={i18n}>
      <AllianceBossPanel
        boss={{ weekly_report: weeklyReport }}
        resources={resources}
        t={i18n.t}
      />
    </I18nextProvider>,
  );
  const text = (node) =>
    typeof node === 'string' ? node : node.children.map(text).join(' ');
  try {
    const report = rendered.root.findByType('details');
    return {
      content: text(report),
      rows: report.findAllByType('li').map(text),
      times: report.findAllByType('time').map((node) => node.props.dateTime),
    };
  } finally {
    rendered.unmount();
  }
}

describe('仙盟周首领机制与协作目标', () => {
  test('周战报区分本周未落墨和旧存档仅有汇总的情况', async () => {
    const empty = await renderWeeklyReport({
      entries: [],
      strokes: 0,
      contributors: 0,
    });
    expect(empty.content).toContain('本周合力战报 · 12 笔星阵');
    expect(empty.content).toContain('本周尚未落墨');
    expect(empty.rows).toHaveLength(0);

    const legacy = await renderWeeklyReport({
      entries: [],
      strokes: 3,
      contributors: 1,
    });
    expect(legacy.content).toContain('1 人出战 · 共 3 笔');
    expect(legacy.content).toContain('总笔数包含本周全部讨伐');
    expect(legacy.content).not.toContain('本周尚未落墨');
  });

  test('周战报按笔序展示道友、实际伤害、时间与首击和斩杀徽章', async () => {
    const firstAt = Date.UTC(2027, 0, 4, 8, 30);
    const { content, rows, times } = await renderWeeklyReport({
      strokes: 13,
      contributors: 2,
      entries: Array.from({ length: 13 }, (_, index) => ({
        stroke: index + 1,
        user_id: (index % 2) + 1,
        name: index % 2 ? '紫霞' : '青云',
        damage: 123 - index,
        at: firstAt / 1000 + Math.floor(index / 2) * 86400 + index,
        first_strike: index === 0,
        killing_blow: index === 12,
      })),
    });
    expect(content).toContain('2 人出战 · 共 13 笔');
    expect(rows).toHaveLength(13);
    expect(rows[0]).toContain('第 1 笔');
    expect(rows[0]).toContain('青云');
    expect(rows[0]).toContain('首击');
    expect(rows[0]).toContain('123 伤害');
    expect(times[0]).toBe('2027-01-04T08:30:00.000Z');
    expect(rows[1]).toContain('紫霞');
    expect(rows[11]).toContain('第 12 笔');
    expect(rows[12]).toContain('第 13 笔');
    expect(rows[12]).toContain('111 伤害');
    expect(rows[12]).toContain('斩杀');
    expect(content.match(/首击|斩杀/g)).toEqual(['首击', '斩杀']);
    expect(content).toContain('道友离盟后，本周笔迹仍留在本盟');
  });

  test('三套轮换机制按阵容、血量与同盟人数计算预览增伤', () => {
    expect(
      previewBossBonus({ kind: 'iron_shell', hp: 1000, max_hp: 1000 }, [
        { element: 0 },
        { element: 1 },
      ]),
    ).toBe(0);
    expect(
      previewBossBonus({ kind: 'iron_shell', hp: 1000, max_hp: 1000 }, [
        { element: 0 },
        { element: 1 },
        { element: 2 },
      ]),
    ).toBe(20);
    expect(
      previewBossBonus({ kind: 'blood_fury', hp: 500, max_hp: 1000 }, [
        { element: 0 },
      ]),
    ).toBe(0);
    expect(
      previewBossBonus({ kind: 'blood_fury', hp: 499, max_hp: 1000 }, [
        { element: 0 },
      ]),
    ).toBe(25);
    expect(
      previewBossBonus(
        { kind: 'spirit_tide', hp: 1000, max_hp: 1000, other_attackers: 5 },
        [{ element: 0 }, { element: 1 }],
      ),
    ).toBe(40);
  });

  test('展示周首领机制、全盟阶段、个人周目标与讨伐反馈', () => {
    const html = renderToStaticMarkup(
      <AllianceBossPanel
        boss={{
          kind: 'spirit_tide',
          level: 2,
          hp: 650,
          max_hp: 1000,
          attackers: 2,
          other_attackers: 1,
          my_attacks: 3,
          stages: [
            {
              stage: 1,
              damage_pct: 30,
              stone: 240,
              rep: 24,
              pills: 0,
              reached: true,
              earned: true,
            },
            {
              stage: 2,
              damage_pct: 60,
              stone: 400,
              rep: 40,
              pills: 0,
              reached: false,
              earned: false,
            },
            {
              stage: 3,
              damage_pct: 100,
              stone: 800,
              rep: 80,
              pills: 1,
              reached: false,
              earned: false,
            },
          ],
          personal: [
            {
              id: 1,
              attacks: 1,
              stone: 200,
              rep: 20,
              pills: 0,
              done: true,
              earned: true,
            },
            {
              id: 2,
              attacks: 3,
              stone: 400,
              rep: 40,
              pills: 0,
              done: true,
              earned: true,
            },
            {
              id: 3,
              attacks: 5,
              stone: 700,
              rep: 70,
              pills: 1,
              done: false,
              earned: false,
            },
          ],
        }}
        selectedDisciples={[{ element: 0 }, { element: 2 }]}
        lastAttack={{
          damage: 360,
          bonus_pct: 20,
          killed: false,
          reward_stone: 490,
          reward_rep: 49,
          reward_pills: 0,
        }}
        resources={resources}
        breakPillName='破境丹'
        t={t}
      />,
    );
    expect(html).toContain('聚灵古蛟');
    expect(html).toContain('灵潮共鸣');
    expect(html).toContain('本周已有 2 人出战');
    expect(html).toContain('当前阵容可触发机制增伤 +20%');
    expect(html).toContain('本次讨伐造成 360 伤害');
    expect(html).toContain('机制增伤 +20%');
    expect(html).toContain('全盟协作目标');
    expect(html).toContain('削血 30%');
    expect(html).toContain('击杀妖王');
    expect(html).toContain('个人周目标（本周已讨伐 3 次）');
    expect(html).toContain('本周讨伐 5 次');
    expect(html).toContain('破境丹 ×1');
  });

  test('合力绘阵八卦星阵画卷展示进度、个人落印与十二笔大成庆贺', () => {
    const midHtml = renderToStaticMarkup(
      <AllianceArrayMural
        array={{
          total: 12,
          strokes: 7,
          raw_strokes: 7,
          my_strokes: 3,
          nodes: 7,
          contributors: 3,
          completed: false,
          solo_seals: [1, 3, 5],
          seals_lit: 2,
        }}
        t={t}
      />,
    );
    expect(midHtml).toContain('合力绘阵 · 八卦星阵');
    expect(midHtml).toContain('已绘 7 / 12 笔');
    expect(midHtml).toContain('本周 3 位道友落墨');
    expect(midHtml).toContain('本周已绘 3 笔');
    expect(midHtml).toContain('1 印');
    expect(midHtml).toContain('3 印');
    expect(midHtml).toContain('5 印');
    expect(midHtml).not.toContain('星阵大成 · 万法归元');

    const fullHtml = renderToStaticMarkup(
      <AllianceArrayMural
        array={{
          total: 12,
          strokes: 12,
          raw_strokes: 15,
          my_strokes: 5,
          nodes: 12,
          contributors: 4,
          completed: true,
          solo_seals: [1, 3, 5],
          seals_lit: 3,
        }}
        t={t}
      />,
    );
    expect(fullHtml).toContain('已绘 12 / 12 笔');
    expect(fullHtml).toContain('星阵大成 · 万法归元');
    expect(fullHtml).toContain('阵成');
  });

  test('同门灵气互助展示今日次数、已相助标记与灵气相助按钮', () => {
    const html = renderToStaticMarkup(
      <AllianceMemberList
        members={[
          { user_id: 1, role: 'leader', contribution: 200, week_damage: 500 },
          { user_id: 2, role: 'member', contribution: 120, week_damage: 300 },
          { user_id: 3, role: 'member', contribution: 80, week_damage: 100 },
        ]}
        names={{ 1: '青云掌门', 2: '紫霞仙子', 3: '玄冥长老' }}
        selfId={1}
        leader={true}
        busy={false}
        assistUsed={1}
        assistLimit={3}
        assistedIds={[2]}
        onAssist={() => {}}
        onKick={() => {}}
        t={t}
      />,
    );
    expect(html).toContain('今日同门灵气互助 1 / 3');
    expect(html).toContain('青云掌门');
    expect(html).toContain('紫霞仙子');
    expect(html).toContain('玄冥长老');
    expect(html).toContain('已相助');
    expect(html).toContain('灵气相助');
  });

  test('仙盟藏宝库货架展示 5 件好物、可用贡献、等级解锁与本周已兑完状态', () => {
    const html = renderToStaticMarkup(
      <AllianceVaultShelf
        vault={[
          {
            id: 'vault_essence',
            kind: 'essence',
            amount: 30,
            cost: 60,
            min_level: 1,
            weekly_limit: 3,
            bought: 1,
            remaining: 2,
            unlocked: true,
          },
          {
            id: 'vault_qi',
            kind: 'pill',
            item: 'qi',
            amount: 2,
            cost: 50,
            min_level: 1,
            weekly_limit: 3,
            bought: 3,
            remaining: 0,
            unlocked: true,
          },
          {
            id: 'vault_break',
            kind: 'pill',
            item: 'break',
            amount: 1,
            cost: 100,
            min_level: 2,
            weekly_limit: 2,
            bought: 0,
            remaining: 2,
            unlocked: true,
          },
          {
            id: 'vault_fruit',
            kind: 'rare',
            item: 'zhuguo',
            amount: 2,
            cost: 90,
            min_level: 2,
            weekly_limit: 2,
            bought: 0,
            remaining: 2,
            unlocked: true,
          },
          {
            id: 'vault_lotus',
            kind: 'rare',
            item: 'lotus',
            amount: 1,
            cost: 180,
            min_level: 3,
            weekly_limit: 1,
            bought: 0,
            remaining: 1,
            unlocked: false,
          },
        ]}
        contribution={120}
        hasHero={true}
        busy={false}
        onBuy={() => {}}
        pills={{ qi: { name: '聚气丹' }, break: { name: '破境丹' } }}
        rares={{ zhuguo: '朱果', lotus: '七彩莲' }}
        t={t}
      />,
    );
    expect(html).toContain('我的贡献 120');
    expect(html).toContain('器魂 × 30');
    expect(html).toContain('本周 1 / 3');
    expect(html).toContain('聚气丹 × 2');
    expect(html).toContain('本周已兑完');
    expect(html).toContain('破境丹 × 1');
    expect(html).toContain('朱果 × 2');
    expect(html).toContain('七彩莲 × 1');
    expect(html).toContain('3 级仙盟解锁');
  });
});

async function renderAlliance(
  confirm,
  sect = { res: {}, disciples: [] },
  { now, onResult } = {},
) {
  const { act, create } = await import('react-test-renderer');
  const { default: Alliance } = await import('./Alliance');
  const { gamePost } = await import('../common/api');
  const { WendaoConfirmContext } = await import('../wendao/confirm');
  const { WendaoContext } = await import('../wendao/store');
  const { SectTextProvider } = await import('./parts');
  const { I18nextProvider } = await import('react-i18next');
  const { createInstance } = await import('i18next');
  const i18n = createInstance();
  await i18n.init({ lng: 'zh-CN', resources: {} });
  const shell = { refreshAgenda: () => {} };
  const post = async (url, body, send = gamePost) => {
    const result = await send(url, body, t);
    onResult?.(result);
    return result.data;
  };
  const page = (at) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={shell}>
        <WendaoConfirmContext.Provider value={confirm}>
          <SectTextProvider>
            <Alliance sect={sect} now={at} post={post} />
          </SectTextProvider>
        </WendaoConfirmContext.Provider>
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  let rendered;
  await act(async () => {
    rendered = create(page(now));
  });
  rendered.tick = (at) => rendered.update(page(at));
  return rendered;
}

test('退盟和请出按确认时的盟号提交，升级按展示等级提交，失败只刷新视图', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const path = '/api/game/wendao/sect/alliance';
  const confirm = mock();
  const view = (id, level) => ({
    data: {
      success: true,
      data: {
        self: 1,
        alliance: { id, level, leader_id: 1, funds: 13000 },
        upgrade_cost: level === 1 ? 3000 : 10000,
        member: {},
        members: [{ user_id: 2 }],
        names: { 2: '青云掌门' },
        rules: { bonus_per_level: 0.03, max_level: 5 },
        boss: { level: 1, hp: 0, max_hp: 100 },
      },
    },
  });
  const initial = view(17, 1);
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce(initial)
    .mockResolvedValueOnce(view(23, 1))
    .mockResolvedValueOnce(view(23, 1))
    .mockResolvedValueOnce(view(23, 2));
  const post = spyOn(API, 'post').mockResolvedValue({
    data: { success: false, message: '状态已变化' },
  });
  let rendered;
  try {
    rendered = await renderAlliance(confirm);
    const button = (label) =>
      rendered.root
        .findAllByType('button')
        .find((node) => node.children.join('').startsWith(label));
    button('退出仙盟').props.onClick();
    expect(post).not.toHaveBeenCalled();
    // 弹窗还没确认时，即使当前视图的盟号变化，也只能提交打开时的盟号。
    initial.data.data.alliance.id = 23;
    await act(async () => {
      await confirm.mock.calls[0][0].onOk();
    });
    expect(post.mock.calls[0].slice(0, 2)).toEqual([
      path + '/leave',
      { expected_alliance_id: 17 },
    ]);

    button('请出').props.onClick();
    await act(async () => {
      await confirm.mock.calls[1][0].onOk();
    });
    expect(post.mock.calls[1].slice(0, 2)).toEqual([
      path + '/leave',
      { user_id: 2, expected_alliance_id: 23 },
    ]);
    await act(async () => {
      await button('升级').props.onClick();
    });
    expect(post.mock.calls[2].slice(0, 2)).toEqual([
      path + '/upgrade',
      { expected_alliance_id: 23, expected_level: 1 },
    ]);
    expect(post).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenCalledTimes(4);
    for (const [url] of get.mock.calls) expect(url).toBe(path);
    expect(
      rendered.root
        .findAllByType('strong')
        .some((node) => node.children.join('') === '2 / 5'),
    ).toBe(true);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('藏宝库已确认兑换但页面读取失败时保留货架，只重试读取', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const view = {
    self: 1,
    alliance: { id: 1, level: 1, leader_id: 2 },
    member: { contribution: 500 },
    members: [],
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 0, max_hp: 100 },
    vault: [
      {
        id: 'vault_qi',
        kind: 'pill',
        item: 'qi',
        amount: 2,
        cost: 50,
        weekly_limit: 3,
        bought: 0,
        unlocked: true,
      },
    ],
  };
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce({ data: { success: true, data: view } })
    .mockResolvedValueOnce({ data: { success: false, message: '读取失败' } })
    .mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          ...view,
          member: { contribution: 450 },
          vault: [{ ...view.vault[0], bought: 1 }],
        },
      },
    });
  const post = spyOn(API, 'post').mockResolvedValue({
    data: {
      success: true,
      data: { refresh_required: true, vault_item: 'vault_qi' },
    },
  });
  let rendered;
  try {
    rendered = await renderAlliance();
    const shelf = () => rendered.root.findByType(AllianceVaultShelf);
    await act(async () => {
      await shelf().props.onBuy('vault_qi');
    });
    expect(post.mock.calls[0][1]).toMatchObject({
      item: 'vault_qi',
      supports_refresh: true,
      request_id: expect.any(String),
    });
    expect(shelf().props.busy).toBe(true);
    const refresh = rendered.root
      .findByProps({ role: 'status' })
      .findByType('button');
    await act(async () => {
      await refresh.props.onClick();
    });
    expect(shelf().props.contribution).toBe(450);
    expect(shelf().props.vault[0].bought).toBe(1);
    expect(shelf().props.busy).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(3);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('祈愿使用独立 UTC 日期和请求号，轻量响应保留仙盟并同步个人贡献', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const day = '2027-01-05';
  const entry = { user_id: 2, kind: 'herb', boosts: 0 };
  const view = {
    day: '2027-01-04',
    self: 1,
    alliance: { id: 17, name: '同心盟', level: 1, leader_id: 2 },
    member: { user_id: 1, contribution: 5 },
    members: [
      { user_id: 2, contribution: 10 },
      { user_id: 1, contribution: 5 },
    ],
    names: { 1: '青蘅', 2: '云岫' },
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 100, max_hp: 100 },
    wish: { day, wishes: [entry], boost_used: 0 },
    vault: [{ id: 'vault_qi', cost: 10, remaining: 1, unlocked: true }],
  };
  const response = (data) => ({ data: { success: true, data } });
  const get = spyOn(API, 'get').mockResolvedValue(response(view));
  const post = spyOn(API, 'post').mockResolvedValue(
    response({
      alliance_id: 17,
      contribution: 15,
      wish: {
        day,
        wishes: [{ ...entry, boosts: 1, boosted: true }],
        boost_used: 1,
      },
    }),
  );
  let rendered;
  try {
    rendered = await renderAlliance();
    const boost = () =>
      rendered.root.findByProps({ 'data-testid': 'alliance-wish-boost-2' });
    await act(async () => {
      await boost().props.onClick();
    });
    expect(post.mock.calls[0][0]).toBe(
      '/api/game/wendao/sect/alliance/wish/boost',
    );
    expect(post.mock.calls[0][1]).toEqual({
      expected_day: day,
      target_user_id: 2,
      request_id: expect.any(String),
    });
    expect(boost().props.disabled).toBe(true);
    expect(
      rendered.root.findByType(AllianceVaultShelf).props.contribution,
    ).toBe(15);
    expect(
      rendered.root.findByType(AllianceMemberList).props.members[0],
    ).toMatchObject({ user_id: 1, contribution: 15 });
    expect(get).toHaveBeenCalledTimes(1);
  } finally {
    rendered?.unmount();
    get.mockRestore();
    post.mockRestore();
  }
});

test('星盘注灵和领取携带 UTC 周期及请求编号，重放同步贡献，过期请求刷新页面', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const path = '/api/game/wendao/sect/alliance/astrolabe';
  const chart = {
    week: '2027-W01',
    day: '2027-01-04',
    points: 2,
    target: 15,
    tiers: [{ target: 3, reached: false, claimed: false }],
  };
  const view = {
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 2 },
    day: '2027-01-03',
    week: '2026-W53',
    member: { contribution: 5 },
    members: [
      { user_id: 2, contribution: 15 },
      { user_id: 1, contribution: 5 },
    ],
    names: { 1: '松风', 2: '云岫' },
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 0, max_hp: 100 },
    vault: [
      {
        id: 'vault_qi',
        kind: 'pill',
        item: 'qi',
        amount: 1,
        cost: 20,
        weekly_limit: 1,
        unlocked: true,
      },
    ],
    astrolabe: chart,
  };
  const infused = {
    ...chart,
    points: 3,
    infused: true,
    participated: true,
    tiers: [{ target: 3, reached: true, claimable: true, claimed: false }],
  };
  const claimed = {
    ...infused,
    tiers: [{ target: 3, reached: true, claimable: false, claimed: true }],
  };
  const response = (data) => ({ data: { success: true, data } });
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce(response(view))
    .mockResolvedValueOnce(
      response({
        ...view,
        astrolabe: { ...chart, day: '2027-01-11', week: '2027-W02' },
      }),
    )
    .mockResolvedValueOnce(
      response({
        ...view,
        astrolabe: {
          ...chart,
          day: '2027-01-12',
          week: '2027-W02',
          infused: true,
        },
      }),
    );
  const post = spyOn(API, 'post')
    .mockResolvedValueOnce(
      response({ alliance_id: 7, astrolabe: infused, member_contribution: 11 }),
    )
    .mockResolvedValueOnce(
      response({
        alliance_id: 7,
        astrolabe: claimed,
        member_contribution: 21,
        astrolabe_contribution: 0,
        replayed: true,
      }),
    )
    .mockResolvedValueOnce({ data: { success: false, message: '状态已变化' } });
  let rendered;
  try {
    rendered = await renderAlliance();
    const button = (name) =>
      rendered.root.findByProps({ className: 'sc-astrolabe-' + name });
    const shelf = () => rendered.root.findByType(AllianceVaultShelf);
    await act(async () => {
      await button('action').props.onClick();
    });
    expect(post.mock.calls[0].slice(0, 2)).toEqual([
      path + '/infuse',
      {
        expected_day: chart.day,
        expected_week: chart.week,
        request_id: expect.any(String),
      },
    ]);
    expect(shelf().props.contribution).toBe(11);
    expect(button('claim').props.disabled).toBe(false);
    await act(async () => {
      await button('claim').props.onClick();
    });
    expect(post.mock.calls[1].slice(0, 2)).toEqual([
      path + '/claim',
      {
        expected_week: chart.week,
        tier: 0,
        request_id: expect.any(String),
      },
    ]);
    expect(post.mock.calls[0][1].request_id).not.toBe(
      post.mock.calls[1][1].request_id,
    );
    expect(button('claim').props.disabled).toBe(true);
    expect(shelf().props.contribution).toBe(21);
    expect(
      rendered.root.findByType(AllianceMemberList).props.members[0],
    ).toEqual({ user_id: 1, contribution: 21 });
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      await button('refresh').props.onClick();
    });
    await act(async () => {
      await button('action').props.onClick();
    });
    expect(post.mock.calls[2][1].expected_week).toBe('2027-W02');
    expect(button('action').props.disabled).toBe(true);
    expect(get).toHaveBeenCalledTimes(3);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('原生盟名和捐献控件保留建盟与整数库存限制', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const rules = {
    min_hall: 2,
    name_max: 12,
    create_cost: {},
    bonus_per_level: 0.03,
  };
  const view = {
    self: 1,
    alliance: { id: 7, level: 1, leader_id: 1 },
    member: { contribution: 0 },
    members: [],
    rules,
    boss: { level: 1, hp: 0, max_hp: 100 },
  };
  const get = spyOn(API, 'get').mockResolvedValueOnce({
    data: { success: true, data: { list: [], rules } },
  });
  const post = spyOn(API, 'post').mockResolvedValue({
    data: { success: true, data: view },
  });
  let rendered;
  try {
    rendered = await renderAlliance(mock(), {
      res: { stone: 11, herb: 5, ore: 3 },
      disciples: [],
      buildings: [{ key: 'hall', level: 2 }],
    });
    const button = (label) =>
      rendered.root
        .findAllByType('button')
        .find((node) => node.children.join('') === label);
    expect(button('建立仙盟').props.disabled).toBe(true);
    act(() =>
      rendered.root
        .findByProps({ className: 'sc-alliance-name-input' })
        .props.onChange({ target: { value: '星河盟' } }),
    );
    await act(async () => {
      await button('建立仙盟').props.onClick();
    });
    expect(post.mock.calls[0][1]).toEqual({ name: '星河盟' });
    const fields = rendered.root.findAllByProps({ type: 'number' });
    expect(fields).toHaveLength(3);
    act(() => {
      [90, -2, 2.5].forEach((valueAsNumber, index) =>
        fields[index].props.onChange({ target: { valueAsNumber } }),
      );
    });
    await act(async () => {
      await button('捐献').props.onClick();
    });
    expect(post.mock.calls[1][1]).toMatchObject({
      stone: 11,
      herb: 0,
      ore: 2,
      request_id: expect.any(String),
    });
    expect(button('捐献').props.disabled).toBe(true);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('灵礼投赠和领取各带独立收据，局部响应更新礼池与贡献，换盟时刷新整页', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const path = '/api/game/wendao/sect/alliance';
  const response = (data) => ({ data: { success: true, data } });
  const gift = {
    day: '2027-01-05',
    recent: [1],
    remaining: 1,
    claimable: true,
    claimed: 0,
    claim_limit: 3,
    reward: { stone: 20, herb: 5 },
    contribution: 2,
  };
  const page = {
    self: 2,
    day: '2027-01-04',
    alliance: { id: 7, name: '云海盟', level: 1, leader_id: 1 },
    member: { contribution: 1 },
    members: [{ user_id: 2, contribution: 1, week_damage: 11 }],
    names: { 1: '云岫', 2: '青蘅' },
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 50, max_hp: 100 },
    gift,
  };
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce(response(page))
    .mockResolvedValueOnce(
      response({
        ...page,
        gift: { ...gift, sent: true },
        member: { contribution: 3 },
      }),
    )
    .mockResolvedValueOnce(
      response({
        ...page,
        alliance: { ...page.alliance, id: 8, name: '紫霄盟' },
      }),
    );
  const sent = { ...gift, sent: true, remaining: 3, recent: [2, 3, 1] };
  const result = { alliance_id: 7, member_contribution: 3, gift: sent };
  const post = spyOn(API, 'post')
    .mockResolvedValueOnce(response(result))
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockImplementationOnce(() => Promise.reject({ response: { status: 429 } }))
    .mockResolvedValueOnce(
      response({
        ...result,
        replayed: true,
        gift: { ...sent, remaining: 2, claimed: 1 },
      }),
    )
    .mockResolvedValueOnce(response({ ...result, alliance_id: 8 }));
  let rendered;
  try {
    rendered = await renderAlliance(mock());
    const actions = () =>
      rendered.root
        .findByProps({ className: 'sc-alliance-gift-actions' })
        .findAllByType('button');
    await act(async () => {
      await actions()[0].props.onClick();
    });
    expect(actions()[0].props.disabled).toBe(true);
    expect(actions()[1].props.disabled).toBe(false);
    await act(async () => {
      await actions()[1].props.onClick();
    });
    expect(get).toHaveBeenCalledTimes(2);
    // 断网后自动重试被限流，再次手动重试，三次提交应指向同一份礼。
    await act(async () => {
      await actions()[1].props.onClick();
    });
    expect(post.mock.calls[2][1]).toEqual(post.mock.calls[1][1]);
    expect(post.mock.calls[3][1]).toEqual(post.mock.calls[1][1]);
    expect(get).toHaveBeenCalledTimes(2);
    const text = JSON.stringify(rendered.toJSON());
    expect(text).toContain('云海盟');
    expect(text).toContain('贡献 3');
    expect(text).toContain('本周伤害 11');
    for (const [i, action] of ['send', 'claim'].entries()) {
      const [url, body] = post.mock.calls[i];
      expect(url).toBe(path + '/gift/' + action);
      expect(body).toEqual({
        expected_day: gift.day,
        expected_alliance_id: page.alliance.id,
        request_id: expect.any(String),
      });
      expect(body.request_id.length).toBeGreaterThan(0);
    }
    expect(post.mock.calls[0][1].request_id).not.toBe(
      post.mock.calls[1][1].request_id,
    );
    await act(async () => {
      await actions()[1].props.onClick();
    });
    expect(post.mock.calls[4][1].request_id).not.toBe(
      post.mock.calls[3][1].request_id,
    );
    expect(get).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(rendered.toJSON())).toContain('紫霄盟');
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('传功和参悟绑定盟号与 UTC 日，局部更新贡献，重放不重复结算', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const response = (data) => ({ data: { success: true, data } });
  const readPosts = mock(() => [{ user_id: 1, element: 4, learners: 0 }]);
  const mentor = {
    day: '2027-01-05',
    postable: true,
    learnable: true,
    get posts() {
      return readPosts();
    },
    generates: [2, 3, 1, 4, 0],
    taught_today: 0,
    total_taught: 0,
  };
  const page = {
    self: 2,
    day: '2027-01-04',
    alliance: { id: 7, name: '云海盟', level: 1, leader_id: 1 },
    member: { contribution: 1 },
    members: [{ user_id: 2, contribution: 1, week_damage: 11 }],
    names: { 1: '云岫', 2: '青蘅' },
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 50, max_hp: 100 },
    mentor,
  };
  const posted = { ...mentor, posted: true, postable: false };
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce(response(page))
    .mockResolvedValueOnce(response(page))
    .mockResolvedValueOnce(response(page))
    .mockResolvedValueOnce(response({ ...page, mentor: posted }));
  const post = spyOn(API, 'post')
    .mockImplementationOnce(() => Promise.reject({ response: { status: 429 } }))
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockImplementationOnce(() => Promise.reject(new Error('offline')))
    .mockResolvedValueOnce(
      response({ alliance_id: 7, mentor: posted, member_contribution: 1 }),
    )
    .mockImplementationOnce(() => Promise.reject({ response: { status: 429 } }))
    .mockResolvedValueOnce(
      response({
        alliance_id: 7,
        mentor: { ...posted, learned: true, learnable: false },
        member_contribution: 9,
        replayed: true,
      }),
    );
  let rendered;
  try {
    const now = Date.parse('2027-01-05T12:00:00Z') / 1000;
    const onResult = mock();
    rendered = await renderAlliance(mock(), undefined, { now, onResult });
    readPosts.mockClear();
    act(() => rendered.tick(now + 1));
    expect(readPosts).not.toHaveBeenCalled();
    const actions = () =>
      rendered.root.findAllByProps({ className: 'sc-mentor-action' });
    await act(async () => {
      await actions()[0].props.onClick();
    });
    expect(actions()[0].props.disabled).toBe(false);
    act(() =>
      rendered.root
        .findByProps({ className: 'sc-mentor-wall' })
        .findByType('button')
        .props.onClick(),
    );
    await act(async () => {
      await actions()[1].props.onClick();
    });
    expect(onResult.mock.calls[1][0].error).toBe('wendao.allianceMentor.retry');
    await act(async () => {
      await actions()[0].props.onClick();
    });
    expect(actions()[0].props.disabled).toBe(true);
    await act(async () => {
      await actions()[1].props.onClick();
    });
    await act(async () => {
      await actions()[1].props.onClick();
    });
    expect(post.mock.calls).toHaveLength(6);
    expect(get).toHaveBeenCalledTimes(4);
    const base = {
      element: 0,
      expected_alliance_id: 7,
      expected_day: mentor.day,
      request_id: expect.any(String),
    };
    expect(post.mock.calls[0][1]).toEqual({ ...base, action: 'mentor_post' });
    expect(post.mock.calls[1][1]).toEqual({
      ...base,
      action: 'mentor_learn',
      target_user_id: 1,
    });
    expect(post.mock.calls[0][1].request_id).not.toBe(
      post.mock.calls[1][1].request_id,
    );
    for (const [url, body] of post.mock.calls) {
      expect(url).toBe('/api/game/wendao/alliance/action');
      const first = body.action === 'mentor_learn' ? 1 : 0;
      expect(body).toEqual(post.mock.calls[first][1]);
    }
    expect(actions()[1].props.disabled).toBe(true);
    expect(rendered.root.findByType(AllianceMemberList).props.members).toEqual([
      { user_id: 2, contribution: 9, week_damage: 11 },
    ]);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('回礼满仓保留参悟机会，灵礼和传功跨 UTC 零点共用一次刷新', async () => {
  const { act } = await import('react-test-renderer');
  const { spyOn } = await import('bun:test');
  const { API } = await import('../../../helpers');
  const response = (day) => ({
    data: {
      success: true,
      data: {
        self: 2,
        day,
        alliance: { id: 7, level: 1, leader_id: 1 },
        member: { contribution: 1 },
        members: [],
        names: { 1: '云岫' },
        rules: { bonus_per_level: 0.03 },
        boss: { level: 1, hp: 50, max_hp: 100 },
        gift: { day },
        mentor: {
          day,
          learnable: true,
          posts: [{ user_id: 1, element: 4, learners: 0 }],
          generates: [2, 3, 1, 4, 0],
        },
      },
    },
  });
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce(response('2027-01-05'))
    .mockResolvedValueOnce(response('2027-01-05'))
    .mockResolvedValueOnce(response('2027-01-06'));
  const post = spyOn(API, 'post').mockResolvedValueOnce({
    data: { success: false, code: 'game.shop_item_limit', message: 'full' },
  });
  let rendered;
  try {
    const now = Date.parse('2027-01-05T23:59:59Z') / 1000;
    const onResult = mock();
    rendered = await renderAlliance(mock(), undefined, { now, onResult });
    const learn = () =>
      rendered.root.findAllByProps({ className: 'sc-mentor-action' })[1];
    act(() =>
      rendered.root
        .findByProps({ className: 'sc-mentor-wall' })
        .findByType('button')
        .props.onClick(),
    );
    await act(async () => {
      await learn().props.onClick();
    });
    expect(onResult.mock.calls[0][0].error).toBe(
      'wendao.allianceMentor.noRoom',
    );
    expect(learn().props.disabled).toBe(false);
    expect(get).toHaveBeenCalledTimes(2);
    await act(async () => rendered.tick(now + 1));
    expect(get).toHaveBeenCalledTimes(3);
    expect(learn().props.disabled).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});
