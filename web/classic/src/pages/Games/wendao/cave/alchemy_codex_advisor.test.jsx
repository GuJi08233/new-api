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
import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import ja from '../../../../i18n/locales/ja.json';
import ru from '../../../../i18n/locales/ru.json';
import vi from '../../../../i18n/locales/vi.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import tw from '../../../../i18n/locales/zh-TW.json';
import AlchemyCodexAdvisorPanel from './AlchemyCodexAdvisorPanel';
import { deriveAlchemyCodex } from './alchemy_codex';
import * as advisor from './alchemy_codex_advisor';

const languages = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
const rules = {
  max_stack: 99,
  slots: [0, 1, 1, 1, 1, 2],
  recipes: [
    {
      id: 'cuiti',
      furnace: 1,
      hours: 1,
      cost: { stone: 80, herb: 160 },
      yield: 2,
      graded: true,
    },
    {
      id: 'jingang',
      furnace: 2,
      hours: 2,
      cost: { stone: 120, herb: 100, ore: 160 },
      yield: 2,
      graded: true,
    },
    {
      id: 'longhu',
      furnace: 4,
      hours: 3,
      cost: { stone: 400, herb: 300 },
      rare: 'zhuguo',
      rare_n: 1,
      yield: 2,
      graded: true,
    },
  ],
};
const hero = {
  cave: { furnace: 5 },
  furnace_slots: 2,
  furnaces: [],
  elixirs: { cuiti: [1, 0, 0] },
  mastery: { jingang: 1 },
};
const snapshot = {
  rules,
  hero,
  res: { stone: 500, herb: 350, ore: 200 },
  rare: {},
};
let tree;

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(child, lng = 'en') {
  const instance = i18next.createInstance();
  instance.init({
    lng,
    fallbackLng: false,
    resources: { [lng]: languages[lng] },
    interpolation: { escapeValue: false },
  });
  act(() => {
    tree = create(<I18nextProvider i18n={instance}>{child}</I18nextProvider>);
  });
}

const find = (name) =>
  tree.root.findByProps({ 'data-testid': 'alchemy-codex-advisor-' + name });
const toggle = () => act(() => find('toggle').props.onClick());

test('derives collection progress, milestones, shortages, craftable batches, and order', () => {
  const report = advisor.deriveAlchemyCodexAdvisor(snapshot);
  expect(report).toMatchObject({
    total: 3,
    collected: 2,
    missing: 1,
    level: 5,
    free: 2,
    milestone: null,
  });
  expect(report.craftable.map(({ id }) => id)).toEqual(['cuiti', 'jingang']);
  expect(report.shortages).toEqual([
    expect.objectContaining({
      id: 'longhu',
      shortageKeys: ['zhuguo'],
    }),
  ]);
  expect(report.order).toEqual(['cuiti', 'jingang', 'longhu']);
  expect(report.recipes.find(({ id }) => id === 'longhu')).toMatchObject({
    canCraft: false,
    maxBatches: 0,
  });
});

test('matches codex unlocks, material caps and shortages for omitted zero stocks', () => {
  const input = {
    ...snapshot,
    hero: { ...hero, cave: { furnace: 2 }, furnace_slots: 1 },
    res: { stone: 400, herb: 300 },
    rare: { zhuguo: 1 },
  };
  const report = advisor.deriveAlchemyCodexAdvisor(input);
  const codex = deriveAlchemyCodex(input);
  expect(report.milestone).toMatchObject({
    level: 4,
    gap: 2,
    remaining: 1,
    ids: ['longhu'],
  });
  for (const [index, row] of codex.recipes.entries()) {
    expect(report.recipes[index]).toMatchObject({
      id: row.id,
      unlocked: row.unlocked,
      maxBatches: row.maxBatches,
      availableNow: row.availableNow,
      shortageKeys: row.shortageKeys,
    });
  }
  expect(report.shortages[0].shortages).toMatchObject([
    { key: 'ore', missing: 160 },
  ]);
});

