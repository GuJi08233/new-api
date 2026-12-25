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
import { afterEach, beforeAll, expect, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../../pkg/wendao/testdata/talisman_codex.json';
import combat from '../../../../../../../pkg/doufa/content.json';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext, useWendaoNow } from '../context';
import TalismanCodexPanel from './TalismanCodexPanel';
import {
  deriveTalismanCodex,
  rankTalismans,
  talismanView,
} from './talisman_codex';

// Keep a small subset for deterministic ordering and isolate the ward
// threshold by removing the elixir from the unmodified Go snapshot.
const rules = {
  ...golden.rules,
  nodes: golden.rules.nodes.filter((node) => node.relic === 'crystal'),
};
const hero = {
  ...golden.hero,
  identity: 'loose',
  relics: ['iron_plate', 'whetstone', 'jade'],
  worn: ['iron_plate', 'whetstone'],
  bless: { iron_plate: 30, whetstone: 10 },
  buffs: {},
  fight_mods: { damage: 25, haste: 20, focus: 10, vigor: 10 },
  nodes: { gx_warden: { clears: 1 }, gx_throne: { clears: 0 } },
};
const { res, rare } = golden;
const snapshot = { hero, res, rare, rules };
const view = talismanView(snapshot);
const byName = (plans, id) => plans.find((item) => item.id === id);

test('Go HeroView, journey and sect snapshots preserve every unlock source, passive and forge price', () => {
  const { relics, weapons, skills } = deriveTalismanCodex(golden);
  expect(relics).toHaveLength(golden.rules.nodes.length + 1);
  for (const node of golden.rules.nodes) {
    expect(byName(relics, node.relic)).toMatchObject({
      source: node.id,
      kind: golden.rules.refine.kinds[node.relic] ?? 'vital',
      owned: golden.hero.relics.includes(node.relic),
    });
  }
  for (const bonus of golden.hero.relic_bonuses) {
    expect(byName(relics, bonus.id)).toMatchObject({
      active: true,
      level: bonus.level,
      kind: bonus.refine_kind,
      current: bonus.strength ?? bonus.hp ?? bonus.block ?? 0,
      passive: bonus.mods,
    });
  }
  const iron = byName(relics, 'iron_plate');
  expect(iron.next).toMatchObject({
    chance: 90,
    attempts: 2,
    gain: { ward: 0, vigor: 2 },
    withForge: null,
  });
  expect(iron.path[1].withForge.items.map((i) => i.need)).toEqual([
    8404, 5221, 2,
  ]);
  expect(iron.full.withForge.items.map((i) => i.need)).toEqual([
    85610, 54918, 3, 2,
  ]);
  expect(iron.maxUpgrades).toBe(1);
  expect(byName(weapons, 'whip')).toMatchObject({
    gate: true,
    trade: { coverage: 1 },
  });
  expect(byName(skills, 'sword_rain').gate).toBe(false);
  for (const sect of golden.sects) {
    for (const good of sect.goods) {
      if (!/^(arm|skill)_/.test(good.id)) continue;
      const plans = good.id.startsWith('arm_') ? weapons : skills;
      const plan = byName(plans, good.id.slice(good.id.indexOf('_') + 1));
      expect(plan.sources).toContainEqual({
        sect: sect.id,
        rank: good.rank,
        merit: good.merit,
        eligible: sect.id === 'wanhua' && good.rank <= 1,
      });
    }
  }
});

test('all ten Go ranks price each attempt consistently across paths and reset blessing after success', () => {
  const { relics } = deriveTalismanCodex({
    ...golden,
    hero: { ...golden.hero, refine: {}, bless: {}, cave: { forge: 14 } },
  });
  for (const plan of relics) {
    expect(
      plan.path.map((step) => ({
        level: step.level,
        cost: step.attempt,
        chance: step.chance,
        attempts: step.attempts,
      })),
    ).toEqual(
      golden.rules.refine.steps.map(({ level, cost, rare, chance }) => ({
        level,
        cost: rare ? { ...cost, [rare]: 1 } : cost,
        chance,
        attempts: [1, 1, 1, 2, 3, 4, 5, 6, 7, 8][level - 1],
      })),
    );
    expect(plan.full.delta).toBe({ guard: 20, edge: 2, vital: 30 }[plan.kind]);
    expect(plan.full.total.items.map((i) => i.need)).toEqual([
      14371, 7186, 3, 2,
    ]);
  }
  const final = deriveTalismanCodex({
    ...view,
    levels: { jade: 9 },
    blessings: { jade: 70 },
  });
  expect(byName(final.relics, 'jade').next).toMatchObject({
    chance: 100,
    attempts: 1,
  });
});

