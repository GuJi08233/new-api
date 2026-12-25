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

import { readFileSync } from 'node:fs';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';

mock.module('@douyinfe/semi-ui', () => ({
  Badge: 'span',
  Banner: 'aside',
  Button: 'button',
  Card: 'section',
  Divider: 'hr',
  Modal: 'dialog',
  Select: 'select',
  Skeleton: {},
  Space: 'div',
  Tag: 'span',
  Tooltip: 'div',
  Typography: { Text: 'span', Title: 'h5' },
}));
mock.module('lucide-react', () => ({
  CalendarClock: 'i',
  Crown: 'i',
  RefreshCw: 'i',
  Sparkles: 'i',
}));
mock.module('../../helpers', () => ({
  API: {},
  showError: mock(),
  showSuccess: mock(),
  showInfo: mock(),
  openExternal: mock(),
  renderQuota: String,
}));
mock.module('../../helpers/render', () => ({
  getCurrencyConfig: () => ({ symbol: '$', rate: 1 }),
  renderQuota: String,
}));
mock.module('../../helpers/ethereumWallet', () => ({
  describeEthereumError: mock(),
  executeEthereumOrderWithAutoWallet: mock(),
}));
mock.module('./SubscriptionList', () => ({ default: () => null }));
mock.module('./modals/WalletConnectQrModal', () => ({ default: () => null }));
mock.module('../common/ui/SubscriptionQuotaDetails', () => ({
  default: () => null,
}));

let SubscriptionPlansCard;
let renderer;
beforeAll(async () => {
  SubscriptionPlansCard = (await import('./SubscriptionPlansCard')).default;
});
afterEach(() => act(() => renderer?.unmount()));

function renderPlan(plan, t, subscription) {
  act(() => {
    renderer = create(
      <SubscriptionPlansCard
        t={t}
        plans={[{ plan }]}
        allSubscriptions={[
          { subscription: { plan_id: plan.id, ...subscription } },
        ]}
      />,
    );
  });
  return renderer.root;
}

function button(root, label) {
  return root
    .findAllByType('button')
    .find((node) => node.children.includes(label));
}

test.each([
  ['never', 'expired', 1, 0, '已达上限', true],
  ['never', 'active', 4102444800, 0, '续期', false],
  ['active', 'inactive', 4102444800, 7, '已持有', true],
])(
  '%s 下的 %s 订阅显示正确的购买操作',
  (period, status, end_time, total, label, disabled) => {
    const plan = {
      id: 1,
      max_purchase_per_user: 1,
      max_purchase_total: total,
      max_purchase_reset_period: period,
    };
    const root = renderPlan(plan, (key) => key, { status, end_time });
    expect(button(root, label).props.disabled).toBe(disabled);
  },
);

test.each([
  ['zh-CN', '请求'],
  ['zh-TW', '請求'],
  ['en', 'usage'],
  ['fr', 'requêtes'],
  ['ru', 'запросы'],
  ['ja', 'リクエスト'],
  ['vi', 'yêu cầu'],
])(
  '%s 到期后可重新购买，卡片与确认页显示本语言的限购和用量扣费说明',
  (locale, usageTerm) => {
    const file = new URL(`../../i18n/locales/${locale}.json`, import.meta.url);
    const { translation } = JSON.parse(readFileSync(file, 'utf8'));
    for (const key of ['全局限购', '已禁用余额扣费', '名额刷新']) {
      expect(Object.hasOwn(translation, key)).toBe(true);
      expect(translation[key].trim()).not.toBe('');
      expect(translation[key]).not.toContain('{{');
    }
    expect(translation['已禁用余额扣费']).toContain(usageTerm);
    const t = (key) => translation[key] ?? key;
    const plan = {
      id: 1,
      max_purchase_per_user: 1,
      max_purchase_total: 7,
      purchase_count: 4,
      max_purchase_reset_period: 'active',
      disable_balance_deduction: true,
      allow_balance_pay: true,
      allowed_payment_methods: 'balance',
    };
    const root = renderPlan(plan, t, { status: 'active', end_time: 1 });
    const card = root
      .findAllByType('span')
      .map((node) => node.children.join(''));
    expect(card).toContain(`${t('全局限购')}: 4/7`);
    expect(card).toContain(t('已禁用余额扣费'));
    expect(card).toContain(`${t('名额刷新')}: ${t('到期释放名额')}`);
    const buy = button(root, t('立即订阅'));
    expect(buy.props.disabled).toBe(false);
    act(() => buy.props.onClick());

    const dialog = root.findByType('dialog');
    const labels = dialog
      .findAllByType('span')
      .map((node) => node.children.join(''));
    expect(labels).toContain('0/1');
    expect(labels).toContain('4/7');
    expect(labels).toContain(`${t('全局限购')}：`);
    expect(labels).toContain(t('已禁用余额扣费'));
    expect(dialog.findByType('select').props.value).toBe('balance');
    expect(button(dialog, t('支付')).props.disabled).toBe(false);
  },
);
