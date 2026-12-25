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
import AllianceBanquetPanel from './AllianceBanquetPanel';

const i18n = createInstance();
const day = '2027-01-04';
const path = '/api/game/wendao/sect/alliance';
const tea = { stone: 80, herb: 20, rep: 8 };

function banquet(count, toasted, claimed = false) {
  return {
    day,
    count,
    tea,
    toasted,
    claimable: toasted && count >= 3 && !claimed,
    guests: Array.from({ length: count }, (_, i) => ({
      user_id: i + 1,
      name: i ? `道友${i}` : '云岫',
      toast: i % 4,
    })),
    tiers: [3, 5, 8].map((target) => ({
      target,
      reached: count >= target,
      claimed: claimed && count >= target,
      reward: { stone: target * 20, herb: target * 5, rep: target * 2 },
    })),
  };
}

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

test('旧页面无宴席时不显示，空席可举杯，忙碌时禁止操作', () => {
  const onToast = mock();
  const panel = (props) => (
    <I18nextProvider i18n={i18n}>
      <AllianceBanquetPanel onToast={onToast} {...props} />
    </I18nextProvider>
  );
  const rendered = create(panel({}));
  try {
    expect(rendered.toJSON()).toBeNull();
    const empty = banquet(0, false);
    rendered.update(panel({ banquet: empty, busy: true }));
    expect(rendered.root.findByType('button').props.disabled).toBe(true);
    rendered.update(panel({ banquet: empty }));
    expect(JSON.stringify(rendered.toJSON())).toContain(
      '茶已温，静候首位道友举杯。',
    );
    const button = rendered.root.findByType('button');
    expect(button.props.disabled).toBe(false);
    button.props.onClick();
    expect(onToast).toHaveBeenCalledWith({ expected_day: day });
  } finally {
    rendered.unmount();
  }
});

test('仙盟页举杯、刷新后补领和已尽兴三态，轻量响应保留原仙盟', async () => {
  // 只有外层的仙盟页依赖 Semi。用空组件隔离其他面板，宴席按钮使用原生元素。
  const stub = () => null;
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: stub,
    Badge: stub,
    Banner: stub,
    Button: stub,
    Card: stub,
    Checkbox: stub,
    Collapse: stub,
    ConfigProvider: stub,
    Divider: stub,
    Dropdown: stub,
    Empty: stub,
    Input: stub,
    InputNumber: stub,
    Modal: {},
    Pagination: stub,
    Popover: stub,
    Progress: stub,
    Radio: stub,
    RadioGroup: stub,
    Select: stub,
    Spin: stub,
    Switch: stub,
    TabPane: stub,
    Table: stub,
    Tabs: stub,
    Tag: stub,
    Toast: {},
    Tooltip: stub,
    Typography: {},
  }));
  mock.module('../../../helpers', () => ({
    API: { get: async () => ({}), post: async () => ({}) },
    showError: stub,
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 2,
  }));
  mock.module('../common/sound', () => ({
    playSound: stub,
    useGameSound: () => [false, stub],
  }));
  const { API } = await import('../../../helpers');
  const { default: Alliance } = await import('./Alliance');
  const { SectTextProvider } = await import('./parts');
  const { WendaoContext } = await import('../wendao/store');
  const response = (data) => ({ data: { success: true, data } });
  const page = {
    self: 2,
    day,
    alliance: { id: 17, name: '松风盟', level: 1, leader_id: 1 },
    member: {},
    members: [],
    rules: { bonus_per_level: 0.03 },
    boss: { level: 1, hp: 100, max_hp: 100 },
  };
  const get = spyOn(API, 'get')
    .mockResolvedValueOnce(response({ ...page, banquet: banquet(1, false) }))
    .mockResolvedValueOnce(response({ ...page, banquet: banquet(8, true) }));
  const post = spyOn(API, 'post')
    .mockResolvedValueOnce(
      response({ alliance_id: 17, banquet: banquet(2, true) }),
    )
    .mockResolvedValueOnce(
      response({ alliance_id: 17, banquet: banquet(8, true, true) }),
    );
  let rendered;
  try {
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={{ refreshAgenda: stub }}>
            <SectTextProvider>
              <Alliance
                sect={{ res: {}, disciples: [] }}
                post={async (url, body, send) =>
                  (await send(url, body, i18n.t)).data
                }
              />
            </SectTextProvider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    const panel = rendered.root.findByProps({
      'aria-label': i18n.t('wendao.banquet.title'),
    });
    const button = () => panel.findByProps({ className: 'sc-banquet-action' });
    expect(button().children).toEqual(['举杯论道（领今日茶礼）']);
    const content = JSON.stringify(rendered.toJSON());
    expect(content).toContain('今日已有 1 人举杯');
    expect(content).toContain('云岫');
    expect(content).toContain('愿君一朝破境，直上青云！');
    expect(content).toContain('灵石 +80 · 灵草 +20 · 声望 +8');
    await act(async () => {
      await button().props.onClick();
    });
    expect(button().props.disabled).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      await panel.findByProps({ 'aria-label': '刷新宴席' }).props.onClick();
    });
    expect(button().children).toEqual(['共饮领祥瑞']);
    expect(button().props.disabled).toBe(false);
    const bars = panel.findAllByProps({ role: 'progressbar' });
    expect(bars.map((bar) => bar.props['aria-valuenow'])).toEqual([3, 5, 8]);
    expect(bars.map((bar) => bar.props['aria-valuemax'])).toEqual([3, 5, 8]);
    await act(async () => {
      await button().props.onClick();
    });
    expect(button().children).toEqual(['今日已尽兴']);
    expect(button().props.disabled).toBe(true);
    expect(JSON.stringify(rendered.toJSON())).toContain('松风盟');
    expect(get).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(2);
    for (const [url, body] of post.mock.calls) {
      expect(url).toBe(path + '/banquet/toast');
      expect(body).toEqual({
        expected_day: day,
        request_id: expect.any(String),
      });
      expect(body.request_id.length).toBeGreaterThan(0);
    }
    expect(post.mock.calls[0][1].request_id).not.toBe(
      post.mock.calls[1][1].request_id,
    );
  } finally {
    rendered?.unmount();
    get.mockRestore();
    post.mockRestore();
  }
});