test('all Go weapon and skill specs apply fire and cast rounding to the saved expedition stats', () => {
  const { weapons, skills } = deriveTalismanCodex(golden);
  const spells = { ...combat.skills };
  for (const cls of Object.values(combat.classes))
    spells[cls.skill.kind] = cls.skill;
  for (const [plans, specs, reduction, floor] of [
    [weapons, combat.weapons, 6, 4],
    [skills, spells, 0, 0],
  ]) {
    expect(plans.map((p) => p.id).sort()).toEqual(Object.keys(specs).sort());
    for (const [id, spec] of Object.entries(specs)) {
      expect(byName(plans, id).stats).toEqual({
        damage: Math.trunc(((spec.damage ?? 0) * 110) / 100),
        cooldown: Math.max(
          floor,
          Math.trunc((spec.cooldown * (100 - reduction)) / 100),
        ),
        cost: spec.cost ?? 0,
      });
    }
  }
  expect(byName(weapons, 'thunder').splash).toBe(9);
  expect(byName(skills, 'thunder_seal').splash).toBe(24);
  expect(byName(skills, 'meteor_fall').splash).toBe(0);
  expect(byName(skills, 'lotus_ward')).toMatchObject({
    stats: { damage: 0 },
    support: { heal: 20, ward: 1 },
  });
});

test.each(golden.rules.arm_comprehend)(
  'published gate and exact price for $id',
  (rule) => {
    const plans = (overrides) => {
      const data = deriveTalismanCodex({
        ...view,
        stone: rule.stone,
        essence: rule.essence,
        realm: rule.min_realm,
        nodes: {},
        ...overrides,
      });
      return byName(
        rule.kind === 'weapon' ? data.weapons : data.skills,
        rule.target,
      );
    };
    expect(plans({}).maxUpgrades).toBe(1);
    expect(plans({ stone: rule.stone - 1 }).maxUpgrades).toBe(0);
    expect(plans({ essence: rule.essence - 1 }).maxUpgrades).toBe(0);
    expect(plans({ realm: rule.min_realm - 1 }).eligible).toBe(false);
    if (rule.alt_node) {
      expect(
        plans({ realm: 0, nodes: { [rule.alt_node]: { clears: 1 } } })
          .maxUpgrades,
      ).toBe(1);
      expect(
        plans({ realm: 0, nodes: { [rule.alt_node]: { clears: '1' } } })
          .eligible,
      ).toBe(false);
    }
  },
);

test('quotes cumulative remaining steps, with one rare per attempt and blessing only on the next attempt', () => {
  const original = structuredClone(snapshot);
  const plan = byName(deriveTalismanCodex(view).relics, 'iron_plate');
  expect(plan.level).toBe(5);
  expect(plan.path.map(({ chance }) => chance)).toEqual([100, 60, 50, 40, 30]);
  expect(plan.next.total.items).toEqual([
    { key: 'stone', have: 3000, need: 895, missing: 0 },
    { key: 'ore', have: 1300, need: 447, missing: 0 },
    { key: 'lingzhi', have: 2, need: 1, missing: 0 },
  ]);
  expect(plan.full.total.items).toEqual([
    { key: 'stone', have: 3000, need: 12927, missing: 9927 },
    { key: 'ore', have: 1300, need: 6463, missing: 5163 },
    { key: 'lingzhi', have: 2, need: 3, missing: 1 },
    { key: 'lotus', have: 0, need: 2, missing: 2 },
  ]);
  expect(plan.maxUpgrades).toBe(1);
  expect(snapshot).toEqual(original);
});

