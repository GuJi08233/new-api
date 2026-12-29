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
  dailyClaimStatus,
  dailyField,
  dailySlots,
  readDailySheet,
} from './daily';
import { isGardenCrop } from './sect_garden_advisor';
import { isPathCount, isPathDay, isPathTimestamp } from './sect_path_advisor';
import { getEventText } from './text';

// Upper bounds from daily.go DailyTasks. Keep shorter, partial task sheets.
const limits = {
  harvest: 3,
  water: 2,
  craft: 2,
  claim: 2,
  event: 1,
  build: 1,
  journey: 2,
  abyss: 1,
  trade: 1,
  bounty: 1,
  travel: 1,
  sect: 1,
};
const HOUR = 3600; // daily.go DailyTravelSeconds
const events = getEventText((key) => key);

// Only already planted crops and dispatched teams have known deadlines.
// The last required completion leaves the window for collection and opening.
function dailyWindow(key, missing, view, at, reset, travelStarted) {
  let times;
  switch (key) {
    case 'harvest': {
      const plots = dailySlots(dailyField(view, 'plots'), 7);
      if (!plots) return null;
      times = [];
      for (const plot of plots) {
        const crop = dailyField(plot, 'crop', '');
        const ripe = dailyField(plot, 'ripe');
        const planted = dailyField(plot, 'planted', null);
        if (crop === '' && ripe === undefined && planted === null) continue;
        if (!isGardenCrop(crop) || !isPathTimestamp(ripe)) return null;
        if (
          planted !== null &&
          (!isPathTimestamp(planted) || planted > at || planted > ripe)
        )
          return null;
        times.push(ripe);
      }
      break;
    }
    case 'claim': {
      const missions = dailySlots(dailyField(view, 'missions'), 4);
      if (!missions) return null;
      const ids = new Set();
      times = [];
      for (const mission of missions) {
        const id = dailyField(mission, 'id');
        if (!isPathCount(id) || !id || ids.has(id)) return null;
        const start = dailyField(mission, 'start', null);
        const end = dailyField(mission, 'end');
        if (!isPathTimestamp(end)) return null;
        if (
          start !== null &&
          (!isPathTimestamp(start) || start > at || start >= end)
        )
          return null;
        ids.add(id);
        times.push(end);
      }
      break;
    }
    case 'travel': {
      const start = travelStarted === null ? at : travelStarted;
      if (!isPathTimestamp(start) || start > at) return null;
      times = [start + HOUR];
      break;
    }
    case 'event': {
      const event = dailyField(view, 'event', null);
      if (event !== null) {
        const key = dailyField(event, 'key');
        const arrived = dailyField(event, 'at', null);
        const choices = dailySlots(dailyField(event, 'choices'), 2);
        if (
          typeof key !== 'string' ||
          !Object.hasOwn(events, key) ||
          (arrived !== null && (!isPathTimestamp(arrived) || arrived > at)) ||
          choices?.length !== 2 ||
          !choices.every((choice) => typeof choice === 'boolean') ||
          !choices.includes(true)
        )
          return null;
        times = [at];
        break;
      }
      const active = dailyField(view, 'hasEvent', false);
      if (typeof active !== 'boolean') return null;
      times = [active ? at : dailyField(view, 'nextEventAt')];
      break;
    }
    default:
      // No server timer for other tasks. Never promise they can be finished.
      return undefined;
  }
  if (!times.every(isPathTimestamp)) return null;
  const due = times.filter((time) => time < reset).sort((a, b) => a - b);
  if (due.length < missing) return { short: missing - due.length };
  const ready = Math.max(at, due[missing - 1]);
  return { wait: ready - at, left: reset - ready };
}

export function deriveSectDailyGapAdvisor(
  view,
  openedAt = dailyField(view, 'openedAt', null),
) {
  const daily = readDailySheet(dailyField(view, 'daily'));
  const status = dailyClaimStatus(daily);
  if (
    !status ||
    !isPathDay(daily.day) ||
    typeof daily.chest !== 'boolean' ||
    !daily.tasks.every(
      (task) =>
        Object.hasOwn(limits, task.key) &&
        task.need <= limits[task.key] &&
        typeof task.claimed === 'boolean' &&
        (!daily.chest || task.claimed),
    )
  )
    return null;

  // ResetAt is server-local midnight, not UTC midnight or the browser's day.
  // Use the newer of the opening time and any subsequent server snapshot.
  const reset = daily.reset_at;
  const snapshotAt = dailyField(view, 'snapshotAt', null);
  if (
    !isPathTimestamp(reset) ||
    // A different server time zone can shift midnight, not a whole day.
    Math.abs(reset - (Date.parse(daily.day) / 1000 + 86400)) > 14 * HOUR ||
    (openedAt !== null && !isPathTimestamp(openedAt)) ||
    (snapshotAt !== null && !isPathTimestamp(snapshotAt))
  )
    return null;
  const at = Math.max(openedAt ?? 0, snapshotAt ?? 0);
  if (!at || at >= reset || reset - at > 25 * HOUR) return null;
  if (daily.chest) return { safe: true };

  const work = [];
  const claims = [];
  for (const task of daily.tasks) {
    if (task.claimed) continue;
    const missing = task.need - task.have;
    if (!missing) {
      claims.push({ key: task.key, need: task.need });
      continue;
    }
    const travelStarted =
      task.key === 'travel' ? dailyField(view, 'travelStarted') : undefined;
    work.push({
      key: task.key,
      missing,
      window: dailyWindow(task.key, missing, view, at, reset, travelStarted),
      newTrip: travelStarted === null,
    });
  }
  return {
    safe: false,
    streak: isPathCount(daily.streak) ? daily.streak : null,
    left: reset - at,
    work,
    claims,
    chestReady: status.chestReady,
    canSwap: work.length > 0 && daily.rerolls_left === 1,
  };
}
