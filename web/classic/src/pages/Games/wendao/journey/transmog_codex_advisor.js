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
  readAffixCodex,
  readGearField,
  readTransmogProgress,
} from './transmog_advisor';

// Fixed catalogue order breaks ties independently of the snapshot's row order.
// The initial sword has no unlock requirement.
const sources = [
  ['affixes', ['violet_thunder', 'abyss_mist']],
  ['qualities', ['jade_bamboo', 'star_river']],
  ['gear', ['crimson_flame']],
];
const total = 1 + sources.reduce((sum, [, ids]) => sum + ids.length, 0);

function codexGap(kind, items) {
  return Object.freeze({ kind, items: Object.freeze(items) });
}

export function deriveTransmogCodexAdvisor(snapshot) {
  const skinSources = new Set();
  const skins = readTransmogProgress(
    readGearField(snapshot, 'view'),
    skinSources,
  );
  if (!skins.length) return null;

  const pending = Object.create(null);
  let owned = 0;
  for (const { id, unlocked, progress, target } of skins) {
    if (unlocked) owned++;
    else
      pending[id] = Object.freeze({
        id,
        progress,
        target,
        ready: progress === target,
      });
  }

  const codex = readAffixCodex(readGearField(snapshot, 'codex'), skinSources);
  const gaps = { affixes: [], qualities: [], gear: [] };
  let collection = null;
  if (codex) {
    // Rare families count once in the codex, even though they advance two goals.
    const ordinary = [];
    const rare = [];
    for (const { stat, count, rare: isRare } of codex.families) {
      if (count) continue;
      if (isRare) rare.push(stat);
      else ordinary.push(stat);
    }
    const qualities = [];
    codex.qualities.forEach((amount, index) => {
      if (!amount) qualities.push(index);
    });
    if (ordinary.length) gaps.affixes.push(codexGap('ordinary', ordinary));
    if (rare.length) gaps.affixes.push(codexGap('rare', rare));
    if (qualities.length) gaps.qualities.push(codexGap('quality', qualities));
    collection = Object.freeze({
      found: codex.family_count + codex.quality_count,
      total: codex.families.length + codex.qualities.length,
    });
  }

  const groups = [];
  let first = null;
  let priority = -1;
  for (const [source, ids] of sources) {
    const goals = ids.map((id) => pending[id]).filter(Boolean);
    if (!goals.length && !gaps[source].length) continue;

    // Only link unfinished goals when the inventory agrees with both counters.
    // An immortal achievement can count even after the gear leaves the bag.
    let shared = false;
    if (codex && goals.length === 2 && goals.every((goal) => !goal.ready)) {
      shared =
        source === 'affixes'
          ? pending.violet_thunder.progress === codex.family_count &&
            pending.abyss_mist.progress === codex.rare_count
          : pending.jade_bamboo.progress === codex.quality_count &&
            codex.qualities[4] === 0;
    }
    groups.push(
      Object.freeze({
        source,
        goals: Object.freeze(goals),
        gaps: Object.freeze(gaps[source]),
        shared,
      }),
    );
    for (const goal of goals) {
      const rank = goal.ready ? 2 : shared ? 1 : 0;
      if (
        !first ||
        rank > priority ||
        (rank === priority &&
          goal.progress * first.target > first.progress * goal.target)
      ) {
        priority = rank;
        first = goal;
      }
    }
  }
  return Object.freeze({
    owned,
    total,
    incomplete: skins.length < total,
    collection,
    groups: Object.freeze(groups),
    first,
  });
}
