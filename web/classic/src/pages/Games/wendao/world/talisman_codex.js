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

import { gearAffixWeight } from '../cave/text';
import { content, skillOf } from '../doufa/engine';

// pkg/wendao/forge.go: a short rule response is not a lower level cap.
const MAX_REFINE = 10;
const EMPTY = Object.freeze([]);
const list = (value) => (Array.isArray(value) ? value : EMPTY);
export const isTalismanId = (id) =>
  typeof id === 'string' &&
  /^[a-z][a-z0-9_]*$/.test(id) &&
  id !== 'constructor';
const amount = (n, fallback = 0) =>
  Number.isSafeInteger(n) && n >= 0 ? n : fallback;

// Both the API snapshot and the component's flat props go through this
// boundary. Retain stable rule/collection references, never the clock or hero.
export function talismanView(input) {
  const { hero, res, rare, rules, arms = hero?.arms, sects } = input ?? {};
  const flat = hero || rules || arms || res || rare ? {} : (input ?? {});
  const refine = rules?.refine;
  return {
    steps: list(refine?.steps ?? flat.steps),
    kinds: refine?.kinds ?? flat.kinds,
    hpPerLevel: amount(refine?.hp ?? flat.hpPerLevel) || 3,
    blockPerLevel: amount(refine?.block ?? flat.blockPerLevel) || 2,
    edgeStep: amount(refine?.edge_step ?? flat.edgeStep) || 5,
    edgeCap: amount(refine?.strength_max ?? flat.edgeCap, 3),
    blessStep: amount(refine?.bless ?? flat.blessStep) || 10,
    armRules: list(rules?.arm_comprehend ?? flat.armRules),
    rewards: list(rules?.nodes ?? flat.rewards),
    forgeCosts: list(rules?.cave?.costs?.forge ?? flat.forgeCosts),
    sects: list(sects),
    relics: list(hero?.relics ?? flat.relics),
    worn: list(hero?.worn ?? flat.worn),
    levels: hero?.refine ?? flat.levels,
    blessings: hero?.bless ?? flat.blessings,
    bonuses: list(hero?.relic_bonuses ?? flat.bonuses),
    edgeTotal: amount(hero?.refine_bonus?.strength ?? flat.edgeTotal, null),
    forge: amount(hero?.cave?.forge ?? flat.forge),
    roomCap: amount(hero?.room_cap ?? flat.roomCap),
    realm: amount(hero?.realm ?? flat.realm),
    inBattle: Boolean(hero?.battle ?? flat.inBattle),
    nodes: hero?.nodes ?? flat.nodes,
    weapons: list(arms?.weapons ?? flat.weapons),
    skills: list(arms?.skills ?? flat.skills),
    equipped: list(arms?.loadout?.weapons ?? flat.equipped),
    spell: arms?.loadout?.skill ?? flat.spell,
    sect: hero?.identity === 'disciple' ? hero.path?.sect : flat.sect,
    rank: amount(hero?.path?.rank ?? flat.rank),
    merit: amount(hero?.path?.merit ?? flat.merit),
    stone: amount(res?.stone ?? flat.stone),
    ore: amount(res?.ore ?? flat.ore),
    essence: amount(hero?.essence ?? flat.essence),
    lingzhi: amount(rare?.lingzhi ?? flat.lingzhi),
    lotus: amount(rare?.lotus ?? flat.lotus),
    hp: amount(hero?.max_hp ?? flat.hp),
    strength: amount(hero?.strength ?? flat.strength),
    block: amount(hero?.block ?? flat.block),
    guardBuff: amount(hero?.buffs?.jingang?.power ?? flat.guardBuff),
    hpCap: amount(hero?.sheet?.hp_cap ?? flat.hpCap, 999),
    strengthCap: amount(hero?.sheet?.strength_cap ?? flat.strengthCap, 10),
    blockCap: amount(hero?.sheet?.block_cap ?? flat.blockCap, 99),
    mods: hero?.fight_mods ?? flat.mods,
  };
}

function budget(view, cost) {
  const items = [];
  let coverage = 1;
  let share = 0;
  for (const [key, need] of Object.entries(cost)) {
    if (!need) continue;
    const have = view[key];
    items.push({ key, have, need, missing: Math.max(0, need - have) });
    coverage = Math.min(coverage, have / need);
    share += need / Math.max(1, have);
  }
  return { items, coverage, share };
}

