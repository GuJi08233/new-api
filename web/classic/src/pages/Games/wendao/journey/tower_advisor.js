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

import { evaluateBeastSynergy } from '../doufa/beast_synergy';
import { allianceWeekOffset } from '../../sect/alliance_advisor';
import { content, FPS } from '../doufa/engine';
import { BUILD_GUIDE_SLOTS } from '../doufa/build_guide';

const MILESTONE_FLOORS = [1, 3, 5];
const BOSS_EVERY = 5;
const MAX_CLASS_HP = Math.max(
  ...Object.values(content.classes).map((cls) => cls.hp),
);
const MOD_CAPS = { damage: 300, haste: 80, ward: 5, vigor: 500 };
const list = (value) => (Array.isArray(value) ? value : []);
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const amount = (n, max) => (valid(n, 0, max) ? n : 0);
const ids = (values) =>
  list(values).filter((id) => typeof id === 'string' && id.length > 0);

// Local warning thresholds, not requirements for starting or winning a fight.
export const OUTPUT_SECONDS = 30;
export const SURVIVAL_HITS = 5;

const invalid = Symbol();
export function towerSnapshotReader() {
  const cache = new WeakMap();
  return (source, key, array = false) => {
    if (!source || typeof source !== 'object') return invalid;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (fields.has(key)) return fields.get(key);
    let value = invalid;
    try {
      if (Array.isArray(source) === array)
        value = Object.hasOwn(source, key) ? source[key] : undefined;
    } catch {
      // An unreadable field must not turn into a valid optional default.
    }
    fields.set(key, value);
    return value;
  };
}

export function towerRows(read, source, limit) {
  const length = read(source, 'length', true);
  if (!Number.isSafeInteger(length) || length < 0 || length > limit) return [];
  return Array.from({ length }, (_, index) => read(source, index, true));
}

// A missing next_floor can also mean corrupted progress. Only the server
// knows maxTowerFloor, which can exceed Number.MAX_SAFE_INTEGER.
export function towerProgress(tower) {
  if (tower?.unlocked !== true) return { status: 'locked' };
  const { floor, week, ends, next_floor: next } = tower;
  const progress = {
    status: 'unavailable',
    floor: valid(floor) ? floor : null,
    best:
      valid(tower.best_floor) && valid(floor) && tower.best_floor >= floor
        ? tower.best_floor
        : null,
    total: valid(tower.total_clear) ? tower.total_clear : null,
  };
  if (
    allianceWeekOffset(week) === null ||
    (ends != null && !valid(ends, 1))
  )
    return progress;
  progress.week = week;
  if (tower.completed === true) {
    if (next == null && Number.isInteger(floor) && floor > 0)
      progress.status = 'complete';
    return progress;
  }
  if (valid(floor) && valid(next?.floor, 1) && next.floor === floor + 1) {
    progress.status = 'ready';
    progress.next = next;
  }
  return progress;
}

// Both the claim button and the read-only report use the server's weekly
// milestones. Jumped floors count, lifetime records do not.
export function towerMilestones(tower, read = towerSnapshotReader()) {
  const tiers = new Map();
  for (const box of towerRows(read, read(tower, 'milestones'), 10)) {
    const tier = read(box, 'tier');
    if (!valid(tier, 1, 3)) continue;
    const floor = read(box, 'floor');
    const claimed = read(box, 'claimed');
    const claimable = read(box, 'claimable');
    if (tiers.has(tier)) {
      const previous = tiers.get(tier);
      if (
        previous?.floor !== floor ||
        previous?.claimed !== claimed ||
        previous?.claimable !== claimable
      )
        tiers.set(tier, null);
      continue;
    }
    if (floor !== MILESTONE_FLOORS[tier - 1] ||
        (claimed != null && typeof claimed !== 'boolean')) {
      tiers.set(tier, null);
      continue;
    }
    const reward = read(box, 'reward');
    tiers.set(tier, {
      tier,
      floor,
      claimed,
      claimable,
      reward: { stone: read(reward, 'stone'), herb: read(reward, 'herb') },
      exp: read(box, 'exp'),
    });
  }
  return [...tiers.values()].filter(Boolean).sort((a, b) => a.tier - b.tier);
}

