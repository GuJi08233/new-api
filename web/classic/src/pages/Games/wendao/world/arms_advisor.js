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

import { content, div, FPS } from '../doufa/engine';
import { isComprehendRule, meetsComprehendGate } from './talisman_codex';

// pkg/wendao/{content,duel,path}.go and pkg/doufa/fight.go. The prices
// themselves come only from ArmComprehendRulesOf and NpcSects in the snapshot.
const MAX_REALM = 6;
const DUEL_REALM_DAMAGE = 4;
const SECTS = ['tianjian', 'jingang', 'taixu', 'wanhua'];
const MAX_RANK = 3;
// pkg/wendao/path.go. These are also sent in sectInfo, but retaining the
// server constants keeps compact and historical snapshots from turning a
// missing rank table into a false realm-six requirement.
const RANK_REALM = [0, 1, 2, 3];
const RANK_MERIT = [0, 300, 1200, 4000];
const SUMMON = content.foes.array_warden.boss.summon;
export const NODE_SHIELD = SUMMON.shield_pct;
export const COMBO_WINDOW = 120;
const WEAPONS = Object.keys(content.weapons);
const SPELLS = [
  ...Object.values(content.classes).map((cls) => cls.skill),
  ...Object.values(content.skills),
];
const SPELL_IDS = new Set(SPELLS.map((spec) => spec.kind));
const ITEMS = WEAPONS.length + SPELLS.length;
const amount = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max ? n : 0;
const tableAmount = (table, index, max, fallback) => {
  const value = Array.isArray(table) ? table[index] : undefined;
  return Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : fallback;
};
const bounded = (list, limit) =>
  Array.isArray(list) ? list.slice(0, limit) : [];

// Keep the arrays, split the frequently replaced wrappers. In particular, a
// fresh DuelView may contain a newer save while HeroView has more unlocks.
export function armsAdvisorView(input) {
  const { hero, info, book, duel, res, journey } = input ?? {};
  const arms = input?.arms ?? book?.arms ?? duel?.arms ?? hero?.arms;
  const path = info?.sect?.path;
  const saved = arms?.loadout?.weapons;
  const classSpec = content.classes?.[hero?.class];
  const starters = bounded(classSpec?.weapons, 2);
  const ownedWeapons = new Set([
    ...bounded(arms?.weapons, WEAPONS.length),
    ...bounded(hero?.arms?.weapons, WEAPONS.length),
    ...starters,
  ]);
  const ownedSkills = new Set([
    ...bounded(arms?.skills, SPELLS.length),
    ...bounded(hero?.arms?.skills, SPELLS.length),
  ]);
  if (typeof classSpec?.skill?.kind === 'string')
    ownedSkills.add(classSpec.skill.kind);
  const valid =
    Array.isArray(saved) &&
    (saved.length === 1 || saved.length === 2) &&
    saved.every((id, index) => {
      return (
        typeof id === 'string' &&
        Object.hasOwn(content.weapons, id) &&
        ownedWeapons.has(id) &&
        (index === 0 || id !== saved[0])
      );
    }) &&
    typeof arms?.loadout?.skill === 'string' &&
    SPELL_IDS.has(arms.loadout.skill) &&
    ownedSkills.has(arms.loadout.skill);
  const fallback =
    starters.length === 2 && typeof classSpec?.skill?.kind === 'string'
      ? starters
      : null;
  const equipped = valid ? saved : fallback;
  const equippedSkill = valid
    ? arms.loadout.skill
    : fallback && classSpec.skill.kind;
  const mods = journey ? hero?.fight_mods : null;
  return {
    weapons: arms?.weapons,
    skills: arms?.skills,
    heroWeapons: hero?.arms?.weapons,
    heroSkills: hero?.arms?.skills,
    class: hero?.class,
    main: equipped?.[0] ?? null,
    second: equipped?.length === 2 ? equipped[1] : null,
    spell: equippedSkill,
    realm: hero?.realm,
    essence: hero?.essence,
    stone: res?.stone,
    inBattle: !!hero?.battle,
    sect: hero?.identity === 'disciple' ? hero.path?.sect : null,
    rank: hero?.path?.rank,
    merit: hero?.path?.merit,
    earned: hero?.path?.earned,
    rankRealm: path?.rank_realm,
    rankMerit: path?.rank_merit,
    wardenClears: hero?.nodes?.gx_warden?.clears,
    throneClears: hero?.nodes?.gx_throne?.clears,
    armRules: input?.rules?.arm_comprehend ?? info?.journey?.arm_comprehend,
    sects: input?.sects ?? path?.sects,
    journey: !!journey,
    damage: mods?.damage,
    focus: mods?.focus,
    haste: mods?.haste,
    regen: mods?.regen,
  };
}

