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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import vectors from '../../../../../../../pkg/wendao/testdata/artifact_compare.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import BuildAdvisorPanel from './BuildAdvisorPanel';
import * as advisor from './build_advisor';

const loadout = { weapons: ['sword'], skill: 'quake' };
const arms = { weapons: ['sword', 'fan'], skills: ['quake', 'nova'], loadout };
const charm = {
  id: 1,
  slot: 'weapon_charm',
  element: 3,
  enhance: 1,
  base: { stat: 'damage', val: 5 },
  enchant: 'haste',
};
const robe = {
  id: 2,
  slot: 'robe',
  element: 3,
  base: { stat: 'vigor', val: 20 },
};
const equip = { weapon_charm: 1, robe: 2 };
const hero = {
  gear_bag: [charm, robe],
  equip: { weapon_charm: 1 },
  arms,
  beasts: [
    { id: 1, kind: 'que', stage: 2, mods: { damage: 5, speed: 8 } },
    { id: 2, kind: 'hu', mods: { focus: 5 } },
    { id: 3, kind: 'gui', hatch: 100 },
    { id: 4, kind: 'yuan' },
  ],
  beast_out: 1,
  cards: [{ up: true }, { up: false }],
  meridian_summary: { mods: { focus: 3 } },
  build_presets: [
    { name: 'Fire', equip, weapons: ['fan'], skill: 'nova', beast: 1 },
    null,
    { ...loadout, equip: { robe: 92 }, beast: 3 },
  ],
};
const derive = (data) => advisor.deriveBuildAdvisor({ hero: data });

test('Go artifact vectors match every capped stat, gear score, threshold and gear-only fit', () => {
  for (const { name, hero: base, current, preview, candidate_id } of vectors) {
    const item = base.gear_bag.find((g) => g.id === candidate_id);
    const preset = {
      ...loadout,
      equip: { ...base.equip, [item.slot]: item.id },
    };
    const data = derive({ ...base, arms, build_presets: [preset] });
    const cases = [[data.current, current]];
    // The intentionally corrupt candidate exceeds the quality/enhance caps.
    if (item.quality > 4) {
      expect(data.partial).toBe(true);
      expect(data.presets[0].complete).toBe(false);
    } else cases.push([data.presets[0], preview]);
    for (const [actual, expected] of cases) {
      expect(actual.score, name).toBe(expected.score);
      expect(actual.fits, name).toEqual(expected.rating.builds);
      expect(actual.sets, name).toEqual(
        expected.sets.map(({ element, pieces }) => ({ element, pieces })),
      );
      const m = actual.mods;
      expect(
        Object.fromEntries(Object.entries(m).filter(([, n]) => n)),
        name,
      ).toEqual(expected.total_mods);
      expect(actual.modsScore, name).toBe(
        4 * m.damage +
          m.vigor +
          3 * m.speed +
          4 * m.haste +
          2 * m.regen +
          3 * m.dodge +
          4 * m.focus +
          2 * m.reach +
          25 * m.pierce +
          30 * m.ward,
      );
    }
  }
});

test('gear score, effective modsScore and actual weapon / spell cooldowns use separate Go formulas', () => {
  const before = structuredClone(hero);
  const { current, presets, suggestions } = derive(hero);
  expect(hero).toEqual(before);
  expect(current).toMatchObject({
    // +1 enchant: enhanced damage rounds to 6, haste stays at 5.
    score: 20 + 15 + 6 * 4 + 18,
    modsScore: 12 * 4 + 8 * 3 + 5 * 4 + 3 * 4,
    mods: { damage: 12, haste: 5, speed: 8, focus: 3 },
    cooldowns: [
      { id: 'sword', frames: 19 },
      { id: 'quake', frames: 291 },
    ],
    training: 1,
    stage: 2,
    resonance: false,
    progress: [
      {
        element: 3,
        pieces: 2,
        count: 1,
        nearResonance: true,
        active: false,
        value: 72,
      },
    ],
  });
  expect(current.slots[0].value).toBe(44);
  expect(presets[0]).toMatchObject({
    complete: true,
    resonance: true,
    style: 'resonance',
    score: 77 + 40 + 72,
    delta: 92,
    modsScore: 196,
    deltas: { damage: 10, vigor: 20, haste: 8 },
  });
  expect(presets[1]).toMatchObject({
    index: 2,
    missing: ['robe'],
    beastMissing: true,
    beast: 1,
    complete: false,
    sets: [],
    modsScore: 60,
    delta: -44,
  });
  expect(suggestions).toContainEqual({ kind: 'repair', index: 2 });
  expect(suggestions.find((s) => s.kind === 'set')).toMatchObject({
    slot: 'robe',
    id: 2,
    pieces: 2,
    delta: 92,
    resonance: 1,
  });
  expect(
    suggestions.filter((s) => s.kind === 'preset').map((s) => s.index),
  ).toEqual([0]);
});

