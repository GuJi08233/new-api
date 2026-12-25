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

import { useContext, useEffect, useState } from 'react';
import { UserContext } from '../../../context/User';
import { GAME_SECTIONS } from '../../../constants/game.constants';
import { readGameStorage, writeGameStorage } from './gameStorage';

// 客户端个人游戏成就、连续打卡与每日推荐挑战进度：按账号隔离存于浏览器 localStorage，
// 纯客户端趣味激励，不改动任何服务端结算规则或游戏币账本。
const STORAGE_PREFIX = 'game-meta-progress:v1:';
export const ACHIEVEMENT_UNLOCK_EVENT = 'game-achievement-unlock';
const PROGRESS_CHANGE_EVENT = 'game-meta-progress-change';
const STORAGE_ERROR_EVENT = 'game-meta-storage-error';
const RESULT_HISTORY_LIMIT = 128;
const localResultIds = new WeakMap();

// 记录当前活跃账号，便于非组件工具函数(playSkillFeedback/playWagerFeedback)在结算时直接记入当前账号进度。
let activeUserId = 0;

export function setActiveGameUserId(userId) {
  const id = Number(userId) || 0;
  if (id >= 0) activeUserId = id;
}

export function localDayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// 仅用 UTC 做日期字符串的日历运算，不把服务器的午夜转换成浏览器所在时区。
function shiftDay(day, offset) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

let calendar = null;

export function setGameCalendar(data, receivedAt = Date.now()) {
  const day = data?.game_day;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    shiftDay(day, 0) !== day
  ) {
    calendar = null;
    return;
  }
  const remaining = data.day_ends_at - data.server_time;
  calendar = {
    day,
    endsAt: remaining > 0 ? receivedAt + remaining * 1000 : Infinity,
  };
}

export function getGameDay(now = new Date()) {
  if (!calendar) return { day: localDayKey(now), authoritative: false };
  if (now.getTime() < calendar.endsAt) {
    return { day: calendar.day, authoritative: true };
  }
  // 已打开的对局可能跨过服务端午夜。收到新日历前从已知的日切时刻推算。
  const elapsed = now.getTime() - calendar.endsAt;
  return {
    day: shiftDay(calendar.day, 1 + Math.floor(elapsed / 86400000)),
    authoritative: false,
  };
}

function emptyProgress() {
  return {
    version: 1,
    processedResultIds: [],
    streakDays: 0,
    lastPlayDate: '',
    playedGames: [],
    todayDate: '',
    todayPlayed: [],
    dailyTargets: [],
    wins: 0,
    winStreak: 0,
    bestWinStreak: 0,
    bigWins: 0,
    jackpots: 0,
    bestRecords: 0,
    favoritesCount: 0,
    wendaoVisited: false,
    dailyTrios: 0,
    unlocked: {},
  };
}

function storageKey(userId) {
  return `${STORAGE_PREFIX}${userId || 0}`;
}

function readProgressState(userId) {
  const { value, error } = readGameStorage(storageKey(userId));
  const progress = emptyProgress();
  if (value === null) return { progress, error };
  // 旧版没有 version。保留已有进度，拒绝用默认值覆盖无法识别的新版记录。
  if (
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (value.version !== undefined && value.version !== progress.version)
  ) {
    return { progress, error: new Error('Unsupported game progress') };
  }
  for (const [key, fallback] of Object.entries(progress)) {
    const stored = value[key];
    if (Array.isArray(fallback)) {
      if (Array.isArray(stored))
        progress[key] = stored.filter((v) => typeof v === 'string');
    } else if (typeof fallback === 'number') {
      if (Number.isSafeInteger(stored) && stored >= 0) progress[key] = stored;
    } else if (
      stored !== null &&
      !Array.isArray(stored) &&
      typeof stored === typeof fallback
    ) {
      progress[key] = stored;
    }
  }
  progress.processedResultIds =
    progress.processedResultIds.slice(-RESULT_HISTORY_LIMIT);
  return { progress };
}

export function readGameProgress(userId = activeUserId) {
  return readProgressState(userId).progress;
}

