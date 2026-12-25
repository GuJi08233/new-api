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
import zhCN from '../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
const getMarket = mock();
const postMarket = mock();
const shell = { notify: mock(), syncSectState: mock() };
const onSect = mock();
let Market;
let WendaoContext;
let SectTextProvider;
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
  // 旧版 Bun 在测试文件间共享模块，保留宗门组件需要的命名导出。
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: 'span',
    Badge: 'span',
    Banner: 'div',
    Card: 'div',
    Checkbox: 'input',
    Collapse: 'div',
    ConfigProvider: 'div',
    Divider: 'hr',
    Dropdown: 'div',
    Empty: 'div',
    Input: 'input',
    Modal: { confirm: () => ({ destroy() {} }) },
    Pagination: 'div',
    Popover: 'div',
    Progress: 'progress',
    Radio: 'input',
    RadioGroup: 'div',
    Spin: 'div',
    Switch: 'input',
    TabPane: 'div',
    Table: 'table',
    Tabs: 'div',
    Toast: {},
    Typography: {},
    Button: 'button',
    InputNumber: 'input',
    Select: 'select',
    Tag: 'span',
    Tooltip: ({ children }) => children,
  }));
  mock.module('../../../helpers', () => ({
    API: {
      get: (url, config) =>
        url.includes('/garden/neighbors')
          ? Promise.resolve(success({ neighbors: [] }))
          : getMarket(url, config),
      post: postMarket,
    },
    showError: () => {},
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 1,
  }));
  mock.module('../common/sound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));
  ({ WendaoContext } = await import('../wendao/store'));
  ({ SectTextProvider } = await import('./parts'));
  ({ default: Market } = await import('./Market'));
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  getMarket.mockReset();
  postMarket.mockReset();
  onSect.mockClear();
  shell.notify.mockClear();
  shell.syncSectState.mockClear();
});

const path = '/api/game/wendao/sect/market';
const sect = {
  buildings: [{ key: 'hall', level: 2 }],
  res: { stone: 2000, herb: 100 },
};

function success(data) {
  return { data: { success: true, data } };
}

function market(goods = 'herb', price = 100, page = 0) {
  return {
    self: 1,
    now: 1000,
    page,
    more: page === 0,
    has_hero: true,
    names: {},
    offers: [],
    mine: [],
    trades: [],
    listings: [
      { id: price, seller_id: 2, goods, price, count: 10, expires_at: 2000 },
    ],
    rules: {
      min_hall: 2,
      ttl: 259200,
      tax_pct: 5,
      max_listings: 6,
      max_price: 1000000,
      goods: ['herb', 'ore', 'essence'].map((key) => ({
        key,
        min: 10,
        max: 500,
      })),
    },
  };
}

async function renderMarket() {
  getMarket.mockResolvedValue(success(market()));
  // 与宗门页相同，post 对调用者只返回 data，网络错误和业务拒绝均返回 null。
  const post = async (url, body, send) =>
    (await send(url, body, i18n.t.bind(i18n))).data ?? null;
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={shell}>
          <SectTextProvider>
            <Market sect={sect} busy={false} post={post} onSect={onSect} />
          </SectTextProvider>
        </WendaoContext.Provider>
      </I18nextProvider>,
    );
  });
}

