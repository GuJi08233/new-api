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
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import zh from '../../../../i18n/locales/zh-CN.json';
import CollectionAdvisorPanel from './CollectionAdvisorPanel';
import * as advisor from './collection_advisor';
import {
  collectionAdvisorView,
  collectionCards,
  deriveCollectionAdvisor,
} from './collection_advisor';
import { getCodexText } from './text';

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const page = (hero) => (
  <I18nextProvider i18n={i18n}>
    <CollectionAdvisorPanel {...collectionAdvisorView({ hero })} />
  </I18nextProvider>
);
function text(node) {
  return typeof node === 'string' ? node : node.children.map(text).join('');
}

// Hero.CodexHubView from a fresh storehouse, including both sect dimensions.
const catalogue = [
  ['travel_atlas', 18],
  ['gazette', 14],
  ['affix_codex', 10],
  ['beast_bonds', 6],
  ['meridian', 24],
  ['dao_titles', 8],
  ['garden_almanac', 6],
  ['manuals', 3],
];
const hub = (values) => ({
  dimensions: catalogue.map(([key, total], index) =>
    Object.freeze({ key, total, collected: values[index] ?? 0 }),
  ),
});

test('博物总览按收录数加权，先四舍五入再定阶，缺口取刚好升档的最少项数', () => {
  for (const [collected, percent, rank, gap] of [
    [0, 0, 0, 22],
    [21, 24, 0, 1],
    [22, 25, 1, 23],
    [44, 49, 1, 1],
    [45, 51, 2, 22],
    [66, 74, 2, 1],
    [67, 75, 3, 22],
    [88, 99, 3, 1],
    [89, 100, 4, null],
  ]) {
    let left = collected;
    const values = catalogue.map(([, total]) => {
      const n = Math.min(left, total);
      left -= n;
      return n;
    });
    const { museum } = deriveCollectionAdvisor({
      hero: { codex_hub: hub(values) },
    });
    expect(museum).toMatchObject({
      collected,
      total: 89,
      percent,
      rank,
      partial: false,
    });
    expect(museum.next).toEqual(gap == null ? null : { rank: rank + 1, gap });
    if (!gap) expect(museum.hints).toEqual([]);
  }
});

test('按 Go 缺口百分比与目录次序排序，散修跳过宗门，奇闻按今日篇目位图去重', () => {
  const codex_hub = hub([9, 7, 5, 3, 24, 8, 5, 2]);
  const nodes = [1, 2, 3].map((chapter) => ({
    id: `c${chapter + 1}_arrive`,
    chapter,
  }));
  const info = { nodes };
  Object.freeze(codex_hub.dimensions.reverse());
  const hero = {
    realm: 3,
    nodes: Object.fromEntries(nodes.map(({ id }) => [id, { clears: 1 }])),
    identity: 'loose',
    codex_hub,
    cave: { den: 1, forge: 1 },
    gazette: { article_id: 'cloud_tea', mask: 254, read_today: false },
    affix_codex: {
      families: [
        { stat: 'ward', count: 0, rare: true },
        { stat: 'vigor', count: 0 },
      ],
    },
    beast_bonds: {
      bonds: [{ id: 'fox_aura', unlocked: false, progress: 0, target: 1 }],
    },
  };
  const report = deriveCollectionAdvisor({ hero, info }).museum;
  expect(report.rows.map((r) => r.key)).toEqual(catalogue.map(([key]) => key));
  expect(report.rows[6]).toMatchObject({
    collected: 5,
    total: 6,
    percent: 83,
    gap: 1,
  });
  expect(report.hints.map((r) => [r.key, r.detail])).toEqual([
    ['travel_atlas', undefined],
    ['gazette', 'cloud_tea'],
    ['affix_codex', 'vigor'],
  ]);
  const read = { ...hero, gazette: { ...hero.gazette, mask: 127 } };
  expect(
    deriveCollectionAdvisor({ hero: read, info }).museum.hints.map(
      (r) => r.key,
    ),
  ).toEqual(['travel_atlas', 'affix_codex', 'beast_bonds']);
  const master = { ...hero, identity: 'master' };
  const sect = {
    buildings: [
      { key: 'field', level: 7 },
      { key: 'hall', level: 7 },
    ],
  };
  expect(
    deriveCollectionAdvisor({ hero: master, info, sect }).museum.hints.map(
      (r) => r.key,
    ),
  ).toEqual(['garden_almanac', 'manuals', 'travel_atlas']);
});

