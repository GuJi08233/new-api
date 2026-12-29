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
  BEAST_BATTLE_BONDS,
  BEAST_CULTIVATION_BONDS,
  BEAST_KINDS,
  BEAST_STAGE_LEVELS,
  beastBondsView,
  currentBeastBonds,
} from './beast_advisor';

const CULTIVATION_EFFECTS = ['cultivate_pct', 'travel_pct', 'feed_exp_pct'];
// BeastSlots(MaxRoomLevel) = 1 + floor(14 / 4).
const MAX_SLOTS = 4;
const activeIdReaders = new WeakMap();
const within = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;

function isRecord(value) {
  try {
    return value && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

// Share reads across the scroll, disclosure and aliased rows. Only absent
// fields may use legacy defaults. An unreadable hatch must never mean hatched.
export function snapshotReader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (!source || typeof source !== 'object') return;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      let value;
      try {
        if (Object.hasOwn(source, key)) value = source[key] ?? null;
        else if (key in source) value = null;
      } catch {
        value = null;
      }
      fields.set(key, value);
    }
    return fields.get(key);
  };
}

function denseList(value, read, limit = BEAST_KINDS.length) {
  try {
    if (!Array.isArray(value)) return null;
  } catch {
    return null;
  }
  const length = read(value, 'length');
  if (!within(length, limit)) return null;
  const list = [];
  for (let i = 0; i < length; i++) {
    const item = read(value, String(i));
    if (item == null) return null;
    list.push(item);
  }
  return list;
}

function cultivationBonus(source, read, rule) {
  if (!isRecord(source)) return null;
  const bonus = Object.create(null);
  for (const key of CULTIVATION_EFFECTS) {
    const n = read(source, key);
    if (n === undefined) continue;
    if (!within(n, 100)) return null;
    if (n) bonus[key] = n;
  }
  if (rule) {
    const [effect] = Object.keys(rule.bonus);
    if (!bonus[effect] || Object.keys(bonus).length !== 1) return null;
  }
  return bonus;
}

function requiredKinds(source, read, rule) {
  const raw = read(source, 'required_kinds');
  if (raw === undefined) return [];
  if (!rule || !Object.hasOwn(rule, 'required_kinds')) return null;
  const kinds = denseList(raw, read);
  if (
    !kinds ||
    kinds.length !== rule.required_kinds.length ||
    !rule.required_kinds.every((kind) => kinds.includes(kind))
  )
    return null;
  return kinds;
}

