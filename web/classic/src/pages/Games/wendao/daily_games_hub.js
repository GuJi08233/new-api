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
// 抽屉内的卡片挂在 Portal，只有舞台内的卡片才使用 KeepAliveStage 的 anchor。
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
  }),
  game('vein_breath', 'games.wendao.veinBreath.title', {
    part: 'world',
    view: 'meditation',
  }),
  game('talisman_seal', 'games.wendao.talismanSeal.title', {
    part: 'world',
    view: 'arms',
  }),

  game('jade_sort', 'games.wendao.jadeSort.title', {
    part: 'cave',
    view: 'rooms',
    anchor: 'cv-jade',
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
  game(
    'realm_compass',
    'wendao.realmCompass.title',
    { part: 'journey', tab: 'map', anchor: 'wd-compass' },
    'hero',
  ),
  game('tower_seal', 'games.wendao.towerSeal.title', {
    part: 'journey',
    tab: 'tower',
  }),
  game('tribulation_ward', 'games.wendao.tribulationWard.title', {
    part: 'journey',
    tab: 'hero',
  }),
  game('sword_stance', 'games.wendao.swordStance.title', {
    part: 'journey',
    tab: 'doufa',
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
    let fields = cache.get(record);
    if (!fields) {
      fields = new Map();
      cache.set(record, fields);
    }
    if (fields.has(key)) return fields.get(key);
    let value = invalid;
    try {
      const proto = Object.getPrototypeOf(record);
      if (
        (proto === null || proto === Object.prototype) &&
        !Array.isArray(record)
      ) {
        const field = Object.getOwnPropertyDescriptor(record, key);
        if (!field) value = missing;
        else if (Object.hasOwn(field, 'value')) value = field.value;
      }
    } catch {
      // 已撤销的代理或无法检查的属性只影响所在快照。
    }
    fields.set(key, value);
    return value;
  };
}

function currentView(read, state, source, day) {
  const slice = read(state, source + 'State');
  const loaded = read(slice, 'loaded');
  if (loaded !== missing && loaded !== true) return null;
  const view = read(slice, source);
  if (hubUtcDay(read(view, 'now')) !== day) return null;
  if (source === 'sect' && read(view, 'founded') !== true) return null;
  return view;
}

// 日期严格比较服务端 UTC 日键，不解析可能被 Date 自动纠正的非法日期。
// 累计印记、试探次数和是否解出均不能证明已结算。
function dailyGameStatus(read, board, today, midnight) {
  if (read(board, 'day') !== today) return 'unknown';
  const stale = read(board, 'clock_stale');
  if (stale !== missing && stale !== false) return 'unknown';
  const reset = read(board, 'reset_at');
  if (reset !== missing && reset !== midnight) return 'unknown';
  const done = read(board, 'done');
  if (typeof done !== 'boolean') return 'unknown';
  return done ? 'done' : 'pending';
}

// HeroView 与宗门 View 只公开八种日盘。其他卡片独立读盘，保留待查看。
export function deriveDailyGamesHub(state, day) {
  const read = snapshotReader();
  const today =
    Number.isSafeInteger(day) && day >= 0 && day <= lastDay
      ? new Date(day * 86400000).toISOString().slice(0, 10)
      : null;
  const views = today && {
    hero: currentView(read, state, 'hero', day),
    sect: currentView(read, state, 'sect', day),
  };
  let known = 0;
  let completed = 0;
  const games = dailyGames.map((entry) => {
    const view = entry.source && views?.[entry.source];
    const status = view
      ? dailyGameStatus(read, read(view, entry.id), today, (day + 1) * 86400)
      : 'unknown';
    if (status !== 'unknown') known++;
    if (status === 'done') completed++;
    return { ...entry, status };
  });
  const go = read(state, 'go');
  return { games, known, completed, go: typeof go === 'function' ? go : null };
}
