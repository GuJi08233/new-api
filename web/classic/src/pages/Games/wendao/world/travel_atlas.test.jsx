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
import TravelAtlasPanel from './TravelAtlasPanel';
import { travelAtlasSnapshot, travelDiscovery } from './travel_snapshot';
import { travelAdvisorView } from './travel_advisor';

const i18n = i18next.createInstance();
let rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN, en },
    interpolation: { escapeValue: false },
  });
});

afterEach(async () => {
  act(() => rendered?.unmount());
  rendered = null;
  await i18n.changeLanguage('zh-CN');
});

function regionPage(region, id, ids, found, claimed = false) {
  return {
    region,
    id,
    found,
    claimed,
    claimable: found === 3 && !claimed,
    exp: 25 * 2 ** region,
    stone: 60 * (region + 1),
    curios: ids.map((key, index) => ({
      id: key,
      found: index < found,
      name_key: `wendao.atlas.${key}.name`,
      source_key: `wendao.atlas.${key}.source`,
      story_key: `wendao.atlas.${key}.story`,
    })),
  };
}

const atlas = {
  found: 7,
  total: 18,
  claimable: 1,
  regions: [
    regionPage(0, 'qinglan', ['pine', 'lamp', 'maple'], 3),
    regionPage(1, 'chixia', ['ember', 'sand', 'shard'], 1),
    regionPage(2, 'beiming', ['frost', 'scale', 'echo'], 0),
    regionPage(3, 'wanyao', ['bell', 'leaf', 'silk'], 0),
    regionPage(4, 'jiuyou', ['wick', 'ink', 'ferry'], 0),
    regionPage(5, 'guixu', ['shell', 'lens', 'star'], 3, true),
  ],
};

function renderAtlas(props = {}) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <TravelAtlasPanel atlas={atlas} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(tree);
    else rendered = create(tree);
  });
  return rendered.root;
}

test('compact bar shows collection count and the reward dot, old responses render nothing', () => {
  renderAtlas({ atlas: undefined });
  expect(rendered.toJSON()).toBeNull();
  const root = renderAtlas();
  const toggle = root.findByType('button');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(toggle.findByType('span').children).toEqual(['已收录 7/18']);
  expect(toggle.findByType('i').props['aria-label']).toBe('有风物印可领');
  expect(root.findAllByType('article')).toHaveLength(0);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(root.findAllByType('article')).toHaveLength(6);
  expect(root.findAllByType('li')).toHaveLength(18);
  act(() => toggle.props.onClick());
  expect(root.findAllByType('article')).toHaveLength(0);
});

test('each page has its own seal, unknown curios show only their source, and language changes update the scroll', async () => {
  const root = renderAtlas();
  act(() => root.findByType('button').props.onClick());
  const pages = root.findAllByType('article');
  const motifs = pages.map(
    (page) => page.findByType('svg').findAllByType('path')[1].props.d,
  );
  expect(new Set(motifs).size).toBe(6);
  const [found, missing] = pages[1].findAllByType('li');
  expect(found.findByType('b').children).toEqual(['守夜炉心']);
  expect(found.findByType('p').children).toEqual([
    zhCN.translation['wendao.atlas.ember.story'],
  ]);
  expect(missing.findByType('b').children).toEqual(['尚未收录']);
  expect(missing.findByType('small').children).toEqual(['火云岭南坡']);
  expect(missing.findAllByType('p')).toHaveLength(0);
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(found.findByType('b').children).toEqual(['Vigil Ember']);
  expect(missing.findByType('b').children).toEqual(['Undiscovered']);
  expect(JSON.stringify(rendered.toJSON())).not.toMatch(
    /wendao\.atlas\.|\p{Script=Han}/u,
  );
});

test('claim sends region zero once, busy blocks it and the server stamp removes both the button and dot', () => {
  const onAction = mock(() => {});
  const root = renderAtlas({ onAction });
  act(() => root.findByType('button').props.onClick());
  const toggle = root.findByProps({ className: 'wd-atlas-summary' });
  const pages = root.findByProps({ className: 'wd-atlas-pages' });
  const claim = pages.findByType('button');
  expect(claim.props['aria-label']).toBe('领取青岚山风物印');
  const page = root.findAllByType('article')[0];
  expect(page.findByType('footer').findByType('span').children).toEqual([
    '灵气 +25 · 灵石 +60',
  ]);
  act(() => claim.props.onClick());
  expect(onAction.mock.calls).toEqual([[{ action: 'atlas_claim', region: 0 }]]);
  renderAtlas({ onAction, busy: true });
  expect(claim.props.disabled).toBe(true);
  renderAtlas({ onAction, error: '领取失败' });
  expect(root.findByProps({ role: 'alert' }).children).toEqual(['领取失败']);
  renderAtlas({
    onAction,
    atlas: {
      ...atlas,
      claimable: 0,
      regions: [
        { ...atlas.regions[0], claimed: true, claimable: false },
        ...atlas.regions.slice(1),
      ],
    },
  });
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(
    root.findByProps({ className: 'wd-atlas-pages' }).findAllByType('button'),
  ).toHaveLength(0);
  expect(root.findAllByType('i')).toHaveLength(0);
  expect(page.findByType('footer').findByType('strong').children).toEqual([
    '已钤青岚山风物印',
  ]);
});

test('the current destination leads the scroll without changing the claim region', () => {
  const onAction = mock(() => {});
  const root = renderAtlas({ region: 1, onAction });
  act(() => root.findByType('button').props.onClick());
  const pages = root.findAllByType('article');
  expect(pages[0].findByType('header').findByType('strong').children).toEqual([
    '赤霞原',
  ]);
  expect(pages[0].findAllByType('button')).toHaveLength(0);
  act(() => pages[1].findByType('button').props.onClick());
  expect(onAction.mock.calls).toEqual([[{ action: 'atlas_claim', region: 0 }]]);
});

