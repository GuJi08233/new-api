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

import { allianceWeekOffset, validDay as dayKey } from './alliance_advisor';
import { dailyClaimStatus } from './daily';
import { getDailyTaskText, OFFICER_POSTS, RARES } from './text';
import { tomeStudyView } from './tome_advisor';

// Only read the public views. The outpost and alliance envelopes are separate
// from Sect.View, even when their actions also return a new sect snapshot.
const GROUPS = ['immediate', 'today', 'longTerm'];
const RESOURCES = ['stone', 'herb', 'ore', 'rep'];
const dailyTasks = getDailyTaskText((key) => key);
const list = (value) => (Array.isArray(value) ? value : []);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
const named = (value) => typeof value === 'string' && value.trim().length > 0;
const falseOrOmitted = (flag) => flag === undefined || flag === false;
const unexpired = (view, now) =>
  view?.reset_at === undefined ||
  (positive(view.reset_at) && now < view.reset_at);

function canAfford(cost, res) {
  // Zero amounts are omitted from Cost. Never interpret a malformed price as free.
  return (
    RESOURCES.some((key) => positive(cost?.[key])) &&
    RESOURCES.every((key) => {
      const amount = cost[key];
      if (amount === undefined || amount === 0) return true;
      return positive(amount) && positive(res?.[key]) && res[key] >= amount;
    })
  );
}

function addTask(groups, id, tab, group, count = 1) {
  if (positive(count))
    groups[group].push({ id, key: id, tab, group, count, n: count });
}

function claimableTierCount(value) {
  return list(value).filter(
    (tier) =>
      tier?.claimable === true &&
      tier.claimed === false &&
      falseOrOmitted(tier.full),
  ).length;
}

function dailyClaimable(daily) {
  if (daily?.chest !== false) return 0;
  const status = dailyClaimStatus(daily);
  if (
    !status ||
    !daily.tasks.every(
      (task) => Object.hasOwn(dailyTasks, task.key) && task.need <= 3,
    )
  )
    return 0;
  return status.chestReady ? 1 : status.claimableCount;
}

function expeditionReady(expedition, available) {
  if (
    !positive(expedition?.daily_limit) ||
    !nonnegative(expedition.runs_today) ||
    expedition.runs_today >= expedition.daily_limit ||
    !positive(expedition.min_team) ||
    expedition.min_team < 2 ||
    available.length < expedition.min_team
  )
    return false;
  return list(expedition.sites).some(
    (site) =>
      site?.unlocked === true &&
      named(site.key) &&
      nonnegative(site.min_realm) &&
      available.filter((d) => nonnegative(d.realm) && d.realm >= site.min_realm)
        .length >= expedition.min_team,
  );
}

function outpostTasks(groups, outposts, hall, res, available) {
  if (!outposts) return;
  let build = 0;
  let upgrade = 0;
  let vacancies = 0;
  for (const region of list(outposts.regions)) {
    if (!positive(region?.region)) continue;
    if (region.built === false) {
      const need = region.build_hall ?? outposts.hall_need;
      if (
        region.reached === true &&
        positive(need) &&
        hall >= need &&
        canAfford(region.cost, res)
      )
        build++;
      continue;
    }
    if (region.built !== true) continue;
    const max = region.max_level ?? outposts.max_level;
    if (
      positive(region.level) &&
      positive(max) &&
      region.level < max &&
      positive(region.upgrade_hall) &&
      hall >= region.upgrade_hall &&
      canAfford(region.upgrade_cost, res)
    )
      upgrade++;
    const slots = region.slots ?? outposts.slots;
    if (positive(slots) && Array.isArray(region.members))
      vacancies += Math.max(0, slots - region.members.length);
  }
  addTask(groups, 'outpost_build', 'outposts', 'longTerm', build);
  addTask(groups, 'outpost_upgrade', 'outposts', 'longTerm', upgrade);
  if (vacancies && positive(outposts.min_realm)) {
    // A disciple can fill only one slot across all regions.
    const candidates = available.filter(
      (d) => nonnegative(d.realm) && d.realm >= outposts.min_realm,
    );
    addTask(
      groups,
      'outpost_station',
      'outposts',
      'longTerm',
      Math.min(vacancies, candidates.length),
    );
  }
}