test('洞府和历练来源只取能核实的条目，按境界、已开房间与当前进度筛选', () => {
  const specs = [
    { id: 'yangwei', min_realm: 3 },
    { id: 'ren', min_realm: 0 },
    { id: 'du', min_realm: 0 },
  ];
  const hero = {
    realm: 1,
    meridians: { ren: 3 },
    cave: { forge: 0, den: 0 },
    dao_titles: [
      { id: 'dao_pillar', target: 1, progress: 0, unlocked: false },
      { id: 'dao_evergreen', target: 30, progress: 0, unlocked: false },
    ],
    codex_hub: hub([18, 13, 9, 5, 3, 1]),
    gazette: { article_id: 'constructor', mask: 0, read_today: false },
  };
  const { museum } = deriveCollectionAdvisor({
    info: { journey: { meridian: { specs } } },
    hero,
  });
  expect(museum.hints.map((r) => [r.key, r.detail])).toEqual([
    ['meridian', 'du'],
    ['dao_titles', 'dao_evergreen'],
  ]);
});

test('五类仙途里程碑与八类博物进度分开，领取后条件回退仍完成，未领不计入长青', () => {
  const items = Object.keys(getCodexText((s) => s)).map((id, i) => ({
    id,
    claimed: i < 29,
    done: i >= 29,
  }));
  const report = deriveCollectionAdvisor({ hero: { achieves: { items } } });
  expect(report.museum).toBeNull();
  expect(report.achievements).toMatchObject({
    done: 50,
    total: 50,
    percent: 100,
    claimed: 29,
    evergreenGap: 1,
    pending: [],
    partial: false,
  });
  expect(
    report.achievements.rows.map((r) => [
      r.key,
      r.collected,
      r.total,
      r.percent,
    ]),
  ).toEqual([
    ['journey', 15, 15, 100],
    ['cave', 17, 17, 100],
    ['world', 6, 6, 100],
    ['sect', 8, 8, 100],
    ['abyss', 4, 4, 100],
  ]);
  items[29].claimed_at = 123;
  expect(
    deriveCollectionAdvisor({ hero: { achieves: { items } } }).achievements
      .evergreenGap,
  ).toBe(0);
});

test('精简成就快照不虚构缺项，节点、问心阶、星渊塔和宗门按开放情况排序', () => {
  const items = [
    { id: 'j_steps_10', progress: 9, target: 10 },
    { id: 'tower_floor_15', progress: 14, target: 15 },
    { id: 's_appoint_officer', progress: 0, target: 1 },
    { id: 'j_first_win', progress: 0, target: 1 },
    { id: 'j_first_win', progress: 0, target: 1 },
    { id: 'j_reseal', progress: 0, target: 1 },
    { id: 'j_steps_50', progress: 49, target: 50, claimed: true },
    { id: 'c_elixir_high', category: 'world', target: 5, progress: 4 },
    { id: '__proto__', target: 1, progress: 0 },
  ];
  const hero = {
    achieves: { items },
    realm: 0,
    open: ['c1_backhill'],
    identity: 'loose',
  };
  const report = deriveCollectionAdvisor({ hero }).achievements;
  expect(report.partial).toBe(true);
  expect(report.done).toBeNull();
  expect(report.pending.map((r) => r.id)).toEqual(['j_first_win']);
  const updated = {
    ...hero,
    steps_open: true,
    tower: { unlocked: true },
    identity: 'master',
    open: [],
  };
  expect(
    deriveCollectionAdvisor({
      hero: updated,
      sect: { disciples: [{ realm: 1 }] },
    }).achievements.pending.map((r) => r.id),
  ).toEqual(['tower_floor_15', 'j_steps_10', 's_appoint_officer']);
});

