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

import { validDay } from './alliance_advisor';
import {
  expectedGardenHarvest,
  gardenAlmanacOf,
  gardenBoard,
  sectGardenAdvisorView,
} from './sect_garden_advisor';
import { RESOURCES } from './text';

// garden_almanac.go SolarTerms, in UTC days since the Unix epoch. Good and
// Avoid are hints only. There is no hourly multiplier or rare item bonus.
const DAY = 86400;
const TERMS = [
  { key: 'spring_rain', harvestPct: 15, flatHerb: 0 },
  { key: 'summer_sun', harvestPct: 0, flatHerb: 1 },
  { key: 'autumn_dew', harvestPct: 10, flatHerb: 0 },
  { key: 'winter_frost', harvestPct: 0, flatHerb: 1 },
];
const BASELINE = { harvestPct: 0, flatHerb: 0 };
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const utcTime = (at) => new Date(at * 1000).toISOString().slice(11, 19);

function compareHarvest(crop, term, bumper, taken = 0) {
  const base = expectedGardenHarvest(crop, { ...BASELINE, bumper }, taken);
  const harvest = expectedGardenHarvest(crop, { ...term, bumper }, taken);
  if (!base || !harvest) return null;
  return {
    ...harvest,
    bumper,
    baseline: base.expected,
    gain: Math.round((harvest.expected - base.expected) * 100) / 100,
  };
}

// The grid also accepts undated compact almanacs. Those may identify the
// banner, but cannot establish a harvest window or a forecast.
export function almanacCalendar(almanac, view, utcDayIndex) {
  const { snapshotAt, field, hall, founded } = view;
  if (founded === false || field?.level === 0 || hall?.level === 0)
    return { status: 'closed' };
  if (founded != null && founded !== true) return { status: 'missing' };
  for (const building of [field, hall]) {
    if (building != null && (!positive(building.level) || building.level > 10))
      return { status: 'missing' };
  }
  const { day, term: raw } = almanac ?? {};
  const term = TERMS.find((item) => item.key === raw?.key);
  if (
    !term ||
    (raw.harvest_pct !== undefined && raw.harvest_pct !== term.harvestPct) ||
    (raw.herb_flat_bonus !== undefined && raw.herb_flat_bonus !== term.flatHerb)
  )
    return { status: 'missing' };

  if (day != null && !validDay(day)) return { status: 'missing' };
  const dayIndex = day == null ? utcDayIndex : Date.parse(day) / 1000 / DAY;
  if (dayIndex != null) {
    if (
      !Number.isSafeInteger(dayIndex) ||
      dayIndex < 0 ||
      (utcDayIndex != null && utcDayIndex !== dayIndex) ||
      (snapshotAt != null &&
        (!Number.isSafeInteger(snapshotAt) ||
          Math.floor(snapshotAt / DAY) !== dayIndex))
    )
      return { status: 'stale' };
    if (TERMS[dayIndex % TERMS.length] !== term) return { status: 'missing' };
  }

  // Daily.Day gates gardenSolarTerm but is an accounting date. It need not
  // equal the UTC almanac date. Unrolled saves keep the original baseline.
  if (view.day === '') return { status: 'unrolled' };
  if (day == null) return { status: 'undated', term };
  if (!validDay(view.day)) return { status: 'missing' };
  const end = (dayIndex + 1) * DAY;
  const next = TERMS[(dayIndex + 1) % TERMS.length];
  return { status: 'ready', day, term, next, end };
}

export function deriveAlmanacAdvisor(snapshot) {
  try {
    const view = sectGardenAdvisorView(snapshot);
    const calendar = almanacCalendar(
      gardenAlmanacOf(snapshot),
      view,
      snapshot?.utcDayIndex,
    );
    if (calendar.status === 'undated') return { status: 'missing' };
    if (calendar.status !== 'ready') return calendar;
    return harvestPlan(view, calendar);
  } catch {
    // An unreadable snapshot (including a throwing accessor) cannot support
    // advice. Drop the previous plan rather than guessing missing quantities.
    return { status: 'missing' };
  }
}

function harvestPlan(view, { day, term, next, end }) {
  const { field, res, bumper, waterBumper, snapshotAt } = view;
  const level = field?.level;
  const board = gardenBoard(view);
  const timed = snapshotAt != null;
  const plots = [];
  let empty = 0;
  let harvest = null;
  for (const [index, plot] of board.plots.entries()) {
    if (!plot) continue;
    if (!plot.crop) {
      empty++;
      continue;
    }
    const crop = board.crops.find((c) => c.key === plot.crop);
    const row = { index: index + 1, key: crop?.key, state: 'unknown' };
    plots.push(row);
    if (!crop || !plot.ripe || !timed || plot.ripe >= end + DAY) continue;
    const ready = plot.ripe <= snapshotAt;
    const tomorrow = plot.ripe >= end;
    const chance = Math.min(100, bumper + plot.waters * waterBumper);
    const estimate = compareHarvest(
      crop,
      tomorrow ? next : term,
      chance,
      plot.taken,
    );
    if (!estimate) continue;
    row.state = ready ? 'ready' : tomorrow ? 'tomorrow' : 'today';
    row.time = utcTime(plot.ripe);
    row.estimate = estimate;
    row.taken = plot.taken;
    if (!ready) continue;
    // Collect crops with a seasonal gain first, oldest ripe plot on ties.
    const boosted = estimate.gain > 0;
    if (
      !harvest ||
      (boosted && !harvest.boosted) ||
      (boosted === harvest.boosted && plot.ripe < harvest.ripe)
    ) {
      harvest = { index: row.index, key: crop.key, ripe: plot.ripe, boosted };
    }
  }

  const crops = [];
  let plant = null;
  for (const crop of board.crops) {
    const today = compareHarvest(crop, term, bumper);
    const tomorrow = compareHarvest(crop, next, bumper);
    if (!today || !tomorrow) continue;
    const { key, seconds, seed } = crop;
    const unlocked = level != null && level >= crop.field;
    const affordable =
      positive(seed?.stone) &&
      RESOURCES.every(
        (k) => !seed[k] || (positive(res?.[k]) && res[k] >= seed[k]),
      );
    // Exactly midnight belongs to the next term. CropSpec.Seconds includes
    // the steward's reduction. Do not assume any future watering.
    const deadline = seconds ? utcTime(end - seconds - 1) : null;
    const fits = timed && !!seconds && snapshotAt + seconds < end;
    crops.push({
      key,
      today,
      tomorrow,
      deadline,
      fits,
      unlocked,
      field: crop.field,
    });
    if (!empty || !unlocked || !affordable || !timed || !seconds) continue;
    // Prefer a bonus today. If the window closed, use the next term at
    // maturity. Compare relative gains, never the prices of different goods.
    const estimate = fits ? today : tomorrow;
    if (!estimate.gain || (plant?.fits && !fits)) continue;
    const uplift =
      Math.round(estimate.gain * 100) / Math.round(estimate.baseline * 100);
    if (
      !plant ||
      (fits && !plant.fits) ||
      uplift > plant.uplift ||
      (uplift === plant.uplift && seconds < plant.seconds)
    ) {
      plant = {
        key,
        fits,
        uplift,
        seconds,
        time: utcTime(snapshotAt + seconds),
      };
    }
  }
  return {
    status: 'ready',
    day,
    time: timed ? utcTime(snapshotAt) : null,
    term: { ...term },
    next: { ...next },
    empty,
    harvest,
    plant,
    crops,
    plots,
  };
}
