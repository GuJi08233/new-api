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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import * as logHelpers from '../../../helpers/log';

const i18n = i18next.createInstance();
const isAdmin = mock();
const get = mock();
const copyText = mock(async () => {});

mock.module('../../../helpers', () => ({
  ...logHelpers,
  API: { get },
  isAdmin,
  getTodayStartTimestamp: () => 0,
  timestamp2string: () => '2026-01-01',
  renderModelPrice: () => null,
  renderGroup: mock(),
  renderQuota: mock(),
  renderNumber: mock(),
  stringToColor: mock(),
  renderModelPriceSimple: mock(),
  renderTieredModelPriceSimple: mock(),
  showError: mock(),
  showSuccess: mock(),
  copy: mock(),
  renderClaudeLogContent: mock(),
  renderLogContent: mock(),
  renderAudioModelPrice: mock(),
  renderClaudeModelPrice: mock(),
  renderTieredModelPrice: mock(),
  renderTaskBillingProcess: mock(),
  renderModelTag: (name, { onClick }) => (
    <button onClick={onClick}>{name}</button>
  ),
}));
mock.module('../../../hooks/common/useTableCompactMode', () => ({
  useTableCompactMode: () => [false],
}));
mock.module('../../../constants', () => ({ ITEMS_PER_PAGE: 10 }));
mock.module('@douyinfe/semi-ui', () => ({
  Modal: {},
  Avatar: 'div',
  Tag: 'div',
  Tooltip: 'div',
  Space: 'section',
  Typography: { Text: 'strong' },
  Popover: ({ content, children }) => (
    <>
      <header>{children}</header>
      <aside>{content}</aside>
    </>
  ),
}));
mock.module('../../common/ui/IpTag', () => ({ default: () => null }));
mock.module('./components/ParamOverrideEntry', () => ({ default: () => null }));
mock.module('./components/RequestPluginLogSection', () => ({
  default: () => null,
  RequestPluginAdminTrace: () => null,
}));

let getLogsColumns;
let useLogsData;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: {} });
  ({ getLogsColumns } = await import('./UsageLogsColumnDefs'));
  ({ useLogsData } =
    await import('../../../hooks/usage-logs/useUsageLogsData'));
});

const storage = globalThis.localStorage;
let tree;
afterEach(() => {
  act(() => tree?.unmount());
  if (storage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = storage;
  copyText.mockClear();
});

async function renderLog(record, admin = true) {
  const row = { id: 1, model_name: 'A', ...record };
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  isAdmin.mockReturnValue(admin);
  get.mockResolvedValue({
    data: {
      success: true,
      data: { items: [row], page: 1, page_size: 10, total: 1 },
    },
  });

  let details;
  function Log() {
    const { expandData, COLUMN_KEYS, isAdminUser } = useLogsData();
    details = expandData[row.id];
    const columns = getLogsColumns({
      t: i18n.t,
      COLUMN_KEYS,
      copyText,
      isAdminUser,
    });
    return columns
      .find((column) => column.dataIndex === 'model_name')
      .render(row.model_name, row);
  }

  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Log />
      </I18nextProvider>,
    );
  });
  const root = tree.root;
  const field = (label) =>
    root
      .findAllByType('strong')
      .find((node) => node.children.join('') === label + ':')?.parent;
  const expanded = (label) => details.find(({ key }) => key === label)?.value;
  return { root, field, expanded };
}

const mapped = { is_model_mapped: true, upstream_model_name: 'B' };

test.each([
  [5, mapped],
  [2, {}],
  [5, { admin_info: { response_model_name: '' } }],
  [2, { ...mapped, admin_info: { response_model_name: '  ' } }],
  [5, { admin_info: { response_model_name: null } }],
  [2, { admin_info: { response_model_name: 123 } }],
  [5, 'null'],
])(
  '类型 %i 没有有效响应时，实际模型只显示不可复制的占位符 %j',
  async (type, other) => {
    const { field, expanded } = await renderLog({ type, other });
    const actual = field('实际模型');
    expect(actual.findAllByType('button')).toHaveLength(0);
    expect(actual.children.at(-1)).toBe('-');
    expect(expanded('实际模型')).toBe('-');
    expect(expanded('渠道模型')).toBe(other.upstream_model_name);
    expect(actual.props.onClick).toBeUndefined();
  },
);

test('元数据解析失败时不回退到请求模型', async () => {
  const error = spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { field, expanded } = await renderLog({ type: 2, other: '{' });
    expect(field('实际模型').children.at(-1)).toBe('-');
    expect(expanded('实际模型')).toBe('-');
  } finally {
    error.mockRestore();
  }
});

test('普通用户缺少请求名时只有不可复制的占位符', async () => {
  const { root } = await renderLog({ type: 5, model_name: null }, false);
  expect(root.findByType('div').children).toEqual(['-']);
});

test.each([
  [2, 'C', mapped],
  [2, 'A', mapped],
  [5, 'B', mapped],
  [5, 'A', {}],
])(
  '类型 %i 明确返回 %s 时展示并复制真实响应，包括同名模型',
  async (type, model, mapping) => {
    const other = JSON.stringify({
      ...mapping,
      admin_info: { response_model_name: ' ' + model + ' ' },
    });
    const { root, field, expanded } = await renderLog({ type, other });
    expect(root.findByType('header').findByType('button').children).toEqual([
      'A',
    ]);
    expect(field('渠道模型')?.findByType('button').children[0]).toBe(
      mapping.upstream_model_name,
    );
    const actual = field('实际模型').findByType('button');
    expect(actual.children).toEqual([model]);
    expect(expanded('实际模型')).toBe(model);
    const event = {};
    await actual.props.onClick(event);
    expect(copyText).toHaveBeenCalledWith(event, model);
  },
);

test.each([null, undefined, '  '])(
  '请求名为空 %j 时仍能查看实际响应',
  async (model_name) => {
    const other = {
      is_model_mapped: true,
      upstream_model_name: ' ',
      admin_info: { response_model_name: 'C' },
    };
    const { root, field, expanded } = await renderLog({
      type: 5,
      model_name,
      other,
    });
    expect(root.findByType('header').findAllByType('button')).toHaveLength(0);
    expect(field('请求并计费模型').children.at(-1)).toBe('-');
    expect(expanded('请求并计费模型')).toBe('-');
    expect(field('渠道模型')).toBeUndefined();
    expect(expanded('渠道模型')).toBeUndefined();
    expect(field('实际模型').findByType('button').children).toEqual(['C']);
    expect(expanded('实际模型')).toBe('C');
  },
);

test.each([
  [false, 2],
  [true, 0],
  [true, 6],
])('管理员 %j，类型 %i 无实际模型入口', async (admin, type) => {
  const other = { ...mapped, admin_info: { response_model_name: 'C' } };
  const { field, expanded } = await renderLog({ type, other }, admin);
  expect(field('实际模型')).toBeUndefined();
  expect(expanded('实际模型')).toBeUndefined();
  if (!admin) expect(field('渠道模型')).toBeUndefined();
});
