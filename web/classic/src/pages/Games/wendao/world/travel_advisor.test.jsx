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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import en from '../../../../i18n/locales/en.json';
import TravelAdvisorPanel from './TravelAdvisorPanel';
import * as advisor from './travel_advisor';

const { deriveTravelAdvisor, travelAdvisorView } = advisor;
const ids = ['qinglan', 'chixia', 'beiming', 'wanyao', 'jiuyou', 'guixu'];
const curios = [
  ['pine', 'lamp', 'maple'],
  ['ember', 'sand', 'shard'],
  ['frost', 'scale', 'echo'],
  ['bell', 'leaf', 'silk'],
  ['wick', 'ink', 'ferry'],
  ['shell', 'lens', 'star'],
];

function page(region, found) {
  return {
    id: ids[region],
    region,
    found,
    claimable: found === 3,
    claimed: false,
    exp: 25 * 2 ** region,
    stone: 60 * (region + 1),
    curios: curios[region].map((id, i) => ({
      id,
      found: i < found,
      source_key: 'wendao.atlas.' + id + '.source',
    })),
  };
}

const travel = {
  available: [true, true, true, false, false, false],
  rates: ids.map((_, i) => ({
    exp: 55 + 2.5 * i,
    res: { stone: 24 * (i + 1), herb: 12 * (i + 1), ore: 6 * (i + 1) },
    essence: i === 5 ? 6 : undefined,
  })),
};
const atlas = {
  regions: [1, 2, 3, 0, 0, 0].map((n, i) => page(i, n)),
};
const view = travelAdvisorView({ travel, atlas, region: 0 });

test('TravelReached gates routes, even when TravelRateAt previews every region', () => {
  const report = deriveTravelAdvisor(view);
  expect(report.partial).toBe(false);
  expect(report.open.map((r) => r.id)).toEqual(ids.slice(0, 3));
  expect(report.next).toMatchObject({ id: 'wanyao', realm: 3, chapter: 4 });
  expect([...report.open, ...report.locked].map((r) => r.chapter)).toEqual([
    null,
    2,
    3,
    4,
    5,
    null,
  ]);
  expect(report.open[1]).toMatchObject({
    exp: 57.5,
    stone: 48,
    herb: 24,
    ore: 12,
    essence: null,
  });
  expect(report.locked[2]).toMatchObject({
    id: 'guixu',
    realm: 5,
    essence: 6,
  });
  expect(report.bestExp.map((r) => r.id)).toEqual(['beiming']);
  expect(report.priority.map((r) => r.id)).toEqual(['chixia']);
  expect(report.priority[0].trips).toBe(1);

  // gx_tide opens the sea independently of ordinary chapter completion.
  const sea = deriveTravelAdvisor({
    ...view,
    available: [true, true, false, true, true, true],
    rates: [
      ...travel.rates.slice(0, 5),
      {
        exp: 122.625,
        res: { stone: 217, herb: 100, ore: 50 },
        essence: 8,
      },
    ],
  });
  expect(sea.next.id).toBe('beiming');
  expect(sea.bestExp[0]).toMatchObject({
    id: 'guixu',
    exp: 122.625,
    stone: 217,
    essence: 8,
  });
  expect(sea.open.at(-1).progress.clues).toEqual([
    'wendao.atlas.shell.source',
    'wendao.atlas.lens.source',
    'wendao.atlas.star.source',
  ]);
});

test('TravelRateAt previews preserve server material rounding and tied cultivation rates', () => {
  // pkg/wendao/travel_test.go TestTravelRatesReflectPermanentGrowthWithoutBattleBuffs
  const grown = { exp: 124, res: { stone: 52, herb: 26, ore: 13 } };
  const report = deriveTravelAdvisor({
    ...view,
    rates: [travel.rates[0], grown, { ...travel.rates[2], exp: 124 }],
  });
  expect(report.open[1]).toMatchObject({
    exp: 124,
    stone: 52,
    herb: 26,
    ore: 13,
  });
  expect(report.bestExp.map((r) => r.id)).toEqual(['chixia', 'beiming']);
});

test('prioritizes the fewest future trips, keeps ties and preserves current clues until settlement', () => {
  const active = { region: 0, rate: { exp: 900 }, elapsed: 0 };
  const input = {
    travel: { ...travel, active },
    atlas: { regions: [...atlas.regions].reverse() },
  };
  const original = structuredClone(input);
  const report = deriveTravelAdvisor(travelAdvisorView(input));
  expect(report.priority.map((r) => r.id)).toEqual(['qinglan', 'chixia']);
  expect(report.open[0]).toMatchObject({
    active: true,
    trips: 1,
    exp: 55,
    progress: {
      missing: 2,
      clues: ['wendao.atlas.lamp.source', 'wendao.atlas.maple.source'],
    },
  });
  expect(report.open[2].progress).toMatchObject({
    ready: true,
    reward: { exp: 100, stone: 180 },
  });
  expect(input).toEqual(original);
  const returning = deriveTravelAdvisor({
    ...view,
    traveling: true,
    activeRegion: 1,
  });
  expect(returning.priority.map((r) => r.id)).toEqual(['qinglan']);
  expect(returning.open[1].trips).toBe(0);
  expect(returning.open[1].progress.ready).toBe(false);
  expect(returning.complete).toBe(false);
});

