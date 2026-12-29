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
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';

const api = '/api/game/wendao/rankings';
const get = mock();
const i18n = i18next.createInstance();
let RankingsPanel, WendaoContext, rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: 'span',
    Badge: 'span',
    Banner: 'div',
    Button: 'button',
    Card: 'div',
    Checkbox: 'label',
    Collapse: 'div',
    ConfigProvider: 'div',
    Divider: 'hr',
    Dropdown: 'div',
    Empty: 'div',
    Input: 'input',
    InputNumber: 'input',
    Modal: {},
    Pagination: 'div',
    Popover: 'div',
    Progress: 'progress',
    Radio: 'input',
    RadioGroup: 'div',
    Select: 'select',
    Spin: 'div',
    Switch: 'input',
    TabPane: 'div',
    Table: 'table',
    Tabs: 'div',
    Tag: 'span',
    Toast: {},
    Tooltip: 'span',
    Typography: {},
  }));
  mock.module('../../../helpers', () => ({
    API: { get },
    showError: () => {},
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  ({ WendaoContext } = await import('./store'));
  ({ default: RankingsPanel } = await import('./RankingsPanel'));
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
  get.mockReset();
});

const panel = (visible) => (
  <I18nextProvider i18n={i18n}>
    <WendaoContext.Provider value={{ heroState: {} }}>
      <RankingsPanel visible={visible} onClose={() => {}} />
    </WendaoContext.Provider>
  </I18nextProvider>
);
const ok = (data) => ({ data: { success: true, data } });
const urls = () => get.mock.calls.map(([url]) => url);
const switchTab = (key) =>
  act(async () => {
    rendered.root
      .findByProps({ 'data-testid': `rank-tab-${key}` })
      .props.onClick();
  });

test('只加载当前榜，切回已读或在途标签不重复请求，刷新只更新当前榜', async () => {
  let resolveTower;
  const tower = new Promise((resolve) => {
    resolveTower = resolve;
  });
  const me = { user_id: 42, rank: 1 };
  const row = { user_id: 42, name: '本人', rank: 1, best_floor: 15 };
  get
    .mockResolvedValueOnce(ok({ board: 'realm', realm: [], me }))
    .mockReturnValueOnce(tower)
    .mockResolvedValueOnce(ok({ board: 'gear', gear: [], me }))
    .mockResolvedValueOnce(
      ok({ board: 'tower', tower: [{ ...row, best_floor: 19 }], me }),
    );
  await act(async () => {
    rendered = create(panel(false));
  });
  expect(urls()).toEqual([]);
  await act(async () => {
    rendered.update(panel(true));
  });
  expect(urls()).toEqual([api + '?board=realm']);
  await switchTab('tower');
  await switchTab('realm');
  await switchTab('tower');
  await switchTab('gear');
  expect(urls()).toEqual([
    api + '?board=realm',
    api + '?board=tower',
    api + '?board=gear',
  ]);
  await act(async () => {
    resolveTower(ok({ board: 'tower', tower: [row], me }));
  });
  expect(rendered.root.findAllByType('li')).toHaveLength(0);
  await switchTab('tower');
  expect(get).toHaveBeenCalledTimes(3);
  expect(rendered.root.findByType('li').props.className).toContain('is-me');
  const best = () =>
    rendered.root
      .findByProps({ 'data-testid': 'rank-tower-best-42' })
      .children.join('');
  expect(best()).toContain('15');
  await act(async () => {
    await rendered.root.findByProps({ 'aria-label': '刷新' }).props.onClick();
  });
  expect(best()).toContain('19');
  await switchTab('gear');
  expect(get).toHaveBeenCalledTimes(4);
  expect(urls()[3]).toBe(api + '?board=tower');
});

test('旧服务端一次返回全榜时缓存所有标签并保留个人名次', async () => {
  get.mockResolvedValueOnce(
    ok({
      self: 42,
      my_ranks: { tower: 21 },
      realm: [],
      gear: [],
      tower: [],
      rift: [],
      tribulation: [],
      arena: [],
      alliance: [],
    }),
  );
  await act(async () => {
    rendered = create(panel(true));
  });
  await switchTab('gear');
  await switchTab('tower');
  expect(
    rendered.root
      .findByProps({ className: 'wd-rank-me' })
      .findAllByType('span')[0]
      .children.join(''),
  ).toContain('21');
  expect(urls()).toEqual([api + '?board=realm']);
});

test('新请求已返回全榜时，迟到的旧响应不能回退当前榜或其他已更新的榜', async () => {
  let resolveRealm;
  const pendingRealm = new Promise((resolve) => {
    resolveRealm = resolve;
  });
  const snapshot = (name) => {
    const row = { user_id: 42, rank: 1, name };
    return ok({
      self: 42,
      my_ranks: { realm: 1, tower: 1 },
      realm: [row],
      tower: [{ ...row, best_floor: 18 }],
      gear: [],
      rift: [],
      tribulation: [],
      arena: [],
      alliance: [],
    });
  };
  get
    .mockReturnValueOnce(pendingRealm)
    .mockResolvedValueOnce(snapshot('新战绩'));
  await act(async () => {
    rendered = create(panel(true));
  });
  await switchTab('tower');
  await act(async () => {
    resolveRealm(snapshot('旧战绩'));
  });
  const textOf = (node) =>
    typeof node === 'string' ? node : node.children.map(textOf).join('');
  const currentRow = () => textOf(rendered.root.findByType('li'));
  expect(currentRow()).toContain('新战绩');
  await switchTab('realm');
  expect(currentRow()).toContain('新战绩');
  expect(urls()).toEqual([api + '?board=realm', api + '?board=tower']);
});

test('周结算丢弃隐藏标签和在途旧榜，当前标签重新获取并折叠顾问', async () => {
  const ends = Date.parse('2026-12-27T16:00:00Z') / 1000;
  const hero = { now: ends - 2, tower: { ends } };
  const page = (now) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ heroState: { hero }, now }}>
        <RankingsPanel visible onClose={() => {}} />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  const pending = Promise.withResolvers();
  const me = { user_id: 42, rank: 1 };
  const row = { user_id: 42, rank: 1, name: '新周', best_floor: 20 };
  get
    .mockResolvedValueOnce(ok({ board: 'realm', realm: [], me }))
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(ok({ board: 'tower', tower: [row], me }))
    .mockResolvedValueOnce(
      ok({ board: 'tower', tower: [], me: { ...me, rank: 0 } }),
    )
    .mockResolvedValueOnce(ok({ board: 'realm', realm: [], me }));
  await act(async () => {
    rendered = create(page(ends - 2));
  });
  await switchTab('gear');
  await switchTab('tower');
  const toggle = () =>
    rendered.root.findByProps({ 'data-testid': 'rankings-advisor-toggle' });
  act(() => toggle().props.onClick());
  await act(async () => rendered.update(page(ends - 1)));
  expect(toggle().props['aria-expanded']).toBe(true);
  expect(get).toHaveBeenCalledTimes(3);
  await act(async () => rendered.update(page(ends)));
  expect(toggle().props['aria-expanded']).toBe(false);
  expect(rendered.root.findAllByType('li')).toHaveLength(0);
  await act(async () => {
    pending.resolve(ok({ gear: [], tower: [row], realm: [] }));
  });
  expect(rendered.root.findAllByType('li')).toHaveLength(0);
  await switchTab('realm');
  expect(urls().slice(3)).toEqual([api + '?board=tower', api + '?board=realm']);
});

test('关闭榜单时不读周历，同周重开复用数据，跨周重开刷新', async () => {
  const ends = Date.parse('2026-12-27T16:00:00Z') / 1000;
  const read = mock(() => ends);
  const hero = {
    now: ends - 2,
    tower: Object.defineProperty({}, 'ends', { get: read }),
  };
  const page = (visible, now) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ heroState: { hero }, now }}>
        <RankingsPanel visible={visible} onClose={() => {}} />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  get.mockResolvedValue(ok({ board: 'realm', realm: [] }));
  await act(async () => {
    rendered = create(page(false, ends - 2));
  });
  expect(read).not.toHaveBeenCalled();
  await act(async () => rendered.update(page(true, ends - 2)));
  await act(async () => rendered.update(page(false, ends - 1)));
  await act(async () => rendered.update(page(true, ends - 1)));
  expect(get).toHaveBeenCalledTimes(1);
  await act(async () => rendered.update(page(false, ends)));
  expect(get).toHaveBeenCalledTimes(1);
  await act(async () => rendered.update(page(true, ends)));
  expect(get).toHaveBeenCalledTimes(2);
});
