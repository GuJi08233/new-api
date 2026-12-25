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

import { OFFICER_POSTS } from './text';

export { OFFICER_POSTS as ADVISOR_OFFICER_POSTS };

// PatrolCounterElement looks up the route's element in tournament.go's
// [1, 4, 3, 0, 2]. The inverse gives the disciple's element, including metal 0.
export const COUNTER_ELEMENTS = [3, 0, 4, 2, 1];

const list = (value) => (Array.isArray(value) ? value : []);
const integer = (value, fallback = 0) =>
  Number.isSafeInteger(value) ? value : fallback;
const inRange = (value, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

export function counterElement(element) {
  return inRange(element, 0, 4) ? COUNTER_ELEMENTS[element] : null;
}

// The shell ticks every second. Only advance the advisor clock on a recovery,
// a UTC day change, a study reset or a new batch of recruits.
export function advisorTime(sect, now) {
  const current = Math.max(0, integer(sect?.now), integer(now));
  let time = current - (current % 86400);
  for (const disciple of list(sect?.disciples)) {
    const healed = integer(disciple?.injured);
    if (healed <= current) time = Math.max(time, healed);
  }
  const reset = integer(sect?.disciple_study?.reset_at);
  if (reset <= current) time = Math.max(time, reset);
  const refresh = integer(sect?.recruit_at);
  if (refresh <= current) time = Math.max(time, refresh);
  return time;
}

function normalizeInput(input) {
  const sect = input?.sect ?? input ?? {};
  const byId = new Map();
  for (const disciple of list(input?.disciples ?? sect.disciples)) {
    if (integer(disciple?.id) > 0 && !byId.has(disciple.id)) {
      byId.set(disciple.id, disciple);
    }
  }
  const now = Math.max(0, integer(input?.now, integer(sect.now)));
  const recruitAt = integer(input?.recruitAt ?? sect.recruit_at);
  return {
    byId,
    disciples: [...byId.values()],
    cap: integer(input?.cap ?? sect.cap, Number.MAX_SAFE_INTEGER),
    officers: list(input?.officers ?? sect.officers),
    expedition: input?.expedition ?? sect.expedition,
    patrolBounty: input?.patrolBounty ?? sect.patrol_bounty,
    discipleStudy: input?.discipleStudy ?? sect.disciple_study,
    recruits:
      recruitAt > 0 && now >= recruitAt
        ? []
        : list(input?.recruits ?? sect.recruits),
    outposts: input?.outposts ?? sect.outposts,
    lineage: input?.lineage ?? sect.lineage,
    busy: list(input?.busy),
    now,
  };
}

function availableDisciples(input) {
  const { expedition, outposts, lineage, now } = input;
  const busy = new Set([
    ...input.busy,
    ...list(expedition?.busy),
    ...list(expedition?.active?.team),
    ...list(outposts?.busy),
    ...list(lineage?.busy),
  ]);
  for (const region of list(outposts?.regions)) {
    if (region?.built === true) {
      for (const id of list(region.members)) busy.add(id);
    }
  }
  return input.disciples.filter(
    (d) =>
      !busy.has(d.id) &&
      (d.mission ?? 0) === 0 &&
      (d.outpost ?? 0) === 0 &&
      inRange(d.injured ?? 0, 0, now) &&
      inRange(d.realm, 0, 6) &&
      inRange(d.talent, 1, 5),
  );
}

// DiscipleView.combat_power includes the charm and all active sect bonuses.
function combatPower(disciple) {
  return Math.max(0, integer(disciple.combat_power, integer(disciple.power)));
}

function potentialScore(disciple) {
  return (
    disciple.talent * 100 +
    disciple.realm * 40 +
    Math.min(9, Math.max(0, integer(disciple.layer))) * 2 +
    Math.min(combatPower(disciple) / 100, 100)
  );
}

function byDescendingScore(a, b) {
  return b.score - a.score || a.discipleId - b.discipleId;
}

function officerRecommendations(input, available) {
  const slots = new Map();
  const occupied = new Set();
  for (const slot of input.officers) {
    if (!OFFICER_POSTS.includes(slot?.post)) continue;
    slots.set(slot.post, slot);
    if (integer(slot.disciple_id) > 0) occupied.add(slot.disciple_id);
  }
  const holders = new Map(input.disciples.map((d) => [d.officer_post, d]));
  // All four bonuses are monotone in officers.go's officerRankScore.
  const eligible = available
    .filter((d) => d.realm >= 1 && !d.officer_post && !occupied.has(d.id))
    .map((disciple) => ({
      disciple,
      discipleId: disciple.id,
      score: Math.min(10, 2 * (disciple.realm - 1) + disciple.talent - 1),
    }))
    .sort(byDescendingScore)
    .map((row) => row.disciple);
  let next = 0;
  const rows = OFFICER_POSTS.map((post) => {
    const slot = slots.get(post);
    const currentId =
      integer(slot?.disciple_id) > 0
        ? slot.disciple_id
        : (holders.get(post)?.id ?? 0);
    const vacant = currentId === 0;
    const candidates = vacant ? eligible.slice(next) : [];
    const recommendation = candidates[0] ?? null;
    if (recommendation) next++;
    return {
      post,
      current: input.byId.get(currentId),
      currentId,
      active: slot?.active === true,
      suspended: slot?.suspended === true,
      vacant,
      recommendation,
      candidates,
    };
  });
  const vacancies = rows.filter((row) => row.vacant).length;
  return { slots: rows, vacancies, occupied: rows.length - vacancies };
}

function expeditionRecommendations(expedition, available, guardian) {
  if (
    !expedition ||
    expedition.active ||
    integer(expedition.runs_today) >= integer(expedition.daily_limit, 2)
  ) {
    return [];
  }

  // Form a team that can enter at least one unlocked site.
  let minRealm = Infinity;
  for (const site of list(expedition.sites)) {
    if (site?.unlocked === true && inRange(site.min_realm, 1, 6)) {
      minRealm = Math.min(minRealm, site.min_realm);
    }
  }
  const minTeam = Math.max(2, integer(expedition.min_team, 2));
  const maxTeam = Math.min(3, integer(expedition.max_team, 3));
  const eligible = available.filter((d) => d.realm >= minRealm);
  if (eligible.length < minTeam || maxTeam < minTeam) return [];

  // Sending the active guardian suspends their bonus for the whole party.
  const guardianId = guardian?.active ? guardian.currentId : 0;
  const team = eligible
    .filter((d) => d.id !== guardianId)
    .map((disciple) => ({
      disciple,
      discipleId: disciple.id,
      score: combatPower(disciple),
    }))
    .sort(byDescendingScore)
    .slice(0, maxTeam);
  if (!eligible.some((d) => d.id === guardianId)) return team;
  const withoutBonus = eligible.map((disciple) => ({
    disciple,
    discipleId: disciple.id,
    score: Math.max(
      0,
      integer(disciple.power_without_guardian, combatPower(disciple)),
    ),
  }));
  const withGuardian = [
    withoutBonus.find((row) => row.discipleId === guardianId),
    ...withoutBonus
      .filter((row) => row.discipleId !== guardianId)
      .sort(byDescendingScore)
      .slice(0, maxTeam - 1),
  ].sort(byDescendingScore);
  const total = (rows) => rows.reduce((sum, row) => sum + row.score, 0);
  return team.length < minTeam || total(withGuardian) > total(team)
    ? withGuardian
    : team;
}

function patrolRecommendations(input, available) {
  const patrol = input.patrolBounty;
  if (!patrol) return { routes: [] };
  const reset =
    typeof patrol.day === 'string'
      ? Date.parse(patrol.day + 'T00:00:00Z') / 1000 + 86400
      : 0;
  if (patrol.clock_stale || (patrol.day && (!reset || input.now >= reset))) {
    return { routes: [], status: 'stale' };
  }
  if (patrol.claimed) return { routes: [], status: 'claimed' };
  if (patrol.full) return { routes: [], status: 'full' };
  if (!available.length) return { routes: [], status: 'noDisciple' };

  const strongest = [...available].sort(
    (a, b) => combatPower(b) - combatPower(a) || a.id - b.id,
  );
  const routes = [];
  const seen = new Set();
  for (const route of list(patrol.bounties)) {
    const counter = counterElement(route?.element);
    if (
      counter === null ||
      !inRange(route.sector, 0, 2) ||
      seen.has(route.sector)
    ) {
      continue;
    }
    seen.add(route.sector);
    // An exact counter always wins, regardless of the power difference.
    const candidates = [
      ...strongest.filter((d) => d.element === counter),
      ...strongest.filter((d) => d.element !== counter),
    ];
    const disciple = candidates[0];
    routes.push({
      sector: route.sector,
      element: route.element,
      counterElement: counter,
      disciple,
      discipleId: disciple.id,
      bonus: disciple.element === counter,
      candidates,
    });
  }
  return { routes };
}

function outpostRecommendations(outposts, available) {
  const minRealm = Math.max(1, integer(outposts?.min_realm, 1));
  const regions = [];
  const assignments = [];
  let vacancies = 0;
  // The common level, alliance and array multipliers cancel in outpostRate.
  const candidates = available
    .filter((d) => d.realm >= minRealm)
    .map((disciple) => ({
      disciple,
      discipleId: disciple.id,
      score:
        (1 + 0.25 * disciple.realm) * (disciple.trait === 'clever' ? 1.3 : 1),
    }))
    .sort(byDescendingScore);
  for (const region of list(outposts?.regions)) {
    if (
      region?.built !== true ||
      !inRange(region.region, 1, 5) ||
      !inRange(region.slots, 1, 4) ||
      !Array.isArray(region.members) ||
      regions.some((r) => r.region === region.region)
    ) {
      continue;
    }
    regions.push(region);
    vacancies += Math.max(0, region.slots - region.members.length);
    while (
      assignments.length < vacancies &&
      assignments.length < candidates.length
    ) {
      assignments.push({
        region: region.region,
        ...candidates[assignments.length],
      });
    }
  }
  return { regions, assignments, vacancies, minRealm };
}

export function discipleStudyFit(first, second) {
  if (!first || !second) return 0;
  let fit =
    24 +
    8 * (integer(first.talent) + integer(second.talent)) +
    5 * (integer(first.realm) + integer(second.realm));
  if (
    typeof first.trait === 'string' &&
    first.trait &&
    first.trait === second.trait
  ) {
    fit += 16;
  }
  return Math.min(100, Math.max(0, fit));
}

function studyRecommendation(input, available) {
  const study = input.discipleStudy;
  const reset = integer(study?.reset_at);
  const unavailable =
    !study ||
    typeof study !== 'object' ||
    Array.isArray(study) ||
    (reset > 0 && input.now >= reset);
  const done = !unavailable && study.drawn_today === true;
  const result = {
    available: available.length,
    unavailable,
    done,
    pair: null,
    route: null,
  };
  if (unavailable || done || available.length < 2) return result;
  for (const item of list(study.preview)) {
    if (!inRange(item?.route, 0, 2) || !item.gain) continue;
    const score = ['stone', 'herb', 'ore', 'rep'].reduce(
      (sum, key) => sum + Math.max(0, integer(item.gain[key])),
      0,
    );
    if (score > (result.route?.score ?? 0)) result.route = { ...item, score };
  }
  for (let i = 0; i < available.length; i++) {
    const first = available[i];
    for (let j = i + 1; j < available.length; j++) {
      const second = available[j];
      const fit = discipleStudyFit(first, second);
      if (result.pair && fit <= result.pair.fit) continue;
      result.pair = { discipleIds: [first.id, second.id], first, second, fit };
      if (fit === 100) return result;
    }
  }
  return result;
}

function charmRecommendations(available) {
  return available
    .filter((d) => (d.charm ?? 0) === 0)
    .map((disciple) => ({
      disciple,
      discipleId: disciple.id,
      score: potentialScore(disciple),
      charm:
        disciple.realm >= 2 || combatPower(disciple) >= 500
          ? 'armor'
          : disciple.talent >= 4
            ? 'jade'
            : 'sword',
    }))
    .sort(byDescendingScore)
    .slice(0, 4);
}

function lineageRecommendations(input, available) {
  const { lineage, disciples, recruits, cap } = input;
  const full = disciples.length >= cap;
  const candidates = [];
  if (full || !lineage || !disciples.length) {
    return { full, candidates, best: null, teachers: [] };
  }
  const slots = Math.min(2, integer(lineage.slots, 2));
  const minRealm = Math.max(2, integer(lineage.min_realm, 2));
  // A partial sect refresh may be newer than the separate lineage slice.
  // Count surviving direct disciples only once across both views.
  const students = new Map();
  for (const teacher of list(lineage.teachers)) {
    if (Array.isArray(teacher?.students)) {
      students.set(teacher.id, new Set(teacher.students));
    }
  }
  for (const disciple of disciples) {
    students.get(disciple.teacher_id)?.add(disciple.id);
  }
  const teachers = available
    .filter(
      (d) =>
        d.realm >= minRealm &&
        Number.isSafeInteger(d.generation ?? 1) &&
        (students.get(d.id)?.size ?? slots) < slots,
    )
    .sort((a, b) => potentialScore(b) - potentialScore(a) || a.id - b.id);
  const teacher = teachers[0] ?? null;
  // Recruits is a sparse list of *CandidateView. Its original index and sum
  // identify the recruit, even when an earlier slot has already been taken.
  for (const [index, candidate] of recruits.entries()) {
    if (
      !inRange(candidate?.talent, 1, 5) ||
      !inRange(candidate.layer, 1, 9) ||
      typeof candidate.sum !== 'string' ||
      !candidate.sum
    ) {
      continue;
    }
    candidates.push({
      candidate,
      index,
      teacher,
      teacherId: teacher?.id ?? 0,
      score: candidate.talent * 100 + candidate.layer,
    });
  }
  candidates.sort((a, b) => b.score - a.score || a.index - b.index);
  return { full, candidates, best: candidates[0] ?? null, teachers };
}

export function analyzeDiscipleAdvisor(input) {
  const normalized = normalizeInput(input);
  const available = availableDisciples(normalized);
  const officers = officerRecommendations(normalized, available);
  const expedition = expeditionRecommendations(
    normalized.expedition,
    available,
    officers.slots.find((row) => row.post === 'guardian'),
  );
  const { routes: patrol, status: patrolStatus } = patrolRecommendations(
    normalized,
    available,
  );
  const outpost = outpostRecommendations(normalized.outposts, available);
  const study = studyRecommendation(normalized, available);
  return {
    empty: normalized.disciples.length === 0,
    total: normalized.disciples.length,
    available: available.length,
    officers,
    roles: { expedition, patrol, patrolStatus, outpost, study },
    charms: charmRecommendations(available),
    lineage: lineageRecommendations(normalized, available),
    battle: expedition,
    patrol,
    outpost,
    study,
  };
}

export const deriveDiscipleAdvisor = analyzeDiscipleAdvisor;
export const buildDiscipleAdvisor = analyzeDiscipleAdvisor;
export default analyzeDiscipleAdvisor;
