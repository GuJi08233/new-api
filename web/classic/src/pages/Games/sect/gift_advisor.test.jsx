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
import { beforeAll, expect, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';
import GiftAdvisorPanel from './GiftAdvisorPanel';
import { deriveGiftAdvisor } from './gift_advisor';

const i18n = createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

const day = '2027-01-05';
const gift = {
  day,
  sent: false,
  sendable: true,
  claimed: 1,
  claim_limit: 3,
  remaining: 2,
  claimable: true,
  stock_full: false,
  recent: [3, 2],
  contribution: 2,
  reward: { stone: 20, herb: 5 },
};
const view = {
  gift,
  utcDay: day,
  day: '2027-01-04',
  self: 1,
  alliance: { id: 7, funds: 100 },
  member: { user_id: 1, contribution: 12 },
  sect: { res: { stone: 8, herb: 4, ore: 3, rep: 100 } },
};

test('礼匣按 UTC 日结算，共享礼优先于免费赠礼和互助，最后才用库存捐献', () => {
  const snapshot = {
    ...view,
    members: [1, 2, 3, 4].map((user_id) => ({ user_id })),
    assisted_ids: [3],
    assist_used: 1,
    assist_limit: 3,
    donation: { stone: 4, herb: 1, ore: 2 },
  };
  const original = structuredClone(snapshot);
  const report = deriveGiftAdvisor(snapshot);
  expect(report).toMatchObject({
    status: 'ready',
    sent: false,
    sendLeft: 1,
    canSend: true,
    contribution: 2,
    claimed: 1,
    claimLeft: 2,
    remaining: 2,
    canClaim: true,
    gain: { stone: 20, herb: 5 },
    potential: { stone: 40, herb: 10 },
    assist: { left: 2, times: 2, stone: 80, rep: 10, contribution: 20 },
    donation: { maximum: 21, funds: 11, enough: true },
    actions: ['claim', 'send', 'assist', 'donate'],
  });
  expect(deriveGiftAdvisor(snapshot)).toEqual(report);
  expect(snapshot).toEqual(original);
});

test('精简礼匣缺省预览沿用免费一次、盟贡 2 和三份领取额度，服务端预览优先', () => {
  const compact = { day, remaining: 1, claimable: true };
  expect(deriveGiftAdvisor(compact)).toMatchObject({
    sendLeft: 1,
    claimLeft: 3,
    canClaim: true,
    contribution: 2,
    reward: { stone: 20, herb: 5 },
    gain: null,
    potential: null,
    donation: null,
    actions: ['claim', 'send'],
  });
  expect(
    deriveGiftAdvisor({
      gift: {
        ...compact,
        reward: { stone: 18, herb: 4 },
        contribution: 1,
        claim_limit: 2,
      },
      res: {},
    }),
  ).toMatchObject({
    gain: { stone: 18, herb: 4 },
    contribution: 1,
    claimLeft: 2,
    potential: { stone: 36, herb: 8 },
    donation: { maximum: 0 },
  });
  expect(deriveGiftAdvisor({ day, remaining: 0 })).toMatchObject({
    actions: ['send'],
    advice: ['send', 'empty'],
  });
});

test('摘要不代表待领队列，不能领取自己的礼，也不因曾经投赠而排除其他人的礼', () => {
  const mine = { ...gift, remaining: 1, recent: [1, 3], claimable: false };
  expect(deriveGiftAdvisor({ ...view, gift: mine })).toMatchObject({
    sent: true,
    sendLeft: 0,
    claimLeft: 2,
    canClaim: false,
    gain: null,
    actions: [],
    advice: ['wait'],
  });
  // My gift may already have been taken. Only the server can see pending.
  expect(
    deriveGiftAdvisor({ ...view, gift: { ...mine, claimable: true } }),
  ).toMatchObject({
    actions: ['claim'],
    gain: { stone: 20, herb: 5 },
  });
  expect(
    deriveGiftAdvisor({ ...view, gift: { ...gift, sent: true, recent: null } }),
  ).toMatchObject({
    sendLeft: 0,
    actions: ['claim'],
  });
  expect(
    deriveGiftAdvisor({
      ...view,
      gift: { ...gift, recent: [2], claimable: undefined },
    }),
  ).toMatchObject({
    canClaim: false,
    actions: ['send'],
    advice: ['send', 'wait'],
  });
});

test('区分礼匣满、仓库满、领取用尽和暂时不能投赠，已用额度跨盟保留', () => {
  for (const [change, actions, note] of [
    [{ remaining: 2048, sendable: false }, ['claim'], 'full'],
    [{ sendable: false }, ['claim'], 'refresh'],
    [{ stock_full: true }, ['send'], 'stockFull'],
    [{ claimed: 3 }, ['send'], 'claimed'],
    [{ remaining: 0 }, ['send'], 'empty'],
    [{ claimed: 3, sent: true }, [], 'done'],
  ]) {
    const report = deriveGiftAdvisor({ ...view, gift: { ...gift, ...change } });
    expect(report.actions).toEqual(actions);
    expect(report.advice).toContain(note);
    if (!actions.includes('claim')) expect(report.gain).toBeNull();
  }
});

test('灵石与灵草独立截断，部分入库仍耗一次，两个仓位都满时留在匣中', () => {
  const max = '9223372036854775807';
  const res = { stone: max, herb: '9223372036854775805' };
  expect(deriveGiftAdvisor({ ...view, res })).toMatchObject({
    canClaim: true,
    gain: { stone: 0, herb: 2 },
    potential: { stone: 0, herb: 2 },
    advice: ['partial', 'claim', 'send'],
  });
  expect(
    deriveGiftAdvisor({ ...view, res: { stone: max, herb: max } }),
  ).toMatchObject({
    stockFull: true,
    gain: null,
    actions: ['send'],
  });
  // A rounded JSON number could represent either of the previous cases.
  expect(
    deriveGiftAdvisor({ ...view, res: { stone: Number(max) } }),
  ).toMatchObject({
    canClaim: true,
    gain: null,
    potential: null,
    donation: null,
  });
});

test('捐献按每种资源逐项核价，灵礼和相助预期回报不能预支，声望不能捐', () => {
  for (const [donation, error] of [
    [{ stone: 9 }, 'short'],
    [{ herb: 5 }, 'short'],
    [{ ore: 4 }, 'short'],
    [{ rep: 1 }, 'invalid'],
    [{ stone: -1 }, 'invalid'],
    [{ herb: 0.5 }, 'invalid'],
    [{ ore: Number.MAX_SAFE_INTEGER }, 'limit'],
  ]) {
    const report = deriveGiftAdvisor({ ...view, donation });
    expect(report.donation.error).toBe(error);
    expect(report.actions).not.toContain('donate');
  }
  expect(
    deriveGiftAdvisor({ ...view, donation: { stone: 8, herb: 4, ore: 3 } }),
  ).toMatchObject({
    donation: { maximum: 21, enough: true, funds: 21 },
    actions: ['claim', 'send', 'donate'],
  });
});

test('互助按不同同门和剩余次数取小值，游戏日过期不影响 UTC 灵礼', () => {
  const snapshot = {
    ...view,
    assist_used: 1,
    assisted_ids: [2],
    members: [1, 2, 3, 3, null],
    rules: { assist_reward: { stone: 81, rep: 11 } },
  };
  expect(deriveGiftAdvisor(snapshot).assist).toMatchObject({
    left: 2,
    times: 1,
    stone: 81,
    rep: 11,
  });
  expect(
    deriveGiftAdvisor({
      ...snapshot,
      assist_used: undefined,
      assisted_ids: [2, 3],
    }).assist,
  ).toMatchObject({ left: 1, times: 0 });
  for (const change of [
    { members: null },
    { assist_used: 3 },
    { assisted_ids: [2, 3] },
    { members: [1, 2], assisted_ids: undefined },
    { assistExpired: true },
  ]) {
    expect(deriveGiftAdvisor({ ...snapshot, ...change }).actions).toEqual([
      'claim',
      'send',
    ]);
  }
});

test('盟资与贡献均须低于 2^53，临界余额优先保留高回报的免费相助', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const plan = {
    ...view,
    members: [1, 2],
    assist_used: 0,
    donation: { stone: 1 },
  };
  for (const [room, actions, maximum] of [
    [23, ['claim', 'send', 'assist', 'donate'], 1],
    [22, ['claim', 'send', 'assist'], 0],
    [20, ['claim', 'assist'], 0],
    [2, ['claim', 'send'], 0],
    [1, ['claim', 'donate'], 1],
    [0, ['claim'], 0],
  ]) {
    expect(
      deriveGiftAdvisor({ ...plan, memberContribution: max - room }),
    ).toMatchObject({
      actions,
      donation: { maximum },
    });
  }
  expect(deriveGiftAdvisor({ ...plan, allianceFunds: max })).toMatchObject({
    actions: ['claim', 'send'],
    donation: { maximum: 0, error: 'limit' },
  });
  for (const [res, maximum] of [
    [{ ore: 2 }, 3],
    [{ ore: 2, stone: 1 }, 4],
    [{ ore: 2, herb: 2 }, 5],
  ]) {
    const report = deriveGiftAdvisor({ ...view, res, allianceFunds: max - 5 });
    expect(report.donation.maximum).toBe(maximum);
  }
});

