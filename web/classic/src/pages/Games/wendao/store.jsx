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

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getUserIdFromLocalStorage } from '../../../helpers/utils';
import { gameGet, gamePost } from '../common/api';
import { dailyPuzzleApi } from './dailyPuzzleApi';
import { announceWin, celebrate } from '../common/effects';
import { isGameOverlayOpen } from '../common/gameKeys';
import { readGameStorage, writeGameStorage } from '../common/gameStorage';
import { useGameInfo } from '../common/useGameInfo';
import { useVisiblePolling } from '../common/useVisiblePolling';
import { WendaoClockContext, WendaoContext } from './context';

export {
  WendaoContext,
  WendaoPanelContext,
  useWendao,
  useWendaoNow,
  useWendaoState,
} from './context';

export const VALID_PARTS = ['journey', 'cave', 'world', 'sect', 'abyss'];

// 服务端仍归在 journey/cave 的 5 项洞府待办，底部导航角标统一计入洞府标签。
export const CAVE_TODO_KEYS = new Set([
  'furnace_done',
  'furnace_stoke',
  'furnace_idle',
  'beast_play',
  'lure',
]);

const VALID_CAVE_VIEWS = new Set([
  'rooms',
  'furnace',
  'forge',
  'beasts',
  'meridian',
]);

const HEARTBEAT_INTERVAL = 60 * 1000;
const AGENDA_SETTLE_MS = 800;

const backSeenKey = (uid) => `wendao-back-seen:${uid}`;

// 归一化站内跳转目标：旧的 { part: 'journey', tab: 'cave', view } 自动升格为洞府主标签，未知板块回退历练。
export function normalizeWendaoTarget(target, journeyNode) {
  if (!target || typeof target !== 'object') return null;
  if (
    target.part === 'cave' ||
    (target.part === 'journey' && target.tab === 'cave')
  ) {
    const rest = { ...target };
    delete rest.tab;
    return {
      ...rest,
      part: 'cave',
      view: VALID_CAVE_VIEWS.has(target.view) ? target.view : 'rooms',
    };
  }
  // 引导条只传 part/view。首战先定位宗主令，剧情结束后由主线目标切换到后山。
  if (target.part === 'journey' && target.view === 'map' && !target.tab) {
    return { ...target, tab: 'map', node: target.node ?? journeyNode };
  }
  if (target.part === 'sect' && target.view === 'overview' && !target.tab) {
    return { ...target, tab: 'overview' };
  }
  if (!VALID_PARTS.includes(target.part)) {
    return { ...target, part: 'journey' };
  }
  return { ...target };
}

// 归类底部 5 标签的待办角标：5 项洞府待办统一归到洞府标签，其余按 part 归类并兜底历练。
export function todoPartOf(todo) {
  if (!todo || typeof todo !== 'object') return 'journey';
  if (
    todo.part === 'cave' ||
    (todo.part === 'journey' &&
      (todo.tab === 'cave' || CAVE_TODO_KEYS.has(todo.key)))
  ) {
    return 'cave';
  }
  return VALID_PARTS.includes(todo.part) ? todo.part : 'journey';
}

const isActivityEnvelope = (val) =>
  Boolean(
    val &&
    typeof val === 'object' &&
    ('active' in val ||
      Array.isArray(val.available) ||
      Array.isArray(val.bonuses) ||
      Array.isArray(val.rates)),
  );

const extractActiveActivity = (val) => {
  if (!val || typeof val !== 'object') return null;
  if (isActivityEnvelope(val)) return val.active ?? null;
  return val;
};

// 保持 worldState.travel / meditation 严格为 TravelView / MeditationView 信封对象或 null：
// 顶层显式传入时整包替换；仅传入 hero 时只同步已有信封上的 .active（含清零）。
function syncActivityEnvelope(
  prevView,
  topLevelVal,
  heroProvided,
  heroActivity,
) {
  if (topLevelVal !== undefined) return topLevelVal;
  if (!heroProvided) return prevView;
  if (!prevView || typeof prevView !== 'object') return prevView;
  const nextActive = heroActivity ?? null;
  if ((prevView.active ?? null) === nextActive) return prevView;
  return { ...prevView, active: nextActive };
}

const INITIAL_HERO_STATE = {
  hero: null,
  res: null,
  pills: null,
  rare: null,
  syncedAt: 0,
  loaded: false,
  loading: false,
  error: '',
};

const INITIAL_WORLD_STATE = {
  travel: null,
  atlas: null,
  meditation: null,
  riftActive: false,
  duelBook: null,
  standing: null,
  loaded: false,
  loading: false,
  error: '',
};

const INITIAL_SECT_STATE = {
  sect: null,
  standing: null,
  outposts: null,
  lineage: null,
  loaded: false,
  loading: false,
  error: '',
};

const INITIAL_RIFT_STATE = {
  session: null,
  best: 0,
  loaded: false,
  loading: false,
  error: '',
};

function createWendaoClock() {
  let now = Math.floor(Date.now() / 1000);
  const listeners = new Set();
  return {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish(next) {
      if (next === now) return;
      now = next;
      listeners.forEach((listener) => listener());
    },
  };
}

const canUseBrowserHistoryGuard = () =>
  typeof window !== 'undefined' &&
  typeof window.history?.pushState === 'function' &&
  typeof window.location?.pathname === 'string' &&
  window.location.pathname.startsWith('/games/wendao');

const isGuardHistoryState = (state) =>
  Boolean(state?.__wendaoGuard || state?.usr?.__wendaoGuard);

const withGuardHistoryState = (state) =>
  state && typeof state === 'object'
    ? { ...state, __wendaoGuard: true }
    : { __wendaoGuard: true };

// 按 priority 从高到低选择顶层返回处理器；同优先级按后注册先退出(LIFO)。
const pickTopBackHandler = (handlers, minPriority = -Infinity) => {
  let best = null;
  for (const item of handlers) {
    if (item.priority <= minPriority) continue;
    if (!best || item.priority >= best.priority) {
      best = item;
    }
  }
  return best;
};

