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

import { validDiscipleName } from './mission_advisor';

// pkg/wendao/content.go (ExpNeed, MaxLayer, RecruitCount), sect.go (Cap),
// lineage.go and mentor_teaching.go. The daily allowance belongs to the sect.
const REALM_EXP = [1, 4, 16, 70, 300, 1200, 4500];
const MAX_LAYER = 9;
export const MAX_DISCIPLES = 2 + 10;
const MAX_SLOTS = 2;
const MIN_REALM = 2;
const BONUS_PCT = 15;
const DAY = 86400;
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && !Object.is(n, -0) && n >= min && n <= max;
const list = (items, cap = MAX_DISCIPLES) =>
  Array.isArray(items) ? items.slice(0, cap) : [];
const amount = (n) => (valid(n) ? n : 0);
const nameOf = (name) =>
  validDiscipleName(name) ? name.map((index) => index || 0) : null;
const members = (ids) => (Array.isArray(ids) && ids.length ? ids : undefined);

// Only stable snapshot slices and scalars cross React.memo. View.Now is the
// settlement timestamp, independent of the clock used by the parent form.
export function mentorAdvisorView(sect, lineage = sect?.lineage) {
  // Cost omits individual zero stocks. A missing inventory is unknown.
  const res = sect?.res;
  const stocks = res && typeof res === 'object' && !Array.isArray(res);
  return {
    founded: sect?.founded,
    snapshotAt: sect?.now,
    teaching: sect?.mentor_teaching,
    disciples: sect?.disciples,
    occupied: members(lineage?.busy),
    busy: members(sect?.expedition?.busy),
    team: members(sect?.expedition?.active?.team),
    teachers: lineage?.teachers,
    slots: lineage?.slots,
    minRealm: lineage?.min_realm,
    bonusPct: lineage?.bonus_pct,
    hasOutpost: sect?.has_outpost,
    cap: sect?.cap,
    recruits: sect?.recruits,
    recruitAt: sect?.recruit_at,
    stone: stocks ? (res.stone ?? 0) : null,
    herb: stocks ? (res.herb ?? 0) : null,
    rep: stocks ? (res.rep ?? 0) : null,
  };
}

// Sect.addExp carries surplus across layers, stopping only at layer nine.
// DiscipleView truncates fractional EXP, so use the same visible integers.
function roomToRealmCap(d) {
  if (!valid(d.exp)) return null;
  if (
    !valid(d.realm, 0, REALM_EXP.length - 1) ||
    !valid(d.layer, 1, MAX_LAYER)
  ) {
    return null;
  }
  let total = 0;
  for (let layer = d.layer; layer <= MAX_LAYER; layer++) {
    const need = Math.round(100 * REALM_EXP[d.realm] * (1 + 0.2 * (layer - 1)));
    total += need;
  }
  return valid(total) ? Math.max(0, total - d.exp) : null;
}

// A lesson costs one shared slot. Keep unlike rewards separate instead of
// assigning an arbitrary EXP price to herbs, insight or seconds of recovery.
function compareLessons(a, b) {
  return (
    b.exp - a.exp ||
    b.insight - a.insight ||
    (a.insight && a.lectures - b.lectures) ||
    b.relief - a.relief ||
    b.stone - a.stone ||
    b.herb - a.herb ||
    b.morale - a.morale ||
    a.id - b.id
  );
}

const ZERO = { exp: 0, insight: 0, relief: 0, morale: 0, stone: 0, herb: 0 };

function lessonsFor(row, d, preview, at) {
  if (row.busy || row.room === null) return [];
  const common = { ...ZERO, id: row.id, exp: Math.min(row.room, preview.exp) };
  const body = {
    ...common,
    style: 'body',
    relief: Math.min(row.injury, preview.relief_minutes * 60),
    // Body resets the deadline. Overlapping morale time is not earned twice.
    morale: Math.max(
      0,
      preview.morale_hours * 3600 - Math.max(0, amount(d.morale_until) - at),
    ),
  };
  if (row.injury) return [body];
  return [
    {
      ...common,
      style: 'dao',
      exp: Math.min(row.room, preview.dao_exp),
      insight: row.lectures > 0 ? 1 : 0,
      lectures: row.lectures,
    },
    body,
    { ...common, style: 'craft', stone: preview.stone, herb: preview.herb },
  ];
}

