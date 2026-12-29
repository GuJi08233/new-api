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

import { getChapterText } from '../journey/text';
import { MAX_REFINE, readTalismanCollection } from './talisman_codex';

export { readTalismanCollection };

// The codex includes starting relics as well as every unique first-clear
// reward. Refinement ranks are per owned relic, never an inferred rarity.
export function deriveTalismanCodexAdvisor(input, shared) {
  const collection = readTalismanCollection(input, shared);
  const { relics, rewards, levels, quotes, nodes, read } = collection;
  if (!relics || !rewards) return null;

  const owned = new Set(relics);
  const missing = new Set();
  const chapterCount = getChapterText((key) => key).length;
  const gaps = new Map();
  let priority = null;
  for (const reward of rewards) {
    const { relic: id, id: source } = reward;
    if (owned.has(id)) continue;
    missing.add(id);
    const raw = reward.chapter;
    const chapter =
      Number.isSafeInteger(raw) && raw >= 0 && raw < chapterCount ? raw : null;
    if (chapter !== null) {
      if (!gaps.has(chapter)) gaps.set(chapter, new Set());
      gaps.get(chapter).add(id);
    }
    // Consider every source in journey order, even if a later chapter
    // listed the same relic first. Consumed rewards still count as gaps.
    const record = read(nodes, source);
    if (record !== undefined && read(record, 'clears') !== 0) continue;
    if (
      !priority ||
      (chapter !== null &&
        (priority.chapter === null || chapter < priority.chapter))
    ) {
      priority = { id, source, chapter, firstClear: true };
    }
  }
  const total = owned.size + missing.size;
  if (!total) return null;
  const chapter = priority?.chapter ?? null;
  const milestone =
    chapter === null ? null : { chapter, remaining: gaps.get(chapter).size };

  const worn = new Set(collection.worn);
  const ranks = new Map();
  let study = null;
  for (const id of owned) {
    const saved = levels[id];
    const level = saved === undefined ? 0 : saved;
    const rank =
      Number.isSafeInteger(level) && level >= 0 && level <= MAX_REFINE
        ? level
        : null;
    ranks.set(rank, (ranks.get(rank) ?? 0) + 1);
    if (rank === null || rank >= quotes.length) continue;
    const next = quotes[rank].level;
    const active = worn.has(id);
    if (
      !study ||
      (active && !study.active) ||
      (active === study.active && rank < study.rank)
    )
      study = { id, rank, next, active };
  }
  return {
    total,
    collected: owned.size,
    missing: missing.size,
    milestone,
    priority,
    study,
    ranks: [...ranks]
      .map(([rank, count]) => ({ rank, count }))
      .sort(
        (a, b) =>
          (a.rank ?? Number.MAX_SAFE_INTEGER) -
          (b.rank ?? Number.MAX_SAFE_INTEGER),
      ),
  };
}
