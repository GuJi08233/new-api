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

import { getBeastNames } from './doufa/text';
import { getTitleNames } from './journey/text';

const MAX_REALM = 6;
const LAYERS_PER_REALM = 9;

// Read only explicitly requested fields. Missing data must never become a
// zero-progress diagnosis, even when the modal supplies display defaults.
export function readDaoCardField(card, key, onError = null) {
  try {
    if (
      card &&
      typeof card === 'object' &&
      !Array.isArray(card) &&
      Object.hasOwn(card, key)
    ) {
      return card[key];
    }
  } catch {
    // A failed read is distinct from an omitted, optional viewer scope.
    return onError;
  }
}

function inRange(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

// DaoCardView has seven realms of nine layers, six seals and a fixed codex.
// Only the caller knows whose card is open. Never infer it from the payload.
export function deriveDaoCardAdvisor(card, isSelf = false) {
  const realm = readDaoCardField(card, 'realm');
  const layer = readDaoCardField(card, 'layer');
  const seals = readDaoCardField(card, 'seals');
  const gear = readDaoCardField(card, 'gear_score');
  const set = readDaoCardField(card, 'active_set');
  const beast = readDaoCardField(card, 'beast_kind');
  const done = readDaoCardField(card, 'codex_done');
  const total = readDaoCardField(card, 'codex_total');
  const title = readDaoCardField(card, 'title');
  if (
    !inRange(realm, 0, MAX_REALM) ||
    !inRange(layer, 1, LAYERS_PER_REALM) ||
    !inRange(seals, 0, 6) ||
    !inRange(gear, 0, Number.MAX_SAFE_INTEGER) ||
    !inRange(set, -1, 4) || // -1 is the explicit no-set value.
    (gear === 0 && set !== -1) ||
    typeof beast !== 'string' ||
    beast.length > 24 ||
    (beast !== '' &&
      !Object.hasOwn(
        getBeastNames((key) => key),
        beast,
      )) ||
    total !== 50 ||
    !inRange(done, 0, total) ||
    typeof title !== 'string' ||
    title.length > 48 ||
    (title !== '' &&
      !Object.hasOwn(
        getTitleNames((key) => key),
        title,
      ))
  ) {
    return null;
  }

  // Gear has no published score cap. Count the two visible milestones:
  // equipment with a score, then an active elemental set.
  const dimensions = [
    {
      id: 'realm',
      done: realm * LAYERS_PER_REALM + layer,
      total: (MAX_REALM + 1) * LAYERS_PER_REALM,
    },
    { id: 'seals', done: seals, total: 6 },
    { id: 'gear', done: Number(gear > 0) + Number(set >= 0), total: 2 },
    { id: 'beast', done: Number(beast !== ''), total: 1 },
    { id: 'codex', done, total },
    { id: 'title', done: Number(title !== ''), total: 1 },
  ];

  // Start with display choices, then the fewest remaining milestones.
  // The projection cannot establish ownership, costs or readiness.
  const choices = { __proto__: null, title: 0, beast: 1, gear: 2 };
  const gaps = dimensions
    .filter((item) => item.done < item.total)
    .map((item) => ({ id: item.id, remaining: item.total - item.done }))
    .sort(
      (a, b) =>
        (choices[a.id] ?? 3) - (choices[b.id] ?? 3) ||
        a.remaining - b.remaining,
    );

  return {
    isSelf: isSelf === true,
    dimensions,
    complete: dimensions.length - gaps.length,
    priority: gaps.slice(0, 3),
  };
}