test('空、未入盟、无效日期和跨日快照不沿用旧额度和回报', () => {
  for (const [snapshot, status] of [
    [undefined, 'unavailable'],
    [null, 'unavailable'],
    [{}, 'unavailable'],
    [{ day }, 'unavailable'],
    [{ gift: null }, 'unavailable'],
    [{ ...view, alliance: null }, 'join'],
    [{ list: [], caps: [] }, 'join'],
    [{ ...view, alliance: { id: 0 } }, 'join'],
    [{ ...view, utcDay: '2027-01-06' }, 'stale'],
    [{ ...view, utcDay: '2027-01-04' }, 'stale'],
    [{ ...gift, day: '2027-02-29' }, 'unavailable'],
    [{ ...gift, remaining: 2049 }, 'unavailable'],
    [{ ...gift, claimable: 'true' }, 'unavailable'],
  ]) {
    expect(deriveGiftAdvisor(snapshot)).toEqual({
      status,
      advice: [status],
      actions: [],
    });
  }
});

test('不强制转换恶意字段，所有派生数值都是非负安全整数且不含负零', () => {
  const hostile = {
    [Symbol.toPrimitive]() {
      throw Error('unexpected coercion');
    },
  };
  for (const bad of [
    -1,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    true,
    '3',
    Symbol('gift'),
    hostile,
    Number.MAX_VALUE,
  ]) {
    for (const field of ['day', 'claimed', 'remaining', 'claim_limit']) {
      expect(deriveGiftAdvisor({ ...gift, [field]: bad }).actions).toEqual([]);
    }
    const report = deriveGiftAdvisor({
      ...view,
      gift: {
        ...gift,
        recent: [bad, 2, 2],
        reward: { stone: bad, herb: -0 },
        contribution: bad,
      },
      res: { stone: bad, herb: -0 },
      assist_used: 0,
      assist_limit: -0,
      members: [bad],
      donation: { ore: bad },
    });
    expect(report.actions).not.toContain('donate');
    const invalid = [];
    JSON.stringify(report, (key, value) => {
      if (
        typeof value === 'number' &&
        (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0))
      )
        invalid.push(key);
      return value;
    });
    expect(invalid).toEqual([]);
  }
});

