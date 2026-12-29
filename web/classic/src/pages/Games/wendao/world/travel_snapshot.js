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

// A failed getter must not look like an omitted optional field (in particular,
// a missing claimed flag). Read only public fields and never coerce their values.
const unreadable = Symbol('unreadable');
export function atlasField(record, key) {
  try {
    return record != null && Object.hasOwn(record, key)
      ? record[key]
      : undefined;
  } catch {
    return unreadable;
  }
}

function atlasLength(list) {
  return Array.isArray(list) ? (quantity(atlasField(list, 'length')) ?? 0) : 0;
}

export function travelAtlasSummary(atlas) {
  const regions = atlasField(atlas, 'regions');
  const found = atlasField(atlas, 'found');
  const claimable = quantity(atlasField(atlas, 'claimable'));
  return {
    regions,
    length: atlasLength(regions),
    found,
    total: atlasField(atlas, 'total'),
    // The collapsed scroll can rule out impossible counts without opening pages.
    hasReadySeal:
      claimable > 0 &&
      claimable <= REGION_IDS.length &&
      (found == null ||
        (quantity(found) !== null &&
          found <= ATLAS_TOTAL &&
          found >= claimable * CURIOS[0].length)),
  };
}

function atlasPage(page, region, slots, uniqueRecord) {
  const ids = CURIOS[region];
  let found = atlasField(page, 'found');
  let curios = null;
  // Compact snapshots can give a count without identifying individual slots.
  if (slots != null) {
    if (!uniqueRecord(slots, region) || atlasLength(slots) !== ids.length)
      return null;
    curios = [];
    let count = 0;
    for (let i = 0; i < ids.length; i++) {
      const item = atlasField(slots, i);
      if (!uniqueRecord(item, region) || Array.isArray(item)) return null;
      const id = atlasField(item, 'id');
      const index = ids.indexOf(id);
      if (index < 0 || Object.hasOwn(curios, index)) return null;
      const discovered = atlasField(item, 'found');
      if (typeof discovered !== 'boolean') return null;
      if (discovered) count++;
      curios[index] = { id, found: discovered };
    }
    if (found != null && found !== count) return null;
    found = count;
  }
  if (quantity(found) === null || found > ids.length) return null;
  const complete = found === ids.length;
  const claimed = atlasField(page, 'claimed');
  const omitted = claimed === undefined || (slots == null && claimed === null);
  const claimable = atlasField(page, 'claimable');
  const exp = cultivation(atlasField(page, 'exp'));
  const stone = quantity(atlasField(page, 'stone'));
  return {
    region,
    id: REGION_IDS[region],
    found,
    total: ids.length,
    curios,
    claimed: complete && claimed === true,
    sealKnown: complete
      ? typeof claimed === 'boolean' || (omitted && claimable === true)
      : omitted || claimed === false,
    claimable: complete && claimable === true && (omitted || claimed === false),
    // travelAtlasReward caps half an hour of base cultivation and stockGain.
    // These are validation bounds only. Never substitute them for a preview.
    exp: exp !== null && exp <= 25 * 2 ** region ? exp : null,
    stone: stone !== null && stone <= 60 * (region + 1) ? stone : null,
  };
}

export function travelAtlasSnapshot(regions, found, total) {
  return atlasPages({ regions, found, total, length: atlasLength(regions) });
}

// The scroll shares its validated pages with the advisor. Repeated references
// are ambiguous even if a getter would return a different ID on the next read.
export function atlasPages({ regions, found, total, length }) {
  const pages = new Map();
  const seen = new Map();
  function uniqueRecord(value, region) {
    if (!value || typeof value !== 'object') return false;
    if (seen.has(value)) {
      const previous = seen.get(value);
      if (validRegion(previous)) pages.set(previous, null);
      return false;
    }
    seen.set(value, region);
    return true;
  }
  // Scan at most six pages, even if an older or malformed array is sparse.
  for (let i = 0; i < Math.min(length, REGION_IDS.length); i++) {
    const page = atlasField(regions, i);
    if (!uniqueRecord(page, null) || Array.isArray(page)) continue;
    const id = atlasField(page, 'id');
    const index = atlasField(page, 'region');
    const slots = atlasField(page, 'curios');
    // Legacy count-only pages can use null for the omitted identifier.
    const region = index ?? REGION_IDS.indexOf(id);
    if (
      !validRegion(region) ||
      (id != null && id !== REGION_IDS[region]) ||
      (slots != null && (index === null || id === null))
    ) {
      continue;
    }
    seen.set(page, region);
    pages.set(
      region,
      pages.has(region) ? null : atlasPage(page, region, slots, uniqueRecord),
    );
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
  return {
    pages,
    inconsistent,
    found: inconsistent
      ? null
      : (found ?? (pages.size === REGION_IDS.length ? collected : null)),
  };
}

// TravelView.available reflects TravelReached, not just the duel map's open flag.
export function atlasAccess(available) {
  return REGION_IDS.map((_, region) => {
    if (available === undefined) return undefined;
    const flag = Array.isArray(available)
      ? atlasField(available, region)
      : null;
    return typeof flag === 'boolean' ? flag : null;
  });
}

// Older responses can provide an authoritative claim flag without travel data.
// A present but invalid or contradictory travel gate must never enable a seal.
export function atlasSealReady(page, access) {
  return page?.claimable === true && (access === true || access === undefined);
}

export function travelDiscovery(before, after, region) {
  if (!validRegion(region) || before === after) return null;
  const prior = atlasField(before, 'regions');
  const current = atlasField(after, 'regions');
  if (prior === current) return null;
  const prev = travelAtlasSnapshot(prior).pages.get(region);
  const next = travelAtlasSnapshot(current).pages.get(region);
  if (!prev?.curios || !next?.curios || next.found !== prev.found + 1)
    return null;
  const added = next.curios.filter(
    (item, i) => item.found && !prev.curios[i].found,
  );
  return added.length === 1 ? 'wendao.atlas.' + added[0].id + '.name' : null;
}