test('two pairs can resonate with the second element, four pieces stack and a fox matches any active set', () => {
  const base = vectors[0].hero;
  const beasts = [
    { id: 1, kind: 'lu' },
    { id: 2, kind: 'hu' },
  ];
  const dual = derive({ ...base, beast_out: 1, beasts });
  expect(dual.current.resonance).toBe(true);
  expect(dual.current.activeElement).toBe(0);
  expect(dual.current.progress.map((p) => [p.element, p.active])).toEqual([
    [0, true],
    [1, true],
  ]);
  const metal = {
    ...base,
    beasts,
    beast_out: 1,
    gear_bag: base.gear_bag.map((g) => ({ ...g, element: 0 })),
  };
  const report = derive(metal);
  expect(report.current.progress.map((p) => [p.pieces, p.value])).toEqual([
    [2, 57],
    [4, 119],
  ]);
  expect(report.current.resonance).toBe(false);
  expect(report.suggestions[0]).toMatchObject({ kind: 'beast', id: 2 });
  expect(derive({ ...metal, beast_out: 2 }).current.resonance).toBe(true);
  expect(derive({ ...metal, beast_out: 2, equip: {} }).current.resonance).toBe(
    false,
  );
});

test('a fourth piece must fit the unfilled element slot and preserve active effects', () => {
  const { hero: base } = vectors.find((v) => v.name === 'metal');
  const report = derive(base);
  expect(report.current.progress).toMatchObject([
    { active: true, pieces: 2 },
    { active: false, count: 3, pieces: 4 },
    { active: false, pieces: 2 },
  ]);
  expect(report.suggestions[0]).toMatchObject({
    kind: 'set',
    id: 5,
    pieces: 4,
    delta: 209,
  });
  const sameSlot = base.gear_bag.map((g) =>
    g.id === 5 ? { ...g, slot: 'boots' } : g,
  );
  expect(derive({ ...base, gear_bag: sameSlot }).suggestions).toEqual([
    { kind: 'keep' },
  ]);
});

test('fit and caps prevent switching just for a larger gear score, and focus never becomes crit', () => {
  const source = {
    ...hero,
    beasts: [],
    beast_out: 0,
    cards: [],
    equip,
    relic_bonuses: [{ mods: { haste: 80, focus: 80, damage: 300 } }],
    gear_bag: [
      ...hero.gear_bag,
      { ...robe, id: 3, score: 500, base: { stat: 'focus', val: 5 } },
    ],
    build_presets: [{ ...loadout, equip: { ...equip, robe: 3 } }],
  };
  const data = derive(source);
  expect(data.current.mods).toMatchObject({
    damage: 300,
    haste: 80,
    focus: 80,
  });
  expect(data.current.mods).not.toHaveProperty('crit');
  expect(data.presets[0].score).toBeGreaterThan(data.current.score);
  expect(data.presets[0].deltas).toEqual({ vigor: -20 });
  expect(data.suggestions).toEqual([{ kind: 'keep' }]);
  expect(data.current.cooldowns).toEqual([
    { id: 'sword', frames: 4 },
    { id: 'quake', frames: 60 },
  ]);
});

