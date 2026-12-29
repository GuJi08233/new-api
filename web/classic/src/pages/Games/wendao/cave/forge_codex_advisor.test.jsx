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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import { deriveForgeCodex, forgeView } from './forge_codex';
import ForgeCodexPanel from './ForgeCodexPanel';
import ForgeCodexAdvisorPanel from './ForgeCodexAdvisorPanel';
import * as advisor from './forge_codex_advisor';

const derive = advisor.deriveForgeCodexAdvisor;
const pieces = ['weapon_charm', 'robe', 'pendant', 'boots'].flatMap(
  (slot, index) =>
    [0, 1, 2, 3, 4].map((quality) => ({
      slot,
      quality,
      id: 5 * index + quality + 1,
    })),
);
const hero = {
  cave: { forge: 3 },
  gear_bag: [pieces[0], pieces[6], pieces[13], pieces[19]],
  equip: { robe: 7 },
  equip_summary: { equipped: { robe: pieces[6] } },
  forge_odds: { '': [35, 38, 20, 6, 1], lotus: [0, 0, 0, 61, 39] },
};

test('HeroView and flat codex props give the same current collection, counting each combination once', () => {
  const snapshot = {
    ...hero,
    gear_bag: [
      ...hero.gear_bag,
      { ...pieces[6], id: 50, element: 4, enhance: 5 },
    ],
    ascended_gears: 99,
    affix_codex: { qualities: [4, 4, 4, 4, 4] },
  };
  const before = JSON.stringify(snapshot);
  const report = derive(snapshot);
  expect(derive({ hero: snapshot })).toEqual(report);
  expect(derive(forgeView({ hero: snapshot }))).toEqual(report);
  expect(report).toMatchObject({
    collected: 4,
    total: 20,
    missing: 16,
    partial: false,
    milestone: { target: 5, remaining: 1 },
  });
  expect(report.qualities.map((q) => q.collected)).toEqual([1, 1, 0, 1, 1]);
  expect(report.slots.map(({ slot, chance }) => [slot, chance])).toEqual([
    ['boots', 99],
    ['pendant', 94],
    ['weapon_charm', 65],
    ['robe', 62],
  ]);
  expect(report.slots[0]).toMatchObject({
    collected: 1,
    total: 5,
    gaps: [1, 0, 2, 3],
  });
  expect(JSON.stringify(snapshot)).toBe(before);
});

test('the selected final odds drive the order, ties use gaps then slot order and zero stays zero', () => {
  const report = derive({
    hero: { ...hero, forge_pity: { points: 5, max: 5 } },
    catalyst: 'lotus',
  });
  expect(report.slots.map(({ slot, chance }) => [slot, chance])).toEqual([
    ['weapon_charm', 100],
    ['robe', 100],
    ['boots', 61],
    ['pendant', 39],
  ]);
  const gear_bag = pieces.filter((g) => g.quality >= 3 || g.id === 1);
  const unreachable = derive({
    hero: { ...hero, gear_bag },
    catalyst: 'lotus',
  });
  expect(unreachable.slots.map((row) => row.chance)).toEqual([0, 0, 0, 0]);
  expect(unreachable.slots[0].slot).toBe('robe');
  expect(unreachable.slots[3].gaps).toEqual([1, 2]);
});

test.each([
  [0, 5, 5],
  [5, 10, 5],
  [10, 15, 5],
  [11, 15, 4],
  [15, 20, 5],
  [19, 20, 1],
  [20, null, 0],
])(
  'collection of %i distinguishes new bags, milestone boundaries and completion',
  (n, target, remaining) => {
    const report = derive({ gearBag: pieces.slice(0, n) });
    expect(report.collected).toBe(n);
    expect(report.missing).toBe(20 - n);
    expect(report.milestone).toEqual(target ? { target, remaining } : null);
    expect(report.slots.flatMap((row) => row.gaps)).toHaveLength(20 - n);
    expect(report.qualities.reduce((sum, row) => sum + row.collected, 0)).toBe(
      n,
    );
  },
);