// Hero.journeySetup applies the base stat caps before elixirs. Only the
// additional points can cross a ward threshold or use remaining modifier room.
function refineGain(view, kind, delta, worn, edgeRoom) {
  const raw = { vital: 'hp', guard: 'block', edge: 'strength' }[kind];
  const room = Math.max(0, view[raw + 'Cap'] - view[raw]);
  const effective = kind === 'edge' ? Math.min(edgeRoom, delta) : delta;
  const added = worn ? Math.min(room, effective) : 0;
  const block = view.block + view.guardBuff;
  const before = view.mods;
  const vigor = kind === 'edge' ? 0 : added;
  const damage = kind === 'edge' ? added * 5 : 0;
  const ward =
    kind === 'guard'
      ? Math.floor((block + added) / 12) - Math.floor(block / 12)
      : 0;
  return {
    vigor: Math.max(0, Math.min(vigor, 500 - amount(before?.vigor))),
    damage: Math.max(0, Math.min(damage, 300 - amount(before?.damage))),
    ward: Math.max(0, Math.min(ward, 5 - amount(before?.ward))),
  };
}

// Both tables currently charge only stone and ore. Never present a partial
// price or silently ignore an unrecognized material in a corrupted response.
function validCost(cost) {
  return (
    amount(cost?.stone) > 0 &&
    amount(cost?.ore) > 0 &&
    Object.keys(cost).every((key) => key === 'stone' || key === 'ore')
  );
}

function relicPlans(view) {
  const { kinds, edgeStep, steps } = view;
  const max = MAX_REFINE;
  if (!steps.length || steps.length > max) return [];
  // Every relic uses the same RefineStepOf table. Validate it once. A missing
  // high-rank rare must not make an unaffordable attempt look free.
  const quotes = [];
  for (const [i, step] of steps.entries()) {
    const level = i + 1;
    const cost = step?.cost;
    const rare = level >= 9 ? 'lotus' : level >= 6 ? 'lingzhi' : undefined;
    if (
      step?.level !== level ||
      !validCost(cost) ||
      !amount(step.chance) ||
      step.chance > 100 ||
      step.rare !== rare
    ) {
      break;
    }
    quotes.push({
      level,
      chance: step.chance,
      rare,
      attempt: rare ? { ...cost, [rare]: 1 } : cost,
    });
  }
  // Building starts at the current forge, independently of the relic level.
  const expansion = [];
  let stone = 0;
  let ore = 0;
  for (let i = view.forge; i < max; i++) {
    const cost = view.forgeCosts?.[i];
    if (!validCost(cost)) break;
    stone += cost.stone;
    ore += cost.ore;
    if (!Number.isSafeInteger(stone) || !Number.isSafeInteger(ore)) break;
    expansion[i] = { stone, ore };
  }
  const owned = new Set(view.relics.filter(isTalismanId));
  const worn = new Set(view.worn.filter(isTalismanId));
  const bonuses = new Map();
  for (const bonus of view.bonuses) {
    if (worn.has(bonus?.id)) bonuses.set(bonus.id, bonus);
  }
  const rewards = new Map();
  for (const node of view.rewards) {
    if (isTalismanId(node?.relic) && isTalismanId(node.id))
      rewards.set(node.relic, node.id);
  }
  let edgeTotal = view.edgeTotal;
  if (edgeTotal === null) {
    edgeTotal = 0;
    for (const id of worn) {
      if (
        owned.has(id) &&
        (kinds?.[id] ?? bonuses.get(id)?.refine_kind) === 'edge'
      ) {
        edgeTotal += Math.floor(amount(view.levels?.[id]) / edgeStep);
      }
    }
  }
  const edgeRoom = Math.max(0, view.edgeCap - edgeTotal);
  const plans = [];
  for (const id of new Set([...owned, ...rewards.keys()])) {
    const active = worn.has(id) && owned.has(id);
    const saved = owned.has(id) ? view.levels?.[id] : undefined;
    const level = Math.min(max, amount(saved));
    const validLevel = saved === undefined || saved === level;
    const canRefine = owned.has(id) && !view.inBattle && validLevel;
    const route = kinds?.[id] ?? bonuses.get(id)?.refine_kind;
    const kind = ['guard', 'edge'].includes(route) ? route : 'vital';
    const unit = kind === 'guard' ? view.blockPerLevel : view.hpPerLevel;
    const points = (n) =>
      kind === 'edge' ? Math.floor(n / edgeStep) : unit * n;
    const current = points(level);
    const bless = owned.has(id)
      ? Math.min(100, amount(view.blessings?.[id]))
      : 0;
    const cost = { stone: 0, ore: 0, lingzhi: 0, lotus: 0 };
    const path = [];
    let maxUpgrades = 0;
    // RefineStep.rare consumes one per attempt. A success clears all blessing.
    for (let i = level; validLevel && i < quotes.length; i++) {
      const step = quotes[i];
      cost.stone += step.attempt.stone;
      cost.ore += step.attempt.ore;
      if (!Number.isSafeInteger(cost.stone) || !Number.isSafeInteger(cost.ore))
        break;
      if (step.rare) cost[step.rare]++;
      const total = budget(view, cost);
      if (canRefine && step.level <= view.forge && total.coverage === 1) {
        maxUpgrades++;
      }
      const delta = points(i + 1) - current;
      const chance = Math.min(100, step.chance + (i === level ? bless : 0));
      const build = expansion[i];
      const withForge = build && {
        ...cost,
        stone: cost.stone + build.stone,
        ore: cost.ore + build.ore,
      };
      path.push({
        level: step.level,
        chance,
        attempts: 1 + Math.ceil((100 - chance) / view.blessStep),
        attempt: step.attempt,
        delta,
        gain: refineGain(view, kind, delta, active, edgeRoom),
        total,
        withForge:
          withForge &&
          Number.isSafeInteger(withForge.stone) &&
          Number.isSafeInteger(withForge.ore)
            ? budget(view, withForge)
            : null,
      });
    }
    const next = path[0];
    const full = path.at(-1)?.level === max ? path.at(-1) : null;
    const milestone = path.find((step) => step.delta);
    const gain = milestone?.gain;
    const benefit = gain
      ? gain.vigor +
        gain.damage * gearAffixWeight('damage') +
        gain.ward * gearAffixWeight('ward')
      : 0;
    plans.push({
      id,
      kind,
      active,
      level,
      max,
      current,
      path,
      next,
      full,
      bless,
      maxUpgrades,
      owned: owned.has(id),
      source: rewards.get(id),
      passive: active ? bonuses.get(id)?.mods : null,
      done: validLevel && level === max,
      eligible: canRefine && !!next && next.level <= view.forge,
      coverage: next?.total.coverage ?? 0,
      value:
        milestone && milestone.total.share > 0
          ? (benefit * next.chance) / (100 * milestone.total.share)
          : 0,
    });
  }
  return plans;
}

