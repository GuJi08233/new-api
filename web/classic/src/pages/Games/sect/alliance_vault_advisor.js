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

import { allianceWeekOffset, validDay } from './alliance_advisor';
import { ALLIANCE_VAULT_GOODS } from './alliance_vault_guide';

const priority = [...ALLIANCE_VAULT_GOODS].sort(
  (a, b) => b.priority - a.priority,
);
const unreadable = Symbol('unreadable');
const count = (value) => Number.isSafeInteger(value) && value >= 0;

// Optional React props can be undefined. Inside a server record only an
// absent key gets a default, never a failed or undefined value.
function own(record, key, fallback, onUndefined = fallback) {
  if (record === undefined) return fallback;
  if (!record || typeof record !== 'object') return unreadable;
  try {
    if (!Object.hasOwn(record, key)) return fallback;
    const value = record[key];
    return value === undefined ? onUndefined : value;
  } catch {
    return unreadable;
  }
}

function vaultField(record, key, fallback) {
  return own(record, key, fallback, unreadable);
}

function isList(value) {
  try {
    return Array.isArray(value);
  } catch {
    return false;
  }
}

// A collection such as Map stores its entries outside the own JSON keys.
// Never interpret those entries as an empty inventory or unused quota.
function isCountMap(value) {
  if (!value || typeof value !== 'object') return false;
  try {
    const proto = Object.getPrototypeOf(value);
    return (
      !Array.isArray(value) &&
      (proto === null ||
        proto === Object.prototype ||
        !Object.hasOwn(proto, 'constructor'))
    );
  } catch {
    return false;
  }
}

// Server calendar dates only. UTC arithmetic avoids local time zone shifts.
function vaultReset(day, week, gameDay, gameDayExpired) {
  for (const value of [day, gameDay]) {
    if (value !== undefined && (!validDay(value) || value.startsWith('0000-')))
      return false;
  }
  if (typeof gameDayExpired !== 'boolean') return false;
  const offset = week === undefined ? null : allianceWeekOffset(week, day);
  if (week !== undefined && offset === null) return false;
  if (day === undefined && offset === null) return null;
  const date =
    day === undefined
      ? new Date(Date.UTC(2025, 11, 29 + offset * 7))
      : new Date(day);
  date.setUTCDate(date.getUTCDate() + 7 - ((date.getUTCDay() + 6) % 7));
  if (date.getUTCFullYear() > 9999) return false;
  // The sect can sync independently of the alliance. At daily.reset_at
  // the next server day has started even before the new sect view arrives.
  if (gameDay !== undefined) {
    const current = new Date(gameDay);
    if (gameDayExpired) current.setUTCDate(current.getUTCDate() + 1);
    if (current >= date) return false;
  } else if (gameDayExpired) return false;
  return date.toISOString().slice(0, 10);
}