test('recommends an uncollected brew first and counts successful batches after use', () => {
  const input = {
    ...snapshot,
    hero: { ...hero, furnaces: [{}], elixirs: { cuiti: [99, 99, 99] } },
    rare: { zhuguo: 1 },
  };
  const report = advisor.deriveAlchemyCodexAdvisor(input);
  expect(report.priority.id).toBe('longhu');
  expect(report.order).toEqual(['longhu', 'cuiti', 'jingang']);
  expect(report.craftable.map((row) => row.availableNow)).toEqual([1, 1, 1]);
  const completed = advisor.deriveAlchemyCodexAdvisor({
    ...input,
    hero: {
      ...input.hero,
      furnaces: [{}, {}],
      mastery: { jingang: 1, longhu: 10 },
    },
  });
  expect(completed).toMatchObject({
    complete: true,
    missing: 0,
    craftable: [],
  });
});

test('counts each own recipe once on frozen, sparse snapshots', () => {
  const recipes = [rules.recipes[0], { ...rules.recipes[0], furnace: 2 }];
  Object.setPrototypeOf(recipes, { 2: rules.recipes[1] });
  recipes.length = 3;
  const input = Object.freeze({
    rules: Object.freeze({ recipes: Object.freeze(recipes) }),
    hero: Object.freeze({
      ...hero,
      elixirs: Object.create({ cuiti: [1, 0, 0] }),
      mastery: Object.create({ cuiti: 1 }),
    }),
    res: Object.freeze(Object.create({ stone: 800, herb: 800 })),
  });
  const report = advisor.deriveAlchemyCodexAdvisor(input);
  expect(report).toMatchObject({ total: 1, collected: 0, craftable: [] });
  expect(report.recipes[0]).toMatchObject({
    furnace: 1,
    shortageKeys: ['stone', 'herb'],
  });
});

test('invalid snapshots, inherited fields and unknown ids cannot invent progress', () => {
  for (const invalid of [
    null,
    [],
    {},
    Object.create(snapshot),
    { rules },
    { ...snapshot, hero: null },
  ])
    expect(advisor.deriveAlchemyCodexAdvisor(invalid)).toBeNull();
  const recipe = rules.recipes[0];
  expect(
    advisor.deriveAlchemyCodexAdvisor({
      ...snapshot,
      rules: {
        recipes: [
          Object.create(recipe),
          ...[
            '__proto__',
            'constructor',
            'prototype',
            'toString',
            'unknown',
          ].map((id) => ({ ...recipe, id })),
          { ...recipe, furnace: 15 },
        ],
      },
    }),
  ).toBeNull();
});

test('rejects invalid levels, stock, costs and mastery without treating them as zero', () => {
  for (const value of [
    NaN,
    Infinity,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
  ]) {
    const report = advisor.deriveAlchemyCodexAdvisor({
      ...snapshot,
      res: { ...snapshot.res, stone: value },
      hero: {
        ...hero,
        mastery: { cuiti: value },
        elixirs: { jingang: [0, value, 1] },
      },
    });
    expect(report).toMatchObject({ collected: 0, craftable: [] });
    expect(report.recipes[0]).toMatchObject({
      shortages: [],
      maxBatches: null,
    });
    expect(
      advisor.deriveAlchemyCodexAdvisor({
        ...snapshot,
        hero: { ...hero, cave: { furnace: value } },
      }),
    ).toBeNull();
    expect(
      advisor.deriveAlchemyCodexAdvisor({
        ...snapshot,
        rules: { recipes: [{ ...rules.recipes[0], cost: { stone: value } }] },
      }).craftable,
    ).toEqual([]);
  }
});

test('explicit zero costs follow the codex slot limit, even without stock', () => {
  const input = {
    rules: {
      ...rules,
      recipes: [{ ...rules.recipes[0], cost: { stone: 0, herb: 0 } }],
    },
    hero: { cave: { furnace: 5 }, furnaces: [{}] },
  };
  const [recipe] = deriveAlchemyCodex(input).recipes;
  expect(recipe.availableNow).toBe(1);
  expect(advisor.deriveAlchemyCodexAdvisor(input).recipes[0]).toMatchObject({
    maxBatches: recipe.maxBatches,
    availableNow: recipe.availableNow,
    canCraft: true,
  });
  expect(
    advisor.deriveAlchemyCodexAdvisor({
      ...input,
      hero: { ...input.hero, furnaces: [{}, {}] },
    }).craftable,
  ).toEqual([]);
});