test('unreadable inventories never masquerade as an empty or complete collection', () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  for (const gearBag of [null, 3, {}, '[]', proxy, new Array(2 ** 32 - 1)]) {
    expect(derive({ gearBag })).toBeNull();
  }
  expect(derive(Object.create({ gearBag: pieces }))).toBeNull();
  expect(derive({ equip_summary: hero.equip_summary })).toBeNull();
  expect(
    derive({
      get gear_bag() {
        throw new Error();
      },
    }),
  ).toBeNull();
});

test('forgeView reads the inventory fields once and preserves unavailable bags and quotes', () => {
  const bag = mock(() => hero.gear_bag);
  const equipped = mock(() => hero.equip_summary.equipped);
  const summary = mock(() =>
    Object.defineProperty({}, 'equipped', { get: equipped }),
  );
  const odds = mock(() => {
    throw new Error('unavailable');
  });
  const snapshot = Object.defineProperties(
    {},
    {
      gear_bag: { get: bag },
      equip_summary: { get: summary },
      forge_odds: { get: odds },
    },
  );
  const view = forgeView({ hero: snapshot });
  expect(view.equipped).toBe(hero.equip_summary.equipped);
  const report = derive(view);
  expect(report.collected).toBe(4);
  expect(report.slots[0].chance).toBeNull();
  for (const read of [bag, equipped, summary, odds]) {
    expect(read).toHaveBeenCalledTimes(1);
  }
  expect(derive(forgeView({ hero: Object.create(hero) }))).toBeNull();
  const unreadable = Object.defineProperty({}, 'gear_bag', { get: odds });
  expect(derive(forgeView({ hero: unreadable }))).toBeNull();
  expect(derive(forgeView({ hero: { gear_bag: [] } })).collected).toBe(0);
});

test('forgeView ignores inherited fields and isolates failed getters from a frozen snapshot', () => {
  const costs = mock(() => [Object.freeze({ stone: 300, ore: 150 })]);
  const rules = Object.freeze(
    Object.defineProperty({}, 'forge_costs', { get: costs }),
  );
  const broken = mock(() => {
    throw new Error('unreadable cost');
  });
  const snapshot = Object.create({ realm: 2, cave: { forge: 3 } });
  Object.defineProperty(snapshot, 'forge_cost', { get: broken });
  snapshot.gear_bag = Object.freeze([Object.freeze({ ...pieces[1] })]);
  snapshot.forge_odds = Object.freeze({
    '': Object.freeze([35, 38, 20, 6, 1]),
  });
  const view = forgeView({ hero: Object.freeze(snapshot), rules });
  expect(view).toMatchObject({
    realm: 0,
    level: 0,
    stoneCost: 300,
    oreCost: 150,
  });
  expect(derive(view).slots.at(-1)).toMatchObject({
    slot: 'weapon_charm',
    chance: 62,
  });
  expect(costs).toHaveBeenCalledTimes(1);
  expect(broken).toHaveBeenCalledTimes(1);
});

test('duplicate IDs still occupy slots but cannot add a worn set piece or an ascension candidate', () => {
  const gear_bag = [
    { ...pieces[0], element: 1 },
    { ...pieces[8], id: pieces[0].id, element: 2, enhance: 5 },
    { ...pieces[13], element: 1, enhance: 5 },
  ];
  const view = forgeView({
    hero: { ...hero, gear_bag, equip: { robe: 1 }, equip_summary: {} },
  });
  const codex = deriveForgeCodex(view);
  expect(codex.free).toBe(37);
  expect(codex.ascend.eligible).toBe(1);
  expect(codex.slots.find((row) => row.key === 'robe').element).toBeUndefined();
  expect(derive(view)).toMatchObject({ partial: true, collected: 2 });
});

test('invalid material counts cannot make the selected plan available', () => {
  for (const value of [NaN, Infinity, -1, 120.5, 2 ** 53]) {
    const view = forgeView({ hero, res: { stone: value, ore: 300 } });
    expect(deriveForgeCodex(view).selected.availableNow).toBe(0);
  }
});

