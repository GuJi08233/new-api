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
  TRAVEL_CAP_SECONDS,
  atlasField,
  cultivation,
  quantity,
  travelAtlasSnapshot,
  travelMaterials,
  validRegion,
} from './travel_snapshot';

// Keep the server arrays across renders. Progress, loot, and the frozen rate
// of the trip in flight belong to TravelPanel, not the next departure.
export function travelAdvisorView(input) {
  const { travel, atlas, region } = input ?? {};
  const active = atlasField(travel, 'active');
  const activeRegion = atlasField(active, 'region');
  return {
    available: atlasField(travel, 'available'),
    rates: atlasField(travel, 'rates'),
    pages: atlasField(atlas, 'regions'),
    atlasFound: atlasField(atlas, 'found'),
    atlasTotal: atlasField(atlas, 'total'),
    selected: validRegion(region) ? region : null,
    traveling: Boolean(active),
    activeRegion: validRegion(activeRegion) ? activeRegion : null,
  };
}

function atlasProgress(page, reached) {
  if (!page) return null;
  const { exp, stone } = page;
  const ready = reached && page.claimable;
  return {
    missing: page.total - page.found,
    // Only the source of an undiscovered curio is public.
    clues:
      page.curios
        ?.filter((item) => !item.found)
        .map(({ id }) => 'wendao.atlas.' + id + '.source') ?? [],
    ready,
    reward: ready && exp !== null && stone !== null ? { exp, stone } : null,
  };
}

export function deriveTravelAdvisor(view) {
  const {
    available,
    rates,
    pages,
    atlasFound,
    atlasTotal,
    activeRegion,
    traveling,
    selected,
  } = view ?? {};
  const atlas = travelAtlasSnapshot(pages, atlasFound, atlasTotal);

  const open = [];
  const locked = [];
  let next = null;
  let unknownRegion = false;
  let partial = false;
  // TravelView.available already includes BOTH RegionOpen and TravelReached.
  // A realm or a preview rate alone never makes a destination available.
  for (const [region, id] of REGION_IDS.entries()) {
    const reached = Array.isArray(available) ? available[region] : null;
    if (typeof reached !== 'boolean') {
      unknownRegion = true;
      continue;
    }
    const rate = Array.isArray(rates) ? rates[region] : null;
    const progress = atlasProgress(atlas.pages.get(region), reached);
    const active = reached && traveling === true && activeRegion === region;
    const route = {
      id,
      region,
      selected: selected === region,
      active,
      // RegionOpen: realm index = region, except gx_tide also opens Guixu.
      realm: region,
      chapter: region > 0 && id !== 'guixu' ? region + 1 : null,
      // TravelRateAt already includes the day's bonuses and Go rounding.
      exp: cultivation(rate?.exp),
      ...travelMaterials(rate?.res),
      essence: id === 'guixu' ? quantity(rate?.essence) : null,
      progress,
      // discoverTravelCurio fills one missing slot on settlement, regardless
      // of duration. Keep the actual count and sources intact until then.
      trips: progress ? Math.max(0, progress.missing - (active ? 1 : 0)) : null,
    };
    if (
      route.exp === null ||
      route.stone === null ||
      route.herb === null ||
      route.ore === null ||
      (id === 'guixu' && route.essence === null) ||
      !progress ||
      (progress.ready && !progress.reward) ||
      (progress.missing > 0 && !progress.clues.length)
    ) {
      partial = true;
    }
    if (reached) {
      open.push(route);
    } else {
      if (!unknownRegion && !next) next = route;
      locked.push(route);
    }
  }

  const activeUnknown = traveling && !open.some((r) => r.active);
  const candidates = activeUnknown ? [] : open.filter((r) => r.trips > 0);
  const fewest = candidates.length
    ? Math.min(...candidates.map((r) => r.trips))
    : null;
  const knownRates = open.length > 1 && open.every((r) => r.exp !== null);
  const highest = knownRates ? Math.max(...open.map((r) => r.exp)) : null;
  const complete =
    !atlas.inconsistent &&
    !unknownRegion &&
    open.length > 0 &&
    open.every((r) => r.progress?.missing === 0);
  return {
    // content.go OfflineCap (12 * 60 * 60 s) and daily.go DailyTravelSeconds
    // (3600 s). FinishTravel applies the latter only to daily task credit.
    hours: { cap: TRAVEL_CAP_SECONDS / 3600, daily: 1 },
    open,
    locked,
    next,
    partial:
      partial || atlas.inconsistent || unknownRegion || Boolean(activeUnknown),
    traveling: Boolean(traveling),
    complete,
    allCollected: complete && locked.every((r) => r.progress?.missing === 0),
    // Keep tied routes together. No conversion between curios, XP and items.
    priority: candidates.filter((r) => r.trips === fewest),
    bestExp: knownRates ? open.filter((r) => r.exp === highest) : [],
  };
}