test('patrol blocks application, omitted slots clear, duplicate / unowned arms fail atomically', () => {
  const result = derive({
    ...hero,
    beast_patrols: [{ beast_id: 4, ready: true }],
    build_presets: [
      { ...loadout, beast: 4 },
      { ...loadout, weapons: ['fan', 'fan'] },
      { ...loadout, skill: 'blades' },
      { ...loadout, equip },
    ],
  });
  expect(result.presets).toHaveLength(3);
  expect(result.presets[0].patrolling).toBe(true);
  expect(result.presets.every((p) => p.invalid && !p.complete)).toBe(true);
  expect(result.suggestions.some((s) => s.kind === 'preset')).toBe(false);
  const cleared = derive({ ...hero, build_presets: [loadout] }).presets[0];
  expect(cleared).toMatchObject({
    complete: true,
    beast: 0,
    score: 0,
    sets: [],
    modsScore: 16,
  });
});

test('a missing or oversized bag never assumes lost items can be equipped, and summary-only gear is usable', () => {
  const huge = [];
  huge.length = 2 ** 30;
  Object.defineProperty(huge, 0, {
    get() {
      throw Error('oversized list read');
    },
  });
  const compact = {
    equip_summary: { equipped: { robe } },
    gear_bag: huge,
    cards: huge,
    beasts: huge,
    relic_bonuses: huge,
    arms: { loadout: { weapons: huge } },
    tribulation: { trials: huge },
    build_presets: [
      null,
      { ...loadout, equip: { robe: -1, boots: 2, pendant: Infinity } },
      {},
    ],
  };
  const data = derive(compact);
  expect(data.current.score).toBe(40);
  expect(data.presets[0].missing).toEqual(['robe', 'pendant', 'boots']);
  expect(data.presets[1].invalid).toBe(true);
  expect(data.suggestions).toEqual([{ kind: 'partial' }]);
  expect(derive({ gear_bag: [], build_presets: [] }).suggestions).toEqual([
    { kind: 'empty' },
  ]);
});

test('no nonfinite or negative zero results from damaged data or partial rules', () => {
  const values = [
    null,
    {},
    { hero: {} },
    {
      hero: {
        ...hero,
        gear_bag: [
          null,
          { ...charm, score: Infinity },
          robe,
          { ...robe, id: 3, affixes: [null] },
        ],
        beasts: [
          null,
          {
            id: 1,
            kind: 'hu',
            stage: -0,
            mods: { damage: Infinity, ward: -1 },
          },
        ],
        equip,
        sheet: { hp: {} },
        relic_bonuses: [null],
        cards: -1,
        build_presets: [
          { weapons: 'bad' },
          { ...loadout, equip: { robe: 1 }, name: {} },
          false,
        ],
        fight_mods: { focus: NaN, speed: -1, damage: -0 },
      },
      info: { equip: { sets: [{ element: 3, two: { damage: -2 } }] } },
    },
  ];
  for (const value of values) {
    const report = advisor.deriveBuildAdvisor(value);
    expect(report.suggestions.length).toBeGreaterThanOrEqual(1);
    expect(report.suggestions.length).toBeLessThanOrEqual(3);
    JSON.stringify(report, (key, n) => {
      if (typeof n === 'number') {
        expect(Number.isSafeInteger(n), key).toBe(true);
        expect(Object.is(n, -0), key).toBe(false);
      }
      return n;
    });
  }
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

test('collapsed and re-collapsed panels do no analysis, compact snapshots stay readable and local', () => {
  const deriveSpy = spyOn(advisor, 'deriveBuildAdvisor');
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw Error('unexpected request');
  });
  const page = (hero) => (
    <I18nextProvider i18n={i18n}>
      <BuildAdvisorPanel {...advisor.buildAdvisorView({ hero })} />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page({}));
    });
    const toggle = () =>
      tree.root.findByProps({ 'data-testid': 'build-advisor-toggle' });
    expect(toggle().props['aria-expanded']).toBe(false);
    act(() => tree.update(page(hero)));
    expect(deriveSpy).not.toHaveBeenCalled();
    act(() => toggle().props.onClick());
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    const content = JSON.stringify(tree.toJSON());
    expect(content).toContain('可同时触发共鸣');
    expect(content).toContain('有 1 件法器无法穿戴');
    expect(content).toContain('属性分 196');
    expect(content).not.toMatch(/NaN|Infinity|games\.wendao|undefined/);
    act(() => toggle().props.onClick());
    act(() => tree.update(page({})));
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    act(() => toggle().props.onClick());
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.buildAdvisor.partial'),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    fetchSpy.mockRestore();
    deriveSpy.mockRestore();
  }
});

