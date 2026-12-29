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
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, Toast } from '@douyinfe/semi-ui';
import {
  ArrowLeft,
  Compass,
  FlaskConical,
  Gem,
  Hammer,
  Leaf,
  Map as MapIcon,
  Shield,
  ShoppingBag,
  Sprout,
  Star,
  Store,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { playSkillFeedback, SkillSide } from '../common/skill';
import { Floaters, celebrate, useFloaters } from '../common/effects';
import { playSound } from '../common/sound';
import { gameGet, gamePost, gamePostOnce, withTurnstile } from '../common/api';
import { WendaoLayout, WendaoSuspense, useWendaoPart } from '../wendao/shell';
import { WendaoPanelContext, useWendao } from '../wendao/store';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import { useVisiblePolling } from '../common/useVisiblePolling';
import Overview from './Overview';
import { readSectThemeHeader } from './sect_theme_advisor';
import Disciples from './Disciples';
import Missions from './Missions';
import Alchemy from './Alchemy';
import Tournament from './Tournament';
import Shop from './Shop';
import Arena from './Arena';
import Garden from './Garden';
import PathPanel from './PathPanel';
import { manualEventSentence } from './manual';
import { grandArrayEventSentence } from './SectArrayPanel';
import { expeditionEventSentence } from './expedition';
import { dailyExpired, dailyPending } from './DailyPanel';
import { dailyField } from './daily';
import { expiredRiddleReset as expiredUTCReset } from './DaoRiddleCard';
import MeritSteleCard from './MeritSteleCard';
import SectWeeklyExamCard from './SectWeeklyExamCard';
import { expiredPatrolReset } from './PatrolBountyCard';
import {
  SectTextProvider,
  eventSentence,
  formatAmount,
  pillName,
  useSectText,
} from './parts';
import { PILLS, RARES } from './text';
import './sect.css';
import './sect_theme.css';
import './sect_economy.css';

const Alliance = React.lazy(() => import('./Alliance'));
const Market = React.lazy(() => import('./Market'));
const Outposts = React.lazy(() => import('./Outposts'));

const RESOURCE_BAR = [
  { key: 'stone', Icon: Gem },
  { key: 'herb', Icon: Leaf },
  { key: 'ore', Icon: Hammer },
  { key: 'rep', Icon: Star },
];

const VALID_TABS = new Set([
  'overview',
  'disciples',
  'outposts',
  'missions',
  'garden',
  'alchemy',
  'market',
  'shop',
  'tournament',
  'arena',
  'alliance',
]);

// 处于宗门页时每分钟用只读接口刷新一次奇遇、招贤与派遣状态；共用 Store 的单调秒表推进倒计时与资源。
const SYNC_INTERVAL = 60 * 1000;

const SectPage = () => {
  const { t } = useTranslation();
  const text = useSectText();
  const { info, patch, reload } = useWendaoPart('sect');
  const shell = useWendao();
  const panel = useContext(WendaoPanelContext);
  const isActive = panel?.isActive ?? true;
  const inPhoneShell = Boolean(shell?.inPhoneShell);
  const focus = shell?.focus;
  const refreshAgenda = shell?.refreshAgenda;
  const patchState = shell?.patchState;
  const syncSectState = shell?.syncSectState;
  const syncTravelHero = shell?.syncTravelHero;
  const registerBackHandler = shell?.registerBackHandler;
  const notify = shell?.notify;
  const triggerCelebrate = shell?.triggerCelebrate;
  const triggerWinBanner = shell?.triggerWinBanner;
  const combatLock = Boolean(shell?.combatLock);
  const sectState = shell?.sectState;
  const heroState = shell?.heroState;
  const now = shell?.now || Math.floor(Date.now() / 1000);

  const focused = focus?.part === 'sect' ? focus : null;
  const turnstile = usePlayTurnstile(info?.play_turnstile);

  const sect = sectState?.sect ?? null;
  const standing = sectState?.standing ?? null;
  const outposts = sectState?.outposts ?? null;
  const lineage = sectState?.lineage ?? null;

  const [tab, setTab] = useState(() =>
    focused?.tab && VALID_TABS.has(focused.tab) ? focused.tab : 'overview',
  );
  const [missionMode, setMissionMode] = useState('daily');
  const [round, setRound] = useState(null);
  const [arenaRound, setArenaRound] = useState(null);
  const [tournamentRetry, setTournamentRetry] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clearError = useCallback(() => setError(''), []);
  const [floaters, addFloater] = useFloaters();
  // 最近一次操作的结果写成几行字留在台面上：飘字跟随“减少动态效果”可能不播放，结果要始终看得到。
  const [notice, setNotice] = useState(null);
  const busyRef = useRef(false);
  const initialMountRef = useRef(false);
  const bootedStorehouseRef = useRef(false);
  const lastFocusSeqRef = useRef(focused?.seq ?? 0);
  const lastHeroSyncRef = useRef(null);
  const lastDailySyncRef = useRef(0);

  const elapsed = sect?.now ? Math.max(0, now - sect.now) : 0;

  const fireCelebrate = useCallback(
    (strength = 1) => {
      if (triggerCelebrate) triggerCelebrate(strength);
      else celebrate(strength);
    },
    [triggerCelebrate],
  );

  // 一次操作里发生的事：资源与丹药的增减飘字，重要的事写成一句话飘出来，并配上音效。一键收获、一键结算这类一次办几件
  // 的操作，资源与丹药按种类合计成一笔。
  const showEvents = useCallback(
    (events, patrolDay) => {
      const lines = [];
      const gains = [];
      // totals 按出现的先后记每种资源、灵药、丹药的合计：资源写成「+60 灵石」，灵药与丹药写成「回春丹 +2」。
      const totals = new Map();
      let row = 0;
      const float = (line, kind) => {
        addFloater(line, { x: 50, y: 18 + row * 8, kind });
        row += 1;
      };
      for (const ev of events) {
        switch (ev.k) {
          case 'res':
          case 'rare':
          case 'pill': {
            const key = `${ev.k}:${ev.s}`;
            const total = totals.get(key) || { kind: ev.k, s: ev.s, n: 0 };
            total.n += ev.n;
            totals.set(key, total);
            break;
          }
          case 'harvest':
            playSound(ev.n === 2 ? 'win' : 'coin');
            float(eventSentence(ev, text, t), 'gold');
            break;
          case 'garden_water':
          case 'garden_pick':
          case 'daily':
            playSound('sparkle');
            break;
          case 'hero_essence':
            gains.push(t('wendao.activityChests.reward.essence', { n: ev.n }));
            break;
          case 'hero_activity_chest':
          case 'daily_chest':
            playSound('win');
            fireCelebrate(1);
            break;
          case 'realm':
            playSound('win');
            fireCelebrate(1);
            float(eventSentence(ev, text, t), 'gain');
            break;
          case 'break_fail':
          case 'injured':
            playSound('lose');
            float(eventSentence(ev, text, t), 'bad');
            break;
          case 'outpost_build':
          case 'outpost_upgrade':
          case 'outpost_station':
          case 'outpost_recall':
          case 'lineage_recruit':
          case 'officer_appoint':
          case 'officer_vacate':
          case 'built':
          case 'joined':
          case 'talent':
            playSound('sparkle');
            float(eventSentence(ev, text, t), 'gain');
            break;
          case 'chronicle':
            playSound('win');
            fireCelebrate(1);
            float(eventSentence(ev, text, t), 'gold');
            break;
          case 'grand_array':
            playSound('win');
            fireCelebrate(1);
            float(grandArrayEventSentence(ev, t), 'gold');
            break;
          case 'grand_array_stance':
            playSound('sparkle');
            float(grandArrayEventSentence(ev, t), 'gain');
            break;
          case 'charm':
          case 'expedition_start':
            playSound('sparkle');
            float(expeditionEventSentence(ev, text, t), 'gain');
            break;
          case 'expedition_step':
            playSound(ev.s === 'bold_fail' ? 'lose' : 'coin');
            float(
              expeditionEventSentence(ev, text, t),
              ev.s === 'bold_fail' ? 'bad' : 'gold',
            );
            break;
          case 'expedition_essence':
            playSound('sparkle');
            float(expeditionEventSentence(ev, text, t), 'gain');
            break;
          case 'expedition':
            playSound(ev.n === 0 ? 'lose' : 'win');
            if (ev.n === 1) fireCelebrate(1);
            float(
              expeditionEventSentence(ev, text, t),
              ev.n === 0 ? 'bad' : 'gold',
            );
            break;
          case 'mission':
            playSound(ev.n > 0 ? 'coin' : 'lose');
            float(eventSentence(ev, text, t), ev.n > 0 ? 'gold' : 'bad');
            break;
          case 'bottleneck':
          case 'layer':
            float(eventSentence(ev, text, t), 'gain');
            break;
          case 'path_found':
            playSound('win');
            fireCelebrate(1);
            float(eventSentence(ev, text, t), 'gain');
            break;
          case 'path_join':
          case 'path_rank':
            playSound('sparkle');
            float(eventSentence(ev, text, t), 'gain');
            break;
          case 'path_stipend':
          case 'path_exchange':
            playSound('coin');
            break;
          case 'item':
            playSound('sparkle');
            lines.push(t('使用：{{name}}', { name: text.items[ev.s]?.name }));
            float(
              t('使用：{{name}}', { name: text.items[ev.s]?.name }),
              'gain',
            );
            break;
          default:
        }
        if (!['res', 'pill', 'rare', 'layer'].includes(ev.k)) {
          const line =
            manualEventSentence(ev, t) ||
            grandArrayEventSentence(ev, t) ||
            expeditionEventSentence(ev, text, t) ||
            eventSentence(ev, text, t);
          if (line) lines.push(line);
        }
      }
      for (const total of totals.values()) {
        if (total.n === 0) continue;
        const amount = `${total.n > 0 ? '+' : ''}${total.n}`;
        const gain =
          total.kind === 'res'
            ? `${amount} ${text.resources[total.s]}`
            : `${total.kind === 'pill' ? pillName(text, total.s) : text.rares[total.s]} ${amount}`;
        gains.push(gain);
        float(
          gain,
          total.n < 0 ? 'bad' : total.kind === 'res' ? 'gold' : 'gain',
        );
      }
      if (lines.length || gains.length) {
        setNotice({ lines, gains: gains.join(' · '), patrolDay });
      }
    },
    [addFloater, fireCelebrate, t, text],
  );

  // 每次宗门写操作立刻回写统一 Store，让顶栏灵石、储物袋与下院/师承切片实时生效。
  const accept = useCallback(
    (data) => {
      if (!data) return;
      const partial = {};
      if ('sect' in data && data.sect) partial.sect = data.sect;
      if ('standing' in data && data.standing) partial.standing = data.standing;
      if ('outposts' in data) partial.outposts = data.outposts;
      if ('lineage' in data) partial.lineage = data.lineage;
      if ('balance' in data && data.balance !== undefined) {
        partial.balance = data.balance;
      }
      if (Object.keys(partial).length > 0) patchState?.(partial);
    },
    [patchState],
  );

  const acceptSect = useCallback((next) => accept({ sect: next }), [accept]);

  // 响应站内跳转 focus({ part: 'sect', tab, region, seq })。
  useEffect(() => {
    if (!focused) return;
    if (focused.seq && focused.seq === lastFocusSeqRef.current) return;
    if (focused.seq) lastFocusSeqRef.current = focused.seq;
    if (focused.tab && VALID_TABS.has(focused.tab)) {
      setMissionMode('daily');
      setTab(focused.tab);
    }
  }, [focused]);

  // 读只读 /sect/outpost 刷新宗门与下院/师承切片（Store 内部按写序号防覆盖并去重在途请求）。
  const sync = useCallback(async () => {
    if (busyRef.current) return;
    await syncSectState?.();
  }, [syncSectState]);

  const post = useCallback(
    async (url, body, send = gamePost) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      setError('');
      try {
        const response = await send(url, body, t);
        if (response.data) {
          refreshAgenda?.();
          if (response.data.replayed) {
            const msg = t('网络刚才断了一下，这一步上次已经做完了');
            if (notify) notify(msg, 'info');
            else Toast.info(msg);
          }
          return response.data;
        }
        playSound('error');
        setError(response.error);
        return null;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [notify, refreshAgenda, t],
  );

  const act = useCallback(
    async (action, fields = {}) => {
      setNotice(null);
      const isChest = action === 'claim_activity_chest';
      const data = await post(
        isChest
          ? '/api/game/wendao/hero/action'
          : '/api/game/wendao/sect/action',
        { action, ...fields },
        gamePostOnce,
      );
      if (!data) {
        // 另一页可能已改变进度，仪式或丹炉也可能已跨 UTC 日，刷新后由掌门重新确认。
        if (
          action === 'hearth_tune' ||
          action === 'dao_riddle' ||
          action === 'tome_study' ||
          action === 'tome_milestone_claim' ||
          action === 'merit_stipend' ||
          action === 'weekly_exam_claim' ||
          action === 'patrol_bounty' ||
          action === 'garden_ward' ||
          action === 'garden_brew' ||
          action === 'unlock_sect_theme' ||
          action === 'set_sect_theme' ||
          action === 'upgrade_manual' ||
          action === 'mentor_teach' ||
          action === 'disciple_study' ||
          action === 'start_expedition' ||
          action === 'expedition_step'
        ) {
          await sync();
        }
        if (isChest) await syncTravelHero?.();
        return false;
      }
      if (isChest) patchState?.(data);
      else accept(data);
      if (data.weekly_exam_receipt?.gain?.essence) syncTravelHero?.();
      showEvents(
        data.events || [],
        action === 'patrol_bounty' ? fields.expected_day : undefined,
      );
      return true;
    },
    [accept, patchState, post, showEvents, sync, syncTravelHero],
  );

  const actOutpost = async (action, fields = {}) => {
    setNotice(null);
    const data = await post(
      '/api/game/wendao/sect/outpost',
      { action, ...fields },
      gamePostOnce,
    );
    if (!data) {
      await sync();
      return false;
    }
    accept(data);
    showEvents(data.events || []);
    return true;
  };

  const actLineage = async (action, fields = {}) => {
    setNotice(null);
    const data = await post(
      '/api/game/wendao/sect/lineage',
      { action, ...fields },
      gamePostOnce,
    );
    if (!data) {
      await sync();
      return false;
    }
    accept(data);
    showEvents(data.events || []);
    return true;
  };

  // 身份操作：拜入、退出、开宗立派、领俸禄、上交、换宝库。开宗以后切回宗门枢纽。
  const actPath = async (action, fields = {}) => {
    setNotice(null);
    const data = await post(
      '/api/game/wendao/sect/path',
      { action, ...fields },
      gamePostOnce,
    );
    if (!data) return false;
    accept(data);
    showEvents(data.events || []);
    if (action === 'found') setTab('overview');
    return true;
  };

  const buyItem = async (item, count) => {
    setNotice(null);
    const data = await post(
      '/api/game/wendao/sect/shop/buy',
      { item, count },
      gamePostOnce,
    );
    if (!data) return;
    playSound('coin');
    accept(data);
    patch({ balance: data.balance });
  };

  // 首次挂载：用只读 GET /sect/outpost 同步宗门切片（不重复请求），同时探测未结束的大比与论剑对局。
  const loaded = Boolean(info);
  useEffect(() => {
    if (!loaded || initialMountRef.current) return;
    initialMountRef.current = true;
    if (!sectState?.loaded && !sectState?.loading && !sectState?.error) {
      syncSectState?.();
    }
    gameGet('/api/game/wendao/sect/tournament', t).then((response) => {
      const session = response.data?.session;
      if (session?.status === 'playing') {
        setRound(session);
        setTab('tournament');
      }
    });
    gameGet('/api/game/wendao/sect/arena/battle', t).then((response) => {
      const session = response.data?.session;
      if (session?.status === 'playing') {
        setArenaRound(session);
        setTab('arena');
      }
    });
  }, [
    loaded,
    sectState?.loaded,
    sectState?.loading,
    sectState?.error,
    syncSectState,
    t,
  ]);

  // 全新账号尚未创建主角时，只读 /sect/outpost 返回 sect: null，此时补发一次 sync 建立散修储物处。
  useEffect(() => {
    if (
      !loaded ||
      !sectState?.loaded ||
      sectState?.sect ||
      sectState?.loading ||
      sectState?.error ||
      bootedStorehouseRef.current
    ) {
      return;
    }
    bootedStorehouseRef.current = true;
    gamePost('/api/game/wendao/sect/action', { action: 'sync' }, t).then(
      (response) => {
        if (response.data) {
          accept(response.data);
          showEvents(response.data.events || []);
        } else {
          bootedStorehouseRef.current = false;
          setError(response.error || t('加载失败，请刷新重试'));
        }
      },
    );
  }, [
    accept,
    loaded,
    sectState?.error,
    sectState?.loaded,
    sectState?.loading,
    sectState?.sect,
    showEvents,
    t,
  ]);

  // 主角在历练中选定道途或突破大境界后，仅在身份/境界滞后时同步一次只读视图，保持开宗与晋升门槛实时一致。
  const heroRealm = heroState?.hero?.realm;
  const hasHero = Boolean(heroState?.hero);
  const heroSyncKey = hasHero ? `1:${heroRealm ?? 0}` : '0';
  useEffect(() => {
    if (!loaded || !sectState?.loaded) return;
    if (lastHeroSyncRef.current === null) {
      lastHeroSyncRef.current = heroSyncKey;
      return;
    }
    if (lastHeroSyncRef.current === heroSyncKey) return;
    lastHeroSyncRef.current = heroSyncKey;
    if (hasHero && (!standing?.identity || standing.realm !== heroRealm)) {
      syncSectState?.();
    }
  }, [
    hasHero,
    heroRealm,
    heroSyncKey,
    loaded,
    sectState?.loaded,
    standing?.identity,
    standing?.realm,
    syncSectState,
  ]);

  const canSync = loaded && Boolean(sect) && isActive && !combatLock;
  useVisiblePolling(sync, SYNC_INTERVAL, canSync);

  // 换日后空闲时只主动刷新一次，失败或收到旧快照时由常规轮询重试。
  const canSyncDaily = canSync && !busy && !sectState?.loading;
  const expiredResetAt = dailyExpired(sect?.daily, now)
    ? sect.daily.reset_at
    : 0;
  // 各项 UTC 日常与本地功课同时过期时合并为一次同步。
  const meritResetAt = expiredUTCReset(sect?.merit_stele?.day, now);
  const weeklyExam = useMemo(() => dailyField(sect, 'weekly_exam'), [sect]);
  const examEnd = useMemo(
    () => dailyField(weeklyExam, 'reset_at'),
    [weeklyExam],
  );
  const hasExamEnd = Number.isSafeInteger(examEnd) && examEnd > 0;
  const examResetAt = hasExamEnd && now >= examEnd ? examEnd : 0;
  const patrolResetAt = expiredPatrolReset(sect?.patrol_bounty?.day, now);
  const syncResetAt = Math.max(
    expiredResetAt,
    expiredUTCReset(sect?.garden_ward?.day, now),
    expiredUTCReset(sect?.garden_brew?.day, now),
    tab === 'disciples' && dailyExpired(sect?.mentor_teaching, now)
      ? sect.mentor_teaching.reset_at
      : 0,
    tab === 'disciples' && dailyExpired(sect?.disciple_study, now)
      ? sect.disciple_study.reset_at
      : 0,
    expiredUTCReset(sect?.dao_riddle?.day, now),
    dailyExpired(sect?.tome_study, now) ? sect.tome_study.reset_at : 0,
    meritResetAt,
    examResetAt,
    patrolResetAt,
  );
  useEffect(() => {
    if (!canSyncDaily || syncResetAt <= lastDailySyncRef.current) return;
    lastDailySyncRef.current = syncResetAt;
    sync();
  }, [canSyncDaily, syncResetAt, sync]);

  const settleTournamentResult = useCallback(
    (data) => {
      if (!data?.result) return;
      patch({
        balance: data.result.balance,
        progress: data.result.progress,
        best_score: data.result.best_score,
      });
      if (data.result.balance !== undefined) {
        patchState?.({ balance: data.result.balance });
      }
      if (inPhoneShell) {
        if (!data.result.rejected) {
          if (data.tournament.wins >= 3 || data.result.reward > 0) {
            playSound('win');
            fireCelebrate(data.result.reward > 0 ? 1.2 : 1);
            if (data.result.reward > 0) {
              triggerWinBanner?.({
                win: data.result.reward,
                reward: true,
              });
            }
          } else {
            playSound('lose');
          }
        }
      } else {
        playSkillFeedback(data.result, data.tournament.wins >= 3);
      }
      reload?.(true);
      sync();
    },
    [
      fireCelebrate,
      inPhoneShell,
      patch,
      patchState,
      reload,
      sync,
      triggerWinBanner,
    ],
  );

  const startTournament = async (team) => {
    setTournamentRetry(null);
    const data = await post(
      withTurnstile('/api/game/wendao/sect/tournament/start', turnstile.take()),
      { team },
    );
    if (!data) return;
    playSound('start');
    setRound(data);
    sync();
  };

  const move = async (action, index = 0) => {
    if (!round || round.status !== 'playing') return;
    setTournamentRetry(null);
    const data = await post('/api/game/wendao/sect/tournament/action', {
      session_id: round.session_id,
      version: round.version,
      action,
      index,
    });
    if (!data) {
      const response = await gameGet(
        `/api/game/wendao/sect/tournament?session_id=${round.session_id}`,
        t,
      );
      const latest = response.data?.session;
      if (latest) {
        setRound(latest);
        if (latest.status === 'finished') {
          settleTournamentResult(latest);
          return;
        }
      }
      setTournamentRetry({ action, index });
      return;
    }
    setRound(data);
    const last = data.tournament.last;
    if (action !== 'pick' && last) {
      playSound(last.dealt + last.counter > 0 ? 'hit' : 'click');
    }
    if (data.result) {
      settleTournamentResult(data);
    }
  };

  const backFromTournament = () => {
    setRound(null);
    setTournamentRetry(null);
    setError('');
  };

  const founded = sect?.founded === true;
  const themeHeader = useMemo(
    () => (founded ? readSectThemeHeader(sect) : null),
    [founded, sect],
  );
  const active = founded ? (themeHeader?.active ?? 'bamboo') : undefined;
  const activeTab = founded
    ? VALID_TABS.has(tab)
      ? tab
      : 'overview'
    : ['garden', 'shop'].includes(tab)
      ? tab
      : 'overview';

  // 进入任一子模块时登记返回栈（priority 20，低于串门 30、斗法浮层 40、抽屉 100），浏览器返回或 Escape 干净退回宗门总览。
  useEffect(() => {
    if (
      !isActive ||
      !sect ||
      activeTab === 'overview' ||
      !registerBackHandler
    ) {
      return undefined;
    }
    return registerBackHandler(() => setTab('overview'), 20);
  }, [isActive, sect, activeTab, registerBackHandler]);

  const res = sect?.res || {};
  const rates = sect?.rates || {};
  // 资源按每小时的产出往前推，到下一次同步时由服务端校准。
  const projected = (key) =>
    key === 'rep'
      ? res.rep || 0
      : (res[key] || 0) + ((rates[key] || 0) * elapsed) / 3600;
  const disciples = Array.isArray(sect?.disciples) ? sect.disciples : [];
  const missions = Array.isArray(sect?.missions) ? sect.missions : [];
  const gardenPlots = Array.isArray(sect?.garden?.plots)
    ? sect.garden.plots
    : [];
  const readyMissions = missions.filter((m) => m?.end <= now).length;
  const pills = sect?.pills || {};
  const rares = sect?.rare || {};
  const ripePlots = gardenPlots.filter(
    (plot) => plot?.crop && plot.ripe <= now,
  ).length;
  const breakthroughReady = disciples.some(
    (d) => d?.break_chance > 0 && !d.mission && !d.outpost && d.injured <= now,
  );

  const launcherItems = useMemo(() => {
    if (!sect || !founded) return [];
    return [
      {
        key: 'disciples',
        label: t('弟子'),
        Icon: Users,
        count: disciples.length,
        dot: breakthroughReady,
        headerMeta: `${disciples.length}/${sect.cap}`,
      },
      {
        key: 'outposts',
        label: t('下院'),
        Icon: MapIcon,
      },
      {
        key: 'missions',
        label: t('派遣'),
        Icon: Compass,
        dot: readyMissions > 0 || Boolean(sect.expedition?.active),
        badge: readyMissions > 0 ? readyMissions : 0,
        headerMeta: `${missions.length}/${sect.mission_slots}`,
      },
      {
        key: 'garden',
        label: t('灵田'),
        Icon: Sprout,
        dot: ripePlots > 0,
        badge: ripePlots > 0 ? ripePlots : 0,
        headerMeta: `${gardenPlots.length}`,
      },
      {
        key: 'alchemy',
        label: t('丹房'),
        Icon: FlaskConical,
      },
      {
        key: 'market',
        label: t('万宝阁'),
        Icon: Store,
      },
      {
        key: 'shop',
        label: t('商店'),
        Icon: ShoppingBag,
      },
      {
        key: 'tournament',
        label: t('大比'),
        Icon: Trophy,
        dot: round?.status === 'playing',
      },
      {
        key: 'arena',
        label: t('论剑'),
        Icon: Swords,
        dot: arenaRound?.status === 'playing',
      },
      {
        key: 'alliance',
        label: t('仙盟'),
        Icon: Shield,
      },
    ];
  }, [
    arenaRound?.status,
    breakthroughReady,
    disciples.length,
    founded,
    gardenPlots.length,
    missions.length,
    readyMissions,
    ripePlots,
    round?.status,
    sect,
    t,
  ]);

  const activeModule = launcherItems.find((item) => item.key === activeTab);

  const unfoundedTabs = useMemo(() => {
    if (!sect || founded) return [];
    return [
      {
        key: 'overview',
        label: t('身份'),
        dot: Boolean(
          standing?.stipend_ready ||
          (!expiredResetAt &&
            Array.isArray(sect.daily?.tasks) &&
            dailyPending(sect.daily)),
        ),
      },
      { key: 'garden', label: t('灵田'), dot: ripePlots > 0 },
      { key: 'shop', label: t('商店') },
    ];
  }, [expiredResetAt, founded, ripePlots, sect, standing?.stipend_ready, t]);

  // Only an expanded brief needs the details omitted from the sect and agenda.
  const loadAlliance = useCallback(async () => {
    const { data } = await gameGet('/api/game/wendao/sect/alliance', t);
    return data;
  }, [t]);

  const openModule = useCallback((key, mode = 'daily') => {
    if (!VALID_TABS.has(key)) return;
    setMissionMode(mode);
    setError('');
    setTab(key);
  }, []);

  const retryLoad = () => {
    setError('');
    bootedStorehouseRef.current = false;
    syncSectState?.();
  };

  const renderActivePanel = () => {
    if (!sect) return null;
    if (activeTab === 'garden') {
      return (
        <Garden
          sect={sect}
          now={now}
          busy={busy}
          act={act}
          post={post}
          onEvents={showEvents}
          onSync={sync}
        />
      );
    }
    if (activeTab === 'shop') {
      return (
        <Shop info={info} sect={sect} busy={busy} act={act} onBuy={buyItem} />
      );
    }
    if (!founded) {
      return (
        <PathPanel
          rules={info?.path}
          sect={sect}
          standing={standing}
          now={now}
          busy={busy}
          act={act}
          actPath={actPath}
          onDuelDone={(answer) => {
            accept(answer);
            showEvents(answer.events || []);
            refreshAgenda?.();
          }}
        />
      );
    }
    switch (activeTab) {
      case 'disciples':
        return (
          <Disciples
            sect={sect}
            lineage={lineage}
            outposts={outposts}
            now={now}
            elapsed={elapsed}
            busy={busy}
            act={act}
            actLineage={actLineage}
          />
        );
      case 'outposts':
        return (
          <Outposts
            outposts={outposts}
            sect={sect}
            occupied={lineage?.busy}
            standing={standing}
            now={now}
            busy={busy}
            act={actOutpost}
            focus={focused}
          />
        );
      case 'missions':
        return (
          <Missions
            initialMode={missionMode}
            sect={sect}
            now={now}
            busy={busy}
            act={act}
            occupied={outposts?.busy || []}
          />
        );
      case 'alchemy':
        return <Alchemy sect={sect} busy={busy} act={act} />;
      case 'tournament':
        return (
          <Tournament
            info={info}
            sect={sect}
            now={now}
            round={round}
            busy={busy}
            turnstile={turnstile}
            onStart={startTournament}
            onMove={move}
            onBack={backFromTournament}
            error={error}
            onRetry={
              tournamentRetry
                ? () => move(tournamentRetry.action, tournamentRetry.index)
                : null
            }
          />
        );
      case 'arena':
        return (
          <Arena
            sect={sect}
            now={now}
            busy={busy}
            post={post}
            round={arenaRound}
            setRound={setArenaRound}
            onSettled={sync}
            error={error}
            onClearError={clearError}
          />
        );
      case 'alliance':
        return (
          <Alliance
            sect={sect}
            now={now}
            busy={busy}
            post={post}
            onSect={acceptSect}
            onEvents={showEvents}
          />
        );
      case 'market':
        return (
          <Market
            sect={sect}
            now={now}
            busy={busy}
            post={post}
            onSect={acceptSect}
          />
        );
      default:
        return (
          <>
            {hasExamEnd && (
              <SectWeeklyExamCard
                exam={weeklyExam}
                resetAt={examEnd}
                expired={Boolean(examResetAt) || examEnd - now > 7 * 86400}
                busy={busy}
                act={act}
              />
            )}
            {!meritResetAt && (
              <MeritSteleCard sect={sect} busy={busy} act={act} />
            )}
            <Overview
              sect={sect}
              themeHeader={themeHeader}
              onArrayRefresh={syncTravelHero}
              occupied={lineage?.busy ?? outposts?.busy}
              manualRules={info?.manuals}
              now={now}
              busy={busy}
              act={act}
              outposts={outposts}
              agendaTodos={shell?.agenda?.todos}
              loadAlliance={isActive ? loadAlliance : undefined}
              onOpenTab={openModule}
            />
          </>
        );
    }
  };

  const bootError = !sect ? sectState?.error || error : '';
  const visiblePills = PILLS.filter(
    (pill) => pill !== 'peiyuan' || pills.peiyuan > 0,
  );
  const visibleRares = RARES.filter((rare) => rares[rare] > 0);
  const ActiveIcon = activeModule?.Icon;

  return (
    <WendaoLayout
      loading={loaded && !sect && !bootError}
      className='sc-page'
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('大比连胜')}
            extra={
              <>
                {founded && sect.stats && (
                  <SideBox
                    label={t('宗门战绩')}
                    value={sect.stats.best_rounds}
                    note={t(
                      '大比 {{n}} 次 · 夺魁 {{champions}} 次 · 突破 {{breaks}} 次',
                      {
                        n: sect.stats.tournaments,
                        champions: sect.stats.champions,
                        breaks: sect.stats.breakthroughs,
                      },
                    )}
                  />
                )}
                <SideBox label={t('玩法说明')}>
                  {sect && !founded ? (
                    <RuleList
                      items={[
                        t(
                          '散修无门无派：历练、闭关与秘境照常，资源放在自己的储物处',
                        ),
                        t(
                          '拜入正道宗门：每天领俸禄，上交资源或做每日功课攒贡献，在宗门宝库换丹药与灵药；累计贡献与境界够了自动晋升',
                        ),
                        t(
                          '每个宗门有一样门派加成；退出宗门身份与贡献清零，七天内不能再拜入',
                        ),
                        t(
                          '修到{{realm}}、攒够 {{n}} 灵石可以开宗立派：建起主殿与灵田，收下两名弟子，之后经营自己的宗门',
                          {
                            realm: text.realms[info.path?.found_realm],
                            n: info.path?.found_cost,
                          },
                        ),
                        t(
                          '游戏币只来自宗门大比与秘境；商店里丹药都能买，符箓只对自己的宗门有用，开宗以后才卖',
                        ),
                      ]}
                    />
                  ) : (
                    <RuleList
                      items={[
                        t(
                          '建筑每小时产出灵石、灵草与玄铁，弟子按资质与性格闭关修炼；离线最多结算 12 小时',
                        ),
                        t(
                          '派弟子外出历练带回资源与丹药，处理奇遇；修到第九层圆满要突破，失败会受伤',
                        ),
                        t(
                          '灵田种下灵种，熟了收获灵草、玄铁、丹药或灵药；可以去道友的灵田浇灌、顺手摘取',
                        ),
                        t(
                          '游戏币只来自宗门大比：按连胜场数领奖，挂机产出的资源不能换游戏币',
                        ),
                        t(
                          '论剑：设好守擂阵容登上论剑榜，挑战别的宗门按积分排名；仙盟：结盟捐资源升级，每周合力讨伐妖王',
                        ),
                        t(
                          '万宝阁：掌门之间用灵石买卖灵草、玄铁、丹药与灵药，也能指名赠送道友',
                        ),
                        t(
                          '商店里可以用游戏币买一次性的符箓与丹药，花掉的游戏币不退回',
                        ),
                        t('宗门存档保存在服务器上，换设备也能继续'),
                      ]}
                    />
                  )}
                </SideBox>
              </>
            }
          />
        )
      }
    >
      {bootError ? (
        <div className='wd-boot-state'>
          <p role='alert'>{bootError}</p>
          <Button onClick={retryLoad}>{t('重试')}</Button>
        </div>
      ) : (
        <div className='games-stage sc-stage' data-sect-theme={active}>
          {sect && (
            <div
              className='sc-resources is-sticky'
              data-testid='sect-resource-strip'
            >
              <div className='sc-res-grid'>
                {RESOURCE_BAR.map(({ key, Icon }) => (
                  <span key={key} className={`sc-res is-${key}`}>
                    <span className='sc-res-top'>
                      <Icon size={13} aria-hidden />
                      <span className='sc-res-name'>{text.resources[key]}</span>
                    </span>
                    <strong className='na-tabular-nums'>
                      {formatAmount(projected(key))}
                    </strong>
                    {key !== 'rep' && rates[key] > 0 && (
                      <span className='sc-res-rate na-tabular-nums'>
                        +{formatAmount(rates[key])}/{t('时')}
                      </span>
                    )}
                  </span>
                ))}
              </div>
              {(visiblePills.length > 0 || visibleRares.length > 0) && (
                <div className='sc-res-pills'>
                  {visiblePills.map((pill) => (
                    <span key={pill} className='sc-pill-count'>
                      {pillName(text, pill)} {pills[pill] || 0}
                    </span>
                  ))}
                  {visibleRares.map((rare) => (
                    <span key={rare} className='sc-pill-count is-rare'>
                      {text.rares[rare]} {rares[rare]}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {notice && !expiredPatrolReset(notice.patrolDay, now) && (
            <div className='sc-notice' role='status'>
              <div>
                {notice.lines.map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
                {notice.gains && <p className='sc-muted'>{notice.gains}</p>}
              </div>
              <button
                type='button'
                className='sc-notice-close'
                aria-label={t('关闭')}
                onClick={() => setNotice(null)}
              >
                ×
              </button>
            </div>
          )}
          <div className='sc-body'>
            {sect && founded && activeTab === 'overview' && (
              <nav
                className='sc-launcher'
                aria-label={t('宗门导航')}
                data-testid='sect-launcher'
              >
                {launcherItems.map((item) => {
                  const Icon = item.Icon;
                  return (
                    <button
                      key={item.key}
                      type='button'
                      className={`sc-launcher-tile${item.dot ? ' has-dot' : ''}`}
                      data-testid={`sect-nav-${item.key}`}
                      title={item.label}
                      onClick={() => openModule(item.key)}
                    >
                      <span className='sc-launcher-icon'>
                        <Icon size={18} aria-hidden />
                        {item.badge > 0 ? (
                          <span className='sc-launcher-badge na-tabular-nums'>
                            {item.badge}
                          </span>
                        ) : item.dot ? (
                          <span
                            className='sc-launcher-dot'
                            aria-hidden='true'
                          />
                        ) : item.count !== undefined ? (
                          <span className='sc-launcher-count na-tabular-nums'>
                            {item.count}
                          </span>
                        ) : null}
                      </span>
                      <span className='sc-launcher-label'>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            )}
            {sect && founded && activeTab !== 'overview' && activeModule && (
              <header
                className='sc-subview-head'
                data-testid='sect-subview-header'
              >
                <button
                  type='button'
                  className='sc-subview-back'
                  data-testid='sect-subview-back'
                  onClick={() => openModule('overview')}
                >
                  <ArrowLeft size={15} aria-hidden />
                  <span>{t('返回宗门')}</span>
                </button>
                <div className='sc-subview-title'>
                  {ActiveIcon && <ActiveIcon size={15} aria-hidden />}
                  <strong>{activeModule.label}</strong>
                </div>
                {activeModule.headerMeta && (
                  <span className='sc-subview-badge na-tabular-nums'>
                    {activeModule.headerMeta}
                  </span>
                )}
              </header>
            )}
            {sect && !founded && (
              <nav
                className='sc-unfounded-tabs'
                aria-label={t('宗门导航')}
                role='tablist'
              >
                {unfoundedTabs.map((item) => {
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type='button'
                      role='tab'
                      aria-selected={active}
                      data-testid={`sect-nav-${item.key}`}
                      className={`sc-unfounded-tab${active ? ' is-active' : ''}${item.dot ? ' has-dot' : ''}`}
                      onClick={() => openModule(item.key)}
                    >
                      <span>{item.label}</span>
                      {item.dot && (
                        <span className='sc-nav-dot' aria-hidden='true' />
                      )}
                    </button>
                  );
                })}
              </nav>
            )}
            {sect && (
              <div role='tabpanel'>
                <WendaoSuspense>{renderActivePanel()}</WendaoSuspense>
              </div>
            )}
            <Floaters items={floaters} />
          </div>
          {error && <StageMessage kind='error'>{error}</StageMessage>}
        </div>
      )}
    </WendaoLayout>
  );
};

// 文案表要在组件树里先提供，页面本身也要用到(资源名、飘字)；若外层已挂载则直接复用。
const Sect = () => {
  const existing = useSectText();
  if (existing) return <SectPage />;
  return (
    <SectTextProvider>
      <SectPage />
    </SectTextProvider>
  );
};

export default Sect;