// Fight.fire / cast truncate damage per hit. A volley, piercing shot or orbit
// can miss. No assumed extra hits, lifesteal, reflection or combo multiplier.
function combatItem(id, spec, mods) {
  const weapon = spec.kind === 'melee' || spec.kind === 'shot';
  const damage = div((spec.damage ?? 0) * (100 + mods.damage), 100);
  const cd = div(
    spec.cooldown * (100 - (weapon ? mods.haste : mods.focus)),
    100,
  );
  return {
    id,
    damage,
    cooldown: weapon ? Math.max(4, cd) : cd,
    cost: spec.cost ?? 0,
    melee: spec.kind === 'melee',
    arc: spec.arc ?? 0,
    knock: spec.knock ?? 0,
    clear:
      spec.kind === 'melee' ||
      [
        'quake',
        'blades',
        'frost_ring',
        'lotus_ward',
        'shadow_step',
        'void_nova',
      ].includes(id),
    slow: id === 'frost_ring' || id === 'void_nova' ? spec.ticks : 0,
    splash: id === 'thunder' || id === 'thunder_seal' ? div(damage, 2) : 0,
    heal: spec.heal ?? 0,
    ward: spec.ward ?? 0,
  };
}

// Fight.hitFoeFrom applies the reduction and minimum separately to each hit.
function shielded(hit) {
  const reduction = Math.min(75, SUMMON.count * NODE_SHIELD);
  return hit ? Math.max(1, div(hit * (100 - reduction), 100)) : 0;
}

function pairing(weapon, skill, regen) {
  const demand =
    FPS * (weapon.cost / weapon.cooldown + skill.cost / skill.cooldown);
  return {
    weapon,
    skill,
    balance: regen - demand,
    hit: weapon.damage + skill.damage,
    shielded: shielded(weapon.damage) + shielded(skill.damage),
    clears: Number(weapon.clear) + Number(skill.clear),
  };
}

// These are preference orders, not server stats. Compare one active weapon
// at a time (stepPlayer shares Cool between slots). Ties retain catalog order.
const preferences = {
  sustain: (a, b) =>
    b.skill.heal - a.skill.heal ||
    Math.min(0, b.balance) - Math.min(0, a.balance) ||
    b.clears - a.clears ||
    b.weapon.damage / b.weapon.cooldown - a.weapon.damage / a.weapon.cooldown ||
    b.skill.damage / b.skill.cooldown - a.skill.damage / a.skill.cooldown,
  burst: (a, b) =>
    b.hit - a.hit ||
    b.shielded - a.shielded ||
    b.weapon.splash + b.skill.splash - a.weapon.splash - a.skill.splash ||
    a.skill.cooldown - b.skill.cooldown ||
    a.weapon.cooldown - b.weapon.cooldown,
  control: (a, b) =>
    b.skill.slow / b.skill.cooldown - a.skill.slow / a.skill.cooldown ||
    b.clears - a.clears ||
    b.weapon.arc - a.weapon.arc ||
    b.weapon.knock - a.weapon.knock ||
    b.skill.knock - a.skill.knock ||
    a.skill.cooldown - b.skill.cooldown,
};

// Use the same inventory shares as the talisman codex. No conversion
// between merit, stones and essence. A route must stand on its own.
function route(costs, gate, fields) {
  let share = 0;
  let coverage = 1;
  const materials = costs.map(([key, have, need]) => {
    share += need / Math.max(have, 1);
    coverage = Math.min(coverage, have / need);
    return { key, need, missing: Math.max(0, need - have) };
  });
  return {
    ...fields,
    gate,
    materials,
    coverage,
    share,
    ready: gate && coverage === 1,
  };
}