export const getAchievementCatalog = (t) => [
  {
    id: 'first_step',
    title: t('初入游乐场'),
    description: t('体验或完成你的第一款游戏'),
    tier: 'bronze',
    check: (p) => p.playedGames.length >= 1,
    progress: (p) => [Math.min(p.playedGames.length, 1), 1],
  },
  {
    id: 'explorer_5',
    title: t('游戏探索者'),
    description: t('体验 5 款不同的游戏'),
    tier: 'bronze',
    check: (p) => p.playedGames.length >= 5,
    progress: (p) => [Math.min(p.playedGames.length, 5), 5],
  },
  {
    id: 'explorer_15',
    title: t('百艺达人'),
    description: t('体验 15 款不同的游戏'),
    tier: 'silver',
    check: (p) => p.playedGames.length >= 15,
    progress: (p) => [Math.min(p.playedGames.length, 15), 15],
  },
  {
    id: 'explorer_30',
    title: t('全能玩家'),
    description: t('体验 30 款不同的游戏'),
    tier: 'gold',
    check: (p) => p.playedGames.length >= 30,
    progress: (p) => [Math.min(p.playedGames.length, 30), 30],
  },
  {
    id: 'streak_3',
    title: t('连续打卡'),
    description: t('连续 3 天畅玩游戏中心'),
    tier: 'bronze',
    check: (p) => p.streakDays >= 3,
    progress: (p) => [Math.min(p.streakDays, 3), 3],
  },
  {
    id: 'streak_7',
    title: t('忠实常客'),
    description: t('连续 7 天畅玩游戏中心'),
    tier: 'gold',
    check: (p) => p.streakDays >= 7,
    progress: (p) => [Math.min(p.streakDays, 7), 7],
  },
  {
    id: 'first_win',
    title: t('旗开得胜'),
    description: t('首次赢得对局或领取免费游戏奖励'),
    tier: 'bronze',
    check: (p) => p.wins >= 1,
    progress: (p) => [Math.min(p.wins, 1), 1],
  },
  {
    id: 'win_streak_3',
    title: t('三连胜'),
    description: t('在任意玩法中达成 3 连胜'),
    tier: 'silver',
    check: (p) => p.bestWinStreak >= 3,
    progress: (p) => [Math.min(p.bestWinStreak, 3), 3],
  },
  {
    id: 'win_streak_5',
    title: t('势不可挡'),
    description: t('在任意玩法中达成 5 连胜'),
    tier: 'gold',
    check: (p) => p.bestWinStreak >= 5,
    progress: (p) => [Math.min(p.bestWinStreak, 5), 5],
  },
  {
    id: 'nice_win',
    title: t('大赢一把'),
    description: t('在运气玩法中单局赢取 3 倍及以上派彩'),
    tier: 'silver',
    check: (p) => p.bigWins >= 1,
    progress: (p) => [Math.min(p.bigWins, 1), 1],
  },
  {
    id: 'mega_win',
    title: t('超级锦鲤'),
    description: t('在运气玩法中单局赢取 10 倍及以上大奖'),
    tier: 'gold',
    check: (p) => p.jackpots >= 1,
    progress: (p) => [Math.min(p.jackpots, 1), 1],
  },
  {
    id: 'record_breaker',
    title: t('自我超越'),
    description: t('刷新任意解谜游戏的本机最佳纪录'),
    tier: 'silver',
    check: (p) => p.bestRecords >= 1,
    progress: (p) => [Math.min(p.bestRecords, 1), 1],
  },
  {
    id: 'collector_5',
    title: t('收藏鉴赏家'),
    description: t('收藏 5 款喜欢的游戏'),
    tier: 'bronze',
    check: (p) => p.favoritesCount >= 5,
    progress: (p) => [Math.min(p.favoritesCount, 5), 5],
  },
  {
    id: 'wendao_path',
    title: t('踏入仙途'),
    description: t('进入《问道》开启长线水墨修仙之旅'),
    tier: 'silver',
    check: (p) => Boolean(p.wendaoVisited),
    progress: (p) => [p.wendaoVisited ? 1 : 0, 1],
  },
  {
    id: 'daily_trio',
    title: t('今日全勤'),
    description: t('单日完成全部 3 项今日推荐挑战'),
    tier: 'gold',
    check: (p) => p.dailyTrios >= 1,
    progress: (p) => [Math.min(p.dailyTrios, 1), 1],
  },
];