test('历练按已参悟副本逐张加伤，四件套叠加两档，双两件套不重复加上装备本身', () => {
  const cards = [
    { id: 'w_strike', up: true },
    { id: 'w_strike', up: true },
    { id: 'w_defend' },
  ];
  const equipped = {
    weapon_charm: { element: 0 },
    robe: { element: 0 },
    pendant: { element: 0 },
    boots: { element: 0 },
  };
  const { damage, equipment } = deriveCollectionAdvisor({
    hero: { cards, equip_summary: { equipped, total_mods: { damage: 100 } } },
  });
  expect(damage).toBe(2);
  expect(equipment).toEqual({
    sets: [{ element: 0, count: 4, gap: 0 }],
    mods: { damage: 24, pierce: 2, reach: 15 },
  });
  const equip = {
    sets: [
      { element: 2, count: 2, pieces: 2 },
      { element: 4, count: 2, pieces: 2 },
    ],
  };
  expect(
    deriveCollectionAdvisor({ hero: { sheet: { equip } } }).equipment,
  ).toEqual({
    sets: [
      { element: 2, count: 2, gap: 2 },
      { element: 4, count: 2, gap: 2 },
    ],
    mods: { focus: 8, regen: 25, vigor: 30, ward: 1 },
  });
});

test('万灵图鉴只认历史最高阶，灵狐不算五行，放生后保留永久羁绊，修行加成单列', () => {
  const dex = { baihu: 3, lu: 1, hu: 3, unknown: 3 };
  const { beasts } = deriveCollectionAdvisor({
    hero: {
      beast_dex: dex,
      beast_bonds: {
        current_active_ids: ['element_trio'],
        summary: { cultivate_pct: 2 },
      },
    },
  });
  expect(beasts).toMatchObject({
    ids: ['fox_aura', 'sage_chorus'],
    missing: ['gui', 'que', 'yuan'],
    mods: { damage: 10, focus: 6, vigor: 30 },
    power: 25,
    cultivation: 2,
  });
  expect(
    deriveCollectionAdvisor({ dex: { ...dex, gui: 1, yuan: 1, que: 1 } })
      .beasts,
  ).toMatchObject({
    missing: [],
    power: 55,
    mods: { vigor: 45, damage: 18, regen: 10, focus: 6 },
  });
});

test('折叠时派生调用为零，展开只读，收起后快照变化不计算，再展开读取最新进度', () => {
  const derive = spyOn(advisor, 'deriveCollectionAdvisor');
  const hero = {
    codex_hub: hub([9, 7, 5]),
    realm: 0,
    cave: { forge: 1 },
    cards: [{ id: 'w_strike', up: true }],
    beast_dex: { hu: 1 },
    cave_sanctum: { basin_bonus_pct: 6 },
    equip_summary: { sets: [{ element: 0, pieces: 2, count: 3 }] },
    achieves: {
      total: 50,
      done: 31,
      claimed: 29,
      items: [{ id: 'j_steps_50', progress: 49, target: 50 }],
    },
    steps_open: true,
  };
  try {
    act(() => {
      tree = create(page(null));
    });
    act(() => tree.update(page(hero)));
    const toggle = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props).toMatchObject({
      type: 'button',
      'aria-expanded': false,
    });
    expect(body.props.hidden).toBe(true);
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    const report = text(body);
    for (const label of [
      '21/89 · 24%',
      '升至「博闻强识」还差 1 项',
      '法宝词条图录',
      '历练伤害 +1%',
      '灵脉聚宝盆 · 洞天灵韵 +6%',
      '已穿 3 件，再穿 1 件可激活 4 件套',
      '九尾灵韵',
      '灵兽灵技威力 +10%',
      '已领取 29 项 · 可领取 2 项',
      '再领取 1 项图鉴奖励',
      '问心登顶 · 49/50',
    ])
      expect(report).toContain(label);
    act(() => toggle.props.onClick());
    act(() =>
      tree.update(page({ codex_hub: hub(catalogue.map(([, n]) => n)) })),
    );
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(2);
    expect(text(body)).toContain('八大图鉴已尽数点亮');
    expect(body.findAllByType('ol')).toHaveLength(0);
  } finally {
    derive.mockRestore();
  }
});

