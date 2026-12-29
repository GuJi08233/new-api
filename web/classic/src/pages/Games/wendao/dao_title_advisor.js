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

import { getCodexTitleNames } from './journey/text';

// pkg/wendao/dao_titles.go · DaoTitleViews, in the order shown on the stele.
export const DAO_TITLE_TARGETS = Object.freeze({
  dao_initiate: 1,
  dao_smith: 1,
  dao_alchemist: 10,
  dao_tamer: 6,
  dao_starwalker: 5,
  dao_pillar: 1,
  dao_roamer: 9,
  dao_evergreen: 30,
});
const ids = Object.keys(DAO_TITLE_TARGETS);

function own(source, key, array = false) {
  try {
    if (
      source &&
      typeof source === 'object' &&
      Array.isArray(source) === array &&
      Object.hasOwn(source, key)
    ) {
      // Only an absent field may select another input shape.
      return source[key] ?? null;
    }
  } catch {
    // A failed getter must not select a different snapshot as a fallback.
    return null;
  }
}

// Both the equip controls and the report use the same verified rows. Allow
// duplicate deliveries but bound the work even for a huge sparse array.
export function readDaoTitles(titles) {
  const length = own(titles, 'length', true);
  if (!Number.isSafeInteger(length) || length < 0 || length > ids.length * 2)
    return [];
  const seen = new Set();
  const byId = new Map();
  for (let i = 0; i < length; i++) {
    const row = own(titles, i, true);
    if (!row || typeof row !== 'object' || seen.has(row)) continue;
    seen.add(row);
    const id = own(row, 'id');
    if (typeof id !== 'string' || !Object.hasOwn(DAO_TITLE_TARGETS, id))
      continue;
    const target = own(row, 'target');
    const progress = own(row, 'progress');
    const unlocked = own(row, 'unlocked');
    if (
      target !== DAO_TITLE_TARGETS[id] ||
      !Number.isSafeInteger(progress) ||
      progress < 0 ||
      progress > target ||
      unlocked !== (progress === target) ||
      (id === 'dao_initiate' && !unlocked)
    )
      continue;

    // Conflicting valid copies make this ID ambiguous in either order.
    if (!byId.has(id)) byId.set(id, { id, progress, target, unlocked });
    else if (byId.get(id)?.progress !== progress) byId.set(id, null);
  }
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// The Codex wardrobe and the stele share one slot. A legacy Codex title
// remains valid even on older snapshots that have no stele rows.
export function readDaoTitleSlot(snapshot) {
  const hero = own(snapshot, 'hero');
  const source = hero === undefined ? snapshot : hero;
  const titles = own(source, 'dao_titles');
  const flat = hero === undefined && titles === undefined;
  const seals = readDaoTitles(flat ? own(source, 'titles') : titles);
  const active = own(source, flat ? 'activeTitle' : 'title');
  const worn =
    seals.find(({ id, unlocked }) => unlocked && id === active)?.id ?? null;
  const codexTitle =
    typeof active === 'string' &&
    active !== '' &&
    !Object.hasOwn(DAO_TITLE_TARGETS, active) &&
    Object.hasOwn(
      getCodexTitleNames((key) => key),
      active,
    )
      ? active
      : null;
  return { hero, seals, worn, codexTitle };
}

export function deriveDaoTitleAdvisor(snapshot) {
  const { seals, worn, codexTitle } = readDaoTitleSlot(snapshot);
  if (!seals.length) return null;
  const available = seals.filter((seal) => seal.unlocked);
  const priority = seals
    .filter((seal) => !seal.unlocked)
    .map(({ id, progress, target }) => ({
      id,
      progress,
      target,
      remaining: target - progress,
    }))
    .sort(
      (a, b) =>
        a.remaining - b.remaining ||
        b.progress * a.target - a.progress * b.target,
    );

  return {
    total: seals.length,
    unlocked: available.length,
    locked: priority.length,
    partial: seals.length < ids.length,
    worn,
    codexTitle,
    suggested: worn || codexTitle ? null : (available[0]?.id ?? null),
    priority,
  };
}
