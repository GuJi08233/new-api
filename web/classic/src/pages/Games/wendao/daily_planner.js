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

// 世界四项随 HeroView 下发。日课礼盒虽属于历练，实际在宗门的 DailyPanel 中领取。
const rooms = { part: 'cave', view: 'rooms' };
const beasts = { part: 'cave', view: 'beasts' };
const overview = { part: 'sect', tab: 'overview' };

export const activities = {
  cave: {
    spirit_tree_dew: { ...rooms, anchor: 'wd-tree-dew' },
    fortune_tree: { ...rooms, anchor: 'wd-fortune-tree' },
    cave_incense: { ...rooms, anchor: 'wd-incense' },
    array_tuning: { ...rooms, anchor: 'cv-array' },
    beast_care: { ...beasts, anchor: 'beast-care' },
    beast_hunt: { ...beasts, anchor: 'wd-beast-hunt' },
    heart_mirror: { ...rooms, anchor: 'cv-mirror' },
  },
  world: {
    divination: { part: 'world', anchor: 'wd-divination' },
    leyline_gather: { part: 'world', anchor: 'wd-leyline' },
    spar_bounty: { part: 'world', view: 'bounties' },
    gazette: { part: 'world', anchor: 'wd-gazette' },
  },
  sect: {
    spirit_spring: { ...overview, anchor: 'sc-spirit-spring' },
    garden_ward: { part: 'sect', tab: 'garden', anchor: 'sc-ward' },
    patrol_bounty: { ...overview, anchor: 'sc-patrol-bounty' },
    tome_study: { ...overview, anchor: 'sc-man-panel' },
    merit_stele: { ...overview, anchor: 'sc-merit' },
    weekly_exam: { ...overview, anchor: 'sc-exam' },
  },
  alliance: {
    alliance: { part: 'sect', tab: 'alliance', anchor: 'sc-alliance' },
    alliance_reward: {
      part: 'sect',
      tab: 'alliance',
      anchor: 'sc-alliance-pending',
    },
    alliance_boss: { part: 'sect', tab: 'alliance', anchor: 'sc-boss-hp' },
  },
  doufa: {
    duel_insight: { part: 'journey', tab: 'doufa' },
    activity_chests: { ...overview, anchor: 'jn-activity' },
    tower: { part: 'journey', tab: 'tower' },
  },
};

export const completionFlags = {
  __proto__: null,
  spirit_tree_dew: 'claimed_today',
  array_tuning: 'solved',
  leyline_gather: 'claimed',
  spar_bounty: 'claimed',
  gazette: 'read_today',
  spirit_spring: 'drawn_today',
  patrol_bounty: 'claimed',
  tome_study: 'studied_today',
  merit_stele: 'claimed',
  duel_insight: 'answered',
};

export const localDayKeys = new Set([
  'divination',
  'activity_chests',
  'spirit_spring',
]);

const MAX_DATE_SECONDS = 8.64e12;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_WEEK_KEY = /^(\d{4})-W(\d{2})$/;

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function validDay(value) {
  return typeof value === 'string' && DAY_KEY.test(value) ? value : '';
}

function utcDayFor(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_DATE_SECONDS)
    return '';
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
}

// ISO week fallback is only used when a malformed/partial snapshot omits its
// reset timestamp. Real backend weekly views carry reset_at or ends.
export function isoWeekFor(day) {
  if (!validDay(day)) return '';
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return '';
  const thursday = new Date(date);
  thursday.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((thursday - yearStart) / 86400000 + 1) / 7,
  );
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function activityStatus(key, view, hero, sect) {
  if (!view) {
    // 宗门完整视图在没有可巡山弟子或未开放藏经楼时省略对应字段。
    if (key === 'patrol_bounty' && sect?.founded && 'disciples' in sect)
      return 'locked';
    if (key === 'tome_study' && sect?.manuals?.length === 0) return 'locked';
    return 'unknown';
  }
  switch (key) {
    case 'cave_incense':
      if (view.receipt) return 'done';
      return view.options?.length ? 'available' : 'unknown';
    case 'beast_care': {
      if (view.remaining === 0) return 'done';
      if (Array.isArray(hero.beasts)) {
        const hatched = hero.beasts.filter((beast) => beast && !beast.hatch);
        if (!hatched.length) return 'locked';
        const unpetted = hatched.filter(
          (beast) => !view.petted_ids?.includes(beast.id),
        );
        if (!unpetted.length) return 'done';
        if (
          unpetted.every((beast) =>
            hero.beast_patrols?.some((patrol) => patrol.beast_id === beast.id),
          )
        )
          return 'unknown';
      }
      return view.remaining > 0 ? 'available' : 'unknown';
    }
    case 'beast_hunt':
    case 'fortune_tree':
      if (view.remaining === 0) return 'done';
      return view.remaining > 0 ? 'available' : 'unknown';
    case 'heart_mirror':
      if (view.gift || view.step === 3) return 'done';
      return Number.isInteger(view.step) ? 'available' : 'unknown';
    case 'divination':
      // 只清点免费首签，忽略重抽。
      if (view.lot > 0) return 'done';
      return view.can_draw ? 'available' : 'unknown';
    case 'garden_ward':
      if (!view.day) return 'unknown';
      if (view.last_report?.day === view.day) return 'done';
      if (view.base_gain && !view.base_gain.herb && !view.base_gain.stone)
        return 'unknown';
      return 'available';
    default: {
      const done = view[completionFlags[key]];
      if (done === true) return 'done';
      if (key === 'tome_study' && view.total_level === 0) return 'locked';
      if (view.full || done !== false) return 'unknown';
      return 'available';
    }
  }
}

