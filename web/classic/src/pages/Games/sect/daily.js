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

// Missing optional Go fields can have a default. An unreadable field cannot.
export function dailyField(source, key, missing) {
  try {
    if (!source || typeof source !== 'object' || Array.isArray(source))
      return undefined;
    return Object.hasOwn(source, key) ? source[key] : missing;
  } catch {
    return undefined;
  }
}

// Only visit the bounded own slots delivered by the server. Never iterate
// through snapshot methods or count the same record twice.
export function dailySlots(list, limit) {
  try {
    if (!Array.isArray(list)) return null;
    const length = list.length;
    if (!Number.isSafeInteger(length) || length < 0 || length > limit)
      return null;
    const slots = [];
    for (let i = 0; i < length; i++) {
      if (!Object.hasOwn(list, i)) return null;
      const item = list[i];
      if (typeof item === 'object' && slots.includes(item)) return null;
      slots.push(item);
    }
    return slots;
  } catch {
    return null;
  }
}

// The controls and both advisors must agree even for accessor-backed data.
export function readDailySheet(daily) {
  if (!daily) return null;
  const tasks = dailySlots(dailyField(daily, 'tasks'), 3);
  return {
    day: dailyField(daily, 'day'),
    reset_at: dailyField(daily, 'reset_at'),
    chest: dailyField(daily, 'chest'),
    streak: dailyField(daily, 'streak'),
    rerolls_left: dailyField(daily, 'rerolls_left'),
    tasks: tasks?.map((task) => ({
      key: dailyField(task, 'key'),
      need: dailyField(task, 'need'),
      have: dailyField(task, 'have'),
      claimed: dailyField(task, 'claimed'),
    })),
  };
}

// pkg/wendao/daily.go. Keep the original indexes for individual claims and
// rerolls. A missing slot must never count towards opening the chest.
export function dailyClaimStatus(daily) {
  const tasks = daily?.tasks;
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > 3) return null;
  const seen = new Set();
  let claimed = 0;
  let claimableCount = 0;
  for (const task of tasks) {
    if (
      typeof task?.key !== 'string' ||
      seen.has(task.key) ||
      !Number.isSafeInteger(task.need) ||
      task.need <= 0 ||
      !Number.isSafeInteger(task.have) ||
      task.have < 0 ||
      task.have > task.need ||
      (task.claimed !== undefined && typeof task.claimed !== 'boolean') ||
      (task.claimed && task.have !== task.need)
    )
      return null;
    seen.add(task.key);
    if (task.claimed) claimed++;
    else if (task.have === task.need) claimableCount++;
  }
  return {
    claimableCount,
    chestReady: !daily.chest && claimed === tasks.length,
  };
}