test('a completed atlas never recommends another discovery or repeats a claimed seal', () => {
  const pages = ids.map((_, region) => page(region, 3));
  pages[0].claimed = true;
  pages[1].exp = 0;
  pages[1].stone = 0;
  const all = deriveTravelAdvisor({
    ...view,
    available: ids.map(() => true),
    pages,
  });
  expect(all.allCollected).toBe(true);
  expect(all.next).toBeNull();
  expect(all.priority).toEqual([]);
  expect(all.open[0].progress).toMatchObject({ ready: false, reward: null });
  expect(all.open[1].progress.reward).toEqual({ exp: 0, stone: 0 });
  pages[3] = page(3, 2);
  const local = deriveTravelAdvisor({ ...view, pages });
  expect(local.complete).toBe(true);
  expect(local.allCollected).toBe(false);
  expect(local.priority).toEqual([]);
});

test('a full atlas needs six unambiguous pages and consistent server totals', () => {
  const regions = ids.map((_, i) => page(i, 3));
  const full = { found: 18, total: 18, regions };
  const inspect = (atlas) =>
    deriveTravelAdvisor(
      travelAdvisorView({
        travel: { ...travel, available: ids.map(() => true) },
        atlas,
      }),
    );
  expect(inspect(full).allCollected).toBe(true);
  for (const invalid of [
    { ...full, found: 17 },
    { ...full, total: 19 },
    { ...full, found: NaN },
    { ...full, total: Infinity },
    { ...full, regions: [...regions, page(0, 0)] },
    { ...full, regions: regions.slice(1) },
    { ...full, regions: [{ ...regions[0], found: -1 }, ...regions.slice(1)] },
  ]) {
    expect(inspect(invalid)).toMatchObject({
      complete: false,
      allCollected: false,
      partial: true,
    });
  }
});

test('locked regions cannot offer a seal and missing reward data never becomes a zero payout', () => {
  const pages = [...atlas.regions];
  pages[2] = { ...page(2, 3), stone: undefined };
  pages[3] = page(3, 3);
  const report = deriveTravelAdvisor({ ...view, pages });
  expect(report.partial).toBe(true);
  expect(report.open[2].progress).toMatchObject({ ready: true, reward: null });
  expect(report.locked[0].progress).toMatchObject({
    ready: false,
    reward: null,
  });
});

test('compact snapshots retain confirmed routes without guessing missing gates, rates or discoveries', () => {
  for (const input of [
    null,
    {},
    travelAdvisorView(null),
    travelAdvisorView({ travel: null, atlas }),
  ]) {
    expect(deriveTravelAdvisor(input)).toMatchObject({
      open: [],
      priority: [],
      bestExp: [],
      next: null,
      partial: true,
      allCollected: false,
    });
  }
  const short = deriveTravelAdvisor({
    available: [true, true, undefined, false, false],
    pages: [
      { region: 0, found: 1 },
      { ...page(1, 2), found: undefined },
    ],
    rates: [{ exp: 12.75 }],
  });
  expect(short.partial).toBe(true);
  expect(short.next).toBeNull();
  expect(short.open[0]).toMatchObject({ exp: 12.75, stone: null, trips: 2 });
  expect(short.open[0].progress.clues).toEqual([]);
  expect(short.open[1].exp).toBeNull();
  expect(short.priority[0].id).toBe('chixia');
  expect(short.bestExp).toEqual([]);
  const noAtlas = deriveTravelAdvisor(travelAdvisorView({ travel }));
  expect(noAtlas.priority).toEqual([]);
  expect(noAtlas.complete).toBe(false);
  expect(noAtlas.bestExp[0].id).toBe('beiming');
});

test('bad numbers never become region IDs, optimistic rewards or positive recommendations', () => {
  for (const n of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1']) {
    const report = deriveTravelAdvisor(
      travelAdvisorView({
        travel: {
          active: { region: n },
          available: [true, true, true, n],
          rates: [{ exp: Infinity, res: { stone: n, herb: n, ore: n } }],
        },
        atlas: {
          regions: [
            { region: 0, found: n },
            { region: n, id: 'chixia', found: 2 },
            { ...page(2, 3), stone: n, exp: Infinity },
          ],
        },
      }),
    );
    expect(report.partial).toBe(true);
    expect(report.open).toHaveLength(3);
    expect(report.open[0]).toMatchObject({
      active: false,
      exp: null,
      stone: null,
      herb: null,
      ore: null,
      progress: null,
    });
    expect(report.open[1].progress).toBeNull();
    expect(report.open[2].progress.reward).toBeNull();
    expect(report.priority).toEqual([]);
    expect(report.bestExp).toEqual([]);
  }
});

