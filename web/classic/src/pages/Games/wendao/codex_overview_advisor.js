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

import { PILLS, RARES, RESOURCES } from '../sect/text';
import { CODEX_TARGETS } from './journey/codex_targets';

// AchieveView currently has 50 milestones. Bound the scan before reading slots.
const MAX_SNAPSHOT_ROWS = 4096;
const categories = Object.keys(CODEX_TARGETS);
const milestoneCount = Object.values(CODEX_TARGETS).reduce(
  (sum, targets) => sum + Object.keys(targets).length,
  0,
);
const isCodexId = (id) =>
  typeof id === 'string' &&
  /^[a-z][a-z0-9_]*$/.test(id) &&
  id !== 'constructor' &&
  id !== 'prototype';
const isCount = (n) => Number.isSafeInteger(n) && n >= 0;

// Missing fields can occur on older snapshots. A failed read is invalid.
function codexField(source, key, array = false) {
  try {
    if (!source || typeof source !== 'object') return null;
    if (Array.isArray(source) !== array) return null;
    return Object.hasOwn(source, key) ? source[key] : undefined;
  } catch {
    return null;
  }
}

// Keep the host's counters separate from the advisor's verified item counts.
export function readCodexOverview(hero, includeTitle = true) {
  const activeTitle = includeTitle ? codexField(hero, 'title') : '';
  const achieves = codexField(hero, 'achieves');
  const total = codexField(achieves, 'total');
  const validTotal = isCount(total) && total > 0 && total <= milestoneCount;
  const titles = codexField(achieves, 'titles');
  const length = codexField(titles, 'length', true);
  const unlockedTitles = new Set();
  if (isCount(length) && length <= milestoneCount) {
    for (let i = 0; i < length; i++) {
      const id = codexField(titles, i, true);
      if (isCodexId(id)) unlockedTitles.add(id);
    }
  }
  const count = (key) => {
    const n = codexField(achieves, key);
    return isCount(n) && n <= (validTotal ? total : milestoneCount) ? n : 0;
  };
  return {
    activeTitle: isCodexId(activeTitle) ? activeTitle : '',
    source: codexField(achieves, 'items'),
    total: validTotal || total === undefined ? total : null,
    doneCount: count('done'),
    claimedCount: count('claimed'),
    unclaimedCount: count('unclaimed'),
    unlockedTitles: [...unlockedTitles],
  };
}

// Only read known reward keys. Enumerating a snapshot can invoke unrelated
// getters or proxy traps, and rendering directly would read counts repeatedly.
function rewardCounts(source, keys) {
  const counts = Object.create(null);
  if (!source) return counts;
  for (const key of keys) {
    const amount = codexField(source, key);
    if (isCount(amount) && amount > 0) counts[key] = amount;
  }
  return counts;
}

// The list and advisor share the same snapshot. Keep accessor reads out of
// sorting and rendering, including for repeated references and sparse arrays.
export function readCodexItems(source, withRewards = true, overview = null) {
  const length = codexField(source, 'length', true);
  if (!isCount(length) || length > MAX_SNAPSHOT_ROWS) return null;

  const seen = new WeakSet();
  const ids = new Set();
  const items = [];
  for (let i = 0; i < length; i++) {
    const row = codexField(source, i, true);
    // Never read the overview's numeric counters a second time as row flags.
    if (row === overview) continue;
    if (!row || typeof row !== 'object' || seen.has(row)) continue;
    seen.add(row);
    const id = codexField(row, 'id');
    const category = codexField(row, 'category');
    if (
      !isCodexId(id) ||
      ids.has(id) ||
      !categories.includes(category) ||
      !Object.hasOwn(CODEX_TARGETS[category], id)
    )
      continue;

    const done = codexField(row, 'done');
    const claimed = codexField(row, 'claimed');
    const claimedAt = codexField(row, 'claimed_at');
    const progress = codexField(row, 'progress');
    const target = codexField(row, 'target');
    const measured = progress !== undefined || target !== undefined;
    // AchieveView clamps progress to target, including claimed entries.
    // Older flag-only rows can be counted but cannot provide a distance.
    if (
      typeof done !== 'boolean' ||
      typeof claimed !== 'boolean' ||
      (claimed && !done) ||
      (claimedAt !== undefined &&
        (!isCount(claimedAt) || claimed !== claimedAt > 0)) ||
      (measured &&
        (!isCount(progress) ||
          target !== CODEX_TARGETS[category][id] ||
          progress > target ||
          done !== (progress === target)))
    )
      continue;
    ids.add(id);
    const item = { id, category, done, claimed, progress, target };
    if (!withRewards) {
      items.push(item);
      continue;
    }
    const title = codexField(row, 'title');
    const essence = codexField(row, 'essence');
    items.push({
      ...item,
      title: isCodexId(title) ? title : '',
      essence: isCount(essence) ? essence : 0,
      reward: rewardCounts(codexField(row, 'reward'), RESOURCES),
      pills: rewardCounts(codexField(row, 'pills'), PILLS),
      rare: rewardCounts(codexField(row, 'rare'), RARES),
    });
  }
  return { items, partial: items.length !== length };
}

// At equal distances, the higher target means a larger completed fraction.
// Retain the first entry in codex order on an exact tie.
function closer(candidate, current) {
  return (
    !current ||
    candidate.gap < current.gap ||
    (candidate.gap === current.gap && candidate.target > current.target)
  );
}

export function deriveCodexOverviewAdvisor(achieves, snapshot) {
  const input = snapshot === undefined ? achieves : snapshot;
  const checked = readCodexItems(codexField(input, 'items'), false);
  if (!checked?.items.length) return null;
  const expected = codexField(achieves, 'total');
  const partial =
    snapshot === undefined ? false : codexField(snapshot, 'partial');
  const groups = new Map();
  const total = checked.items.length;
  let collected = 0;
  let nearest = null;
  for (const item of checked.items) {
    const { id, category, done, progress, target } = item;
    if (!groups.has(category)) {
      groups.set(category, { category, total: 0, collected: 0, nearest: null });
    }
    const group = groups.get(category);
    group.total++;
    if (done) {
      group.collected++;
      collected++;
      continue;
    }
    if (target === undefined) continue;
    const candidate = {
      id,
      category,
      progress,
      target,
      gap: target - progress,
    };
    if (closer(candidate, group.nearest)) group.nearest = candidate;
    if (closer(candidate, nearest)) nearest = candidate;
  }
  const rows = [];
  for (const key of categories) {
    const group = groups.get(key);
    if (!group) continue;
    rows.push({
      ...group,
      missing: group.total - group.collected,
      percent: Math.round((100 * group.collected) / group.total),
    });
  }
  return {
    total,
    collected,
    missing: total - collected,
    percent: Math.round((100 * collected) / total),
    partial:
      checked.partial ||
      (partial !== undefined && partial !== false) ||
      (expected === undefined ? milestoneCount : expected) !== total,
    nearest,
    rows,
  };
}
