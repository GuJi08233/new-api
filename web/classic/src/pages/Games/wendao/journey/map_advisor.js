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

import { REGION_IDS } from '../duel/text';
import { PILLS, RARES, RESOURCES } from '../../sect/text';
import { GUIXU_SEA_NODES, GUIXU_SEA_SIDE, getRegionalQuestsMeta } from './text';

// pkg/wendao/content.go and journey.go. The server supplies current progress
// and drops. ExpNeed also lets us count future layers and check stale snapshots.
// trialChapter uses the final main boss of each chapter. A partial table
// ending at c5_taixu cannot establish that it was the last boss.
const TRIAL_BOSSES = ['c1_boss', 'c2_boss', 'c3_drake', 'c4_boss', 'c5_boss'];
const MAIN_CHAPTERS = TRIAL_BOSSES.length;
const MAX_COMPANIONS = 2;
const DAILY_REPEATS = 10;
const MAX_POTIONS = 9;
const CHOICE_REWARDS = [
  ['reward', RESOURCES],
  ['pills', PILLS],
  ['rare', RARES],
];
const MAX_LAYER = 9;
const REALM_EXP = [1, 4, 16, 70, 300, 1200, 4500];
const MAX_REALM = REALM_EXP.length - 1;
const expNeed = (realm, layer) =>
  Math.round(100 * REALM_EXP[realm] * (1 + 0.2 * (layer - 1)));

// Defensive work limits for corrupt snapshots, independent of game balance.
const NODE_LIMIT = 256;
const DETAIL_LIMIT = 16;
// Enough for all current first-clear items even if every node were open.
const ITEM_LIMIT = 64;
const REGIONAL_ESSENCE = new Map(
  Object.values(getRegionalQuestsMeta((s) => s)).map((quest) => [
    quest.endNode,
    quest.essenceBonus,
  ]),
);
const list = (value, limit = DETAIL_LIMIT) =>
  Array.isArray(value) ? value.slice(0, limit) : [];
const record = (v) => v && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const validId = (id) =>
  typeof id === 'string' &&
  /^[a-z][a-z0-9_]{0,63}$/.test(id) &&
  !Object.hasOwn(Object.prototype, id);
const stock = (bag, key) =>
  record(bag) ? (Object.hasOwn(bag, key) ? count(bag[key]) : 0) : null;
const combat = (node) => ['combat', 'elite', 'boss'].includes(node.kind);

// heroResources returns the shared storage alongside HeroView. Only stable
// references and scalar fields cross the memo boundary, never the clock.
export function mapAdvisorView(input) {
  const hero = input?.hero;
  const info = input?.info;
  const rules = Array.isArray(info?.nodes) ? info : (info?.journey ?? info);
  const path = info?.sect?.path;
  const res = input?.res ?? hero?.res;
  const realm = count(hero?.realm);
  const weekly = hero?.weekly;
  const key =
    realm !== null && realm < MAX_REALM && Array.isArray(rules?.break_keys)
      ? rules.break_keys[realm]
      : null;
  return {
    nodes: rules?.nodes,
    chapters: rules?.chapters,
    stepsUnlock: rules?.steps_unlock ?? 'c5_epilogue',
    dailyRepeats: rules?.daily_repeat_rewards,
    companionMax: rules?.companion_max,
    maxPotionStack: rules?.max_potion_stack,
    foundRealm: path?.found_realm,
    foundCost: path?.found_cost,
    realm,
    layer: hero?.layer,
    exp: hero?.exp,
    bottleneck: hero?.bottleneck,
    breakKey: key,
    heroKey: hero?.break_key,
    keyNode: hero?.break_key_node,
    keys: hero?.keys,
    chance: hero?.break_chance?.[0],
    boosted: hero?.break_chance?.[1],
    pills: stock(input?.pills ?? hero?.pills, 'break'),
    potions: hero?.potions,
    relics: hero?.relics,
    bagSize: Array.isArray(hero?.gear_bag) ? hero.gear_bag.length : null,
    maxBag: rules?.equip?.max_bag,
    stone: stock(res, 'stone'),
    herb: stock(res, 'herb'),
    ore: stock(res, 'ore'),
    rep: stock(res, 'rep'),
    essence: count(hero?.essence),
    records: hero?.nodes,
    open: hero?.open,
    ready: hero?.ready,
    readyThrough: input?.readyThrough,
    repeats: hero?.repeats_left,
    stepsOpen: hero?.steps_open === true,
    weeklyOpen: Boolean(
      record(weekly) &&
      weekly.unlocked !== false &&
      (weekly.unlocked === true || weekly.week || weekly.trials?.length),
    ),
    companions: hero?.companions,
    identity: hero?.identity,
    fighting: Boolean(hero?.battle),
    dueling: input?.dueling === true,
    away: Boolean(hero?.travel || hero?.meditation),
  };
}