export const WendaoStoreProvider = ({
  children,
  confirmApi,
  confirmOpen = false,
  cancelConfirmRef,
  notifyApi,
  portalContainer,
  activePanelRef,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { info, setInfo, loading, unavailable, reload } = useGameInfo('wendao');
  const unavailableRef = useRef(false);
  unavailableRef.current = Boolean(unavailable || (!loading && !info));

  // 初始深链归一化：兼容 /games/wendao?part=cave&view=... 与 ?part=journey&tab=cave&view=...
  const requestedPart = params.get('part');
  const requestedTab = params.get('tab');
  const requestedView = params.get('view');
  const urlPart =
    requestedPart === 'journey' && requestedTab === 'cave'
      ? 'cave'
      : VALID_PARTS.includes(requestedPart)
        ? requestedPart
        : 'journey';

  const [optimisticPart, setOptimisticPart] = useState(null);
  const part = optimisticPart || urlPart;

  const [mountedParts, setMountedParts] = useState(() => new Set([part]));
  const [focus, setFocus] = useState(() => {
    const validView = VALID_CAVE_VIEWS.has(requestedView)
      ? requestedView
      : null;
    if (requestedPart === 'journey' && requestedTab === 'cave') {
      return { part: 'cave', view: validView || 'rooms', seq: 1 };
    }
    if (requestedPart === 'cave' && validView) {
      return { part: 'cave', view: validView, seq: 1 };
    }
    return null;
  });
  const focusSeqRef = useRef(1);

  useEffect(() => {
    setMountedParts((prev) => {
      if (prev.has(part)) return prev;
      const next = new Set(prev);
      next.add(part);
      return next;
    });
  }, [part]);

  // 2-RTT 同步启动状态：GET /wendao 与 POST /agenda/sync 并发；agenda/sync 返回后立即拉取 GET /travel。
  const [agenda, setAgenda] = useState(null);
  const [agendaReady, setAgendaReady] = useState(false);
  const [agendaError, setAgendaError] = useState('');
  const agendaSeqRef = useRef(0);
  const agendaInFlightRef = useRef(null);
  const settleTimerRef = useRef(null);

  const [heroState, setHeroState] = useState(INITIAL_HERO_STATE);
  const [worldState, setWorldState] = useState(INITIAL_WORLD_STATE);
  const [sectState, setSectState] = useState(INITIAL_SECT_STATE);
  const [riftState, setRiftState] = useState(INITIAL_RIFT_STATE);

  // 细粒度写序号与在途去重：确保迟到的只读 GET 不会覆盖刚刚 patchState 写入的最新操作结果，且不误伤无关切片。
  const heroWriteSeqRef = useRef(0);
  const resWriteSeqRef = useRef({ res: 0, pills: 0, rare: 0 });
  const travelWriteSeqRef = useRef(0);
  const duelWriteSeqRef = useRef(0);
  const standingWriteSeqRef = useRef(0);
  const sectWriteSeqRef = useRef(0);
  const riftWriteSeqRef = useRef(0);
  const latestHeroRef = useRef(null);
  const latestResRef = useRef({ res: null, pills: null, rare: null });
  const inFlightRef = useRef({
    travel: null,
    duel: null,
    sect: null,
    rift: null,
  });

  // 共享 1 秒单调服务端对齐时钟，单一定时器并在页面隐藏时暂停。
  const clockOffsetRef = useRef(0);
  const hasAnchoredClockRef = useRef(false);
  const maxAnchoredServerSecRef = useRef(0);
  const [clock] = useState(createWendaoClock);
  const anchorClock = useCallback(
    (serverSec) => {
      if (
        typeof serverSec !== 'number' ||
        !Number.isFinite(serverSec) ||
        serverSec <= 0
      ) {
        return;
      }
      const nextSec = Math.floor(serverSec);
      if (hasAnchoredClockRef.current) {
        const liveNow = Math.max(
          maxAnchoredServerSecRef.current,
          Math.floor((Date.now() + clockOffsetRef.current) / 1000),
        );
        if (nextSec <= liveNow) return;
      }
      hasAnchoredClockRef.current = true;
      maxAnchoredServerSecRef.current = nextSec;
      clockOffsetRef.current = nextSec * 1000 - Date.now();
      clock.publish(nextSec);
    },
    [clock],
  );

  useEffect(() => {
    const syncClock = () => {
      const next = Math.max(
        maxAnchoredServerSecRef.current,
        Math.floor((Date.now() + clockOffsetRef.current) / 1000),
      );
      if (hasAnchoredClockRef.current) {
        maxAnchoredServerSecRef.current = next;
      }
      if (next > clock.getSnapshot()) clock.publish(next);
    };
    let timer = null;
    const start = () => {
      if (
        timer !== null ||
        (typeof document !== 'undefined' && document.hidden)
      )
        return;
      timer = setInterval(syncClock, 1000);
    };
    const stop = () => {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        syncClock();
        start();
      }
    };
    start();
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      stop();
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [clock]);

  // 战斗锁、弹层栈、沉浸式遮罩、子视图返回栈、规则侧栏登记。
  const [combatLock, setCombatLockState] = useState(false);
  const combatLockRef = useRef(false);
  const setCombatLock = useCallback((locked) => {
    const next = Boolean(locked);
    combatLockRef.current = next;
    setCombatLockState(next);
  }, []);

  const isCombatLocked = useCallback(() => {
    if (combatLockRef.current) return true;
    const panel = activePanelRef?.current;
    return Boolean(
      panel &&
      typeof panel.querySelector === 'function' &&
      panel.querySelector('.df-arena'),
    );
  }, [activePanelRef]);

  const [domCombatLock, setDomCombatLock] = useState(false);
  const effectiveCombatLock = combatLock || domCombatLock;
  const stageReady = !loading && !unavailable && Boolean(info) && agendaReady;

  useEffect(() => {
    const panel = activePanelRef?.current;
    const check = () =>
      Boolean(
        panel &&
        typeof panel.querySelector === 'function' &&
        panel.querySelector('.df-arena'),
      );
    setDomCombatLock(check());

    if (
      !panel ||
      typeof MutationObserver === 'undefined' ||
      (typeof Node !== 'undefined' && !(panel instanceof Node))
    ) {
      return undefined;
    }

    let observer = null;
    try {
      observer = new MutationObserver(() => {
        setDomCombatLock(check());
      });
      observer.observe(panel, { childList: true, subtree: true });
    } catch {
      return undefined;
    }

    return () => {
      observer?.disconnect();
    };
  }, [activePanelRef, part, mountedParts, stageReady]);

  const [sheetStack, setSheetStack] = useState([]);
  const sheetStackRef = useRef([]);
  sheetStackRef.current = sheetStack;
  const sheetSeqRef = useRef(0);

  const [immersiveNode, setImmersive] = useState(null);
  const [hasSideByPart, setHasSideByPart] = useState({});
  const setPartHasSide = useCallback((panelKey, hasSide) => {
    if (!panelKey) return;
    const nextVal = Boolean(hasSide);
    setHasSideByPart((prev) =>
      prev[panelKey] === nextVal ? prev : { ...prev, [panelKey]: nextVal },
    );
  }, []);

  const backHandlersRef = useRef([]);
  const [backHandlerCount, setBackHandlerCount] = useState(0);
  const registerBackHandler = useCallback((fn, priority = 0) => {
    if (typeof fn !== 'function') return () => {};
    const entry = { fn, priority };
    backHandlersRef.current = [...backHandlersRef.current, entry];
    setBackHandlerCount(backHandlersRef.current.length);
    return () => {
      backHandlersRef.current = backHandlersRef.current.filter(
        (item) => item !== entry,
      );
      setBackHandlerCount(backHandlersRef.current.length);
    };
  }, []);

  const openSheet = useCallback((sheetId, payload = null) => {
    if (!sheetId) return;
    setSheetStack((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.id === sheetId) {
        return [...prev.slice(0, -1), { ...top, payload }];
      }
      const filtered = prev.filter((item) => item.id !== sheetId);
      sheetSeqRef.current += 1;
      return [...filtered, { id: sheetId, payload, key: sheetSeqRef.current }];
    });
  }, []);

  const closeSheet = useCallback(() => {
    setSheetStack((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const closeAllSheets = useCallback(() => {
    setSheetStack((prev) => (prev.length > 0 ? [] : prev));
  }, []);

  const activeSheet =
    sheetStack.length > 0 ? sheetStack[sheetStack.length - 1] : null;

  // 余额同步
  const balance = info?.balance ?? 0;
  const symbol = info?.symbol || '';
  const setBalance = useCallback(
    (nextBalance) => {
      setInfo((prev) => (prev ? { ...prev, balance: nextBalance } : prev));
    },
    [setInfo],
  );

  // 将无 hero 字段的 TravelView / MeditationView 最新活动状态反向镜像到 heroState.hero，保持 TopHud 与动态条一致。
  const mirrorActivitiesToHero = useCallback((travelVal, meditationVal) => {
    const hasTravel = travelVal !== undefined;
    const hasMed = meditationVal !== undefined;
    if (!hasTravel && !hasMed) return;
    const nextTravel = hasTravel ? extractActiveActivity(travelVal) : undefined;
    const nextMed = hasMed ? extractActiveActivity(meditationVal) : undefined;
    if (latestHeroRef.current) {
      const cur = latestHeroRef.current;
      const mergedTravel = hasTravel ? nextTravel : cur.travel;
      const mergedMed = hasMed ? nextMed : cur.meditation;
      if (
        (cur.travel ?? null) !== (mergedTravel ?? null) ||
        (cur.meditation ?? null) !== (mergedMed ?? null)
      ) {
        latestHeroRef.current = {
          ...cur,
          travel: mergedTravel,
          meditation: mergedMed,
        };
      }
    }
    setHeroState((prev) => {
      if (!prev.hero) return prev;
      const mergedTravel = hasTravel ? nextTravel : prev.hero.travel;
      const mergedMed = hasMed ? nextMed : prev.hero.meditation;
      if (
        (prev.hero.travel ?? null) === (mergedTravel ?? null) &&
        (prev.hero.meditation ?? null) === (mergedMed ?? null)
      ) {
        return prev;
      }
      return {
        ...prev,
        hero: {
          ...prev.hero,
          travel: mergedTravel,
          meditation: mergedMed,
        },
      };
    });
  }, []);

  // 域切片只读同步函数
  const syncTravelHero = useCallback(
    (options) => {
      // 首次加载和操作失败后的校准需要完整主角，后续心跳只刷新动态字段。
      const summary = options?.summary && latestHeroRef.current != null;
      const signal = options?.signal;
      const isCurrent = options?.isCurrent;
      if (signal?.aborted || isCurrent?.() === false)
        return Promise.resolve(false);
      const pending = inFlightRef.current.travel;
      if (pending) {
        // 带取消信号的读盘必须晚于写请求，不能复用写入前的心跳，也不能让取消影响其他面板。
        if (signal || pending.signal) {
          return pending.promise.then(() => syncTravelHero(options));
        }
        if (!summary && pending.summary) {
          return pending.promise.then(() => syncTravelHero());
        }
        return pending.promise;
      }
      const heroSeq = heroWriteSeqRef.current;
      const resSeq = { ...resWriteSeqRef.current };
      const travelSeq = travelWriteSeqRef.current;
      const sectSeq = sectWriteSeqRef.current;
      const riftSeq = riftWriteSeqRef.current;
      setHeroState((prev) =>
        prev.loading && !prev.error
          ? prev
          : { ...prev, loading: true, error: '' },
      );
      setWorldState((prev) =>
        prev.loading && !prev.error
          ? prev
          : { ...prev, loading: true, error: '' },
      );

      const url = '/api/game/wendao/travel' + (summary ? '?summary=1' : '');
      // 封印战报后的读回也受原账号和 UTC 日约束，包括排队等待心跳后的请求。
      const request = isCurrent
        ? dailyPuzzleApi.get(url, t, { signal, timeout: 15000 })
        : gameGet(url, t, signal ? { signal } : undefined);
      const promise = request
        .then((response) => {
          if (signal?.aborted || isCurrent?.(response) === false) {
            setHeroState((prev) => ({ ...prev, loading: false }));
            setWorldState((prev) => ({ ...prev, loading: false }));
            return false;
          }
          if (response.data) {
            const data = response.data;
            const heroFresh = heroWriteSeqRef.current === heroSeq;
            const travelFresh = travelWriteSeqRef.current === travelSeq;
            const riftFresh = riftWriteSeqRef.current === riftSeq;
            const resFresh = resWriteSeqRef.current.res === resSeq.res;
            const pillsFresh = resWriteSeqRef.current.pills === resSeq.pills;
            const rareFresh = resWriteSeqRef.current.rare === resSeq.rare;

            if (heroFresh && data.hero?.now) anchorClock(data.hero.now);
            else if (travelFresh && data.travel?.now) {
              anchorClock(data.travel.now);
            }

            // 老服务端忽略 summary 并返回全量，此时仍要整体替换，避免保留已删除的可选字段。
            const nextHero =
              data.summary && data.hero
                ? { ...latestHeroRef.current, ...data.hero }
                : (data.hero ?? null);
            if (heroFresh) latestHeroRef.current = nextHero;
            if (resFresh) latestResRef.current.res = data.res ?? null;
            if (pillsFresh) latestResRef.current.pills = data.pills ?? null;
            if (rareFresh) latestResRef.current.rare = data.rare ?? null;

            setHeroState((prev) => ({
              ...prev,
              hero: heroFresh ? nextHero : prev.hero,
              res: resFresh ? (data.res ?? null) : prev.res,
              pills: pillsFresh ? (data.pills ?? null) : prev.pills,
              rare: rareFresh ? (data.rare ?? null) : prev.rare,
              syncedAt: heroFresh
                ? data.hero?.now ||
                  Math.floor((Date.now() + clockOffsetRef.current) / 1000)
                : prev.syncedAt,
              loaded: prev.loaded || heroFresh,
              loading: false,
              error: heroFresh ? '' : prev.error,
            }));

            setWorldState((prev) => {
              const nextTravel = travelFresh
                ? !heroFresh
                  ? syncActivityEnvelope(
                      data.travel ?? null,
                      undefined,
                      true,
                      latestHeroRef.current?.travel,
                    )
                  : (data.travel ?? null)
                : prev.travel;
              const nextMeditation = travelFresh
                ? !heroFresh
                  ? syncActivityEnvelope(
                      data.meditation ?? null,
                      undefined,
                      true,
                      latestHeroRef.current?.meditation,
                    )
                  : (data.meditation ?? null)
                : prev.meditation;
              return {
                ...prev,
                travel: nextTravel,
                // 心跳不传风物条目，沿用最近一次全量游历或领印的结果。
                atlas:
                  travelFresh && data.atlas !== undefined
                    ? data.atlas
                    : prev.atlas,
                meditation: nextMeditation,
                riftActive: riftFresh
                  ? Boolean(data.rift_active)
                  : prev.riftActive,
                loaded: prev.loaded || travelFresh,
                loading: false,
                error: travelFresh ? '' : prev.error,
              };
            });

            if (
              sectWriteSeqRef.current === sectSeq &&
              (resFresh || pillsFresh || rareFresh)
            ) {
              setSectState((prev) => {
                if (!prev.sect) return prev;
                const nextRes =
                  resFresh && data.res != null ? data.res : prev.sect.res;
                const nextPills =
                  pillsFresh && data.pills != null
                    ? data.pills
                    : prev.sect.pills;
                const nextRare =
                  rareFresh && data.rare != null ? data.rare : prev.sect.rare;
                if (
                  nextRes === prev.sect.res &&
                  nextPills === prev.sect.pills &&
                  nextRare === prev.sect.rare
                ) {
                  return prev;
                }
                return {
                  ...prev,
                  sect: {
                    ...prev.sect,
                    res: nextRes,
                    pills: nextPills,
                    rare: nextRare,
                  },
                };
              });
            }
            if (signal) return heroFresh;
          } else {
            const err = response.error || t('加载失败，请刷新重试');
            setHeroState((prev) => ({
              ...prev,
              loading: false,
              error: prev.loaded ? prev.error : err,
            }));
            setWorldState((prev) => ({
              ...prev,
              loading: false,
              error: prev.loaded ? prev.error : err,
            }));
            if (signal) return false;
          }
        })
        .finally(() => {
          inFlightRef.current.travel = null;
        });

      inFlightRef.current.travel = { promise, summary, signal };
      return promise;
    },
    [anchorClock, t],
  );

  const syncDuelState = useCallback(() => {
    if (inFlightRef.current.duel) return inFlightRef.current.duel;
    const duelSeq = duelWriteSeqRef.current;
    const travelSeq = travelWriteSeqRef.current;
    const standingSeq = standingWriteSeqRef.current;
    const heroSeq = heroWriteSeqRef.current;
    setWorldState((prev) =>
      prev.loading && !prev.error
        ? prev
        : { ...prev, loading: true, error: '' },
    );

    const promise = gameGet('/api/game/wendao/duel/state', t)
      .then((response) => {
        if (response.data) {
          const data = response.data;
          const duelFresh = duelWriteSeqRef.current === duelSeq;
          const travelFresh = travelWriteSeqRef.current === travelSeq;
          const standingFresh = standingWriteSeqRef.current === standingSeq;
          const heroFresh = heroWriteSeqRef.current === heroSeq;

          if (travelFresh && data.travel?.now) anchorClock(data.travel.now);

          setWorldState((prev) => {
            const nextTravel =
              travelFresh && data.travel !== undefined
                ? !heroFresh
                  ? syncActivityEnvelope(
                      data.travel,
                      undefined,
                      true,
                      latestHeroRef.current?.travel,
                    )
                  : data.travel
                : prev.travel;
            const nextMeditation =
              travelFresh && data.meditation !== undefined
                ? !heroFresh
                  ? syncActivityEnvelope(
                      data.meditation,
                      undefined,
                      true,
                      latestHeroRef.current?.meditation,
                    )
                  : data.meditation
                : prev.meditation;
            return {
              ...prev,
              duelBook: duelFresh
                ? (data.book ?? prev.duelBook)
                : prev.duelBook,
              standing: standingFresh
                ? (data.standing ?? prev.standing)
                : prev.standing,
              travel: nextTravel,
              meditation: nextMeditation,
              loaded: prev.loaded || duelFresh || travelFresh,
              loading: false,
              error: duelFresh || travelFresh ? '' : prev.error,
            };
          });
          if (
            travelFresh &&
            heroFresh &&
            (data.travel !== undefined || data.meditation !== undefined)
          ) {
            mirrorActivitiesToHero(data.travel, data.meditation);
          }
          if (data.standing !== undefined && standingFresh) {
            setSectState((prev) => ({
              ...prev,
              standing: data.standing,
            }));
          }
        } else {
          const err = response.error || t('加载失败，请刷新重试');
          setWorldState((prev) => ({
            ...prev,
            loading: false,
            error: prev.loaded ? prev.error : err,
          }));
        }
      })
      .finally(() => {
        inFlightRef.current.duel = null;
      });

    inFlightRef.current.duel = promise;
    return promise;
  }, [anchorClock, mirrorActivitiesToHero, t]);

  const syncSectState = useCallback(() => {
    if (inFlightRef.current.sect) return inFlightRef.current.sect;
    const sectSeq = sectWriteSeqRef.current;
    const standingSeq = standingWriteSeqRef.current;
    const resSeq = { ...resWriteSeqRef.current };
    setSectState((prev) =>
      prev.loading && !prev.error
        ? prev
        : { ...prev, loading: true, error: '' },
    );

    const promise = gameGet('/api/game/wendao/sect/outpost', t)
      .then((response) => {
        if (response.data) {
          const data = response.data;
          const sectFresh = sectWriteSeqRef.current === sectSeq;
          const standingFresh = standingWriteSeqRef.current === standingSeq;
          const resFresh = resWriteSeqRef.current.res === resSeq.res;
          const pillsFresh = resWriteSeqRef.current.pills === resSeq.pills;
          const rareFresh = resWriteSeqRef.current.rare === resSeq.rare;

          if (sectFresh) {
            if (data.sect?.now) anchorClock(data.sect.now);
            let nextSect = data.sect ?? null;
            if (nextSect) {
              if (resFresh && nextSect.res !== undefined) {
                latestResRef.current.res = nextSect.res;
              }
              if (pillsFresh && nextSect.pills !== undefined) {
                latestResRef.current.pills = nextSect.pills;
              }
              if (rareFresh && nextSect.rare !== undefined) {
                latestResRef.current.rare = nextSect.rare;
              }
              if (!resFresh || !pillsFresh || !rareFresh) {
                nextSect = {
                  ...nextSect,
                  res:
                    !resFresh && latestResRef.current.res != null
                      ? latestResRef.current.res
                      : nextSect.res,
                  pills:
                    !pillsFresh && latestResRef.current.pills != null
                      ? latestResRef.current.pills
                      : nextSect.pills,
                  rare:
                    !rareFresh && latestResRef.current.rare != null
                      ? latestResRef.current.rare
                      : nextSect.rare,
                };
              }
            }
            setSectState((prev) => ({
              sect: nextSect,
              standing: standingFresh ? (data.standing ?? null) : prev.standing,
              outposts: data.outposts ?? null,
              lineage: data.lineage ?? null,
              loaded: true,
              loading: false,
              error: '',
            }));
            if (data.sect && (resFresh || pillsFresh || rareFresh)) {
              setHeroState((prev) => ({
                ...prev,
                res: resFresh ? (data.sect.res ?? prev.res) : prev.res,
                pills: pillsFresh
                  ? (data.sect.pills ?? prev.pills)
                  : prev.pills,
                rare: rareFresh ? (data.sect.rare ?? prev.rare) : prev.rare,
              }));
            }
          } else {
            setSectState((prev) => ({ ...prev, loading: false }));
          }
          if (data.standing !== undefined && standingFresh) {
            setWorldState((prev) => ({ ...prev, standing: data.standing }));
          }
        } else {
          const err = response.error || t('加载失败，请刷新重试');
          setSectState((prev) => ({
            ...prev,
            loading: false,
            error: prev.loaded ? prev.error : err,
          }));
        }
      })
      .finally(() => {
        inFlightRef.current.sect = null;
      });

    inFlightRef.current.sect = promise;
    return promise;
  }, [anchorClock, t]);

  const syncRiftState = useCallback(() => {
    if (inFlightRef.current.rift) return inFlightRef.current.rift;
    const riftSeq = riftWriteSeqRef.current;
    const travelSeq = travelWriteSeqRef.current;
    const heroSeq = heroWriteSeqRef.current;
    setRiftState((prev) =>
      prev.loading && !prev.error
        ? prev
        : { ...prev, loading: true, error: '' },
    );

    const promise = gameGet('/api/game/wendao/rift/state', t)
      .then((response) => {
        if (response.data) {
          const data = response.data;
          const riftFresh = riftWriteSeqRef.current === riftSeq;
          const travelFresh = travelWriteSeqRef.current === travelSeq;
          const heroFresh = heroWriteSeqRef.current === heroSeq;

          if (travelFresh && data.travel?.now) anchorClock(data.travel.now);

          if (riftFresh) {
            setRiftState({
              session: data.session ?? null,
              best: data.best ?? 0,
              loaded: true,
              loading: false,
              error: '',
            });
          } else {
            setRiftState((prev) => ({ ...prev, loading: false }));
          }
          if (travelFresh || riftFresh) {
            setWorldState((prev) => {
              const nextTravel =
                travelFresh && data.travel !== undefined
                  ? !heroFresh
                    ? syncActivityEnvelope(
                        data.travel,
                        undefined,
                        true,
                        latestHeroRef.current?.travel,
                      )
                    : data.travel
                  : prev.travel;
              const nextMeditation =
                travelFresh && data.meditation !== undefined
                  ? !heroFresh
                    ? syncActivityEnvelope(
                        data.meditation,
                        undefined,
                        true,
                        latestHeroRef.current?.meditation,
                      )
                    : data.meditation
                  : prev.meditation;
              return {
                ...prev,
                travel: nextTravel,
                meditation: nextMeditation,
                riftActive: riftFresh
                  ? Boolean(data.session && data.session.status === 'playing')
                  : prev.riftActive,
              };
            });
          }
          if (
            travelFresh &&
            heroFresh &&
            (data.travel !== undefined || data.meditation !== undefined)
          ) {
            mirrorActivitiesToHero(data.travel, data.meditation);
          }
        } else {
          const err = response.error || t('加载失败，请刷新重试');
          setRiftState((prev) => ({
            ...prev,
            loading: false,
            error: prev.loaded ? prev.error : err,
          }));
        }
      })
      .finally(() => {
        inFlightRef.current.rift = null;
      });

    inFlightRef.current.rift = promise;
    return promise;
  }, [anchorClock, mirrorActivitiesToHero, t]);

  // 操作后即时合并变更切片并推进细粒度写序号，防止在途只读请求回写旧值或提前置 loaded。
  const patchState = useCallback(
    (partial) => {
      if (!partial || typeof partial !== 'object') return;
      const clockSec =
        partial.hero?.now ??
        partial.sect?.now ??
        partial.travel?.now ??
        partial.meditation?.now;
      if (clockSec) anchorClock(clockSec);

      const hasHero = partial.hero !== undefined;
      const nextRes =
        partial.res !== undefined ? partial.res : partial.sect?.res;
      const nextPills =
        partial.pills !== undefined ? partial.pills : partial.sect?.pills;
      const nextRare =
        partial.rare !== undefined ? partial.rare : partial.sect?.rare;
      const hasRes = nextRes !== undefined;
      const hasPills = nextPills !== undefined;
      const hasRare = nextRare !== undefined;

      if (hasHero) {
        heroWriteSeqRef.current += 1;
        latestHeroRef.current = partial.hero;
      }
      if (hasRes) {
        resWriteSeqRef.current.res += 1;
        latestResRef.current.res = nextRes;
      }
      if (hasPills) {
        resWriteSeqRef.current.pills += 1;
        latestResRef.current.pills = nextPills;
      }
      if (hasRare) {
        resWriteSeqRef.current.rare += 1;
        latestResRef.current.rare = nextRare;
      }

      if (hasHero || hasRes || hasPills || hasRare) {
        setHeroState((prev) => {
          const nextHero = hasHero ? partial.hero : prev.hero;
          return {
            ...prev,
            hero: nextHero,
            res: hasRes ? nextRes : prev.res,
            pills: hasPills ? nextPills : prev.pills,
            rare: hasRare ? nextRare : prev.rare,
            syncedAt: hasHero
              ? nextHero?.now ||
                Math.floor((Date.now() + clockOffsetRef.current) / 1000)
              : prev.syncedAt,
            loaded: prev.loaded || hasHero,
            error: hasHero ? '' : prev.error,
          };
        });
      }

      const nextRiftActive =
        partial.rift_active !== undefined
          ? Boolean(partial.rift_active)
          : partial.riftActive !== undefined
            ? Boolean(partial.riftActive)
            : partial.session !== undefined
              ? Boolean(partial.session && partial.session.status === 'playing')
              : undefined;

      const hasTravelTop =
        partial.travel !== undefined ||
        partial.meditation !== undefined ||
        partial.atlas !== undefined;
      const hasDuelBook =
        partial.duelBook !== undefined || partial.book !== undefined;
      const hasStanding = partial.standing !== undefined;
      const hasRiftActive = nextRiftActive !== undefined;
      const hasRiftPatch =
        partial.session !== undefined || partial.best !== undefined;

      if (hasTravelTop) travelWriteSeqRef.current += 1;
      if (hasDuelBook) duelWriteSeqRef.current += 1;
      if (hasStanding) standingWriteSeqRef.current += 1;
      if (hasRiftActive || hasRiftPatch) riftWriteSeqRef.current += 1;

      const hasWorldLoadedData = hasTravelTop || hasDuelBook;
      if (
        hasTravelTop ||
        hasDuelBook ||
        hasStanding ||
        hasRiftActive ||
        hasHero
      ) {
        setWorldState((prev) => {
          const nextTravel = syncActivityEnvelope(
            prev.travel,
            partial.travel,
            hasHero,
            partial.hero?.travel,
          );
          const nextMeditation = syncActivityEnvelope(
            prev.meditation,
            partial.meditation,
            hasHero,
            partial.hero?.meditation,
          );
          const resolvedRiftActive = hasRiftActive
            ? nextRiftActive
            : prev.riftActive;
          const nextDuelBook =
            partial.duelBook !== undefined
              ? partial.duelBook
              : partial.book !== undefined
                ? partial.book
                : prev.duelBook;
          const nextStanding = hasStanding ? partial.standing : prev.standing;
          const nextAtlas =
            partial.atlas !== undefined ? partial.atlas : prev.atlas;
          const nextLoaded = prev.loaded || hasWorldLoadedData;
          const nextError = hasWorldLoadedData ? '' : prev.error;
          if (
            nextTravel === prev.travel &&
            nextAtlas === prev.atlas &&
            nextMeditation === prev.meditation &&
            resolvedRiftActive === prev.riftActive &&
            nextDuelBook === prev.duelBook &&
            nextStanding === prev.standing &&
            nextLoaded === prev.loaded &&
            nextError === prev.error
          ) {
            return prev;
          }
          return {
            ...prev,
            travel: nextTravel,
            atlas: nextAtlas,
            meditation: nextMeditation,
            riftActive: resolvedRiftActive,
            duelBook: nextDuelBook,
            standing: nextStanding,
            loaded: nextLoaded,
            error: nextError,
          };
        });
      }

      if (hasTravelTop && !hasHero) {
        mirrorActivitiesToHero(partial.travel, partial.meditation);
      }

      const hasSectCore =
        partial.sect !== undefined ||
        partial.outposts !== undefined ||
        partial.lineage !== undefined;
      if (hasSectCore) {
        sectWriteSeqRef.current += 1;
      }

      if (
        hasSectCore ||
        hasStanding ||
        partial.res !== undefined ||
        partial.pills !== undefined ||
        partial.rare !== undefined
      ) {
        setSectState((prev) => {
          let nextSect = partial.sect !== undefined ? partial.sect : prev.sect;
          if (
            nextSect &&
            (partial.res !== undefined ||
              partial.pills !== undefined ||
              partial.rare !== undefined)
          ) {
            const overlaidRes =
              partial.res !== undefined ? partial.res : nextSect.res;
            const overlaidPills =
              partial.pills !== undefined ? partial.pills : nextSect.pills;
            const overlaidRare =
              partial.rare !== undefined ? partial.rare : nextSect.rare;
            if (
              overlaidRes !== nextSect.res ||
              overlaidPills !== nextSect.pills ||
              overlaidRare !== nextSect.rare
            ) {
              nextSect = {
                ...nextSect,
                res: overlaidRes,
                pills: overlaidPills,
                rare: overlaidRare,
              };
            }
          }
          const nextStanding = hasStanding ? partial.standing : prev.standing;
          const nextOutposts =
            partial.outposts !== undefined ? partial.outposts : prev.outposts;
          const nextLineage =
            partial.lineage !== undefined ? partial.lineage : prev.lineage;
          const nextLoaded = prev.loaded || partial.sect !== undefined;
          const nextError = partial.sect !== undefined ? '' : prev.error;
          if (
            nextSect === prev.sect &&
            nextStanding === prev.standing &&
            nextOutposts === prev.outposts &&
            nextLineage === prev.lineage &&
            nextLoaded === prev.loaded &&
            nextError === prev.error
          ) {
            return prev;
          }
          return {
            ...prev,
            sect: nextSect,
            standing: nextStanding,
            outposts: nextOutposts,
            lineage: nextLineage,
            loaded: nextLoaded,
            error: nextError,
          };
        });
      }

      if (hasRiftPatch) {
        setRiftState((prev) => ({
          ...prev,
          session:
            partial.session !== undefined ? partial.session : prev.session,
          best: partial.best !== undefined ? partial.best : prev.best,
          loaded: true,
          error: '',
        }));
      }

      if (partial.balance !== undefined) {
        setBalance(partial.balance);
      }
    },
    [anchorClock, mirrorActivitiesToHero, setBalance],
  );

  // 待办同步 + 2-RTT 联动刷新：切页签不发任何请求；仅启动、60s 心跳、操作去抖后同步。
  const loadAgenda = useCallback(
    ({ syncHud = false } = {}) => {
      if (agendaInFlightRef.current) return agendaInFlightRef.current;
      agendaSeqRef.current += 1;
      const mine = agendaSeqRef.current;
      setAgendaError('');
      const promise = gamePost('/api/game/wendao/agenda/sync', {}, t)
        .then((response) => {
          if (mine !== agendaSeqRef.current) return null;
          if (response.data) {
            setAgenda(response.data);
            setAgendaReady(true);
            setAgendaError('');
            if (syncHud && !unavailableRef.current && !isCombatLocked()) {
              syncTravelHero({ summary: true });
            }
            return response.data;
          }
          setAgendaError(response.error || t('加载失败，请刷新重试'));
          return null;
        })
        .finally(() => {
          if (agendaInFlightRef.current === promise) {
            agendaInFlightRef.current = null;
          }
        });
      agendaInFlightRef.current = promise;
      return promise;
    },
    [isCombatLocked, syncTravelHero, t],
  );

  const initialBootRef = useRef(false);
  useEffect(() => {
    if (initialBootRef.current) return;
    initialBootRef.current = true;
    loadAgenda({ syncHud: true });
  }, [loadAgenda]);

  const refreshAgenda = useCallback(
    (immediate = false) => {
      clearTimeout(settleTimerRef.current);
      if (immediate) {
        loadAgenda({ syncHud: true });
        return;
      }
      settleTimerRef.current = setTimeout(() => {
        loadAgenda({ syncHud: true });
      }, AGENDA_SETTLE_MS);
    },
    [loadAgenda],
  );

  useEffect(() => () => clearTimeout(settleTimerRef.current), []);

  const heartbeat = useCallback(() => {
    loadAgenda({ syncHud: true });
  }, [loadAgenda]);

  useVisiblePolling(
    heartbeat,
    HEARTBEAT_INTERVAL,
    Boolean(info) && agendaReady,
  );

  // 回流结算确认：提升至 Store 层，关闭待办抽屉时仍能自动弹出与断网补交。
  const uid = getUserIdFromLocalStorage();
  const [backSeen, setBackSeen] = useState(
    () => readGameStorage(backSeenKey(uid)).value,
  );
  const ackInFlightRef = useRef(new Set());
  const ackedRef = useRef(new Set());

  const ackReturn = useCallback(
    async (id) => {
      if (!id) return;
      writeGameStorage(backSeenKey(uid), id);
      setBackSeen(id);
      if (ackInFlightRef.current.has(id) || ackedRef.current.has(id)) return;
      ackInFlightRef.current.add(id);
      const response = await gamePost('/api/game/wendao/agenda/ack', { id }, t);
      ackInFlightRef.current.delete(id);
      if (response.data) {
        ackedRef.current.add(id);
        setAgenda((current) =>
          current?.back?.id === id ? { ...current, back: undefined } : current,
        );
      }
    },
    [t, uid],
  );

  useEffect(() => {
    if (agenda?.back?.id && agenda.back.id === backSeen && !agenda.back.seen) {
      ackReturn(backSeen);
    }
  }, [agenda?.back, backSeen, ackReturn]);

  const unseenReturn =
    agenda?.back?.id && !agenda.back.seen && agenda.back.id !== backSeen
      ? agenda.back
      : null;

  // 单哨兵 Browser Back 守卫：弹窗/抽屉/子视图/战斗锁激活时拦住浏览器返回键，不污染历史栈。
  const confirmOpenRef = useRef(confirmOpen);
  confirmOpenRef.current = confirmOpen;
  const hasHistoryGuardRef = useRef(false);
  const ignoringPopRef = useRef(false);
  const exitingRef = useRef(false);
  const pendingPartUrlRef = useRef(null);
  const sentinelDirtyPartRef = useRef(null);
  const popFallbackTimerRef = useRef(null);

  const commitPartUrl = useCallback(
    (nextPart) => {
      const keepGuard =
        hasHistoryGuardRef.current && canUseBrowserHistoryGuard();
      const prevUsr =
        keepGuard &&
        window.history.state?.usr &&
        typeof window.history.state.usr === 'object'
          ? window.history.state.usr
          : null;
      setParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          updated.set('part', nextPart);
          if (updated.get('tab') === 'cave') updated.delete('tab');
          if (nextPart !== 'cave') updated.delete('view');
          return updated;
        },
        keepGuard
          ? {
              replace: true,
              state: { ...(prevUsr || {}), __wendaoGuard: true },
            }
          : { replace: true },
      );
      if (keepGuard) {
        sentinelDirtyPartRef.current = nextPart;
        if (
          typeof window.history?.replaceState === 'function' &&
          !isGuardHistoryState(window.history.state)
        ) {
          window.history.replaceState(
            withGuardHistoryState(window.history.state),
            '',
            window.location.href,
          );
        }
      } else {
        sentinelDirtyPartRef.current = null;
      }
      // 弹出哨兵时 BrowserRouter 会先读到旧板块，基历史项更新前保持新板块可见。
      setOptimisticPart(keepGuard ? nextPart : null);
    },
    [setParams],
  );

  // 启动时若 URL 为旧格式 ?part=journey&tab=cave，平滑归一到 ?part=cave。
  useEffect(() => {
    if (requestedPart === 'journey' && requestedTab === 'cave') {
      commitPartUrl('cave');
    }
  }, [requestedPart, requestedTab, commitPartUrl]);

  const [guardSyncTick, setGuardSyncTick] = useState(0);
  const sheetCount = sheetStack.length;
  const needsGuard =
    confirmOpen ||
    sheetCount > 0 ||
    effectiveCombatLock ||
    backHandlerCount > 0;

  useEffect(() => {
    if (!canUseBrowserHistoryGuard()) return;
    const actuallyNeeds =
      confirmOpenRef.current ||
      sheetStackRef.current.length > 0 ||
      isCombatLocked() ||
      backHandlersRef.current.length > 0;
    if (actuallyNeeds) {
      if (!hasHistoryGuardRef.current) {
        window.history.pushState(
          withGuardHistoryState(window.history.state),
          '',
          window.location.href,
        );
        hasHistoryGuardRef.current = true;
      }
      return;
    }
    if (exitingRef.current) return;
    if (hasHistoryGuardRef.current) {
      hasHistoryGuardRef.current = false;
      if (!pendingPartUrlRef.current && sentinelDirtyPartRef.current) {
        pendingPartUrlRef.current = sentinelDirtyPartRef.current;
        setOptimisticPart(sentinelDirtyPartRef.current);
      }
      sentinelDirtyPartRef.current = null;
      if (isGuardHistoryState(window.history.state)) {
        ignoringPopRef.current = true;
        window.history.back();
        clearTimeout(popFallbackTimerRef.current);
        popFallbackTimerRef.current = setTimeout(() => {
          ignoringPopRef.current = false;
          if (pendingPartUrlRef.current) {
            const next = pendingPartUrlRef.current;
            pendingPartUrlRef.current = null;
            commitPartUrl(next);
          }
        }, 60);
      } else if (pendingPartUrlRef.current) {
        const next = pendingPartUrlRef.current;
        pendingPartUrlRef.current = null;
        commitPartUrl(next);
      }
    }
  }, [
    needsGuard,
    confirmOpen,
    sheetCount,
    effectiveCombatLock,
    backHandlerCount,
    guardSyncTick,
    commitPartUrl,
    isCombatLocked,
  ]);

  // BrowserRouter 可在同一次 popstate 派发中先提交旧 URL。仅更新回写函数，
  // 避免因搜索参数变化而卸载还没收到事件的监听器，并误清回退计时器。
  const commitPartUrlRef = useRef(commitPartUrl);
  useLayoutEffect(() => {
    commitPartUrlRef.current = commitPartUrl;
  }, [commitPartUrl]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.addEventListener) {
      return undefined;
    }
    const onPopState = () => {
      clearTimeout(popFallbackTimerRef.current);
      if (ignoringPopRef.current) {
        ignoringPopRef.current = false;
        if (pendingPartUrlRef.current) {
          const next = pendingPartUrlRef.current;
          pendingPartUrlRef.current = null;
          commitPartUrlRef.current(next);
        }
        return;
      }
      if (!hasHistoryGuardRef.current) return;
      hasHistoryGuardRef.current = false;

      const dirtyPart = sentinelDirtyPartRef.current;
      sentinelDirtyPartRef.current = null;
      if (dirtyPart) {
        commitPartUrlRef.current(dirtyPart);
      }

      let stillNeeds = false;
      let shouldSyncGuard = false;
      const highPriority = pickTopBackHandler(backHandlersRef.current, 100);
      if (confirmOpenRef.current && cancelConfirmRef?.current) {
        const cancelled = cancelConfirmRef.current();
        stillNeeds =
          cancelled === false ||
          sheetStackRef.current.length > 0 ||
          isCombatLocked() ||
          backHandlersRef.current.length > 0;
      } else if (highPriority) {
        shouldSyncGuard = true;
        highPriority.fn();
        stillNeeds =
          backHandlersRef.current.some((item) => item !== highPriority) ||
          sheetStackRef.current.length > 0 ||
          isCombatLocked();
      } else if (sheetStackRef.current.length > 0) {
        shouldSyncGuard = true;
        const remaining = sheetStackRef.current.length - 1;
        setSheetStack((prev) => prev.slice(0, -1));
        stillNeeds =
          remaining > 0 ||
          isCombatLocked() ||
          backHandlersRef.current.length > 0;
      } else if (backHandlersRef.current.length > 0) {
        shouldSyncGuard = true;
        const topHandler = pickTopBackHandler(backHandlersRef.current);
        topHandler?.fn?.();
        stillNeeds =
          backHandlersRef.current.some((item) => item !== topHandler) ||
          isCombatLocked();
      } else if (isCombatLocked()) {
        notifyApi?.(
          t('战斗中离开本页会放弃这一场，用掉的挑战不退。'),
          'warning',
        );
        stillNeeds = true;
      }

      if (stillNeeds && canUseBrowserHistoryGuard()) {
        window.history.pushState(
          withGuardHistoryState(window.history.state),
          '',
          window.location.href,
        );
        hasHistoryGuardRef.current = true;
      } else if (shouldSyncGuard) {
        setGuardSyncTick((n) => n + 1);
      }
    };

    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (confirmOpenRef.current || isGameOverlayOpen()) return;
      const highPriority = pickTopBackHandler(backHandlersRef.current, 100);
      if (highPriority) {
        event.preventDefault();
        highPriority.fn();
        return;
      }
      if (sheetStackRef.current.length > 0) {
        event.preventDefault();
        setSheetStack((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
        return;
      }
      if (backHandlersRef.current.length > 0) {
        event.preventDefault();
        const topHandler = pickTopBackHandler(backHandlersRef.current);
        topHandler?.fn?.();
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(popFallbackTimerRef.current);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cancelConfirmRef, isCombatLocked, notifyApi, t]);

  const schedulePartSwitch = useCallback(
    (nextPart, willDropGuard) => {
      if (
        willDropGuard &&
        canUseBrowserHistoryGuard() &&
        hasHistoryGuardRef.current &&
        isGuardHistoryState(window.history.state)
      ) {
        setOptimisticPart(nextPart);
        pendingPartUrlRef.current = nextPart;
      } else {
        commitPartUrl(nextPart);
      }
    },
    [commitPartUrl],
  );

  const setPart = useCallback(
    (nextPart) => {
      if (!VALID_PARTS.includes(nextPart)) return;
      const droppingSheets = sheetStackRef.current.length > 0;
      if (nextPart === part) {
        setFocus(null);
        if (droppingSheets) closeAllSheets();
        return;
      }
      if (isCombatLocked()) {
        notifyApi?.(
          t('战斗中离开本页会放弃这一场，用掉的挑战不退。'),
          'warning',
        );
        return;
      }
      setFocus(null);
      if (droppingSheets) closeAllSheets();
      schedulePartSwitch(
        nextPart,
        droppingSheets &&
          !confirmOpenRef.current &&
          !isCombatLocked() &&
          backHandlersRef.current.length === 0,
      );
    },
    [closeAllSheets, isCombatLocked, notifyApi, part, schedulePartSwitch, t],
  );

  const journeyNode = agenda?.goal?.key === 'node' ? agenda.goal.s : undefined;
  const go = useCallback(
    (rawTarget) => {
      const target = normalizeWendaoTarget(rawTarget, journeyNode);
      if (!target) return;
      if (isCombatLocked()) {
        notifyApi?.(
          t('战斗中离开本页会放弃这一场，用掉的挑战不退。'),
          'warning',
        );
        return;
      }
      const droppingSheets = sheetStackRef.current.length > 0;
      if (droppingSheets) closeAllSheets();
      focusSeqRef.current += 1;
      setFocus({ ...target, seq: focusSeqRef.current });
      schedulePartSwitch(
        target.part,
        droppingSheets &&
          !confirmOpenRef.current &&
          !isCombatLocked() &&
          backHandlersRef.current.length === 0,
      );
    },
    [
      closeAllSheets,
      isCombatLocked,
      journeyNode,
      notifyApi,
      schedulePartSwitch,
      t,
    ],
  );

  const clearFocus = useCallback(() => setFocus(null), []);

  const triggerWinBanner = useCallback((payload) => {
    announceWin(payload);
  }, []);

  const triggerCelebrate = useCallback(
    (opts = 1) => {
      const container = portalContainer?.();
      if (opts && typeof opts === 'object') {
        celebrate({ ...opts, container: opts.container || container });
      } else {
        celebrate({ strength: opts, container });
      }
    },
    [portalContainer],
  );

  const exitToGames = useCallback(() => {
    const leave = () => {
      exitingRef.current = true;
      sentinelDirtyPartRef.current = null;
      pendingPartUrlRef.current = null;
      navigate('/games');
    };
    if (isCombatLocked() && confirmApi) {
      confirmApi({
        title: t('返回游戏中心'),
        content: t('战斗中离开本页会放弃这一场，用掉的挑战不退。'),
        onOk: leave,
      });
      return;
    }
    leave();
  }, [confirmApi, isCombatLocked, navigate, t]);

  const hasActiveRules = Boolean(hasSideByPart[part]);

  const value = useMemo(
    () => ({
      inPhoneShell: true,
      info,
      setInfo,
      reload,
      loading,
      unavailable,
      balance,
      setBalance,
      symbol,
      part,
      setPart,
      mountedParts,
      focus,
      clearFocus,
      go,
      agenda,
      agendaError,
      agendaReady,
      loadAgenda,
      refreshAgenda,
      ackReturn,
      unseenReturn,
      heroState,
      worldState,
      sectState,
      riftState,
      patchState,
      syncTravelHero,
      syncDuelState,
      syncSectState,
      syncRiftState,
      portalContainer,
      confirm: confirmApi,
      notify: notifyApi,
      openSheet,
      closeSheet,
      closeAllSheets,
      activeSheet,
      sheetStack,
      registerBackHandler,
      combatLock: effectiveCombatLock,
      setCombatLock,
      immersiveNode,
      setImmersive,
      hasActiveRules,
      setPartHasSide,
      triggerWinBanner,
      triggerCelebrate,
      exitToGames,
    }),
    [
      info,
      setInfo,
      reload,
      loading,
      unavailable,
      balance,
      setBalance,
      symbol,
      part,
      setPart,
      mountedParts,
      focus,
      clearFocus,
      go,
      agenda,
      agendaError,
      agendaReady,
      loadAgenda,
      refreshAgenda,
      ackReturn,
      unseenReturn,
      heroState,
      worldState,
      sectState,
      riftState,
      patchState,
      syncTravelHero,
      syncDuelState,
      syncSectState,
      syncRiftState,
      portalContainer,
      confirmApi,
      notifyApi,
      openSheet,
      closeSheet,
      closeAllSheets,
      activeSheet,
      sheetStack,
      registerBackHandler,
      effectiveCombatLock,
      setCombatLock,
      immersiveNode,
      hasActiveRules,
      setPartHasSide,
      triggerWinBanner,
      triggerCelebrate,
      exitToGames,
    ],
  );

  return (
    <WendaoClockContext.Provider value={clock}>
      <WendaoContext.Provider value={value}>{children}</WendaoContext.Provider>
    </WendaoClockContext.Provider>
  );
};
