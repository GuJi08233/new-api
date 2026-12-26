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

// pkg/wendao/content.go OfflineCap.
export const TRAVEL_CAP_SECONDS = 12 * 60 * 60;

// pkg/wendao/travel_atlas.go travelAtlasRoutes, in duel.go Regions order.
const CURIOS = [
  ['pine', 'lamp', 'maple'],
  ['ember', 'sand', 'shard'],
  ['frost', 'scale', 'echo'],
  ['bell', 'leaf', 'silk'],
  ['wick', 'ink', 'ferry'],
  ['shell', 'lens', 'star'],
];
export const ATLAS_TOTAL = CURIOS.flat().length;

export const validRegion = (n) =>
  Number.isInteger(n) && n >= 0 && n < REGION_IDS.length;
export const quantity = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
export const cultivation = (n) =>
  Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER ? n : null;

// Go sends float64 cultivation, including fractional capacity-limited rewards.
// Preserve all significant digits of the JSON number on every travel surface.
export const travelNumberOptions = { maximumSignificantDigits: 17 };

export function travelMaterials(res) {
  return {
    stone: quantity(res?.stone),
    herb: quantity(res?.herb),
    ore: quantity(res?.ore),
  };
}

export function travelCap(active) {
  const seconds = quantity(active?.cap_seconds);
  return seconds && seconds <= TRAVEL_CAP_SECONDS
    ? seconds
    : TRAVEL_CAP_SECONDS;
}

function atlasPage(page, region) {
  const ids = CURIOS[region];
  let found = page.found;
  let curios = null;
  // Compact snapshots can give a count without identifying individual slots.
  if (page.curios != null) {
    if (!Array.isArray(page.curios) || page.curios.length !== ids.length)
      return null;
    curios = [];
    let count = 0;
    for (const id of ids) {
      const item = page.curios.find((c) => c?.id === id);
      if (typeof item?.found !== 'boolean') return null;
      if (item.found) count++;
      curios.push({ id, found: item.found });
    }
    if (found != null && found !== count) return null;
    found = count;
  }
  if (quantity(found) === null || found > ids.length) return null;
  const complete = found === ids.length;
  return {
    region,
    id: REGION_IDS[region],
    found,
    total: ids.length,
    curios,
    claimed: complete && page.claimed === true,
    claimable:
      complete && page.claimable === true && (page.claimed ?? false) === false,
    exp: cultivation(page.exp),
    stone: quantity(page.stone),
  };
}

export function travelAtlasSnapshot(regions, found, total) {
  const pages = new Map();
  const length = Array.isArray(regions) ? regions.length : 0;
  // Scan at most six pages, even if an older or malformed array is sparse.
  for (let i = 0; i < Math.min(length, REGION_IDS.length); i++) {
    const page = regions[i];
    const region = page?.region ?? REGION_IDS.indexOf(page?.id);
    if (!validRegion(region)) continue;
    if (page.id != null && page.id !== REGION_IDS[region]) continue;
    pages.set(region, pages.has(region) ? null : atlasPage(page, region));
  }
  let collected = 0;
  let missing = 0;
  for (const [region, page] of pages) {
    if (!page) {
      pages.delete(region);
      continue;
    }
    collected += page.found;
    missing += page.total - page.found;
  }
  // A partial view can only bound the total. A full view determines it exactly.
  const inconsistent =
    length > REGION_IDS.length ||
    (total != null && total !== ATLAS_TOTAL) ||
    (found != null &&
      (quantity(found) === null ||
        found < collected ||
        found > ATLAS_TOTAL - missing));
  return { pages, inconsistent };
}

export function travelDiscovery(before, after, region) {
  if (!validRegion(region)) return null;
  const prev = travelAtlasSnapshot(before?.regions).pages.get(region);
  const next = travelAtlasSnapshot(after?.regions).pages.get(region);
  if (!prev?.curios || !next?.curios || next.found !== prev.found + 1)
    return null;
  const added = next.curios.filter(
    (item, i) => item.found && !prev.curios[i].found,
  );
  return added.length === 1 ? 'wendao.atlas.' + added[0].id + '.name' : null;
}
