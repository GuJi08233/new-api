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
import AllianceGiftPanel from './AllianceGiftPanel';

const i18n = createInstance();
const day = '2027-01-05';
const gift = {
  day,
  sent: false,
  claimed: 0,
  claim_limit: 3,
  remaining: 0,
  claimable: false,
  recent: [],
  contribution: 2,
  reward: { stone: 20, herb: 5 },
};

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const panel = (props) => (
  <I18nextProvider i18n={i18n}>
    <AllianceGiftPanel self={1} names={{ 2: '云岫' }} {...props} />
  </I18nextProvider>
);

function actions(rendered) {
  return rendered.root
    .findByProps({ className: 'sc-alliance-gift-actions' })
    .findAllByType('button');
}

test('旧快照隐藏灵礼匣，空匣可免费投赠，自己的礼物不能领取', () => {
  const onSend = mock();
  const rendered = create(panel({}));
  try {
    expect(rendered.toJSON()).toBeNull();
    rendered.update(panel({ gift, onSend }));
    const [send, claim] = actions(rendered);
    expect(send.props.disabled).toBe(false);
    expect(claim.props.disabled).toBe(true);
    expect(JSON.stringify(rendered.toJSON())).toContain('盟贡 +2');
    send.props.onClick();
    expect(onSend).toHaveBeenCalledWith({ expected_day: day });

    rendered.update(
      panel({ gift: { ...gift, sent: true, remaining: 1, recent: [1] } }),
    );
    expect(actions(rendered).every((button) => button.props.disabled)).toBe(
      true,
    );
    const text = JSON.stringify(rendered.toJSON());
    expect(text).toContain('匣中剩余 1 份');
    expect(text).toContain('你投赠了一份灵礼');
    expect(text).toContain('今日已投赠');
  } finally {
    rendered.unmount();
  }
});

test('按服务器资格领取同门灵礼，忙碌、满仓、次数用尽时锁定', () => {
  const onClaim = mock();
  const onRefresh = mock();
  const ready = {
    ...gift,
    remaining: 2,
    claimed: 2,
    claimable: true,
    recent: [2, 3],
  };
  const props = { gift: ready, onClaim, onRefresh };
  const rendered = create(panel(props));
  try {
    const text = JSON.stringify(rendered.toJSON());
    expect(text).toContain('云岫投赠了一份灵礼');
    expect(text).toContain('一位同门投赠了一份灵礼');
    expect(text).toContain('今日已领取 2/3');
    expect(text).toContain('灵石 +20 · 灵草 +5');
    const claim = actions(rendered)[1];
    expect(claim.props.disabled).toBe(false);
    claim.props.onClick();
    expect(onClaim).toHaveBeenCalledWith({ expected_day: day });
    rendered.root.findByProps({ 'aria-label': '刷新灵礼匣' }).props.onClick();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    rendered.update(panel({ ...props, busy: true }));
    expect(
      rendered.root
        .findAllByType('button')
        .every((button) => button.props.disabled),
    ).toBe(true);
    rendered.update(
      panel({
        ...props,
        gift: { ...ready, sendable: false, claimable: false },
      }),
    );
    expect(actions(rendered).every((button) => button.props.disabled)).toBe(
      true,
    );
    for (const change of [
      { claimed: 3 },
      { remaining: 0 },
      { stock_full: true },
      { claimable: false },
      { day: '' },
    ]) {
      rendered.update(panel({ ...props, gift: { ...ready, ...change } }));
      expect(actions(rendered)[1].props.disabled).toBe(true);
    }
  } finally {
    rendered.unmount();
  }
});

test('跨 UTC 零点立即重置旧展示，空闲时只刷新一次并用新日期投赠', () => {
  const onRefresh = mock();
  const onSend = mock();
  const next = '2027-01-06';
  const props = {
    gift: { ...gift, remaining: 1, claimed: 3, sent: true, recent: [2] },
    onRefresh,
    onSend,
  };
  const rendered = create(panel({ ...props, utcDay: day }));
  try {
    act(() => rendered.update(panel({ ...props, utcDay: next, busy: true })));
    const text = JSON.stringify(rendered.toJSON());
    expect(text).toContain('匣中剩余 0 份');
    expect(text).toContain('今日已领取 0/3');
    expect(text).toContain('今日未投赠');
    expect(text).not.toContain('云岫');
    expect(onRefresh).not.toHaveBeenCalled();
    act(() => rendered.update(panel({ ...props, utcDay: next })));
    expect(actions(rendered)[0].props.disabled).toBe(true);
    act(() => rendered.update(panel({ ...props, utcDay: next, busy: true })));
    act(() => rendered.update(panel({ ...props, utcDay: next })));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() =>
      rendered.update(
        panel({ ...props, utcDay: next, gift: { ...gift, day: next } }),
      ),
    );
    const send = actions(rendered)[0];
    expect(send.props.disabled).toBe(false);
    send.props.onClick();
    expect(onSend).toHaveBeenCalledWith({ expected_day: next });
  } finally {
    rendered.unmount();
  }
});