test('损坏或缺失数值不冒充完成，不在页面泄露未知 ID 或非有限数', () => {
  expect(deriveCollectionAdvisor(null)).toEqual({
    museum: null,
    achievements: null,
    equipment: null,
    basinBonus: null,
    beasts: null,
    damage: null,
  });
  act(() => {
    tree = create(page(null));
  });
  act(() => tree.root.findByType('button').props.onClick());
  for (const n of [
    -1,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '3',
    {},
    null,
  ]) {
    const hero = {
      codex_hub: {
        collected: n,
        total: 89,
        dimensions: [
          null,
          { key: 'manuals', total: 3, collected: n },
          { key: 'constructor' },
        ],
      },
      achieves: {
        done: n,
        claimed: n,
        items: [null, { id: 'j_first_win', progress: n, target: 1 }],
      },
      cards: [null, { id: 'w_strike', up: n }],
      open: ['c1_backhill'],
      beast_dex: { hu: n },
      beast_bonds: { power_pct: n },
      equip_summary: {
        sets: [null, { element: n, pieces: 2 }],
        set_mods: { vigor: n },
      },
    };
    const report = deriveCollectionAdvisor({ hero });
    expect(report.museum.rank).toBeUndefined();
    expect(report.achievements.pending).toEqual([]);
    expect(report.damage).toBe(0);
    expect(report.beasts.ids).toEqual([]);
    expect(report.equipment.mods).toEqual({});
    act(() => tree.update(page(hero)));
    expect(text(tree.root)).not.toMatch(
      /NaN|Infinity|constructor|undefined|\[object Object\]|博物宗师/,
    );
  }
});

test('超长快照只读长度，不遍历、不分配等长数组', () => {
  const huge = new Proxy(new Array(2 ** 30), {
    get(target, key) {
      if (key !== 'length') throw Error('unexpected read ' + String(key));
      return target.length;
    },
  });
  const hero = {
    cards: huge,
    cave_themes: huge,
    open: huge,
    nodes: {},
    realm: 2,
    gear_bag: huge,
    dao_titles: huge,
    affix_codex: { families: huge },
    codex_hub: { dimensions: huge },
    achieves: { items: huge },
    equip_summary: { sets: huge },
    beast_bonds: { active_ids: huge, bonds: huge },
  };
  const report = deriveCollectionAdvisor({
    hero,
    info: { meridian: { specs: huge }, nodes: huge },
    sect: { buildings: huge, disciples: huge },
  });
  expect(report.damage).toBeNull();
  expect(report.basinBonus).toBeNull();
  expect(report.museum.rows).toEqual([]);
  expect(report.achievements.pending).toEqual([]);
  expect(report.equipment.sets).toEqual([]);
  expect(report.beasts.ids).toEqual([]);
});

test('开宗不代表主殿达标，已集满当前地域、洞天与器室等级不足时不推荐锁定渠道', () => {
  const hero = {
    realm: 0,
    identity: 'master',
    cave: { forge: 1 },
    codex_hub: hub([3, 14, 10, 6, 24, 8, 6, 0]),
    achieves: {
      items: [
        { id: 'cave_themes', progress: 1, target: 3 },
        { id: 'w_five_regions', progress: 1, target: 5 },
        { id: 'gear_enchant', progress: 0, target: 1 },
      ],
    },
  };
  const report = deriveCollectionAdvisor({ hero });
  expect(report.museum.hints).toEqual([]);
  expect(report.achievements.pending).toEqual([]);
  const info = { nodes: [{ id: 'c2_arrive', chapter: 1 }] };
  const advanced = { ...hero, realm: 1, cave: { forge: 2 } };
  const beforeVisit = deriveCollectionAdvisor({
    info,
    hero: {
      ...advanced,
      nodes: { c2_arrive: { clears: 0 }, unknown: { clears: 1 } },
    },
  });
  expect(beforeVisit.museum.hints).toEqual([]);
  expect(beforeVisit.achievements.pending.map((r) => r.id)).toEqual([
    'cave_themes',
    'w_five_regions',
    'gear_enchant',
  ]);
  const unlocked = deriveCollectionAdvisor({
    info,
    hero: { ...advanced, nodes: { c2_arrive: { clears: 1 } } },
  });
  expect(unlocked.museum.hints.map((r) => r.key)).toEqual(['travel_atlas']);
});