// Each node belongs to this report only. Cache its route once, including a
// bit per uncleared prerequisite so forks count shared ancestors only once.
// null marks an incomplete path (including a cycle back to a visiting node).
function routeTo(target, byId, cleared, realm) {
  if (!target) return null;
  if (target.route !== undefined) return target.route;
  target.route = null;
  const needed = new Uint32Array(Math.ceil(byId.size / 32));
  let steps = 0;
  let realms = Math.max(0, target.chapter - realm);
  let next = null;
  // HeroView.open also covers compact snapshots missing earlier chapters.
  if (!target.done && !target.open) {
    if (!target.requires) return null;
    for (const id of target.requires) {
      if (cleared(id)) continue;
      const prior = routeTo(byId.get(id), byId, cleared, realm);
      if (!prior) return null;
      realms = Math.max(realms, prior.realms);
      next ??= prior.next;
      if (!steps) {
        needed.set(prior.needed);
        steps = prior.steps;
        continue;
      }
      for (let i = 0; i < needed.length; i++) {
        let added = prior.needed[i] & ~needed[i];
        needed[i] |= prior.needed[i];
        while (added) {
          added &= added - 1;
          steps++;
        }
      }
    }
  }
  if (!target.done) {
    needed[target.word] |= target.bit;
    steps++;
    if (target.available) next = target.id;
  }
  target.route = { steps, realms, next, needed };
  return target.route;
}

function breakthrough(view, nodes, byId, cleared) {
  const { realm, layer, exp } = view;
  if (!count(layer) || layer > MAX_LAYER) return null;
  const need = expNeed(realm, layer);
  // addExp carries full lower layers and clamps the ninth. A stale flag
  // must never turn an invalid or short balance into a ready breakthrough.
  const validExp = Number.isFinite(exp) && exp >= 0 && exp < need;
  const full =
    layer === MAX_LAYER &&
    (exp === need || (exp === undefined && view.bottleneck === true));
  const gap = full ? 0 : validExp ? need - exp : null;
  const capped = realm === MAX_REALM;
  let remaining = gap;
  for (let i = layer + 1; remaining !== null && i <= MAX_LAYER; i++) {
    remaining += expNeed(realm, i);
  }
  const result = { realm, layer, gap, remaining, full, capped };
  if (capped) return result;
  const key = validId(view.breakKey)
    ? view.breakKey
    : (nodes.find((n) => n.chapter === realm && n.key)?.key ??
      (validId(view.heroKey) ? view.heroKey : null));
  const held = key ? stock(view.keys, key) : null;
  const source =
    key &&
    (nodes.find((n) => n.key === key)?.id ??
      (validId(view.keyNode) && (!validId(view.heroKey) || key === view.heroKey)
        ? view.keyNode
        : null));
  // Expose node IDs to consumers. Bit positions are local to this graph.
  let route = null;
  if (source && !held && !cleared(source)) {
    const path = routeTo(byId.get(source), byId, cleared, realm);
    if (path) {
      const needed = new Set();
      for (const node of nodes) {
        if (path.needed[node.word] & node.bit) needed.add(node.id);
      }
      route = { ...path, needed };
    }
  }
  return {
    ...result,
    key,
    held,
    source,
    route,
    spent: Boolean(source && held === 0 && cleared(source)),
    ready: full && held > 0 && !view.fighting,
    pills: count(view.pills),
    chance: count(view.chance) && view.chance <= 95 ? view.chance : null,
    boosted: count(view.boosted) && view.boosted <= 95 ? view.boosted : null,
  };
}

// Go's trialChapter uses the LAST main boss of each chapter. TravelReached
// requires an actual visit, except at birth and the alternate Guixu realm gate.
function milestones(view, nodes, byId, cleared) {
  const { realm } = view;
  const result = [];
  const feature = (kind, target, unlocked, extra = {}) => {
    const route = unlocked ? null : routeTo(target, byId, cleared, realm);
    result.push({
      kind,
      ...extra,
      // The companion story opens after its prerequisite, before entering it.
      target: kind === 'companion' ? target.requires?.[0] : target?.id,
      steps: unlocked
        ? 0
        : route
          ? route.steps - Number(kind === 'companion')
          : null,
      realms: unlocked ? 0 : (route?.realms ?? null),
    });
  };
  const trialsOpen = view.weeklyOpen || TRIAL_BOSSES.some(cleared);
  feature('weekly', byId.get(TRIAL_BOSSES[0]), trialsOpen);
  feature(
    'steps',
    byId.get(view.stepsUnlock),
    view.stepsOpen || (validId(view.stepsUnlock) && cleared(view.stepsUnlock)),
  );

  for (const id of ['qh_garden', 'lm_letter']) {
    const entry = byId.get(id);
    if (!entry || entry.open || entry.done) continue;
    feature('companion', entry, false, {
      side: id === 'qh_garden' ? 'qinghe' : 'linmu',
    });
    break;
  }
  for (let i = 1; i < REGION_IDS.length; i++) {
    const region = REGION_IDS[i];
    const guixu = region === 'guixu';
    if (
      guixu
        ? cleared('gx_tide') || realm >= i
        : realm >= i && nodes.some((n) => n.chapter === i && n.done)
    )
      continue;
    const entry = guixu
      ? byId.get('gx_tide')
      : nodes.find((n) => n.chapter === i && !n.side);
    if (!entry) continue;
    feature('travel', entry, false, { region, alternate: guixu ? i : null });
    break;
  }
  return result;
}