function compareRoutes(a, b) {
  return (
    Number(b.ready) - Number(a.ready) ||
    Number(b.gate) - Number(a.gate) ||
    Number(!!a.foreign) - Number(!!b.foreign) ||
    a.realmGap - b.realmGap ||
    (a.rankGap ?? 0) - (b.rankGap ?? 0) ||
    (a.earnedGap ?? 0) - (b.earnedGap ?? 0) ||
    b.coverage - a.coverage
  );
}

function unlockRoutes(view, locked) {
  const realm = amount(view.realm, MAX_REALM);
  const nodes = {
    gx_warden: { clears: view.wardenClears },
    gx_throne: { clears: view.throneClears },
  };
  for (const rule of bounded(view.armRules, ITEMS)) {
    const item = locked.get(rule?.target);
    if (
      !item ||
      item.routes.length ||
      !isComprehendRule(rule) ||
      rule.min_realm > MAX_REALM ||
      (rule.alt_node != null && !Object.hasOwn(nodes, rule.alt_node))
    )
      continue;
    const gate = meetsComprehendGate({ realm, nodes }, rule);
    item.routes.push(
      route(
        [
          ['essence', amount(view.essence), rule.essence],
          ['stone', amount(view.stone), rule.stone],
        ],
        gate && !view.inBattle,
        {
          minRealm: rule.min_realm,
          alt: rule.alt_node,
          realmGap: gate ? 0 : rule.min_realm - realm,
          busy: !!view.inBattle,
        },
      ),
    );
  }

  // Save.Exchange checks membership and current rank. Rank promotion uses
  // lifetime merit, which must never be counted as spendable merit.
  const byKey = new Map([...locked.values()].map((item) => [item.key, item]));
  for (const sect of bounded(view.sects, SECTS.length)) {
    if (!SECTS.includes(sect?.id)) continue;
    for (const good of bounded(sect.goods, ITEMS)) {
      if (
        typeof good?.id !== 'string' ||
        !amount(good.merit) ||
        amount(good.rank, MAX_RANK) !== good.rank
      )
        continue;
      const item = byKey.get(good.id);
      if (!item || item.routes.some((r) => r.sect === sect.id)) continue;
      const foreign = view.sect !== sect.id;
      const rankGap = Math.max(
        0,
        good.rank - (foreign ? 0 : amount(view.rank, MAX_RANK)),
      );
      const minRealm = tableAmount(
        view.rankRealm,
        good.rank,
        MAX_REALM,
        RANK_REALM[good.rank],
      );
      const earned = tableAmount(
        view.rankMerit,
        good.rank,
        Number.MAX_SAFE_INTEGER,
        RANK_MERIT[good.rank],
      );
      item.routes.push(
        route(
          [['merit', foreign ? 0 : amount(view.merit), good.merit]],
          !foreign && !rankGap,
          {
            sect: sect.id,
            foreign,
            rank: good.rank,
            rankGap,
            minRealm,
            realmGap: rankGap ? Math.max(0, minRealm - realm) : 0,
            earnedGap: rankGap
              ? Math.max(0, earned - (foreign ? 0 : amount(view.earned)))
              : 0,
          },
        ),
      );
    }
  }
  for (const item of locked.values()) {
    item.routes.sort((a, b) => compareRoutes(a, b) || a.share - b.share);
  }
}

