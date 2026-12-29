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

import { validDay } from './alliance_advisor';

// pkg/wendao/alliance_mentor.go, content.go and AllianceCap(AllianceMaxLevel).
const WALL_CAP = 5 + 5 * 5;
const GENERATES = [2, 3, 1, 4, 0];
const BONUS = 35;
const GIFT = { stone: 20, herb: 4 };
const BASE = { stone: 80, herb: 20, ore: 12, essence: 4, contribution: 6 };
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const isElement = (n) => valid(n, 0, GENERATES.length - 1);
const scaled = (amount, pct) => Math.round((amount * (100 + pct)) / 100);

// Cost omits zero fields. A compact wall can omit the whole preview, in
// which case only the uncapped maximum is known. Never reconstruct a receipt.
function mentorReward(value, previewPct) {
  if (value == null) return null;
  // Contribution is never stock-capped, so even a compact receipt identifies
  // the tier unambiguously. A missing receipt must stay missing.
  const contribution = value.contribution;
  const pct = previewPct ?? (contribution === BASE.contribution ? 0 : BONUS);
  const declared = value.bonus_pct;
  if (
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (declared != null && declared !== pct) ||
    contribution !== scaled(BASE.contribution, pct)
  )
    return null;
  const reward = { bonus_pct: pct, contribution };
  for (const [key, base] of Object.entries(BASE)) {
    if (key === 'contribution') continue;
    const max = scaled(base, pct);
    const raw = value[key];
    // Essence is not part of Cost and Go never omits a zero balance.
    if (key === 'essence' && raw == null) continue;
    const amount = raw ?? 0;
    if (!valid(amount, 0, max)) return null;
    reward[key] = amount || 0;
  }
  return reward;
}

// Validate the same wall for the action controls and the read-only report.
// The alliance page's own day can differ from the UTC mentor day.
export function readAllianceMentorWall(snapshot) {
  const refresh = { status: 'refresh' };
  try {
    const alliance = snapshot?.alliance;
    const viewId = alliance?.id;
    const allianceId = snapshot?.allianceId ?? viewId;
    if (
      alliance === null ||
      (!alliance && Array.isArray(snapshot?.list)) ||
      (allianceId != null && !valid(allianceId, 1))
    )
      return { status: 'join' };
    if (alliance != null && (!valid(viewId, 1) || viewId !== allianceId))
      return refresh;
    const mentor = snapshot?.mentor;
    const day = mentor?.day;
    if (!validDay(day) || Array.isArray(mentor)) return refresh;
    const utcDay = snapshot.utcDay;
    if (utcDay != null && utcDay !== day) return { status: 'stale' };
    const locked = mentor.locked;
    if (locked != null && locked !== false) return refresh;

    const { self, names, element = 0, target, has_hero: hasHero } = snapshot;
    const {
      posted: didPost,
      learned: didLearn,
      postable,
      learnable,
      stock_full: full,
      taught_today: today,
    } = mentor;
    const posts = mentor.posts ?? [];
    const length = Array.isArray(posts) ? posts.length : null;
    const cycle = mentor.generates ?? GENERATES;
    const contribution =
      snapshot.memberContribution ?? snapshot.member?.contribution;
    const flags = [didPost, didLearn, postable, learnable, full, hasHero];
    if (
      !valid(length, 0, WALL_CAP) ||
      ((length > 0 || self != null) && !valid(self, 1)) ||
      !isElement(element) ||
      !Array.isArray(cycle) ||
      cycle.length !== GENERATES.length ||
      GENERATES.some((next, i) => cycle[i] !== next) ||
      flags.some((flag) => flag != null && typeof flag !== 'boolean') ||
      (contribution != null && !valid(contribution))
    )
      return refresh;

    const seen = new Set();
    const rows = [];
    for (let i = 0; i < length; i++) {
      const post = posts[i];
      const id = post?.user_id;
      const from = post?.element;
      const learners = post?.learners ?? (id === self ? today : 0) ?? 0;
      if (!valid(id, 1) || seen.has(id) || !isElement(from) || !valid(learners))
        return refresh;
      seen.add(id);
      const name = names?.[id];
      rows.push({
        userId: id,
        name: typeof name === 'string' && name.trim() ? name : '#' + id,
        element: from || 0,
        next: GENERATES[from],
        learners: learners || 0,
      });
    }

    const own = rows.find((row) => row.userId === self);
    const selected = rows.find((row) => row !== own && row.userId === target);
    const taught = today ?? own?.learners ?? 0;
    const total = mentor.total_taught ?? null;
    const feedback = mentor.feedback;
    const stone = feedback?.stone ?? 0;
    const herb = feedback?.herb ?? 0;
    // Every successful lesson pays at least one item. Either resource can
    // independently be clipped by the teacher's available storage.
    if (
      !valid(taught) ||
      (own && taught !== own.learners) ||
      (total != null && !valid(total, taught)) ||
      (feedback != null &&
        (typeof feedback !== 'object' || Array.isArray(feedback))) ||
      !valid(stone) ||
      !valid(herb) ||
      stone / scaled(GIFT.stone, BONUS) > taught ||
      herb / scaled(GIFT.herb, BONUS) > taught ||
      (feedback != null && stone < taught - herb)
    )
      return refresh;
    const posted = didPost === true || Boolean(own) || taught > 0;
    const receipt = mentor.gain;
    const learned = didLearn === true || receipt != null;
    const hasTeacher = rows.some((row) => row !== own);
    const wallFull = rows.length === WALL_CAP;
    const normalPreview = learned ? null : mentor.reward;
    const bonusPreview = learned ? null : mentor.bonus_reward;
    const reward = mentorReward(normalPreview, 0);
    const bonus = mentorReward(bonusPreview, BONUS);
    const received = mentorReward(receipt);
    // Both tiers are capped against the same stock, item by item.
    if (
      (receipt != null && !received) ||
      (normalPreview != null && !reward) ||
      (bonusPreview != null && !bonus) ||
      (bonus &&
        reward &&
        Object.keys(BASE).some(
          (key) =>
            reward[key] != null &&
            bonus[key] != null &&
            Math.min(BASE[key], bonus[key]) !== reward[key],
        ))
    )
      return refresh;

    // Before hero creation, pending essence alone cannot unlock a lesson.
    const preview = reward ?? bonus;
    const stockFull =
      full === true ||
      Boolean(
        preview &&
        !preview.stone &&
        !preview.herb &&
        !preview.ore &&
        (hasHero === false || (preview.essence ?? bonus?.essence) === 0),
      );
    // UpdateSectAllianceMentor requires the new balance to stay below 2^53.
    const room = Number.MAX_SAFE_INTEGER - (contribution ?? 0);
    const gap = Math.max(0, BASE.contribution - room);
    const bonusGap = Math.max(0, scaled(BASE.contribution, BONUS) - room);
    const canPost = postable === true && !posted && !wallFull;
    const canLearn =
      learnable === true && !learned && !stockFull && !gap && hasTeacher;

    return {
      status: 'ready',
      day,
      rows,
      own,
      selected,
      element: element || 0,
      posted,
      learned,
      stockFull,
      wallFull,
      hasTeacher,
      canPost,
      canLearn,
      gap,
      bonusGap,
      reward,
      bonus,
      gain: received?.essence == null ? null : received,
      taught: taught || 0,
      total: total == null ? null : total || 0,
      feedback:
        feedback == null ? null : { stone: stone || 0, herb: herb || 0 },
    };
  } catch {
    // Non-JSON inputs such as throwing getters must not break the panel.
    return refresh;
  }
}