// s_outpost_lineage (achieve.go) tests the current roster or an outpost.
// Claim history isn't part of Sect.View. A lesson never counts as a recruit.
function lineageProgress(view, rows, at) {
  const met = view.hasOutpost === true || rows.some((r) => r.generation >= 2);
  const teachers = rows.filter((r) => r.slots);
  const ready = teachers.find((r) => r.slots.available);
  const full = valid(view.cap, 1, MAX_DISCIPLES) && rows.length >= view.cap;
  const progress = {
    met,
    known: Array.isArray(view.teachers),
    recruitsNeeded: met ? 0 : 1,
    full,
    teacher: ready?.id ?? null,
    free: teachers.reduce((n, r) => n + r.slots.free, 0),
    total: teachers.length * MAX_SLOTS,
    breakthroughs:
      rows.length > 0 && rows.every((r) => r.realm !== null)
        ? Math.max(0, MIN_REALM - Math.max(...rows.map((r) => r.realm)))
        : null,
    recruit: null,
  };
  if (
    full ||
    !ready ||
    (view.recruitAt != null && (!valid(view.recruitAt) || view.recruitAt <= at))
  )
    return progress;
  // Same prices and shared roster cap as normal recruitment. Cost omits zeroes.
  for (const c of list(view.recruits, 3)) {
    if (
      typeof c?.sum !== 'string' ||
      !c.sum ||
      !validDiscipleName(c.name) ||
      !valid(c.cost?.stone, 1) ||
      !valid(c.cost.rep ?? 0)
    )
      continue;
    const stone = c.cost.stone;
    const rep = c.cost.rep ?? 0;
    if (progress.recruit && progress.recruit.stone <= stone) continue;
    progress.recruit = {
      name: nameOf(c.name),
      stone,
      rep,
      stoneGap: valid(view.stone) ? Math.max(0, stone - view.stone) : null,
      repGap: valid(view.rep) ? Math.max(0, rep - view.rep) : null,
    };
  }
  return progress;
}