test('first ID wins even if malformed, inherited array entries and invalid fields cannot manufacture progress', () => {
  const bad = [NaN, Infinity, -1, 0.1, '1', true, 2 ** 53, 2n];
  const gearBag = [
    ...bad.map((id) => ({ ...pieces[1], id })),
    ...bad.map((quality, i) => ({ ...pieces[2], quality, id: 100 + i })),
    { ...pieces[3], id: 0 },
    { ...pieces[4], quality: 5 },
    { ...pieces[5], slot: '__proto__' },
    { ...pieces[6], slot: 'constructor' },
    { ...pieces[7], slot: ['robe'] },
    Object.create(pieces[8]),
    Object.assign(Object.create({ quality: 0 }), { id: 50, slot: 'boots' }),
    { id: 200, quality: -1, slot: 'boots' },
    { ...pieces[9], id: 200 },
    { ...pieces[0], id: Number.MAX_SAFE_INTEGER },
    { ...pieces[12], id: Number.MAX_SAFE_INTEGER },
  ];
  Object.setPrototypeOf(gearBag, {
    [gearBag.length]: pieces[19],
    [Symbol.iterator]() {
      throw new Error();
    },
  });
  gearBag.length++;
  const result = derive({ gearBag });
  expect(result).toMatchObject({ partial: true, collected: 1 });
  expect(result.qualities.map((q) => q.collected)).toEqual([1, 0, 0, 0, 0]);
});

test('missing or corrupt quotes leave chances unknown and rank by missing qualities', () => {
  const row = [35, 38, 20, 6, 1];
  const sparse = [35, 38, 20, 6, ,];
  Object.setPrototypeOf(sparse, { 4: 1 });
  for (const odds of [
    Object.create({ '': row }),
    { '': sparse },
    { '': row.slice(1) },
    { '': [34, 38, 20, 6, 1] },
    { '': [0, 0, 0, 101, -1] },
    { '': [50.5, 49.5, 0, 0, 0] },
    { '': [NaN, Infinity, 0, 0, 0] },
    { '': [2 ** 53, 0, 0, 0, 0] },
  ]) {
    const { slots } = derive({ gearBag: pieces.slice(0, 6), odds });
    expect(slots.map((r) => r.slot)).toEqual([
      'pendant',
      'boots',
      'robe',
      'weapon_charm',
    ]);
    expect(slots.every((r) => r.chance === null)).toBe(true);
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
const find = (suffix) =>
  tree.root.findByProps({ 'data-testid': 'forge-codex-' + suffix });
const click = (suffix) => act(() => find(suffix).props.onClick());
const body = () => JSON.stringify(tree.toJSON());

test('the native disclosure is lazy, labelled and reuses its report after a close and reopen', () => {
  const deriveReport = spyOn(advisor, 'deriveForgeCodexAdvisor');
  const read = mock(() => 1);
  const gearBag = [
    {
      slot: 'robe',
      quality: 1,
      get id() {
        return read();
      },
    },
  ];
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <ForgeCodexAdvisorPanel gearBag={gearBag} />
        </I18nextProvider>,
      );
    });
    const toggle = find('advisor-toggle');
    expect(toggle.type).toBe('button');
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    const controls = toggle.props['aria-controls'];
    expect(tree.root.findByProps({ id: controls }).props.hidden).toBe(true);
    expect(find('advisor-panel').props['aria-labelledby']).toBe(
      toggle.findByType('strong').props.id,
    );
    expect(read).not.toHaveBeenCalled();
    expect(deriveReport).not.toHaveBeenCalled();
    click('advisor-toggle');
    expect(find('advisor-toggle').props['aria-expanded']).toBe(true);
    expect(tree.root.findByProps({ id: controls }).props.hidden).toBe(false);
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expect(body()).toContain('Forge chances are unavailable');
    click('advisor-toggle');
    click('advisor-toggle');
    expect(read).toHaveBeenCalledTimes(1);
    expect(deriveReport).toHaveBeenCalledTimes(1);
  } finally {
    deriveReport.mockRestore();
  }
});

