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

import { PILLS, RESOURCES } from '../../sect/text';
import {
  bestCompanions,
  companionBonusSummary,
  companionPriority,
} from './text';

// pkg/wendao/weekly.go (WeeklyTrials, maxTrialEnemies), journey.go
// (CompanionMax) and content.go (MaxRealm, MaxLayer, Elements).
export const WEEKLY_TRIALS = 3;
const MAX_ENEMY_GROUPS = 3;
const COMPANION_MAX = 2;
// Sect.Cap() = 2 + hall level (MaxBuildingLevel = 10).
const MAX_ROSTER = 12;
const MAX_REALM = 6;
const MAX_LAYER = 9;
const KINDS = ['combat', 'elite', 'boss'];
// WeeklySigns supplies display defaults for older, abbreviated rule tables.
// Never multiply the saved trial scales by these values.
const SIGNS = {
  iron: { hp: 140, dmg: 80 },
  fury: { hp: 70, dmg: 120 },
  horde: { hp: 70, dmg: 85, extra: true },
  bare: { hp: 90, dmg: 90, bare: true },
  blessed: { hp: 110, dmg: 100, strength: 2, block: 12 },
};
const EMPTY = Object.freeze([]);
const list = (value) => (Array.isArray(value) ? value : EMPTY);
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const companionLimit = (max) =>
  positive(max) ? Math.min(max, COMPANION_MAX) : 0;
const knownPill = (key) => (PILLS.includes(key) ? key : null);

export const weeklyUnlocked = (weekly) =>
  weekly != null &&
  typeof weekly === 'object' &&
  !Array.isArray(weekly) &&
  weekly.unlocked !== false;

// WeeklyView.Ends is zero for a fight carried over from last week.
// An omitted deadline in an older snapshot does not signal expiry.
export function weeklyTimeLeft(ends, now, snapshotNow) {
  if (!Number.isSafeInteger(ends) || ends < 0) return null;
  if (ends === 0) return 0;
  const time = Number.isSafeInteger(now) && now >= 0 ? now : snapshotNow;
  return Number.isSafeInteger(time) && time >= 0
    ? Math.max(0, ends - time)
    : null;
}

// Project stable references and scalar values only. Activity timestamps
// don't affect eligibility, and a new hero wrapper needn't redraw the report.
export function trialsAdvisorView(input) {
  const hero = input?.hero;
  const info = input?.info;
  const rules = info?.weekly ?? info?.journey?.weekly;
  const weekly = hero?.weekly;
  return {
    unlocked: weeklyUnlocked(weekly),
    trials: list(weekly?.trials),
    cleared: list(weekly?.cleared),
    signs: list(rules?.signs),
    chest: knownPill(rules?.chest),
    companions: list(hero?.companions),
    companionMax: companionLimit(
      info?.companion_max ?? info?.journey?.companion_max,
    ),
    traveling: Boolean(hero?.travel),
    meditating: Boolean(hero?.meditation),
  };
}

// Keep the picker and the report on the same roster. A missing bonus falls
// back to companionBonus (hero.go) via companionBonusSummary in text.js.
export function trialCompanions(companions) {
  const roster = [];
  const seen = new Set();
  for (const d of list(companions)) {
    if (
      !positive(d?.id) ||
      seen.has(d.id) ||
      typeof d.ready !== 'boolean' ||
      (d.realm != null &&
        (!Number.isSafeInteger(d.realm) ||
          d.realm < 0 ||
          d.realm > MAX_REALM)) ||
      (d.layer != null && (!positive(d.layer) || d.layer > MAX_LAYER))
    ) {
      continue;
    }
    seen.add(d.id);
    // Keep the original order for normal rosters. If a broken save exceeds
    // the sect cap, retain the strongest ready choices even at the very end.
    let slot = roster.length;
    if (slot === MAX_ROSTER) {
      if (!d.ready) continue;
      slot = roster.findIndex((member) => !member.ready);
      if (slot === -1) {
        slot = 0;
        for (let i = 1; i < MAX_ROSTER; i++) {
          if (companionPriority(roster[i], roster[slot]) > 0) slot = i;
        }
        if (companionPriority(d, roster[slot]) >= 0) continue;
      }
    }
    roster[slot] = {
      id: d.id,
      ready: d.ready,
      realm: d.realm ?? null,
      layer: d.layer ?? null,
      name:
        Array.isArray(d.name) &&
        d.name.length === 3 &&
        d.name.every(Number.isSafeInteger)
          ? d.name
          : null,
      element:
        Number.isInteger(d.element) && d.element >= 0 && d.element < 5
          ? d.element
          : null,
      outpost: positive(d.outpost) ? d.outpost : 0,
      damage_pct:
        positive(d.damage_pct) && d.damage_pct <= 3 + MAX_REALM
          ? d.damage_pct
          : null,
      hp: positive(d.hp) && d.hp <= 5 + 2 * MAX_REALM ? d.hp : null,
    };
  }
  return roster;
}

// newWeekly clamps both percentages after applying the sign.
const trialScale = (n) =>
  Number.isSafeInteger(n) && n >= 50 && n <= 2000 ? n : null;

