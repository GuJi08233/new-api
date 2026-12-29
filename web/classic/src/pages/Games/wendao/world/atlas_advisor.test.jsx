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
import * as advisor from './atlas_advisor';
import TravelAtlasAdvisorPanel from './TravelAtlasAdvisorPanel';
import TravelAtlasPanel from './TravelAtlasPanel';

const { deriveAtlasAdvisor } = advisor;
const routes = [
  ['qinglan', 'pine', 'lamp', 'maple'],
  ['chixia', 'ember', 'sand', 'shard'],
  ['beiming', 'frost', 'scale', 'echo'],
  ['wanyao', 'bell', 'leaf', 'silk'],
  ['jiuyou', 'wick', 'ink', 'ferry'],
  ['guixu', 'shell', 'lens', 'star'],
];

function page(region, found) {
  const [id, ...ids] = routes[region];
  return {
    id,
    region,
    found,
    curios: ids.map((id, i) => ({ id, found: i < found })),
    claimed: false,
    claimable: found === 3,
    exp: 0.125,
    stone: 0,
  };
}

function world() {
  return {
    atlas: {
      found: 10,
      total: 18,
      claimable: 1,
      regions: [
        page(0, 3),
        page(1, 2),
        page(2, 2),
        { ...page(3, 3), claimed: true, claimable: false },
        page(4, 0),
        page(5, 0),
      ],
    },
    nodes: {
      ql_well: { clears: 2 },
      ql_pavilion: { clears: 1 },
      ql_cave: { clears: 1 },
      ql_return: { clears: 1 },
      cx_ruin: { clears: 1 },
      cx_ember: { clears: 0 },
      gx_tide: { clears: 1 },
    },
    available: [true, true, true, true, false, false],
  };
}

test('six regions, four independent stories, tied targets and explicit seal previews', () => {
  const view = world();
  view.atlas.regions.reverse();
  view.atlas.regions[4].curios.reverse();
  const report = deriveAtlasAdvisor(view);
  expect(report).toMatchObject({
    found: 10,
    reached: 4,
    sealed: 1,
    encounters: 1,
    encounterTotal: 4,
    partial: false,
    complete: false,
    active: null,
  });
  expect(report.rows.map((row) => row.found)).toEqual([3, 2, 2, 3, 0, 0]);
  expect(report.rows.map((row) => row.encounter)).toEqual([
    { done: 4, total: 4 },
    { done: 1, total: 3 },
    { done: 0, total: 3 },
    { done: 0, total: 3 },
    null,
    null,
  ]);
  expect(report.priority.map((row) => row.id)).toEqual(['chixia', 'beiming']);
  expect(report.priority[0]).toMatchObject({
    trips: 1,
    clues: ['wendao.atlas.shard.source'],
  });
  expect(report.next.id).toBe('jiuyou');
  expect(report.ready).toHaveLength(1);
  expect(report.ready[0]).toMatchObject({
    region: 0,
    reward: { exp: 0.125, stone: 0 },
  });
  expect(view.atlas.regions[0].region).toBe(5);
  expect(view.atlas.regions[4].curios[0].id).toBe('shard');
});

test('a pending return saves one departure without revealing its discovery or enabling a claim', () => {
  const view = { ...world(), activeRegion: 1 };
  const report = deriveAtlasAdvisor(view);
  expect(report.active).toMatchObject({
    found: 2,
    missing: 1,
    trips: 0,
    claimable: false,
    reward: null,
    clues: ['wendao.atlas.shard.source'],
  });
  expect(report.priority.map((row) => row.region)).toEqual([2]);
  view.atlas.regions[1] = page(1, 1);
  view.atlas.found--;
  expect(deriveAtlasAdvisor(view).priority.map((row) => row.trips)).toEqual([
    1, 1,
  ]);
  for (const activeRegion of [-1, 6, 4, '1', NaN, Infinity]) {
    expect(deriveAtlasAdvisor({ ...view, activeRegion })).toMatchObject({
      priority: [],
      active: null,
      partial: true,
    });
  }
});

test('all collected and all seals claimed are separate milestones, never inferred from a total alone', () => {
  const view = world();
  view.available.fill(true);
  view.atlas = {
    found: 18,
    total: 18,
    regions: routes.map((_, i) => page(i, 3)),
  };
  expect(deriveAtlasAdvisor(view)).toMatchObject({
    complete: true,
    sealed: 0,
    next: null,
    priority: [],
  });
  for (const region of view.atlas.regions) region.claimed = true;
  expect(deriveAtlasAdvisor(view)).toMatchObject({
    complete: true,
    sealed: 6,
    ready: [],
  });
  for (const overrides of [
    { found: 17 },
    { total: 17 },
    { found: -1 },
    { found: Infinity },
    { regions: view.atlas.regions.slice(1) },
    { regions: [] },
  ]) {
    expect(
      deriveAtlasAdvisor({ ...view, atlas: { ...view.atlas, ...overrides } }),
    ).toMatchObject({ complete: false, partial: true, sealed: null });
  }
});

