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

// pkg/wendao/chronicle.go: each story can be engraved once, in either branch.
export const STORY_CHOICES = {
  herbal_codex: ['restore', 'visit_outpost'],
  ancient_sword: ['temper_blade', 'return_tomb'],
  spirit_orphan: ['shelter', 'guide_wild'],
};

// Only sect.go logKinds survive Sect.record. A single action can append
// several entries with exactly the same second, including the same kind.
const GROUPS = {
  construction: [
    'path_found',
    'built',
    'outpost_build',
    'outpost_upgrade',
    'grand_array',
    'grand_array_stance',
  ],
  roster: [
    'joined',
    'left',
    'lineage_recruit',
    'officer_appoint',
    'officer_vacate',
    'outpost_station',
    'outpost_recall',
  ],
  training: [
    'bottleneck',
    'realm',
    'break_fail',
    'talent',
    'manual_author',
    'manual_upgrade',
    'charm',
  ],
  journeys: [
    'mission',
    'expedition',
    'hero_beast_patrol_claim',
    'patrol_bounty',
  ],
  contests: ['tournament', 'arena'],
  trade: ['sold', 'bought'],
  stories: ['event', 'chronicle'],
};
const GROUP_BY_KIND = new Map(
  Object.entries(GROUPS).flatMap(([group, kinds]) =>
    kinds.map((kind) => [kind, group]),
  ),
);

const MAX_LOG = 30; // pkg/wendao/content.go
const DAY = 86400;
const MAX_TIME = 253402300799; // 9999-12-31 23:59:59 UTC
const VIEW = Symbol('chronicleView');

// A broken optional field must not discard the rest of the snapshot.
function read(source, key, onError) {
  try {
    return source != null && Object.hasOwn(source, key)
      ? source[key]
      : undefined;
  } catch {
    return onError;
  }
}

function rows(source) {
  if (!Array.isArray(source)) return null;
  const length = read(source, 'length');
  if (!Number.isSafeInteger(length) || length < 0) return null;
  const result = new Set();
  for (let i = Math.max(0, length - MAX_LOG); i < length; i++) {
    const entry = read(source, i);
    if (entry && typeof entry === 'object' && !Array.isArray(entry))
      result.add(entry);
  }
  return result;
}

// Unix seconds only. Reject millisecond timestamps even without a snapshot clock.
function timestamp(value, ceiling) {
  return Number.isSafeInteger(value) &&
    value > 0 &&
    value <= (ceiling ?? MAX_TIME)
    ? value
    : null;
}

function nameOf(value) {
  if (!Array.isArray(value) || read(value, 'length') !== 3) return null;
  const name = [read(value, 0), read(value, 1), read(value, 2)];
  return name.every(
    (n, i) => Number.isSafeInteger(n) && n >= (i === 2 ? -1 : 0),
  )
    ? name
    : null;
}