export function isKnownArm(kind, id) {
  if (!isTalismanId(id)) return false;
  return kind === 'weapon'
    ? Object.hasOwn(content.weapons, id)
    : kind === 'skill' && !!skillOf({ skill: id });
}

export function isComprehendRule(rule) {
  if (!isKnownArm(rule?.kind, rule?.target)) return false;
  const prefix = rule.kind === 'weapon' ? 'arm_' : 'skill_';
  return (
    rule.id === prefix + rule.target &&
    amount(rule.min_realm, -1) >= 0 &&
    (rule.alt_node === undefined || isTalismanId(rule.alt_node)) &&
    amount(rule.essence) > 0 &&
    amount(rule.stone) > 0
  );
}

export function meetsComprehendGate(view, rule) {
  return (
    view.realm >= rule.min_realm ||
    Boolean(rule.alt_node && amount(view.nodes?.[rule.alt_node]?.clears))
  );
}

// Match Fight.fire / Fight.cast, including integer division and the 4-tick
// weapon floor. Damage is per hit, never an assumed number of targets.
function combatStats(kind, id, mods) {
  if (!isTalismanId(id)) return null;
  const weapon = kind === 'weapon';
  const spec = weapon ? content.weapons[id] : skillOf({ skill: id });
  if (!spec?.cooldown) return null;
  const reduction = Math.min(80, amount(weapon ? mods?.haste : mods?.focus));
  return {
    damage: Math.floor(
      (amount(spec.damage) * (100 + Math.min(300, amount(mods?.damage)))) / 100,
    ),
    cooldown: Math.max(
      weapon ? 4 : 0,
      Math.floor((spec.cooldown * (100 - reduction)) / 100),
    ),
    cost: amount(spec.cost),
  };
}

