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
import { content } from './engine';
import { MAX_CLEARED, simulateRiftLoot } from './rift_codex';

const MAX_LIST = 64;
const TOTAL_STEPS = 7;
const NO_VALUE = Symbol('missing abyss field');

// pkg/doufa/fight.go Mods.clamped. The server already combines the bonuses.
const MOD_LIMITS = Object.freeze({
  damage: 300,
  speed: 300,
  haste: 80,
  pierce: 5,
  regen: 300,
  vigor: 500,
  dodge: 80,
  focus: 80,
  reach: 300,
  ward: 5,
});

// This is the same five-entry table used by pkg/doufa/run.go. It is kept in
// the frontend so a read-only report can describe a hidden room before it is
// issued, while the actual room setup remains the server's authority.
export const ABYSS_POOLS = Object.freeze({
  mist: Object.freeze({
    foes: Object.freeze(['slime', 'skeleton', 'moth', 'goblin', 'gargoyle']),
    elite: 'goblin_chief',
    boss: 'slime_king',
  }),
  flame: Object.freeze({
    foes: Object.freeze([
      'werewolf',
      'shade_mage',
      'lava_elemental',
      'beetle',
      'goblin',
    ]),
    elite: 'troll',
    boss: 'flame_lord',
  }),
  nether: Object.freeze({
    foes: Object.freeze([
      'abyss_guard',
      'void_walker',
      'soul_eater',
      'nether_hound',
      'hungry_ghost',
    ]),
    elite: 'lich',
    boss: 'abyss_drake',
  }),
  wanyao: Object.freeze({
    foes: Object.freeze(['treant', 'viper', 'fox_guard']),
    elite: 'bear',
    boss: 'fox_emperor',
  }),
  jiuyou: Object.freeze({
    foes: Object.freeze([
      'nether_hound',
      'hungry_ghost',
      'abyss_guard',
      'soul_eater',
    ]),
    elite: 'judge',
    boss: 'patriarch',
  }),
});

const KNOWN_ROOMS = new Set([
  'fight',
  'elite',
  'treasure',
  'rest',
  'shrine',
  'altar',
  'boss',
]);
const KNOWN_CLASSES = new Set(['warrior', 'mage', 'ranger']);

const EMPTY_LIST = Object.freeze([]);
const EMPTY_OBJECT = Object.freeze(Object.create(null));
const normalizedViews = new WeakSet();
const EMPTY_VIEW = Object.freeze({
  hasSnapshot: false,
  hasSession: false,
  valid: false,
  floor: 0,
  step: 0,
  cleared: 0,
  tribulation: 0,
  pool: null,
  classId: null,
  maxHp: 0,
  hp: 0,
  mp: 0,
  maxMp: 0,
  retreats: 0,
  maxRetreats: 0,
  used: 0,
  mods: EMPTY_OBJECT,
  synergies: EMPTY_LIST,
  weapons: EMPTY_LIST,
  blessings: EMPTY_LIST,
  choices: EMPTY_LIST,
  room: null,
  offer: null,
});

const EMPTY_REPORT = Object.freeze({
  __abyssAdvisorReport: true,
  state: 'missing',
  valid: false,
  hasSnapshot: false,
  hasSession: false,
  floor: 0,
  step: 0,
  stepNumber: 0,
  totalSteps: TOTAL_STEPS,
  pool: null,
  classId: null,
  roomKind: null,
  room: null,
  threat: null,
  counters: EMPTY_LIST,
  affixes: EMPTY_LIST,
  synergies: EMPTY_LIST,
  rewards: null,
  strategy: null,
  recommendation: null,
});

function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  } catch {
    return false;
  }
}

function safeInt(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= minimum && value <= maximum
    ? value
    : null;
}

function ownReader() {
  const cache = new WeakMap();
  return (source, key) => {
    if (source === null || typeof source !== 'object') return NO_VALUE;
    let fields = cache.get(source);
    if (!fields) {
      fields = new Map();
      cache.set(source, fields);
    }
    if (!fields.has(key)) {
      fields.set(key, Object.hasOwn(source, key) ? source[key] : NO_VALUE);
    }
    return fields.get(key);
  };
}

function own(read, source, key, fallback = undefined) {
  const value = read(source, key);
  return value === NO_VALUE ? fallback : value;
}

function readArray(read, value, normalize, limit = MAX_LIST) {
  if (!Array.isArray(value)) return EMPTY_LIST;
  const length = own(read, value, 'length', null);
  if (safeInt(length, 0, limit) === null) return EMPTY_LIST;
  const rows = [];
  for (let index = 0; index < length; index += 1) {
    const item = read(value, index);
    if (item === NO_VALUE) continue;
    const normalized = normalize(item, index);
    if (normalized) rows.push(normalized);
  }
  return Object.freeze(rows);
}