// WeeklyTrial already includes the node scale, sign and any extra group.
// Never apply a sign twice or regenerate a saved week's reward.
export function trialCardData(trial, signs, index) {
  if (!trial || typeof trial !== 'object' || Array.isArray(trial)) return null;
  const key = typeof trial.sign === 'string' ? trial.sign : '';
  const kind = trial.kind ?? (key ? KINDS[index] : null);
  if (!KINDS.includes(kind)) return null;
  const rule = key && list(signs).find((s) => s?.key === key);
  const defaults = Object.hasOwn(SIGNS, key) ? SIGNS[key] : null;
  const sign = {
    key: defaults ? key : 'unknown',
    bare: rule?.bare === true || defaults?.bare === true,
    extra: rule?.extra === true || defaults?.extra === true,
    hp: positive(rule?.hp) ? rule.hp : (defaults?.hp ?? null),
    dmg: positive(rule?.dmg) ? rule.dmg : (defaults?.dmg ?? null),
    strength: positive(rule?.strength)
      ? rule.strength
      : (defaults?.strength ?? null),
    block: positive(rule?.block) ? rule.block : (defaults?.block ?? null),
  };
  const reward = {};
  const pill = knownPill(trial.pill);
  let incompleteReward = !pill && (kind !== 'combat' || Boolean(trial.pill));
  const cost = trial.reward;
  for (const key of RESOURCES) {
    const amount = cost?.[key];
    if (positive(amount)) reward[key] = amount;
    else if (amount != null && amount !== 0) incompleteReward = true;
  }
  return {
    kind,
    sign,
    enemies: list(trial.enemies)
      .slice(0, MAX_ENEMY_GROUPS)
      .filter((id) => typeof id === 'string' && id.length > 0),
    hp: trialScale(trial.hp),
    dmg: trialScale(trial.dmg),
    reward,
    pill,
    incompleteReward: incompleteReward || !Object.keys(reward).length,
  };
}

// Local preparation priority, not a server difficulty or win probability.
// Compare final damage, then HP within a tier. Don't promote unknowns.
const RISK_ORDER = ['low', 'medium', 'high', 'unknown'];
function trialRisk({ kind, sign, hp, dmg }) {
  if (sign.key === 'unknown' || !hp || !dmg) return 'unknown';
  if (sign.bare || kind === 'boss') return 'high';
  if (kind === 'elite' || sign.extra || sign.dmg > 100) return 'medium';
  return 'low';
}

export function deriveTrialsAdvisor(input) {
  const view = input?.hero || input?.info ? trialsAdvisorView(input) : input;
  if (view?.unlocked !== true) return null;
  const trials = list(view.trials);
  const flags = list(view.cleared).slice(0, WEEKLY_TRIALS);
  const cleared = flags.filter((value) => value === true).length;
  const complete = cleared === WEEKLY_TRIALS;
  const resources = {};
  const pills = {};
  const stages = [];
  const chest = knownPill(view.chest);
  let partial = !chest;
  for (let index = 0; index < WEEKLY_TRIALS; index++) {
    const trial = trialCardData(trials[index], view.signs, index);
    if (!trial || typeof flags[index] !== 'boolean') {
      partial = true;
      continue;
    }
    const stage = {
      ...trial,
      number: index + 1,
      cleared: flags[index],
      risk: trialRisk(trial),
      // journeySetup spawns three foes per group in combat encounters.
      finalWave: trial.enemies.length * (trial.kind === 'combat' ? 3 : 1),
    };
    stages.push(stage);
    if (stage.cleared) continue;
    if (trial.incompleteReward) partial = true;
    if (trial.pill) pills[trial.pill] = (pills[trial.pill] || 0) + 1;
  }

  const pending = stages.filter((stage) => !stage.cleared);
  for (const key of RESOURCES) {
    const total = pending.reduce(
      (sum, stage) => sum + (stage.reward[key] ?? 0),
      0,
    );
    if (!Number.isSafeInteger(total)) partial = true;
    else if (total > 0) resources[key] = total;
  }
  pending.sort(
    (a, b) =>
      RISK_ORDER.indexOf(a.risk) - RISK_ORDER.indexOf(b.risk) ||
      (a.dmg ?? Number.MAX_SAFE_INTEGER) - (b.dmg ?? Number.MAX_SAFE_INTEGER) ||
      (a.hp ?? Number.MAX_SAFE_INTEGER) - (b.hp ?? Number.MAX_SAFE_INTEGER) ||
      a.number - b.number,
  );
  const limit = companionLimit(view.companionMax);
  let team = null;
  if (limit && pending.some((stage) => !stage.sign.bare)) {
    const roster = trialCompanions(view.companions);
    const ids = bestCompanions(roster, limit);
    team = {
      members: ids.map((id) => roster.find((d) => d.id === id)),
      ...companionBonusSummary(ids, roster),
    };
  }
  return {
    cleared,
    complete,
    partial,
    traveling: view.traveling === true,
    meditating: view.meditating === true,
    resources,
    pills,
    // clearTrial opens the chest automatically with the last first clear.
    chest,
    stages,
    pending: pending.map((stage) => ({
      ...stage,
      team: stage.sign.bare ? null : team,
    })),
  };
}
