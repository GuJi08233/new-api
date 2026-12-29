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

// 目录按入口归类，id 与 Receipt 的 JSON 标识一致。斗法练习由历练打开。
// Portal 内由目标 PhoneSheet 定位 sheetAnchor，舞台内由 KeepAliveStage 定位 anchor。
function game(id, title, target, source = null) {
  return Object.freeze({
    id,
    title,
    section: id === 'sword_stance' ? 'doufa' : target.part,
    target: Object.freeze(target),
    source,
  });
}

export const dailyGames = Object.freeze([
  game(
    'star_observatory',
    'wendao.starObservatory.title',
    { part: 'world', anchor: 'wd-observatory' },
    'hero',
  ),
  game(
    'stele_cipher',
    'wendao.steleCipher.title',
    { part: 'world', anchor: 'wd-stele' },
    'hero',
  ),
  game('qi_slide', 'games.wendao.qiSlide.title', {
    part: 'world',
    anchor: 'cv-qi-slide',
  }),
  game('lantern_hall', 'games.wendao.lanternHall.title', {
    part: 'world',
    anchor: 'wd-lantern',
  }),
  game('heart_lamp', 'games.wendao.heartLamp.title', {
    part: 'world',
    view: 'meditation',
    sheetId: 'world-meditation',
    sheetAnchor: 'wd-lamp',
  }),
  game('vein_breath', 'games.wendao.veinBreath.title', {
    part: 'world',
    view: 'meditation',
    sheetId: 'world-meditation',
    sheetAnchor: 'wd-breath',
  }),
  game('talisman_seal', 'games.wendao.talismanSeal.title', {
    part: 'world',
    view: 'arms',
    sheetId: 'world-arms',
    sheetAnchor: 'wd-seal',
  }),

  game('jade_sort', 'games.wendao.jadeSort.title', {
    part: 'cave',
    view: 'rooms',
    anchor: 'cv-jade',
  }),
  game('rune_sum', 'games.wendao.runeSum.title', {
    part: 'cave',
    view: 'rooms',
    anchor: 'cv-rune-sum',
  }),
  game('yin_yang_flip', '阴阳斜翻', {
    part: 'cave',
    view: 'rooms',
    anchor: 'cv-flip',
  }),
  game('spirit_graft', 'games.wendao.spiritGraft.title', {
    part: 'cave',
    view: 'rooms',
    anchor: 'wd-graft',
  }),
  game(
    'pill_refine',
    'games.wendao.pillRefine.title',
    { part: 'cave', view: 'furnace', anchor: 'wd-pill-refine' },
    'hero',
  ),
  game('pill_balance', 'games.wendao.pillBalance.title', {
    part: 'cave',
    view: 'furnace',
    anchor: 'cv-balance',
  }),
  game(
    'forge_temper',
    'wendao.forgeTemper.title',
    { part: 'cave', view: 'forge', anchor: 'wd-temper' },
    'hero',
  ),
  game('beast_lure', 'games.wendao.beastLure.title', {
    part: 'cave',
    view: 'beasts',
    anchor: 'wd-lure',
  }),
  game('meridian_flow', 'games.wendao.meridianFlow.title', {
    part: 'cave',
    view: 'meridian',
    anchor: 'wd-flow',
  }),

  game('bell_chime', 'games.wendao.bellChime.title', {
    part: 'sect',
    tab: 'overview',
    anchor: 'sc-bell-chime',
  }),
  game('rune_nonogram', 'games.wendao.runeNonogram.title', {
    part: 'sect',
    tab: 'overview',
    anchor: 'sc-rune',
  }),
  game('array_align', 'games.wendao.arrayAlign.title', {
    part: 'sect',
    tab: 'overview',
    anchor: 'sc-array-align',
  }),
  game(
    'garden_brew',
    'wendao.gardenBrew.title',
    { part: 'sect', tab: 'garden', anchor: 'sc-brew' },
    'sect',
  ),
  game('lotus_balance', 'games.wendao.lotusBalance.title', {
    part: 'sect',
    tab: 'garden',
    anchor: 'sc-lotus',
  }),
  game(
    'market_appraise',
    'wendao.marketAppraise.title',
    { part: 'sect', tab: 'market', anchor: 'sc-appraise' },
    'sect',
  ),
  game('arena_drill', 'games.wendao.arenaDrill.title', {
    part: 'sect',
    tab: 'arena',
    anchor: 'sc-drill',
  }),

  game(
    'relic_dig',
    'games.wendao.relicDig.title',
    { part: 'journey', tab: 'map', anchor: 'wd-relic' },
    'hero',
  ),
  game('four_palace', 'games.wendao.fourPalace.title', {
    part: 'journey',
    tab: 'map',
    anchor: 'jn-palace',
  }),
  game('peak_sight', 'games.wendao.peakSight.title', {
    part: 'journey',
    tab: 'map',
    anchor: 'jn-peak',
  }),
  game(
    'realm_compass',
    'wendao.realmCompass.title',
    { part: 'journey', tab: 'map', anchor: 'wd-compass' },
    'hero',
  ),
  game('tower_seal', 'games.wendao.towerSeal.title', {
    part: 'journey',
    tab: 'tower',
    sheetId: 'journey-tower',
    sheetAnchor: 'wd-tseal',
  }),
  game('tribulation_ward', 'games.wendao.tribulationWard.title', {
    part: 'journey',
    tab: 'hero',
    sheetId: 'hero',
    sheetAnchor: 'wd-ward',
  }),
  game('sword_stance', 'games.wendao.swordStance.title', {
    part: 'journey',
    tab: 'doufa',
    sheetId: 'journey-practice',
    sheetAnchor: 'df-sword',
  }),
]);

