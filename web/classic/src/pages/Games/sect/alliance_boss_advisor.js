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

import {
  allianceBossParticipation,
  allianceBossProgress,
  allianceBossReward,
  allianceFighter,
  allianceStageReward,
  allianceStrike,
  allianceStrikeRange,
  allianceTeamHp,
  canPreviewBoss,
  previewBossBonus,
  teamSize,
} from './alliance_advisor';

const positive = (value) => Number.isSafeInteger(value) && value > 0;
const validElement = (d) =>
  Number.isInteger(d?.element) && d.element >= 0 && d.element < 5;

// Member contribution and other alliance actions can change independently
// of the battle. Only pass the relevant primitives across the memo boundary.
export function allianceBossAdvisorView(snapshot) {
  const { boss, day, week, member, selectedDisciples, candidates } =
    snapshot ?? {};
  return {
    boss,
    day,
    week,
    selectedDisciples,
    candidates,
    snapshotAt: snapshot?.snapshotAt,
    memberCount: snapshot?.memberCount ?? snapshot?.alliance?.members,
    ...allianceBossParticipation(snapshot),
    pending: [
      member?.pending_stone,
      member?.pending_rep,
      member?.pending_pills,
    ].some(positive),
  };
}

// Range(90, 110) includes both endpoints. Each roll rounds the base, then
// truncates the bonus, then caps the actual deduction at the current HP.
// AllianceAttackWithBoss has no separate crit or morale roll.
function distribution(boss, team) {
  const teamHp = allianceTeamHp(team);
  const bonus = previewBossBonus(boss, team);
  const rolls = [];
  let total = 0;
  for (let roll = 90; roll <= 110; roll++) {
    const { damage, base } = allianceStrike(teamHp, roll, bonus);
    const hit = Math.min(damage, boss.hp);
    total += hit;
    rolls.push({ hit, base });
  }
  return {
    bonus,
    baseLow: rolls[0].base,
    baseHigh: rolls.at(-1).base,
    low: rolls[0].hit,
    high: rolls.at(-1).hit,
    expected: total / rolls.length,
    rolls,
  };
}

// Only the strongest unused disciple of each element can improve a single
// change. The picker already filtered the roster for injuries and assignments.
function bestChange(boss, team, { candidates, snapshotAt }, expected) {
  if (!Array.isArray(candidates)) return null;
  const options = new Map();
  const seen = new Set(team.map((d) => d.id));
  // Sect.Cap = 2 + MaxBuildingLevel at most.
  for (const row of candidates.slice(0, 12)) {
    const d = allianceFighter(row, snapshotAt);
    if (
      !d ||
      seen.has(d.id) ||
      (boss.kind === 'spirit_tide' && !validElement(d))
    )
      continue;
    seen.add(d.id);
    const element = boss.kind === 'spirit_tide' ? d.element : 0;
    if ((options.get(element)?.power ?? 0) < d.power) options.set(element, d);
  }
  let best = null;
  for (const add of options.values()) {
    const slots = team.length < teamSize ? [team.length] : team.keys();
    for (const index of slots) {
      const next = team.slice();
      next[index] = add;
      const hit = distribution(boss, next);
      if (hit.expected > (best?.expected ?? expected)) {
        best = {
          add,
          remove: team[index] ?? null,
          bonus: hit.bonus,
          expected: hit.expected,
          gain: hit.expected - expected,
          canKill: hit.high >= boss.hp,
        };
      }
    }
  }
  return best;
}

function damageTarget(boss, team, rolls, reward, remaining) {
  const { gap } = reward;
  const high = allianceStrikeRange(boss, team, gap, 110, remaining);
  const low = allianceStrikeRange(boss, team, gap, 90, remaining);
  return {
    ...reward,
    chance: rolls.filter(({ hit }) => hit >= gap).length / rolls.length,
    minHits: high.hits,
    maxHits: low.hits,
    shortHits: Math.max(0, high.hits - remaining),
    shortDamage: high.shortfall,
    worstShortDamage: low.shortfall,
  };
}

// Personal goals follow the weekly attack count, including attacks carried
// across alliances. A stage award is separate from this personal track.
function personalGoal(boss, progress) {
  const { mine, personalGap, remaining } = progress;
  if (personalGap === null) return undefined;
  if (!personalGap) return null;
  const target = mine + personalGap;
  const saved = Array.isArray(boss.personal)
    ? boss.personal.slice(0, 3).find((row) => row?.attacks === target)
    : null;
  const stonePerLevel = { 1: 100, 3: 200, 5: 350 }[target];
  return {
    target,
    gap: personalGap,
    shortHits: Math.max(0, personalGap - remaining),
    earned: saved?.earned === true,
    ...allianceBossReward(
      boss.level,
      stonePerLevel,
      Number(target === 5),
      saved,
    ),
  };
}

