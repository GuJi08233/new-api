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

import { REGION_IDS } from './duel/text';
import {
  TRAVEL_CAP_SECONDS,
  atlasField,
  cultivation,
  quantity,
  validRegion,
} from './world/travel_snapshot';

// Resume and travelProgress only produce these three Cost fields.
export const REPORT_MATERIALS = Object.freeze(['stone', 'herb', 'ore']);
const snapshots = new WeakMap();

function record(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false; // Revoked proxy.
  }
}

// The receipt and the advisor must see the same values, even for aliased rows
// and Cost objects. Only the fixed ReturnReport / TravelProgress fields cross
// this boundary. atlasField reads own properties and catches throwing getters.
export function returnReportSnapshot(report) {
  // A persisted ReturnReport is replaced as a unit. React StrictMode can mount
  // the receipt twice, so keep its immutable projection for this input identity.
  const previous = snapshots.get(report);
  if (previous) return previous;
  if (!record(report))
    return Object.freeze({
      away: null,
      rows: Object.freeze([]),
      partial: true,
    });

  const cache = new WeakMap();
  function read(source, key, fallback) {
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) fields.set(key, atlasField(source, key));
    const value = fields.get(key);
    return value === undefined ? fallback : value;
  }

  const rows = [];
  const since = quantity(read(report, 'since'));
  const at = quantity(read(report, 'at'));
  const away = since !== null && at !== null && at >= since ? at - since : null;
  const offlineCap = quantity(read(report, 'cap_seconds'));
  let partial = false;

  const sources = ['cultivation', 'sect', 'travel'].map((key) => [
    key,
    read(report, key),
  ]);
  for (const [key, source] of sources) {
    if (source == null) continue;
    // Reject both aliases: choosing the first could turn pending trip loot
    // into credited sect income. Separate rows can still share a Cost object.
    if (
      !record(source) ||
      sources.some(([other, value]) => other !== key && value === source)
    ) {
      partial = true;
      continue;
    }
    const travel = key === 'travel';
    const kind = key === 'cultivation' ? read(source, 'kind') : key;
    if (key === 'cultivation' && kind !== 'cave' && kind !== 'vein') {
      partial = true;
      continue;
    }
    // ReturnCultivation.region is omitted for region zero.
    const region = travel
      ? read(source, 'region')
      : kind === 'vein'
        ? read(source, 'region', 0)
        : 0;
    if (!validRegion(region)) {
      partial = true;
      continue;
    }
    const duration = quantity(read(source, travel ? 'elapsed' : 'seconds'));
    const limit = travel
      ? quantity(read(source, 'cap_seconds', offlineCap))
      : offlineCap;
    const validLimit = limit > 0 && limit <= TRAVEL_CAP_SECONDS;
    const seconds =
      duration === null || duration > (validLimit ? limit : TRAVEL_CAP_SECONDS)
        ? null
        : Math.abs(duration);
    const capped = read(source, 'capped', seconds === limit);
    const validTime =
      seconds !== null && validLimit && capped === (seconds === limit);
    if (!validTime) partial = true;

    const gains = Object.create(null);
    if (key !== 'sect') {
      const exp = cultivation(read(source, 'exp'));
      gains.exp = exp === 0 ? 0 : exp;
    }
    if (key !== 'cultivation') {
      const res = read(source, 'res');
      if (record(res)) {
        for (const name of REPORT_MATERIALS)
          gains[name] = quantity(read(res, name, 0));
      } else {
        partial = true;
      }
    }
    if (travel) {
      const essence = quantity(read(source, 'essence', 0));
      gains.essence =
        REGION_IDS[region] === 'guixu' || essence === 0 ? essence : null;
    }
    if (seconds === 0) {
      for (const name of Object.keys(gains)) {
        if (gains[name] > 0) gains[name] = null;
      }
    }
    if (Object.values(gains).includes(null)) partial = true;
    rows.push(
      Object.freeze({
        kind,
        region,
        gains: Object.freeze(gains),
        seconds,
        cap: validTime ? limit : null,
        capped: validTime && capped,
      }),
    );
  }
  // Resume settles either cultivation or a pending trip, never both.
  const conflict = rows.filter(({ kind }) => kind !== 'sect').length > 1;
  const snapshot = Object.freeze({
    away,
    rows: Object.freeze(
      conflict ? rows.filter(({ kind }) => kind === 'sect') : rows,
    ),
    partial: partial || conflict,
  });
  snapshots.set(report, snapshot);
  snapshots.set(snapshot, snapshot);
  return snapshot;
}

// Offline production and the whole trip have independent clocks. Rank each
// resource separately by observed hourly yield, never by adding unlike units.
export function deriveAgendaReportAdvisor(report, snapshot) {
  // Never iterate caller-supplied rows or trust their cap and gain values.
  const { rows, partial } =
    snapshots.get(snapshot) ?? returnReportSnapshot(report);
  let incomplete = partial;
  const best = new Map();
  const items = rows.map(({ kind, region, seconds, cap, capped, gains }) => {
    const rates = [];
    if (seconds > 0 && cap !== null) {
      for (const [name, amount] of Object.entries(gains)) {
        if (!(amount > 0)) continue;
        const hourly = (amount * 3600) / seconds;
        if (!(hourly > 0 && hourly <= Number.MAX_SAFE_INTEGER)) {
          incomplete = true;
          continue;
        }
        rates.push({ name, hourly });
        if (hourly > (best.get(name) ?? 0)) best.set(name, hourly);
      }
    }
    return {
      kind,
      region,
      seconds,
      cap,
      capped,
      rates,
      completion: cap === null ? null : seconds / cap,
      stalled:
        cap !== null &&
        (kind === 'cave' || kind === 'vein') &&
        seconds > 0 &&
        gains.exp === 0,
    };
  });
  for (const { rates } of items) {
    for (const rate of rates)
      rate.highest = rate.hourly === best.get(rate.name);
  }
  // Settlement resets the sect clock. A pending trip keeps its elapsed time.
  const sect = items.find((item) => item.kind === 'sect');
  const trip = items.find((item) => item.kind === 'travel');
  const checkWithin =
    sect?.cap && trip?.cap && !trip.capped
      ? Math.min(sect.cap, trip.cap - trip.seconds)
      : null;
  return { items, partial: incomplete, checkWithin };
}