const lastDay = Date.UTC(9999, 11, 31) / 86400000;

export function hubUtcDay(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds < 0) return null;
  const day = Math.floor(seconds / 86400);
  return day <= lastDay ? day : null;
}

const missing = Symbol('missing');
const invalid = Symbol('invalid');

// 同一对象可能被多个入口引用。缺省、访问器和读取失败也缓存，绝不回读原对象。
function snapshotReader() {
  const cache = new WeakMap();
  return (record, key) => {
    if (!record || typeof record !== 'object' || record === Object.prototype)
      return invalid;
    let snapshot = cache.get(record);
    if (!snapshot) {
      snapshot = invalid;
      try {
        const array = Array.isArray(record);
        const proto = Object.getPrototypeOf(record);
        if (array || proto === null || proto === Object.prototype)
          snapshot = { array, fields: new Map() };
      } catch {
        // 撤销的代理或无法确认类型的对象不参与本次派生。
      }
      cache.set(record, snapshot);
    }
    // 数组只检查操作次数，不遍历盘面或读取答案、奖励。
    if (snapshot === invalid || snapshot.array !== (key === 'length'))
      return invalid;
    const { fields } = snapshot;
    if (fields.has(key)) return fields.get(key);
    let value = invalid;
    try {
      const field = Object.getOwnPropertyDescriptor(record, key);
      if (!field) value = missing;
      else if (Object.hasOwn(field, 'value')) value = field.value;
    } catch {
      // 不重试无法检查的属性。
    }
    fields.set(key, value);
    return value;
  };
}

function currentClock(read, record, midnight) {
  const stale = read(record, 'clock_stale');
  if (stale !== missing && stale !== false) return false;
  const reset = read(record, 'reset_at');
  return reset === missing || reset === midnight;
}

function currentView(read, state, source, day, midnight) {
  const slice = read(state, source + 'State');
  const loaded = read(slice, 'loaded');
  if (loaded !== missing && loaded !== true) return null;
  const view = read(slice, source);
  if (hubUtcDay(read(view, 'now')) !== day) return null;
  if (!currentClock(read, view, midnight)) return null;
  if (source === 'sect' && read(view, 'founded') !== true) return null;
  return view;
}