test.each([
  [2282, 1140, 2, 0, 2],
  [2281, 1140, 2, 0, 1],
  [2282, 1139, 2, 0, 1],
  [12927, 6463, 2, 2, 2],
  [12927, 6463, 3, 1, 4],
  [12927, 6463, 3, 2, 5],
])(
  'stock limits consecutive ranks at %i stones, %i ore, %i lingzhi, %i lotus',
  (stone, ore, lingzhi, lotus, n) => {
    const { relics } = deriveTalismanCodex({
      ...view,
      forge: 14,
      stone,
      ore,
      lingzhi,
      lotus,
    });
    expect(byName(relics, 'iron_plate').maxUpgrades).toBe(n);
    expect(byName(relics, 'crystal')).toMatchObject({
      owned: false,
      maxUpgrades: 0,
      source: 'c3_drake',
    });
  },
);

test('forge expansion costs are separate and cannot bypass room gates', () => {
  const { relics } = deriveTalismanCodex({
    ...view,
    forge: 0,
    levels: {},
    steps: rules.refine.steps.slice(0, 2),
    forgeCosts: [
      { stone: 180, ore: 120 },
      { stone: 324, ore: 216 },
    ],
  });
  const plan = byName(relics, 'jade');
  expect(plan.maxUpgrades).toBe(0);
  expect(plan.next.withForge.items.map((i) => i.need)).toEqual([280, 170]);
  expect(plan.path[1].withForge.items.map((i) => i.need)).toEqual([759, 464]);
  expect(plan.path[1].total.items.map((i) => i.need)).toEqual([255, 128]);
  expect(plan.full).toBeNull();
  expect(plan.max).toBe(10);
  const behind = deriveTalismanCodex({
    ...view,
    forge: 0,
    levels: { jade: 1 },
  });
  expect(
    byName(behind.relics, 'jade').next.withForge.items.map((i) => i.need),
  ).toEqual([659, 414]);
});

test('worn-only gains respect strength thresholds, guard elixirs, and caps before and after conversion', () => {
  const { relics } = deriveTalismanCodex(snapshot);
  const guard = byName(relics, 'iron_plate');
  expect(guard.next.gain).toEqual({ damage: 0, vigor: 2, ward: 1 });
  expect(guard.passive).toEqual({ dodge: 6 });
  expect(byName(relics, 'whetstone').next.gain.damage).toBe(5);
  expect(byName(relics, 'whetstone').full.gain.damage).toBe(10);
  expect(byName(relics, 'jade').next).toMatchObject({
    delta: 3,
    gain: { vigor: 0 },
  });
  const capped = deriveTalismanCodex({
    ...view,
    worn: hero.relics,
    guardBuff: 2,
    edgeTotal: 3,
    hp: 998,
  }).relics;
  expect(byName(capped, 'jade').full.gain.vigor).toBe(1);
  expect(byName(capped, 'iron_plate').next.gain.ward).toBe(0);
  expect(byName(capped, 'whetstone').full.gain.damage).toBe(0);
  const modifiers = deriveTalismanCodex({
    ...view,
    mods: { damage: 298, vigor: 500, ward: 5 },
  });
  expect(byName(modifiers.relics, 'whetstone').next.gain.damage).toBe(2);
  expect(byName(modifiers.relics, 'iron_plate').next.gain).toEqual({
    vigor: 0,
    ward: 0,
    damage: 0,
  });
  const atCap = deriveTalismanCodex({ ...view, strength: 10 });
  expect(byName(atCap.relics, 'whetstone').full.gain.damage).toBe(0);
});