export function deriveAllianceBossAdvisor(snapshot) {
  if (
    snapshot?.alliance === null ||
    (!snapshot?.alliance && Array.isArray(snapshot?.list))
  )
    return { advice: ['join'] };
  if (!snapshot?.boss) return { advice: ['unavailable'] };
  const view = snapshot.member ? allianceBossAdvisorView(snapshot) : snapshot;
  const { boss: data, selectedDisciples, memberCount } = view;
  const progress = allianceBossProgress(view);
  if (!progress) return { advice: ['unavailable'] };
  const { kind, hp, maxHp, remaining, today, attacked, stage } = progress;
  const report = {
    ...progress,
    hpPct: (hp * 100) / maxHp,
    personal: personalGoal(data, progress),
    advice: [],
  };
  if (!hp) {
    report.advice.push(view.pending ? 'claim' : 'defeated');
    return report;
  }
  const peers = data.other_attackers;
  if (!canPreviewBoss(kind, peers) || (!today && !attacked)) {
    report.advice.push('unavailable');
    return report;
  }
  if (!today) report.advice.push(remaining ? 'spent' : 'weekOver');
  const team =
    Array.isArray(selectedDisciples) && selectedDisciples.length <= teamSize
      ? Array.from(selectedDisciples, (d) =>
          allianceFighter(d, view.snapshotAt),
        )
      : [];
  if (
    !team.length ||
    team.some((d) => !d || (kind === 'spirit_tide' && !validElement(d))) ||
    new Set(team.map((d) => d.id)).size !== team.length
  ) {
    if (remaining) report.advice.push('pick');
    return report;
  }

  const boss = {
    kind,
    hp,
    max_hp: maxHp,
    other_attackers: data.other_attackers,
  };
  const { rolls, ...hit } = distribution(boss, team);
  report.hit = hit;
  report.stage = damageTarget(boss, team, rolls, stage, remaining);
  report.kill =
    stage.pct === 100
      ? report.stage
      : damageTarget(
          boss,
          team,
          rolls,
          {
            pct: 100,
            gap: hp,
            ...allianceStageReward(view, 100),
          },
          remaining,
        );
  // Even if every roll is minimal, a kill can end the week early for this team.
  if (report.personal)
    report.personal.shortHits = Math.max(
      0,
      report.personal.gap - Math.min(remaining, report.kill.maxHits),
    );
  if (kind === 'blood_fury')
    report.furyGap = Math.max(0, hp - Math.ceil(maxHp / 2) + 1);
  if (kind === 'spirit_tide') {
    report.peerBonus = previewBossBonus(boss, []);
    report.elementBonus = hit.bonus - report.peerBonus;
  }
  if (!remaining) return report;
  if (hit.low >= hp) {
    if (today) report.advice.push('finish');
    return report;
  }
  const change = bestChange(boss, team, view, hit.expected);
  if (change) {
    report.change = change;
    report.advice.push(change.remove ? 'swap' : 'add');
  }
  // Re-evaluate a peer going first at *equal* HP, without predicting their
  // damage or assuming they leave us a turn. Never wait out a possible kill.
  const canCoordinate =
    memberCount === undefined || (positive(memberCount) && memberCount > 1);
  if (
    kind === 'spirit_tide' &&
    canCoordinate &&
    peers < 3 &&
    (memberCount === undefined || peers < memberCount - 1) &&
    hit.high < hp &&
    !change?.canKill
  ) {
    const next = distribution({ ...boss, other_attackers: peers + 1 }, team);
    if (next.expected > hit.expected) {
      report.nextPeer = { bonus: next.bonus, expected: next.expected };
      report.advice.push('peer');
    }
  }
  if (today && !report.advice.length) {
    if (hit.high >= hp) report.advice.push('possible');
    else if (canCoordinate && report.stage.shortHits)
      report.advice.push('help');
    else if (canCoordinate && report.furyGap > 0) {
      const exposed = distribution({ ...boss, hp: hp - report.furyGap }, team);
      if (exposed.expected > hit.expected) {
        report.furyExpected = exposed.expected;
        report.advice.push('fury');
      }
    }
    if (!report.advice.length) report.advice.push('strike');
  }
  return report;
}