export function deriveAllianceMentorAdvisor(
  snapshot,
  { wall = readAllianceMentorWall(snapshot) } = {},
) {
  if (wall.status !== 'ready') return wall;
  const {
    own,
    selected,
    element,
    canLearn,
    canPost,
    posted,
    learned,
    bonusGap,
  } = wall;
  // Learner count breaks ties only. It never changes the server payout.
  const teachers = canLearn
    ? wall.rows
        .filter((row) => row !== own)
        .map((row) => ({
          ...row,
          matched: row.next === element,
          selected: row === selected,
        }))
        .sort(
          (a, b) =>
            (bonusGap ? -1 : 1) * (Number(b.matched) - Number(a.matched)) ||
            b.learners - a.learners ||
            a.userId - b.userId,
        )
    : [];
  const focus = teachers.find((row) => row.selected) ?? teachers[0] ?? null;
  // With room for six or seven points, a non-generating element still fits.
  let suggested = null;
  let expected = null;
  let extra = null;
  let maximumOnly = false;
  if (focus) {
    suggested = focus.next;
    if (bonusGap) suggested = focus.matched ? focus.element : element;
    expected = bonusGap ? wall.reward : wall.bonus;
    if (expected?.essence == null) {
      // If the other preview was clipped below its base, even the maximum
      // cannot exceed the space left in that resource.
      maximumOnly = true;
      const pct = bonusGap ? 0 : BONUS;
      expected = { bonus_pct: pct };
      for (const [key, amount] of Object.entries(BASE)) {
        let max = scaled(amount, pct);
        if (wall.bonus?.[key] != null) max = Math.min(max, wall.bonus[key]);
        if (wall.reward?.[key] < amount) max = wall.reward[key];
        expected[key] = max;
      }
    }
    if (
      !bonusGap &&
      wall.bonus?.essence != null &&
      wall.reward?.essence != null
    ) {
      extra = {};
      for (const key of Object.keys(BASE))
        extra[key] = wall.bonus[key] - wall.reward[key];
    }
  }
  // Only a successful study pays the author. The teacher's stock is private.
  const from = own?.element ?? (canPost ? element : null);
  return {
    ...wall,
    postRemaining: posted ? 0 : 1,
    learnRemaining: learned ? 0 : 1,
    missingTeacher: !learned && !wall.hasTeacher ? 1 : 0,
    teachers,
    focus,
    suggested,
    expected,
    maximumOnly,
    extra,
    teaching:
      from == null
        ? null
        : {
            from,
            next: GENERATES[from],
            waiting: Boolean(own && !own.learners),
            ...GIFT,
            bonusStone: scaled(GIFT.stone, BONUS),
            bonusHerb: scaled(GIFT.herb, BONUS),
          },
  };
}