// HeroView.fight_mods already includes gear, worn relics, bonds and training.
// Only add the per-fight sources from hero.go:startBattle, then clamp once.
function towerLoadout(hero, info, team, beast) {
  const base = hero.fight_mods;
  const sources = [base];
  if (beast) sources.push(hero.beast_mods ?? beast.mods);
  const floorKeys = hero.tower.next_floor.affixes;
  const keys =
    Array.isArray(floorKeys) && floorKeys.length === 2
      ? floorKeys
      : hero.tower.affixes;
  for (const key of new Set(ids(keys))) {
    const rule = list(info?.tower?.affixes).find((item) => item?.key === key);
    sources.push(rule?.hero_mods);
  }
  const ready = new Map();
  for (const ally of list(hero.companions)) {
    if (ally?.ready === true && valid(ally.id, 1)) ready.set(ally.id, ally);
  }
  const selected = new Set(list(team));
  const max = valid(info?.companion_max, 1, 2) ? info.companion_max : 2;
  const allies = [...selected]
    .map((id) => ready.get(id))
    .filter(Boolean)
    .slice(0, max);
  for (const ally of allies) {
    sources.push({ damage: ally.damage_pct, vigor: ally.hp });
  }

  // dungeon.Potions() order matters even for potions that do not affect
  // these metrics. Weakness rounds down after each application.
  let slots = amount(hero.potion_slots, 4);
  const potions = {};
  for (const id of [
    'heal',
    'fire',
    'iron',
    'strength',
    'swift',
    'energy',
    'weakness',
  ]) {
    potions[id] = Math.min(slots, amount(hero.potions?.[id], 9));
    slots -= potions[id];
  }
  sources.push({
    damage: 10 * (potions.fire + potions.strength),
    ward: potions.iron,
    vigor: 20 * potions.heal,
  });
  const mods = {};
  for (const [key, cap] of Object.entries(MOD_CAPS)) {
    // Zero-valued Mods fields are omitted on the wire. An absent or
    // malformed source is different from an empty Mods object.
    let value = 0;
    for (const source of sources) {
      const n = source?.[key] ?? 0;
      if (
        !source ||
        typeof source !== 'object' ||
        Array.isArray(source) ||
        !valid(n, 0, cap)
      ) {
        value = null;
        break;
      }
      value += n;
    }
    mods[key] = value == null ? null : Math.min(cap, value);
  }
  const baseVigor = amount(base?.vigor, MOD_CAPS.vigor);
  const hp =
    mods.vigor != null &&
    valid(hero.fight_max_hp, 1, MAX_CLASS_HP + MOD_CAPS.vigor)
      ? hero.fight_max_hp + (mods.vigor - baseVigor)
      : null;

  // fight.go:fire. Compare the two equipped weapons at full accuracy,
  // one target and unlimited mana. Neither skills nor splash are included.
  const loadout = hero.arms?.loadout;
  const weapons = [];
  for (const id of list(loadout?.weapons).slice(0, 2)) {
    if (
      typeof id !== 'string' ||
      !Object.hasOwn(content.weapons, id) ||
      weapons[0]?.id === id ||
      mods.damage == null ||
      mods.haste == null
    )
      break;
    const spec = content.weapons[id];
    const hit = Math.floor((spec.damage * (100 + mods.damage)) / 100);
    const cooldown = Math.max(
      4,
      Math.floor((spec.cooldown * (100 - mods.haste)) / 100),
    );
    const volley = hit * (spec.count || 1);
    weapons.push({ id, hit, volley, cooldown, dps: (volley * FPS) / cooldown });
  }
  return {
    hp,
    damage: mods.damage,
    ward: mods.ward,
    weakness: potions.weakness,
    canAddAlly:
      allies.length < Math.min(max, ready.size) &&
      ((mods.damage != null && mods.damage < MOD_CAPS.damage) ||
        (mods.vigor != null && mods.vigor < MOD_CAPS.vigor)),
    weapons,
    skill: typeof loadout?.skill === 'string' ? loadout.skill : null,
    worn: [...new Set(ids(hero.worn))].slice(0, 8),
    relicSlots: valid(hero.relic_slots, 2, 8) ? hero.relic_slots : null,
  };
}

