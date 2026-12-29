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

test('精简礼匣展开顾问不触发操作，沿用原始投赠和领取参数，忙碌时只锁控件', () => {
  const onSend = mock();
  const onClaim = mock();
  const onRefresh = mock();
  const props = {
    gift: { day, remaining: 1, claimable: true },
    res: { stone: 1, herb: 2, ore: 3 },
    onSend,
    onClaim,
    onRefresh,
  };
  const tree = create(panel(props));
  try {
    const toggle = tree.root.findByProps({
      'data-testid': 'gift-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() => toggle.props.onClick());
    const content = () => JSON.stringify(tree.toJSON());
    expect(content()).toContain('预计入库灵石 +20、灵草 +5');
    expect(content()).toContain('最多可捐 12 盟资');
    expect(content()).not.toContain('今日还无人投赠');
    expect(onSend).not.toHaveBeenCalled();
    expect(onClaim).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    const [send, claim] = actions(tree);
    expect(send.props.disabled).toBe(false);
    expect(claim.props.disabled).toBe(false);
    send.props.onClick();
    claim.props.onClick();
    expect(onSend.mock.calls).toEqual([[{ expected_day: day }]]);
    expect(onClaim.mock.calls).toEqual([[{ expected_day: day }]]);
    act(() => tree.update(panel({ ...props, busy: true })));
    expect(
      tree.root
        .findAllByType('button')
        .every((button) => button.props.disabled),
    ).toBe(true);
    expect(content()).toContain('领取额度剩 3/3');
    act(() => tree.update(panel({ ...props, gift: null })));
    expect(tree.toJSON()).toBeNull();
  } finally {
    act(() => tree.unmount());
  }
});

test('摘要缺失或异常时保留礼匣，过期报告只提示刷新，直到新日期快照到达', () => {
  const onRefresh = mock();
  const next = '2027-01-06';
  const props = {
    gift: { ...gift, recent: { length: 1 } },
    utcDay: day,
    onRefresh,
  };
  const tree = create(panel(props));
  try {
    const toggle = tree.root.findByProps({
      'data-testid': 'gift-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const content = () => JSON.stringify(tree.toJSON());
    expect(content()).toContain('免费投赠剩 1 次');
    act(() => tree.update(panel({ ...props, utcDay: next })));
    expect(content()).toContain('礼匣日期已变化');
    expect(content()).not.toContain('免费投赠剩');
    expect(content()).not.toContain('灵石 +20');
    expect(content()).not.toContain('今日还无人投赠');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() =>
      tree.update(
        panel({
          ...props,
          utcDay: next,
          gift: {
            day: next,
            recent: [1, null, 1, -1],
            remaining: 1,
            claimable: false,
          },
        }),
      ),
    );
    expect(content()).toContain('免费投赠剩 0 次');
    expect(content()).toContain('只能领同门的礼');
    expect(actions(tree).every((button) => button.props.disabled)).toBe(true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree.unmount());
  }
});

test('原礼匣与顾问共同拒绝残缺资格、贡献溢出和双满仓', () => {
  const tree = create(panel({ gift: { day } }));
  try {
    const toggle = tree.root.findByProps({
      'data-testid': 'gift-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const content = () => JSON.stringify(tree.toJSON());
    const unavailable = () => {
      expect(actions(tree).every((button) => button.props.disabled)).toBe(true);
      expect(content()).toContain('暂无可靠的礼匣记录');
    };
    unavailable();
    const broken = {
      get day() {
        throw Error('bad day');
      },
    };
    act(() => tree.update(panel({ gift: broken })));
    unavailable();
    const max = '9223372036854775807';
    const ready = { day, remaining: 1, claimable: true, recent: [2] };
    act(() =>
      tree.update(
        panel({
          gift: ready,
          res: { stone: max, herb: max },
          memberContribution: Number.MAX_SAFE_INTEGER - 1,
        }),
      ),
    );
    expect(actions(tree).every((button) => button.props.disabled)).toBe(true);
    expect(content()).toContain('灵石和灵草都已满');
    expect(content()).toContain('盟贡额度不足');
    act(() =>
      tree.update(
        panel({
          gift: ready,
          res: {
            get stone() {
              throw Error('bad stock');
            },
          },
          names: {
            get 2() {
              throw Error('bad name');
            },
          },
          memberContribution: Number.MAX_SAFE_INTEGER - 2,
        }),
      ),
    );
    expect(actions(tree)[0].props.disabled).toBe(false);
    expect(content()).toContain('一位同门投赠了一份灵礼');
    expect(content()).not.toContain('预计入库');
  } finally {
    act(() => tree.unmount());
  }
});

test('只有日期的礼匣禁止投赠，跨 UTC 日仍能自动取回完整礼匣', () => {
  const onRefresh = mock();
  const props = { gift: { day }, onRefresh };
  const tree = create(panel({ ...props, utcDay: day }));
  try {
    expect(actions(tree)[0].props.disabled).toBe(true);
    act(() => tree.update(panel({ ...props, utcDay: '2027-01-06' })));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree.unmount());
  }
});