test('compact pages and unknown slots never crash, leak private text or offer a false seal', () => {
  const wrong = regionPage(2, 'beiming', ['frost', 'scale', 'shell'], 3);
  const sparse = new Array(2 ** 32 - 1);
  sparse[1] = { region: 1, found: 2 };
  sparse[2] = wrong;
  sparse[3] = { ...atlas.regions[3], exp: Infinity, stone: -1 };
  sparse[4] = { ...atlas.regions[4], id: 'unknown' };
  sparse[5] = { ...atlas.regions[5], curios: [null] };
  Object.defineProperty(sparse, 6, {
    get() {
      throw Error('read past the six regions');
    },
  });
  const root = renderAtlas({ atlas: { regions: sparse } });
  act(() => root.findByType('button').props.onClick());
  expect(
    root.findByProps({ className: 'wd-atlas-pages' }).findAllByType('button'),
  ).toHaveLength(0);
  const text = JSON.stringify(rendered.toJSON());
  expect(text).toContain('赤霞原');
  expect(text).toContain('万妖林');
  expect(text).not.toContain(zhCN.translation['wendao.atlas.shell.story']);
  expect(text).not.toMatch(/NaN|Infinity|∞|undefined|\{\{|\+-1/);
});

test('legacy count-only pages keep their single identifier and never invent individual slots', () => {
  const pages = [
    { id: null, region: 0, found: 2, curios: null },
    {
      id: 'chixia',
      region: null,
      found: 3,
      claimed: null,
      claimable: true,
      exp: 0,
      stone: 0,
    },
    { id: 'guixu', found: 1 },
  ];
  const snapshot = travelAtlasSnapshot(pages, 6, 18);
  expect(snapshot.inconsistent).toBe(false);
  expect(
    [...snapshot.pages.values()].map(({ id, found, curios }) => [
      id,
      found,
      curios,
    ]),
  ).toEqual([
    ['qinglan', 2, null],
    ['chixia', 3, null],
    ['guixu', 1, null],
  ]);
  expect(snapshot.pages.get(1)).toMatchObject({
    claimable: true,
    exp: 0,
    stone: 0,
  });
  expect(travelDiscovery({ regions: pages }, atlas, 0)).toBeNull();
});

test('the collapsed reward dot rejects impossible seal counts without reading pages', () => {
  let reads = 0;
  const regions = [];
  Object.defineProperty(regions, 0, {
    get() {
      reads++;
      return atlas.regions[0];
    },
  });
  for (const [found, claimable] of [
    [2, 1],
    [5, 2],
    [18, 7],
    [NaN, 1],
  ]) {
    const root = renderAtlas({
      atlas: { regions, total: 18, found, claimable },
    });
    expect(root.findAllByType('i')).toHaveLength(0);
  }
  expect(reads).toBe(0);
});

test('unreadable atlas fields do not break the travel advisor or the return notice', () => {
  for (const key of ['regions', 'found', 'total']) {
    const damaged = Object.defineProperty({ ...atlas }, key, {
      get() {
        throw Error('unreadable ' + key);
      },
    });
    expect(() => travelAdvisorView({ atlas: damaged })).not.toThrow();
    expect(travelDiscovery(damaged, atlas, 0)).toBeNull();
    expect(travelDiscovery(atlas, damaged, 0)).toBeNull();
  }
});

test('the scroll offers no impossible preview even when the stamp is ready', () => {
  const root = renderAtlas({
    atlas: {
      regions: [
        { ...atlas.regions[0], exp: 25.001 },
        { ...atlas.regions[1], stone: 121 },
      ],
    },
  });
  act(() => root.findByType('button').props.onClick());
  for (const footer of root.findAllByType('footer'))
    expect(footer.findAllByType('span')).toHaveLength(0);
  expect(
    root.findByProps({ className: 'wd-atlas-pages' }).findByType('button').props
      .disabled,
  ).toBe(true);
});

test('an invalid total and a contradictory travel gate cannot show progress or offer a seal', () => {
  const root = renderAtlas({
    atlas: { ...atlas, total: 8 },
    available: [false],
  });
  const toggle = root.findByType('button');
  expect(toggle.findByType('span').children).toEqual(['已收录 —/—']);
  act(() => toggle.props.onClick());
  const pages = root.findByProps({ className: 'wd-atlas-pages' });
  expect(pages.findAllByType('button')).toHaveLength(0);
  expect(toggle.findAllByType('i')).toHaveLength(0);
  renderAtlas({ available: ['false'] });
  expect(pages.findAllByType('button')).toHaveLength(0);
  renderAtlas({ available: null });
  expect(pages.findAllByType('button')).toHaveLength(0);
  renderAtlas({ available: [true] });
  expect(pages.findByType('button').props['aria-label']).toBe(
    '领取青岚山风物印',
  );
});

test('return notices identify exactly one new curio by region and slot, even after reordering', () => {
  const page = regionPage(1, 'chixia', ['shard', 'ember', 'sand'], 2);
  const after = { regions: [page, atlas.regions[0]] };
  expect(travelDiscovery(atlas, after, 1)).toBe('wendao.atlas.shard.name');
  expect(travelDiscovery(after, after, 1)).toBeNull();
  expect(
    travelDiscovery({ regions: [{ region: 1, found: 1 }] }, after, 1),
  ).toBeNull();
  page.curios[1].found = false;
  page.curios[2].found = true;
  expect(travelDiscovery(atlas, after, 1)).toBeNull();
});