function readStrings(read, value, limit = MAX_LIST) {
  const strings = readArray(
    read,
    value,
    (item) => (typeof item === 'string' && item.length <= 80 ? item : null),
    limit,
  );
  return Object.freeze([...new Set(strings)]);
}

function readMods(read, value) {
  if (!isRecord(value)) return EMPTY_OBJECT;
  const mods = Object.create(null);
  for (const [key, limit] of Object.entries(MOD_LIMITS)) {
    const amount = safeInt(own(read, value, key), 1, limit);
    if (amount !== null) mods[key] = amount;
  }
  return Object.freeze(mods);
}

function readSynergies(read, value) {
  const remaining = new Set(['sword', 'thunder', 'vital', 'wind']);
  return readArray(read, value, (item) => {
    if (!isRecord(item)) return null;
    const tag = own(read, item, 'tag');
    const tier = safeInt(own(read, item, 'tier'), 1, 2);
    if (tier === null || !remaining.delete(tag)) return null;
    return Object.freeze({ tag, tier });
  });
}

// A foe may appear in several waves. Run.setup groups each species once
// per wave. Never turn a partial or malformed wave into an exact total.
function readSetup(read, setup, kind, { pool, classId, floor, step }) {
  if (!isRecord(setup) || own(read, setup, 'cls', classId) !== classId)
    return null;
  const scale = own(read, setup, 'scale');
  const hpPct = safeInt(own(read, scale, 'hp', 0), 0, 1000);
  const dmgPct = safeInt(own(read, scale, 'dmg', 0), 0, 1000);
  if (hpPct === null || dmgPct === null) return null;
  const waves = own(read, setup, 'waves');
  if (!Array.isArray(waves)) return null;
  const length = kind === 'boss' ? 1 : step >= 3 ? 3 : 2;
  if (own(read, waves, 'length') !== length) return null;
  const minFoes = Math.min(3 + Math.trunc((floor - 1) / 2), 7);
  const maxFoes = Math.min(minFoes + 1, 7);
  const totals = new Map();
  for (let w = 0; w < length; w++) {
    const wave = own(read, waves, w);
    if (!Array.isArray(wave)) return null;
    const size = safeInt(own(read, wave, 'length'), 1, pool.foes.length + 1);
    if (!size) return null;
    const seen = new Set();
    let count = 0;
    for (let index = 0; index < size; index++) {
      const group = own(read, wave, index);
      if (!isRecord(group)) return null;
      const id = own(read, group, 'foe');
      const n = safeInt(own(read, group, 'n'), 1, 7);
      if (!n || seen.has(id)) return null;
      if (kind === 'boss') {
        if (id !== pool.boss || n !== 1) return null;
      } else if (kind === 'elite' && w === length - 1 && id === pool.elite) {
        if (n !== 1) return null;
      } else {
        count += n;
        if (!pool.foes.includes(id) || count > maxFoes) return null;
      }
      seen.add(id);
      totals.set(id, (totals.get(id) ?? 0) + n);
    }
    if (kind !== 'boss' && count < minFoes) return null;
    if (kind === 'elite' && w === length - 1 && !seen.has(pool.elite))
      return null;
  }
  const groups = Array.from(totals, ([id, n]) => Object.freeze({ id, n }));
  return Object.freeze({
    classId,
    hpPct: hpPct || 100,
    dmgPct: dmgPct || 100,
    groups: Object.freeze(groups),
  });
}

function readRoom(read, value, progress) {
  if (!isRecord(value)) return null;
  const kind = own(read, value, 'kind');
  if (!['fight', 'elite', 'boss'].includes(kind)) return null;
  const hidden = own(read, value, 'hidden', false);
  if (typeof hidden !== 'boolean') return null;
  const setup = hidden
    ? null
    : readSetup(read, own(read, value, 'setup'), kind, progress);
  return Object.freeze({ kind, hidden, setup });
}

function readOffer(read, value) {
  if (!isRecord(value)) return null;
  const kind = own(read, value, 'kind');
  if (!['blessing', 'weapon', 'altar'].includes(kind)) return null;
  return Object.freeze({
    kind,
    items: readStrings(read, own(read, value, 'items'), 8),
  });
}

