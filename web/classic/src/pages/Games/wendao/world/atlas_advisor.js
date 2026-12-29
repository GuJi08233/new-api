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

import { REGION_IDS } from '../duel/text';
import {
  BEIMING_BLADE_NODES,
  CHIXIA_FURNACE_NODES,
  QINGLAN_LAMP_NODES,
  WANYAO_BELL_NODES,
} from '../journey/text';
import {
  atlasAccess,
  atlasField,
  atlasPages,
  atlasSealReady,
  quantity,
  travelAtlasSummary,
  validRegion,
} from './travel_snapshot';

// The four regional stories in journey.go are independent of atlas discoveries.
// An absent record in Hero.Nodes means zero clears. An absent map is unknown.
const ENCOUNTERS = {
  qinglan: QINGLAN_LAMP_NODES,
  chixia: CHIXIA_FURNACE_NODES,
  beiming: BEIMING_BLADE_NODES,
  wanyao: WANYAO_BELL_NODES,
};

function encounterProgress(nodes, ids, clearsByRecord) {
  if (!ids || !nodes || typeof nodes !== 'object' || Array.isArray(nodes))
    return null;
  let done = 0;
  for (const id of ids) {
    const record = atlasField(nodes, id);
    if (record === undefined) continue;
    if (!clearsByRecord.has(record))
      clearsByRecord.set(record, quantity(atlasField(record, 'clears')));
    const clears = clearsByRecord.get(record);
    if (clears === null) return null;
    if (clears > 0) done++;
  }
  return { done, total: ids.length };
}

// Only the scroll supplies prevalidated pages and gates. Do not accept
// overrides for either from a standalone server view.
export function deriveAtlasAdvisor(view, snapshot, gates) {
  const { pages, inconsistent, found } =
    snapshot ?? atlasPages(travelAtlasSummary(atlasField(view, 'atlas')));
  const access = gates ?? atlasAccess(atlasField(view, 'available'));
  const activeRegion = atlasField(view, 'activeRegion');
  const nodes = atlasField(view, 'nodes');
  const unknownTrip =
    activeRegion != null &&
    (!validRegion(activeRegion) ||
      access[activeRegion] !== true ||
      !pages.has(activeRegion));
  const rows = [];
  const ready = [];
  const clearsByRecord = new Map();
  let next = null;
  let partial = inconsistent || unknownTrip || pages.size !== REGION_IDS.length;
  let active = null;
  let fewest = Infinity;
  let sealsKnown = true;
  let encountersKnown = true;
  let unknownGate = false;
  for (const [region, id] of REGION_IDS.entries()) {
    const page = pages.get(region);
    const reached = access[region] ?? null;
    const encounter = encounterProgress(nodes, ENCOUNTERS[id], clearsByRecord);
    if (reached === null) unknownGate = true;
    if (ENCOUNTERS[id] && !encounter) encountersKnown = false;
    if (!page?.sealKnown) sealsKnown = false;
    const claimable = atlasSealReady(page, access[region]);
    const missing = page ? page.total - page.found : null;
    const underway = !unknownTrip && region === activeRegion;
    // FinishTravel adds exactly one missing curio. Do not mark a slot found
    // before settlement or predict which of the missing items will be drawn.
    const trips =
      reached && missing > 0 && !unknownTrip
        ? missing - Number(underway)
        : null;
    const row = {
      id,
      region,
      reached,
      encounter,
      missing,
      trips,
      found: page?.found ?? null,
      total: page?.total ?? null,
      claimed: page?.claimed === true,
      claimable,
      clues:
        page?.curios
          ?.filter((item) => !item.found)
          .map((item) => 'wendao.atlas.' + item.id + '.source') ?? [],
      reward:
        claimable && page.exp !== null && page.stone !== null
          ? { exp: page.exp, stone: page.stone }
          : null,
    };
    rows.push(row);
    if (row.claimable) ready.push(row);
    if (underway && missing > 0) active = row;
    if (trips > 0) fewest = Math.min(fewest, trips);
    // A missing page must not promote a later chapter over this locked one.
    if (
      !next &&
      !unknownGate &&
      region > 0 &&
      reached === false &&
      missing !== 0
    )
      next = row;
    // A complete, unsealed page still needs an explicit server claim flag.
    if (
      (row.claimable && !row.reward) ||
      (missing > 0 && !page.curios) ||
      (missing === 0 &&
        !row.claimed &&
        reached !== null &&
        page.claimable !== reached)
    )
      partial = true;
  }
  const full = !inconsistent && pages.size === REGION_IDS.length;
  return {
    rows,
    ready,
    active,
    next: next?.missing > 0 ? next : null,
    found,
    reached: unknownGate ? null : access.filter(Boolean).length,
    sealed:
      full && sealsKnown ? rows.filter((row) => row.claimed).length : null,
    encounters: encountersKnown
      ? rows.filter(
          ({ encounter }) => encounter && encounter.done === encounter.total,
        ).length
      : null,
    encounterTotal: Object.keys(ENCOUNTERS).length,
    priority: rows.filter((row) => row.trips === fewest),
    complete: full && rows.every((row) => row.missing === 0),
    partial: partial || unknownGate || !sealsKnown || !encountersKnown,
  };
}