function allianceTasks(
  groups,
  todos,
  view,
  localDay,
  localCurrent,
  utcDay,
  hasFighters,
) {
  const agenda = new Set(
    list(todos)
      .filter(
        (todo) =>
          positive(todo?.n) &&
          (todo.part === undefined || todo.part === 'sect') &&
          (todo.tab === undefined || todo.tab === 'alliance'),
      )
      .map((todo) => todo.key),
  );
  // A fresh non-member response also invalidates old agenda reminders.
  if (view && !view.alliance && Array.isArray(view.list)) return;
  const member = view?.member;
  const current = dayKey(view?.day) && view.day === (localDay ?? utcDay);
  // Pending alliance rewards are stored on the member until collected.
  // Only boss attacks, assists and the banquet use the local reset.
  const pending = member
    ? current &&
      [member.pending_stone, member.pending_rep, member.pending_pills].some(
        positive,
      )
    : agenda.has('alliance_reward');
  if (pending) addTask(groups, 'alliance_reward', 'alliance', 'immediate');
  // The agenda also checks the cross-alliance daily attack record.
  if (
    localCurrent &&
    agenda.has('alliance_boss') &&
    hasFighters &&
    (!member ||
      (current &&
        positive(view.boss?.hp) &&
        (member.attack_day === '' ||
          (dayKey(member.attack_day) && member.attack_day < view.day))))
  )
    addTask(groups, 'alliance_boss', 'alliance', 'today');
  if (!view) return;

  const { banquet, gift, mentor, wish } = view;
  if (localCurrent && current && banquet?.day === view.day) {
    if (banquet.claimable === true && banquet.toasted === true)
      addTask(groups, 'banquet', 'alliance', 'immediate');
    else if (banquet.toasted === false)
      addTask(groups, 'banquet', 'alliance', 'today');
  }
  if (
    localCurrent &&
    current &&
    positive(view.self) &&
    nonnegative(view.assist_used) &&
    positive(view.assist_limit) &&
    view.assist_used < view.assist_limit
  ) {
    const assisted = new Set([view.self, ...list(view.assisted_ids)]);
    const targets = list(view.members).filter(
      (row) => positive(row?.user_id) && !assisted.has(row.user_id),
    );
    addTask(
      groups,
      'alliance_assist',
      'alliance',
      'today',
      Math.min(targets.length, view.assist_limit - view.assist_used),
    );
  }
  if (!utcDay) return;
  if (gift?.day === utcDay) {
    if (
      gift.claimable === true &&
      falseOrOmitted(gift.stock_full) &&
      nonnegative(gift.claimed) &&
      positive(gift.claim_limit) &&
      gift.claimed < gift.claim_limit
    )
      addTask(groups, 'alliance_gift', 'alliance', 'immediate');
    if (gift.sendable === true && gift.sent === false)
      addTask(groups, 'alliance_send', 'alliance', 'today');
  }
  if (
    mentor?.day === utcDay &&
    falseOrOmitted(mentor.locked) &&
    ((mentor.learnable === true &&
      falseOrOmitted(mentor.learned) &&
      falseOrOmitted(mentor.stock_full)) ||
      (mentor.postable === true && falseOrOmitted(mentor.posted)))
  )
    addTask(groups, 'alliance_mentor', 'alliance', 'today');

  if (wish?.day !== utcDay) return;
  if (wish.claimable === true && wish.claimed === false)
    addTask(groups, 'alliance_wish_claim', 'alliance', 'immediate');
  else if (
    wish.published === false &&
    wish.claimed === false &&
    !wish.mine &&
    list(wish.kinds).length
  )
    addTask(groups, 'alliance_wish_publish', 'alliance', 'today');
  if (
    positive(view.self) &&
    nonnegative(wish.boost_used) &&
    positive(wish.boost_limit) &&
    wish.boost_used < wish.boost_limit &&
    positive(wish.required)
  ) {
    const targets = list(wish.wishes).filter(
      (card) =>
        positive(card?.user_id) &&
        card.user_id !== view.self &&
        falseOrOmitted(card.boosted) &&
        nonnegative(card.boosts) &&
        card.boosts < wish.required,
    );
    addTask(
      groups,
      'alliance_wish',
      'alliance',
      'today',
      Math.min(targets.length, wish.boost_limit - wish.boost_used),
    );
  }
}