function textOf(node) {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

const button = (label) =>
  tree.root.findAllByType('button').find((node) => textOf(node) === label);
const click = (label) => act(async () => button(label).props.onClick());
const filter = () => tree.root.findByProps({ className: 'sc-market-filter' });
const listings = () =>
  textOf(tree.root.findByProps({ 'data-testid': 'market-listings' }));

test('提交确认后只读刷新，回读仍失败时保留视图且只能重读', async () => {
  await renderMarket();
  postMarket.mockResolvedValueOnce(
    success({ action: 'list', refresh_required: true }),
  );
  getMarket.mockRejectedValueOnce(new Error('offline'));
  await click('挂出');
  expect(shell.notify).toHaveBeenCalledWith('已提交', 'success');
  expect(shell.syncSectState).toHaveBeenCalledTimes(1);
  expect(getMarket).toHaveBeenCalledTimes(2);
  expect(listings()).toContain('灵草');
  expect(button('挂出').props.disabled).toBe(true);
  expect(button('买下').props.disabled).toBe(true);
  getMarket.mockResolvedValueOnce(success(market('ore')));
  await click('加载失败，请刷新重试');
  expect(listings()).toContain('玄铁');
  expect(button('挂出').props.disabled).toBe(false);
  expect(postMarket).toHaveBeenCalledTimes(1);
  expect(getMarket).toHaveBeenCalledTimes(3);
});

test('挂单双丢包后手动重试沿用原编号，改价、成功和明确拒绝各自处理收据', async () => {
  await renderMarket();
  const refused = { data: { success: false, message: '库存不足' } };
  postMarket
    .mockImplementationOnce(() => Promise.reject(new Error('lost')))
    .mockImplementationOnce(() => Promise.reject(new Error('lost again')))
    .mockResolvedValueOnce(refused)
    .mockResolvedValueOnce(success({ ...market(), replayed: true }))
    .mockResolvedValueOnce(refused)
    .mockResolvedValueOnce(success(market()));
  await click('挂出');
  const id = (index) => postMarket.mock.calls[index][1].request_id;
  expect(postMarket).toHaveBeenCalledTimes(2);
  expect(id(0)).toBeTruthy();
  expect(id(1)).toBe(id(0));

  const price = () => tree.root.findAllByType('input')[1];
  act(() => price().props.onChange(200));
  await click('挂出');
  expect(id(2)).not.toBe(id(0));
  act(() => price().props.onChange(100));
  await click('挂出');
  expect(id(3)).toBe(id(0));
  await click('挂出');
  expect(id(4)).not.toBe(id(3));
  await click('挂出');
  expect(id(5)).not.toBe(id(4));
});

test('缺少业务结果或被限流时保留编号，已提交但需要刷新时释放', async () => {
  await renderMarket();
  postMarket
    .mockResolvedValueOnce({ data: {} })
    .mockImplementationOnce(() => Promise.reject({ response: { status: 429 } }))
    .mockResolvedValueOnce(success({ action: 'list', refresh_required: true }))
    .mockResolvedValueOnce(success(market()));
  await click('挂出');
  await click('挂出');
  await click('挂出');
  await click('挂出');
  const ids = postMarket.mock.calls.map(([, body]) => body.request_id);
  expect(ids).toHaveLength(4);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).toBe(ids[0]);
  expect(ids[3]).not.toBe(ids[0]);
});

test('切换货物时屏蔽旧列表，晚到的 GET 不能替换新结果', async () => {
  await renderMarket();
  const slow = Promise.withResolvers();
  getMarket
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(success(market('essence', 210)));
  act(() => {
    filter().props.onChange('ore');
  });
  expect(
    tree.root.findAllByProps({ 'data-testid': 'market-listings' }),
  ).toHaveLength(0);
  await act(async () => filter().props.onChange('essence'));
  expect(listings()).toContain('器魂');
  await act(async () => slow.resolve(success(market('ore'))));
  expect(filter().props.value).toBe('essence');
  expect(listings()).toContain('210 灵石');
});

test('第一页写后仍按器魂查询，提交前在途的同址 GET 不可复用或覆盖新结果', async () => {
  await renderMarket();
  const slow = Promise.withResolvers();
  const refresh = Promise.withResolvers();
  getMarket
    .mockReturnValueOnce(slow.promise)
    .mockReturnValueOnce(refresh.promise);
  act(() => {
    filter().props.onChange('essence');
  });
  const updated = { ...sect, res: { ...sect.res, herb: 90 } };
  postMarket.mockResolvedValueOnce(success({ ...market(), sect: updated }));
  await click('挂出');
  expect(onSect).toHaveBeenCalledWith(updated);
  expect(getMarket).toHaveBeenCalledTimes(3);
  expect(getMarket.mock.calls[2][0]).toBe(path + '?page=0&goods=essence');
  expect(getMarket.mock.calls[2][1].disableDuplicate).toBe(true);
  expect(
    tree.root.findAllByProps({ 'data-testid': 'market-listings' }),
  ).toHaveLength(0);
  await act(async () => refresh.resolve(success(market('essence', 310))));
  await act(async () => slow.resolve(success(market('essence', 210))));
  expect(filter().props.value).toBe('essence');
  expect(listings()).toContain('器魂');
  expect(listings()).toContain('310 灵石');
  expect(listings()).not.toContain('灵草');
});

test('购买等待期间切换筛选并翻页，写后按最新条件刷新', async () => {
  await renderMarket();
  const purchase = Promise.withResolvers();
  postMarket.mockReturnValueOnce(purchase.promise);
  let pending;
  act(() => {
    pending = button('买下').props.onClick();
  });
  getMarket
    .mockResolvedValueOnce(success(market('essence', 210)))
    .mockResolvedValueOnce(success(market('essence', 310, 1)))
    .mockResolvedValueOnce(success(market('essence', 410, 1)));
  await act(async () => filter().props.onChange('essence'));
  await click('下一页');
  await act(async () => {
    purchase.resolve(success(market()));
    await pending;
  });
  expect(postMarket.mock.calls[0][0]).toBe(path + '/buy');
  expect(postMarket.mock.calls[0][1].request_id).toBeTruthy();
  expect(getMarket.mock.calls.at(-1)[0]).toBe(path + '?page=1&goods=essence');
  expect(filter().props.value).toBe('essence');
  expect(listings()).toContain('410 灵石');
});