// Shared with the existing stele and event list. Copy just the fields they
// display so the parent can safely render them on successive clock ticks.
export function chronicleView(sect) {
  // Overview already sanitized these rows for the two always-visible lists.
  // Reuse them on expansion and UTC rollover without walking the source again.
  if (read(sect, VIEW) === true) return sect;
  const now = timestamp(read(sect, 'now'));
  const entries = rows(read(sect, 'chronicles'));
  const chronicles = entries && [];
  for (const entry of entries ?? []) {
    const key = read(entry, 'key');
    // Sect.hasChronicle only needs the key. A compact entry can omit
    // the choice but cannot establish a route, summary or permanent bonus.
    const choice = read(entry, 'choice');
    if (
      typeof key !== 'string' ||
      !Object.hasOwn(STORY_CHOICES, key) ||
      (choice !== undefined && !STORY_CHOICES[key].includes(choice)) ||
      chronicles.some((story) => story.key === key)
    )
      continue;
    chronicles.push({
      key,
      choice,
      at: timestamp(read(entry, 'at'), now),
      name: nameOf(read(entry, 'name')),
      used_road:
        choice === 'visit_outpost' && read(entry, 'used_road') === true,
    });
  }
  const pending = read(sect, 'pending_story');
  const key = read(pending, 'key');
  const pending_story =
    typeof key === 'string' &&
    Object.hasOwn(STORY_CHOICES, key) &&
    !chronicles?.some((story) => story.key === key)
      ? { key, name: nameOf(read(pending, 'name')) }
      : null;

  const bonus = read(sect, 'chronicle_bonus');
  const chronicle_bonus = {};
  for (const [field, choice] of [
    ['alchemy_score', 'restore'],
    ['combat_pct', 'temper_blade'],
    ['garden_yield', 'shelter'],
  ]) {
    // The three permanent bonuses are each exactly five. Never synthesize
    // a grant from a choice, or show a bonus for the opposite branch.
    if (
      read(bonus, field) === 5 &&
      chronicles?.some((entry) => entry.choice === choice)
    )
      chronicle_bonus[field] = 5;
  }

  const events = rows(read(sect, 'log'));
  const log = events && [];
  for (const event of events ?? []) {
    const k = read(event, 'k');
    if (!GROUP_BY_KIND.has(k)) continue;
    const at = timestamp(read(event, 'at'), now);
    const s = read(event, 's', null);
    const n = read(event, 'n', null);
    const v = read(event, 'v', null);
    const win = read(event, 'win');
    // Zero is omitted by Ev's JSON tags. Corrupt outcomes are not losses.
    if (
      (n !== undefined && (!Number.isSafeInteger(n) || n < 0)) ||
      (v !== undefined && (!Number.isSafeInteger(v) || v < 0)) ||
      (s !== undefined && (typeof s !== 'string' || s in Object.prototype)) ||
      (win !== undefined && typeof win !== 'boolean') ||
      ((k === 'mission' || k === 'expedition') && n > 2) ||
      ((k === 'arena' || k === 'event') && n > 1) ||
      (k === 'tournament' && n > 5) ||
      (k === 'realm' && (n === 0 || n > 6))
    )
      continue;
    log.push({
      k,
      at,
      s,
      n: n || 0,
      v: v || 0,
      win,
      who: nameOf(read(event, 'who')),
    });
  }
  return {
    [VIEW]: true,
    now,
    chronicles,
    pending_story,
    chronicle_bonus,
    log,
    has_outpost: read(sect, 'has_outpost') === true,
  };
}

export function chronicleDay(seconds) {
  return timestamp(seconds) ? Math.floor(seconds / DAY) : null;
}

// The rolling log is not a lifetime ledger. In particular a chronicle event
// in the log is not proof of which branch was engraved on the stele.
export function deriveChronicleAdvisor(sect, utcDay) {
  const { now, chronicles, pending_story, log } = chronicleView(sect);
  const day =
    Number.isSafeInteger(utcDay) &&
    utcDay >= 0 &&
    utcDay <= Math.floor(MAX_TIME / DAY)
      ? utcDay
      : chronicleDay(now);
  const counts = {};
  const days = new Set();
  let today = 0;
  let yesterday = 0;
  let recent = 0;
  let dated = 0;
  let latest = null;
  const milestones = {};
  for (const { k, n, at } of log ?? []) {
    const group = GROUP_BY_KIND.get(k);
    counts[group] = (counts[group] ?? 0) + 1;
    if (!at) continue;
    const eventDay = chronicleDay(at);
    if (day != null && eventDay > day) continue;
    dated++;
    if (!latest || at >= latest.at) latest = { at, group };
    if (day != null && day - eventDay < 7) {
      recent++;
      days.add(eventDay);
      if (eventDay === day) today++;
      if (eventDay === day - 1) yesterday++;
    }
    if (
      k === 'path_found' ||
      (k === 'realm' && n > 0) ||
      (k === 'mission' && n > 0) ||
      (k === 'arena' && n === 1) ||
      (k === 'tournament' && n === 5)
    ) {
      milestones[k] = Math.max(milestones[k] ?? 0, at);
    }
  }
  const total = log?.length ?? null;
  return {
    total,
    counts,
    latest,
    undated: total ? total - dated : 0,
    activity:
      day != null && dated
        ? {
            day,
            today,
            yesterday,
            delta: today - yesterday,
            recent,
            activeDays: days.size,
          }
        : null,
    milestones: Object.entries(milestones)
      .map(([kind, at]) => ({ kind, at }))
      .sort((a, b) => b.at - a.at),
    recorded: chronicles?.length ?? null,
    stories: Object.keys(STORY_CHOICES).map((key) => {
      const entry = chronicles?.find((story) => story.key === key);
      return {
        key,
        inscribed: Boolean(entry),
        choice: entry?.choice ?? null,
        pending: pending_story?.key === key,
      };
    }),
  };
}