function armPlans(view, kind) {
  const weapon = kind === 'weapon';
  const owned = new Set(
    (weapon ? view.weapons : view.skills).filter(isTalismanId),
  );
  const equipped = view.equipped;
  const saved = weapon ? equipped[0] : view.spell;
  const baseline = owned.has(saved) ? saved : null;
  const current = combatStats(kind, baseline, view.mods);
  const prefix = weapon ? 'arm_' : 'skill_';
  const rules = new Map();
  const offers = new Map();
  for (const rule of view.armRules) {
    if (isComprehendRule(rule) && rule.kind === kind)
      rules.set(rule.target, rule);
  }
  for (const sect of view.sects) {
    if (!isTalismanId(sect?.id)) continue;
    for (const good of list(sect.goods)) {
      if (
        !isTalismanId(good?.id) ||
        !good.id.startsWith(prefix) ||
        !amount(good.merit) ||
        amount(good.rank, -1) < 0
      ) {
        continue;
      }
      const id = good.id.slice(prefix.length);
      if (!offers.has(id)) offers.set(id, []);
      if (offers.get(id).some((offer) => offer.sect === sect.id)) continue;
      offers.get(id).push({
        sect: sect.id,
        rank: good.rank,
        merit: good.merit,
        eligible: sect.id === view.sect && view.rank >= good.rank,
      });
    }
  }
  const plans = [];
  for (const id of new Set([...owned, ...rules.keys(), ...offers.keys()])) {
    const stats = combatStats(kind, id, view.mods);
    if (!stats) continue;
    const rule = rules.get(id);
    const done = owned.has(id);
    const next =
      !done && rule
        ? budget(view, { stone: rule.stone, essence: rule.essence })
        : null;
    const gate = !view.inBattle && !!rule && meetsComprehendGate(view, rule);
    const sources = offers.get(id) ?? EMPTY;
    const exchange = sources.find((offer) => offer.eligible);
    const trade =
      !done && exchange ? budget(view, { merit: exchange.merit }) : null;
    const eligible = !done && (gate || !!trade);
    const options = [gate && next, trade].filter(Boolean);
    const coverage = Math.max(0, ...options.map((option) => option.coverage));
    const ready = options.filter((option) => option.coverage === coverage);
    const share = ready.length
      ? Math.min(...ready.map((option) => option.share))
      : 0;
    // Fight.cast: Lotus Ward heals instead of dealing damage. Meteor Fall's
    // splash is its impact radius, not the half-damage splash of thunder.
    const support = id === 'lotus_ward' ? skillOf({ skill: id }) : null;
    const difference = current
      ? {
          damage: stats.damage - current.damage,
          cooldown: stats.cooldown - current.cooldown,
          cost: stats.cost - current.cost,
        }
      : null;
    plans.push({
      id,
      kind,
      done,
      owned: done,
      rule,
      gate,
      next,
      sources,
      trade,
      eligible,
      coverage,
      active: done && (weapon ? equipped.includes(id) : id === view.spell),
      level: done ? 1 : 0,
      max: 1,
      maxUpgrades: coverage === 1 ? 1 : 0,
      baseline,
      stats,
      support: support ? { heal: support.heal, ward: support.ward } : null,
      splash:
        id === 'thunder' || id === 'thunder_seal'
          ? Math.floor(stats.damage / 2)
          : 0,
      difference,
      value:
        share > 0 && stats.cooldown > 0
          ? stats.damage / stats.cooldown / share
          : 0,
    });
  }
  return plans;
}

export function deriveTalismanCodex(input) {
  const view = talismanView(input);
  return {
    relics: relicPlans(view),
    weapons: armPlans(view, 'weapon'),
    skills: armPlans(view, 'skill'),
  };
}

// Compare like with like. Keep affordable actions first and completed paths
// last. Scores are only ordering hints, never awarded combat power.
export function rankTalismans(plans, sort = 'value') {
  return [...plans].sort((a, b) => {
    const locked = sort === 'locked' ? Number(a.owned) - Number(b.owned) : 0;
    const near =
      b.coverage - a.coverage || (b.next?.chance ?? 0) - (a.next?.chance ?? 0);
    return (
      locked ||
      Number(a.done) - Number(b.done) ||
      Number(b.maxUpgrades > 0) - Number(a.maxUpgrades > 0) ||
      Number(b.eligible) - Number(a.eligible) ||
      (sort === 'value'
        ? b.value - a.value || near
        : near || b.value - a.value) ||
      Number(b.active) - Number(a.active)
    );
  });
}
