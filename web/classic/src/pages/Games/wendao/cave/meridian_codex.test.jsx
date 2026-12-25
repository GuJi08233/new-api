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
import { afterEach, beforeAll, expect, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import info from './meridian_rules.fixture.json';
import MeridianResonancePanel from './MeridianResonancePanel';
import MeridianCodexPanel from './MeridianCodexPanel';
import { deriveMeridianCodex, meridianView } from './meridian_codex';

// JSON from wendao.MeridianRulesOf() and MeridianResonanceRulesOf().
const { specs } = info.meridian;
const resonanceRules = info.meridian_resonance.rules;
const baseView = meridianView({
  info,
  hero: { meridians: { ren: 1 }, realm: 3, essence: 100 },
  res: { stone: 500 },
});
const atLevel = (level) =>
  Object.fromEntries(specs.map(({ id }) => [id, level]));
const channel = (result, id) => result.channels.find((item) => item.id === id);

let i18n;
let renderer;

beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
});

test('journey rules and HeroView use stable references and distinct resource stores', () => {
  const levels = { ren: 1 };
  const hero = { meridian_summary: { levels }, realm: 2, essence: 40 };
  const view = meridianView({
    info: { journey: info },
    hero,
    res: { stone: 260, essence: 5000, herb: 5 },
  });
  expect(view.levels).toBe(levels);
  expect(view.specs).toBe(specs);
  expect(view.resonanceRules).toBe(resonanceRules);
  expect(view.realm).toBe(2);
  expect(view.stone).toBe(260);
  expect(view.essence).toBe(40);
  expect(meridianView({ hero: { ...hero, meridians: {} } }).levels).toEqual({});
  expect(meridianView({ rules: info.meridian }).specs).toBe(specs);
});

test('each affordable prefix consumes both resources exactly once and reports the first unpaid level', () => {
  const ren = channel(deriveMeridianCodex(baseView), 'ren');
  expect(ren.next.cost).toEqual({ stone: 260, essence: 35 });
  expect(ren.next.gain.mods).toEqual({ vigor: 12, regen: 8 });
  expect(ren.chain.levels).toBe(1);
  expect(ren.chain.remaining).toEqual({ stone: 240, essence: 65 });
  expect(ren.chain.shortage.items).toEqual([
    { key: 'stone', have: 500, need: 740, missing: 240 },
    { key: 'essence', have: 100, need: 100, missing: 0 },
  ]);
  expect(ren.chain.missing).toEqual([ren.chain.shortage.items[0]]);
  const view = { ...baseView, levels: {}, stone: 860, essence: 115 };
  const exact = channel(deriveMeridianCodex(view), 'ren');
  expect(exact.chain).toMatchObject({
    levels: 3,
    cost: { stone: 860, essence: 115 },
    remaining: { stone: 0, essence: 0 },
    shortage: null,
  });
  const short = channel(deriveMeridianCodex({ ...view, essence: 114 }), 'ren');
  expect(short.affordableLevels).toBe(2);
  expect(short.chain.missing).toEqual([
    { key: 'essence', have: 114, need: 115, missing: 1 },
  ]);
  expect(baseView.levels).toEqual({ ren: 1 });
});

test('all eight channels use the Go gates, next price and marginal attributes on every level', () => {
  for (const [i, spec] of specs.entries()) {
    for (const level of [0, 1, 2]) {
      const view = {
        ...baseView,
        realm: spec.min_realm,
        levels: { [spec.id]: level },
        stone: 9999,
        essence: 9999,
      };
      const entry = deriveMeridianCodex(view).channels[i];
      expect(entry.locked).toBe(false);
      expect(entry.affordableLevels).toBe(3 - level);
      expect(entry.next.cost).toEqual(spec.costs[level]);
      const { mods, cumulative, ...gain } = entry.next.gain;
      expect(cumulative.mods).toEqual(spec.level_mods[level]);
      const previous = spec.level_mods[level - 1] ?? {};
      for (const [key, value] of Object.entries(cumulative.mods)) {
        expect((previous[key] ?? 0) + (mods[key] ?? 0)).toBe(value);
      }
      expect(gain.beast_pct).toBe(spec.id === 'yangwei' ? 15 : 0);
      expect(gain.cultivate_pct).toBe(spec.id === 'yinwei' ? 10 : 0);
      expect(gain.forge_luck_pct).toBe(spec.id === 'yinwei' ? 4 : 0);
      if (spec.min_realm) {
        const locked = deriveMeridianCodex({
          ...view,
          realm: spec.min_realm - 1,
        }).channels[i];
        expect(locked.locked).toBe(true);
        expect(locked.affordableLevels).toBe(0);
        expect(locked.next.ready).toBe(false);
      }
    }
  }
});

