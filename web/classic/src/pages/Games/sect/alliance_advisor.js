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

import { ALLIANCE_VAULT_GOODS } from './alliance_vault_guide';

const list = (value) => (Array.isArray(value) ? value : []);
const valid = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const count = (value) => (valid(value, 1) ? value : 0);
const optional = (value, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  value === undefined || value === null
    ? fallback
    : valid(value, min, max)
      ? value
      : null;
const booleanValue = (value, fallback = false) =>
  value === undefined || value === null
    ? fallback
    : typeof value === 'boolean'
      ? value
      : null;
const gainKeys = [
  'contribution',
  'stone',
  'herb',
  'ore',
  'rep',
  'essence',
  'pills',
];
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const weekPattern = /^(\d{4})-W(\d{2})$/;

export function validDay(day) {
  if (typeof day !== 'string' || !dayPattern.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day);
}

// The mural's my_strokes includes other alliances. The member row itself
// can still belong to the previous week until the first action of this week.
export function allianceBossParticipation(view, member = view?.member) {
  const current = member?.week === view?.week;
  return {
    attackDay: member?.attack_day ?? member?.attackDay,
    memberAttacks:
      view?.array?.my_strokes ?? (current ? member?.week_attacks : undefined),
    memberStageMask: current
      ? (member?.week_stage_mask ?? member?.stage_mask)
      : 0,
  };
}

// Keep live time, picker arrays, callbacks and the page wrappers outside memo.
export function allianceAdvisorView(input) {
  const view = input?.view ?? input;
  const member = view?.member ?? view?.member_view;
  const sect = input?.sect ?? view?.sect;
  return {
    allianceId: view?.alliance?.id ?? view?.alliance_id ?? view?.allianceId,
    level: view?.alliance?.level ?? view?.alliance_level,
    self: view?.self ?? view?.user_id,
    members: view?.members,
    day: view?.day,
    week: view?.week,
    utcDay: input?.utcDay ?? view?.utc_day,
    assistUsed: view?.assist_used ?? view?.assistUsed,
    assistLimit:
      view?.assist_limit ?? view?.assistLimit ?? view?.rules?.assist_limit,
    assistReward: view?.rules?.assist_reward,
    assistedIds: view?.assisted_ids ?? view?.assistedIds,
    wish: view?.wish,
    astrolabe: view?.astrolabe,
    mentor: view?.mentor,
    gift: view?.gift,
    banquet: view?.banquet,
    bounties: view?.bounties,
    bountyActive: view?.bounty_active,
    bountyWeek: view?.bounty_week,
    boss: view?.boss,
    array: view?.array,
    ...allianceBossParticipation(view, member),
    pendingStone: member?.pending_stone ?? member?.pendingStone,
    pendingRep: member?.pending_rep ?? member?.pendingRep,
    pendingPills: member?.pending_pills ?? member?.pendingPills,
    contribution: member?.contribution,
    vault: input?.refreshRequired ? null : view?.vault,
    bought: view?.vault_bought,
    hasHero: view?.has_hero,
    heroEssence: input?.heroEssence ?? view?.hero_essence,
    disciples: input?.disciples ?? sect?.disciples,
    snapshotAt: sect?.now,
    pills: sect?.pills,
    rare: sect?.rare,
  };
}

// pkg/wendao/alliance{,_wish}.go. These payouts are not in the page DTO.
// Publishing a wish or teaching has no guaranteed immediate payout.
const wishRewards = {
  stone: { stone: 100 },
  herb: { herb: 60 },
  aura: { rep: 30 },
};

function dailyChecklist(view, battle) {
  const actions = [];
  const capped = [];
  // Keep amounts separate. Rank by contribution, then resource counts in
  // display order, without pricing one resource in terms of another.
  function add(id, times, rewards = [], used, limit) {
    if (valid(limit, 1) && valid(used) && used >= limit) {
      capped.push(id);
      return;
    }
    if (!valid(times, 1)) return;
    const gain = {};
    for (const item of rewards) {
      const reward = item?.reward ?? item;
      for (const key of gainKeys) {
        const n = count(
          key === 'contribution' ? item?.contribution : reward?.[key],
        );
        if (n) gain[key] = count((gain[key] ?? 0) + n * times);
      }
    }
    actions.push({ id, times, gain, used, limit });
  }

  const memberRows = list(view.members);
  const members = new Set(
    memberRows
      .map((m) => (typeof m === 'number' ? m : m?.user_id))
      .filter((id) => valid(id, 1) && id !== view.self),
  );
  const assisted = new Set(list(view.assistedIds));
  const targets = [...members].filter((id) => !assisted.has(id));
  const assistUsed = optional(view.assistUsed, 0);
  const assistLimit = optional(view.assistLimit, 3, 1, 3);
  // AllianceAssistDailyLimit / AllianceAssistContrib / AllianceAssistReward
  if (assistUsed !== null && assistLimit !== null) {
    const times = Math.min(assistLimit - assistUsed, targets.length);
    add(
      'assist',
      times,
      [
        {
          contribution: 20,
          reward: view.assistReward ?? { stone: 80, rep: 10 },
        },
      ],
      assistUsed,
      assistLimit,
    );
  }

  // Wishes, gifts, mentor posts and the astrolabe use UTC. Banquet and
  // attacks follow the game center day instead.
  const current = (day) =>
    validDay(day) &&
    (!view.utcDay || (validDay(view.utcDay) && day === view.utcDay));
  const wish = view.wish;
  if (current(wish?.day)) {
    const published = booleanValue(wish.published, Boolean(wish.mine));
    const boostUsed = optional(wish.boost_used, 0);
    const boostLimit = optional(wish.boost_limit, 3, 1, 3);
    const required = optional(wish.required, 2, 1, 2);
    if (
      published === false &&
      !wish.mine &&
      list(wish.kinds).some(
        (kind) => typeof kind === 'string' && Object.hasOwn(wishRewards, kind),
      )
    ) {
      add('publish', 1, [], 0, 1);
    }
    const kind = wish.mine?.kind;
    if (
      wish.claimable === true &&
      wish.claimed !== true &&
      typeof kind === 'string' &&
      Object.hasOwn(wishRewards, kind)
    ) {
      add('wish', 1, [wishRewards[kind]], 0, 1);
    } else if (wish.claimed === true) {
      capped.push('wish');
    }
    // AllianceWishBoostLimit, AllianceWishRequired. Action responses can
    // still contain wishes from former members.
    if (
      boostUsed !== null &&
      boostLimit !== null &&
      required !== null &&
      required === 2
    ) {
      const eligible = new Set();
      for (const row of list(wish.wishes)) {
        const userId = row?.user_id;
        const member = memberRows.length
          ? members.has(userId)
          : valid(userId, 1) && userId !== view.self;
        if (member && !row.boosted && valid(row.boosts, 0, required - 1)) {
          eligible.add(userId);
        }
      }
      add(
        'boost',
        Math.min(eligible.size, boostLimit - boostUsed),
        [{ contribution: 10, stone: 20, rep: 5 }],
        boostUsed,
        boostLimit,
      );
    }
  }

  const astro = view.astrolabe;
  if (
    current(astro?.day) &&
    typeof astro.week === 'string' &&
    rotation(astro.week) !== null
  ) {
    const tiers = list(astro.tiers).filter(
      (tier) => tier && tier.claimed !== true,
    );
    const ready = tiers.filter(
      (tier) => tier.claimable === true && tier.reached === true,
    );
    if (ready.length) add('stars', 1, ready);
    const infused = booleanValue(astro.infused, false);
    if (infused === false) {
      // Infusion adds one point even beyond the last tier. Collect newly
      // unlocked tiers separately from those already payable on this page.
      const unlocks = tiers.filter(
        (tier) =>
          !ready.includes(tier) &&
          valid(astro.points) &&
          valid(tier.target, 1, astro.points + 1),
      );
      add(
        unlocks.length ? 'infuseClaim' : 'infuse',
        1,
        [
          {
            reward: astro.infuse_reward,
            contribution: astro.infuse_contribution ?? astro.contribution,
          },
          ...unlocks,
        ],
        0,
        1,
      );
    } else if (infused === true) capped.push('infuse');
  }

  const mentor = view.mentor;
  if (current(mentor?.day) && !mentor.locked) {
    add(
      'post',
      mentor.postable === true && !mentor.posted ? 1 : 0,
      [],
      mentor.posted ? 1 : 0,
      1,
    );
    const canLearn =
      mentor.learnable === true && !mentor.learned && !mentor.stock_full;
    const match = list(mentor.posts).some(
      (post) =>
        valid(post?.user_id, 1) &&
        post.user_id !== view.self &&
        valid(post.element, 0, 4) &&
        valid(mentor.generates?.[post.element], 0, 4),
    );
    const bonus = canLearn && match && mentor.bonus_reward;
    add(
      bonus ? 'learnBonus' : 'learn',
      canLearn ? 1 : 0,
      [bonus || mentor.reward],
      mentor.learned ? 1 : 0,
      1,
    );
  }

  const gift = view.gift;
  if (current(gift?.day)) {
    const claimed = optional(gift.claimed, 0);
    const claimLimit = optional(gift.claim_limit, 3, 1, 3);
    const remaining = optional(gift.remaining, gift.claimable === true ? 1 : 0);
    add(
      'send',
      gift.sendable === true && gift.sent !== true ? 1 : 0,
      [{ contribution: gift.contribution }],
      gift.sent === true ? 1 : 0,
      1,
    );
    // Remaining includes our own gift. Only the next eligible box is certain.
    if (claimed !== null && claimLimit !== null && remaining !== null) {
      const canClaim =
        gift.claimable === true &&
        !gift.stock_full &&
        claimed < claimLimit &&
        remaining >= 1;
      add('receive', canClaim ? 1 : 0, [gift.reward], claimed, claimLimit);
    }
  }

  const banquet = view.banquet;
  if (
    banquet &&
    validDay(view.day) &&
    banquet.day === view.day &&
    optional(banquet.count, 0) !== null
  ) {
    const count = optional(banquet.count, 0);
    const toasted = booleanValue(banquet.toasted, false);
    const first = toasted === false;
    if (toasted === true) capped.push('toast');
    if (first || banquet.claimable === true) {
      // ToastAllianceBanquet increments the headcount BEFORE granting tiers.
      const rewards = list(banquet.tiers).filter(
        (tier) =>
          tier &&
          booleanValue(tier.claimed, false) === false &&
          valid(tier.target, 1, count + Number(first)),
      );
      if (first) add('toast', 1, [banquet.tea, ...rewards], 0, 1);
      else add('feast', 1, rewards);
    }
  }

  const bounties = list(view.bounties).filter(
    (b) => b?.claimable === true && b.completed === true && !b.claimed,
  );
  if (
    view.bountyActive === true &&
    typeof view.week === 'string' &&
    view.bountyWeek === view.week &&
    bounties.length
  ) {
    add('bounty', 1, bounties);
  }
  if (battle?.today && Array.isArray(battle.team) && battle.team.length) {
    // AllianceAttackReward on actual HP removed, excluding milestone rewards.
    add(
      'attack',
      1,
      [
        {
          stone: Math.floor(battle.low / 4),
          rep: Math.max(1, Math.floor(battle.low / 40)),
        },
      ],
      0,
      1,
    );
  } else if (battle?.attacked) capped.push('attack');
  if (
    [view.pendingStone, view.pendingRep, view.pendingPills].some((n) =>
      valid(n, 1),
    )
  ) {
    add('pending', 1, [
      {
        stone: view.pendingStone,
        rep: view.pendingRep,
        pills: view.pendingPills,
      },
    ]);
  }

  actions.sort((a, b) => {
    for (const key of gainKeys) {
      const delta = (b.gain[key] ?? 0) - (a.gain[key] ?? 0);
      if (delta) return delta;
    }
    return 0;
  });
  const contribution = actions.reduce(
    (sum, row) => sum + (row.gain.contribution ?? 0),
    0,
  );
  return { actions, capped, contribution: count(contribution) };
}

// tournament.go: TeamSize, hpPerPower. alliance.go: AllianceArrayTotal.
export const teamSize = 3;
const hpPerPower = 8;
const arrayTotal = 12;

// Shared with AllianceBossPanel's picker. See AllianceBossBonusPct.
export function previewBossBonus(boss, selectedDisciples = []) {
  if (!boss) return 0;
  const team = list(selectedDisciples);
  switch (boss.kind) {
    case 'iron_shell':
      return team.length >= teamSize ? 20 : 0;
    case 'blood_fury':
      return valid(boss.max_hp, 1) &&
        valid(boss.hp) &&
        boss.hp * 2 < boss.max_hp
        ? 25
        : 0;
    case 'spirit_tide': {
      const peers = Math.min(count(boss.other_attackers), 3);
      const elements = new Set(
        team.map((d) => d?.element).filter((e) => valid(e, 0, 4)),
      );
      return peers * 10 + (elements.size >= 2 ? 10 : 0);
    }
    default:
      return 0;
  }
}

// AllianceBossKindForWeek. The server's saved kind wins. ISO week 1
// contains Jan 4, and the Thursday of a valid week belongs to its ISO year.
const kinds = ['iron_shell', 'blood_fury', 'spirit_tide'];
const dayMs = 86400000;
// Boss and bounty tables share the ISO week anchored at 2026-W01.
// Compare calendar dates in UTC so the browser's time zone cannot shift them.
export function allianceWeekOffset(week, day) {
  const match = typeof week === 'string' && weekPattern.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  if (!year || number < 1 || number > 53) return null;
  const jan4 = new Date(match[1] + '-01-04T00:00:00Z');
  const monday =
    jan4.getTime() + (7 * (number - 1) - ((jan4.getUTCDay() + 6) % 7)) * dayMs;
  if (new Date(monday + 3 * dayMs).getUTCFullYear() !== year) return null;
  if (day != null) {
    if (!validDay(day)) return null;
    const elapsed = Date.parse(day + 'T00:00:00Z') - monday;
    if (elapsed < 0 || elapsed >= 7 * dayMs) return null;
  }
  return (monday - Date.UTC(2025, 11, 29)) / (7 * dayMs);
}

function rotation(week) {
  const offset = allianceWeekOffset(week);
  if (offset === null) return null;
  return kinds[((offset % kinds.length) + kinds.length) % kinds.length];
}

export function allianceBossKind(kind, week) {
  if (kind == null || kind === '') return rotation(week);
  return kinds.includes(kind) ? kind : null;
}

export function canPreviewBoss(kind, otherAttackers) {
  return Boolean(kind) && (kind !== 'spirit_tide' || valid(otherAttackers));
}

// tournament.go: teamFighters. DiscipleView has
// already rounded combat_power after combining all sect and charm bonuses.
export function allianceFighter(d, snapshotAt = 0) {
  const power = d?.combat_power ?? d?.power;
  if (
    !valid(d?.id, 1) ||
    (d.mission ?? 0) !== 0 ||
    (d.outpost ?? 0) !== 0 ||
    !valid(d.injured ?? 0, 0, count(snapshotAt)) ||
    !valid(
      power,
      1,
      Number.MAX_SAFE_INTEGER / (teamSize * hpPerPower * 1.1 * 140),
    )
  )
    return null;
  const name =
    Array.isArray(d.name) &&
    d.name.length === 3 &&
    d.name.every(Number.isSafeInteger)
      ? d.name.map((part) => part || 0)
      : null;
  const element = valid(d.element, 0, 4) ? d.element || 0 : null;
  return { id: d.id, name, element, power };
}

function recommendedTeam(view, boss) {
  const available = [];
  const strongestByElement = new Map();
  const seen = new Set();
  for (const d of list(view.disciples).slice(0, 128)) {
    const candidate = allianceFighter(d, view.snapshotAt);
    const element = optional(d?.element, 0, 0, 4);
    if (!candidate || seen.has(d.id) || element === null) continue;
    seen.add(d.id);
    candidate.element = element;
    const { power } = candidate;
    const previous = strongestByElement.get(element);
    if (
      !previous ||
      power > previous.power ||
      (power === previous.power && d.id < previous.id)
    ) {
      strongestByElement.set(element, candidate);
    }
    available.push(candidate);
    available.sort((a, b) => b.power - a.power || a.id - b.id);
    if (available.length > teamSize) available.pop();
  }
  const team = available;
  // On spirit tide only the strongest off-element replacement for the
  // weakest member can improve an otherwise single-element top three.
  if (
    boss.kind === 'spirit_tide' &&
    team.length === teamSize &&
    team.every((d) => d.element === team[0].element)
  ) {
    const other = [...strongestByElement.values()]
      .filter((d) => d.element !== team[0].element)
      .sort((a, b) => b.power - a.power || a.id - b.id)[0];
    if (other) {
      const mixed = [...team.slice(0, -1), other];
      const score = (group) =>
        group.reduce((sum, d) => sum + d.power, 0) *
        (100 + previewBossBonus(boss, group));
      if (score(mixed) > score(team)) return mixed;
    }
  }
  return team;
}

// AllianceAttackWithBoss rounds the random base first, then applies integer
// division. A hit that crosses half HP does not itself receive blood fury.
export function allianceStrike(teamHp, roll, bonus) {
  const base = Math.round((teamHp * roll) / 100);
  return {
    base,
    damage: Math.max(1, Math.floor((base * (100 + bonus)) / 100)),
  };
}

export const allianceTeamHp = (team) =>
  team.reduce((sum, d) => sum + d.power * hpPerPower, 0);

export function allianceStrikeRange(boss, team, gap, roll, attempts = 0) {
  const hp = allianceTeamHp(team);
  const { damage: hit } = allianceStrike(
    hp,
    roll,
    previewBossBonus(boss, team),
  );
  let hits = Math.ceil(gap / hit);
  let total = hit * attempts;
  if (boss.kind === 'blood_fury' && boss.hp * 2 >= boss.max_hp) {
    const untilFury = Math.floor((boss.hp - boss.max_hp / 2) / hit) + 1;
    const left = boss.hp - untilFury * hit;
    if (untilFury < hits) {
      const { damage: boosted } = allianceStrike(
        hp,
        roll,
        previewBossBonus({ ...boss, hp: left }, team),
      );
      hits = untilFury + Math.ceil((gap - untilFury * hit) / boosted);
      if (attempts > untilFury)
        total = untilFury * hit + (attempts - untilFury) * boosted;
    }
  }
  return {
    hit: Math.min(hit, boss.hp),
    hits,
    shortfall: Math.max(0, gap - total),
  };
}

export function allianceBossProgress(view) {
  const data = view.boss;
  if (
    !valid(data?.max_hp, 1, Number.MAX_SAFE_INTEGER / 100) ||
    !valid(data.hp, 0, data.max_hp)
  )
    return null;
  const kind = allianceBossKind(data.kind, view.week);
  const hp = data.hp || 0;
  const maxHp = data.max_hp;
  const attacks =
    data.my_attacks ?? view.memberAttacks ?? view.array?.my_strokes;
  const mine = count(attacks);
  const day = validDay(view.day) ? new Date(view.day + 'T00:00:00Z') : null;
  // A missing date is ambiguous once any attack has been made.
  const attackDay = view.attackDay ?? (attacks === 0 ? '' : null);
  const attacked = Boolean(day && attackDay === view.day);
  const today =
    day &&
    hp > 0 &&
    (attackDay === '' || (validDay(attackDay) && attackDay < view.day))
      ? 1
      : 0;
  // One attack per game-center day. The fifth personal seal is not a cap.
  const remaining =
    hp && day && (today || attacked) ? ((7 - day.getUTCDay()) % 7) + today : 0;
  const knownAttempts =
    valid(attacks, 0, 7) || (attacks == null && attackDay === '');
  const personal = [1, 3, 5].find((target) => target > mine);
  const result = {
    kind,
    hp,
    maxHp,
    mine,
    today,
    remaining,
    attacked,
    personalGap: knownAttempts ? (personal ? personal - mine : 0) : null,
  };
  if (!hp) return result;
  // AllianceStageReachedMask compares dealt*100 with pct*maxHp.
  const dealt = maxHp - hp;
  const pct = [30, 60, 100].find((p) => dealt * 100 < p * maxHp);
  const gap = Math.ceil((maxHp * pct) / 100) - dealt;
  result.stage = { pct, gap, ...allianceStageReward(view, pct) };
  return result;
}

// AllianceStageReward and AlliancePersonalReward both pay one renown per
// ten stones. Preserve explicit snapshot amounts, including zero. Without
// a level only the fixed pill count can be inferred.
export function allianceBossReward(level, stonePerLevel, pills, saved) {
  const stone = valid(level, 1, Number.MAX_SAFE_INTEGER / 400)
    ? stonePerLevel * level
    : 0;
  return {
    stone: count(saved?.stone ?? stone),
    rep: count(saved?.rep ?? stone / 10),
    pills: count(saved?.pills ?? pills),
  };
}

export function allianceStageReward(view, pct) {
  const data = view.boss;
  const stage = list(data.stages)
    .slice(0, 3)
    .find((s) => s?.damage_pct === pct);
  // Preserve the server's award snapshot. For older pages without stages
  // the fallback is AllianceStageReward, using boss level, not alliance level.
  const stonePerLevel = { 30: 120, 60: 200, 100: 400 }[pct];
  const stageBit = { 30: 1, 60: 2, 100: 4 }[pct];
  return {
    earned:
      stage?.earned === true ||
      (stage?.earned == null &&
        valid(view.memberStageMask, 0, 7) &&
        (view.memberStageMask & stageBit) !== 0),
    ...allianceBossReward(
      data.level,
      stonePerLevel,
      Number(pct === 100),
      stage,
    ),
  };
}

function battlePlan(view) {
  const progress = allianceBossProgress(view);
  if (!progress) return null;
  const result = {
    ...progress,
    strokes: Math.min(count(view.array?.strokes), arrayTotal),
    total: arrayTotal,
    team: [],
  };
  if (!result.hp) return result;
  const {
    kind,
    stage: { gap },
  } = result;
  const data = view.boss;
  const boss = { ...data, kind };
  const team = canPreviewBoss(kind, data.other_attackers)
    ? recommendedTeam(view, boss)
    : [];
  if (!team.length) {
    // Old reports may be partial. Only average the actual recorded hits.
    const hits = list(data.weekly_report?.entries)
      .slice(0, arrayTotal * 2)
      .map((entry) => entry?.damage)
      .filter((n) => valid(n, 1, boss.max_hp));
    const total = hits.reduce((sum, n) => sum + n, 0);
    if (valid(total, 1))
      result.averageHits = Math.ceil((gap * hits.length) / total);
    return result;
  }
  const low = allianceStrikeRange(boss, team, gap, 90);
  const high = allianceStrikeRange(boss, team, gap, 110);
  return {
    ...result,
    team,
    bonus: previewBossBonus(boss, team),
    low: low.hit,
    high: high.hit,
    minHits: high.hits,
    maxHits: low.hits,
  };
}

// RedeemAllianceVault, AllianceVaultGoods, items.go MaxItemStack.
// Only consider stock listed on this page. Bound every loop by the canonical
// cross-alliance limits, even if the account balance or a row is malformed.
function vaultPlan(view) {
  const contribution = optional(
    view.contribution ?? view.member?.contribution,
    0,
  );
  const level = optional(view.level ?? view.alliance?.level, 1, 1, 5);
  const rows = list(view.vault);
  if (contribution === null || level === null || !rows.length) {
    return null;
  }
  const rowById = new Map();
  for (let index = 0; index < rows.length && index < 32; index++) {
    const row = rows[index];
    if (row && typeof row.id === 'string' && !rowById.has(row.id)) {
      rowById.set(row.id, row);
    }
  }
  const goods = [];
  for (const rule of ALLIANCE_VAULT_GOODS) {
    const row = rowById.get(rule.id);
    if (
      !row ||
      level < rule.minLevel ||
      (row.unlocked !== undefined && row.unlocked !== true)
    )
      continue;

    const minLevel = optional(row.min_level, rule.minLevel, 1, level);
    const weeklyLimit = optional(
      row.weekly_limit,
      rule.weeklyLimit,
      1,
      rule.weeklyLimit,
    );
    const cost = optional(row.cost, rule.cost, 1);
    const amount = optional(row.amount, rule.amount, 1);
    const localBought = optional(row.bought, 0);
    const sharedBought = optional(view.bought?.[rule.id], 0);
    if (
      minLevel === null ||
      weeklyLimit === null ||
      cost === null ||
      amount === null ||
      localBought === null ||
      sharedBought === null ||
      minLevel > level
    )
      continue;
    const bought = Math.max(localBought, sharedBought);
    const serverRemaining = optional(
      row.remaining,
      Math.max(weeklyLimit - bought, 0),
    );
    if (serverRemaining === null) continue;
    const remaining = Math.min(serverRemaining, weeklyLimit - bought);
    if (remaining <= 0) continue;

    if (rule.kind === 'essence' && view.hasHero === false) continue;
    const stock =
      rule.kind === 'essence'
        ? view.heroEssence
        : ((rule.kind === 'pill' ? view.pills : view.rare)?.[rule.item] ?? 0);
    if (!valid(stock)) continue;
    const capacity = rule.kind === 'pill' ? 99 : Number.MAX_SAFE_INTEGER;
    const limit = Math.min(remaining, Math.floor((capacity - stock) / amount));
    if (limit <= 0) continue;
    goods.push({
      id: rule.id,
      cost,
      amount,
      limit,
      remaining,
    });
  }

  // At most 4×4×3×3×2 bundles. Maximise lots first, then contribution
  // used. The next-lot gap permits changing the whole proposed bundle.
  let plans = [{ lots: 0, cost: 0, quantities: [] }];
  for (const good of goods) {
    const next = [];
    for (const plan of plans) {
      for (let n = 0; n <= good.limit; n++) {
        const cost = plan.cost + n * good.cost;
        if (!valid(cost)) return null;
        next.push({
          lots: plan.lots + n,
          cost,
          quantities: [...plan.quantities, n],
        });
      }
    }
    plans = next;
  }
  const budget = contribution;
  let best = plans[0];
  for (const plan of plans) {
    if (plan.cost > budget) continue;
    if (
      plan.lots > best.lots ||
      (plan.lots === best.lots && plan.cost > best.cost)
    )
      best = plan;
  }
  const extra = plans
    .filter((p) => p.lots === best.lots + 1)
    .map((p) => p.cost);
  return {
    budget,
    spent: best.cost,
    lots: best.lots,
    left: budget - best.cost,
    gap: extra.length ? Math.min(...extra) - budget : 0,
    goods: goods.map((good, index) => ({
      ...good,
      quantity: best.quantities[index],
    })),
  };
}

export function deriveAllianceAdvisor(input) {
  const view =
    input?.view || input?.alliance ? allianceAdvisorView(input) : input;
  if (!valid(view?.allianceId, 1) || !valid(view.self, 1))
    return { joined: false };
  const battle = battlePlan(view);
  return {
    joined: true,
    daily: dailyChecklist(view, battle),
    battle,
    vault: vaultPlan(view),
  };
}