test('counts alone never identify missing items, open a route or authorize a payout', () => {
  const atlas = {
    regions: [
      { region: 0, found: 2 },
      { id: 'guixu', found: 3 },
    ],
  };
  const compact = deriveAtlasAdvisor({ atlas, available: [true] });
  expect(compact).toMatchObject({
    found: null,
    sealed: null,
    reached: null,
    partial: true,
    next: null,
    ready: [],
  });
  expect(compact.priority[0]).toMatchObject({
    id: 'qinglan',
    trips: 1,
    clues: [],
  });
  expect(compact.rows[5].found).toBe(3);
  for (const view of [
    undefined,
    null,
    {},
    { atlas },
    { atlas: { regions: 'bad' } },
    { atlas, available: [1, false], nodes: [] },
  ]) {
    expect(deriveAtlasAdvisor(view)).toMatchObject({
      partial: true,
      complete: false,
      encounters: null,
      priority: [],
      next: null,
      ready: [],
    });
  }
});

test('an unreadable first locked page cannot redirect the unlock goal to a later chapter', () => {
  const view = world();
  view.atlas.regions[4] = { region: 4, found: NaN };
  expect(deriveAtlasAdvisor(view)).toMatchObject({
    next: null,
    reached: 4,
    partial: true,
  });
  view.atlas.regions[4] = { region: 4, found: 0 };
  expect(deriveAtlasAdvisor(view).next?.id).toBe('jiuyou');
});

test('a contradictory stamp cannot silently turn into a confirmed zero', () => {
  const view = world();
  view.atlas.regions[3] = { ...page(3, 2), claimed: true };
  view.atlas.found--;
  const report = deriveAtlasAdvisor(view);
  expect(report).toMatchObject({ sealed: null, partial: true, found: 9 });
  expect(report.ready.map(({ id }) => id)).toEqual(['qinglan']);
});

test('invalid claim flags or contradictory gates leave the report partial without authorizing a claim', () => {
  for (const claimable of [undefined, 1, NaN, false]) {
    const view = world();
    delete view.atlas.claimable;
    view.atlas.regions[0].claimable = claimable;
    expect(deriveAtlasAdvisor(view)).toMatchObject({
      partial: true,
      ready: [],
      sealed: 1,
    });
  }
  const view = world();
  view.available[0] = false;
  expect(deriveAtlasAdvisor(view)).toMatchObject({ partial: true, ready: [] });
});

test('seal previews respect Go regional limits without replacing absent or capped amounts', () => {
  const limits = [
    [25, 60],
    [50, 120],
    [100, 180],
    [200, 240],
    [400, 300],
    [800, 360],
  ];
  const regions = limits.map(([exp, stone], region) => ({
    ...page(region, 3),
    exp,
    stone,
  }));
  const view = {
    atlas: { regions },
    available: routes.map(() => true),
    nodes: {},
  };
  expect(deriveAtlasAdvisor(view).ready.map(({ reward }) => reward)).toEqual(
    limits.map(([exp, stone]) => ({ exp, stone })),
  );
  for (const entry of regions) {
    if (entry.region % 2) entry.stone++;
    else entry.exp += 0.01;
  }
  const result = deriveAtlasAdvisor(view);
  expect(result.partial).toBe(true);
  expect(result.ready.map(({ reward }) => reward)).toEqual(
    routes.map(() => null),
  );
  regions[0] = { ...page(0, 3), exp: 2.5, stone: 3 };
  expect(deriveAtlasAdvisor(view).ready[0].reward).toEqual({
    exp: 2.5,
    stone: 3,
  });
});

test('each of the four stories counts cleared nodes once even when records share a getter', () => {
  let reads = 0;
  const cleared = {
    get clears() {
      if (++reads > 1) throw Error('duplicate read');
      return 2;
    },
  };
  const ids = [
    'ql_well',
    'ql_pavilion',
    'ql_cave',
    'ql_return',
    'cx_ruin',
    'cx_ember',
    'cx_legacy',
    'bm_stele',
    'bm_echo',
    'bm_oath',
    'wy_shrine',
    'wy_mist',
    'wy_pact',
  ];
  const nodes = Object.fromEntries(ids.map((id) => [id, cleared]));
  const report = deriveAtlasAdvisor({ ...world(), nodes });
  expect(reads).toBe(1);
  expect(report.encounters).toBe(4);
  expect(report.rows.map((row) => row.encounter?.done)).toEqual([
    4,
    3,
    3,
    3,
    undefined,
    undefined,
  ]);
});