test('comprehension is a single unlock gated by realm OR clears and both balances', () => {
  const { weapons, skills } = deriveTalismanCodex(snapshot);
  expect(byName(weapons, 'sword')).toMatchObject({
    level: 1,
    max: 1,
    done: true,
    next: null,
    maxUpgrades: 0,
  });
  expect(byName(weapons, 'whip')).toMatchObject({ gate: true, maxUpgrades: 1 });
  expect(byName(weapons, 'staff')).toMatchObject({
    gate: false,
    maxUpgrades: 0,
  });
  expect(byName(skills, 'sword_rain').maxUpgrades).toBe(1);
  expect(byName(skills, 'void_nova').eligible).toBe(false);
  const shadow = byName(skills, 'shadow_step');
  expect(shadow.gate).toBe(true);
  expect(shadow.maxUpgrades).toBe(0);
  expect(shadow.next.items).toEqual([
    { key: 'stone', have: 3000, need: 1200, missing: 0 },
    { key: 'essence', have: 110, need: 140, missing: 30 },
  ]);
  const locked = deriveTalismanCodex({
    ...view,
    realm: 5,
    nodes: {},
    stone: 999,
    essence: 200,
  });
  expect(byName(locked.skills, 'void_nova')).toMatchObject({
    gate: true,
    maxUpgrades: 0,
  });
});

test('sect goods use membership, rank and merit independently of direct study', () => {
  const sects = [
    {
      id: 'wanhua',
      goods: [
        { id: 'arm_whip', rank: 1, merit: 260 },
        { id: 'arm_fan', rank: 1, merit: 320 },
        { id: 'skill_lotus_ward', rank: 2, merit: 520 },
        { id: 'rare_lotus', rank: 2, merit: 600 },
      ],
    },
  ];
  const { weapons, skills } = deriveTalismanCodex({
    ...snapshot,
    sects,
    hero: {
      ...hero,
      identity: 'disciple',
      realm: 1,
      path: { sect: 'wanhua', rank: 1, merit: 300 },
    },
  });
  expect(weapons.filter((plan) => plan.id === 'whip')).toHaveLength(1);
  expect(byName(weapons, 'whip')).toMatchObject({
    gate: false,
    maxUpgrades: 1,
  });
  expect(byName(weapons, 'fan').trade.items[0].missing).toBe(20);
  expect(byName(skills, 'lotus_ward').eligible).toBe(false);
  expect(
    byName(deriveTalismanCodex({ ...snapshot, sects }).weapons, 'fan').eligible,
  ).toBe(false);
});

test('relative weapon and spell stats use per-hit integer damage, the saved first slot, and independent cooldowns', () => {
  const { weapons, skills } = deriveTalismanCodex(view);
  expect(byName(weapons, 'chakram').stats).toEqual({
    damage: 13,
    cooldown: 12,
    cost: 2,
  });
  expect(byName(weapons, 'chakram').difference).toEqual({
    damage: -9,
    cooldown: -4,
    cost: 2,
  });
  expect(byName(skills, 'meteor_fall').difference).toEqual({
    damage: 18,
    cooldown: 27,
    cost: 10,
  });
  const fast = deriveTalismanCodex({ ...view, mods: { haste: 80 } });
  expect(byName(fast.weapons, 'chakram').stats.cooldown).toBe(4);
  expect(byName(fast.skills, 'sword_rain').stats.cooldown).toBe(300);
});

test('sorting favors usable gains, near breakthroughs or missing relics without changing the catalog', () => {
  const { relics, weapons } = deriveTalismanCodex({
    ...view,
    realm: 3,
    levels: { ...view.levels, jade: 10 },
  });
  expect(rankTalismans(weapons)[0].id).toBe('staff');
  expect(rankTalismans(relics, 'value')[0].id).toBe('whetstone');
  expect(rankTalismans(relics, 'near')[0].id).toBe('iron_plate');
  expect(rankTalismans(relics, 'locked')[0].id).toBe('crystal');
  expect(relics.map((r) => r.id)).toEqual([
    'iron_plate',
    'whetstone',
    'jade',
    'crystal',
  ]);
  expect(rankTalismans(relics).at(-1)).toMatchObject({
    id: 'jade',
    done: true,
    path: [],
    maxUpgrades: 0,
  });
});