export function deriveMentorAdvisor(snapshot) {
  const view = snapshot?.teaching
    ? snapshot
    : mentorAdvisorView(snapshot?.sect ?? snapshot, snapshot?.lineage);
  const { teaching, snapshotAt: at } = view;
  const p = teaching?.preview;
  const day = teaching?.day;
  if (
    view.founded === false ||
    !valid(at) ||
    typeof day !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    (teaching.taught_today !== undefined &&
      typeof teaching.taught_today !== 'boolean') ||
    !p ||
    ![p.dao_exp, p.exp, p.insight_max, p.stone, p.herb].every((n) =>
      valid(n, 1),
    ) ||
    !valid(p.morale_hours, 1, Math.floor(Number.MAX_SAFE_INTEGER / 3600)) ||
    !valid(p.relief_minutes, 1, Math.floor(Number.MAX_SAFE_INTEGER / 60))
  )
    return null;
  const start = Date.parse(day) / 1000;
  if (
    !Number.isFinite(start) ||
    new Date(start * 1000).toISOString().slice(0, 10) !== day ||
    at < start ||
    at >= start + DAY ||
    (teaching.reset_at != null &&
      (!valid(teaching.reset_at) || at >= teaching.reset_at))
  )
    return null;

  const used =
    teaching.taught_today === true ||
    list(teaching.records, 3).some((record) => record?.day === day)
      ? 1
      : 0;
  const remaining = 1 - used;
  const occupied = new Set([
    ...list(view.occupied),
    ...list(view.busy),
    ...list(view.team),
  ]);
  const roster = new Map();
  const students = new Map();
  for (const teacher of list(view.teachers)) {
    if (!valid(teacher?.id, 1) || !Array.isArray(teacher.students)) continue;
    students.set(
      teacher.id,
      new Set(list(teacher.students, MAX_SLOTS).filter((id) => valid(id, 1))),
    );
  }
  for (const d of list(view.disciples)) {
    if (!valid(d?.id, 1) || roster.has(d.id)) continue;
    roster.set(d.id, d);
    // A more recent roster can have a new recruit missing from LineageView.
    students.get(d.teacher_id)?.add(d.id);
  }

  const rows = [];
  for (const d of roster.values()) {
    const realm = valid(d.realm, 0, REALM_EXP.length - 1) ? d.realm : null;
    const busy = Boolean(
      d.mission || d.outpost || occupied.has(d.id) || !valid(d.injured ?? 0),
    );
    const injury = Math.max(0, amount(d.injured) - at);
    const room = roomToRealmCap(d);
    const insight = Math.min(amount(d.insight), p.insight_max);
    const lectures = p.insight_max - insight;
    const teacher = roster.get(d.teacher_id);
    const gap =
      realm !== null && valid(teacher?.realm, 0, REALM_EXP.length - 1)
        ? teacher.realm - realm
        : null;
    // Lineage.teachingPct affects passive cultivation only. Active battle
    // occupancy blocks a lesson/recruit but does not interrupt this bonus.
    const active =
      gap > 0 &&
      room > 0 &&
      !d.mission &&
      !d.outpost &&
      valid(d.injured ?? 0) &&
      !injury &&
      !teacher.mission &&
      !teacher.outpost &&
      valid(teacher.injured ?? 0, 0, at);
    const pct = active ? (d.teaching_pct ?? view.bonusPct ?? BONUS_PCT) : 0;
    const enrolled = students.get(d.id);
    const free = enrolled ? Math.max(0, MAX_SLOTS - enrolled.size) : 0;
    const row = {
      id: d.id,
      name: nameOf(d.name),
      generation: amount(d.generation) || 1,
      realm,
      // View.Rate already includes passive bonuses, injury and rounding.
      rate: Number.isFinite(d.rate) && d.rate >= 0 ? d.rate || 0 : null,
      busy,
      injury,
      room,
      realmLessons: room === null ? null : Math.ceil(room / p.dao_exp),
      teacherId: amount(d.teacher_id),
      teacherName: nameOf(d.teacher_name),
      gap,
      teachingPct: valid(pct, 0, BONUS_PCT) ? pct : 0,
      slots:
        enrolled && realm >= MIN_REALM
          ? {
              free,
              available:
                free > 0 &&
                !busy &&
                !injury &&
                (view.slots ?? MAX_SLOTS) === MAX_SLOTS &&
                (view.minRealm ?? MIN_REALM) === MIN_REALM,
            }
          : null,
      insight,
      lectures,
      // Number of UTC midnights until the final lesson, if taught every day.
      resets: lectures === 0 ? 0 : busy || injury ? null : lectures - remaining,
    };
    row.lessons = lessonsFor(row, d, p, at);
    rows.push(row);
  }

  const lessons = rows.flatMap((r) => r.lessons).sort(compareLessons);
  const best = lessons[0];
  for (const lesson of lessons) lesson.loss = best.exp - lesson.exp;
  const choices = [];
  if (remaining && best) {
    choices.push(best);
    const heal = lessons
      .filter((l) => l.relief > 0)
      .sort((a, b) => b.relief - a.relief)[0];
    if (heal && heal !== best) choices.push(heal);
    const craft = lessons.find((l) => l.style === 'craft');
    if (craft && craft !== best) choices.push(craft);
  }
  return {
    day,
    used,
    remaining,
    rows,
    choices,
    today: choices[0] ?? { ...ZERO },
    lineage: lineageProgress(view, rows, at),
    insightMax: p.insight_max,
    maxSlots: MAX_SLOTS,
    bonusPct: BONUS_PCT,
    moraleHours: p.morale_hours,
    stoneAfter: valid(view.stone, 0, Number.MAX_SAFE_INTEGER - p.stone)
      ? view.stone + p.stone
      : null,
    herbAfter: valid(view.herb, 0, Number.MAX_SAFE_INTEGER - p.herb)
      ? view.herb + p.herb
      : null,
  };
}