test('standalone data cannot inject unvalidated internal pages or access flags', () => {
  const view = world();
  view.available[0] = false;
  const report = deriveAtlasAdvisor({
    ...view,
    get snapshot() {
      throw Error('untrusted snapshot');
    },
    get access() {
      throw Error('untrusted gates');
    },
  });
  expect(report.ready).toEqual([]);
  expect(report.found).toBe(10);
  expect(deriveAtlasAdvisor({ ...view, access: [true] }).ready).toEqual([]);
});

test('rejects corrupt counters, gates, node records and rewards without inventing zeroes', () => {
  for (const bad of [-1, Infinity, NaN, 2 ** 53, '2', {}, 1n]) {
    const report = deriveAtlasAdvisor({
      atlas: {
        regions: [
          { ...page(0, 3), exp: bad },
          { ...page(1, 3), stone: bad },
          { region: 2, found: bad },
          { ...page(3, 3), claimed: bad },
          { ...page(4, 3), claimable: bad },
          page(5, 3),
        ],
      },
      available: [true, true, bad, true, true, false],
      nodes: { cx_ruin: { clears: bad } },
    });
    expect(report.ready.map((row) => row.region)).toEqual([0, 1]);
    expect(report.rows.every((row) => row.reward === null)).toBe(true);
    expect(report.rows[2]).toMatchObject({ reached: null, found: null });
    expect(report.encounters).toBeNull();
    expect(report.rows[1].encounter).toBeNull();
  }
  const atlas = {
    regions: [
      { ...page(0, 3), stone: 0.1 },
      { region: 1, found: 3, claimable: true },
      { ...page(2, 2), claimable: true },
      { ...page(3, 3), claimed: true },
    ],
  };
  expect(deriveAtlasAdvisor({ atlas }).ready.map((row) => row.reward)).toEqual([
    null,
    null,
  ]);
});

test('rejects ambiguous pages, duplicate slots and IDs outside the region allowlist', () => {
  const wrong = page(2, 2);
  wrong.curios[2] = { id: 'shell', found: false };
  const duplicate = page(3, 2);
  duplicate.curios[2] = duplicate.curios[0];
  const corrupted = page(4, 0);
  corrupted.curios[0].found = 'false';
  for (const invalid of [
    { ...page(5, 3), region: '5' },
    { ...page(5, 3), region: null },
    { ...page(5, 3), id: null },
    { ...page(5, 3), id: '__proto__' },
    { ...page(5, 3), region: 6 },
    { ...page(5, 3), region: 1.5 },
    { ...page(5, 3), id: 'qinglan' },
    { ...page(5, 2), found: 3 },
    { region: 5, found: 4 },
    { region: 5, found: 2.5 },
  ]) {
    const regions = [
      page(0, 3),
      { id: 'qinglan', found: 2 },
      wrong,
      duplicate,
      corrupted,
      invalid,
    ];
    const report = deriveAtlasAdvisor({
      atlas: { regions },
      available: routes.map(() => true),
    });
    expect(report.ready).toEqual([]);
    expect(report.priority).toEqual([]);
    expect(
      report.rows.every((row) => row.found === null && !row.clues.length),
    ).toBe(true);
  }
});

test('reused page and slot objects stay ambiguous even with unstable IDs', () => {
  let pageReads = 0;
  let slotReads = 0;
  const copied = {
    ...page(0, 3),
    get id() {
      return ++pageReads === 1 ? 'qinglan' : 'chixia';
    },
  };
  const slot = {
    get id() {
      return ++slotReads === 1 ? 'ember' : 'sand';
    },
    found: true,
  };
  const regions = [
    copied,
    copied,
    { ...page(1, 3), curios: [slot, slot, { id: 'shard', found: true }] },
  ];
  const result = deriveAtlasAdvisor({ atlas: { regions } });
  expect(result.ready).toEqual([]);
  expect(result.rows[0].found).toBeNull();
  expect(result.rows[1].found).toBeNull();
  expect([pageReads, slotReads]).toEqual([1, 1]);
});

test('a slot cannot switch IDs between two regions on a second read', () => {
  let reads = 0;
  const slot = {
    get id() {
      return ++reads === 1 ? 'pine' : 'ember';
    },
    found: true,
  };
  const regions = [page(0, 3), page(1, 3)];
  for (const region of regions) region.curios[0] = slot;
  const report = deriveAtlasAdvisor({ atlas: { regions } });
  expect(reads).toBe(1);
  expect(report.ready).toEqual([]);
});

