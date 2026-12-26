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
import { beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';

const path = '/api/game/wendao/sect/alliance';
const week = '2027-W01';
const rows = ['donate', 'assist', 'attack'].map((kind, index) => ({
  kind,
  index,
  target: 6,
  progress: [7, 6, 3][index],
  completed: index < 2,
  claimed: false,
  claimable: index < 2,
  reward: { stone: 120, herb: 30, rep: 12 },
  contribution: 20,
}));
const view = {
  self: 1,
  alliance: { id: 1, level: 1, leader_id: 2 },
  member: { contribution: 0 },
  members: [],
  rules: { bonus_per_level: 0.03 },
  boss: { level: 1, hp: 100, max_hp: 100 },
  bounty_week: week,
  bounty_active: true,
  bounties: rows,
};
const i18n = createInstance();
let Alliance, Panel, SectTextProvider, WendaoContext, API;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  const Wrapper = ({ children }) => <>{children}</>;
  const RadioGroup = ({ children }) => <div>{children}</div>;
  const TabPane = ({ children }) => <div>{children}</div>;
  mock.module('@douyinfe/semi-ui', () => ({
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
    Avatar: () => null,
    Badge: () => null,
    Banner: () => null,
    Card: () => null,
    Checkbox: () => null,
    ConfigProvider: () => null,
    Divider: () => null,
    Dropdown: Object.assign(({ children }) => <>{children}</>, {
      Menu: Wrapper,
      Item: Wrapper,
    }),
    Empty: () => null,
    Pagination: () => null,
    Progress: () => null,
    Spin: () => null,
    Table: () => null,
    Tag: () => null,
    Typography: { Text: Wrapper, Title: Wrapper, Paragraph: Wrapper },
    Collapse: Object.assign(({ children }) => <>{children}</>, {
      Panel: Wrapper,
    }),
    Tabs: Object.assign(({ children }) => <>{children}</>, { TabPane }),
    TabPane,
    Radio: Object.assign(({ children }) => <>{children}</>, {
      Group: RadioGroup,
    }),
    RadioGroup,
    Switch: () => null,
    Popover: () => null,
    Select: Object.assign(({ children }) => <>{children}</>, {
      Option: Wrapper,
    }),
    Input: () => null,
    InputNumber: () => null,
    Tooltip: ({ children }) => children,
    Modal: { confirm: () => {} },
    Toast: {
      info: () => {},
      success: () => {},
      error: () => {},
      warning: () => {},
    },
  }));
  // Bun 同进程复用 API，调用记录只属于下面这一轮渲染。
  mock.module('../../../helpers', () => ({
    API: { get: async () => ({}), post: async () => ({}) },
    showError: () => {},
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 1,
  }));
  mock.module('../common/sound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));
  ({ API } = await import('../../../helpers'));
  ({ default: Alliance } = await import('./Alliance'));
  ({ default: Panel } = await import('./AllianceBountyPanel'));
  ({ SectTextProvider } = await import('./parts'));
  ({ WendaoContext } = await import('../wendao/store'));
});

function renderWithText(child) {
  return (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ refreshAgenda: () => {} }}>
        <SectTextProvider>{child}</SectTextProvider>
      </WendaoContext.Provider>
    </I18nextProvider>
  );
}

test('仙盟页展示三档进度，单领和一键全领按展示周次发包并更新已领态', async () => {
  const get = spyOn(API, 'get').mockResolvedValue({
    data: { success: true, data: view },
  });
  const post = spyOn(API, 'post').mockImplementation(async (_, body) => ({
    data: {
      success: true,
      data: {
        ...view,
        bounties: rows.map((row) =>
          row.completed &&
          (body.bounty_index === -1 || body.bounty_index === row.index)
            ? { ...row, claimed: true, claimable: false }
            : row,
        ),
      },
    },
  }));
  let rendered;
  try {
    await act(async () => {
      rendered = create(
        renderWithText(
          <Alliance
            sect={{ res: {}, disciples: [] }}
            post={async (url, body, send) =>
              (await send(url, body, i18n.t)).data
            }
          />,
        ),
      );
    });
    const panel = rendered.root.findByType(Panel);
    const buttons = (name) =>
      panel
        .findAllByType('button')
        .filter((button) => button.children.join('') === name);
    const bars = panel.findAllByProps({ role: 'progressbar' });
    expect(bars.map((bar) => bar.props['aria-label'])).toEqual([
      '香火鼎盛',
      '同门相助',
      '共克妖邪',
    ]);
    expect(bars.map((bar) => bar.props['aria-valuenow'])).toEqual([6, 6, 3]);
    expect(bars.map((bar) => bar.props['aria-valuemax'])).toEqual([6, 6, 6]);
    expect(
      bars[2].findByProps({ className: 'sc-bar-fill' }).props.style.width,
    ).toBe('50%');
    expect(panel.findAllByProps({ className: 'sc-chip is-herb' })).toHaveLength(
      3,
    );
    expect(buttons('领取').map((node) => node.props.disabled)).toEqual([
      false,
      false,
      true,
    ]);
    await act(async () => {
      await buttons('领取')[0].props.onClick();
    });
    expect(buttons('已领取')).toHaveLength(1);
    expect(buttons('一键全领')[0].props.disabled).toBe(false);
    await act(async () => {
      await buttons('一键全领')[0].props.onClick();
    });
    expect(post).toHaveBeenCalledTimes(2);
    for (const [i, index] of [0, -1].entries()) {
      const [url, body] = post.mock.calls[i];
      expect(url).toBe(path + '/bounty/claim');
      expect(body).toEqual({
        bounty_index: index,
        expected_week: week,
        request_id: expect.any(String),
      });
      expect(body.request_id.length).toBeGreaterThan(0);
    }
    expect(post.mock.calls[0][1].request_id).not.toBe(
      post.mock.calls[1][1].request_id,
    );
    expect(buttons('已领取')).toHaveLength(2);
    expect(buttons('已领取').every((button) => button.props.disabled)).toBe(
      true,
    );
    expect(buttons('一键全领')[0].props.disabled).toBe(true);
  } finally {
    rendered?.unmount();
    post.mockRestore();
    get.mockRestore();
  }
});

test('未出力、忙碌、空面板均不可领取', () => {
  const panel = (props) =>
    renderWithText(<Panel week={week} bounties={rows} active {...props} />);
  const rendered = create(panel({ active: false }));
  try {
    expect(JSON.stringify(rendered.toJSON())).toContain('本周在本盟捐献');
    for (const props of [
      { active: false },
      { busy: true },
      { day: '2027-01-03' },
      { serverWeek: '2027-W02' },
      { week: undefined },
      { alliance: null },
      { alliance: { id: 0 } },
      { bounties: [{ ...rows[0], claimed: true }] },
      { bounties: [] },
    ]) {
      rendered.update(panel(props));
      const buttons = rendered.root
        .findAllByType('button')
        .filter((button) =>
          ['领取', '已领取', '一键全领'].includes(button.children.join('')),
        );
      expect(buttons).toHaveLength((props.bounties ?? rows).length + 1);
      expect(buttons.every((button) => button.props.disabled)).toBe(true);
    }
    expect(JSON.stringify(rendered.toJSON())).toContain('本周暂无悬赏');
  } finally {
    rendered.unmount();
  }
});