function moveCount(read, board, key, limit) {
  const moves = read(board, key);
  if (moves === missing) return missing;
  const n = read(moves, 'length');
  return Number.isSafeInteger(n) && n >= 0 && n <= limit ? n : invalid;
}

// 精简快照只需 day 和 done。若提供了更多进度字段，只用于排除与结算规则
// 矛盾的记录。试探次数、累计印记和是否解出都不能代替 done。
function consistentProgress(read, board, id, done) {
  const full = read(board, 'full');
  if (full !== missing && typeof full !== 'boolean') return false;
  // 两种炼丹视图始终反映库存，其余六种只在尚未结算时返回 full。
  if (done && full === true && id !== 'garden_brew' && id !== 'pill_refine')
    return false;

  if (id === 'relic_dig') {
    const probes = moveCount(read, board, 'probes', 3);
    if (probes === invalid) return false;
    const traps = read(board, 'traps_hit');
    return (
      traps === missing ||
      (Number.isInteger(traps) &&
        traps >= 0 &&
        traps <= 2 &&
        (probes === missing || traps <= probes))
    );
  }
  const count = read(
    board,
    id === 'garden_brew' || id === 'market_appraise' ? 'count' : 'solves',
  );
  if (count !== missing && (!Number.isSafeInteger(count) || count < 0))
    return false;

  if (id === 'forge_temper') {
    const steps = moveCount(read, board, 'steps', 3);
    return steps === missing || (steps !== invalid && done === (steps === 3));
  }
  if (id === 'pill_refine' || id === 'market_appraise')
    return moveCount(read, board, 'probes', 2) !== invalid;

  // 观星、古碑、罗盘和灵丹调和均在解出或第四次尝试后结算。
  const n = moveCount(read, board, 'attempts', 4);
  if (n === invalid || (done && n === 0)) return false;
  const stars = id === 'star_observatory';
  const result = read(board, stars ? 'hits' : 'solved');
  if (result === missing) return n === missing;
  if (stars) {
    if (
      !Number.isInteger(result) ||
      result < 0 ||
      result > 3 ||
      (n !== missing && result > n)
    )
      return false;
  } else if (typeof result !== 'boolean') return false;
  const solved = stars ? result === 3 : result;
  return n === missing ? !solved || done : done === (solved || n === 4);
}

// 日期严格比较服务端 UTC 日键，不解析可能被 Date 自动纠正的非法日期。
function dailyGameStatus(read, board, id, today, midnight) {
  if (read(board, 'day') !== today || !currentClock(read, board, midnight))
    return 'unknown';
  const done = read(board, 'done');
  if (typeof done !== 'boolean' || !consistentProgress(read, board, id, done))
    return 'unknown';
  return done ? 'done' : 'pending';
}

// HeroView 与宗门 View 只公开八种日盘。其他卡片独立读盘，保留待查看。
export function deriveDailyGamesHub(state, day) {
  const read = snapshotReader();
  const today =
    Number.isSafeInteger(day) && day >= 0 && day <= lastDay
      ? new Date(day * 86400000).toISOString().slice(0, 10)
      : null;
  const midnight = today && (day + 1) * 86400;
  const views = today && {
    hero: currentView(read, state, 'hero', day, midnight),
    sect: currentView(read, state, 'sect', day, midnight),
  };
  let known = 0;
  let completed = 0;
  const games = dailyGames.map((entry) => {
    const view = entry.source && views?.[entry.source];
    const status = view
      ? dailyGameStatus(read, read(view, entry.id), entry.id, today, midnight)
      : 'unknown';
    if (status !== 'unknown') known++;
    if (status === 'done') completed++;
    return { ...entry, status };
  });
  const go = read(state, 'go');
  return { games, known, completed, go: typeof go === 'function' ? go : null };
}
