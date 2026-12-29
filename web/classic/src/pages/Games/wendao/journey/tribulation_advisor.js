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

// TribulationView has six realms. Only the selected trial quotes this strike.
// TribulationPrepView is for the earliest missing seal, even on another tab.
const REALMS = 6;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function count(value, max = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 0 && value <= max;
}

// Read own fields only, once even when trials or tips share the same object.
// Getter and proxy errors abort the report at the snapshot boundary below.
function snapshotReader() {
  const fields = new WeakMap();
  return (source, key, fallback) => {
    let row = fields.get(source);
    if (!row) {
      row = new Map();
      fields.set(source, row);
    }
    if (!row.has(key)) {
      try {
        row.set(key, Object.hasOwn(source, key) ? source[key] : undefined);
      } catch (error) {
        // A failed getter must not run again when another consumer opens.
        row.set(key, null);
        throw error;
      }
    }
    const value = row.get(key);
    return value === undefined ? fallback : value;
  };
}

// The action panel and the advisor use the same preview fields. Only copy
// server scalars and bounded, own array slots into the React-facing model.
function readPreview(read, prep, warded, bonus) {
  if (!isRecord(prep)) return null;
  const grade = read(prep, 'grade');
  const complete = read(prep, 'complete', false);
  if (!['S', 'A', 'B', 'C'].includes(grade)) return null;
  if (complete === true) return { complete, grade };

  const realm = read(prep, 'realm');
  const strike = read(prep, 'strike');
  const locked = read(prep, 'locked', false);
  const readiness = read(prep, 'readiness');
  const resistance = read(prep, 'resistance', 0);
  const hp = read(prep, 'hp_margin');
  const hpCap = read(prep, 'hp_cap');
  const defense = read(prep, 'defense_margin');
  const defenseCap = read(prep, 'defense_cap');
  if (
    complete !== false ||
    typeof locked !== 'boolean' ||
    !count(realm, REALMS) ||
    !realm ||
    !count(strike, 3) ||
    !strike ||
    !count(readiness, 100) ||
    !count(resistance, 100) ||
    typeof warded !== 'boolean' ||
    (warded ? !resistance || resistance !== bonus : resistance !== 0) ||
    !count(hpCap) ||
    !count(hp, hpCap) ||
    !count(defenseCap) ||
    !count(defense, defenseCap)
  )
    return null;

  const tips = [];
  const source = read(prep, 'tips');
  const length = Array.isArray(source) ? read(source, 'length') : 0;
  if (count(length, 3)) {
    for (let i = 0; i < length; i++) {
      const tip = read(source, i);
      if (!isRecord(tip)) continue;
      const key = read(tip, 'key');
      const target = read(tip, 'target');
      const n = ['spring', 'stone', 'gather'].includes(key)
        ? read(tip, 'n')
        : 0;
      if (typeof key === 'string' && typeof target === 'string' && count(n))
        tips.push({ key, target, n });
    }
  }
  return {
    realm,
    strike,
    locked,
    complete,
    grade,
    readiness,
    resistance,
    hp_margin: hp,
    hp_cap: hpCap,
    defense_margin: defense,
    defense_cap: defenseCap,
    tips,
  };
}

function preparation(read, prep, selected, strike, chance, warded, view) {
  if (
    !isRecord(prep) ||
    read(prep, 'realm') !== selected ||
    read(prep, 'strike') !== strike ||
    read(prep, 'readiness') !== chance
  )
    return null;

  const preview = readPreview(
    read,
    prep,
    warded,
    warded ? read(view, 'ward_bonus') : 0,
  );
  if (!preview || preview.locked || preview.complete) return null;

  // Only the server knows whether the alchemy room or spring is affordable.
  const hpGap = preview.hp_cap - preview.hp_margin;
  let brew = false;
  let spring = 0;
  for (const { key, target, n } of preview.tips) {
    if (key === 'brew' && target === 'alchemy') brew = true;
    if (key === 'spring' && target === 'rooms' && n <= hpGap) spring = n;
  }
  return {
    grade: preview.grade,
    resistance: preview.resistance,
    hpGap,
    defenseGap: preview.defense_cap - preview.defense_margin,
    brew,
    spring,
  };
}

function readSeal(read, seal) {
  if (!isRecord(seal)) return null;
  const perfect = read(seal, 'perfect');
  const stone = read(seal, 'stone');
  const essence = read(seal, 'essence');
  const lingzhi = read(seal, 'lingzhi');
  if (
    typeof perfect !== 'boolean' ||
    !count(stone) ||
    !count(essence) ||
    !count(lingzhi)
  )
    return null;
  return { perfect, stone, essence, lingzhi };
}