// 达到分数或层数不等于已领奖。跨周旧战斗没有本周的冲层箱，不能按空数组判满。
function chestProgress(boxes) {
  if (
    !Array.isArray(boxes) ||
    !boxes.length ||
    boxes.some((box) => typeof box?.claimed !== 'boolean')
  ) {
    return { status: 'unknown' };
  }
  const done = boxes.filter((box) => box.claimed).length;
  if (done === boxes.length) return { status: 'done' };
  return {
    status: 'available',
    progress: { done, total: boxes.length },
    claimable: boxes.some((box) => !box.claimed && box.claimable),
  };
}

// 仙盟详情只在仙盟页内保存。待办能证明有事可做，缺少待办不能证明已完成。
function allianceShortcuts(targets, sect, todos) {
  const locked = sect?.founded === false;
  const items = [];
  if (!locked && Array.isArray(todos)) {
    for (const key of ['alliance_reward', 'alliance_boss']) {
      if (!todos.some((todo) => todo?.key === key)) continue;
      items.push({
        __proto__: null,
        key,
        target: targets[key],
        status: 'available',
        claimable: key === 'alliance_reward',
        period: 'daily',
      });
    }
  }
  if (items.length) return items;
  return [
    {
      __proto__: null,
      key: 'alliance',
      target: targets.alliance,
      status: locked ? 'locked' : 'unknown',
    },
  ];
}

export function buildDailyPlanner({ hero, sect, world, todos } = {}) {
  // 心跳可能只覆盖部分视图。沿用服务器时间和各自的日界，绝不按浏览器时区重置。
  const now = Math.max(
    0,
    finiteNumber(hero?.now),
    finiteNumber(sect?.now),
    finiteNumber(world?.travel?.now),
  );
  const utcDay = utcDayFor(now);
  const localDays = [
    hero?.tide?.day,
    world?.duelBook?.day,
    sect?.daily?.day,
    hero?.activity_chests?.day,
    hero?.divination?.day,
    sect?.spirit_spring?.day,
  ]
    .map(validDay)
    .filter(Boolean);
  const distinctLocalDays = new Set(localDays);
  const localDay =
    distinctLocalDays.size === 1
      ? localDays[0]
      : distinctLocalDays.size === 0
        ? utcDay
        : '';
  const localDayConflict = distinctLocalDays.size > 1;
  const currentIsoWeek = isoWeekFor(utcDay);
  const daily = { done: 0, total: 0, percent: 0 };
  const weekly = { ...daily };
  const groups = [];

  for (const [group, targets] of Object.entries(activities)) {
    if (group === 'alliance') {
      groups.push({
        key: group,
        items: allianceShortcuts(targets, sect, todos),
      });
      continue;
    }
    const items = [];
    const source = group === 'sect' ? sect : hero;
    for (const [key, target] of Object.entries(targets)) {
      const view = source?.[key === 'cave_incense' ? 'incense' : key];
      const period =
        key === 'tower' || key === 'weekly_exam' ? 'weekly' : 'daily';
      const serverDay = localDayKeys.has(key) ? localDay : utcDay;
      const reset = finiteNumber(view?.reset_at || view?.ends);
      const item = { __proto__: null, key, period, target, status: 'unknown' };
      items.push(item);

      if (
        (group === 'sect' && sect?.founded === false) ||
        view?.unlocked === false
      ) {
        item.status = 'locked';
        continue;
      }
      if (
        view?.clock_stale ||
        view?.clock_skew ||
        (reset > 0 && reset <= now) ||
        (localDayConflict && localDayKeys.has(key)) ||
        (view?.day && serverDay && view.day !== serverDay)
      )
        continue;

      if (
        period === 'weekly' &&
        view?.week &&
        ISO_WEEK_KEY.test(view.week) &&
        !reset &&
        currentIsoWeek &&
        view.week !== currentIsoWeek
      )
        continue;

      if (period === 'weekly' || key === 'activity_chests') {
        Object.assign(
          item,
          chestProgress(key === 'tower' ? view?.milestones : view?.tiers),
        );
      } else {
        item.status = activityStatus(key, view, hero, sect);
        const limit = finiteNumber(view?.limit);
        const remaining = finiteNumber(view?.remaining);
        if (
          item.status === 'available' &&
          limit > 0 &&
          remaining >= 0
        ) {
          item.progress = {
            done: Math.max(0, Math.min(limit, limit - remaining)),
            total: limit,
          };
        }
      }

      if (item.status !== 'available' && item.status !== 'done') continue;
      const summary = period === 'weekly' ? weekly : daily;
      summary.total++;
      if (item.status === 'done') summary.done++;
    }
    groups.push({ key: group, items });
  }
  for (const summary of [daily, weekly]) {
    if (summary.total)
      summary.percent = Math.round((100 * summary.done) / summary.total);
  }
  return { groups, daily, weekly, now, utcDay, localDay };
}
