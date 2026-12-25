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

import React, { useState } from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, beforeEach, expect, mock, test } from 'bun:test';

const confirm = mock();
const post = mock();
const showError = mock();

mock.module('../../helpers', () => ({
  API: { get: async () => ({ data: { success: true } }), post },
  getUserIdFromLocalStorage: () => 1,
  showError,
  showSuccess: mock(),
}));
mock.module('@douyinfe/semi-ui', () => ({
  Button: 'button',
  Input: 'input',
  Banner: ({ description }) => description,
  Modal: Object.assign(
    ({ children, footer }) => (
      <>
        {children}
        {footer}
      </>
    ),
    { confirm },
  ),
  Checkbox: 'checkbox',
  Select: 'select',
  Table: 'table',
  Tag: 'tag',
  Typography: { Text: 'span', Title: 'h3' },
}));
mock.module('react-router-dom', () => ({ useNavigate: () => mock() }));
mock.module('../Games/common/usePlayTurnstile', () => ({
  PlayTurnstile: () => null,
  usePlayTurnstile: () => ({ ready: true }),
}));
for (const path of [
  '../../components/common/ui/LazyVChart',
  './FuturesPositions',
  './LedgerCard',
  './PnlCalendar',
  './SpotMarginCard',
  './SymbolIdentity',
  './TraderRankCard',
]) {
  mock.module(path, () => ({ default: () => null }));
}

let AssetsView;
beforeAll(async () => {
  AssetsView = (await import('./AssetsView')).default;
});
const perUnit = 500000;
const t = (key, values) => key.replace(/{{(\w+)}}/g, (_, name) => values[name]);
let view;

function Assets({ initial }) {
  const [self, setSelf] = useState(initial);
  return (
    <AssetsView self={self} perUnit={perUnit} onSelfChanged={setSelf} t={t} />
  );
}

async function renderAssets({
  mode = 'first',
  cash = 115,
  limit = 15,
  enabled = true,
} = {}) {
  const initial = {
    enabled: true,
    account: {
      cash: cash * perUnit,
      bonus_principal: 100 * perUnit,
      bonus_mode: mode,
      quota_principal: mode === 'match' ? 10 * perUnit : 0,
    },
    bonus: { enabled, first_amount_usd: 100, pool_daily_usd: 1000 },
    withdrawable: { quota: limit * perUnit, profit_out_cap: limit * perUnit },
    wallet: { quota: 20 * perUnit },
  };
  post.mockResolvedValue({
    data: {
      success: true,
      data: { ...initial, account: { cash: 0, bonus_principal: 0 } },
    },
  });
  await act(async () => {
    view = create(<Assets initial={initial} />);
  });
}

function button(label) {
  return view.root
    .findAllByType('button')
    .filter((node) => node.props.children === label)
    .at(-1);
}

function enterAmount(direction, amount) {
  act(() => button(direction).props.onClick());
  act(() => view.root.findByType('input').props.onChange(amount));
  expect(button(direction).props.disabled).toBe(false);
}

beforeEach(() => {
  confirm.mockClear();
  post.mockClear();
  showError.mockClear();
});
afterEach(() => act(() => view?.unmount()));

for (const limit of [15, 5]) {
  test(`首领提盈 5 USDT，日额度剩余 ${limit} 时都须确认放弃 10 USDT`, async () => {
    await renderAssets({ limit });
    enterAmount('转出', '5');
    act(() => button('转出').props.onClick());
    expect(confirm).toHaveBeenCalledTimes(1);
    const dialog = confirm.mock.calls[0][0];
    expect(dialog.content).toBe(
      '本次到账 5 USDT，回收体验金本金 100 USDT，放弃未提走的盈利 10 USDT。',
    );
    dialog.onCancel?.();
    expect(post).not.toHaveBeenCalled();
    act(() => button('转出').props.onClick());
    await act(async () => confirm.mock.calls[1][0].onOk());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0].slice(0, 2)).toEqual([
      '/api/trade/transfer',
      { direction: 'out', amount: '5', wallet: 'quota' },
    ]);
  });
}

test('首领提盈按记账单位向下取整，保留最小单位的放弃提示', async () => {
  await renderAssets();
  enterAmount('转出', '14.999999');
  act(() => button('转出').props.onClick());
  expect(confirm.mock.calls[0][0].content).toContain(
    '放弃未提走的盈利 0.000002 USDT',
  );
  expect(post).not.toHaveBeenCalled();
});

for (const [mode, amount] of [
  ['first', '15'],
  ['match', '5'],
]) {
  test(`${mode} 转出 ${amount} USDT 无需确认放弃盈利`, async () => {
    await renderAssets({ mode });
    enterAmount('转出', amount);
    await act(async () => button('转出').props.onClick());
    expect(confirm).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });
}

test('活动关闭后可放弃存量体验金，成功刷新后可转入', async () => {
  await renderAssets({ cash: 100, limit: 0, enabled: false });
  expect(view.root.findByType('tag').children).toEqual([
    '当前持有新手体验金 100.00 USDT',
  ]);
  expect(button('领取 100 USDT 体验金')).toBeUndefined();
  expect(
    view.root
      .findAllByType('h3')
      .some((node) => node.props.children === '模拟盘体验金活动'),
  ).toBe(false);
  act(() => button('放弃体验金').props.onClick());
  await act(async () => confirm.mock.calls[0][0].onOk());
  expect(post.mock.calls[0][0]).toBe('/api/trade/bonus/forfeit');
  expect(button('放弃体验金')).toBeUndefined();
  enterAmount('转入', '5');
  await act(async () => button('转入').props.onClick());
  expect(post.mock.calls[1][1].direction).toBe('in');
});

test('活动关闭后仍标明存量榜单体验金的来源', async () => {
  await renderAssets({ mode: 'ranking', enabled: false });
  expect(view.root.findByType('tag').children).toEqual([
    '当前持有榜单体验金 100.00 USDT',
  ]);
  expect(button('放弃体验金')).toBeDefined();
});

test('放弃被持仓限制拒绝时保留本金与入口', async () => {
  await renderAssets({ cash: 100, limit: 0, enabled: false });
  post.mockResolvedValueOnce({ data: { success: false, message: '请先平仓' } });
  act(() => button('放弃体验金').props.onClick());
  await act(async () => confirm.mock.calls[0][0].onOk());
  expect(showError).toHaveBeenCalledWith('请先平仓');
  expect(button('放弃体验金')).toBeDefined();
  expect(view.root.findByType('tag').children).toEqual([
    '当前持有新手体验金 100.00 USDT',
  ]);
});
