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
import { resolveSync } from 'bun';
import { act, create } from 'react-test-renderer';
import { afterAll, afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import * as logHelpers from '../../../helpers/log';

const i18n = i18next.createInstance();
beforeAll(() => i18n.init({ lng: 'zh-CN', resources: {}, fallbackLng: false }));

// Bun caches the named exports of partial mocks installed by other suites.
function clearSharedMocks() {
  delete require.cache[resolveSync('@douyinfe/semi-ui', __dirname)];
  delete require.cache[require.resolve('../../../helpers')];
}
clearSharedMocks();
afterAll(clearSharedMocks);

const get = mock();
mock.module('@douyinfe/semi-ui', () => ({
  Tooltip: 'tooltip',
  Typography: {},
  Avatar: 'div',
  Space: 'div',
  Tag: 'span',
  Modal: {},
  Button: 'button',
  Spin: 'div',
  Popover: 'div',
}));
mock.module('../../../constants', () => ({ ITEMS_PER_PAGE: 10 }));
mock.module('../../../hooks/common/useTableCompactMode', () => ({
  useTableCompactMode: () => [false],
}));
mock.module('../../../helpers', () => ({
  ...logHelpers,
  API: { get },
  getTodayStartTimestamp: () => 0,
  timestamp2string: () => '2026-01-01',
  isAdmin: () => false,
  copy: mock(),
  showError: mock(),
  showSuccess: mock(),
  renderGroup: mock(),
  renderQuota: mock(),
  renderNumber: mock(),
  stringToColor: mock(),
  renderModelTag: mock(),
  renderModelPriceSimple: mock(),
  renderTieredModelPriceSimple: mock(),
  renderAudioModelPrice: mock(),
  renderTieredModelPrice: mock(),
  renderTaskBillingProcess: mock(),
  renderLogContent: () => null,
  renderModelPrice: () => null,
  renderClaudeLogContent: () => null,
  renderClaudeModelPrice: () => null,
}));

const {
  getLogsColumns,
  getPromptCacheSummary,
  formatCacheHitRate,
} = require('./UsageLogsColumnDefs');
const { useLogsData } = require('../../../hooks/usage-logs/useUsageLogsData');

const partialWrite = {
  usage_semantic: 'anthropic',
  cache_tokens: 100,
  cache_creation_tokens: 50,
  cache_creation_tokens_5m: 10,
  cache_creation_tokens_1h: 20,
};

test('Claude 的部分分档不能覆盖写入总数，也不能重复计入显式总输入', () => {
  for (const other of [
    partialWrite,
    { ...partialWrite, cache_write_tokens: 50, input_tokens_total: 1150 },
  ]) {
    const summary = getPromptCacheSummary(other, 1000);
    expect(summary.cacheWriteTokens).toBe(50);
    expect(summary.totalInputTokens).toBe(1150);
    expect(formatCacheHitRate(summary.cacheHitRate)).toBe('8.7%');
  }
});

test('归一化写入量优先于旧字段', () => {
  const summary = getPromptCacheSummary(
    { ...partialWrite, cache_write_tokens: 60 },
    1000,
  );
  expect(summary.cacheWriteTokens).toBe(60);
  expect(summary.totalInputTokens).toBe(1160);
});

test('Claude 零非缓存输入仍可全部命中', () => {
  expect(
    getPromptCacheSummary({ claude: true, cache_tokens: 80 }, 0).cacheHitRate,
  ).toBe(100);
});

test('OpenAI / Gemini 缺少可信总输入时保留读取量并隐藏命中率', () => {
  for (const prompt of [undefined, 0, 50, Infinity]) {
    const summary = getPromptCacheSummary({ cache_tokens: 80 }, prompt);
    expect(summary.cacheReadTokens).toBe(80);
    expect(summary.cacheHitRate).toBeNull();
  }
  for (const total of [0, 50, Infinity]) {
    expect(
      getPromptCacheSummary(
        { cache_tokens: 80, input_tokens_total: total },
        200,
      ).cacheHitRate,
    ).toBeNull();
  }
});

test('OpenAI 读写前缀可重叠，不能用读写之和抬高总输入', () => {
  const other = { cache_tokens: 2921, cache_creation_tokens: 3616 };
  for (const data of [other, { ...other, input_tokens_total: 3619 }]) {
    const summary = getPromptCacheSummary(data, 3619);
    expect(summary.totalInputTokens).toBe(3619);
    expect(formatCacheHitRate(summary.cacheHitRate)).toBe('80.7%');
  }
});

const originalStorage = globalThis.localStorage;
let renderer;
afterEach(() => {
  act(() => renderer?.unmount());
  globalThis.localStorage = originalStorage;
});

async function renderUsageLog(prompt, other) {
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  const record = {
    id: 1,
    type: 2,
    prompt_tokens: prompt,
    other: JSON.stringify(other),
  };
  get.mockResolvedValueOnce({
    data: {
      success: true,
      data: { items: [record], page: 1, page_size: 10, total: 1 },
    },
  });

  let details;
  function InputCell() {
    const { logs, expandData, COLUMN_KEYS } = useLogsData();
    if (!logs.length) return null;
    details = Object.fromEntries(
      expandData[record.id].map(({ key, value }) => [key, value]),
    );
    const column = getLogsColumns({ t: i18n.t, COLUMN_KEYS }).find(
      (col) => col.key === COLUMN_KEYS.PROMPT,
    );
    return column.render(logs[0].prompt_tokens, logs[0]);
  }

  await act(async () => {
    renderer = create(
      <I18nextProvider i18n={i18n}>
        <InputCell />
      </I18nextProvider>,
    );
  });
  return {
    text: renderer.root
      .findAllByType('span')
      .map((node) => node.children.join(''))
      .join(' '),
    tooltips: renderer.root
      .findAllByType('tooltip')
      .map((node) => node.props.content),
    details,
  };
}

test('输入列、提示框和展开详情展示相同的缓存计数及命中率', async () => {
  const { text, tooltips, details } = await renderUsageLog(1000, partialWrite);
  const rate = `8.7% (100 / ${(1150).toLocaleString()})`;
  expect(text).toContain('缓存读 100 (8.7%) · 写 50');
  expect(tooltips).toEqual([`缓存命中率：${rate}`]);
  expect(details['缓存创建 Tokens']).toBe(50);
  expect(details['缓存命中率']).toBe(rate);
});

test('显式总输入优先于提示量，提示框与详情均显示正确分式', async () => {
  const { text, tooltips, details } = await renderUsageLog(50, {
    cache_tokens: 80,
    input_tokens_total: 200,
  });
  expect(text).toContain('缓存读 80 (40.0%)');
  expect(tooltips).toEqual(['缓存命中率：40.0% (80 / 200)']);
  expect(details['缓存命中率']).toBe('40.0% (80 / 200)');
});

test('总输入为零时只展示读取量', async () => {
  const { text, tooltips, details } = await renderUsageLog(0, {
    cache_tokens: 80,
    input_tokens_total: 0,
  });
  expect(text).toBe('0 缓存读 80');
  expect(tooltips).toEqual([]);
  expect(details['缓存 Tokens']).toBe(80);
  expect(details).not.toHaveProperty('缓存命中率');
});

test('Claude 仅有分档时表格和详情均显示合计写入量，无命中率', async () => {
  const { text, tooltips, details } = await renderUsageLog(0, {
    claude: true,
    cache_creation_tokens_5m: 10,
    cache_creation_tokens_1h: 20,
  });
  expect(text).toBe('0 缓存写 30');
  expect(tooltips).toEqual([]);
  expect(details['缓存创建 Tokens']).toBe(30);
  expect(details).not.toHaveProperty('缓存命中率');
});
