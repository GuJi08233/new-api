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