test('折叠控件关联独立区域，报告跟随新快照，过期立即隐藏收益', () => {
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <GiftAdvisorPanel snapshot={snapshot} />
    </I18nextProvider>
  );
  const tree = create(page(view));
  try {
    const toggle = tree.root.findByProps({
      'data-testid': 'gift-advisor-toggle',
    });
    const region = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(region.props.hidden).toBe(true);
    expect(region.children).toHaveLength(0);
    act(() => toggle.props.onClick());
    expect(region.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const content = () => JSON.stringify(tree.toJSON());
    expect(content()).toContain('领取额度剩 2/3');
    expect(content()).toContain('预计入库灵石 +20、灵草 +5');
    expect(content()).toContain('最多可捐 21 盟资');
    act(() => tree.update(page({ ...view, donation: { ore: 4 } })));
    expect(content()).toContain('库存不足');
    act(() => tree.update(page({ ...view, utcDay: '2027-01-06' })));
    expect(content()).toContain('礼匣日期已变化');
    expect(content()).not.toMatch(/预计入库|领取额度剩|最多可捐/);
    act(() => tree.update(page({ list: [] })));
    expect(content()).toContain('加入仙盟');
    expect(content()).not.toMatch(
      /NaN|Infinity|\{\{|games\.wendao\.giftAdvisor/,
    );
    act(() => toggle.props.onClick());
    expect(region.children).toHaveLength(0);
  } finally {
    act(() => tree.unmount());
  }
});

test('异常读取不会中断报告，缺失资格与明确未入盟不能推断可投赠', () => {
  const fail = () => {
    throw new Error('unreadable');
  };
  const broken = (key) => Object.defineProperty({}, key, { get: fail });
  for (const snapshot of [
    broken('gift'),
    { ...view, gift: broken('day') },
    {
      ...view,
      gift: { ...gift, recent: Object.defineProperty([], 0, { get: fail }) },
    },
    { ...view, gift: { ...gift, reward: broken('stone') } },
    { ...view, member: broken('contribution') },
    { ...view, donation: broken('herb') },
    { ...view, res: broken('ore') },
    { ...view, self: -1 },
    { day, remaining: undefined },
    { day, sent: null },
  ]) {
    expect(deriveGiftAdvisor(snapshot)).toMatchObject({
      status: 'unavailable',
      actions: [],
    });
  }
  expect(deriveGiftAdvisor({ ...view, notInAlliance: true }).status).toBe(
    'join',
  );
  expect(
    deriveGiftAdvisor({
      ...view,
      assist_used: 0,
      members: [broken('user_id')],
    }),
  ).toMatchObject({ assist: null, actions: ['claim', 'send'] });
  const recent = Object.defineProperty([2], 8, { get: fail });
  const members = Object.defineProperty([2], 30, { get: fail });
  expect(
    deriveGiftAdvisor({
      ...view,
      gift: { ...gift, recent },
      members,
      assist_used: 0,
    }).actions,
  ).toEqual(['claim', 'send', 'assist']);
});

test('完整快照按游戏日停用旧互助，UTC 日期只影响礼匣', () => {
  const input = { ...view, members: [1, 2], assist_used: 0 };
  for (const gameDay of [day, '2027-01-03']) {
    const report = deriveGiftAdvisor({
      ...input,
      sect: { ...view.sect, daily: { day: gameDay } },
    });
    expect(report.actions).toEqual(['claim', 'send']);
    expect(report.assist).toBeNull();
  }
  expect(
    deriveGiftAdvisor({
      ...input,
      sect: { ...view.sect, daily: { day: view.day } },
    }).actions,
  ).toEqual(['claim', 'send', 'assist']);
});

test('互助不挤占领取后的仓位，也不会承诺超出整数容量的灵石或声望', () => {
  const max = BigInt('9223372036854775807');
  const plan = { ...view, members: [1, 2, 3, 4], assist_used: 0 };
  for (const [res, times] of [
    [{ stone: String(max - BigInt(180)) }, 2],
    [{ stone: String(max - BigInt(179)) }, 1],
    [{ rep: String(max - BigInt(10)) }, 1],
    [{ rep: String(max - BigInt(9)) }, 0],
    [{ stone: Number(max) }, 0],
    [{ stone: String(max), herb: String(max) }, 0],
  ]) {
    const report = deriveGiftAdvisor({ ...plan, res });
    expect(report.assist).toMatchObject({ left: 3, times });
    expect(report.actions.includes('assist')).toBe(times > 0);
  }
});

test('超大库存仍按精确整数报价，损坏的余额不能伪造可捐上限', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const res = { ore: '9223372036854775807', stone: '9007199254740993' };
  expect(
    deriveGiftAdvisor({ ...view, res, donation: { stone: max - 102 } })
      .donation,
  ).toMatchObject({ maximum: max - 100, funds: max - 102, enough: true });
  for (const change of [
    { memberContribution: NaN },
    { allianceFunds: Infinity },
  ]) {
    const report = deriveGiftAdvisor({
      ...view,
      ...change,
      donation: { stone: 1 },
    });
    expect(report.donation).toBeNull();
    expect(report.actions).not.toContain('donate');
  }
});