function normalizeSession(read, session, root) {
  if (
    !isRecord(session) ||
    own(read, session, 'outdated', false) !== false ||
    own(read, session, 'status', 'playing') !== 'playing'
  )
    return null;
  const run = own(read, session, 'run');
  if (!isRecord(run) || own(read, run, 'over', false) !== false) return null;

  const pool = own(read, session, 'floor_pool');
  const classId = own(read, run, 'cls') ?? own(read, run, 'class');
  if (
    typeof pool !== 'string' ||
    !Object.hasOwn(ABYSS_POOLS, pool) ||
    !KNOWN_CLASSES.has(classId)
  )
    return null;

  const floor = safeInt(own(read, run, 'floor'), 1, MAX_CLEARED);
  const step = safeInt(own(read, run, 'step'), -1, TOTAL_STEPS - 1);
  const cleared = safeInt(own(read, run, 'cleared'), 0, MAX_CLEARED);
  const tribulation = safeInt(
    own(read, session, 'tribulation') ?? own(read, run, 'tribulation', 0),
    0,
    3,
  );
  const maxHp = safeInt(own(read, session, 'max_hp'), 1, MAX_CLEARED);
  const maxMp = safeInt(
    own(read, session, 'max_mp', content.classes[classId].mp),
    0,
    MAX_CLEARED,
  );
  const maxRetreats = safeInt(
    own(read, session, 'max_retreats', 4),
    0,
    MAX_CLEARED,
  );
  const hp = safeInt(own(read, run, 'hp'), 1, maxHp);
  const mp = safeInt(own(read, run, 'mp'), 0, maxMp);
  const retreats = safeInt(own(read, run, 'retreats'), 0, maxRetreats);
  const used = safeInt(own(read, run, 'used', 0), 0, 3);
  if (
    [
      floor,
      step,
      cleared,
      tribulation,
      maxHp,
      maxMp,
      maxRetreats,
      hp,
      mp,
      retreats,
      used,
    ].includes(null)
  )
    return null;

  const delivered = own(read, root, 'fightRoom');
  if (delivered != null) {
    for (const key of ['session_id', 'version']) {
      const expected = own(read, session, key);
      if (expected !== undefined && own(read, delivered, key) !== expected)
        return null;
    }
  }
  const rawRoom = delivered ?? own(read, run, 'room');
  const room = readRoom(read, rawRoom, {
    pool: ABYSS_POOLS[pool],
    classId,
    floor,
    step,
  });
  const rawOffer = own(read, run, 'offer');
  const offer = readOffer(read, rawOffer);
  if (
    (rawRoom != null && !room) ||
    (rawOffer != null && !offer) ||
    (room && offer)
  )
    return null;

  // Run.ValidatePlaying counts a cleared fight before its blessing is chosen.
  const blessing = offer?.kind === 'blessing';
  const maxCleared =
    (floor - 1) * TOTAL_STEPS +
    Math.max(step, 0) +
    (step >= 0 && blessing ? 1 : 0);
  if (
    (step === -1 && (floor < 2 || !blessing)) ||
    (floor > 1 && cleared < floor) ||
    cleared > maxCleared
  )
    return null;

  const bossStep = step === TOTAL_STEPS - 1;
  if (room && (room.kind === 'boss') !== bossStep) return null;
  const choices =
    room || offer ? EMPTY_LIST : readStrings(read, own(read, run, 'choices'));
  if (choices.length > 3 || choices.some((kind) => !KNOWN_ROOMS.has(kind)))
    return null;
  if (choices.length > 0) {
    if (bossStep && (choices.length !== 1 || choices[0] !== 'boss'))
      return null;
    if (
      !bossStep &&
      (choices.includes('boss') ||
        (!choices.includes('fight') && !choices.includes('elite')))
    )
      return null;
  }
  return Object.freeze({
    hasSnapshot: true,
    hasSession: true,
    valid: true,
    floor,
    step,
    cleared,
    tribulation,
    pool,
    classId,
    maxHp,
    hp,
    mp,
    maxMp,
    retreats,
    maxRetreats,
    used,
    mods: readMods(read, own(read, session, 'mods')),
    synergies: readSynergies(read, own(read, session, 'synergies')),
    weapons: readStrings(read, own(read, run, 'weapons')),
    blessings: readStrings(read, own(read, run, 'blessings')),
    choices,
    room,
    offer,
  });
}

// Only this reader can mark a frozen copy as normalized. A string property
// on a snapshot or its prototype must never bypass the own-property checks.
export function readAbyssAdvisorView(input) {
  try {
    if (normalizedViews.has(input) || input === EMPTY_VIEW) return input;
    if (!isRecord(input)) return EMPTY_VIEW;
    const read = ownReader();
    let session = own(read, input, 'session');
    if (session === undefined)
      session = own(read, own(read, input, 'state'), 'session');
    if (session === undefined)
      session = own(read, own(read, input, 'info'), 'session', input);
    const view = normalizeSession(read, session, input);
    if (!view) return EMPTY_VIEW;
    normalizedViews.add(view);
    return view;
  } catch {
    return EMPTY_VIEW;
  }
}

export const abyssAdvisorView = readAbyssAdvisorView;
export const readAbyssView = readAbyssAdvisorView;