test('huge sparse arrays have bounded work and throwing fields invalidate only their own evidence', () => {
  const regions = new Array(2 ** 32 - 1);
  const curios = new Array(2 ** 32 - 1);
  let outside = 0;
  const trap = {
    get() {
      outside++;
      throw Error('out of bounds');
    },
  };
  Object.defineProperty(regions, 6, trap);
  Object.defineProperty(curios, 0, trap);
  regions[0] = { ...page(0, 3), curios };
  regions[1] = {
    ...page(1, 3),
    get claimed() {
      throw Error('invalid');
    },
  };
  regions[2] = {
    ...page(2, 3),
    get exp() {
      throw Error('unknown');
    },
  };
  Object.defineProperty(regions, 3, {
    get() {
      throw Error('unreadable page');
    },
  });
  regions[4] = page(4, 2);
  const report = deriveAtlasAdvisor({
    atlas: {
      regions,
      get found() {
        throw Error('unknown');
      },
    },
    available: [true, true, true, true, true, false],
    nodes: {
      get ql_well() {
        throw Error('bad record');
      },
    },
  });
  expect(outside).toBe(0);
  expect(report.partial).toBe(true);
  expect(report.ready.map((row) => [row.id, row.reward])).toEqual([
    ['beiming', null],
  ]);
  expect(report.priority[0].id).toBe('jiuyou');
  expect(report.rows[0].encounter).toBeNull();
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

function mount(child) {
  const root = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(root);
    else tree = create(root);
  });
  return tree.root;
}
const byId = (id) =>
  tree.root.findByProps({ 'data-testid': 'atlas-advisor-' + id });
const toggle = () => act(() => byId('toggle').props.onClick());
const text = () => JSON.stringify(tree.toJSON());

test('standalone advisor stays idle until opened, tracks new data and ignores unrelated parent renders', () => {
  const view = world();
  const derive = spyOn(advisor, 'deriveAtlasAdvisor');
  try {
    mount(<TravelAtlasAdvisorPanel {...view} />);
    expect(byId('toggle').props['aria-expanded']).toBe(false);
    const closed = byId('panel').props;
    mount(<TravelAtlasAdvisorPanel {...view} />);
    expect(byId('panel').props).toBe(closed);
    expect(derive).not.toHaveBeenCalled();
    toggle();
    const open = byId('report').props;
    mount(<TravelAtlasAdvisorPanel {...view} />);
    expect(byId('report').props).toBe(open);
    expect(derive).toHaveBeenCalledTimes(1);
    mount(<TravelAtlasAdvisorPanel {...view} activeRegion={1} />);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(text()).toContain('本次归来即可集齐');
    toggle();
    mount(<TravelAtlasAdvisorPanel {...world()} />);
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    derive.mockRestore();
  }
});

test('the scroll shares its one validated snapshot with the advisor, including after locale changes', async () => {
  const view = world();
  const repeated = [];
  const reads = new Set();
  function once(value, path) {
    if (!value || typeof value !== 'object') return value;
    return new Proxy(value, {
      get(target, key) {
        const name = path + '.' + String(key);
        if (reads.has(name)) {
          repeated.push(name);
          throw Error('read twice');
        }
        reads.add(name);
        return once(target[key], name);
      },
    });
  }
  const atlas = once(view.atlas, 'atlas');
  const nodes = once(view.nodes, 'nodes');
  const available = once(view.available, 'available');
  const root = mount(
    <TravelAtlasPanel atlas={atlas} nodes={nodes} available={available} />,
  );
  expect(reads.has('atlas.regions.0')).toBe(false);
  act(() => root.findByType('button').props.onClick());
  expect(reads.has('nodes.ql_well')).toBe(false);
  toggle();
  expect(text()).toContain('灵气 +0.125 · 灵石 +0');
  expect(text()).toContain('已完成奇遇');
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(text()).toContain('Atlas guide and milestones');
  expect(text()).not.toMatch(
    /wendao\.|[\u4e00-\u9fff]|undefined|NaN|Infinity|\{\{/,
  );
  expect(repeated).toEqual([]);
});

test('advice is read-only, preserves hidden curio details and explains the separate Guixu gate', () => {
  const view = world();
  view.available[4] = true;
  const item = view.atlas.regions[1].curios[2];
  item.name_key = item.source_key = item.story_key = 'private';
  const root = mount(<TravelAtlasAdvisorPanel {...view} />);
  toggle();
  expect(root.findAllByType('button')).toHaveLength(1);
  expect(
    root.findByProps({ id: byId('toggle').props['aria-controls'] }).props
      .hidden,
  ).toBe(false);
  expect(text()).toContain('退潮礁滩');
  expect(text()).toContain('炼虚');
  expect(text()).toContain('下一处待解锁 · 归墟海');
  expect(text()).not.toContain('第 6 章');
  expect(text()).toContain(zh.translation['wendao.atlas.shard.source']);
  expect(text()).not.toContain(zh.translation['wendao.atlas.shard.name']);
  expect(text()).not.toContain(zh.translation['wendao.atlas.shard.story']);
  expect(text()).not.toContain('private');
});
