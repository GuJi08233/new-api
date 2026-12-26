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

// The constants and formula below mirror pkg/wendao/{content,hero,meditation,tide}.go.
// This module only reads an already-rendered HeroView/MeditationView. It never
// advances time, fetches data, or mutates the save.
export const BASE_EXP_PER_HOUR = 50;
export const MAX_REALM = 6;
export const MAX_LAYER = 9;
export const OFFLINE_CAP_SECONDS = 12 * 60 * 60;
export const OFFLINE_CAP_HOURS = OFFLINE_CAP_SECONDS / 3600;
export const MEDITATION_REGION_BONUSES = Object.freeze([
  65, 70, 75, 80, 85, 95,
]);
export const REALM_EXP = Object.freeze([1, 4, 16, 70, 300, 1200, 4500]);

const EMPTY = Object.freeze({});
const SOURCE_KEYS = [
  'array',
  'quiet',
  'sect',
  'meridian',
  'meridian_resonance',
];
const MERIDIANS = [
  'ren',
  'du',
  'chong',
  'dai',
  'yangqiao',
  'yinqiao',
  'yangwei',
  'yinwei',
];
const TIDES = [
  'star_surge',
  'alchemy_flame',
  'jade_rain',
  'iron_vein',
  'sword_wind',
  'beast_harmony',
];
const CULTIVATION_LOTS = [0, 10, 18, 28];
const STAR_SURGE_PCT = 15;
const HOURS_PER_DAY = 24;
const CULTIVATION_PCT_PER_LEVEL = 6; // arrayCultivate and quietCultivate
const MAX_ARRAY_LEVEL = 10;
const MAX_ROOM_LEVEL = 14;
const BEAST_KINDS = ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'];

const isRecord = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max ? value : null;
const level = (value, max) => integer(value, 0, max) ?? 0;
const bounded = (rows, limit) =>
  Array.isArray(rows) ? rows.slice(0, limit) : [];
const rateValue = (value) =>
  Number.isFinite(value) &&
  value >= 0 &&
  value <= Number.MAX_SAFE_INTEGER / OFFLINE_CAP_SECONDS
    ? value
    : null;

function expNeed(realm, layer) {
  return Math.round(100 * REALM_EXP[realm] * (1 + 0.2 * (layer - 1)));
}

// Only the Ren/Du pair and the full cycle affect cultivation. A grand
// resonance replaces its nascent bonus (meridian_resonance.go).
function resonancePct(levels) {
  const pair = Math.min(level(levels?.ren, 3), level(levels?.du, 3));
  if (!pair) return 0;
  const cycle = Math.min(...MERIDIANS.map((id) => level(levels?.[id], 3)));
  return (pair === 3 ? 10 : 5) + (cycle === 3 ? 10 : cycle ? 5 : 0);
}

function beastBondPct(hero) {
  const reported =
    hero.beast_bonds?.summary?.cultivate_pct ??
    hero.sheet?.beast_bond?.summary?.cultivate_pct ??
    hero.beast_bond?.summary?.cultivate_pct;
  // The full set always includes the trio. Awakening adds another 3%.
  if (reported != null)
    return [2, 3, 5, 7, 10].includes(reported) ? reported : 0;
  // Older saves may have hatched beasts but no summary. The permanent
  // collection does not participate in beast_bonds.go's current bonuses.
  const kinds = new Set();
  let awakened = false;
  for (const beast of bounded(hero.beasts, BEAST_KINDS.length)) {
    if (!BEAST_KINDS.includes(beast?.kind) || (beast.hatch ?? 0) !== 0)
      continue;
    kinds.add(beast.kind);
    if (level(beast.awaken, 3)) awakened = true;
  }
  const trio = kinds.has('baihu') && kinds.has('lu') && kinds.has('gui');
  const full = trio && kinds.has('que') && kinds.has('yuan');
  return (trio ? 2 : 0) + (full ? 5 : 0) + (awakened ? 3 : 0);
}

