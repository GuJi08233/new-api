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
import { act as renderAct, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import AlchemyCodexPanel from './AlchemyCodexPanel';
import {
  alchemyGradeOdds,
  deriveAlchemyCodex,
  formatCodexBatches,
} from './alchemy_codex';

const i18n = i18next.createInstance();

const rules = {
  max_stack: 99,
  furnace_score: 4,
  stoke_bonus: 15,
  golden_max: 2,
  mastery_score: 2,
  mastery_max: 10,
  grade_high: 110,
  grade_mid: 70,
  fires: [
    { key: 'gentle', score: 20, time_pct: 150, explode: 0 },
    { key: 'steady', score: 0, time_pct: 100, explode: 0 },
    { key: 'fierce', score: -10, time_pct: 50, explode: 15 },
  ],
  recipes: [
    {
      id: 'cuiti',
      furnace: 1,
      hours: 1,
      cost: { stone: 80, herb: 160 },
      yield: 2,
      effect: [2, 3, 4],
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
      effect: [1, 1, 1],
      battles: [3, 4, 5],
      graded: true,
    },
  ],
};

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

test('derives unlocks, material limits, fire odds, and time without mutation', () => {
  const hero = {
    cave: { furnace: 2 },
    furnace_base_score: 8,
    mastery: { cuiti: 3 },
    elixirs: { cuiti: [1, 0, 0] },
  };
  const res = { stone: 250, herb: 500, ore: 0 };
  const rare = { zhuguo: 0 };
  const before = JSON.stringify({ hero, res, rare });
  const codex = deriveAlchemyCodex({ rules, hero, res, rare });

  expect(codex.level).toBe(2);
  expect(codex.recipes[0].unlocked).toBe(true);
  expect(codex.recipes[0].maxBatches).toBe(3);
  expect(codex.recipes[0].shortageKeys).toEqual([]);
  expect(codex.recipes[0].fireStats.gentle.seconds).toBe(5400);
  expect(codex.recipes[0].fireStats.steady.odds).toEqual([56, 40, 4]);
  expect(codex.recipes[1].unlocked).toBe(false);
  expect(codex.recipes[1].maxBatches).toBe(0);
  expect(codex.recipes[1].shortageKeys).toContain('zhuguo');
  expect(codex.recommendedFire).toBe('gentle');
  expect(JSON.stringify({ hero, res, rare })).toBe(before);
});

test('accepts derived bonus sources and preserves explicit zero values', () => {
  const codex = deriveAlchemyCodex({
    rules,
    hero: { cave: { furnace: 1 }, furnace_base_score: 4 },
    res: { stone: 80, herb: 160 },
    bonuses: {
      quality_score: 31,
      double_pct: 12,
      sources: [
        { key: 'furnace', kind: 'quality', current: 4, next: 4 },
        { key: 'manual', kind: 'double', current: 0, next: 3 },
      ],
    },
  });
  expect(codex.baseQuality).toBe(4);
  expect(codex.doublePct).toBe(12);
  expect(codex.sources[1].current).toBe(0);
  expect(codex.sources[1].next).toBe(3);
});

let panel;
afterEach(() => {
  renderAct(() => panel?.unmount());
  panel = null;
});

function renderPanel(props = {}) {
  renderAct(() => {
    panel = create(
      <I18nextProvider i18n={i18n}>
        <AlchemyCodexPanel
          rules={rules}
          hero={{ cave: { furnace: 2 }, furnace_base_score: 8, mastery: {} }}
          res={{ stone: 500, herb: 500 }}
          rare={{ zhuguo: 0 }}
          {...props}
        />
      </I18nextProvider>,
    );
  });
  return panel;
}

test('renders the codex without Semi UI and links recipe and fire selection', () => {
  const onSelect = mock(() => {});
  const onFireChange = mock(() => {});
  const tree = renderPanel({ onSelect, onFireChange });
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Elixir Codex & Fire Control');
  expect(text).toContain(en.translation['淬体丹']);
  expect(text).toContain('Materials are short');
  expect(text).not.toMatch(/wendao\.alchemyCodex\./);

  const fierce = tree.root.findByProps({
    'data-testid': 'alchemy-codex-fire-fierce',
  });
  renderAct(() => fierce.props.onClick());
  expect(onFireChange).toHaveBeenLastCalledWith('fierce');

  const select = tree.root.findByProps({
    'data-testid': 'alchemy-codex-select-cuiti',
  });
  renderAct(() => select.props.onClick());
  expect(onSelect).toHaveBeenLastCalledWith('cuiti', 'steady');
});

test('mind panel is collapsed by default and can expand', () => {
  const tree = renderPanel();
  const toggle = tree.root.findByProps({
    'data-testid': 'alchemy-codex-mind-toggle',
  });
  expect(JSON.stringify(tree.toJSON())).not.toContain('Quality sources');
  renderAct(() => toggle.props.onClick());
  expect(JSON.stringify(tree.toJSON())).toContain('Quality sources');
});

test.each([
  [-6, [76, 24, 0]],
  [10, [60, 40, 0]],
  [11, [59, 40, 1]],
  [69, [1, 40, 59]],
  [70, [0, 40, 60]],
  [109, [0, 1, 99]],
  [110, [0, 0, 100]],
])('grade distribution at score %i includes rolls 0 and 99', (score, odds) => {
  expect(alchemyGradeOdds(score, rules)).toEqual(odds);
});

test('old views use the supplied base once, without inventing tide or doubling bonuses', () => {
  const hero = {
    cave: { furnace: 4 },
    tide: { tide: { key: 'alchemy_flame' } },
    divination: { blessing: 'alchemy', bonus: 6 },
    mastery: { cuiti: Number.MAX_SAFE_INTEGER + 1 },
    furnace_base_score: 34,
  };
  const codex = deriveAlchemyCodex({ rules, hero });
  expect(codex.baseQuality).toBe(34);
  expect(codex.doublePct).toBeNull();
  expect(codex.sources.map(({ key, current }) => [key, current])).toEqual([
    ['furnace', 16],
    ['other', 18],
  ]);
  expect(codex.recipes[0].fireStats.fierce).toMatchObject({
    score: 44,
    seconds: 1800,
    explode: 15,
    odds: [26, 40, 34],
  });
  const stoked = deriveAlchemyCodex({ rules, hero, stoked: true });
  expect(stoked.recipes[0].fireStats.fierce.odds).toEqual([11, 40, 49]);
  const legacy = deriveAlchemyCodex({
    rules,
    hero: { ...hero, furnace_base_score: null },
  });
  expect(legacy.baseQuality).toBe(16);
  const panel = renderPanel({ hero });
  renderAct(() =>
    panel.root.findByProps({ 'data-testid': 'alchemy-codex-mind-toggle' }).props.onClick(),
  );
  expect(JSON.stringify(panel.toJSON())).not.toContain('Double yield chance');
});

test('rare and common costs limit batches independently of occupied slots or bag space', () => {
  const golden = {
    id: 'jiuzhuan',
    furnace: 8,
    hours: 8,
    graded: false,
    cost: { stone: 4000, herb: 2000, ore: 1500, rep: 0 },
    rare: 'lotus',
    rare_n: 2,
    yield: 1,
    effect: [1, 1, 1],
  };
  const hero = {
    cave: { furnace: 8 },
    furnace_slots: 2,
    furnaces: [{}, {}],
    elixirs: { jiuzhuan: [0, 0, 99] },
    alchemy_bonuses: { quality_score: 55, double_pct: 120 },
  };
  const input = {
    rules: { ...rules, recipes: [golden] },
    hero,
    res: { stone: 20000, herb: 6000, ore: 5000 },
    rare: { lotus: 5 },
    stoked: true,
  };
  const codex = deriveAlchemyCodex(input);
  expect(codex.baseQuality).toBe(55);
  expect(codex.doublePct).toBe(100);
  const [recipe] = codex.recipes;
  expect(recipe.maxBatches).toBe(2);
  expect(recipe.availableNow).toBe(0);
  expect(recipe.yield).toBe(1);
  expect(recipe.recommendedFire).toBe('steady');
  expect(recipe.fireStats.fierce).toMatchObject({
    odds: [0, 0, 100],
    seconds: 14400,
    explode: 15,
    stokeBonus: 0,
  });
  expect(
    deriveAlchemyCodex({ ...input, hero: { ...hero, furnaces: [{}] } })
      .recipes[0].availableNow,
  ).toBe(1);
  const [short] = deriveAlchemyCodex({
    ...input,
    res: { stone: 3999, herb: 2000, ore: 1490 },
    rare: { lotus: 1 },
  }).recipes;
  expect(short.shortages).toEqual({ stone: 1, ore: 10, lotus: 1 });
  expect(short.maxBatches).toBe(0);
});

test('codex shows the chosen fire time, exact shortages, and one simulated stoke', () => {
  const tree = renderPanel({
    hero: {
      cave: { furnace: 4 },
      furnace_slots: 1,
      furnaces: [],
      temper_cap: 20,
      alchemy_bonuses: {
        quality_score: 20,
        double_pct: 6,
        sources: [
          { key: 'furnace', kind: 'quality', current: 16 },
          { key: 'manual', kind: 'quality', current: 4 },
          { key: 'manual', kind: 'double', current: 6, next: 3 },
        ],
      },
    },
    activeFire: 'fierce',
    selectedRecipe: 'longhu',
    res: { stone: 395, herb: 300 },
  });
  const body = () => JSON.stringify(tree.toJSON());
  const card = tree.root.findByProps({
    'data-testid': 'alchemy-codex-recipe-longhu',
  });
  const labels = card.findAllByType('span').flatMap((span) => span.children);
  expect(labels).toContain('90 min');
  expect(labels).toContain('Short by 5');
  expect(labels).toContain('Short by 1');
  expect(body()).toContain('Superior 5 battles');
  expect(body()).toContain('Quality score 10');
  const stoke = tree.root.findByProps({ className: 'ac-stoke' });
  renderAct(() => stoke.props.onClick());
  expect(body()).toContain('Quality score 25');
  expect(body()).toContain('Superior if successful 15%');
  renderAct(() => stoke.props.onClick());
  expect(body()).toContain('Quality score 10');
  renderAct(() =>
    tree.root.findByProps({ 'data-testid': 'alchemy-codex-mind-toggle' }).props.onClick(),
  );
  expect(body()).toContain('Sect alchemy hall only');
  expect(body()).toContain('Double yield chance 6%');
  expect(body()).not.toMatch(/wendao\.alchemyCodex\.|{{/);
});

test('missing costs stay unknown and zero costs do not divide by zero or bypass slot limits', () => {
  const recipe = rules.recipes[0];
  const { recipes } = deriveAlchemyCodex({
    rules: {
      ...rules,
      recipes: [
        { ...recipe, cost: undefined },
        { ...recipe, cost: { stone: 0, herb: 0 } },
      ],
    },
    hero: { cave: { furnace: 1 }, furnace_slots: 1 },
  });
  expect(formatCodexBatches(recipes[0].maxBatches)).toBe('—');
  expect(recipes[0].availableNow).toBeNull();
  expect(formatCodexBatches(recipes[1].maxBatches)).toBe('∞');
  expect(recipes[1].availableNow).toBe(1);
});