export function towerScale(value) {
  return valid(value, 50, 1000) ? value : null;
}

// tower.go supplies percentages including weekly enemy affixes. In
// hero.go:journeySetup the first wave uses Regions[clamped MaxRealm]
// (Guixu), then three of each regular enemy or one boss.
function floorPressure(spec, player) {
  const boss = spec.floor % BOSS_EVERY === 0;
  const enemies = ids(spec.enemies);
  const floor = { floor: spec.floor, boss, enemies };
  if (!towerScale(spec.hp) || !towerScale(spec.dmg)) return floor;
  floor.hpScale = spec.hp;
  floor.damageScale = spec.dmg;
  if (
    spec.kind !== (boss ? 'boss' : 'combat') ||
    (spec.boss ?? false) !== boss ||
    enemies.length !== (boss ? 1 : 2) ||
    enemies.length !== spec.enemies.length
  )
    return floor;

  let scale = spec.dmg;
  for (let i = 0; i < player.weakness; i++)
    scale = Math.max(1, Math.floor((scale * 90) / 100));
  floor.effectiveDamageScale = scale;

  const groups = [];
  let total = 0;
  let peak = 0;
  for (const [index, id] of ['abyss_guard', ...enemies].entries()) {
    if (!Object.hasOwn(content.foes, id)) return floor;
    const foe = content.foes[id];
    const isBoss = index > 0 && boss;
    if ((foe.ai === 'boss') !== isBoss || foe.ai === 'dummy') return floor;
    const hp = Math.max(1, Math.floor((foe.hp * spec.hp) / 100));
    const count = isBoss ? 1 : 3;
    const hit = Math.max(
      foe.touch || 0,
      foe.shot?.damage || 0,
      foe.boss?.spray?.damage || 0,
      foe.boss?.ring?.damage || 0,
    );
    const damage = Math.floor((hit * scale) / 100);
    groups.push({ id, count, hp, damage });
    total += hp * count;
    peak = Math.max(peak, damage);

    // ai.go:boss/summon and fight.go:hitFoeFrom. Nodes only appear
    // in phase two. Damage reduction depends on how many are still alive.
    const summon = foe.boss?.summon;
    if (summon?.phase2_only && summon.shield_pct > 0) {
      const reduction = Math.min(75, summon.shield_pct * summon.count);
      floor.shield = {
        nodes: summon.count,
        each: summon.shield_pct,
        reduction,
      };
    }
  }
  floor.groups = groups;
  floor.totalHP = total;
  floor.peak = peak;
  const main = player.weapons[0];
  if (main?.volley > 0) {
    floor.seconds = Math.ceil((total * main.cooldown) / (main.volley * FPS));
    floor.slow = floor.seconds > OUTPUT_SECONDS;
  }
  if (player.hp && player.ward != null && peak > 0) {
    // HP = 0 is a loss. Each ward absorbs one entire hit.
    floor.survives = player.ward + Math.floor((player.hp - 1) / peak);
    floor.fragile = floor.survives < SURVIVAL_HITS;
  }
  return floor;
}