function divinationPct(hero) {
  const lot = hero.divination;
  if (lot?.blessing !== 'cultivate') return 0;
  // The travel summary refreshes TideView but may retain an older DivinationView.
  if (hero.tide?.day && lot.day && hero.tide.day !== lot.day) return 0;
  if (lot.lot != null) return CULTIVATION_LOTS[level(lot.lot, 3)];
  return CULTIVATION_LOTS.includes(lot.bonus) ? lot.bonus : 0;
}

function roomOrArrayPct(reported, fallbackLevel, maxLevel) {
  const step = CULTIVATION_PCT_PER_LEVEL;
  if (reported == null) return level(fallbackLevel, maxLevel) * step;
  const pct = level(reported, step * maxLevel);
  return pct % step === 0 ? pct : 0;
}

function sourceParts({ hero, sect, active }) {
  // StatSheet.Rate has two fixed entries and at most five additive ones.
  // Treat each independently so a partial sheet cannot mask the other views.
  const sheet = bounded(hero.sheet?.rate, 2 + SOURCE_KEYS.length);
  const parts = {};
  for (const key of SOURCE_KEYS) {
    parts[key] = sheet.find((item) => item?.key === key)?.n;
  }
  const buildings = bounded(sect?.buildings, 6); // content.go BuildingOrder
  const array = buildings.find((item) => item?.key === 'array');
  const levels =
    hero.meridians ??
    hero.meridian_summary?.levels ??
    hero.sheet?.meridian?.levels;
  const yinwei =
    parts.meridian ??
    hero.meridian_summary?.cultivate_pct ??
    hero.sheet?.meridian?.cultivate_pct ??
    level(levels?.yinwei, 3) * 10;
  const resonance =
    parts.meridian_resonance ??
    active?.resonance_pct ??
    hero.meridian_resonance?.summary?.cultivate_pct ??
    hero.sheet?.meridian_resonance?.summary?.cultivate_pct ??
    resonancePct(levels);
  return {
    array: roomOrArrayPct(parts.array, array?.level, MAX_ARRAY_LEVEL),
    quiet: roomOrArrayPct(parts.quiet, hero.cave?.quiet, MAX_ROOM_LEVEL),
    sect:
      (parts.sect ?? (hero.path?.sect === 'taixu' ? 20 : 0)) === 20 ? 20 : 0,
    meridian: [10, 20, 30].includes(yinwei) ? yinwei : 0,
    meridian_resonance: [5, 10, 15, 20].includes(resonance) ? resonance : 0,
  };
}

// Hero.tick keeps just the last twelve hours and splits them at server-local
// midnight. Never infer that boundary from the browser's timezone.
function cultivationForecast(
  rate,
  coreRate,
  veinFactor,
  tideKey,
  secondsToReset,
) {
  const index = TIDES.indexOf(tideKey);
  const seconds = integer(secondsToReset, 1, HOURS_PER_DAY * 3600);
  if (!rate || !seconds || index < 0) {
    return { rate, gain: (rate * OFFLINE_CAP_SECONDS) / 3600 };
  }

  // Project a single six-day cycle starting tomorrow. The current lot
  // expires at the first reset. No future divinations are assumed.
  const cycle = TIDES.map((_, offset) => {
    const key = TIDES[(index + 1 + offset) % TIDES.length];
    const factor = key === 'star_surge' ? 1 + STAR_SURGE_PCT / 100 : 1;
    return coreRate * factor * veinFactor;
  });
  const firstGain = (rate * seconds) / 3600;
  const gain =
    seconds < OFFLINE_CAP_SECONDS
      ? firstGain + (cycle[0] * (OFFLINE_CAP_SECONDS - seconds)) / 3600
      : (rate * OFFLINE_CAP_SECONDS) / 3600;
  return { rate, gain, seconds, firstGain, cycle };
}