// 纯函数评估所有成就，返回新解锁的成就 ID 列表。
const RAW_CHECKS = getAchievementCatalog((key) => key).map((item) => ({
  id: item.id,
  tier: item.tier,
  check: item.check,
}));

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// 按日期与当前开放游戏确定性挑选 3 款今日推荐挑战，优先从不同分区(街机/解谜、对战/卡牌、运气/冒险/奖池)各选一款。
export function pickDailyChallenges(enabledKeys, dateStr = getGameDay().day) {
  const unique = [...new Set((enabledKeys || []).filter(Boolean))];
  if (unique.length <= 3) return unique;
  const enabledSet = new Set(unique);
  const buckets = [
    [
      ...(GAME_SECTIONS.find((s) => s.key === 'arcade')?.games || []),
      ...(GAME_SECTIONS.find((s) => s.key === 'puzzles')?.games || []),
    ].filter((g) => enabledSet.has(g)),
    [
      ...(GAME_SECTIONS.find((s) => s.key === 'board')?.games || []),
      ...(GAME_SECTIONS.find((s) => s.key === 'cards')?.games || []),
    ].filter((g) => enabledSet.has(g)),
    [
      ...(GAME_SECTIONS.find((s) => s.key === 'adventure')?.games || []),
      ...(GAME_SECTIONS.find((s) => s.key === 'chance')?.games || []),
      ...(GAME_SECTIONS.find((s) => s.key === 'jackpot')?.games || []),
    ].filter((g) => enabledSet.has(g)),
  ];
  const picked = [];
  buckets.forEach((pool, idx) => {
    const candidates = pool.filter((g) => !picked.includes(g));
    if (candidates.length === 0) return;
    const seed = hashString(`${dateStr}:bucket:${idx}`);
    picked.push(candidates[seed % candidates.length]);
  });
  let fallbackIdx = 0;
  while (picked.length < 3) {
    const rest = unique.filter((g) => !picked.includes(g));
    if (rest.length === 0) break;
    const seed = hashString(`${dateStr}:fill:${fallbackIdx++}`);
    picked.push(rest[seed % rest.length]);
  }
  return picked;
}

function touchDayStreak(progress, today) {
  if (progress.todayDate !== today) {
    progress.todayDate = today;
    progress.todayPlayed = [];
    progress.dailyTargets = [];
  }
  if (progress.lastPlayDate === today) return;
  if (progress.lastPlayDate === shiftDay(today, -1)) {
    progress.streakDays = Math.max(progress.streakDays, 0) + 1;
  } else {
    progress.streakDays = 1;
  }
  progress.lastPlayDate = today;
}

function storageFailure(userId, progress, error) {
  if (typeof window !== 'undefined' && window.dispatchEvent) {
    window.dispatchEvent(
      new CustomEvent(STORAGE_ERROR_EVENT, { detail: { userId, error } }),
    );
  }
  return { progress, newlyUnlocked: [], persisted: false, error };
}

function mutateProgress(userId, mutator, now, eventId) {
  const id = userId !== undefined ? Number(userId) || 0 : activeUserId;
  const { progress: current, error } = readProgressState(id);
  if (error) return storageFailure(id, current, error);
  if (eventId && current.processedResultIds.includes(eventId)) {
    return { progress: current, newlyUnlocked: [], persisted: true };
  }
  const next = {
    ...current,
    playedGames: [...current.playedGames],
    todayPlayed: [...current.todayPlayed],
    dailyTargets: [...current.dailyTargets],
    unlocked: { ...current.unlocked },
  };
  if (eventId) {
    next.processedResultIds = [...current.processedResultIds, eventId].slice(
      -RESULT_HISTORY_LIMIT,
    );
  }
  const { day: today } = getGameDay(now);
  mutator(next, today);

  if (
    next.dailyTargets.length === 3 &&
    next.todayDate === today &&
    next.dailyTargets.every((g) => next.todayPlayed.includes(g)) &&
    !next.unlocked[`daily:${today}`]
  ) {
    next.unlocked[`daily:${today}`] = now.getTime();
    next.dailyTrios += 1;
  }

  const newlyUnlocked = [];
  for (const item of RAW_CHECKS) {
    if (!next.unlocked[item.id] && item.check(next)) {
      next.unlocked[item.id] = now.getTime();
      newlyUnlocked.push(item.id);
    }
  }

  const saved = writeGameStorage(storageKey(id), next);
  if (!saved.ok) return storageFailure(id, current, saved.error);
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function'
  ) {
    window.dispatchEvent(
      new CustomEvent(PROGRESS_CHANGE_EVENT, { detail: { userId: id } }),
    );
    newlyUnlocked.forEach((achievementId) => {
      window.dispatchEvent(
        new CustomEvent(ACHIEVEMENT_UNLOCK_EVENT, {
          detail: { id: achievementId, userId: id },
        }),
      );
    });
  }
  return { progress: next, newlyUnlocked, persisted: true };
}