// Only the expanded panel subscribes to these boundaries on the shared clock.
export function sectBriefDeadlines(sect) {
  if (!sect?.founded) return [];
  const deadlines = [
    sect.daily?.reset_at,
    sect.weekly_exam?.reset_at,
    sect.grand_array?.switch_at,
    sect.disciple_study?.reset_at,
    sect.mentor_teaching?.reset_at,
    sect.garden_ward?.reset_at,
    sect.tome_study?.reset_at,
  ];
  if (positive(sect.now))
    deadlines.push((Math.floor(sect.now / 86400) + 1) * 86400);
  for (const plot of list(sect.garden?.plots)) deadlines.push(plot?.ripe);
  for (const mission of list(sect.missions)) deadlines.push(mission?.end);
  for (const disciple of list(sect.disciples))
    deadlines.push(disciple?.injured);
  return deadlines.filter(positive);
}

function sectTasks(groups, sect, input, now) {
  const date = positive(now) && now <= 8.64e12 ? new Date(now * 1000) : null;
  const today = date?.toISOString().slice(0, 10) ?? '';
  // Advancing the shared clock can expire a snapshot, but cannot make a
  // future-dated daily receipt in that snapshot valid.
  const utcDay =
    positive(sect.now) &&
    Math.floor(sect.now / 86400) !== Math.floor(now / 86400)
      ? ''
      : today;
  const { daily, garden, res, expedition } = sect;
  const localCurrent = unexpired(daily, now);
  const localDay = daily?.day;
  const buildings = list(sect.buildings);
  const hallLevel = buildings.find((b) => b?.key === 'hall')?.level;
  const hall = positive(hallLevel) ? hallLevel : 0;

  const missions = list(sect.missions).filter(
    (m) => positive(m?.id) && positive(m.end) && m.end <= now,
  );
  addTask(groups, 'missions', 'missions', 'immediate', missions.length);
  const plots = list(garden?.plots);
  const ripe = plots.filter(
    (plot) => named(plot?.crop) && positive(plot.ripe) && plot.ripe <= now,
  );
  addTask(groups, 'garden_harvest', 'garden', 'immediate', ripe.length);
  if (named(sect.event?.key) && list(sect.event.choices).includes(true))
    addTask(groups, 'event', 'overview', 'immediate');
  const story = sect.pending_story;
  if (
    ['herbal_codex', 'ancient_sword', 'spirit_orphan'].includes(story?.key) &&
    !list(sect.chronicles).some((entry) => entry?.key === story.key)
  )
    addTask(groups, 'pending_story', 'overview', 'immediate');
  if (localCurrent)
    addTask(groups, 'daily', 'overview', 'immediate', dailyClaimable(daily));

  const merit = sect.merit_stele;
  if (
    utcDay &&
    merit?.day === utcDay &&
    merit.claimed === false &&
    falseOrOmitted(merit.clock_stale) &&
    (positive(merit.preview?.stone) || positive(merit.preview?.herb))
  )
    addTask(groups, 'merit_stele', 'overview', 'immediate');
  const exam = sect.weekly_exam;
  // WeeklyExamView resets at the next Monday in UTC. Its tiers are 0..2.
  const daysToMonday = date ? 8 - (date.getUTCDay() || 7) : 0;
  if (
    today &&
    exam &&
    allianceWeekOffset(exam.week, today) !== null &&
    falseOrOmitted(exam.clock_stale) &&
    positive(exam.reset_at) &&
    exam.reset_at <= (Math.floor(now / 86400) + daysToMonday) * 86400 &&
    now < exam.reset_at
  )
    addTask(
      groups,
      'weekly_exam',
      'overview',
      'immediate',
      claimableTierCount(
        list(exam.tiers).filter(
          (row) => nonnegative(row?.tier) && row.tier < 3,
        ),
      ),
    );

  const almanac = sect.garden_almanac ?? garden?.almanac;
  const milestones = list(almanac?.entries).reduce(
    (n, entry) => n + claimableTierCount(entry?.milestones),
    0,
  );
  addTask(groups, 'garden_almanac', 'garden', 'immediate', milestones);

  const ward = sect.garden_ward;
  if (
    utcDay &&
    ward?.day === utcDay &&
    unexpired(ward, now) &&
    falseOrOmitted(ward.clock_stale) &&
    (!ward.last_report ||
      (dayKey(ward.last_report.day) && ward.last_report.day < utcDay)) &&
    (positive(ward.base_gain?.herb) ||
      positive(ward.base_gain?.stone) ||
      positive(ward.matched_gain?.herb) ||
      positive(ward.matched_gain?.stone))
  )
    addTask(groups, 'garden_ward', 'garden', 'today');

  // Spring and expedition use the game center's local day. Other rites use UTC.
  const spring = sect.spirit_spring;
  if (
    localCurrent &&
    dayKey(spring?.day) &&
    (localDay ?? utcDay) === spring.day &&
    spring.drawn_today === false &&
    spring.last_report?.day !== spring.day
  )
    addTask(groups, 'spirit_spring', 'overview', 'today');

  const disciples = list(sect.disciples);
  const busy = new Set([
    ...list(expedition?.busy),
    ...list(input.outposts?.busy),
    ...list(input.occupied),
  ]);
  const team = new Set(list(expedition?.active?.team));
  const seen = new Set();
  const home = [];
  const available = [];
  let canTeach = false;
  for (const d of disciples) {
    // Mission -1 is the expedition marker, never an idle disciple.
    if (
      !positive(d?.id) ||
      seen.has(d.id) ||
      d.mission !== 0 ||
      (d.outpost !== undefined && d.outpost !== 0) ||
      !nonnegative(d.injured) ||
      team.has(d.id)
    )
      continue;
    seen.add(d.id);
    // Body training can reduce an injury. Study, patrol and deployment require health.
    if (!busy.has(d.id)) canTeach = true;
    if (d.injured > now) continue;
    home.push(d);
    if (!busy.has(d.id)) available.push(d);
  }
  const patrol = sect.patrol_bounty;
  if (
    utcDay &&
    patrol?.day === utcDay &&
    patrol.claimed === false &&
    falseOrOmitted(patrol.clock_stale) &&
    falseOrOmitted(patrol.full) &&
    available.length &&
    list(patrol.bounties).some(
      (route) => nonnegative(route?.sector) && route.sector < 3,
    )
  )
    addTask(groups, 'patrol_bounty', 'overview', 'today');
  const study = sect.disciple_study;
  if (
    utcDay &&
    study?.day === utcDay &&
    unexpired(study, now) &&
    study.drawn_today === false &&
    (!study.last_report ||
      (dayKey(study.last_report.day) && study.last_report.day < utcDay)) &&
    available.length >= 2
  )
    addTask(groups, 'disciple_study', 'disciples', 'today');
  const mentor = sect.mentor_teaching;
  if (
    utcDay &&
    mentor?.day === utcDay &&
    unexpired(mentor, now) &&
    mentor.taught_today === false &&
    mentor.preview &&
    canTeach
  )
    addTask(groups, 'mentor_teaching', 'disciples', 'today');
  const riddle = sect.dao_riddle;
  if (
    utcDay &&
    riddle?.day === utcDay &&
    named(riddle.key) &&
    riddle.answered === false
  )
    addTask(groups, 'dao_riddle', 'overview', 'today');

  const tome = sect.tome_study;
  // The seal claim takes a tier, without expected_day. Only daily study expires.
  if (
    today &&
    dayKey(tome?.day) &&
    tome.day <= today &&
    positive(tome.total_level)
  ) {
    const studyCurrent = tome.day === utcDay && unexpired(tome, now);
    const study = tomeStudyView(tome, !studyCurrent);
    addTask(
      groups,
      'tome_milestone',
      'overview',
      'immediate',
      claimableTierCount(study?.milestones),
    );
    if (study?.milestones.length && study.daily?.state === 'preview')
      addTask(groups, 'tome_study', 'overview', 'today');
  }
  const hearth = sect.alchemy_hearth;
  if (
    utcDay &&
    hearth?.day === utcDay &&
    positive(hearth.remaining) &&
    hearth.claimed === false
  )
    addTask(groups, 'alchemy_hearth', 'alchemy', 'today');
  const haggle = sect.haggle_booth;
  if (
    utcDay &&
    haggle?.day === utcDay &&
    list(haggle.items).some((item) => item?.status === 'open')
  )
    addTask(groups, 'haggle_booth', 'market', 'today');

  if (expedition?.active) {
    if (
      named(expedition.active.run_id) &&
      positive(expedition.active.stage) &&
      positive(expedition.max_stage) &&
      expedition.active.stage <= expedition.max_stage
    )
      addTask(groups, 'expedition', 'missions', 'immediate');
  } else if (localCurrent && expeditionReady(expedition, available)) {
    addTask(groups, 'expedition', 'missions', 'today');
  }

  const array = sect.grand_array;
  const cost = array?.next_cost;
  if (
    array?.unlocked === true &&
    nonnegative(array.level) &&
    positive(array.max_level) &&
    array.level < array.max_level &&
    canAfford(cost, res) &&
    ((cost.rare === undefined && cost.rare_n === undefined) ||
      (RARES.includes(cost.rare) &&
        positive(cost.rare_n) &&
        nonnegative(sect.rare?.[cost.rare]) &&
        sect.rare[cost.rare] >= cost.rare_n))
  )
    addTask(groups, 'grand_array', 'overview', 'longTerm');

  const upgrades = buildings.filter(
    (b) => named(b?.key) && b.blocked === false && canAfford(b.cost, res),
  );
  addTask(groups, 'building', 'overview', 'longTerm', upgrades.length);
  const officers = list(sect.officers);
  const assigned = new Set(officers.map((slot) => slot?.disciple_id));
  const vacancies = officers.filter(
    (slot) =>
      OFFICER_POSTS.includes(slot?.post) &&
      (slot.disciple_id === undefined || slot.disciple_id === 0),
  );
  const eligible = home.filter(
    (d) =>
      positive(d.realm) &&
      (d.officer_post === undefined || d.officer_post === '') &&
      !assigned.has(d.id),
  );
  addTask(
    groups,
    'officer',
    'overview',
    'longTerm',
    Math.min(vacancies.length, eligible.length),
  );

  if (
    Array.isArray(sect.disciples) &&
    positive(sect.cap) &&
    sect.cap > disciples.length &&
    disciples.every((d) => positive(d?.id))
  ) {
    const recruits = list(sect.recruits).filter(
      (c) => named(c?.sum) && canAfford(c.cost, res),
    );
    addTask(
      groups,
      'recruit',
      'disciples',
      'longTerm',
      Math.min(sect.cap - disciples.length, recruits.length),
    );
  }
  const breakable = home.filter(
    (d) => positive(d.break_chance) && d.break_chance <= 100,
  );
  addTask(groups, 'disciple_break', 'disciples', 'immediate', breakable.length);

  const field = buildings.find((b) => b?.key === 'field')?.level;
  if (
    positive(field) &&
    list(garden?.crops).some(
      (crop) =>
        positive(crop?.field) &&
        crop.field <= field &&
        canAfford(crop.seed, res),
    )
  ) {
    const empty = plots.filter(
      (p) =>
        p &&
        typeof p === 'object' &&
        !Array.isArray(p) &&
        (p.crop === undefined || p.crop === ''),
    );
    addTask(groups, 'garden_empty', 'garden', 'longTerm', empty.length);
  }
  const themes = sect.courtyard_themes;
  if (Array.isArray(themes?.unlocked)) {
    const unlocks = list(themes.catalog).filter(
      (theme) =>
        named(theme?.key) &&
        !themes.unlocked.includes(theme.key) &&
        positive(theme.min_hall) &&
        hall >= theme.min_hall &&
        canAfford(theme.cost, res),
    );
    addTask(groups, 'theme', 'overview', 'longTerm', unlocks.length);
  }

  outpostTasks(groups, input.outposts, hall, res, available);
  allianceTasks(
    groups,
    input.agendaTodos ?? input.todos,
    input.allianceView,
    localDay,
    localCurrent,
    utcDay,
    home.length > 0,
  );
}

export function buildSectStewardBrief(input = {}) {
  const sect = input?.sect ?? input;
  const founded = sect?.founded === true;
  const groups = { immediate: [], today: [], longTerm: [] };
  const now = positive(input?.now)
    ? input.now
    : positive(sect?.now)
      ? sect.now
      : 0;
  if (founded) sectTasks(groups, sect, input, now);
  const total = GROUPS.reduce(
    (sum, key) => sum + groups[key].reduce((n, task) => n + task.count, 0),
    0,
  );
  return {
    founded,
    ...groups,
    long_term: groups.longTerm,
    groups: GROUPS.map((key) => ({ key, items: groups[key] })),
    total,
    count: total,
    allClear: total === 0,
    empty: total === 0,
  };
}

export const analyzeSectBrief = buildSectStewardBrief;
export const buildSectBrief = buildSectStewardBrief;
export const analyzeSectStewardBrief = buildSectStewardBrief;
export const SECT_BRIEF_GROUPS = GROUPS;
export default buildSectStewardBrief;
