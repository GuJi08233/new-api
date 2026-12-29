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

// pkg/wendao/agenda.go sends a destination only for the first unfinished goal.
// Later goals can already be done. Never infer progress from the step number.
const goals = [
  ['create_hero', 'journey', 'create'],
  ['first_battle', 'journey', 'map'],
  ['cave_awakening', 'cave', 'rooms'],
  ['craft_or_brew', 'cave', 'furnace', 'forge', 'rooms'],
  ['enter_sect', 'sect', 'overview'],
];

function own(source, key) {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// A missing track is normal after graduation. A broken getter must not look
// like graduation or send an untrusted destination to the navigation button.
export function agendaNewbieTrack(agenda) {
  try {
    if (agenda == null) return undefined;
    if (!record(agenda)) return null;
    if (Object.hasOwn(agenda, 'newbie_track'))
      return agenda.newbie_track ?? null;
    // Graduation omits the field entirely. Check the envelope without
    // evaluating any getters for the collapsed report.
    if ('newbie_track' in agenda || !Object.hasOwn(agenda, 'todos'))
      return null;
    return undefined;
  } catch {
    return null;
  }
}

// Only locally validated, frozen snapshots can be reused by the report.
// Remember source identities without retaining the original payload. A row
// shared between steps and todos must never get a second read as a reward.
const stepSources = new WeakMap();

export function readNewbieTrack(track) {
  if (stepSources.has(track)) return track;
  try {
    if (!record(track)) return null;
    const completed = own(track, 'completed');
    if (typeof completed !== 'boolean') return null;
    const rows = own(track, 'steps');
    // Only a standalone completion marker can skip full track validation.
    if (completed && rows === undefined) {
      const fields = [
        'steps',
        'step',
        'total',
        'done_count',
        'current_key',
        'target_part',
        'target_view',
      ];
      if (fields.some((key) => key in track)) return null;
      return { completed, steps: null };
    }
    const total = goals.length;
    if (!Array.isArray(rows) || own(rows, 'length') !== total) return null;

    const steps = [];
    const seen = new WeakSet([rows]);
    let doneCount = 0;
    let next = -1;
    for (let i = 0; i < total; i++) {
      const row = own(rows, i);
      if (!record(row) || seen.has(row)) return null;
      seen.add(row);
      const key = own(row, 'key');
      const done = own(row, 'done');
      if (key !== goals[i][0] || typeof done !== 'boolean') return null;
      steps.push(Object.freeze({ key, done }));
      if (done) doneCount++;
      else if (next === -1) next = i;
    }

    const step = own(track, 'step');
    const current_key = own(track, 'current_key');
    const target_part = own(track, 'target_part');
    const target_view = own(track, 'target_view');
    if (
      own(track, 'total') !== total ||
      own(track, 'done_count') !== doneCount ||
      completed !== (next === -1) ||
      step !== (completed ? total : next + 1)
    ) {
      return null;
    }
    const [key, part, ...views] = completed ? ['', '', ''] : goals[next];
    if (
      current_key !== key ||
      target_part !== part ||
      !views.includes(target_view)
    ) {
      return null;
    }

    let hint = 'hint';
    if (key === 'craft_or_brew') {
      if (target_view === 'rooms') hint = 'build';
      if (target_view === 'forge') hint = 'refine';
    }
    const snapshot = Object.freeze({
      completed,
      step,
      total,
      done_count: doneCount,
      current_key,
      target_part,
      target_view,
      steps: Object.freeze(steps),
      hint,
    });
    stepSources.set(snapshot, seen);
    return snapshot;
  } catch {
    return null;
  }
}

// NewbieStep has no reward flag. Only daily rewards (including the chest)
// and the stipend are explicit sect claims in Agenda.todos. Unknown is not 0.
function sectClaims(agenda, sources) {
  try {
    if (!record(agenda)) return null;
    const todos = own(agenda, 'todos');
    if (!Array.isArray(todos) || sources.has(todos)) return null;
    const length = own(todos, 'length');
    // The server emits one row per todo type, currently fewer than 32.
    if (!Number.isSafeInteger(length) || length < 0 || length > 32) return null;
    const seen = new Set();
    let daily = 0;
    let stipend = 0;
    for (let i = 0; i < length; i++) {
      const row = own(todos, i);
      if (!record(row) || sources.has(row) || seen.has(row)) return null;
      seen.add(row);
      const key = own(row, 'key');
      if (typeof key !== 'string' || !key) return null;
      if (key !== 'daily' && key !== 'stipend') continue;
      if (own(row, 'part') !== 'sect') return null;
      const n = own(row, 'n');
      if (key === 'daily') {
        if (daily || !Number.isInteger(n) || n < 1 || n > 3) return null;
        daily = n;
      } else {
        if (stipend || n !== 1) return null;
        stipend = n;
      }
    }
    return { daily, stipend, count: daily + stipend };
  } catch {
    return null;
  }
}

export function deriveNewbieTrackAdvisor(track, agenda) {
  const snapshot = readNewbieTrack(track);
  if (!snapshot?.steps) return { state: 'incomplete' };
  const { steps, current_key, hint, completed, done_count } = snapshot;
  // A gap before a completed milestone or a missing workshop is actionable.
  // The rest of the future milestones are simply pending.
  const lastDone = steps.map((step) => step.done).lastIndexOf(true);
  let blocked = 0;
  const milestones = steps.map(({ key, done }, index) => {
    const current = key === current_key;
    const blocker =
      !done && (index < lastDone || (current && hint === 'build'));
    if (blocker) blocked++;
    return { key, done, current, blocker };
  });
  return {
    state: completed ? 'complete' : 'active',
    done: done_count,
    claims: sectClaims(agenda, stepSources.get(snapshot)),
    blocked,
    milestones,
    next: completed ? null : { key: current_key, hint },
  };
}
