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

import { gradeOdds } from './text';

export { gradeOdds as alchemyGradeOdds };

const integer = (value, fallback = 0) => {
  const n = Math.trunc(Number(value));
  if (value == null || !Number.isFinite(n)) return fallback;
  // 超过安全整数范围的旧档熟练度仍应按规则封顶，不能回落为零。
  return Math.max(
    Number.MIN_SAFE_INTEGER,
    Math.min(n, Number.MAX_SAFE_INTEGER),
  );
};
const amount = (value) => Math.max(0, integer(value));
const percent = (value) => Math.min(100, amount(value));

export function furnaceBaseScore(hero, rules, bonuses = hero?.alchemy_bonuses) {
  const room = amount(hero?.cave?.furnace) * amount(rules?.furnace_score);
  return Math.max(
    0,
    integer(hero?.furnace_base_score, integer(bonuses?.quality_score, room)),
  );
}

// 新炉预览与开炉按钮共用。已开炉直接使用服务端返回的快照分数。
export function brewPreview(hero, rules, recipe, fire, base, stoked = false) {
  const mastery = Math.min(
    amount(hero?.mastery?.[recipe.id]),
    amount(rules.mastery_max),
  );
  const masteryBonus = mastery * amount(rules.mastery_score);
  const stokeBonus = stoked && recipe.graded ? amount(rules.stoke_bonus) : 0;
  const fireScore = integer(fire.score);
  const score = base + fireScore + masteryBonus + stokeBonus;
  const seconds = Math.floor(
    (amount(recipe.hours) * 3600 * amount(fire.time_pct)) / 100,
  );
  return { score, mastery, masteryBonus, fireScore, stokeBonus, seconds };
}

// 库存能支持的总炉数与此刻能开几炉分开计算。收丹时才检查丹囊容量。
function recipeMaterials(recipe, res, rare) {
  const materials = [];
  for (const [key, value] of Object.entries(recipe.cost || {})) {
    const need = amount(value);
    if (need > 0) materials.push({ key, need, have: amount(res?.[key]) });
  }
  if (recipe.rare && amount(recipe.rare_n) > 0) {
    materials.push({
      key: recipe.rare,
      need: amount(recipe.rare_n),
      have: amount(rare?.[recipe.rare]),
      rare: true,
    });
  }
  const shortages = {};
  // 旧规则缺少材料数据时不推断为免费丹方。显式零消耗不参与除法。
  if (!materials.length && recipe.cost == null) {
    return { materials, shortages, limit: null };
  }
  let limit = Infinity;
  for (const { key, have, need } of materials) {
    if (have < need) shortages[key] = need - have;
    limit = Math.min(limit, Math.floor(have / need));
  }
  return { materials, shortages, limit };
}

// 品级概率以未炸炉为条件。同等期望品级时优先安全、再比较耗时。
function recommendFire(fireStats) {
  const ranked = Object.values(fireStats).sort(
    (a, b) =>
      b.quality - a.quality || a.explode - b.explode || a.seconds - b.seconds,
  );
  return ranked[0]?.key || '';
}

export function deriveAlchemyCodex({
  rules = {},
  hero = {},
  res,
  rare,
  bonuses = hero?.alchemy_bonuses,
  stoked = false,
} = {}) {
  const level = amount(hero?.cave?.furnace);
  const baseQuality = furnaceBaseScore(hero, rules, bonuses);
  const sources = (Array.isArray(bonuses?.sources) ? bonuses.sources : [])
    .filter(Boolean)
    .map((source) => ({
      key: source.key,
      kind: source.kind,
      current: amount(source.current),
      next: amount(source.next),
    }));
  if (!sources.some((source) => source.kind === 'quality')) {
    // 旧视图只有基准总分，不能据当前灵潮或卦象猜测已计入的分数。
    const room = Math.min(baseQuality, level * amount(rules.furnace_score));
    sources.push({ key: 'furnace', kind: 'quality', current: room, next: 0 });
    if (baseQuality > room) {
      sources.push({
        key: 'other',
        kind: 'quality',
        current: baseQuality - room,
        next: 0,
      });
    }
  }
  const doubleSources = sources.filter((source) => source.kind === 'double');
  const doublePct =
    bonuses?.double_pct != null
      ? percent(bonuses.double_pct)
      : doubleSources.length
        ? percent(doubleSources.reduce((n, source) => n + source.current, 0))
        : null;

  const fires = rules.fires || [];
  const slots = hero?.furnace_slots ?? rules.slots?.[level];
  const free =
    slots == null
      ? null
      : Math.max(0, amount(slots) - (hero?.furnaces?.length || 0));
  const recipes = (rules.recipes || []).map((recipe) => {
    const unlockLevel = amount(recipe.furnace);
    const unlocked = level >= unlockLevel;
    const { materials, shortages, limit } = recipeMaterials(recipe, res, rare);
    const maxBatches = unlocked ? limit : 0;
    const fireStats = {};
    for (const fire of fires) {
      const preview = brewPreview(
        hero,
        rules,
        recipe,
        fire,
        baseQuality,
        stoked,
      );
      const odds = recipe.graded
        ? gradeOdds(preview.score, rules)
        : [0, 0, 100];
      fireStats[fire.key] = {
        ...preview,
        key: fire.key,
        odds,
        upperRate: odds[2],
        quality: odds[0] + odds[1] * 2 + odds[2] * 3,
        explode: percent(fire.explode),
      };
    }
    return {
      ...recipe,
      unlocked,
      unlockLevel,
      materials,
      maxBatches,
      availableNow:
        free == null || maxBatches == null ? null : Math.min(maxBatches, free),
      shortages,
      shortageKeys: Object.keys(shortages),
      fireStats,
      recommendedFire: recommendFire(fireStats),
    };
  });
  const selected = recipes.find((recipe) => recipe.unlocked) || recipes[0];
  return {
    level,
    baseQuality,
    doublePct,
    sources,
    fires,
    recipes,
    recommendedFire: selected?.recommendedFire || '',
    selectedRecipe: selected?.id || '',
  };
}

export function formatCodexBatches(value) {
  if (value == null) return '—';
  return value === Infinity ? '∞' : String(amount(value));
}
