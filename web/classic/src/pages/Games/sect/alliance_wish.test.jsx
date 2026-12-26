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
import { beforeAll, expect, mock, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceWishPanel from './AllianceWishPanel';

const i18n = createInstance();
const day = '2027-01-04';
const empty = { day, wishes: [], boost_used: 0, boost_limit: 3, required: 2 };

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const panel = (props) => (
  <I18nextProvider i18n={i18n}>
    <AllianceWishPanel {...props} />
  </I18nextProvider>
);

test('兼容旧页面，三选一按祈愿日发愿，忙碌时禁用操作', () => {
  const onPublish = mock();
  const onRefresh = mock();
  const props = { wish: empty, onPublish, onRefresh };
  const rendered = create(panel({}));
  try {
    expect(rendered.toJSON()).toBeNull();
    rendered.update(panel({ ...props, busy: true }));
    expect(rendered.root.findAllByProps({ role: 'radio' })).toHaveLength(3);
    expect(
      rendered.root
        .findAllByType('button')
        .every((button) => button.props.disabled),
    ).toBe(true);
    rendered.update(panel(props));
    const button = (id) =>
      rendered.root.findByProps({ 'data-testid': 'alliance-wish-' + id });
    act(() => button('kind-herb').props.onClick());
    expect(button('kind-herb').props['aria-checked']).toBe(true);
    button('publish').props.onClick();
    expect(onPublish).toHaveBeenCalledWith({ expected_day: day, kind: 'herb' });
    rendered.root.findByProps({ 'aria-label': '刷新祈愿榜' }).props.onClick();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    rendered.unmount();
  }
});

test('点香、领取按榜单状态提交，已助力和满签的盟友不可再点香', () => {
  const onBoost = mock();
  const onClaim = mock();
  const wish = {
    ...empty,
    mine: { user_id: 1, kind: 'stone', boosts: 2 },
    wishes: [
      { user_id: 2, name: '云岫', kind: 'herb', boosts: 1 },
      { user_id: 3, kind: 'aura', boosts: 1, boosted: true },
      { user_id: 4, kind: 'stone', boosts: 2 },
    ],
    boost_used: 1,
    claimable: true,
  };
  const rendered = create(
    panel({ wish, names: { 3: '青蘅' }, onBoost, onClaim }),
  );
  try {
    const buttons = rendered.root.findAllByProps({
      className: 'sc-alliance-wish-boost',
    });
    expect(buttons.map((button) => button.props.disabled)).toEqual([
      false,
      true,
      true,
    ]);
    buttons[0].props.onClick();
    rendered.root
      .findByProps({ 'data-testid': 'alliance-wish-claim' })
      .props.onClick();
    expect(onBoost).toHaveBeenCalledWith({
      target_user_id: 2,
      expected_day: day,
    });
    expect(onClaim).toHaveBeenCalledWith({ expected_day: day });
    const text = JSON.stringify(rendered.toJSON());
    expect(text).toContain('云岫');
    expect(text).toContain('青蘅');
    expect(text).toContain('已获 2 / 2 位盟友助力');
    rendered.update(panel({ wish, busy: true }));
    expect(
      rendered.root
        .findAllByType('button')
        .every((button) => button.props.disabled),
    ).toBe(true);
    rendered.update(
      panel({ wish: { ...wish, claimed: true, claimable: false } }),
    );
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'alliance-wish-claim' }),
    ).toHaveLength(0);
    expect(JSON.stringify(rendered.toJSON())).toContain('今日同心礼已领取');
  } finally {
    rendered.unmount();
  }
});

test('换盟保留当日发愿及点香上限，未达标时不可领取', () => {
  const wish = {
    ...empty,
    published: true,
    boost_used: 3,
    wishes: [{ user_id: 2, kind: 'herb', boosts: 0 }],
  };
  const rendered = create(panel({ wish }));
  try {
    expect(rendered.root.findAllByProps({ role: 'radio' })).toHaveLength(0);
    expect(rendered.root.findByProps({ role: 'status' }).children).toEqual([
      '今日已发愿，明天可再次祈愿。',
    ]);
    expect(
      rendered.root.findByProps({ 'data-testid': 'alliance-wish-boost-2' })
        .props.disabled,
    ).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wish-advisor-toggle' }).props
        .disabled,
    ).toBe(false);
    rendered.update(
      panel({
        wish: { ...wish, mine: { kind: 'herb', boosts: 1 }, claimable: false },
      }),
    );
    expect(
      rendered.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
    ).toBe(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'alliance-wish-claim' }).props
        .disabled,
    ).toBe(true);
  } finally {
    rendered.unmount();
  }
});

test('祈愿面板保留原操作并提供默认折叠的优先级顾问', () => {
  const rendered = create(
    panel({
      wish: empty,
      sectRes: { stone: 0, herb: 100, ore: 0, rep: 30 },
      alliance: { id: 4 },
      self: 1,
    }),
  );
  try {
    const advisor = rendered.root.findByProps({
      'data-testid': 'wish-advisor-panel',
    });
    const toggle = advisor.findByProps({
      'data-testid': 'wish-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(
      advisor.findAllByProps({ 'data-testid': 'wish-advisor-report' }),
    ).toHaveLength(0);
    act(() => toggle.props.onClick());
    expect(
      advisor.findByProps({ 'data-testid': 'wish-advisor-report' }),
    ).toBeTruthy();
  } finally {
    rendered.unmount();
  }
});

test('精简祈愿榜无需重复传入仙盟，贡献封顶时禁用点香并保持可刷新', () => {
  const wish = { day, wishes: [{ user_id: 2, kind: 'herb' }] };
  const rendered = create(
    panel({ wish, names: { 2: '青蘅' }, contribution: 2 ** 53 - 10 }),
  );
  const button = (id) => rendered.root.findByProps({ 'data-testid': id });
  try {
    act(() => button('wish-advisor-toggle').props.onClick());
    expect(button('alliance-wish-boost-2').props.disabled).toBe(true);
    const report = JSON.stringify(rendered.toJSON());
    expect(report).toContain('贡献上限');
    expect(report).not.toContain('加入仙盟');
    act(() => rendered.update(panel({ wish, contribution: 2 ** 53 - 11 })));
    expect(button('alliance-wish-boost-2').props.disabled).toBe(false);
    const onRefresh = mock();
    act(() =>
      rendered.update(
        panel({ wish: { day, wishes: { length: 1 } }, onRefresh }),
      ),
    );
    expect(
      rendered.root.findAllByProps({ className: 'sc-alliance-wish-boost' }),
    ).toHaveLength(0);
    button('alliance-wish-refresh').props.onClick();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    act(() => rendered.unmount());
  }
});