function hoursFor(gap, forecast) {
  const { rate, seconds, firstGain, cycle } = forecast;
  if (gap == null || rate <= 0) return null;
  let hours = gap / rate;
  if (cycle && gap > firstGain) {
    // ETA is cultivation time across settlements. Skip entire periods in
    // constant time, then inspect at most one rotation, even for tiny rates.
    const perCycle = cycle.reduce(
      (sum, daily) => sum + daily * HOURS_PER_DAY,
      0,
    );
    const periods = Math.floor((gap - firstGain) / perCycle);
    if (!Number.isSafeInteger(periods)) return null;
    let remaining = gap - firstGain - periods * perCycle;
    hours = seconds / 3600 + periods * cycle.length * HOURS_PER_DAY;
    for (const daily of cycle) {
      if (remaining <= 0) break;
      hours += Math.min(HOURS_PER_DAY, remaining / daily);
      remaining -= daily * HOURS_PER_DAY;
    }
  }
  return Number.isFinite(hours) && hours <= Number.MAX_SAFE_INTEGER
    ? hours
    : null;
}

function breakthroughPlan(hero, realm, layer, forecast) {
  const need = realm == null || layer == null ? null : expNeed(realm, layer);
  const maxed = realm === MAX_REALM;
  const lastLayer = layer === MAX_LAYER;
  // addExp rolls full lower layers forward. Invalid or missing progress
  // must not be interpreted as zero or promoted to a full ninth layer.
  const raw =
    hero.exp === undefined && lastLayer && hero.bottleneck === true
      ? need
      : hero.exp;
  const known =
    need != null &&
    Number.isFinite(raw) &&
    raw >= 0 &&
    (raw < need || (lastLayer && raw === need));
  const exp = known ? raw : null;
  const gap = known ? need - exp : null;
  let capacity = gap;
  if (known) {
    for (let next = layer + 1; next <= MAX_LAYER; next++) {
      capacity += expNeed(realm, next);
    }
  }
  const hours = hoursFor(gap, forecast);
  return {
    known,
    maxed,
    capacity,
    bottleneck: lastLayer && gap === 0,
    current: { realm, layer, exp, need, gap, hours },
    nextLayer: {
      need: known && !lastLayer ? expNeed(realm, layer + 1) : null,
      gap: lastLayer ? null : gap,
      hours: lastLayer ? null : hours,
    },
    nextRealm: {
      need: known && !maxed ? expNeed(realm, MAX_LAYER) : null,
      gap: maxed ? null : capacity,
      hours: maxed ? null : hoursFor(capacity, forecast),
    },
  };
}

export function isTravelActive(travel) {
  if (!isRecord(travel)) return travel === true;
  if (
    'active' in travel ||
    Array.isArray(travel.rates) ||
    Array.isArray(travel.available)
  )
    return Boolean(travel.active);
  return (
    travel.region != null ||
    travel.token != null ||
    travel.started != null ||
    travel.elapsed != null ||
    travel.started_at != null ||
    travel.at != null
  );
}

// A world envelope (including an idle one) takes precedence over the
// corresponding progress embedded in a compact HeroView.
export function meditationAdvisorView(input) {
  const source = isRecord(input) ? input : EMPTY;
  const hero =
    'hero' in source ? (isRecord(source.hero) ? source.hero : EMPTY) : source;
  const meditation = source.meditation ?? hero.meditation ?? EMPTY;
  const progress =
    isRecord(meditation) && 'region' in meditation
      ? meditation
      : meditation.active;
  return {
    hero,
    meditation,
    active: isRecord(progress) ? progress : null,
    region: source.region,
    sect: source.sect,
    travel: source.travel ?? hero.travel,
    secondsToReset: source.secondsToReset,
  };
}