// Keep raw getters and array methods out of render. The quote and inventory
// remain lazy until an action or the report actually needs them.
export function tribulationPanelSnapshot(realm, view, prep, pills) {
  try {
    if (!count(realm, REALMS) || !isRecord(view)) return null;
    const read = snapshotReader();
    const source = read(view, 'trials');
    if (!Array.isArray(source)) return null;
    const length = read(source, 'length');
    if (!count(length, REALMS)) return null;

    const number = (record, key, max, fallback) => {
      try {
        const value = read(record, key, fallback);
        return count(value, max) ? value : null;
      } catch {
        return null;
      }
    };
    let earned = 0;
    let firstOpen = 0;
    const trials = [];
    for (let i = 0; i < length; i++) {
      const entry = read(source, i);
      if (!isRecord(entry)) return null;
      const reward = read(entry, 'seal', null);
      const seal = readSeal(read, reward);
      if (reward !== null) {
        if (!seal || i >= realm) return null;
        earned++;
      } else if (!firstOpen) firstOpen = i + 1;
      trials.push({
        seal,
        step: number(entry, 'step'),
        temper: number(entry, 'temper', 6, 0),
        strike: number(entry, 'strike', 3),
        warded: read(entry, 'warded', false),
        ready_at: number(entry, 'ready_at', undefined, 0),
        get body_chance() {
          return number(entry, 'body_chance', 100);
        },
      });
    }
    const bonus = number(view, 'ward_bonus', 100);
    let preview = null;
    try {
      if (
        isRecord(prep) &&
        (earned === REALMS || read(prep, 'realm') === firstOpen)
      ) {
        const trial = trials[firstOpen - 1];
        const candidate = readPreview(read, prep, trial?.warded, bonus);
        if (
          candidate?.complete
            ? earned === REALMS
            : candidate?.locked === firstOpen > realm
        )
          preview = candidate;
      }
    } catch {
      // An unavailable preview need not hide a valid trial quote.
    }

    return {
      earned,
      view: {
        trials,
        ward_bonus: bonus,
        ward_stone: number(view, 'ward_stone'),
        seal_hp: number(view, 'seal_hp'),
        seal_damage: number(view, 'seal_damage'),
      },
      prep: preview,
      pills: isRecord(pills)
        ? {
            get heal() {
              return number(pills, 'heal', undefined, 0);
            },
          }
        : null,
    };
  } catch {
    return null;
  }
}

function wardStock(read, snapshot, view) {
  const pills = read(snapshot, 'pills');
  const heal = isRecord(pills) ? read(pills, 'heal', 0) : undefined;
  const stone = read(snapshot, 'stone');
  const cost = read(view, 'ward_stone');
  const bonus = read(view, 'ward_bonus');
  if (
    !count(heal) ||
    !count(stone) ||
    !count(cost) ||
    !cost ||
    !count(bonus, 100) ||
    !bonus
  )
    return null;
  return {
    heal,
    pillGap: heal > 0 ? 0 : 1,
    stone,
    cost,
    stoneGap: Math.max(0, cost - stone),
    bonus,
  };
}

export function deriveTribulationAdvisor(snapshot) {
  const incomplete = { state: 'incomplete' };
  try {
    if (!isRecord(snapshot)) return incomplete;
    const read = snapshotReader();
    const realm = read(snapshot, 'realm');
    if (!count(realm, REALMS)) return incomplete;
    if (realm === 0) return { state: 'locked', realm: 1 };

    const view = read(snapshot, 'view');
    if (!isRecord(view)) return incomplete;
    const trials = read(view, 'trials');
    if (!Array.isArray(trials) || read(trials, 'length') !== REALMS)
      return incomplete;

    const open = [];
    for (let i = 0; i < REALMS; i++) {
      const entry = read(trials, i);
      if (!isRecord(entry)) return incomplete;
      const seal = read(entry, 'seal', null);
      if (seal === null) open.push(i + 1);
      else if (i >= realm || !readSeal(read, seal)) return incomplete;
    }
    if (!open.length) return { state: 'complete' };
    if (open[0] > realm) return { state: 'locked', realm: open[0] };
    const selected = read(snapshot, 'selected', open[0]);
    if (!count(selected, realm) || selected === 0) return incomplete;
    if (!open.includes(selected))
      return { state: 'sealed', realm: selected, next: open[0] };

    const trial = read(trials, selected - 1);
    const strike = read(trial, 'strike');
    const chance = read(trial, 'body_chance');
    const warded = read(trial, 'warded', false);
    const readyAt = read(trial, 'ready_at', 0);
    if (!count(readyAt)) return incomplete;
    const waiting = read(snapshot, 'waiting', readyAt > 0);
    if (
      !count(strike, 3) ||
      !count(chance, 100) ||
      typeof warded !== 'boolean' ||
      (warded && !strike) ||
      typeof waiting !== 'boolean' ||
      ((waiting || readyAt > 0) && strike > 0)
    )
      return incomplete;

    const current = strike || 1;
    const prep =
      selected === open[0]
        ? preparation(
            read,
            read(snapshot, 'prep'),
            selected,
            current,
            chance,
            warded,
            view,
          )
        : null;
    const stock = !strike ? wardStock(read, snapshot, view) : null;
    // Steady is always safe. A pill and stones are alternatives, never stacked.
    const order = [];
    if (!waiting) {
      order.push('steady');
      if (stock) {
        if (!stock.pillGap) order.push('heal');
        else if (!stock.stoneGap) order.push('stone');
        else order.push(prep?.brew ? 'brew' : 'gather');
      }
      if (prep?.spring) order.push('spring');
    }
    return {
      state: waiting ? 'waiting' : strike ? 'active' : 'ready',
      realm: selected,
      strike: current,
      chance,
      risk: 100 - chance,
      warded,
      prep,
      stock,
      order,
    };
  } catch {
    return incomplete;
  }
}