test('功法坏行不挤占后续操作下标，精简功法保留原卡与参悟预览', () => {
  const upgrade = { id: 'w_defend', up: true };
  const source = Object.freeze([
    null,
    { id: '__proto__', up: true },
    Object.freeze({ id: 'w_strike', up: true, fx: [null, { k: 'dmg', n: 9 }] }),
    Object.freeze({ id: 'w_defend', rarity: 1, upgrade }),
  ]);
  const rows = collectionCards(source);
  expect(rows.slice(0, 2)).toEqual([null, null]);
  expect(rows[2]).toMatchObject({
    id: 'w_strike',
    up: true,
    fx: [{ k: 'dmg', n: 9 }],
  });
  expect(rows[3]).toMatchObject({ id: 'w_defend', rarity: 1, fx: [], upgrade });
  expect(deriveCollectionAdvisor({ cards: source }).damage).toBe(1);
  expect(collectionCards(null)).toEqual([]);
  expect(collectionCards(new Array(2 ** 30))).toEqual([]);
});

test('拒绝错配目标和未知道号，进度回退的已领项仍按完成统计', () => {
  const result = deriveCollectionAdvisor({
    hero: {
      steps_open: true,
      achieves: {
        items: [
          { id: 'j_steps_50', progress: 1, target: 1 },
          { id: 'j_steps_10', progress: 3, target: 4 },
          { id: 'c_element_set', progress: 2, target: 4, claimed_at: 100 },
        ],
      },
      dao_titles: [
        { id: 'dao_evergreen', target: 2, progress: 1, unlocked: false },
        { id: 'other', target: 1, progress: 0, unlocked: false },
      ],
      codex_hub: hub([18, 14, 10, 6, 24, 7, 6, 3]),
    },
  });
  expect(result.museum.hints).toEqual([]);
  expect(result.achievements.rows).toEqual([
    { key: 'cave', collected: 1, total: 17, percent: null },
  ]);
  expect(result.achievements.pending).toEqual([]);
  expect(result.achievements.evergreenGap).toBeNull();
});

test('旧档洞天灵韵只按不同的非默认主题计数，开宗条件不要求宗主令', () => {
  const hero = {
    identity: 'loose',
    realm: 2,
    cave_themes: ['qinglan', 'beiming', 'beiming', 'chixia', 'unknown'],
    achieves: { items: [{ id: 's_found_sect', progress: 0, target: 1 }] },
  };
  act(() => {
    tree = create(page(hero));
  });
  act(() => tree.root.findByType('button').props.onClick());
  const report = text(tree.root);
  expect(report).toContain('洞天灵韵 +6%');
  expect(report).toContain('修到金丹、攒够 1000 灵石可以开宗立派');
  expect(report).not.toContain('宗主令');
  expect(
    deriveCollectionAdvisor({
      themes: ['qinglan', 'chixia', 'beiming', 'wanyao', 'guixu'],
    }).basinBonus,
  ).toBe(12);
});

