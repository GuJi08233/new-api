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
import { REGION_IDS } from '../duel/text';
import { bestCompanions, companionBonusSummary } from './text';

export const STEP_REWARDS = ['exp', ...RESOURCES];
// pkg/wendao/steps.go keeps this route at MaxSteps. A longer client snapshot
// is malformed, and rejecting it before walking the array keeps this view's
// work bounded even when a bad response contains a very large list.
export const MAX_STEPS = 50;
const MAX_COMPANIONS = 1000;
const MAX_COMPANION_REALM = 6;
const MAX_COMPANION_LAYER = 9;
const MAX_COMPANION_DAMAGE = 9;
const MAX_COMPANION_HP = 17;
const MAX_COMPANION_SLOTS = 2;
const valid = (n, min = 0) => Number.isSafeInteger(n) && n >= min;

// Keep the original array references. A new hero clock or travel countdown
// doesn't change the route, the picker's ready flags or the climb restrictions.
export function stepsAdvisorView(input) {
  const hero = input?.hero;
  const rawInfo = input?.info;
  const info = rawInfo?.journey;
  const steps = info?.steps ?? rawInfo?.steps;
  const companionMax = info?.companion_max ?? rawInfo?.companion_max;
  return {
    steps,
    cleared: hero?.steps,
    stepsOpen: hero?.steps_open,
    companions: hero?.companions,
    companionMax:
      valid(companionMax, 1) && companionMax <= MAX_COMPANION_SLOTS
        ? companionMax
        : 0,
    traveling: Boolean(hero?.travel),
    meditating: Boolean(hero?.meditation),
  };
}

// Steps() is ordered and one-based. Never infer a climb or a summit from
// missing progress, a hole in the stairway, or an empty rules snapshot.
export function stepsProgress(view) {
  const { steps, cleared, stepsOpen } = view ?? {};
  if (stepsOpen !== true) return 'locked';
  if (
    !Array.isArray(steps) ||
    !steps.length ||
    steps.length > MAX_STEPS ||
    !valid(cleared) ||
    cleared > steps.length
  )
    return 'unavailable';
  for (const [index, row] of steps.entries()) {
    if (
      row?.step !== index + 1 ||
      !['combat', 'elite', 'boss'].includes(row.kind)
    )
      return 'unavailable';
  }
  // Older/compact responses can contain only a valid prefix. Treat the end
  // of that prefix as ready so StepsPanel keeps its list and detail view, but
  // never call it a 50/50 summit until the complete route is present.
  return cleared === steps.length && steps.length === MAX_STEPS
    ? 'summit'
    : 'ready';
}

export function stepDetails(row) {
  if (!row) return null;
  const reward = {};
  let partial =
    !valid(row.exp) ||
    !row.reward ||
    typeof row.reward !== 'object' ||
    Array.isArray(row.reward);
  // Cost fields use omitempty. Step.Exp is separate, and each nonempty
  // Step.Pill grants exactly one pill (hero.go:clearStep).
  for (const key of RESOURCES) {
    const value = row.reward?.[key];
    if (value !== undefined && !valid(value)) partial = true;
    reward[key] = valid(value) ? value : 0;
  }
  const pill = PILLS.includes(row.pill) ? row.pill : null;
  if (row.pill != null && row.pill !== '' && !pill) partial = true;
  return {
    step: row.step,
    kind: row.kind,
    enemies: Array.isArray(row.enemies)
      ? row.enemies.filter((id) => typeof id === 'string' && id.length > 0)
      : [],
    hp: valid(row.hp, 1) ? row.hp : null,
    dmg: valid(row.dmg, 1) ? row.dmg : null,
    exp: valid(row.exp) ? row.exp : 0,
    reward,
    pill,
    partial,
  };
}

// Normalize the same roster for TeamPicker and the report. Only the server's
// ready flag decides availability. Keep unavailable members in the picker.
export function stepCompanions(companions) {
  const roster = [];
  const seen = new Set();
  if (!Array.isArray(companions)) return roster;
  if (companions.length > MAX_COMPANIONS) return roster;
  for (const d of companions) {
    if (
      !valid(d?.id, 1) ||
      seen.has(d.id) ||
      typeof d.ready !== 'boolean' ||
      !valid(d.realm, 0) ||
      d.realm > MAX_COMPANION_REALM ||
      !valid(d.layer, 1) ||
      d.layer > MAX_COMPANION_LAYER
    )
      continue;
    seen.add(d.id);
    roster.push({
      id: d.id,
      ready: d.ready,
      realm: d.realm,
      layer: d.layer,
      name:
        Array.isArray(d.name) &&
        d.name.length === 3 &&
        d.name.every(Number.isSafeInteger)
          ? d.name
          : null,
      element: valid(d.element, 0) && d.element <= 4 ? d.element : null,
      outpost: valid(d.outpost) && REGION_IDS[d.outpost] ? d.outpost : null,
      damage_pct:
        valid(d.damage_pct, 1) && d.damage_pct <= MAX_COMPANION_DAMAGE
          ? d.damage_pct
          : null,
      hp: valid(d.hp, 1) && d.hp <= MAX_COMPANION_HP ? d.hp : null,
    });
  }
  return roster;
}

export function deriveStepsAdvisor(input) {
  const view =
    input?.hero || input?.info ? stepsAdvisorView(input) : (input ?? {});
  const status = stepsProgress(view);
  if (status === 'locked' || status === 'unavailable') return { status };
  const { steps, cleared, companions, companionMax, traveling, meditating } =
    view;
  const top = steps.length;
  if (status === 'summit') return { status, cleared, top };

  const route = [];
  const remaining = {
    exp: 0,
    stone: 0,
    herb: 0,
    ore: 0,
    rep: 0,
    pills: {},
    partial: false,
  };
  let toBoss = null;
  let eliteSeen = false;
  for (let i = cleared; i < top; i++) {
    const row = stepDetails(steps[i]);
    const elite = row.kind === 'elite' && !eliteSeen;
    const boss = row.kind === 'boss' && !toBoss;
    if (i === cleared || elite || boss) {
      route.push({ ...row, distance: row.step - cleared });
    }
    if (elite) eliteSeen = true;

    if (row.partial) remaining.partial = true;
    for (const key of STEP_REWARDS) {
      const amount = key === 'exp' ? row.exp : row.reward[key];
      const total = remaining[key] + amount;
      if (valid(total)) remaining[key] = total;
      else remaining.partial = true;
    }
    if (row.pill) {
      const pills = remaining.pills;
      pills[row.pill] = (pills[row.pill] ?? 0) + 1;
    }
    // Snapshot the inclusive prefix before continuing to the summit.
    if (boss)
      toBoss = { ...remaining, pills: { ...remaining.pills }, step: row.step };
  }

  const roster = stepCompanions(companions);
  const max =
    valid(companionMax, 1) && companionMax <= MAX_COMPANION_SLOTS
      ? companionMax
      : 0;
  const ids = bestCompanions(roster, max);
  const team = ids.map((id) => roster.find((d) => d.id === id)).filter(Boolean);
  const bonus = companionBonusSummary(ids, roster);
  return {
    status,
    cleared,
    top,
    traveling,
    meditating,
    route,
    toBoss,
    remaining,
    max,
    team,
    bonus: valid(bonus.damage) && valid(bonus.hp) ? bonus : null,
  };
}