export function deriveMeditationAdvisor(input) {
  const view = meditationAdvisorView(input);
  const { hero, meditation, active, travel } = view;
  const region = integer(
    active ? active.region : view.region,
    0,
    MEDITATION_REGION_BONUSES.length - 1,
  );
  const realm = integer(hero.realm, 0, MAX_REALM);
  const layer = integer(hero.layer, 1, MAX_LAYER);
  const realmFactor = realm == null ? 0 : 2 ** realm;
  const parts = sourceParts(view);
  const additivePct = SOURCE_KEYS.reduce((sum, key) => sum + parts[key], 0);
  const beastPct = beastBondPct(hero);
  const tideKey = (hero.tide?.tide ?? hero.tide)?.key;
  const tidePct = tideKey === 'star_surge' ? STAR_SURGE_PCT : 0;
  const omenPct = divinationPct(hero);
  const veinPct = MEDITATION_REGION_BONUSES[region] ?? 0;

  // Match Hero.CultivateRate's float64 operation order. Sect manuals,
  // officials and Grand Array affect disciples. Pills grant instant gains.
  const step = CULTIVATION_PCT_PER_LEVEL;
  const bonus =
    (step / 100) * (parts.array / step) +
    (step / 100) * (parts.quiet / step) +
    parts.sect / 100 +
    parts.meridian / 100 +
    parts.meridian_resonance / 100;
  const coreRate =
    BASE_EXP_PER_HOUR * realmFactor * (1 + bonus) * (1 + beastPct / 100);
  const dailyFactor = 1 + (tidePct + omenPct) / 100;
  const veinFactor = 1 + veinPct / 100;
  const heroRate = rateValue(hero.rate);
  const idleRate = !active && !hero.meditation ? heroRate : null;
  const baseRate =
    rateValue(active?.base_rate) ?? idleRate ?? coreRate * dailyFactor;
  const regionRate =
    region != null && Array.isArray(meditation.rates)
      ? rateValue(meditation.rates[region])
      : null;
  const reportedRate =
    rateValue(active?.rate) ?? regionRate ?? (active ? heroRate : null);
  const traveling = isTravelActive(travel);
  const rate =
    traveling || realm == null ? 0 : (reportedRate ?? baseRate * veinFactor);
  // An authoritative rate can include sources omitted from a compact sheet.
  const dailyCore =
    rate === coreRate * dailyFactor * veinFactor
      ? coreRate
      : rate / veinFactor / dailyFactor;
  const forecast = cultivationForecast(
    rate,
    dailyCore,
    veinFactor,
    tideKey,
    view.secondsToReset,
  );
  const plan = breakthroughPlan(hero, realm, layer, forecast);
  const capExp = Math.min(forecast.gain, plan.capacity ?? 0);
  const nextGap = plan.current.gap;
  const nearCap = nextGap > 0 && nextGap <= capExp;
  const offline = {
    capHours: OFFLINE_CAP_HOURS,
    capSeconds: OFFLINE_CAP_SECONDS,
    capExp,
    capStone: 0,
    nearCap,
    remainingAfterCap: nextGap == null ? null : Math.max(0, nextGap - capExp),
    warning: nearCap,
  };
  const sources = [
    {
      key: 'base',
      kind: 'base',
      value: BASE_EXP_PER_HOUR,
      pct: 0,
      active: realm != null,
    },
    {
      key: 'realm',
      kind: 'factor',
      value: realmFactor,
      pct: realm == null ? 0 : (realmFactor - 1) * 100,
      active: realm != null,
    },
  ];
  for (const [key, pct] of Object.entries({
    ...parts,
    beast_bond: beastPct,
    tide: tidePct,
    divination: omenPct,
    meditation: veinPct,
  })) {
    sources.push({
      key,
      kind: SOURCE_KEYS.includes(key) ? 'additive' : 'multiplier',
      value: pct,
      pct,
      active: pct > 0,
    });
  }
  return {
    valid: realm != null,
    region,
    realm,
    layer,
    exp: plan.current.exp,
    need: plan.current.need,
    active: Boolean(active),
    traveling,
    available: region == null ? null : (meditation.available?.[region] ?? null),
    rate,
    ratePerHour: rate,
    ratePerMinute: rate / 60,
    expPerHour: rate,
    expPerMinute: rate / 60,
    stonePerHour: 0,
    stonePerMinute: 0,
    spiritStonePerHour: 0,
    spiritStonePerMinute: 0,
    baseRate,
    meditationBonusPct: veinPct,
    tideBonusPct: tidePct,
    divinationBonusPct: omenPct,
    beastBondBonusPct: beastPct,
    additiveBonusPct: additivePct,
    sources,
    offline,
    breakthrough: plan,
    current: plan.current,
    nextLayer: plan.nextLayer,
    nextRealm: plan.nextRealm,
    noSpiritStoneYield: true,
    incomplete: !plan.known,
  };
}