function towerEquipment(hero) {
  const summary = hero.equip_summary;
  const empty = [];
  const counts = [0, 0, 0, 0, 0];
  const seen = new Set();
  for (const slot of BUILD_GUIDE_SLOTS) {
    const id = hero.equip?.[slot];
    const piece =
      summary?.equipped?.[slot] ??
      (valid(id, 1) && list(hero.gear_bag).find((item) => item?.id === id));
    if (!valid(piece?.id, 1) || piece.slot !== slot || seen.has(piece.id)) {
      empty.push(slot);
      continue;
    }
    seen.add(piece.id);
    if (valid(piece.element, 0, 4)) counts[piece.element]++;
  }
  // Four pieces activate both tiers. Each entry reports the same count.
  for (const set of list(summary?.sets)) {
    if (valid(set?.element, 0, 4) && valid(set.count, 2, 4)) {
      counts[set.element] = Math.max(counts[set.element], set.count);
    }
  }
  const best = Math.max(...counts);
  const primary =
    summary?.active_element ??
    hero.active_set_element ??
    (best >= 2 ? counts.indexOf(best) : -1);
  const element = valid(primary, 0, 4) && counts[primary] >= 2 ? primary : null;
  return {
    empty,
    score: valid(summary?.score) ? summary.score : null,
    element,
    pieces: element == null ? 0 : counts[element],
    sets: counts.flatMap((pieces, element) =>
      pieces >= 2 ? [{ element, pieces }] : [],
    ),
  };
}

export function analyzeTowerClimb(hero, info, team) {
  const tower = hero?.tower;
  const { status, floor, best, total, next } = towerProgress(tower);
  if (status === 'locked') return { status };
  if (
    hero.battle ||
    (valid(tower.ends, 1) && valid(hero.now) && hero.now >= tower.ends)
  )
    return { status: 'unavailable' };
  if (status !== 'ready') return { status };

  const { current, top } = evaluateBeastSynergy(hero, 'tower');
  const active = current && list(hero.beasts).find((b) => b?.id === current.id);
  const player = towerLoadout(hero, info, team, active);
  const gear = towerEquipment(hero);
  const ladder = new Map();
  for (const row of list(tower.ladder)) {
    if (valid(row?.floor, 1)) ladder.set(row.floor, row);
  }
  ladder.set(next.floor, next);
  const last = ladder.get(floor);
  const upcoming = [...ladder.values()]
    .filter((row) => row.floor > floor)
    .sort((a, b) => a.floor - b.floor);
  const boss = ladder.get(floor - (floor % BOSS_EVERY) + BOSS_EVERY);
  const boxes = towerMilestones(tower).filter((box) => box.claimed === false);
  const claim = boxes.find(
    (box) => box.claimable === true && box.floor <= floor,
  );
  const box = boxes.find((box) => box.floor > floor);
  const targets = upcoming
    .filter((row) => row === next || row === boss || row.floor === box?.floor)
    .map((row) => ({
      ...floorPressure(row, player),
      chest: row.floor === box?.floor,
    }));

  const actions = [];
  if (player.canAddAlly) actions.push('team');
  if (!current && top) actions.push('deploy');
  if (targets.some((target) => target.fragile)) {
    actions.push(
      player.skill !== 'lotus_ward' &&
        ids(hero.arms?.skills).includes('lotus_ward')
        ? 'shield'
        : 'defend',
    );
  }
  if (targets.some((target) => target.slow)) {
    actions.push(
      player.weapons[1]?.dps > player.weapons[0].dps ? 'swap' : 'attack',
    );
  }
  if (gear.empty.length) actions.push('equip');
  if (
    player.relicSlots != null &&
    player.worn.length < player.relicSlots &&
    ids(hero.relics).some((id) => !player.worn.includes(id))
  )
    actions.push('relic');
  if (current && !current.resonance && current.element >= 0)
    actions.push('resonate');
  else if (gear.pieces < 4) actions.push(gear.element == null ? 'pair' : 'set');
  if (
    current &&
    valid(active?.level, 1, 30) &&
    valid(active.cap, active.level + 1, 30) &&
    valid(active.fed_today) &&
    active.fed_today < amount(info?.beast?.feeds_per_day)
  ) {
    actions.push('feed');
  }
  if (!actions.length) actions.push(targets[0].boss ? 'burst' : 'group');

  return {
    status: 'ready',
    floor,
    best,
    total,
    last: last && floorPressure(last, player),
    targets,
    player,
    gear,
    current: current && {
      ...current,
      level: valid(active?.level, 1, 30) ? active.level : null,
    },
    top,
    claim: claim?.floor,
    chest: box && { floor: box.floor, remaining: box.floor - floor },
    actions: actions.slice(0, 3),
  };
}