export function syncDailyChallengeTargets(
  enabledKeys,
  userId,
  now = new Date(),
) {
  return mutateProgress(
    userId,
    (p, today) => {
      if (p.todayDate !== today) {
        p.todayDate = today;
        p.todayPlayed = [];
      }
      p.dailyTargets = pickDailyChallenges(enabledKeys, today);
    },
    now,
  );
}

export function recordGameVisit(gameKey, userId, now = new Date()) {
  if (!gameKey) return null;
  return mutateProgress(
    userId,
    (p, today) => {
      touchDayStreak(p, today);
      if (!p.playedGames.includes(gameKey)) p.playedGames.push(gameKey);
      if (!p.todayPlayed.includes(gameKey)) p.todayPlayed.push(gameKey);
      if (gameKey === 'wendao') p.wendaoVisited = true;
    },
    now,
  );
}

// 对局表的 session_id 在各游戏间唯一。无编号的旧结果只在同一结果对象的生命周期内去重。
export function resultEventId(result) {
  const id = result.eventId ?? result.session_id ?? result.request_id;
  if (id != null && String(id).trim()) return String(id);
  if (!localResultIds.has(result)) {
    const random = crypto.getRandomValues(new Uint32Array(4));
    localResultIds.set(result, 'local:' + random.join('-'));
  }
  return localResultIds.get(result);
}

export function recordGameResult(result = {}, userId, now = new Date()) {
  const { won, lost, bigWin, jackpot } = result;
  return mutateProgress(
    userId,
    (p, today) => {
      touchDayStreak(p, today);
      if (won) {
        p.wins += 1;
        p.winStreak += 1;
        if (p.winStreak > p.bestWinStreak) p.bestWinStreak = p.winStreak;
      } else if (lost) {
        p.winStreak = 0;
      }
      if (bigWin) p.bigWins += 1;
      if (jackpot) p.jackpots += 1;
    },
    now,
    resultEventId(result),
  );
}

export function recordBestBroken(userId, now = new Date()) {
  return mutateProgress(
    userId,
    (p, today) => {
      touchDayStreak(p, today);
      p.bestRecords += 1;
    },
    now,
  );
}

export function recordFavoritesCount(count, userId, now = new Date()) {
  return mutateProgress(
    userId,
    (p) => {
      p.favoritesCount = Math.max(p.favoritesCount, Number(count) || 0);
    },
    now,
  );
}

export function useGameAchievements() {
  const [userState] = useContext(UserContext);
  const userId = userState?.user?.id || 0;
  const [{ progress, error }, setState] = useState(() =>
    readProgressState(userId),
  );

  useEffect(() => {
    setActiveGameUserId(userId);
    setState(readProgressState(userId));
    if (typeof window === 'undefined') return undefined;
    const onChange = (event) => {
      if (!event?.detail || event.detail.userId === userId) {
        setState(readProgressState(userId));
      }
    };
    const onError = ({ detail }) => {
      if (detail.userId === userId)
        setState((prev) => ({ ...prev, error: detail.error }));
    };
    const onStorage = (event) => {
      if (event.key === storageKey(userId)) {
        setState(readProgressState(userId));
      }
    };
    window.addEventListener(STORAGE_ERROR_EVENT, onError);
    window.addEventListener(PROGRESS_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(STORAGE_ERROR_EVENT, onError);
      window.removeEventListener(PROGRESS_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  return { progress, userId, storageError: error };
}
