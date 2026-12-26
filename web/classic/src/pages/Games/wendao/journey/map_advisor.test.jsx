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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import zh from '../../../../i18n/locales/zh-CN.json';
import * as advisor from './map_advisor';
import MapAdvisorPanel from './MapAdvisorPanel';
import { getNodeText } from './text';

const goSource = (file) =>
  readFileSync(
    join(import.meta.dir, '../../../../../../../pkg/wendao', file),
    'utf8',
  );

// Read the real dependency graph, including shared prerequisites, side
// branches and the two Guixu realm gates. Drops are tested separately below.
const journey = goSource('journey.go');
const break_keys = JSON.parse(
  '[' + journey.match(/var BreakKeys = .*?\{(.*?)\}/)[1] + ']',
);
const nodes = [];
for (const line of journey.split('var JourneyNodes =')[1].split('\n')) {
  const match = line.match(
    /(node|gather)\(("\w+"|StarEmperorID), (\d+), (?:Node(\w+), )?req\(([^)]*)\)/,
  );
  if (!match) continue;
  const [, , id, chapter, kind, requires] = match;
  const key = line.match(/BreakKeys\[(\d+)\]/);
  nodes.push({
    id:
      id === 'StarEmperorID'
        ? journey.match(/StarEmperorID\s+= "(\w+)"/)[1]
        : JSON.parse(id),
    chapter: Number(chapter),
    kind: kind?.toLowerCase() ?? 'gather',
    requires: JSON.parse('[' + requires + ']'),
    side: line.match(/onSide\("(\w+)"/)?.[1],
    key: key && break_keys[key[1]],
  });
}
const info = {
  chapters: Number(journey.match(/Chapters = (\d+)/)[1]),
  steps_unlock: goSource('steps.go').match(/StepsUnlock = "(\w+)"/)[1],
  nodes,
  break_keys,
  companion_max: 2,
  max_potion_stack: 9,
  sect: { path: { found_realm: 2, found_cost: 1000 } },
};
const start = {
  identity: 'loose',
  realm: 0,
  layer: 1,
  need: 100,
  exp: 0,
  nodes: {},
  keys: {},
  open: ['c1_oath'],
  break_chance: [80, 95],
  repeats_left: 10,
  companions: [],
};
const cleared = (ids) =>
  Object.fromEntries(ids.map((id) => [id, { clears: 1 }]));
const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
function render(hero, rules = info, extra = {}) {
  const view = advisor.mapAdvisorView({ hero, info: rules, ...extra });
  const panel = (
    <I18nextProvider i18n={i18n}>
      <MapAdvisorPanel {...view} />
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(panel);
    else tree = create(panel);
  });
}
const toggle = () => act(() => tree.root.findByType('button').props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('Go JourneyNodes · new hero counts each required branch once, skips optional gathers and separates side stories', () => {
  expect(nodes.map((n) => n.id).sort()).toEqual(
    Object.keys(getNodeText((s) => s)).sort(),
  );
  const report = advisor.deriveMapAdvisor({
    info,
    hero: start,
    res: { stone: 200 },
  });
  expect(report.chapters.map((ch) => ch.total)).toEqual([12, 11, 10, 11, 11]);
  expect(report.pending).toBe(nodes.length);
  expect(report.openFirst).toBe(1);
  expect(report.goal).toMatchObject({
    realm: 0,
    layer: 1,
    gap: 100,
    remaining: 1620,
    key: 'foundation_dew',
    held: 0,
    source: 'c1_boss',
    ready: false,
    route: { steps: 10, next: 'c1_oath' },
  });
  expect(report.priority).toMatchObject({
    id: 'c1_chief',
    steps: 5,
    next: 'c1_oath',
  });
  expect(report.milestones).toMatchObject([
    { kind: 'weekly', target: 'c1_boss', steps: 10 },
    { kind: 'steps', target: 'c5_epilogue', steps: 50, realms: 4 },
    { kind: 'companion', side: 'qinghe', steps: 11 },
    { kind: 'travel', region: 'chixia', steps: 12, realms: 1 },
  ]);
  expect(report.founding).toEqual({ realms: 2, stone: 800 });
});

test('Go ExpNeed · all realms, fractional cultivation, layer carry and cap', () => {
  const content = goSource('content.go');
  const multipliers = JSON.parse(
    '[' + content.match(/var realmExp = .*?\{(.*?)\}/)[1] + ']',
  );
  const [, base, growth] = content.match(
    /math\.Round\((\d+) \* realmExp\[r\] \* \(1 \+ ([\d.]+)\*float64\(layer-1\)\)\)/,
  );
  const maxLayer = Number(content.match(/MaxLayer = (\d+)/)[1]);
  const maxRealm = Number(content.match(/MaxRealm = (\d+)/)[1]);
  expect(break_keys.length).toBe(maxRealm);
  for (const [realm, factor] of multipliers.entries()) {
    let total = 0;
    for (let layer = maxLayer; layer > 0; layer--) {
      const need = Math.round(
        Number(base) * factor * (1 + Number(growth) * (layer - 1)),
      );
      total += need;
      const hero = { realm, layer, exp: 0.5, keys: {} };
      const { goal } = advisor.deriveMapAdvisor({ hero, info });
      expect(goal.gap).toBe(need - 0.5);
      expect(goal.capped).toBe(realm === maxRealm);
      if (!goal.capped) {
        expect(goal.remaining).toBe(total - 0.5);
        expect(goal.key).toBe(break_keys[realm]);
        expect(goal.source).toBe(nodes.find((n) => n.key === goal.key).id);
      }
    }
  }
});

test('breakthrough needs a full ninth layer and one key, never a pill or a resource balance', () => {
  const hero = {
    ...start,
    layer: 9,
    exp: 260,
    need: 260,
    open: ['c1_boss'],
    break_key_node: 'c1_boss',
  };
  const derive = (changes) =>
    advisor.deriveMapAdvisor({
      info,
      hero: { ...hero, ...changes },
      pills: {},
      res: {},
    });
  expect(derive({}).goal.ready).toBe(false);
  const keys = { foundation_dew: 1 };
  expect(derive({ keys, exp: 259.75 }).goal).toMatchObject({
    ready: false,
    gap: 0.25,
  });
  expect(derive({ keys }).goal).toMatchObject({
    ready: true,
    pills: 0,
    held: 1,
    remaining: 0,
  });
  expect(derive({ nodes: cleared(['c1_boss']) }).goal).toMatchObject({
    ready: false,
    spent: true,
    route: null,
  });
  expect(derive({ keys: { foundation_dew: -1 } }).goal.ready).toBe(false);
});

test('Guixu travel unlocks at the tide or Void Refining, distinct from the two key bosses and final realm', () => {
  const main = cleared(nodes.filter((n) => !n.side).map((n) => n.id));
  const report = (realm, ids = []) =>
    advisor.deriveMapAdvisor({
      info,
      hero: {
        realm,
        layer: 1,
        exp: 0,
        keys: {},
        nodes: { ...main, ...cleared(ids) },
      },
    });
  expect(report(4).milestones).toMatchObject([
    { kind: 'weekly', steps: 0 },
    { kind: 'steps', steps: 0 },
    { kind: 'travel', region: 'guixu', steps: 2, alternate: 5 },
  ]);
  expect(report(4).goal).toMatchObject({
    source: 'gx_warden',
    route: { steps: 4 },
  });
  expect(
    report(4, ['gx_tide']).milestones.some((m) => m.kind === 'travel'),
  ).toBe(false);
  const deep = report(5, ['gx_stele']);
  expect(deep.milestones.some((m) => m.kind === 'travel')).toBe(false);
  expect(deep.goal).toMatchObject({ source: 'gx_throne', route: { steps: 3 } });
  expect(deep.priority).toMatchObject({
    id: 'gx_leviathan',
    next: 'gx_trench',
  });
  const summit = {
    realm: 6,
    layer: 9,
    exp: 1170000,
    nodes: cleared(nodes.map((n) => n.id)),
  };
  const done = advisor.deriveMapAdvisor({ info, hero: summit });
  expect(done.goal).toMatchObject({ full: true, capped: true });
  expect(done.goal.key).toBeUndefined();
  expect(done.priority).toBeNull();
  expect(done.pending).toBe(0);
  expect(done.yields).toEqual([]);
  render(summit);
  toggle();
  expect(text(tree.root)).toContain('已达最高境界');
  expect(text(tree.root)).toContain('所有节点均已首通');
  expect(text(tree.root)).not.toMatch(/破境丹|undefined|NaN/);
});

const dropNodes = [
  {
    id: 'c1_backhill',
    kind: 'combat',
    exp: 40,
    first: { stone: 40 },
    repeat: { stone: 10 },
    potions: ['heal'],
  },
  {
    id: 'c1_herbs',
    kind: 'gather',
    exp: 15,
    first: { herb: 60 },
    repeat: { herb: 60 },
  },
  {
    id: 'c1_chief',
    kind: 'elite',
    exp: 100,
    first: { stone: 120, ore: 30 },
    repeat: { stone: 30, ore: 8 },
  },
  {
    id: 'c1_boss',
    kind: 'boss',
    exp: 250,
    first: { stone: 300, herb: 150, ore: 80 },
    repeat: { stone: 60, herb: 30, ore: 15 },
  },
  {
    id: 'qh_herb',
    kind: 'story',
    side: 'qinghe',
    options: [{ key: 'sect', pills: { peiyuan: 2 } }],
  },
].map((n) => ({ chapter: 0, ...n }));
const dropInfo = { ...info, nodes: dropNodes };
const snapshot = {
  ...start,
  open: ['c1_backhill', 'c1_herbs', 'c1_chief', 'qh_herb'],
  nodes: cleared(['c1_herbs', 'c1_chief']),
  ready: { c1_herbs: 1234 },
  repeats_left: 1,
};

test('only eligible high yields · separate first, repeat, option, capped potion, cooldown and exhausted daily quota', () => {
  const report = (changes = {}, readyThrough = 1234) =>
    advisor.deriveMapAdvisor({
      info: dropInfo,
      hero: { ...snapshot, ...changes },
      readyThrough,
      res: { ore: 4 },
    });
  const drops = report();
  expect(drops.yields).toMatchObject([
    {
      key: 'exp',
      first: { id: 'c1_backhill', amount: 40 },
      repeat: { id: 'c1_chief', amount: 50 },
    },
    {
      key: 'stone',
      first: { id: 'c1_backhill', amount: 40 },
      repeat: { id: 'c1_chief', amount: 30 },
    },
    { key: 'herb', first: null, repeat: { id: 'c1_herbs', amount: 60 } },
    {
      key: 'ore',
      stock: 4,
      first: null,
      repeat: { id: 'c1_chief', amount: 8 },
    },
  ]);
  expect(drops.items).toEqual([
    { id: 'c1_backhill', potions: ['heal'] },
    { id: 'qh_herb', option: 'sect', rewards: [{ key: 'peiyuan', amount: 2 }] },
  ]);
  expect(report({}, 1233).yields.map((r) => r.key)).not.toContain('herb');
  expect(report({ potions: { heal: 9 } }).items).toHaveLength(1);
  for (const changes of [{ travel: {} }, { meditation: {} }]) {
    expect(report(changes).yields[0].repeat).toEqual({
      id: 'c1_herbs',
      amount: 7.5,
    });
  }
  expect(report({ battle: {} }).yields).toEqual([]);
  const atLimit = report({ layer: 9, need: 260, exp: 259.5 });
  expect(atLimit.yields[0]).toMatchObject({
    key: 'exp',
    first: { amount: 0.5 },
    repeat: { amount: 0.5 },
  });
  expect(
    report({ layer: 9, need: 260, exp: 260 }).yields.map((r) => r.key),
  ).not.toContain('exp');
  expect(report({ repeats_left: 0 }).yields).toMatchObject([
    { key: 'exp', repeat: { id: 'c1_chief', amount: 50 } },
    { key: 'stone', repeat: null },
  ]);
  expect(report({ open: ['c1_boss', 'c1_backhill'] }).priority.id).toBe(
    'c1_boss',
  );
});

test('essence follows regional quest and Star Emperor first clears only', () => {
  const ids = ['cx_legacy', 'bm_oath', 'wy_pact', 'gx_star_emperor'];
  const rules = {
    nodes: nodes.map((n) =>
      n.id === 'gx_star_emperor' ? { ...n, first_essence: 200 } : n,
    ),
  };
  for (const [index, amount] of [25, 35, 45, 200].entries()) {
    const id = ids[index];
    const hero = { realm: 6, layer: 1, open: [id], essence: 42 };
    const { yields } = advisor.deriveMapAdvisor({ hero, info: rules });
    expect(yields).toEqual([
      { key: 'essence', stock: 42, first: { id, amount }, repeat: null },
    ]);
    expect(
      advisor.deriveMapAdvisor({
        hero: { ...hero, nodes: cleared([id]) },
        info: rules,
      }).yields,
    ).toEqual([]);
  }
});

test('collapsed mount, updates and re-collapse make zero derivation calls and the disclosure is the only action', () => {
  const derive = spyOn(advisor, 'deriveMapAdvisor');
  try {
    render(start);
    render(snapshot, dropInfo, { pills: { break: 2 } });
    const button = tree.root.findByType('button');
    expect(button.props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(0);
    toggle();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(button.props['aria-expanded']).toBe(true);
    expect(
      tree.root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
    ).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(text(tree.root)).toContain('破境丹可选 · 库存 2');
    expect(text(tree.root)).toContain('带回宗门丹房 → 培元丹 ×2');
    expect(text(tree.root)).toContain('后山异动 → 疗伤丹');
    toggle();
    render(start);
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    derive.mockRestore();
  }
});

test('short snapshots, invalid fields, duplicate IDs, cycles and oversized arrays never fabricate a route or unsafe text', () => {
  expect(advisor.deriveMapAdvisor(null)).toBeNull();
  render(null, null);
  toggle();
  for (const invalid of [
    null,
    -1,
    1.5,
    NaN,
    Infinity,
    '1',
    { toString: null },
  ]) {
    render(
      { realm: invalid, layer: invalid, exp: invalid },
      { nodes: [invalid] },
    );
    expect(text(tree.root)).toContain('进度信息不全');
    render({
      ...start,
      layer: invalid,
      exp: invalid,
      companions: [invalid],
      keys: invalid,
    });
    expect(text(tree.root)).not.toMatch(
      /undefined|NaN|Infinity|\[object Object\]/,
    );
  }
  const huge = new Array(1000000);
  huge[0] = {
    id: 'c1_boss',
    chapter: 0,
    kind: 'boss',
    requires: ['c1_boss'],
    key: 'foundation_dew',
  };
  huge[1] = huge[0];
  huge[2] = { ...huge[0], id: 'constructor' };
  huge[3] = { ...dropNodes[0], options: huge, potions: huge, requires: huge };
  Object.defineProperty(huge, 999999, {
    get() {
      throw Error('unbounded traversal');
    },
  });
  Object.freeze(huge);
  const broken = {
    ...start,
    companions: huge,
    open: ['c1_backhill'],
    nodes: { c1_boss: { clears: -1 } },
  };
  const rules = { ...info, nodes: huge };
  const report = advisor.deriveMapAdvisor({ info: rules, hero: broken });
  expect(report.pending).toBe(2);
  expect(report.goal.route).toBeNull();
  expect(report.priority).toBeNull();
  render(broken, rules);
  expect(text(tree.root)).not.toMatch(/undefined|NaN|Infinity|constructor/);
  render({ realm: 0, nodes: {} }, { nodes: [dropNodes[0]] });
  expect(text(tree.root)).toContain('进度信息不全');
});

test('last main boss gates weekly trials, only ready disciples count and ending a side story never joins the roster', () => {
  const hero = {
    realm: 4,
    layer: 2,
    nodes: cleared(['c5_taixu', 'lm_tomb', 'qh_cure']),
    companions: [
      null,
      { id: 1, ready: false },
      { id: 2, ready: true },
      { id: 2, ready: true },
    ],
  };
  const before = advisor.deriveMapAdvisor({ info, hero });
  expect(
    before.milestones.find((m) => m.kind === 'weekly').steps,
  ).toBeGreaterThan(0);
  expect(before.companions).toBe(1);
  const after = advisor.deriveMapAdvisor({
    info,
    hero: { ...hero, nodes: cleared(['c5_boss']) },
  });
  expect(after.milestones.find((m) => m.kind === 'weekly').steps).toBe(0);
});

test('malformed reward quantities and breakthrough data cannot reach labels or produce a false ready state', () => {
  const invalid = [NaN, Infinity, -1, 0.25, Number.MAX_SAFE_INTEGER + 1];
  const rules = {
    ...info,
    nodes: invalid.map((bad, i) => ({
      ...dropNodes[i],
      exp: bad,
      first: { stone: bad, herb: bad, ore: bad },
      first_essence: bad,
      options: [{ key: 'sect', pills: { break: bad } }],
    })),
  };
  for (const bad of invalid) {
    const hero = {
      ...start,
      open: dropNodes.map((n) => n.id),
      layer: 9,
      need: 260,
      exp: 260,
      keys: { foundation_dew: bad },
      break_chance: [bad, bad],
      pills: { break: bad },
      companions: [{ id: bad, ready: true }],
      repeats_left: bad,
    };
    const report = advisor.deriveMapAdvisor({ info: rules, hero });
    expect(report.goal.ready).toBe(false);
    expect(report.companions).toBe(0);
    expect(report.yields).toEqual([]);
    render(hero, rules);
    if (!tree.root.findByType('button').props['aria-expanded']) toggle();
    expect(text(tree.root)).not.toMatch(
      /undefined|NaN|Infinity|突破条件已满足/,
    );
  }
});

test('Go JourneyNodes · every base reward and repeat cost, including the shared daily limit', () => {
  const growth = JSON.parse(
    '[' + goSource('content.go').match(/var realmExp = .*?\{(.*?)\}/)[1] + ']',
  );
  const baseExp = Object.fromEntries(
    [
      ...journey
        .match(/var nodeExp = .*?\{(.*?)\}/)[1]
        .matchAll(/Node(\w+): (\d+)/g),
    ].map(([, kind, amount]) => [kind.toLowerCase(), Number(amount)]),
  );
  const lines = journey
    .split('var JourneyNodes =')[1]
    .split('\n')
    .filter((line) => /(?:node|gather)\((?:"\w+"|StarEmperorID),/.test(line));
  expect(lines).toHaveLength(nodes.length);
  for (const [i, node] of nodes.entries()) {
    const costs = [...lines[i].matchAll(/Cost\{([^}]*)\}/g)].map(([, cost]) =>
      Object.fromEntries(
        [...cost.matchAll(/(\w+): (\d+)/g)].map(([, key, n]) => [
          key.toLowerCase(),
          Number(n),
        ]),
      ),
    );
    const first = costs[0];
    const repeat = node.kind === 'gather' ? first : costs[1];
    const exp = baseExp[node.kind] * growth[node.chapter];
    const rule = { ...node, first, repeat, exp };
    const rewards = (done, left) => {
      const report = advisor.deriveMapAdvisor({
        info: { nodes: [rule] },
        hero: {
          realm: node.chapter,
          layer: 1,
          exp: 0,
          open: [node.id],
          nodes: done ? cleared([node.id]) : {},
          repeats_left: left,
        },
      });
      const type = done ? 'repeat' : 'first';
      return Object.fromEntries(
        report.yields
          .filter((row) => row.key !== 'essence')
          .map((row) => [row.key, row[type].amount]),
      );
    };
    expect(rewards(false, 0), node.id).toEqual({
      ...first,
      ...(exp ? { exp } : {}),
    });
    const half = exp ? { exp: exp / 2 } : {};
    expect(rewards(true, 1), node.id).toEqual({ ...repeat, ...half });
    expect(rewards(true, 0), node.id).toEqual(half);
  }
});

test('first clear items, permanent relics and the Star Emperor guarantee stay separate from repeat gear', () => {
  const boss = {
    ...dropNodes[3],
    relic: 'jade',
    key: 'foundation_dew',
  };
  const rules = { ...info, nodes: [boss] };
  const hero = { ...start, open: [boss.id], repeats_left: 0 };
  const first = advisor.deriveMapAdvisor({ hero, info: rules });
  expect(first.items).toEqual([
    { id: boss.id, relic: 'jade' },
    { id: boss.id, key: 'foundation_dew' },
  ]);
  expect(
    advisor.deriveMapAdvisor({
      hero: { ...hero, relics: ['jade'] },
      info: rules,
    }).items,
  ).toEqual([{ id: boss.id, key: 'foundation_dew' }]);
  const repeated = advisor.deriveMapAdvisor({
    hero: { ...hero, nodes: cleared([boss.id]) },
    info: rules,
  });
  expect(repeated.items).toEqual([]);
  expect(repeated.gear).toEqual({ elite: 60, boss: 100, fullBag: false });
  const emperor = {
    ...nodes.find((n) => n.id === 'gx_star_emperor'),
    first_essence: Number(
      journey.match(/StarEmperorFirstEssence\s+= (\d+)/)[1],
    ),
    first_gear_min_quality: Number(
      journey.match(/StarEmperorFirstMinQuality\s+= (\d+)/)[1],
    ),
  };
  render(
    {
      realm: 6,
      layer: 9,
      exp: 1170000,
      open: [emperor.id],
      gear_bag: Array(40),
    },
    { nodes: [emperor], equip: { max_bag: 40 } },
  );
  toggle();
  expect(text(tree.root)).toContain('保底灵宝或以上');
  expect(text(tree.root)).toContain('行囊已满');
  expect(text(tree.root)).toContain('+200');
});

test('conflicting flags, stale keys and invalid counts cannot grant a breakthrough or a resource repeat', () => {
  const hero = {
    ...start,
    layer: 9,
    exp: 260,
    bottleneck: true,
    keys: { foundation_dew: 1 },
  };
  const goal = (fields) =>
    advisor.deriveMapAdvisor({ info, hero: { ...hero, ...fields } }).goal;
  for (const exp of [null, -1, 259.9, 261, 1e50, Infinity, NaN, '260']) {
    expect(goal({ exp, need: 1 }).ready).toBe(false);
  }
  expect(goal({ exp: undefined }).ready).toBe(true);
  expect(goal({ break_key: 'core_fire', keys: { core_fire: 1 } }).ready).toBe(
    false,
  );
  expect(goal({ battle: {} }).ready).toBe(false);
  expect(goal({ travel: {} }).ready).toBe(true);
  const duringDuel = advisor.deriveMapAdvisor({
    dueling: true,
    info: dropInfo,
    hero: { ...snapshot, identity: 'disciple', repeats_left: 11 },
    readyThrough: 1234,
  });
  expect(duringDuel.founding).toBeNull();
  expect(duringDuel.repeats).toBeNull();
  expect(duringDuel.yields).toMatchObject([
    { key: 'exp', repeat: { id: 'c1_herbs', amount: 7.5 } },
  ]);
  expect(duringDuel.gear).toBeNull();
});

test('wide shared routes keep distinct ancestors, unlock gates and late ready disciples', () => {
  const graph = Array.from({ length: 256 }, (_, i) => ({
    id: 'stage_' + i,
    chapter: 0,
    kind: i ? 'elite' : 'story',
    requires: i ? ['stage_' + (i - 1)] : [],
  }));
  graph[128].requires = ['stage_63'];
  graph[255] = {
    ...graph[255],
    kind: 'boss',
    key: break_keys[0],
    requires: ['stage_127', 'stage_254'],
  };
  const report = advisor.deriveMapAdvisor({
    info: { ...info, nodes: graph },
    hero: {
      ...start,
      open: ['stage_0'],
      companions: graph.map((_, i) => ({ id: i + 1, ready: i >= 253 })),
    },
  });
  expect(report.goal.route).toMatchObject({ steps: 256, next: 'stage_0' });
  expect(report.priority).toMatchObject({
    id: 'stage_1',
    steps: 2,
    onRoute: true,
  });
  expect(report.companions).toBe(2);
});

test('only real chapter gates count, including in abbreviated rule tables', () => {
  const fake = {
    id: 'c6_fake',
    chapter: 5,
    kind: 'boss',
    first: { stone: 100 },
    requires: [],
  };
  const taixu = nodes.find((node) => node.id === 'c5_taixu');
  const report = advisor.deriveMapAdvisor({
    info: { nodes: [taixu, fake] },
    hero: {
      realm: 6,
      layer: 1,
      exp: 0,
      nodes: cleared(['c5_taixu']),
      open: [fake.id],
    },
  });
  expect(report.chapters).toEqual([{ chapter: 4, total: 1, done: 1 }]);
  expect(report.yields).toEqual([]);
  expect(report.milestones.find((m) => m.kind === 'weekly').steps).not.toBe(0);
  expect(report.founding).toBeNull();
});

test('Go main bosses, companion entries and travel gates stay independent of chapter and side progress', () => {
  const report = (realm, ids) =>
    advisor.deriveMapAdvisor({
      info,
      hero: { realm, layer: 1, exp: 0, nodes: cleared(ids) },
    });
  const gate = (report, kind) => report.milestones.find((m) => m.kind === kind);
  for (let chapter = 0; chapter < info.chapters; chapter++) {
    const main = nodes.filter((n) => n.chapter === chapter && !n.side);
    const lastBoss = main.filter((n) => n.kind === 'boss').at(-1);
    expect(gate(report(chapter, [lastBoss.id]), 'weekly').steps).toBe(0);
    expect(gate(report(chapter, [lastBoss.id]), 'steps').steps).toBeGreaterThan(
      0,
    );
  }
  expect(gate(report(0, ['c1_boss']), 'companion')).toMatchObject({
    side: 'qinghe',
    target: 'c1_rift',
    steps: 1,
  });
  expect(gate(report(1, ['c1_rift', 'c2_boss']), 'companion')).toMatchObject({
    side: 'linmu',
    target: 'c2_epilogue',
    steps: 1,
  });
  expect(gate(report(1, ['c1_rift']), 'travel')).toMatchObject({
    region: 'chixia',
    steps: 1,
    realms: 0,
  });
  expect(gate(report(1, ['lm_letter']), 'travel')).toMatchObject({
    region: 'beiming',
    realms: 1,
  });
});

test('a truncated snapshot never claims complete progress or drops from malformed records', () => {
  const hero = {
    ...start,
    nodes: cleared(['c1_backhill']),
    open: ['c1_backhill'],
  };
  const rules = { nodes: [dropNodes[0]] };
  render(hero, rules);
  toggle();
  expect(text(tree.root)).not.toContain('所有节点均已首通');
  for (const clears of [NaN, Infinity, -1, 1.5, '1']) {
    const broken = { ...hero, nodes: { c1_backhill: { clears } } };
    expect(
      advisor.deriveMapAdvisor({ info: rules, hero: broken }).yields,
    ).toEqual([]);
    render(broken, rules);
    expect(text(tree.root)).not.toMatch(/undefined|NaN|Infinity/);
  }
});