function strategy(compare, owned, current, locked) {
  const pairs = [...owned].sort(compare);
  const best = pairs[0];
  const backup = pairs.find(
    (p) => p.skill === best.skill && p.weapon.melee !== best.weapon.melee,
  );
  let rank = 1;
  const ranked = pairs.map((pair, i) => {
    if (i && compare(pair, pairs[i - 1]) !== 0) rank = i + 1;
    return { pair, rank };
  });
  const ranks = current.map(
    (pair) => ranked.find((entry) => entry.pair === pair).rank,
  );
  const unlocks = [];
  for (const item of locked.values()) {
    if (!item.routes.length) continue;
    const pair = item.pairs.reduce((a, b) => (compare(a, b) <= 0 ? a : b));
    const beaten = pairs.filter((p) => compare(pair, p) < 0).length;
    const preferred = item.routes[0];
    unlocks.push({
      id: item.id,
      routes: item.routes,
      pair,
      beaten,
      upgrade: beaten === pairs.length,
      value: beaten / preferred.share,
    });
  }
  unlocks.sort(
    (a, b) =>
      compareRoutes(a.routes[0], b.routes[0]) ||
      Number(b.upgrade) - Number(a.upgrade) ||
      b.value - a.value ||
      compare(a.pair, b.pair) ||
      a.routes[0].share - b.routes[0].share,
  );
  return { best, backup: backup?.weapon, ranks, ranked, unlocks };
}

export function deriveArmsAdvisor(input) {
  const view =
    input?.hero || input?.arms || input?.book || input?.duel
      ? armsAdvisorView(input)
      : (input ?? {});
  const weapons = new Set([
    ...bounded(view.weapons, WEAPONS.length),
    ...bounded(view.heroWeapons, WEAPONS.length),
  ]);
  const skills = new Set([
    ...bounded(view.skills, SPELLS.length),
    ...bounded(view.heroSkills, SPELLS.length),
  ]);
  // Hero.ownedWeapons/ownedSkills always include the class starter set. A
  // compact or older HeroView may only carry the extra unlocks in arms, so
  // recover those two server-defined defaults when the class is known.
  const starter = content.classes?.[view.class];
  for (const id of bounded(starter?.weapons, 2)) weapons.add(id);
  if (typeof starter?.skill?.kind === 'string') skills.add(starter.skill.kind);
  // Hero.journeySetup replaces (does not stack) Hero.duelSetup's realm mods.
  const mods = view.journey
    ? {
        damage: amount(view.damage, 300),
        haste: amount(view.haste, 80),
        focus: amount(view.focus, 80),
        regen: amount(view.regen, 300),
      }
    : {
        damage: amount(view.realm, MAX_REALM) * DUEL_REALM_DAMAGE,
        haste: 0,
        focus: 0,
        regen: 0,
      };
  const regen =
    (div(div(content.player.mp_regen * 100, FPS) * (100 + mods.regen), 100) *
      FPS) /
    100;
  const arms = WEAPONS.map((id) => combatItem(id, content.weapons[id], mods));
  const spells = SPELLS.map((spec) => combatItem(spec.kind, spec, mods));
  const locked = new Map();
  for (const item of [...arms, ...spells]) {
    const weapon = WEAPONS.includes(item.id);
    if ((weapon ? weapons : skills).has(item.id)) continue;
    const key = (weapon ? 'arm_' : 'skill_') + item.id;
    locked.set(item.id, { id: item.id, key, routes: [], pairs: [] });
  }
  // Bound work by the engine catalog (11 × 10), even on corrupted saves.
  const pairs = [];
  for (const weapon of arms) {
    for (const skill of spells) {
      const w = locked.get(weapon.id);
      const s = locked.get(skill.id);
      if (w && s) continue;
      const pair = pairing(weapon, skill, regen);
      if (w || s) (w || s).pairs.push(pair);
      else pairs.push(pair);
    }
  }
  if (!pairs.length) return null;
  const saved = view.second == null ? [view.main] : [view.main, view.second];
  const equipped = saved.map((id) =>
    pairs.find((p) => p.weapon.id === id && p.skill.id === view.spell),
  );
  const current =
    view.main !== view.second && equipped.every(Boolean) ? equipped : [];
  unlockRoutes(view, locked);
  const styles = {};
  for (const [key, compare] of Object.entries(preferences)) {
    styles[key] = strategy(compare, pairs, current, locked);
  }
  return {
    journey: !!view.journey,
    damage: mods.damage,
    regen,
    current,
    pairs,
    weapons: WEAPONS.filter((id) => weapons.has(id)),
    styles,
    complete: locked.size === 0,
    unknown: [...locked.values()]
      .filter((item) => !item.routes.length)
      .map((item) => item.id),
  };
}