// Hero.clear pays first rewards once. Repeats halve actual cultivation
// (including half points) and only debit a daily use for a non-empty Cost.
function drops(view, nodes, capacity) {
  const limit = Math.min(
    count(view.dailyRepeats) ?? DAILY_REPEATS,
    DAILY_REPEATS,
  );
  const left = count(view.repeats);
  const repeats = left !== null && left <= limit ? left : null;
  const maxPotions = Math.min(
    count(view.maxPotionStack) ?? MAX_POTIONS,
    MAX_POTIONS,
  );
  let relics;
  const items = [];
  let optionsLeft = ITEM_LIMIT;
  let hasGear = false;
  const yields = ['exp', ...RESOURCES, 'essence'].map((key) => ({
    key,
    stock: key === 'exp' ? null : count(view[key]),
    first: null,
    repeat: null,
  }));
  for (const node of nodes) {
    if (!node.available) continue;
    const { id, rule, done } = node;
    const type = done ? 'repeat' : 'first';
    const essence = count(rule.first_essence) ?? REGIONAL_ESSENCE.get(id) ?? 0;
    const cost = done && !repeats ? null : rule[type];
    for (const row of yields) {
      let amount;
      if (row.key === 'exp') {
        const gain = (count(rule.exp) ?? 0) / (done ? 2 : 1);
        amount = Math.min(gain, capacity ?? gain);
      } else if (row.key === 'essence') {
        amount = done ? 0 : essence;
      } else {
        amount = count(cost?.[row.key]);
      }
      if (amount > (row[type]?.amount ?? 0)) row[type] = { id, amount };
    }
    if (node.kind === 'elite' || node.kind === 'boss') hasGear = true;
    if (done || items.length >= ITEM_LIMIT) continue;
    if (validId(rule.relic)) {
      relics ??= new Set(list(view.relics, NODE_LIMIT));
      if (!relics.has(rule.relic)) items.push({ id, relic: rule.relic });
    }
    if (node.key) items.push({ id, key: node.key });
    if (
      count(rule.first_gear_min_quality) !== null &&
      rule.first_gear_min_quality < 5
    ) {
      items.push({ id, quality: rule.first_gear_min_quality });
    }
    if (Array.isArray(rule.potions)) {
      const potions = list(rule.potions).filter((p) => {
        if (!validId(p)) return false;
        const held = view.potions == null ? 0 : stock(view.potions, p);
        return held !== null && held < maxPotions;
      });
      if (potions.length) items.push({ id, potions });
    }
    if (node.kind !== 'story' || !optionsLeft || !Array.isArray(rule.options))
      continue;
    for (const option of list(rule.options)) {
      if (items.length >= ITEM_LIMIT || !optionsLeft) break;
      optionsLeft--;
      if (!validId(option?.key)) continue;
      const rewards = [];
      for (const [field, keys] of CHOICE_REWARDS) {
        const bag = option[field];
        if (!record(bag)) continue;
        for (const key of keys) {
          const amount = count(bag[key]);
          if (amount) rewards.push({ key, amount });
        }
      }
      if (rewards.length) items.push({ id, option: option.key, rewards });
    }
  }
  return {
    yields: yields.filter((row) => row.first || row.repeat),
    items: items.slice(0, ITEM_LIMIT),
    // FinishHeroFight only rolls map gear for elites and bosses. The daily
    // repeat quota is independent of these rolls (equip.go, rollGearDrop).
    gear: hasGear
      ? {
          elite: 60,
          boss: 100,
          fullBag: Boolean(
            count(view.maxBag) && count(view.bagSize) >= view.maxBag,
          ),
        }
      : null,
    repeats,
  };
}

// Prefer open encounters, then those on the breakthrough path. An exact
// tie keeps the earlier node in the server's story order.
function encounterOrder(a, b) {
  return (
    b.open - a.open ||
    b.onRoute - a.onRoute ||
    a.side - b.side ||
    a.realms - b.realms ||
    a.steps - b.steps ||
    (b.kind === 'boss') - (a.kind === 'boss')
  );
}

