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

// pkg/wendao/officers.go: OfficerMinRealm, officerRankScore and
// officerPostBonus. content.go: MaxRealm, talentMult, NameSurnames, NameGivens.
const MIN_REALM = 1;
const MAX_REALM = 6;
const MAX_TALENT = 5;
const MAX_SCORE = 10;
const effects = {
  teaching: { teaching_pct: [12, 1.8] },
  alchemy: { alchemy_score: [6, 1.2], alchemy_disc: [10, 1] },
  garden: { garden_time_pct: [12, 1.3], garden_yield: [10, 1.5] },
  guardian: { mission_pct: [8, 0.8], combat_pct: [6, 0.9] },
};

const valid = (value, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const list = (value) => (Array.isArray(value) ? value : []);

export function officerNameIndices(name) {
  return Array.isArray(name) &&
    valid(name.length, 2, 3) &&
    valid(name[0], 0, 31) &&
    valid(name[1], 0, 47) &&
    (name.length === 2 || valid(name[2], -1, 47))
    ? name
    : undefined;
}

export function hasOfficerRealm(d) {
  return valid(d?.realm, MIN_REALM, MAX_REALM);
}

export function officerRankScore(d) {
  if (!hasOfficerRealm(d) || !valid(d.talent, 1, MAX_TALENT)) return null;
  return Math.min(MAX_SCORE, (d.realm - MIN_REALM) * 2 + d.talent - 1);
}

export function officerPostBonus(post, score) {
  const bonus = {};
  if (!OFFICER_POSTS.includes(post) || !valid(score, 0, MAX_SCORE))
    return bonus;
  for (const [key, [base, rate]] of Object.entries(effects[post]))
    bonus[key] = base + Math.round(score * rate);
  return bonus;
}

// All seven effects are monotone, but points and percentages have different
// units. For ties in total rank, compare the mean share of the Go maximum
// within each post. This is a planning preference, never an in-game multiplier.
const maxima = Object.fromEntries(
  OFFICER_POSTS.map((post) => [post, officerPostBonus(post, MAX_SCORE)]),
);

// Slot values can include paused effects. The sect's officer_bonus contains
// only active effects. Keep each verified field even in a partial view.
export function snapshotOfficerBonus(post, source) {
  const bonus = {};
  if (!source || !OFFICER_POSTS.includes(post)) return bonus;
  for (const [key, max] of Object.entries(maxima[post])) {
    const value = source[key];
    if (valid(value, effects[post][key][0], max)) bonus[key] = value;
  }
  return bonus;
}

function postValue(post, bonus) {
  const keys = Object.keys(maxima[post]);
  let sum = 0;
  for (const key of keys) sum += (bonus[key] ?? 0) / maxima[post][key];
  return sum / keys.length;
}

// Pass only immutable view slices through React.memo. In particular, the
// injury boundary is the server snapshot time, independent of the shell clock.
export function officersAdvisorView(input) {
  const sect = input?.sect ?? input;
  return {
    founded: sect?.founded,
    hall:
      sect?.hall ?? list(sect?.buildings).find((b) => b?.key === 'hall')?.level,
    snapshotAt: sect?.snapshotAt ?? sect?.now,
    officers: sect?.officers,
    officer_bonus: sect?.officer_bonus,
    disciples: sect?.disciples,
    expeditionTeam: sect?.expeditionTeam ?? sect?.expedition?.active?.team,
  };
}

// OfficerSlotView identifies a post by post and its holder by disciple_id.
// Prefer explicit holders over partial rows and DiscipleView.officer_post.
export function officerRoster(view) {
  const { disciples, officers, expeditionTeam, snapshotAt } = view ?? {};
  const byPost = new Map();
  for (const slot of list(officers)) {
    if (!OFFICER_POSTS.includes(slot?.post)) continue;
    if (slot.disciple_id != null && !valid(slot.disciple_id)) continue;
    const previous = byPost.get(slot.post);
    if (!previous || (!previous.disciple_id && slot.disciple_id))
      byPost.set(slot.post, slot);
  }

  const occupied = new Set();
  for (const slot of byPost.values()) {
    if (slot.disciple_id) occupied.add(slot.disciple_id);
  }
  const roster = new Map();
  for (const d of list(disciples)) {
    if (!valid(d?.id, 1) || roster.has(d.id)) continue;
    roster.set(d.id, d);
    const post = d.officer_post;
    if (!OFFICER_POSTS.includes(post) || occupied.has(d.id)) continue;
    const slot = byPost.get(post);
    if (slot?.disciple_id || (slot?.active === false && !slot.suspended))
      continue;
    byPost.set(post, { ...slot, post, disciple_id: d.id });
    occupied.add(d.id);
  }
  // An expedition sets Disciple.Mission. The separate expedition.busy
  // list for combat sessions does not block appoint_officer.
  const away = new Set(list(expeditionTeam));
  const slots = OFFICER_POSTS.map((post) => {
    const slot = byPost.get(post) ?? { post };
    const id = slot.disciple_id;
    const d = roster.get(id);
    // A partial view can report an active officer and a past injury without
    // the time needed to check recovery. Preserve the server's active bonus.
    const unknownRecovery =
      slot.active === true && !valid(snapshotAt) && valid(d?.injured, 1);
    const at = unknownRecovery ? d.injured : snapshotAt;
    const suspended =
      slot.suspended === true ||
      (!!id && slot.active === false) ||
      (d != null && (d.realm === 0 || !officerAtHome(d, at, away)));
    const active = !suspended && (!!id || slot.active === true);
    return { ...slot, active, suspended, unknownRecovery };
  });
  return { roster, slots, occupied, away };
}

// The best k eligible ranks maximize total rank for k seats, since every
// disciple qualifies for the same posts. Keeping incumbents on ties always
// allows an assignment with no loss on any occupied seat. Try at most 4!
// arrangements, even for a damaged save with thousands of disciples.
function bestAssignment(seats, candidates) {
  // Assign ranks first. Equal ranks yield identical bonuses, so a tied
  // incumbent can keep their own seat even at the shortlist cutoff.
  const ranks = seats.map((_, i) => candidates[i]?.score ?? null);
  const choices = seats.map(({ post, current, active, bonus }) =>
    ranks.map((score) => {
      if (active && (score === null || score < current.score)) return null;
      const next = officerPostBonus(post, score);
      return {
        score,
        next,
        keep: active && score === current.score,
        gain: postValue(post, next) - postValue(post, bonus),
      };
    }),
  );

  const plan = [];
  const tolerance = Number.EPSILON * seats.length;
  let best;
  function assign(index, used, gain, kept) {
    if (index === seats.length) {
      if (
        !best ||
        gain > best.gain + tolerance ||
        (Math.abs(gain - best.gain) <= tolerance && kept > best.kept)
      )
        best = { gain, kept, plan: plan.slice() };
      return;
    }
    for (let i = 0; i < ranks.length; i++) {
      const choice = choices[index][i];
      if (!choice || used & (1 << i)) continue;
      plan[index] = choice;
      assign(
        index + 1,
        used | (1 << i),
        gain + choice.gain,
        kept + Number(choice.keep),
      );
    }
  }
  assign(0, 0, 0, 0);
  return best.plan;
}

// Disciple.home in sect.go. Partial snapshots can omit zero-valued fields.
export function officerAtHome(d, at, away) {
  return (
    d != null &&
    (d.mission ?? 0) === 0 &&
    (d.outpost ?? 0) === 0 &&
    valid(d.injured ?? 0, 0, valid(at) ? at : 0) &&
    !away?.has(d.id)
  );
}

export function deriveOfficersAdvisor(input) {
  const sect = officersAdvisorView(input);
  const { hall, snapshotAt } = sect;
  // path.go IsFounded and sect.go startBuildings: all four open together.
  const founded =
    typeof sect.founded === 'boolean'
      ? sect.founded
      : hall != null
        ? valid(hall, 1)
        : Array.isArray(sect.disciples) || Array.isArray(sect.officers);
  const total = OFFICER_POSTS.length;
  const report = {
    total,
    unlocked: founded ? total : 0,
    active: 0,
    vacancies: 0,
    eligible: 0,
    bonus: {},
    slots: [],
    priorities: [],
  };
  if (!founded) return report;

  const { roster, slots, away } = officerRoster(sect);
  const seats = [];
  const seen = new Set();
  for (const raw of slots) {
    // Keep every explicit vacate control in the host. Only count a repeated
    // holder once in the plan, in Go OfficerPostOf order.
    const slot = seen.has(raw.disciple_id) ? { post: raw.post } : raw;
    const { post, disciple_id: id, suspended = false } = slot;
    if (id) seen.add(id);
    const d = roster.get(id);
    const score = officerRankScore(d);
    const current = id
      ? { id, name: officerNameIndices(d?.name), score }
      : null;
    if (suspended) away.add(id);
    const estimated = officerPostBonus(post, score);
    const reported = suspended
      ? {}
      : {
          ...snapshotOfficerBonus(post, slot.active ? slot : null),
          ...snapshotOfficerBonus(post, sect.officer_bonus),
        };
    const fields = Object.keys(reported);
    const active = slot.active === true || fields.length > 0;
    // Do not invent missing effects from a rank contradicted by the server.
    const mismatch = fields.some((key) => reported[key] !== estimated[key]);
    const bonus = active && !mismatch ? estimated : reported;
    const incomplete =
      active && (score === null || slot.unknownRecovery || mismatch);
    const vacant = !current && !active && !suspended;
    const row = {
      post,
      current,
      active,
      suspended,
      vacant,
      bonus,
      incomplete,
      recommended: null,
      proposed: {},
      delta: {},
    };
    report.slots.push(row);
    if (active) {
      report.active++;
      Object.assign(report.bonus, bonus);
      if (incomplete) away.add(id);
    }
    if (vacant) report.vacancies++;
    if (!incomplete) seats.push(row);
  }

  const candidates = [];
  for (const d of roster.values()) {
    if (!officerAtHome(d, snapshotAt, away)) continue;
    const score = officerRankScore(d);
    if (score === null) continue;
    report.eligible++;
    let pos = candidates.length;
    while (pos > 0) {
      const prev = candidates[pos - 1];
      if (prev.score > score || (prev.score === score && prev.id < d.id)) break;
      pos--;
    }
    if (pos === seats.length) continue;
    candidates.splice(pos, 0, {
      id: d.id,
      name: officerNameIndices(d.name),
      score,
    });
    if (candidates.length > seats.length) candidates.pop();
  }

  const plan = bestAssignment(seats, candidates);
  const assigned = new Set();
  for (const [i, choice] of plan.entries()) {
    if (choice.keep) assigned.add(seats[i].current.id);
  }
  for (const [index, row] of seats.entries()) {
    const choice = plan[index];
    if (choice.score === null) continue;
    row.recommended = choice.keep
      ? row.current
      : candidates.find((d) => d.score === choice.score && !assigned.has(d.id));
    assigned.add(row.recommended.id);
    row.proposed = choice.next;
    for (const [key, value] of Object.entries(choice.next))
      row.delta[key] = value - (row.bonus[key] ?? 0);
    if (!choice.keep)
      report.priorities.push({ post: row.post, value: choice.gain });
  }
  report.priorities.sort((a, b) =>
    Math.abs(b.value - a.value) <= Number.EPSILON ? 0 : b.value - a.value,
  );
  return report;
}