test('只推荐已开放的灵田品种和秘卷，主殿三级开启护山大阵和远征', () => {
  const hero = {
    identity: 'master',
    codex_hub: hub([18, 14, 10, 6, 24, 8, 5, 0]),
    achieves: {
      items: ['grand_array', 'expedition_clear'].map((id) => ({
        id,
        target: 1,
        progress: 0,
      })),
    },
  };
  for (const [level, hints] of [
    [2, []],
    [3, []],
    [4, ['manuals']],
    [6, ['manuals']],
    [7, ['garden_almanac', 'manuals']],
  ]) {
    const sect = {
      buildings: [
        { key: 'hall', level },
        { key: 'field', level },
      ],
    };
    const report = deriveCollectionAdvisor({ hero, sect });
    expect(report.museum.hints.map((r) => r.key)).toEqual(hints);
    expect(report.achievements.pending.map((r) => r.id)).toEqual(
      level < 3 ? [] : ['grand_array', 'expedition_clear'],
    );
  }
});

test('兽苑栏位和等级限制当前羁绊、进化与觉醒，永久五行圆满仍按历史收录', () => {
  const hero = {
    beast_dex: { baihu: 1, lu: 1, gui: 1, que: 1, yuan: 1 },
    beast_bonds: {
      bonds: [
        { id: 'element_full', target: 5, progress: 4, unlocked: false },
        { id: 'element_trio', target: 3, progress: 2, unlocked: false },
        { id: 'sacred_chorus', target: 2, progress: 1, unlocked: false },
      ],
    },
    codex_hub: hub([18, 14, 10, 1, 24, 8, 6, 3]),
    achieves: {
      items: ['c_beast_evolve', 'beast_awaken'].map((id) => ({
        id,
        progress: 0,
        target: 1,
      })),
    },
  };
  for (const [den, bond, achievements] of [
    [3, undefined, []],
    [4, 'sacred_chorus', ['c_beast_evolve']],
    [7, 'sacred_chorus', ['c_beast_evolve', 'beast_awaken']],
    [14, 'element_trio', ['c_beast_evolve', 'beast_awaken']],
  ]) {
    const report = deriveCollectionAdvisor({
      hero: { ...hero, cave: { den } },
    });
    expect(report.beasts.ids).toEqual(['element_trio', 'element_full']);
    expect(report.museum.hints.map((r) => r.detail)).toEqual(
      bond ? [bond] : [],
    );
    expect(report.achievements.pending.map((r) => r.id)).toEqual(achievements);
  }
  act(() => {
    tree = create(page(hero));
  });
  act(() => tree.root.findByType('button').props.onClick());
  expect(text(tree.root)).toContain(
    '满级兽苑只能容纳 4 只，无法同时养齐 5 种五行灵兽',
  );
  const full = deriveCollectionAdvisor({
    hero: { ...hero, codex_hub: hub(catalogue.map(([, total]) => total)) },
  });
  expect(full.museum.bondLimit).toBeNull();
});

test('蜕仙道号和里程碑需要 +5 灵宝，未到境界的经脉不推荐', () => {
  const hero = {
    realm: 0,
    cave: { forge: 1 },
    meridians: { ren: 3, du: 3 },
    codex_hub: hub([18, 14, 10, 6, 6, 7, 6, 3]),
    dao_titles: [{ id: 'dao_smith', progress: 0, target: 1, unlocked: false }],
    achieves: {
      items: [
        { id: 'meridian_master', progress: 6, target: 12 },
        { id: 'gear_ascend', progress: 0, target: 1 },
      ],
    },
    gear_bag: [
      { quality: 3, enhance: 4 },
      { quality: 2, enhance: 5 },
    ],
  };
  const info = {
    meridian: {
      specs: [
        { id: 'ren', min_realm: 0 },
        { id: 'du', min_realm: 0 },
        { id: 'chong', min_realm: 1 },
      ],
    },
  };
  const locked = deriveCollectionAdvisor({ hero, info });
  expect(locked.museum.hints).toEqual([]);
  expect(locked.achievements.pending).toEqual([]);
  const unlocked = deriveCollectionAdvisor({
    info,
    hero: { ...hero, realm: 1, gear_bag: [{ quality: 3, enhance: 5 }] },
  });
  expect(unlocked.museum.hints.map((r) => r.detail)).toEqual([
    'dao_smith',
    'chong',
  ]);
  expect(unlocked.achievements.pending.map((r) => r.id)).toEqual([
    'meridian_master',
    'gear_ascend',
  ]);
});