test('partial fight snapshots subtract the worn bonus once, before trying other sets', () => {
  const report = derive({
    gear_bag: [charm, robe],
    equip: { weapon_charm: 1 },
    fight_mods: { damage: 15, haste: 5, focus: 4 },
    arms,
    build_presets: [{ ...loadout, equip }, loadout],
  });
  expect(report.current.mods).toMatchObject({ damage: 15, haste: 5, focus: 4 });
  expect(report.presets[0].mods).toMatchObject({
    damage: 25,
    haste: 13,
    focus: 4,
  });
  expect(report.presets[1].mods).toMatchObject({
    damage: 9,
    haste: 0,
    focus: 4,
  });
});

test('rule overrides work per threshold and unused affixes depend on the actual weapon and spell', () => {
  const info = {
    journey: {
      equip: {
        sets: [{ element: 3, two: { pierce: 2 } }],
        enchants: [{ key: 'haste', mods: { haste: 7 } }],
        enchant_score: 19,
      },
    },
  };
  const base = { gear_bag: [charm, robe], equip, arms };
  const current = advisor.deriveBuildAdvisor({ hero: base, info });
  expect(current.current.score).toBe(78 + 40 + 50);
  expect(current.current.mods).toMatchObject({
    damage: 6,
    haste: 7,
    pierce: 2,
  });
  expect(current.suggestions).toEqual([{ kind: 'pierce' }]);
  const rain = { ...arms, loadout: { ...loadout, skill: 'sword_rain' } };
  expect(
    advisor.deriveBuildAdvisor({ hero: { ...base, arms: rain }, info })
      .suggestions,
  ).toEqual([{ kind: 'keep' }]);
  const ranged = { ...arms, loadout: { ...loadout, weapons: ['fan'] } };
  expect(
    derive({ ...base, arms: ranged, fight_mods: { reach: 15 } }).suggestions,
  ).toEqual([{ kind: 'reach' }]);
});

test('compact equipment totals survive without individual rows and drop exactly once on clearing', () => {
  const summary = {
    total_mods: { damage: 18, haste: 8 },
    sets: [{ element: 3, count: 2, pieces: 2 }],
    score: 144,
  };
  const report = derive({
    equip_summary: summary,
    fight_mods: { damage: 25, haste: 8 },
    beast_out: 1,
    beasts: [{ id: 1, kind: 'que', power: 12 }],
    build_presets: [loadout],
    arms,
  });
  expect(report.partial).toBe(true);
  expect(report.current).toMatchObject({
    score: 144,
    mods: { damage: 30, haste: 8, speed: 8 },
    fits: [
      { key: 'burst', fit_pct: 20 },
      { key: 'ward', fit_pct: 0 },
      { key: 'flow', fit_pct: 3 },
    ],
    resonance: true,
    activeElement: 3,
    beastMods: { damage: 5, speed: 8 },
  });
  expect(report.presets[0]).toMatchObject({
    unknown: true,
    complete: false,
    mods: { damage: 7, haste: 0, speed: 0 },
    deltas: { damage: -23, haste: -8, speed: -8 },
  });
});