// Only a delivered setup identifies the random waves. Run.setup always
// starts a boss room with one boss, even when Run.Public hides its setup.
function threatFor(view, roomKind, current) {
  const pool = ABYSS_POOLS[view.pool];
  const setup = view.room?.setup;
  const hpPct = setup?.hpPct ?? current.hpPct;
  const dmgPct = setup?.dmgPct ?? current.dmgPct;
  const boss = roomKind === 'boss';
  const exact = boss || !!setup;
  const elite = roomKind === 'elite' || view.choices.includes('elite');
  const candidates = elite ? [...pool.foes, pool.elite] : pool.foes;
  const groups =
    setup?.groups ??
    (boss
      ? [{ id: pool.boss, n: 1 }]
      : candidates.map((id) => ({ id, n: null })));
  const enemies = groups.map(({ id, n }) => {
    const { ai, hp } = content.foes[id];
    return Object.freeze({
      id,
      ai,
      n,
      hp: n === null ? null : hp * n,
      // The engine rounds each individual foe before summing the wave.
      scaledHp:
        n === null ? null : Math.max(1, Math.trunc((hp * hpPct) / 100)) * n,
    });
  });
  const ranged = enemies.filter(({ ai }) => ai === 'shoot' || ai === 'turret');
  const chargers = enemies.filter(
    ({ ai }) => ai === 'charge' || ai === 'chase',
  );
  return Object.freeze({
    level: roomKind ?? 'pool',
    hpPct,
    dmgPct,
    exact,
    enemyCount: exact ? enemies.reduce((sum, item) => sum + item.n, 0) : null,
    ranged: exact ? ranged.reduce((sum, item) => sum + item.n, 0) : null,
    chargers: exact ? chargers.reduce((sum, item) => sum + item.n, 0) : null,
    enemies: Object.freeze(enemies),
  });
}

function countersFor(threat, view) {
  const counters = [];
  if (threat.enemies.some(({ ai }) => ai === 'shoot' || ai === 'turret'))
    counters.push(Object.freeze({ key: 'projectiles', value: threat.ranged }));
  if (threat.enemies.some(({ ai }) => ai === 'charge' || ai === 'chase'))
    counters.push(Object.freeze({ key: 'rush', value: threat.chargers }));
  if (threat.level === 'boss')
    counters.push(Object.freeze({ key: 'boss', value: view.retreats }));
  if (view.mods.ward)
    counters.push(Object.freeze({ key: 'defense', value: view.mods.ward }));
  if (!counters.length || view.mods.speed)
    counters.push(
      Object.freeze({ key: 'spacing', value: view.mods.speed ?? 0 }),
    );
  return Object.freeze(counters);
}

function strategyFor(view, threat) {
  if (view.offer) return 'sustain';
  if (threat.level === 'boss') return 'boss';
  if (
    !view.room &&
    view.hp * 100 < view.maxHp * 45 &&
    (view.choices.includes('rest') || view.choices.includes('altar'))
  )
    return 'recover';
  if (!threat.exact) return 'steady';
  if (threat.ranged > threat.chargers) return 'projectiles';
  return threat.chargers > 0 ? 'rush' : 'steady';
}

export function deriveAbyssAdvisor(input) {
  const view = readAbyssAdvisorView(input);
  if (!view.valid) return EMPTY_REPORT;
  let roomKind = view.room?.kind ?? null;
  if (!view.room && !view.offer) {
    if (view.step === TOTAL_STEPS - 1) roomKind = 'boss';
    else if (view.choices.length === 1) roomKind = view.choices[0];
  }
  const floors = view.floor - 1;
  const current = simulateRiftLoot(view.cleared, floors, view.tribulation);
  // Before the boss step, intervening fights change the number of clears.
  const onBoss =
    roomKind === 'boss' && view.cleared < MAX_CLEARED
      ? simulateRiftLoot(view.cleared + 1, floors + 1, view.tribulation)
      : null;
  const threat = threatFor(view, roomKind, current);
  const key = strategyFor(view, threat);
  const strategy = Object.freeze({ key, kind: key });
  return Object.freeze({
    __abyssAdvisorReport: true,
    state: view.room ? 'in_room' : view.offer ? 'offer' : 'ready',
    valid: true,
    hasSnapshot: true,
    hasSession: true,
    floor: view.floor,
    step: view.step,
    stepNumber: view.step + 1,
    totalSteps: TOTAL_STEPS,
    pool: view.pool,
    classId: view.classId,
    roomKind,
    room: view.room,
    threat,
    counters: countersFor(threat, view),
    affixes: Object.freeze(
      Object.entries(view.mods).map(([key, value]) =>
        Object.freeze({ key, value }),
      ),
    ),
    synergies: view.synergies,
    rewards: Object.freeze({ current, onBoss, floors, cleared: view.cleared }),
    strategy,
    recommendation: strategy,
  });
}

export const deriveAbyssAdvisorReport = deriveAbyssAdvisor;
export const deriveAbyssReport = deriveAbyssAdvisor;