// The existing scroll needs these fields even while the advisor is closed.
// Keep its summary and legacy fallback separate from the advisor's totals.
export function readBeastBondsSnapshot(hero, info) {
  const read = snapshotReader();
  const source = isRecord(hero) ? hero : null;
  const view = read(source, 'beast_bonds');
  const rows = read(view, 'bonds');
  const list = denseList(rows, read);
  const roster = read(source, 'beasts');
  const entries = denseList(roster, read, 1024);
  let history = read(view, 'dex');
  if (history === undefined) history = read(source, 'beast_dex');
  let valid =
    (view === undefined || isRecord(view)) &&
    (rows === undefined || !!list) &&
    (roster === undefined || !!entries) &&
    (history === undefined || isRecord(history));

  const dex = Object.create(null);
  for (const kind of BEAST_KINDS) {
    const tier = read(history, kind);
    if (tier === undefined) continue;
    if (within(tier, 3)) dex[kind] = tier;
    else valid = false;
  }

  const beasts = [];
  const seen = new Set();
  for (const raw of entries ?? []) {
    const id = read(raw, 'id');
    const kind = read(raw, 'kind');
    const hatch = read(raw, 'hatch');
    const stage = read(raw, 'stage');
    const awaken = read(raw, 'awaken');
    const bond = read(raw, 'bond');
    if (
      !isRecord(raw) ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      (hatch !== undefined && !within(hatch, Number.MAX_SAFE_INTEGER)) ||
      (!BEAST_KINDS.includes(kind) &&
        !(hatch && (kind === '' || kind === undefined))) ||
      (stage !== undefined && !within(stage, 2)) ||
      (awaken !== undefined && !within(awaken, 3)) ||
      (awaken && (stage !== 2 || hatch)) ||
      (bond !== undefined && !within(bond, 100))
    ) {
      valid = false;
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const level = list?.length ? undefined : read(raw, 'level');
    const aptitude = list?.length ? undefined : read(raw, 'aptitude');
    if (
      (level !== undefined &&
        (!within(level, BEAST_STAGE_LEVELS[stage ?? 0]) ||
          (!hatch && !level))) ||
      (aptitude !== undefined &&
        (!within(aptitude, 5) || (!hatch && !aptitude)))
    ) {
      valid = false;
      continue;
    }
    beasts.push({
      id,
      kind,
      hatch,
      stage: stage ?? 0,
      awaken,
      bond,
      hatched: !hatch,
    });
  }

  const bonds = [];
  const ids = new Set();
  for (const raw of list ?? []) {
    const id = read(raw, 'id');
    const progress = read(raw, 'progress');
    const target = read(raw, 'target');
    const unlocked = read(raw, 'unlocked');
    const active = read(raw, 'active');
    const rawBonus = read(raw, 'bonus');
    const rules =
      unlocked === undefined ? BEAST_BATTLE_BONDS : BEAST_CULTIVATION_BONDS;
    const rule = rules.find((item) => item.id === id);
    const required = requiredKinds(raw, read, rule);
    if (
      !isRecord(raw) ||
      !rule ||
      ids.has(id) ||
      !required ||
      target !== rule.target ||
      !within(progress, target) ||
      (unlocked !== undefined && active !== undefined) ||
      (unlocked === undefined && rawBonus !== undefined) ||
      (unlocked === undefined ? active : unlocked) !== (progress === target)
    ) {
      valid = false;
      continue;
    }
    ids.add(id);
    const summary = read(raw, 'summary');
    const bonus =
      unlocked === undefined ? null : cultivationBonus(rawBonus, read, rule);
    bonds.push({
      id,
      progress,
      target,
      unlocked,
      active,
      bonus,
      required_kinds: required,
      summary: typeof summary === 'string' ? summary : '',
    });
  }

  let data;
  if (list?.length) {
    const current = read(view, 'current_owned_count');
    const owned = current === undefined ? read(view, 'owned_count') : current;
    const total = read(view, 'total_count');
    if (
      (owned !== undefined && !within(owned, BEAST_KINDS.length)) ||
      (total !== undefined && total !== BEAST_KINDS.length) ||
      (current === 0 &&
        bonds.some((row) => row.unlocked !== undefined && row.progress > 0))
    )
      valid = false;
    data = {
      bonds,
      dex,
      summary: cultivationBonus(read(view, 'summary'), read),
      current_owned_count: within(owned, BEAST_KINDS.length) ? owned : 0,
      total_count: within(total, BEAST_KINDS.length) ? total : 0,
    };
  } else {
    const config = read(info, 'beast_bonds');
    const catalog = read(config, 'bonds');
    const rules = denseList(catalog, read);
    if (
      (config !== undefined && !isRecord(config)) ||
      (catalog !== undefined && !rules)
    )
      valid = false;
    const specs = [];
    for (const spec of rules ?? []) {
      const id = read(spec, 'id');
      const raw = read(spec, 'bonus');
      // Older catalogs only published combat mods.
      if (
        raw === undefined &&
        isRecord(spec) &&
        BEAST_BATTLE_BONDS.some((item) => item.id === id) &&
        isRecord(read(spec, 'mods'))
      )
        continue;
      const rule = BEAST_CULTIVATION_BONDS.find((item) => item.id === id);
      const target = read(spec, 'target');
      const bonus = cultivationBonus(raw, read, rule);
      if (
        !isRecord(spec) ||
        !rule ||
        (target !== undefined && target !== rule.target) ||
        !requiredKinds(spec, read, rule) ||
        !bonus ||
        specs.some((item) => item.id === id)
      ) {
        valid = false;
        continue;
      }
      specs.push({ id, bonus });
    }
    data = beastBondsView(beasts, dex, { bonds: specs });
  }
  const snapshot = {
    data,
    beasts,
    dex,
    bonds,
    valid,
    hasRoster: !!entries,
    hasDex: !!history,
  };
  // Only our own projection may supply deferred combat history.
  activeIdReaders.set(snapshot, () => {
    const ids = read(view, 'active_ids');
    return ids === undefined
      ? []
      : denseList(ids, read, BEAST_BATTLE_BONDS.length);
  });
  return Object.freeze(snapshot);
}

function summarize(rows, count) {
  if (!rows.length) return null;
  const total = Object.create(null);
  const active = [];
  const priority = [];
  let oneAway = 0;
  let unstarted = 0;
  let blocked = null;
  for (const row of rows) {
    if (!row.gap) {
      active.push(row.id);
      for (const [key, n] of Object.entries(row.bonus)) {
        total[key] = (total[key] ?? 0) + n;
      }
      continue;
    }
    if (row.gap === 1) oneAway++;
    if (row.progress === 0) unstarted++;
    if (row.slotLimit) blocked = row;
    else priority.push(row);
  }
  // Preserve rule order on ties. The two indicators overlap for 0/1.
  priority.sort((a, b) => a.gap - b.gap || b.progress - a.progress);
  return {
    count,
    active,
    oneAway,
    unstarted,
    total,
    priority,
    blocked,
  };
}

export function deriveBeastBondsAdvisor(
  hero,
  info,
  snapshot = readBeastBondsSnapshot(hero, info),
) {
  const activeIds = activeIdReaders.get(snapshot);
  if (!activeIds) return null;
  const { valid, beasts, dex, bonds, data, hasDex, hasRoster } = snapshot;
  if (!valid) return null;
  const ids = activeIds();
  if (
    !ids?.every((id) => BEAST_BATTLE_BONDS.some((rule) => rule.id === id)) ||
    new Set(ids).size !== ids.length ||
    (ids.includes('element_full') && !ids.includes('element_trio'))
  )
    return null;
  if (!hasDex && !hasRoster && !bonds.length && !ids.length) return null;

  // Legacy active rows describe combat only. Current unlocked rows can share
  // an id with them but never confer a permanent effect.
  const legacy = bonds.filter((row) => row.unlocked === undefined);
  const live = bonds.filter((row) => row.unlocked !== undefined);
  if (legacy.length && live.length) return null;
  // A partial combat summary can include released species. Only a dex or
  // a legacy roster with no such summary can supply the other missing kinds.
  const canInferHistory =
    hasDex || (hasRoster && !ids.length && !legacy.length);
  const hatched = beasts.filter((beast) => beast.hatched);
  const tiers = Object.assign(Object.create(null), dex);
  for (const { kind, stage } of hatched) {
    tiers[kind] = Math.max(tiers[kind] ?? 0, (stage ?? 0) + 1);
  }
  const permanent = [];
  for (const { id, target, mods, power_pct } of BEAST_BATTLE_BONDS) {
    const sacred = id === 'sage_chorus';
    const pool = sacred
      ? BEAST_KINDS
      : id === 'fox_aura'
        ? ['hu']
        : BEAST_KINDS.slice(0, 5);
    const candidates = pool.filter(
      (kind) => (tiers[kind] ?? 0) < (sacred ? 3 : 1),
    );
    const known = Math.min(target, pool.length - candidates.length);
    const row = legacy.find((item) => item.id === id);
    const progress = ids.includes(id)
      ? target
      : Math.max(known, row?.progress ?? 0);
    if ((row && row.progress !== progress) || (hasDex && known !== progress))
      return null;
    if (!canInferHistory && !row && progress < target) continue;
    permanent.push({
      id,
      progress,
      target,
      gap: target - progress,
      bonus: { ...mods, power_pct },
      candidates: canInferHistory && known === progress ? candidates : [],
    });
  }

  const current = [];
  const rules = currentBeastBonds(hatched);
  for (const rule of rules) {
    const { id, target } = rule;
    const row = live.find((item) => item.id === id);
    if (!row && !hasRoster) continue;
    const progress = row?.progress ?? rule.progress;
    let bonus = rule.bonus;
    if (row) bonus = row.bonus;
    else if (!bonds.length)
      bonus = data.bonds.find((item) => item.id === id)?.bonus;
    if (!bonus) return null;
    current.push({
      id,
      progress,
      target,
      gap: target - progress,
      bonus,
      candidates:
        hasRoster && progress === rule.progress ? rule.missing_kinds : [],
      slotLimit: target > MAX_SLOTS ? MAX_SLOTS : null,
    });
  }
  return {
    permanent: summarize(permanent, BEAST_BATTLE_BONDS.length),
    cultivation: summarize(current, rules.length),
  };
}