test('raw compact views and wrapped views agree on trained cards and beast passives', () => {
  const data = {
    arms,
    cards: [{ up: 'false' }, { up: 1 }, { up: true }],
    fight_mods: { focus: 2 },
    beast_out: 4,
    beasts: [{ id: 4, kind: 'gui', power: 25 }],
  };
  const report = advisor.deriveBuildAdvisor(data);
  expect(report).toEqual(derive(data));
  expect(report.current).toMatchObject({
    training: 1,
    mods: { damage: 1, focus: 2, vigor: 25, ward: 2 },
  });
});

test('malformed, duplicate and out-of-slot items cannot manufacture sets or a safe switch', () => {
  const bad = { stat: 'ward', val: 1 };
  const report = derive({
    ...hero,
    equip: { weapon_charm: 1, robe: 1 },
    gear_bag: [
      charm,
      { ...robe, id: 1 },
      { ...robe, affixes: [bad, bad, bad, bad] },
      { ...robe, id: 3, affixes: [{ stat: 'crit', val: 99 }] },
      { ...robe, id: 4, affixes: [{ stat: 'vigor', val: -2 }] },
    ],
    build_presets: [
      { ...loadout, equip: { robe: 1, weapon_charm: 1 }, beast: NaN },
      { ...loadout, weapons: ['staff'] },
      { ...loadout, skill: 'constructor' },
    ],
  });
  expect(report.partial).toBe(true);
  expect(report.current.sets).toEqual([]);
  expect(report.presets[0]).toMatchObject({
    missing: ['robe'],
    beastMissing: true,
    beast: 1,
    delta: 0,
  });
  expect(report.presets.slice(1).every((row) => row.invalid)).toBe(true);
  expect(report.suggestions).toEqual([{ kind: 'partial' }]);
  const invalidClass = derive({ ...hero, class: '__proto__' });
  expect(invalidClass.presets[0].invalid).toBe(true);
  expect(invalidClass.presets[0]).not.toHaveProperty('delta');
});

test('patrol list overflow cannot enable a switch to a potentially unavailable beast', () => {
  const report = derive({
    ...hero,
    beast_patrols: [{ beast_id: 4 }, null, {}],
    build_presets: [{ ...loadout, equip, beast: 4 }],
  });
  expect(report.presets[0].complete).toBe(false);
  expect(report.suggestions.some((s) => s.kind === 'preset')).toBe(false);
});

test('a partially stripped bag keeps the authoritative total without stacking its remaining rows', () => {
  const report = derive({
    ...hero,
    equip,
    gear_bag: [charm],
    equip_summary: {
      total_mods: { damage: 16, vigor: 20, haste: 13 },
      sets: [{ element: 3, count: 2, pieces: 2 }],
      score: 189,
    },
    fight_mods: { damage: 26, vigor: 20, haste: 13 },
    build_presets: [loadout],
  });
  expect(report.partial).toBe(true);
  expect(report.current).toMatchObject({
    score: 189,
    resonance: true,
    mods: { damage: 31, haste: 13, vigor: 20 },
  });
  expect(report.presets[0].mods).toMatchObject({
    damage: 10,
    haste: 0,
    vigor: 0,
  });
  expect(report.presets[0].deltas).toEqual({
    damage: -21,
    haste: -13,
    vigor: -20,
    speed: -8,
  });
});

test('all six BeastMods passives use the capped displayed power before active skill bonuses', () => {
  for (const [kind, element, mods] of [
    ['baihu', 0, { damage: 26, haste: 25 }],
    ['lu', 1, { vigor: 99, regen: 40 }],
    ['gui', 2, { vigor: 99, ward: 2 }],
    ['que', 3, { damage: 26, speed: 20 }],
    ['yuan', 4, { damage: 21, reach: 30, vigor: 49 }],
    ['hu', 3, { damage: 26, focus: 25, regen: 30 }],
  ]) {
    const { current } = derive({
      gear_bag: [charm, robe].map((item) => ({ ...item, element })),
      equip,
      beast_out: 5,
      beasts: [{ id: 5, kind, power: 120, stage: 2 }],
    });
    expect(current.beastMods, kind).toEqual(mods);
    expect(current.resonance, kind).toBe(true);
  }
});