test('the minimum level of each required set controls stages and bonuses, including the two cultivation sources', () => {
  const one = deriveMeridianCodex({ ...baseView, levels: atLevel(1) });
  expect(one.resonance.map((set) => set.stage)).toEqual([1, 1, 1, 1]);
  expect(one.resonanceSummary).toEqual({
    cultivate_pct: 10,
    travel_pct: 5,
    feed_exp_pct: 5,
    basin_pct: 5,
  });
  const almost = deriveMeridianCodex({
    ...baseView,
    levels: { ...atLevel(3), yinwei: 2 },
  });
  expect(almost.resonanceSummary.cultivate_pct).toBe(15);
  expect(almost.nextResonance).toMatchObject({
    id: 'grand_cycle',
    progress: 2,
    stage: 1,
    next_target: 3,
    bonus: { cultivate_pct: 5 },
    nextBonus: { cultivate_pct: 10 },
    remaining_levels: 1,
    total_cost: { stone: 1500, essence: 190 },
  });
  const full = deriveMeridianCodex({ ...baseView, levels: atLevel(99) });
  expect(full.totalLevel).toBe(24);
  expect(full.allMaxed).toBe(true);
  expect(full.nextResonance).toBeNull();
  expect(full.recommendations).toEqual([]);
  expect(full.resonanceSummary).toEqual({
    cultivate_pct: 20,
    travel_pct: 10,
    feed_exp_pct: 10,
    basin_pct: 10,
  });
  const legacy = deriveMeridianCodex({
    ...baseView,
    levels: atLevel(1),
    resonanceRules: undefined,
  });
  expect(legacy.resonance).toEqual(one.resonance);
});

test('cheapest route pays each successive level, starts with the cheapest legal step and ignores unrelated levels', () => {
  const mixed = deriveMeridianCodex({
    ...baseView,
    levels: { ...atLevel(3), ren: 2, du: 1, yangqiao: 1 },
    stone: 1220,
    essence: 164,
  });
  const plan = mixed.nextResonance;
  expect(plan.id).toBe('rendu');
  expect(
    plan.steps.map(({ id, level, cost }) => [id, level, cost.stone]),
  ).toEqual([
    ['du', 2, 260],
    ['ren', 3, 480],
    ['du', 3, 480],
  ]);
  expect(plan.total_cost).toEqual({ stone: 1220, essence: 165 });
  expect(plan.ready).toBe(false);
  expect(plan.materials.missing).toEqual([
    { key: 'essence', have: 164, need: 165, missing: 1 },
  ]);
  expect(mixed.groups.resonance[0].id).toBe('du');
  const alternative = deriveMeridianCodex({
    ...baseView,
    levels: { ren: 1, du: 1, chong: 2, dai: 2 },
  });
  // Two 320-stone steps beat two 640-stone steps and four 260/480-stone steps.
  expect(alternative.nextResonance.id).toBe('yinyang');
  expect(alternative.nextResonance.total_cost).toEqual({
    stone: 640,
    essence: 80,
  });
  expect(alternative.resonance[0].total_cost).toEqual({
    stone: 1480,
    essence: 200,
  });
});

test('immediate, value and resonance rank different goals and exclude realm-locked steps', () => {
  const result = deriveMeridianCodex({
    ...baseView,
    levels: { ren: 0, du: 1, yangqiao: 1 },
    stone: 620,
    essence: 80,
  });
  expect(result.groups.immediate[0]).toMatchObject({
    id: 'yangqiao',
    score: 69,
    ready: true,
  });
  expect(result.groups.value[0].id).toBe('ren');
  expect(result.groups.resonance[0].id).toBe('ren');
  const empty = deriveMeridianCodex({ ...baseView, stone: 0, essence: 0 });
  expect(empty.groups.immediate).toEqual([]);
  expect(empty.groups.value[0]).toMatchObject({ id: 'du', ready: false });
  expect(
    empty.nextResonance.materials.missing.map((item) => item.missing),
  ).toEqual([120, 15]);
  const blocked = deriveMeridianCodex({
    ...baseView,
    levels: { ren: 3, du: 3 },
    realm: 0,
  });
  expect(blocked.nextResonance.locked).toBe(true);
  expect(blocked.groups).toEqual({ immediate: [], value: [], resonance: [] });
});