test('missing or corrupt quotes never turn into free upgrades or non-finite results', () => {
  expect(deriveTalismanCodex(null)).toEqual({
    relics: [],
    weapons: [],
    skills: [],
  });
  const data = deriveTalismanCodex({
    hero: {
      cave: { forge: Infinity },
      relics: [null, 'jade', 'jade'],
      arms: { skills: 7 },
      refine: { jade: -4 },
    },
    rules: {
      refine: {
        steps: [{ level: 1, cost: { stone: NaN }, chance: 100 }],
        edge_step: 0,
      },
      nodes: {},
      arm_comprehend: [null, {}, { ...rules.arm_comprehend[0], essence: -1 }],
    },
    rare: { lotus: NaN },
    res: { stone: Infinity, ore: -1 },
  });
  expect(data.weapons).toEqual([]);
  expect(data.relics).toHaveLength(1);
  expect(data.relics[0]).toMatchObject({
    level: 0,
    full: null,
    maxUpgrades: 0,
    eligible: false,
  });
  JSON.stringify(data, (_, value) => {
    if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    return value;
  });
});

test('unowned relics, completed collections and active battles never offer unavailable actions', () => {
  const none = deriveTalismanCodex({
    ...golden,
    hero: { cave: { forge: 10 }, bless: { jade: 100 } },
  });
  expect(none.relics).toHaveLength(golden.rules.nodes.length);
  for (const plan of none.relics) {
    expect(plan).toMatchObject({
      owned: false,
      eligible: false,
      maxUpgrades: 0,
      bless: 0,
    });
  }
  const active = deriveTalismanCodex({
    ...golden,
    hero: { ...golden.hero, battle: { node: 'c1_chief' } },
  });
  expect(byName(active.weapons, 'whip')).toMatchObject({
    gate: false,
    maxUpgrades: 1,
  }); // Exchange is separate.
  expect(byName(active.relics, 'iron_plate').eligible).toBe(false);
  const complete = deriveTalismanCodex({
    ...talismanView(golden),
    relics: active.relics.map((p) => p.id),
    levels: Object.fromEntries(active.relics.map((p) => [p.id, 10])),
    weapons: active.weapons.map((p) => p.id),
    skills: active.skills.map((p) => p.id),
  });
  for (const plan of Object.values(complete).flat()) {
    expect(plan).toMatchObject({ done: true, maxUpgrades: 0, eligible: false });
    expect(plan.next).toBeFalsy();
    expect(plan.trade).toBeFalsy();
  }
});

test.each([0, -1, '30000', {}, [[]], null, NaN, Infinity, Number.MAX_VALUE])(
  'invalid or empty stock %p never funds a quote',
  (stock) => {
    const data = deriveTalismanCodex({
      ...view,
      stone: stock,
      ore: stock,
      lingzhi: stock,
      lotus: stock,
      essence: stock,
      edgeStep: 0,
      blessStep: 0,
      guardBuff: NaN,
      block: Infinity,
    });
    for (const plan of Object.values(data).flat()) {
      expect(plan.maxUpgrades).toBe(0);
      expect(Number.isFinite(plan.value)).toBe(true);
    }
    for (const item of byName(data.relics, 'iron_plate').full.total.items) {
      expect(item.have).toBe(0);
      expect(item.missing).toBe(item.need);
    }
    expect(byName(data.relics, 'whetstone').next.attempts).toBe(2);
  },
);

test('a missing rare, unexpected material or broken price cannot produce an affordable quote', () => {
  const steps = rules.refine.steps;
  for (const bad of [
    { rare: undefined },
    { rare: 'lotus' },
    { cost: { stone: 1, ore: 1, herb: 2 } },
    { cost: { stone: '1', ore: 1 } },
    { level: 7 },
    { chance: 0 },
    { chance: 101 },
  ]) {
    const { relics } = deriveTalismanCodex({
      ...view,
      steps: steps.map((step, i) => (i === 5 ? { ...step, ...bad } : step)),
    });
    expect(byName(relics, 'iron_plate')).toMatchObject({
      eligible: false,
      full: null,
      maxUpgrades: 0,
    });
  }
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});
let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
const byId = (id) =>
  tree.root.findByProps({ 'data-testid': 'talisman-codex-' + id });
const click = (id) => act(() => byId(id).props.onClick());
const body = () => JSON.stringify(tree.toJSON());