test('codex and advisor share aliased fields and cache failures across page and balance changes', () => {
  const quality = mock(() => 3);
  const broken = mock(() => {
    throw new Error('unavailable');
  });
  const item = {
    ...pieces[3],
    get quality() {
      return quality();
    },
  };
  const corrupt = {
    ...pieces[5],
    get quality() {
      return broken();
    },
  };
  const probability = mock(() => 61);
  const quote = [0, 0, 0, 61, 39];
  Object.defineProperty(quote, 3, { get: probability });
  const snapshot = {
    ...hero,
    gear_bag: [item, corrupt, item, corrupt],
    equip_summary: { equipped: { weapon_charm: item } },
    forge_odds: { '': quote, lotus: quote },
  };
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <ForgeCodexPanel
        {...forgeView({ hero: snapshot, res: { stone, ore: 100 } })}
      />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(300));
  });
  expect(quality).not.toHaveBeenCalled();
  click('toggle');
  click('advisor-toggle');
  click('sets');
  act(() => tree.update(page(600)));
  click('toggle');
  click('toggle');
  click('advisor-toggle');
  expect(quality).toHaveBeenCalledTimes(1);
  expect(broken).toHaveBeenCalledTimes(1);
  expect(probability).toHaveBeenCalledTimes(1);
  expect(body()).toContain('Chance to fill a gap 39%');
  expect(body()).toContain('Invalid entries');
  expect(find('advisor-report').findByType('progress').props.value).toBe(1);
});

test('an oversized bag cannot create free slots in the enclosing codex', () => {
  const view = forgeView({
    hero: { ...hero, gear_bag: new Array(2 ** 32 - 1) },
    res: { stone: 600, ore: 300 },
  });
  expect(deriveForgeCodex(view).free).toBe(0);
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <ForgeCodexPanel {...view} />
      </I18nextProvider>,
    );
  });
  click('toggle');
  click('advisor-toggle');
  expect(body()).toContain('Can forge now 0');
  expect(find('advisor-report').findAllByType('progress')).toHaveLength(0);
});

test('in the codex the guide follows the selected plan and stock without selecting or forging', () => {
  const onSelect = mock(() => {});
  const page = (data, catalyst = '', stone = 300) => (
    <I18nextProvider i18n={i18n}>
      <ForgeCodexPanel
        {...forgeView({
          hero: data,
          res: { stone, ore: 300 },
          rare: { lotus: 1 },
        })}
        catalyst={catalyst}
        onSelect={onSelect}
      />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(hero));
  });
  click('toggle');
  click('advisor-toggle');
  expect(body()).toContain('Chance to fill a gap 99%');
  expect(body()).toContain('1 more to reach 5 combinations.');
  act(() => tree.update(page(hero, 'lotus')));
  expect(body()).toContain('Chance to fill a gap 61%');
  act(() => tree.update(page(hero, 'lotus', 0)));
  expect(body()).toContain('You need more materials');
  act(() => tree.update(page({ ...hero, cave: { forge: 0 } })));
  expect(
    JSON.stringify(
      find('advisor-report')
        .findAllByType('p')
        .map((p) => p.children),
    ),
  ).toContain('Build the forge first');
  const full = Array.from({ length: 40 }, (_, i) => ({
    ...pieces[0],
    id: i + 1,
  }));
  act(() => tree.update(page({ ...hero, gear_bag: full })));
  expect(body()).toContain('Make room in your bag first');
  act(() =>
    tree.update(
      page(
        { ...hero, gear_bag: pieces.filter((g) => g.quality >= 3) },
        'lotus',
      ),
    ),
  );
  expect(body()).toContain('Your next forge cannot fill a gap');
  act(() => tree.update(page({ ...hero, gear_bag: pieces })));
  expect(body()).toContain('You have every quality for every slot.');
  expect(body()).not.toContain('Chance to fill a gap');
  expect(body()).not.toMatch(/wendao\.|\{\{|NaN|Infinity|\p{Script=Han}/u);
  expect(onSelect).not.toHaveBeenCalled();
});