export function deriveMapAdvisor(input) {
  const view = input?.info || input?.hero ? mapAdvisorView(input) : input;
  const realm = count(view?.realm);
  if (realm === null || realm > MAX_REALM || !Array.isArray(view.nodes))
    return null;
  const cleared = (id) => count(view.records?.[id]?.clears) > 0;
  const open = Array.isArray(view.open)
    ? new Set(list(view.open, NODE_LIMIT))
    : null;
  const chapterCount = Math.min(
    count(view.chapters) || MAIN_CHAPTERS,
    MAIN_CHAPTERS,
  );
  const byId = new Map();
  for (const rule of list(view.nodes, NODE_LIMIT)) {
    if (
      !validId(rule?.id) ||
      byId.has(rule.id) ||
      count(rule.chapter) === null ||
      rule.chapter > MAX_REALM ||
      !['story', 'gather', 'combat', 'elite', 'boss'].includes(rule.kind)
    )
      continue;
    const { id, kind, chapter } = rule;
    const side = validId(rule.side)
      ? rule.side
      : chapter >= 4 && GUIXU_SEA_NODES.includes(id)
        ? GUIXU_SEA_SIDE
        : null;
    if (!side && chapter >= chapterCount) continue;
    const requires =
      Array.isArray(rule.requires) &&
      rule.requires.length <= DETAIL_LIMIT &&
      rule.requires.every(validId)
        ? rule.requires
        : null;
    const history = view.records?.[id];
    const clears = count(history?.clears);
    const done = clears > 0;
    const unlocked =
      chapter <= realm &&
      !(done && kind === 'story') &&
      (open ? open.has(id) : requires?.every(cleared) === true);
    const deadline = view.ready?.[id];
    const cooling =
      kind === 'gather' &&
      done &&
      deadline != null &&
      (count(deadline) === null || deadline > (count(view.readyThrough) ?? 0));
    byId.set(id, {
      id,
      word: byId.size >>> 5,
      bit: 1 << (byId.size % 32),
      kind,
      chapter,
      rule,
      requires,
      done,
      key: validId(rule.key) ? rule.key : null,
      side,
      open: unlocked,
      available:
        unlocked &&
        (history == null || clears !== null) &&
        !cooling &&
        !view.fighting &&
        !((view.away || view.dueling) && combat(rule)),
    });
  }
  const nodes = [...byId.values()];
  if (!nodes.length) return null;
  const goal = breakthrough(view, nodes, byId, cleared);
  const chapters = [];
  const sides = new Map();
  let pending = 0;
  let openFirst = 0;
  let priority = null;
  for (const node of nodes) {
    const { chapter, side, done } = node;
    if (side) {
      if (!sides.has(side)) sides.set(side, { side, done: 0, total: 0 });
    } else {
      chapters[chapter] ??= { chapter, done: 0, total: 0 };
    }
    const progress = side ? sides.get(side) : chapters[chapter];
    progress.total++;
    if (done) {
      progress.done++;
      continue;
    }
    pending++;
    if (node.open) openFirst++;
    if (node.kind !== 'elite' && node.kind !== 'boss') continue;
    if (priority?.open && !node.open) continue;
    const route = node.open ? null : routeTo(node, byId, cleared, realm);
    if (!node.open && !route) continue;
    const candidate = {
      id: node.id,
      kind: node.kind,
      open: node.open,
      onRoute: goal?.route?.needed.has(node.id) ?? false,
      side: Boolean(node.side),
      steps: route?.steps ?? 1,
      realms: route?.realms ?? 0,
      next: route?.next ?? null,
    };
    if (!priority || encounterOrder(candidate, priority) < 0)
      priority = candidate;
  }
  const ready = new Set();
  for (const d of list(view.companions, NODE_LIMIT)) {
    if (count(d?.id) && d.ready === true) ready.add(d.id);
    if (ready.size >= MAX_COMPANIONS) break;
  }
  return {
    goal,
    priority,
    fighting: Boolean(view.fighting || view.dueling),
    away: Boolean(view.away),
    pending,
    total: nodes.length,
    openFirst,
    chapters: chapters.filter(Boolean),
    sides: [...sides.values()],
    milestones: milestones(view, nodes, byId, cleared),
    companions: Math.min(ready.size, count(view.companionMax) ?? ready.size),
    founding:
      view.identity === 'loose' &&
      count(view.foundRealm) &&
      view.foundRealm <= MAX_REALM &&
      count(view.foundCost)
        ? {
            realms: Math.max(0, view.foundRealm - realm),
            stone:
              count(view.stone) === null
                ? null
                : Math.max(0, view.foundCost - view.stone),
          }
        : null,
    ...drops(view, nodes, goal?.remaining),
  };
}
