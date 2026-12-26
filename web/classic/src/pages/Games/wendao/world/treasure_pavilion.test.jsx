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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import en from '../../../../i18n/locales/en.json';
import TreasurePavilion from './TreasurePavilion';

const i18n = i18next.createInstance();
const shop = {
  day: '2026-12-25',
  version: 17,
  refreshes: 0,
  refresh_limit: 3,
  refresh_stone: 80,
  full: [false, false, false, false],
  offers: ['herb', 'ore', 'pill_qi', 'break_chest'].map((item, index) => ({
    item,
    count: [200, 150, 3, 1][index],
    base_stone: 100,
    discount_pct: 50 + 10 * index,
    price_stone: 50 + 10 * index,
    bought: false,
  })),
};

let rendered;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN, en },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function renderPavilion(props = {}) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <TreasurePavilion shop={shop} stone={100} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(tree);
    else rendered = create(tree);
  });
  return rendered.root;
}

test('four limited offers show seals, quantities, original prices and stone prices', () => {
  const root = renderPavilion();
  const cards = root.findAllByType('article');
  expect(cards).toHaveLength(4);
  expect(root.findByType('summary').findByType('span').children).toEqual([
    '今日可刷新 3/3',
  ]);
  expect(
    root
      .findAllByProps({ className: 'wd-treasure-seal' })
      .map((seal) => seal.children[0]),
  ).toEqual(['5折', '6折', '7折', '8折']);
  expect(cards.map((card) => card.findByType('strong').children[0])).toEqual([
    '灵草大包',
    '玄铁大包',
    '聚气丹',
    '破障宝匣',
  ]);
  expect(
    cards[0]
      .findByProps({ className: 'wd-treasure-lot' })
      .findAllByType('span')[1]
      .children.join(''),
  ).toBe('×200');
  expect(cards[1].findByType('del').children).toEqual(['100']);
  expect(cards[1].findByType('b').children).toEqual(['60 灵石']);
  expect(cards[3].findByType('small').children).toEqual([
    '每匣含破境丹、聚气丹各一颗',
  ]);
});

test('buy and refresh submit the displayed day and version, including after rollover', () => {
  const onAction = mock(() => {});
  const root = renderPavilion({ onAction });
  const refresh = root
    .findByProps({ className: 'wd-treasure-tools' })
    .findByType('button');
  expect(refresh.children).toEqual(['刷新货架（80 灵石）']);
  root.findAllByType('article')[2].findByType('button').props.onClick();
  refresh.props.onClick();
  renderPavilion({
    onAction,
    shop: { ...shop, day: '2026-12-26', version: 18 },
  });
  root.findAllByType('article')[0].findByType('button').props.onClick();
  expect(onAction.mock.calls).toEqual([
    [
      {
        action: 'treasure_buy',
        index: 2,
        expected_day: '2026-12-25',
        expected_version: 17,
      },
    ],
    [
      {
        action: 'treasure_refresh',
        expected_day: '2026-12-25',
        expected_version: 17,
      },
    ],
    [
      {
        action: 'treasure_buy',
        index: 0,
        expected_day: '2026-12-26',
        expected_version: 18,
      },
    ],
  ]);
});

test('sold, insufficient, full and exhausted offers are disabled, exact balance is allowed', () => {
  const root = renderPavilion({
    stone: 60,
    shop: {
      ...shop,
      full: [false, false, false, true],
      offers: shop.offers.map((offer, i) => ({ ...offer, bought: i === 0 })),
    },
  });
  expect(
    root
      .findAllByType('button')
      .map((button) => [button.children[0], button.props.disabled]),
  ).toEqual([
    ['刷新货架（80 灵石）', true],
    ['已售罄', true],
    ['抢购', false],
    ['灵石不足', true],
    ['丹药已满', true],
  ]);
  renderPavilion({ shop: { ...shop, refreshes: 3, refresh_stone: 0 } });
  const refresh = root.findAllByType('button')[0];
  expect(refresh.props.disabled).toBe(true);
  expect(refresh.children).toEqual(['今日刷新已用尽']);
  renderPavilion({ busy: true });
  expect(
    root.findAllByType('button').every((button) => button.props.disabled),
  ).toBe(true);
});

test('invalid rows preserve the original purchase index and broken quotes are never submitted', () => {
  const onAction = mock(() => {});
  const reduced = {
    ...shop,
    refreshes: NaN,
    refresh_stone: Infinity,
    offers: [null, { ...shop.offers[1], price_stone: NaN }, shop.offers[2]],
  };
  const root = renderPavilion({ shop: reduced, onAction });
  const [refresh, buy] = root.findAllByType('button');
  expect(refresh.props.disabled).toBe(true);
  expect(buy.props.disabled).toBe(false);
  buy.props.onClick();
  expect(onAction.mock.calls).toEqual([
    [
      {
        action: 'treasure_buy',
        index: 2,
        expected_day: shop.day,
        expected_version: shop.version,
      },
    ],
  ]);
  for (const stone of [-1, Infinity, NaN]) {
    renderPavilion({ shop: reduced, stone, onAction });
    expect(buy.props.disabled).toBe(true);
    expect(JSON.stringify(rendered.toJSON())).not.toMatch(
      /NaN|Infinity|undefined/,
    );
  }
  renderPavilion({ shop: { ...shop, version: NaN }, onAction });
  expect(
    root.findAllByType('button').every((button) => button.props.disabled),
  ).toBe(true);
  for (const offers of [null, [], 'invalid']) {
    renderPavilion({ shop: { ...shop, offers }, onAction });
    expect(rendered.toJSON()).toBeNull();
  }
});

test('English seals display the percentage saved', async () => {
  const root = renderPavilion();
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(
    root
      .findAllByProps({ className: 'wd-treasure-seal' })
      .map((seal) => seal.children[0]),
  ).toEqual(['−50%', '−40%', '−30%', '−20%']);
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
});