test('collapsed planner opens a ranked detail, switches paths and compares study costs in English', () => {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <TalismanCodexPanel {...view} />
      </I18nextProvider>,
    );
  });
  expect(byId('toggle').props['aria-expanded']).toBe(false);
  expect(body()).not.toContain('Best value');
  click('toggle');
  expect(byId('item-whetstone').props['aria-expanded']).toBe(true);
  expect(body()).toContain('Damage +5%');
  click('near');
  expect(body()).toContain('Next chance 100%');
  expect(body()).toContain('Cost per attempt / cumulative cost');
  expect(byId('toggle').props['aria-controls']).toBe(
    tree.root.findByProps({ className: 'wd-tc-body' }).props.id,
  );
  expect(byId('item-iron_plate').props['aria-controls']).toBe(
    tree.root.findByProps({ className: 'wd-tc-detail' }).props.id,
  );
  expect(body()).toContain('Short by 9927');
  expect(body()).not.toMatch(/wendao\.|\{\{|NaN|Infinity|\p{Script=Han}/u);
  click('locked');
  expect(body()).toContain('First clear of Netherworld Flood Dragon');
  click('weapons');
  click('item-chakram');
  expect(body()).toContain('Compared with Longsword');
  expect(body()).toContain(
    'Damage per hit -9 · Cooldown -4 ticks · Qi cost +2',
  );
  click('skills');
  click('item-shadow_step');
  expect(body()).toContain('Short by 30');
  expect(body()).toContain('Ancient Array Warden');
  expect(body()).not.toMatch(/wendao\.|\{\{|NaN|Infinity|\p{Script=Han}/u);
  click('toggle');
  expect(body()).not.toContain('Best value');
});

test('direct and splash damage, healing, and capped bonuses are labeled separately', () => {
  const panel = (props) => (
    <I18nextProvider i18n={i18n}>
      <TalismanCodexPanel {...props} />
    </I18nextProvider>
  );
  const actual = talismanView(golden);
  act(() => {
    tree = create(panel(actual));
  });
  click('toggle');
  click('near');
  click('item-iron_plate');
  expect(body()).toContain('Next chance 90%');
  expect(body()).toContain('Guaranteed by attempt 2');
  click('skills');
  click('item-thunder_seal');
  expect(body()).toContain('Splash damage per nearby target · 24');
  click('item-lotus_ward');
  expect(body()).toContain('Restores 20% of max HP');
  expect(body()).toContain('+1 Heart Guard, up to 5 stacks');
  expect(body()).not.toMatch(/wendao[.]|NaN|Infinity|undefined|[{][{]/);
  act(() => tree.update(panel({ ...actual, edgeTotal: 3 })));
  click('relics');
  click('item-whetstone');
  expect(body()).toContain('No change');
  expect(body()).not.toContain('Damage +5%');
});

test('empty and fully refined views can be expanded without phantom prices', () => {
  const panel = (props) => (
    <I18nextProvider i18n={i18n}>
      <TalismanCodexPanel {...props} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(panel(talismanView()));
  });
  click('toggle');
  expect(body()).toContain('No upgrades to show.');
  act(() =>
    tree.update(
      panel({ ...view, relics: ['jade'], levels: { jade: 10 }, rewards: [] }),
    ),
  );
  expect(body()).toContain('Max rank');
  expect(body()).not.toContain('Next chance');
  expect(body()).not.toMatch(/NaN|Infinity|undefined/);
});

test('only the parent subscribes to the heartbeat, while a changed balance redraws the open planner', () => {
  let now = 100;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  function Parent({ stone }) {
    const time = useWendaoNow();
    const data = talismanView({
      rules,
      hero: { ...hero, now: time },
      res: { ...res, stone },
      rare: { ...rare },
    });
    return (
      <>
        <time>{time}</time>
        <TalismanCodexPanel {...data} />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(3000));
  });
  for (const expanded of [false, true]) {
    if (expanded) click('toggle');
    const before = byId('panel').props;
    act(() => {
      now += 1;
      for (const listener of listeners) listener();
    });
    expect(tree.root.findByType('time').children).toEqual([String(now)]);
    expect(byId('panel').props).toBe(before);
    expect(listeners.size).toBe(1);
  }
  click('weapons');
  expect(body()).toContain('Ready');
  act(() => tree.update(page(0)));
  expect(body()).toContain('Short by 600');
});