test('mismatched regions, unknown or duplicate curios and contradictory counts cannot leak clues', () => {
  const wrong = page(1, 2);
  wrong.curios[2].id = 'star';
  const duplicate = page(2, 2);
  duplicate.curios[2] = duplicate.curios[1];
  const report = deriveTravelAdvisor({
    ...view,
    available: ids.map(() => true),
    pages: [
      { region: 0, id: 'unknown', found: 0 },
      wrong,
      duplicate,
      { ...page(3, 1), found: 3 },
      page(4, 2),
      page(4, 1),
    ],
  });
  expect(report.open.every((r) => r.progress === null)).toBe(true);
  expect(report.priority).toEqual([]);
  expect(report.allCollected).toBe(false);
});

test('oversized and sparse input never reads past six regions or scans an oversized curio list', () => {
  const oversized = new Array(2 ** 32 - 1);
  Object.defineProperty(oversized, 6, {
    get() {
      throw Error('outside Regions');
    },
  });
  const badSlots = new Array(2 ** 32 - 1);
  Object.defineProperty(badSlots, 0, {
    get() {
      throw Error('outside [3]TravelCurioView');
    },
  });
  oversized[0] = { ...page(0, 0), curios: badSlots };
  oversized[1] = page(1, 1);
  const report = deriveTravelAdvisor({
    ...view,
    pages: oversized,
    rates: oversized,
  });
  expect(report.open[0].progress).toBeNull();
  expect(report.priority[0].id).toBe('chixia');
  expect(report.partial).toBe(true);
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh, en },
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
});
afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('zh-CN');
});

function mount(props) {
  const element = (
    <I18nextProvider i18n={i18n}>
      <TravelAdvisorPanel {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
  return tree.root.findByType('button');
}

test('hourly comparisons and capacity-limited seals preserve server precision', () => {
  const toggle = mount({
    ...view,
    rates: [
      { ...travel.rates[0], exp: 122.6249 },
      { ...travel.rates[1], exp: 122.625 },
      ...travel.rates.slice(2),
    ],
    pages: [
      ...atlas.regions.slice(0, 2),
      { ...page(2, 3), exp: 0.003125 },
      ...atlas.regions.slice(3),
    ],
  });
  act(() => toggle.props.onClick());
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('每小时修为最高 · 122.625');
  expect(text).toContain('122.6249');
  expect(text).toContain('灵气 +0.003125 · 灵石 +180');
});

test('a collapsed or reclosed panel skips derivation even when snapshots change', () => {
  const derive = spyOn(advisor, 'deriveTravelAdvisor');
  try {
    const toggle = mount({});
    mount(view);
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(body.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.props.hidden).toBe(false);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(tree.root.findAllByType('li')).toHaveLength(6);
    act(() => toggle.props.onClick());
    mount({ ...view, pages: null });
    expect(derive).toHaveBeenCalledTimes(1);
    expect(body.children).toHaveLength(0);
  } finally {
    derive.mockRestore();
  }
});

test('localized read-only advice shows actual gates and only public clues for missing slots', async () => {
  const chixia = page(1, 2);
  chixia.curios[2] = {
    id: 'shard',
    found: false,
    name_key: 'wendao.atlas.shard.name',
    source_key: 'wendao.atlas.shard.story',
  };
  const toggle = mount({
    ...view,
    pages: [atlas.regions[0], chixia, ...atlas.regions.slice(2)],
  });
  act(() => toggle.props.onClick());
  const text = () => JSON.stringify(tree.toJSON());
  expect(text()).toContain('达到筑基，并通过历练第 2 章任意节点');
  expect(text()).toContain('通过「退潮礁滩」或达到炼虚');
  expect(text()).toContain('出发不耗体力或灵石');
  expect(text()).toContain('单次满 1 小时');
  expect(text()).toContain('12 小时');
  expect(text()).toContain('落霞崖剑冢');
  expect(text()).not.toContain(zh.translation['wendao.atlas.shard.name']);
  expect(text()).not.toContain(zh.translation['wendao.atlas.shard.story']);
  expect(text()).not.toContain(zh.translation['wendao.atlas.ember.source']);
  expect(text()).toContain('有风物印可领');
  expect(text()).toContain('灵气 +100 · 灵石 +180');
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(text()).toContain('Low-Tide Reef');
  expect(text()).not.toMatch(
    /wendao\.|\p{Script=Han}|NaN|Infinity|undefined|\{\{/u,
  );
  mount({ available: [true], rates: [{ exp: NaN, res: { stone: Infinity } }] });
  expect(text()).toContain(
    en.translation['games.wendao.travelAdvisor.partial'],
  );
  expect(text()).not.toMatch(/NaN|Infinity|undefined/);
});