test.each([null, undefined, 'x', -1, 0, 0.1, 2.5, NaN, Infinity, 1e20])(
  'invalid price %p cannot be free, permit a later step, or displace a valid resonance',
  (price) => {
    const du = {
      ...specs[1],
      costs: [{ stone: price, essence: 15 }, ...specs[1].costs.slice(1)],
    };
    const result = deriveMeridianCodex({
      ...baseView,
      levels: { ren: '1', du: -4, yangwei: 99, other: 3 },
      specs: [null, specs[0], du, ...specs.slice(2), du, { id: 'other' }],
      stone: 9999,
      essence: 9999,
    });
    expect(result.totalLevel).toBe(3);
    expect(result.maxLevels).toBe(24);
    expect(channel(result, 'du').steps.every((s) => !s.valid && !s.ready)).toBe(
      true,
    );
    expect(result.resonance[0].valid).toBe(false);
    expect(result.nextResonance.id).toBe('chongdai');
    expect(result.nextResonance.ready).toBe(true);
  },
);

test('malformed lists, missing gates and incomplete resonance groups fail closed', () => {
  for (const input of [
    null,
    undefined,
    1,
    'x',
    { specs: 'x' },
    { specs: [null, { id: 'ren' }] },
  ]) {
    expect(deriveMeridianCodex(input)).toMatchObject({
      empty: true,
      nextResonance: null,
      recommendations: [],
    });
  }
  const bad = deriveMeridianCodex({
    ...baseView,
    maxLevel: 1e12,
    levels: [],
    stone: '500',
    essence: -10,
    specs: [{ ...specs[0], costs: {}, level_mods: 1 }, specs[1]],
    resonanceRules: [null, { ...resonanceRules[0], required: ['du', 'bad'] }],
  });
  expect(bad.nextResonance).toBeNull();
  expect(bad.maxLevel).toBe(3);
  expect(bad.stock).toEqual({ stone: 0, essence: 0 });
  expect(bad.channels[0].next.cost).toBeNull();
  const invalid = [];
  JSON.stringify(bad, (key, value) => {
    if (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
      invalid.push([key, value]);
    return value;
  });
  expect(invalid).toEqual([]);
});

test('expanded panel labels the realm, rising prices, chain shortage and invalid steps', () => {
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <MeridianCodexPanel {...props} />
    </I18nextProvider>
  );
  act(() => {
    renderer = create(page({ ...baseView, realm: 0 }));
  });
  const find = (name) =>
    renderer.root.findByProps({ 'data-testid': 'meridian-codex-' + name });
  expect(find('toggle').props['aria-expanded']).toBe(false);
  act(() => find('toggle').props.onClick());
  const body = () => JSON.stringify(renderer.toJSON());
  expect(body()).toContain('Nascent Soul');
  expect(body()).toContain('Missing 240');
  expect(body()).toContain('Spirit stones ×260');
  expect(body()).toContain('Cultivation +5%');
  act(() =>
    renderer.update(
      page({ ...baseView, specs: [{ ...specs[0], costs: null }] }),
    ),
  );
  expect(body()).toContain(en.translation['wendao.meridianCodex.unavailable']);
  expect(body()).not.toContain('×0');
  expect(body()).not.toContain(
    en.translation['wendao.meridianCodex.noNextResonance'],
  );
});

test('the adjacent resonance chart handles malformed sets and the same level bounds as the planner', () => {
  const page = (sets) => (
    <I18nextProvider i18n={i18n}>
      <MeridianResonancePanel
        hero={{
          meridians: { ren: 9, du: 1, chong: '2' },
          meridian_resonance: { sets, total_levels: NaN },
        }}
      />
    </I18nextProvider>
  );
  act(() => {
    renderer = create(page('broken'));
  });
  for (const sets of [
    null,
    [
      null,
      {
        id: 'rendu',
        required: 'ren',
        target: 3,
        progress: 1,
        state: 'nascent',
        bonus: { cultivate_pct: 5 },
      },
    ],
  ]) {
    act(() => renderer.update(page(sets)));
    const total = renderer.root.findByProps({ className: 'mrc-total' });
    expect(total.findByType('strong').children.join('')).toBe('4/24');
    expect(
      renderer.root.findByProps({ className: 'mrc-chip' }).children,
    ).toEqual(['Cultivation +5%']);
  }
});