function vaultItem(rule, row, snapshot) {
  const { id, item, kind } = rule;
  const cost = vaultField(row, 'cost', rule.cost);
  const amount = vaultField(row, 'amount', rule.amount);
  const level = vaultField(row, 'min_level', rule.minLevel);
  const limit = vaultField(row, 'weekly_limit', rule.weeklyLimit);
  const unlocked = vaultField(row, 'unlocked', true);
  const bought = vaultField(row, 'bought');
  const shared = vaultField(snapshot.purchases, id);
  const left = vaultField(row, 'remaining');
  if (
    vaultField(row, 'kind', kind) !== kind ||
    vaultField(row, 'item', item) !== item ||
    !count(cost) ||
    !cost ||
    !count(amount) ||
    !amount ||
    !count(level) ||
    level < rule.minLevel ||
    level > 5 ||
    !count(limit) ||
    !limit ||
    limit > rule.weeklyLimit ||
    typeof unlocked !== 'boolean' ||
    (bought === undefined && shared === undefined && left === undefined) ||
    [bought, shared, left].some(
      (n) => n !== undefined && (!count(n) || n > limit),
    )
  )
    return null;

  // Purchases follow the player across alliances. Use the most restrictive
  // counter when the two copies have not caught up with each other.
  const remaining = Math.min(
    left ?? limit,
    limit - Math.max(bought ?? 0, shared ?? 0),
  );
  const good = { id, amount, cost, level, limit, remaining, lots: 0, spend: 0 };
  if (!remaining) return { ...good, status: 'sold' };
  if (!unlocked || snapshot.level < level) return { ...good, status: 'locked' };
  if (kind === 'essence' && snapshot.hasHero === false)
    return { ...good, status: 'hero' };

  const inventory = kind === 'pill' ? snapshot.pills : snapshot.rare;
  const stock =
    kind === 'essence' ? snapshot.essence : vaultField(inventory, item, 0);
  if (
    !count(stock) ||
    (kind === 'essence' ? snapshot.hasHero !== true : !isCountMap(inventory))
  )
    return { ...good, status: 'unknown' };

  // Only pills have a 99-item cap. Other rewards must still fit exactly in
  // the client's integer range, including the last full lot.
  const capacity = kind === 'pill' ? 99 : Number.MAX_SAFE_INTEGER;
  const room = Math.floor((capacity - stock) / amount);
  if (room < 1) return { ...good, status: 'space' };
  const lots = Math.min(remaining, room, Math.floor(snapshot.balance / cost));
  if (!lots) {
    const gap = cost - snapshot.contribution;
    return gap > 0
      ? { ...good, status: 'short', gap }
      : { ...good, status: 'reserved' };
  }
  return {
    ...good,
    status: 'ready',
    lots,
    spend: lots * cost,
    reward: lots * amount,
  };
}

// Accept AllianceVaultGuide props or the alliance view and sect snapshots.
export function deriveAllianceVaultAdvisor(input = {}) {
  const view = own(input, 'view', input);
  if (
    own(input, 'refreshRequired', false) !== false ||
    own(view, 'refresh_required', false) !== false
  )
    return { status: 'refresh' };
  const level = own(
    input,
    'allianceLevel',
    own(own(view, 'alliance'), 'level'),
  );
  if (level === 0 || level === undefined) return { status: 'join' };
  const contribution = own(
    input,
    'contribution',
    own(own(view, 'member'), 'contribution'),
  );
  const sect = own(input, 'sect');
  const reset = vaultReset(
    own(view, 'day'),
    own(view, 'week'),
    own(input, 'gameDay', own(own(sect, 'daily'), 'day')),
    own(input, 'gameDayExpired', false),
  );
  const vault = own(view, 'vault');
  const length = isList(vault) ? own(vault, 'length') : 0;
  const purchases = own(input, 'vaultBought', own(view, 'vault_bought'));
  if (
    !count(level) ||
    level > 5 ||
    !count(contribution) ||
    reset === false ||
    !count(length) ||
    !length ||
    length > 32 ||
    (purchases !== undefined && !isCountMap(purchases))
  )
    return { status: 'refresh' };

  const snapshot = {
    level,
    contribution,
    purchases,
    balance: contribution,
    pills: own(input, 'sectPills', own(sect, 'pills')),
    rare: own(input, 'sectRare', own(sect, 'rare')),
    hasHero: own(input, 'hasHero', own(view, 'has_hero', true)),
    essence: own(input, 'heroEssence', own(view, 'hero_essence')),
  };
  const byId = new Map();
  const ids = new Map();
  let partial = false;
  for (let i = 0; i < length; i++) {
    const row = own(vault, i);
    if (!ids.has(row)) ids.set(row, own(row, 'id'));
    const id = ids.get(row);
    if (isList(row) || !priority.some((rule) => rule.id === id)) {
      partial = true;
      continue;
    }
    // Conflicting duplicates cannot establish which quota is current.
    byId.set(id, byId.has(id) ? null : row);
  }

  const rows = [];
  let lots = 0;
  for (const rule of priority) {
    if (!byId.has(rule.id)) continue;
    const good = vaultItem(rule, byId.get(rule.id), snapshot);
    if (!good) {
      partial = true;
      continue;
    }
    snapshot.balance -= good.spend;
    lots += good.lots;
    rows.push(good);
  }
  if (!rows.length) return { status: 'refresh' };
  return {
    status: 'ready',
    reset,
    partial,
    contribution,
    lots,
    spend: contribution - snapshot.balance,
    balance: snapshot.balance,
    rows,
  };
}