test('unknown or incomplete costs never grant a free batch', () => {
  for (const cost of [
    undefined,
    {},
    { stone: undefined },
    { stone: 1, unknown: 5 },
    Object.create({ stone: 10 }),
  ]) {
    const report = advisor.deriveAlchemyCodexAdvisor({
      ...snapshot,
      rules: { recipes: [{ ...rules.recipes[0], cost }] },
    });
    expect(report.craftable).toEqual([]);
  }
  const report = advisor.deriveAlchemyCodexAdvisor({
    ...snapshot,
    rules: {
      recipes: [{ ...rules.recipes[2], rare: undefined, rare_n: undefined }],
    },
  });
  expect(report.craftable).toEqual([]);
});

test('invalid slots and unreadable furnace counts cannot suggest opening a furnace', () => {
  const furnaces = mock(() => {
    throw Error('unreadable');
  });
  for (const invalid of [
    { ...hero, furnace_slots: 4 },
    { ...hero, furnaces: new Array(4) },
    Object.defineProperty({ ...hero }, 'furnaces', { get: furnaces }),
  ]) {
    const report = advisor.deriveAlchemyCodexAdvisor({
      ...snapshot,
      hero: invalid,
    });
    expect(report).toMatchObject({ free: null, craftable: [] });
    expect(report.recipes[0].availableNow).toBeNull();
  }
  expect(furnaces).toHaveBeenCalledTimes(1);
});

test('reads aliased stock getters once and keeps inaccessible quantities unknown', () => {
  const stone = mock(() => {
    throw Error('unreadable');
  });
  const herb = mock(() => 350);
  const res = Object.freeze(
    Object.defineProperties(
      { ore: 160 },
      {
        stone: { get: stone },
        herb: { get: herb },
      },
    ),
  );
  const report = advisor.deriveAlchemyCodexAdvisor({ ...snapshot, res });
  expect(report.craftable).toEqual([]);
  expect(report.recipes[0]).toMatchObject({ maxBatches: null, shortages: [] });
  expect(stone).toHaveBeenCalledTimes(1);
  expect(herb).toHaveBeenCalledTimes(1);
});

test('reads throwing getters once and does not derive while collapsed', () => {
  const calls = mock(() => {
    throw Error('unreadable');
  });
  const heroWithGetter = Object.defineProperty({ ...hero }, 'elixirs', {
    get: calls,
  });
  const props = { ...snapshot, hero: heroWithGetter };
  render(<AlchemyCodexAdvisorPanel {...props} />);
  expect(calls).not.toHaveBeenCalled();
  toggle();
  expect(calls).toHaveBeenCalledTimes(1);
  toggle();
  toggle();
  expect(calls).toHaveBeenCalledTimes(1);
});

test.each(Object.keys(languages))(
  'panel renders localized shortages without fallback keys in %s',
  (lng) => {
    const derive = spyOn(advisor, 'deriveAlchemyCodexAdvisor');
    try {
      render(<AlchemyCodexAdvisorPanel {...snapshot} />, lng);
      expect(find('toggle').props['aria-expanded']).toBe(false);
      expect(derive).not.toHaveBeenCalled();
      toggle();
      const body = JSON.stringify(tree.toJSON());
      const { translation } = languages[lng];
      expect(body).toContain(
        translation['games.wendao.alchemyCodexAdvisor.title'],
      );
      expect(body).toContain(translation['wendao.alchemyCodex.rare.zhuguo']);
      expect(body).not.toMatch(/alchemyCodex|zhuguo|{{|NaN|Infinity|undefined/);
      expect(derive).toHaveBeenCalledTimes(1);
    } finally {
      derive.mockRestore();
    }
  },
);

test('an untrusted second argument cannot supply recipe rows or a reader', () => {
  const read = mock(() => {
    throw Error('untrusted reader');
  });
  expect(
    advisor.deriveAlchemyCodexAdvisor(snapshot, {
      get recipes() {
        return read();
      },
    }),
  ).toEqual(advisor.deriveAlchemyCodexAdvisor(snapshot));
  expect(read).not.toHaveBeenCalled();
});
