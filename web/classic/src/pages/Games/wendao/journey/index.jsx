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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, Spin } from '@douyinfe/semi-ui';
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Crown,
  Gem,
  Lock,
  Mountain,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  User,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList, SideBox, StageMessage } from '../../common/SideBox';
import {
  gamePost,
  gamePostOnce,
  requestReceiptFor,
  settleRequestReceipt,
} from '../../common/api';
import { playSound } from '../../common/sound';
import { DungeonTextProvider, useDungeonText } from '../../dungeon/parts';
import { SectTextProvider, useSectText } from '../../sect/parts';
import PhoneSheet, { PhoneOverlay } from '../Sheet';
import { gearSnapshotReader } from '../cave/text';
import BuildGuidePanel from '../doufa/BuildGuidePanel';
import DoufaPractice from '../doufa';
import { encodeInputs } from '../doufa/engine';
import { getSkillNames, getWeaponNames } from '../doufa/text';
import { WendaoClockContext } from '../context';
import { WendaoLayout, useWendaoPart } from '../shell';
import { WendaoPanelContext, useWendaoState, useWendaoNow } from '../store';
import ArmsPanel from '../world/ArmsPanel';
import TravelNotice from '../world/TravelNotice';
import SparkCard from '../SparkCard';
import { DailyPlannerCard } from '../DailyPlannerModal';
import BattleStage from './BattleStage';
import { readBattleResult } from './defeat_review_advisor';
import Collection from './Collection';
import CreateHero from './CreateHero';
import Gear from './Gear';
import MapPanel from './MapPanel';
import FourPalaceCard from './FourPalaceCard';
import PeakSightCard from './PeakSightCard';
import RealmCompassCard from './RealmCompassCard';
import RelicDigCard, { validRelicView } from './RelicDigCard';
import StepsPanel from './StepsPanel';
import StoryDialog from './StoryDialog';
import TowerPanel from './TowerPanel';
import { dailyPuzzleApi } from '../dailyPuzzleApi';
import { towerProgress } from './tower_advisor';
import TrialsPanel from './TrialsPanel';
import {
  WEEKLY_TRIALS,
  weeklyTimeLeft,
  weeklyUnlocked,
} from './trials_advisor';
import { heroEventLines } from './lines';
import '../../common/logic-puzzles.css';
import '../../dungeon/dungeon.css';
import '../../sect/sect.css';
import '../duel/duel.css';
import '../doufa/doufa.css';
import './journey.css';

const HERO_DUEL_VERSION = 1;

const coarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false);

const snapshotBattleMeta = (battle, hero) => {
  if (!battle) return null;
  const kind =
    battle.tower_floor > 0
      ? 'tower'
      : battle.trial > 0
        ? 'trial'
        : battle.step > 0
          ? 'steps'
          : 'node';
  const node = battle.node || '';
  return {
    token: battle.token || '',
    kind,
    node,
    step: battle.step || 0,
    trial: battle.trial || 0,
    towerFloor: battle.tower_floor || 0,
    week: battle.week || '',
    prevClears: node ? hero?.nodes?.[node]?.clears || 0 : 0,
  };
};

const JourneyPage = () => {
  const { t } = useTranslation();
  const text = useDungeonText();
  const sectText = useSectText();
  const { info } = useWendaoPart('journey');
  const {
    heroState,
    worldState,
    sectState,
    focus,
    go,
    patchState,
    syncTravelHero,
    syncDuelState,
    refreshAgenda,
    openSheet,
    closeAllSheets,
    combatLock,
    notify,
    triggerCelebrate,
    exitToGames,
  } = useWendaoState();

  const { isActive } = useContext(WendaoPanelContext);
  const focused = isActive && focus?.part === 'journey' ? focus : null;
  const hero = heroState?.hero || null;
  const tower = towerProgress(hero?.tower);
  const towerEnds = hero?.tower?.ends;
  const towerExpired = useWendaoNow(
    (time) =>
      Number.isSafeInteger(towerEnds) && towerEnds > 0 && time >= towerEnds,
  );
  const arms = worldState?.duelBook?.arms ?? hero?.arms ?? null;
  const readHero = useMemo(gearSnapshotReader, []);
  const gearHero = useMemo(() => {
    if (!hero) return hero;
    // Overlay the loadout without invoking getters on unopened sheets. An
    // arms-only refresh must reuse even a failed read of the hero's rating.
    return Object.create(null, {
      ...Object.getOwnPropertyDescriptors(hero),
      arms: { value: arms, enumerable: true },
      gear_rating: { get: () => readHero(hero, 'gear_rating'), enumerable: true },
    });
  }, [arms, hero, readHero]);
  // 在战时试炼面板被战斗层遮住，沿用开战周结算的提示也要在这里显示。
  const pendingWeek = useWendaoNow((now) =>
    Boolean(
      hero?.battle?.trial &&
      weeklyTimeLeft(hero.weekly?.ends, now, hero.now) === 0,
    ),
  );
  useEffect(() => {
    if (pendingWeek) notify?.(t('wendao.roadGuard.weekPending'), 'info');
  }, [pendingWeek, notify, t]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(focused?.node || null);
  const [returnOrigin, setReturnOrigin] = useState(focused?.from || null);
  const [nodeSheetOpen, setNodeSheetOpen] = useState(false);
  const [subSheet, setSubSheet] = useState(null);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [buildGuideOpen, setBuildGuideOpen] = useState(false);
  const [practiceSource, setPracticeSource] = useState(null);
  const [workbenchTrial, setWorkbenchTrial] = useState(null);
  // The gear sheet unmounts during practice. Restore only local selections on return.
  useEffect(() => {
    if (subSheet !== 'gear') setWorkbenchTrial(null);
  }, [subSheet]);
  const [pendingFirstFight, setPendingFirstFight] = useState(null);
  const [createTrialLock, setCreateTrialLock] = useState(false);
  const [notice, setNotice] = useState(null);
  const [ended, setEnded] = useState(null);
  const [fight, setFight] = useState(null);
  // story 是正在播放的一段剧情：lines、chapter、title、doneLabel、抉择 choices 与播完后做什么(onDone，有抉择时收到所选的 key)。
  const [story, setStory] = useState(null);
  const [armsBusy, setArmsBusy] = useState(false);
  const [touch] = useState(coarsePointer);
  const busyRef = useRef(false);
  const duelSyncedClassRef = useRef(null);
  const lastFocusSeqRef = useRef(null);
  const createReceiptRef = useRef(null);
  const visitReceiptRef = useRef(null);
  const createBackRef = useRef(null);
  const battleMetaRef = useRef(null);
  const firstFightPrepSeenRef = useRef(false);
  const subSheetRef = useRef(null);
  subSheetRef.current = subSheet;
  const nodeSheetOpenRef = useRef(false);
  nodeSheetOpenRef.current = nodeSheetOpen;

  useEffect(() => {
    if (isActive) return;
    setSubSheet(null);
    setNodeSheetOpen(false);
    setPracticeOpen(false);
    setPracticeSource(null);
    setBuildGuideOpen(false);
  }, [isActive]);

  // 若统一 Store 尚未完成首次主角/游历同步则主动触发一次，避免重复轮询或请求 /hero。
  useEffect(() => {
    if (!heroState.loaded && !heroState.loading && !heroState.error) {
      syncTravelHero?.();
    }
  }, [heroState.loaded, heroState.loading, heroState.error, syncTravelHero]);

  // 主角就绪后按需懒同步斗法配置，供底部操作栏展示当前携带的法宝与法术。
  useEffect(() => {
    if (!hero?.class || arms || worldState?.loading) return;
    if (duelSyncedClassRef.current === hero.class) return;
    duelSyncedClassRef.current = hero.class;
    syncDuelState?.();
  }, [hero?.class, arms, worldState?.loading, syncDuelState]);

  // 当服务端状态已无当前战斗时清空陈旧的本地 fight 种子，保留正在进行的那一场；同时在结算清除 hero.battle 前暂存返回目标。
  useEffect(() => {
    if (hero?.battle) {
      if (battleMetaRef.current?.token !== hero.battle.token) {
        battleMetaRef.current = snapshotBattleMeta(hero.battle, hero);
      }
    }
    setFight((current) =>
      current && hero?.battle?.token === current.token ? current : null,
    );
  }, [hero]);

  const hasImmersive = Boolean(
    story ||
    (heroState.loaded && !hero) ||
    hero?.battle ||
    (ended && !practiceOpen) ||
    practiceOpen,
  );

  // 进入全屏沉浸层时自动收起顶栏全局抽屉，防止 z-index 更高的 Sheet 遮挡剧情、选道途或实时斗法。
  useEffect(() => {
    if (hasImmersive) closeAllSheets?.();
  }, [hasImmersive, closeAllSheets]);

  // 消费来自待办、动态条、落败复盘、世界地图或快捷储物袋的跳转指令。
  useEffect(() => {
    if (!focused || !heroState.loaded || !info) return;
    if (focused.seq && focused.seq === lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = focused.seq || 0;

    if (focused.tab === 'cave') {
      go?.({ part: 'cave', view: focused.view });
      return;
    }

    setStory(null);
    setEnded(null);
    setReturnOrigin(focused.from || null);

    if (focused.tab === 'steps') {
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      setSubSheet('steps');
      return;
    }
    if (focused.tab === 'trial' || focused.tab === 'trials') {
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      setSubSheet('trials');
      return;
    }
    if (focused.tab === 'tower') {
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      setSubSheet('tower');
      return;
    }
    if (focused.tab === 'cards') {
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      setSubSheet('cards');
      return;
    }
    if (focused.tab === 'gear') {
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      setSubSheet('gear');
      return;
    }
    if (focused.tab === 'arms') {
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      setSubSheet('arms');
      if (!arms) syncDuelState?.();
      return;
    }
    if (focused.tab === 'doufa' || focused.tab === 'practice') {
      setSubSheet(null);
      setNodeSheetOpen(false);
      setPracticeOpen(true);
      return;
    }
    if (focused.tab === 'hero') {
      setSubSheet(null);
      setNodeSheetOpen(false);
      setPracticeOpen(false);
      openSheet?.('hero');
      return;
    }
    if (focused.tab === 'codex') {
      setSubSheet(null);
      setNodeSheetOpen(false);
      setPracticeOpen(false);
      openSheet?.('codex');
      return;
    }
    if (focused.node) {
      const validNode =
        Array.isArray(info.nodes) &&
        info.nodes.some((node) => node?.id === focused.node);
      setSubSheet(null);
      setPracticeOpen(false);
      if (validNode) {
        setSelected(focused.node);
        setNodeSheetOpen(true);
      } else {
        setNodeSheetOpen(false);
        openSheet?.('hero');
      }
      return;
    }
    if (
      focused.tab === 'map' ||
      focused.layer ||
      typeof focused.chapter === 'number'
    ) {
      setSubSheet(null);
      setPracticeOpen(false);
      setNodeSheetOpen(false);
      return;
    }
    // 裸跳转 { part: 'journey' } 且已有主角、未在战斗中（如突破/服丹/闭关待办）：直接弹出角色抽屉。
    if (hero && !hero.battle) {
      setSubSheet(null);
      setNodeSheetOpen(false);
      setPracticeOpen(false);
      openSheet?.('hero');
    }
  }, [
    focused,
    heroState.loaded,
    hero,
    info,
    arms,
    go,
    openSheet,
    syncDuelState,
  ]);

  const equipArms = useCallback(
    async (weapons, skill, onError) => {
      if (armsBusy) return false;
      setArmsBusy(true);
      setError('');
      try {
        const response = await gamePost(
          '/api/game/wendao/duel/arms',
          { weapons, skill },
          t,
        );
        if (response.data?.book) {
          patchState?.({ book: response.data.book });
          playSound('sparkle');
          notify?.(t('斗法配置已保存'), 'success');
          return true;
        }
        if (response.error) onError(response.error);
        return false;
      } finally {
        setArmsBusy(false);
      }
    },
    [armsBusy, notify, patchState, t],
  );

  // UTC 日界只更新一次，棋盘不订阅逐秒心跳。新摘要到达前也要隐藏昨日战报。
  const clock = useContext(WendaoClockContext);
  const relicStart = Date.parse(hero?.relic_dig?.day) / 1000;
  const relicExpired = useWendaoNow(
    (now) => now < relicStart || now >= relicStart + 86400,
  );
  const digPage = useRef(null);
  useLayoutEffect(() => {
    digPage.current = {
      hero,
      enabled: isActive && !hasImmersive && !combatLock && !relicExpired,
    };
    return () => {
      digPage.current = null;
    };
  }, [hero, isActive, hasImmersive, combatLock, relicExpired]);

  const dig = useCallback(
    async (mode, fields) => {
      // 提交与回包都即时读快照，时钟可能已过零点而 React 尚未提交新一帧。
      const end = Date.parse(fields.expected_day) / 1000 + 86400;
      if (
        busyRef.current ||
        !digPage.current?.enabled ||
        digPage.current.hero?.relic_dig?.day !== fields.expected_day ||
        clock?.getSnapshot() >= end
      )
        return null;
      busyRef.current = true;
      setBusy(true);
      setError('');
      try {
        const response = await gamePostOnce(
          mode === 'probe'
            ? '/api/game/wendao/relic-dig/probe'
            : '/api/game/wendao/relic-dig/settle',
          fields,
          t,
        );
        const current = digPage.current?.hero;
        const board = current?.relic_dig;
        if (
          !digPage.current?.enabled ||
          clock?.getSnapshot() >= end ||
          board?.day !== fields.expected_day ||
          board.done
        )
          return null;
        const data = response.data;
        if (!data) {
          if (!response.network) setError(response.error || '');
          return null;
        }
        if (data.replayed) return data;
        // 心跳或其他标签页可能已先取得更新的盘面。只接受对应当前操作的同日进度。
        const next = data.hero?.relic_dig;
        if (
          !validRelicView(next) ||
          next.day !== board.day ||
          !Number.isSafeInteger(data.hero.now) ||
          current.now > data.hero.now ||
          data.hero.now < end - 86400 ||
          data.hero.now >= end ||
          board.probes.some((p, i) => p.cell !== next.probes[i]?.cell) ||
          (mode === 'probe'
            ? next.done || next.probes.at(-1)?.cell !== fields.cell
            : !next.done || next.target !== fields.target)
        )
          return null;
        patchState?.(data);
        return data;
      } finally {
        busyRef.current = false;
        if (digPage.current) setBusy(false);
      }
    },
    [clock, patchState, t],
  );

  const act = useCallback(
    async (action, fields = {}) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      setError('');
      try {
        const payload = action === 'clear' ? fields : { action, ...fields };
        if (action === 'fight' || action === 'climb' || action === 'trial') {
          payload.duel_version = HERO_DUEL_VERSION;
        }
        const response = await gamePostOnce(
          action === 'clear'
            ? '/api/game/wendao/hero/clear'
            : '/api/game/wendao/hero/action',
          payload,
          t,
        );
        if (!response.data) {
          playSound('error');
          if (action === 'create') {
            settleRequestReceipt(createReceiptRef, response);
          }
          if (action === 'visit') {
            settleRequestReceipt(visitReceiptRef, response);
          }
          if (
            response.network ||
            action === 'clear' ||
            action === 'flee' ||
            action === 'tower_jump' ||
            action === 'realm_compass' ||
            action === 'forge_temper' ||
            action === 'tower_milestone_claim' ||
            action === 'claim_spark' ||
            action === 'claim_mastery_trial' ||
            action === 'duel_insight_answer' ||
            action === 'spar_bounty' ||
            action === 'trial' ||
            action === 'inherit_gear' ||
            action === 'batch_dismantle_gear' ||
            action === 'transmog_unlock' ||
            action === 'transmog_equip' ||
            action === 'visit'
          ) {
            await syncTravelHero?.();
          }
          const msg =
            action === 'realm_compass' && response.network
              ? t('网络异常，请稍后重试')
              : response.error || '';
          setError(msg);
          if (
            msg &&
            (action === 'claim_mastery_trial' ||
              action === 'duel_insight_answer' ||
              action === 'spar_bounty' ||
              subSheetRef.current ||
              nodeSheetOpenRef.current)
          ) {
            notify?.(msg, 'error');
          }
          return null;
        }
        const data = response.data;
        if (action === 'create') {
          settleRequestReceipt(createReceiptRef, response);
        }
        if (action === 'visit') {
          settleRequestReceipt(visitReceiptRef, response);
        }
        const prevMeta =
          battleMetaRef.current &&
          (!fields.battle_token ||
            battleMetaRef.current.token === fields.battle_token)
            ? battleMetaRef.current
            : null;
        if (data.hero?.battle) {
          battleMetaRef.current = snapshotBattleMeta(
            data.hero.battle,
            data.hero,
          );
        }
        // Preset actions return a HeroView, whereas /duel/arms returns a book.
        // Keep the dock and the workbench on the same loadout without a refetch.
        if (
          action === 'apply_build_preset' &&
          data.hero?.arms &&
          worldState?.duelBook
        ) {
          patchState?.({
            ...data,
            book: { ...worldState.duelBook, arms: data.hero.arms },
          });
        } else {
          patchState?.(data);
        }
        setFight(
          (current) =>
            data.fight ||
            (data.hero?.battle?.token === current?.token ? current : null),
        );
        if (data.replayed) {
          notify?.(t('网络刚才断了一下，这一步上次已经做完了'), 'info');
        }
        refreshAgenda?.();
        if (Object.hasOwn(data, 'ended')) {
          // 若服务端已存在另一场新开战的战斗，旧结算只提示已结算，不遮挡或覆盖新局。
          if (data.hero?.battle) {
            notify?.(t('上次战斗已结算'), 'info');
            return data;
          }
          const result = readBattleResult(data, {
            flee: action === 'flee',
            returnTarget: prevMeta,
            firstBackhillWin:
              prevMeta?.node === 'c1_backhill' && prevMeta.prevClears === 0,
          });
          if (!result) return data;
          playSound(result.won ? 'win' : 'lose');
          const milestone =
            result.won &&
            result.summary.some(
              (ev) =>
                ev.k === 'hero_key' ||
                (ev.k === 'hero_step' && ev.n % 10 === 0) ||
                (ev.k === 'hero_tower' && ev.v === 1),
            );
          if (milestone) triggerCelebrate?.(1);
          setEnded(result);
          battleMetaRef.current = null;
        } else if (data.events?.length) {
          const summary = heroEventLines(data.events, t, text, sectText);
          if (summary.lines.length || summary.gains.length) {
            if (
              action === 'duel_insight_answer' ||
              action === 'spar_bounty' ||
              subSheetRef.current ||
              nodeSheetOpenRef.current
            ) {
              const msg = [...summary.lines, ...summary.gains].join(' · ');
              if (msg) notify?.(msg, 'success');
            } else {
              setNotice(summary);
            }
          }
          const milestone = data.events.some(
            (ev) => ev.k === 'hero_realm' || ev.k === 'hero_steps_open',
          );
          if (milestone) triggerCelebrate?.(1);
          else if (data.events.some((ev) => ev.k === 'hero_break_fail')) {
            playSound('lose');
          } else {
            playSound('sparkle');
          }
        }
        return data;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [
      notify,
      patchState,
      worldState?.duelBook,
      refreshAgenda,
      sectText,
      syncTravelHero,
      t,
      text,
      triggerCelebrate,
    ],
  );

  const handleGearPractice = useCallback((build, selection) => {
    setWorkbenchTrial({ build, selection });
    setPracticeSource('workbench');
    setPracticeOpen(true);
  }, []);

  const handleGearGo = useCallback(
    (target) => {
      setSubSheet(null);
      go?.({ part: 'journey', ...target });
    },
    [go],
  );

  const handleBuildGuideCave = useCallback(() => {
    setBuildGuideOpen(false);
    go?.({ part: 'cave', view: 'forge' });
  }, [go]);

  const handleBuildGuidePractice = useCallback(() => {
    setBuildGuideOpen(false);
    setPracticeSource('build-guide');
    setPracticeOpen(true);
  }, []);

  const clear = useCallback(
    (run) =>
      act('clear', {
        inputs: encodeInputs(run.inputs),
        seed: run.seed,
        issued: run.issued,
        battle_token: run.token,
        request_id: run.requestId,
      }),
    [act],
  );

  const handlePracticeBack = useCallback(() => {
    if (combatLock) return;
    setPracticeOpen(false);
    setPracticeSource(null);
  }, [combatLock]);

  const startNodeFight = useCallback(
    async (node, team) => {
      const data = await act('fight', { node, team });
      if (data) playSound('start');
      return data;
    },
    [act],
  );

  // 落败后「回到本关」：若已有新局或其他进行中活动先去处理当前活动；否则按暂存目标回到原节点详情、问心阶或周天试炼面板，重打需经正式开战确认。
  const handleReturnToStage = useCallback(
    (target) => {
      setPracticeOpen(false);
      setPracticeSource(null);
      setEnded(null);

      if (hero?.battle) {
        return;
      }
      const activeDuel = worldState?.duelBook?.active;
      if (activeDuel) {
        go?.(
          activeDuel.kind === 'bounty'
            ? { part: 'world', view: 'bounties' }
            : { part: 'sect', tab: 'overview' },
        );
        return;
      }
      if (hero?.travel) {
        go?.({
          part: 'world',
          region: hero.travel.region ?? 0,
          view: 'travel',
        });
        return;
      }
      if (hero?.meditation) {
        go?.({
          part: 'world',
          region: hero.meditation.region ?? 0,
          view: 'meditation',
        });
        return;
      }
      if (!target) return;

      if (target.kind === 'steps') {
        setNodeSheetOpen(false);
        setSubSheet('steps');
        return;
      }
      if (target.kind === 'tower') {
        setNodeSheetOpen(false);
        setSubSheet('tower');
        const weekChanged =
          Boolean(target.week) && hero?.tower?.week !== target.week;
        if (weekChanged || !hero?.tower) {
          syncTravelHero?.();
          if (weekChanged) {
            notify?.(t('星渊无尽塔已换新的一周，已刷新本周层数与词缀'), 'info');
          }
        }
        return;
      }
      if (target.kind === 'trial') {
        setNodeSheetOpen(false);
        setSubSheet('trials');
        const weekChanged =
          Boolean(target.week) && hero?.weekly?.week !== target.week;
        const alreadyCleared = Boolean(
          target.trial > 0 && hero?.weekly?.cleared?.[target.trial - 1],
        );
        if (weekChanged || alreadyCleared || !hero?.weekly) {
          syncTravelHero?.();
          if (weekChanged) {
            notify?.(t('周天试炼已换新的一周，已刷新本周关卡'), 'info');
          }
        }
        return;
      }
      if (target.kind === 'node' && target.node) {
        const validNode =
          Array.isArray(info?.nodes) &&
          info.nodes.some((n) => n?.id === target.node);
        if (validNode) {
          setSubSheet(null);
          setSelected(target.node);
          setNodeSheetOpen(true);
        }
      }
    },
    [hero, worldState, info, go, syncTravelHero, notify, t],
  );

  const showFirstBattlePrompt = Boolean(
    hero &&
    !hero.battle &&
    !ended &&
    (hero.stats?.wins || 0) === 0 &&
    (hero.nodes?.c1_oath?.clears || 0) > 0 &&
    Array.isArray(hero.open) &&
    hero.open.includes('c1_backhill') &&
    !(hero.nodes?.c1_backhill?.clears > 0),
  );

  const weaponNames = getWeaponNames(t);
  const skillNames = getSkillNames(t);
  const dockWeapons = Array.isArray(arms?.loadout?.weapons)
    ? arms.loadout.weapons
        .slice(0, 2)
        .filter(
          (id) => typeof id === 'string' && Object.hasOwn(weaponNames, id),
        )
    : [];
  const skill = arms?.loadout?.skill;
  const cardCount = Array.isArray(hero?.cards) ? hero.cards.length : 0;
  const breakReady = Boolean(
    hero?.bottleneck &&
    hero?.break_key &&
    (hero?.keys?.[hero.break_key] || 0) > 0,
  );
  const tribulationReady = useWendaoNow((now) =>
    Boolean(
      Array.isArray(hero?.tribulation?.trials) &&
      hero.tribulation.trials.some(
        (trial, i) =>
          trial && i < hero.realm && !trial.seal && !(trial.ready_at > now),
      ),
    ),
  );
  const qiReady = useWendaoNow((now) =>
    Boolean(
      hero &&
      !hero.bottleneck &&
      (hero.qi_ready || 0) <= now &&
      (heroState?.pills?.qi || 0) + (heroState?.pills?.peiyuan || 0) > 0,
    ),
  );
  const trialsOpen = weeklyUnlocked(hero?.weekly);
  const weeklyLeft =
    trialsOpen && Array.isArray(hero.weekly.cleared)
      ? hero.weekly.cleared
          .slice(0, WEEKLY_TRIALS)
          .filter((flag) => flag === false).length
      : 0;

  const side = (
    <>
      {hero && (
        <SideBox
          label={t('历练战绩')}
          value={hero.stats?.wins ?? 0}
          note={[
            t('胜 {{wins}} · 负 {{losses}} · 突破 {{breaks}} 次', {
              wins: hero.stats?.wins ?? 0,
              losses: hero.stats?.losses ?? 0,
              breaks: hero.stats?.breakthroughs ?? 0,
            }),
            hero.steps_open &&
              info?.steps &&
              t('问心阶 {{n}} / {{max}}', {
                n: hero.steps,
                max: info.steps.length,
              }),
            tower.status !== 'locked' &&
              t('星渊塔 本周 {{n}} 层 · 最高 {{best}} 层', {
                n: towerExpired ? '—' : (tower.floor ?? '—'),
                best: tower.best ?? '—',
              }),
          ]
            .filter(Boolean)
            .join(' · ')}
        />
      )}
      <SideBox label={t('玩法说明')}>
        <RuleList
          items={[
            t(
              '历练是主角本人的修仙路：沿着主线一章章往下走，每章对应一个大境界',
            ),
            t(
              '章节、问心阶与周天试炼都用斗法，每场满血开打；走位、攻击、法术与身法决定胜负',
            ),
            t('第一次通过节点有全部奖励；之后修为减半，资源每天只有前几次'),
            t(
              '主角平时自动闭关，游历时暂停；离线最多结算 12 小时，境界与聚灵阵提高闭关速度',
            ),
            t('第九层圆满后，用本章首领掉落的机缘突破，才能进入下一章'),
            t(
              '重铸封印之后开放问心阶：五十级心魔一级比一级强，第一次登上每一级有修为、资源与丹药',
            ),
            t('奖励的灵石、灵草、玄铁直接进库房，参悟功法也花库房里的灵石'),
            t('已参悟的功法提高斗法伤害，不再需要编排牌组'),
            t('丹符开战时自动消耗，转成本场加成；随行弟子与灵兽也提供加成'),
            t('在世界的斗法配置里挑选法宝与法术，历练也沿用这套配置'),
            t(
              '洞府是主角本人的修行之所：静室加快闭关，灵泉增加生命，丹室开炉炼丹，器室祭炼法宝',
            ),
            t('历练不发游戏币'),
          ]}
        />
      </SideBox>
    </>
  );

  if (!heroState.loaded && !heroState.error) {
    return <WendaoLayout loading className='jn-page' side={side} />;
  }

  if (!heroState.loaded && heroState.error) {
    return (
      <WendaoLayout className='jn-page' side={side}>
        <div className='wd-boot-state'>
          <p role='alert'>{heroState.error}</p>
          <Button onClick={() => syncTravelHero?.()}>{t('重试')}</Button>
        </div>
      </WendaoLayout>
    );
  }

  return (
    <WendaoLayout className='jn-page' side={side}>
      {hero?.spark && !hasImmersive && (
        <SparkCard
          key={hero.spark.id}
          spark={hero.spark}
          act={act}
          busy={busy}
          notify={notify}
        />
      )}
      <div className='games-stage jn-stage'>
        {notice && (
          <div className='sc-notice jn-notice' role='status'>
            <div>
              {notice.lines.map((line, index) => (
                <p key={index}>{line}</p>
              ))}
              {notice.gains.length > 0 && (
                <p className='sc-muted'>{notice.gains.join(' · ')}</p>
              )}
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

        {hero && info && (
          <>
            <TravelNotice active={hero.travel} meditation={hero.meditation} />
            {!hasImmersive && <DailyPlannerCard />}

            {showFirstBattlePrompt && (
              <div
                className='jn-first-battle-bar'
                data-testid='journey-first-battle-bar'
              >
                <div className='jn-first-battle-copy'>
                  <strong>{t('后山异动 · 首战准备')}</strong>
                  <span>
                    {t('先去后山完成第一战，开战前可先试剑熟悉走位与法术')}
                  </span>
                </div>
                <div className='jn-first-battle-actions'>
                  <Button
                    size='small'
                    onClick={() => {
                      setPracticeSource('first-fight');
                      setPracticeOpen(true);
                    }}
                  >
                    {t('先去试剑')}
                  </Button>
                  <Button
                    size='small'
                    theme='solid'
                    onClick={() => {
                      setSelected('c1_backhill');
                      setNodeSheetOpen(true);
                    }}
                  >
                    {t('前往后山')}
                  </Button>
                </div>
              </div>
            )}

            <MapPanel
              info={info}
              hero={hero}
              res={heroState.res}
              pills={heroState.pills}
              dueling={Boolean(worldState?.duelBook?.active)}
              busy={busy}
              selected={selected}
              nodeSheetOpen={nodeSheetOpen && !hasImmersive}
              focus={focused}
              returnOrigin={returnOrigin}
              onReturnOrigin={(origin) => {
                setReturnOrigin(null);
                setNodeSheetOpen(false);
                go?.(origin);
              }}
              onSelect={(nodeId) => {
                setSelected(nodeId);
                setNodeSheetOpen(true);
              }}
              onCloseNode={() => setNodeSheetOpen(false)}
              onStory={(next) => {
                setNodeSheetOpen(false);
                setStory({ ...next, key: Date.now() });
              }}
              onVisit={async (node, option) => {
                const requestId = requestReceiptFor(
                  visitReceiptRef,
                  `visit:${node}:${option || ''}`,
                );
                const data = await act('visit', {
                  node,
                  option,
                  request_id: requestId,
                });
                if (
                  data &&
                  node === 'c1_oath' &&
                  data.hero?.open?.includes('c1_backhill') &&
                  !(data.hero?.nodes?.c1_backhill?.clears > 0)
                ) {
                  setSelected('c1_backhill');
                  setNodeSheetOpen(true);
                }
                return data;
              }}
              onFight={async (node, team) => {
                setNodeSheetOpen(false);
                if (
                  node === 'c1_backhill' &&
                  !(hero?.nodes?.c1_backhill?.clears > 0) &&
                  !hero?.battle &&
                  !firstFightPrepSeenRef.current
                ) {
                  setPendingFirstFight({ node, team });
                  return;
                }
                await startNodeFight(node, team);
              }}
            />

            <div
              className='jn-action-dock'
              role='toolbar'
              aria-label={t('历练')}
              data-testid='journey-action-dock'
            >
              <button
                type='button'
                className={`jn-dock-btn${breakReady || tribulationReady ? ' is-highlight' : ''}`}
                data-testid='journey-action-hero'
                onClick={() => openSheet?.('hero')}
              >
                <span className='jn-dock-icon'>
                  {breakReady ? (
                    <Sparkles size={16} aria-hidden />
                  ) : (
                    <User size={16} aria-hidden />
                  )}
                  {breakReady ? (
                    <span className='jn-dock-badge is-urgent'>
                      {t('可突破')}
                    </span>
                  ) : tribulationReady ? (
                    <span
                      className='jn-dock-badge is-urgent'
                      title={t('wendao.tribulation.title')}
                    >
                      <Zap
                        size={11}
                        aria-label={t('wendao.tribulation.title')}
                      />
                    </span>
                  ) : qiReady ? (
                    <span className='jn-dock-dot' aria-hidden />
                  ) : null}
                </span>
                <span className='jn-dock-label'>{t('角色')}</span>
              </button>

              <button
                type='button'
                className={`jn-dock-btn${!hero.steps_open ? ' is-locked' : ''}`}
                data-testid='journey-action-steps'
                onClick={() => setSubSheet('steps')}
              >
                <span className='jn-dock-icon'>
                  <Mountain size={16} aria-hidden />
                  {hero.steps_open ? (
                    <span className='jn-dock-badge na-tabular-nums'>
                      {hero.steps}/{info.steps?.length || 50}
                    </span>
                  ) : (
                    <span className='jn-dock-lock' aria-hidden>
                      <Lock size={10} />
                    </span>
                  )}
                </span>
                <span className='jn-dock-label'>{t('问心阶')}</span>
              </button>

              <button
                type='button'
                className={`jn-dock-btn${!trialsOpen ? ' is-locked' : ''}`}
                data-testid='journey-action-trials'
                onClick={() => setSubSheet('trials')}
              >
                <span className='jn-dock-icon'>
                  <CalendarDays size={16} aria-hidden />
                  {trialsOpen ? (
                    weeklyLeft > 0 && (
                      <span className='jn-dock-badge is-urgent na-tabular-nums'>
                        {weeklyLeft}
                      </span>
                    )
                  ) : (
                    <span className='jn-dock-lock' aria-hidden>
                      <Lock size={10} />
                    </span>
                  )}
                </span>
                <span className='jn-dock-label'>{t('周天试炼')}</span>
              </button>

              <button
                type='button'
                className={`jn-dock-btn${tower.status === 'locked' ? ' is-locked' : ''}`}
                data-testid='journey-action-tower'
                onClick={() => setSubSheet('tower')}
              >
                <span className='jn-dock-icon'>
                  <Crown size={16} aria-hidden />
                  {tower.status === 'locked' ? (
                    <span className='jn-dock-lock' aria-hidden>
                      <Lock size={10} />
                    </span>
                  ) : (
                    !towerExpired && (
                      <span className='jn-dock-badge na-tabular-nums'>
                        {t('{{n}}层', { n: tower.floor ?? '—' })}
                      </span>
                    )
                  )}
                </span>
                <span className='jn-dock-label'>{t('星渊塔')}</span>
              </button>

              <button
                type='button'
                className='jn-dock-btn'
                data-testid='journey-action-cards'
                onClick={() => setSubSheet('cards')}
              >
                <span className='jn-dock-icon'>
                  <BookOpen size={16} aria-hidden />
                  <span className='jn-dock-badge na-tabular-nums'>
                    {cardCount}
                  </span>
                </span>
                <span className='jn-dock-label'>{t('功法')}</span>
              </button>

              <button
                type='button'
                className='jn-dock-btn'
                data-testid='journey-action-gear'
                onClick={() => setSubSheet('gear')}
              >
                <span className='jn-dock-icon'>
                  <Gem size={16} aria-hidden />
                  <span className='jn-dock-badge na-tabular-nums'>
                    {Array.isArray(hero.worn) ? hero.worn.length : 0}/
                    {Number.isSafeInteger(hero.relic_slots) &&
                    hero.relic_slots >= 0
                      ? hero.relic_slots
                      : '—'}
                  </span>
                </span>
                <span className='jn-dock-label'>{t('法宝与行囊')}</span>
              </button>

              <button
                type='button'
                className='jn-dock-btn'
                data-testid='journey-action-practice'
                onClick={() => setPracticeOpen(true)}
              >
                <span className='jn-dock-icon'>
                  <Shield size={16} aria-hidden />
                </span>
                <span className='jn-dock-label'>{t('试剑台')}</span>
              </button>

              <button
                type='button'
                className='jn-dock-btn'
                data-testid='journey-action-build-guide'
                onClick={() => setBuildGuideOpen(true)}
              >
                <span className='jn-dock-icon'>
                  <ScrollText size={16} aria-hidden />
                </span>
                <span className='jn-dock-label'>
                  {t('wendao.buildGuide.shortTitle')}
                </span>
              </button>

              <button
                type='button'
                className='jn-dock-btn jn-dock-arms'
                data-testid='journey-action-arms'
                onClick={() => {
                  setSubSheet('arms');
                  if (!arms) syncDuelState?.();
                }}
              >
                <span className='jn-dock-arms-head'>
                  <Swords size={14} aria-hidden />
                  <span>{t('斗法配置')}</span>
                </span>
                <span className='jn-dock-arms-chips'>
                  {arms ? (
                    <>
                      {dockWeapons.map((id, i) => (
                        <span key={i} className='jn-dock-chip'>
                          {weaponNames[id]}
                        </span>
                      ))}
                      {typeof skill === 'string' &&
                        Object.hasOwn(skillNames, skill) && (
                          <span className='jn-dock-chip is-skill'>
                            {skillNames[skill]}
                          </span>
                        )}
                    </>
                  ) : (
                    <span className='jn-dock-chip'>{t('更换配置')}</span>
                  )}
                </span>
              </button>
            </div>

            {!hasImmersive && hero.relic_dig && (
              <RelicDigCard
                view={hero.relic_dig}
                act={dig}
                expired={relicExpired}
                busy={!isActive || busy || combatLock}
                onRefresh={isActive ? syncTravelHero : undefined}
              />
            )}
            {isActive && !hasImmersive && (
              <FourPalaceCard
                get={dailyPuzzleApi.get}
                post={dailyPuzzleApi.post}
                busy={busy || combatLock}
                onRefresh={syncTravelHero}
              />
            )}
            {isActive && !hasImmersive && (
              <PeakSightCard
                get={dailyPuzzleApi.get}
                post={dailyPuzzleApi.post}
                busy={busy || combatLock}
                onRefresh={syncTravelHero}
              />
            )}
            {!hasImmersive && (
              <RealmCompassCard
                view={hero.realm_compass}
                act={act}
                busy={!isActive || busy || combatLock}
                onRefresh={isActive ? syncTravelHero : undefined}
              />
            )}
          </>
        )}

        {error && <StageMessage kind='error'>{error}</StageMessage>}
      </div>

      {/* 子功能抽屉：均严格挂在 .wd-phone-portals 内并在沉浸式浮层开启时自动让位 */}
      {hero && info && (
        <>
          <PhoneSheet
            open={subSheet === 'steps' && !hasImmersive}
            title={t('问心阶')}
            sheetId='journey-steps'
            fullHeight
            onClose={() => setSubSheet(null)}
          >
            <StepsPanel
              info={info}
              hero={hero}
              busy={busy}
              onClimb={async (team) => {
                setSubSheet(null);
                const data = await act('climb', { team });
                if (data) playSound('start');
              }}
            />
          </PhoneSheet>

          <PhoneSheet
            open={subSheet === 'trials' && !hasImmersive}
            title={t('周天试炼')}
            sheetId='journey-trials'
            fullHeight
            onClose={() => setSubSheet(null)}
          >
            <TrialsPanel
              info={info}
              hero={hero}
              busy={busy}
              onRefresh={syncTravelHero}
              onTrial={async (fields) => {
                setSubSheet(null);
                const data = await act('trial', fields);
                if (data) playSound('start');
              }}
            />
          </PhoneSheet>

          <PhoneSheet
            open={subSheet === 'tower' && !hasImmersive}
            title={t('星渊无尽塔')}
            sheetId='journey-tower'
            fullHeight
            onClose={() => setSubSheet(null)}
          >
            <TowerPanel
              sealApi={isActive ? dailyPuzzleApi : undefined}
              info={info}
              hero={gearHero}
              busy={busy}
              act={act}
              onRefresh={syncTravelHero}
              onJump={() => act('tower_jump', { expected_week: tower.week })}
              onChallenge={async (team) => {
                if (towerExpired || !tower.next) return;
                setSubSheet(null);
                const data = await act('tower', {
                  team,
                  expected_tower_week: tower.week,
                  expected_tower_floor: tower.next.floor,
                });
                if (data) playSound('start');
              }}
            />
          </PhoneSheet>

          <PhoneSheet
            open={subSheet === 'cards' && !hasImmersive}
            title={t('功法 {{n}}', { n: cardCount })}
            sheetId='journey-cards'
            fullHeight
            onClose={() => setSubSheet(null)}
          >
            <Collection
              info={info}
              hero={hero}
              sect={sectState?.sect}
              res={heroState.res}
              busy={busy}
              act={act}
            />
          </PhoneSheet>

          <PhoneSheet
            open={subSheet === 'gear' && !hasImmersive}
            title={t('法宝与行囊')}
            sheetId='journey-gear'
            fullHeight
            onClose={() => setSubSheet(null)}
          >
            <Gear
              info={info}
              hero={gearHero}
              res={heroState.res}
              busy={busy || armsBusy}
              act={act}
              onEquip={equipArms}
              initialSelection={workbenchTrial?.selection}
              onPractice={handleGearPractice}
              onGo={handleGearGo}
            />
          </PhoneSheet>

          <PhoneSheet
            open={subSheet === 'arms' && !hasImmersive}
            title={t('斗法配置')}
            sheetId='journey-arms'
            fullHeight
            onClose={() => setSubSheet(null)}
          >
            {arms ? (
              <ArmsPanel
                arms={arms}
                busy={armsBusy}
                compact
                onEquip={equipArms}
                onClose={() => setSubSheet(null)}
              />
            ) : worldState?.error ? (
              <div className='wd-quick-empty'>
                <p role='alert'>{worldState.error}</p>
                <Button onClick={() => syncDuelState?.()}>{t('重试')}</Button>
              </div>
            ) : (
              <div className='wd-quick-empty'>
                <Spin spinning />
              </div>
            )}
          </PhoneSheet>
          <PhoneSheet
            open={buildGuideOpen && !hasImmersive}
            title={t('wendao.buildGuide.heading')}
            sheetId='journey-build-guide'
            fullHeight
            onClose={() => setBuildGuideOpen(false)}
          >
            <BuildGuidePanel
              hero={hero}
              onGoCave={handleBuildGuideCave}
              onGoPractice={handleBuildGuidePractice}
            />
          </PhoneSheet>
          <PhoneSheet
            open={Boolean(pendingFirstFight) && !hasImmersive}
            title={t('首战准备 · 后山异动')}
            sheetId='journey-first-fight-prep'
            onClose={() => setPendingFirstFight(null)}
          >
            {pendingFirstFight && (
              <div
                className='jn-first-prep'
                data-testid='journey-first-fight-prep'
              >
                <p className='df-lead'>
                  {t(
                    '即将开始正式首战，走位躲开敌人攻击，配合法术与身法取胜。',
                  )}
                </p>
                <div className='df-trial-controls'>
                  <strong>{t('操作提示')}</strong>
                  <p>
                    {touch
                      ? t(
                          '触屏：左边按住拖动移动，右边的键攻击(自动瞄准)、法术、身法与换法宝。',
                        )
                      : t(
                          '键盘：WASD 或方向键移动，鼠标瞄准或按 J 攻击，右键 / K 放法术，空格 / Shift 身法，Q 换法宝，Esc 暂停。',
                        )}
                  </p>
                </div>
                <div className='df-actions'>
                  <Button
                    theme='solid'
                    block
                    disabled={busy}
                    data-testid='first-fight-start'
                    onClick={async () => {
                      const next = pendingFirstFight;
                      firstFightPrepSeenRef.current = true;
                      setPendingFirstFight(null);
                      await startNodeFight(next.node, next.team);
                    }}
                  >
                    {t('立即开战')}
                  </Button>
                  <Button
                    block
                    disabled={busy}
                    data-testid='first-fight-practice'
                    onClick={() => {
                      setPracticeSource('first-fight');
                      setPracticeOpen(true);
                    }}
                  >
                    {t('先去试剑')}
                  </Button>
                  <Button
                    type='tertiary'
                    block
                    disabled={busy}
                    data-testid='first-fight-skip'
                    onClick={async () => {
                      const next = pendingFirstFight;
                      firstFightPrepSeenRef.current = true;
                      setPendingFirstFight(null);
                      await startNodeFight(next.node, next.team);
                    }}
                  >
                    {t('跳过提示')}
                  </Button>
                </div>
              </div>
            )}
          </PhoneSheet>
        </>
      )}

      {/* 全屏沉浸式浮层：初入仙途 / 剧情对白 / 历练斗法 / 试剑台 */}
      <PhoneOverlay
        open={heroState.loaded && !hero}
        lockCombat={createTrialLock}
        onBack={
          !createTrialLock
            ? () => {
                if (createBackRef.current) createBackRef.current();
                else exitToGames?.();
              }
            : null
        }
        className='jn-overlay-create'
      >
        <CreateHero
          busy={busy}
          error={error}
          onExit={exitToGames}
          onTrialLockChange={setCreateTrialLock}
          backRef={createBackRef}
          onCreate={async (cls) => {
            const requestId = requestReceiptFor(
              createReceiptRef,
              `create:${cls}`,
            );
            const data = await act('create', {
              class: cls,
              request_id: requestId,
            });
            if (data) playSound('start');
          }}
        />
      </PhoneOverlay>

      <PhoneOverlay
        open={Boolean(story)}
        onBack={() => setStory(null)}
        className='jn-overlay-story'
      >
        {story && (
          <StoryDialog
            key={story.key}
            lines={story.lines}
            chapter={story.chapter}
            title={story.title}
            doneLabel={story.doneLabel}
            choices={story.choices}
            puzzle={story.puzzle}
            onClose={() => setStory(null)}
            onDone={async (choice) => {
              const next = story.onDone;
              if (story.puzzle && !story.puzzle.review && next) {
                const ok = await next(choice);
                if (ok === false) return false;
                setStory((cur) => (cur?.key === story.key ? null : cur));
                return true;
              }
              setStory(null);
              if (next) await next(choice);
              return true;
            }}
          />
        )}
      </PhoneOverlay>

      <PhoneOverlay
        open={Boolean(hero && (hero.battle || (ended && !practiceOpen)))}
        lockCombat={Boolean(hero?.battle)}
        onBack={
          !hero?.battle && ended && !practiceOpen ? () => setEnded(null) : null
        }
        className='jn-overlay-battle'
      >
        {hero && (hero.battle || (ended && !practiceOpen)) && (
          <BattleStage
            key={hero.battle?.token || 'ended'}
            hero={hero}
            busy={busy}
            fight={fight}
            ended={ended}
            error={error}
            onClear={clear}
            onFlee={() => act('flee', { battle_token: hero.battle.token })}
            onBack={() => setEnded(null)}
            onGo={(target) => {
              setEnded(null);
              go?.({ part: 'journey', ...target });
            }}
            onGoTown={() => {
              setEnded(null);
              setSubSheet(null);
              setSelected('c1_town');
              setNodeSheetOpen(true);
            }}
            onPractice={() => {
              setPracticeSource('defeat');
              setPracticeOpen(true);
            }}
            onReturnStage={handleReturnToStage}
          />
        )}
      </PhoneOverlay>

      <PhoneSheet
        open={Boolean(hero && practiceOpen && !hero.battle && !story)}
        title={t('试剑台')}
        sheetId='journey-practice'
        fullHeight
        onClose={handlePracticeBack}
      >
        {hero && practiceOpen && (
          <DoufaPractice
            hero={hero}
            act={act}
            busy={busy}
            initialBuild={
              practiceSource === 'workbench' ? workbenchTrial?.build : null
            }
            compact
            notice={
              practiceSource === 'defeat' || practiceSource === 'first-fight'
                ? t('练习不影响正式进度')
                : ''
            }
            onBackToStage={
              practiceSource === 'defeat' && ended?.returnTarget
                ? () => handleReturnToStage(ended.returnTarget)
                : undefined
            }
          />
        )}
      </PhoneSheet>
    </WendaoLayout>
  );
};

// 历练要用秘境的功法、法宝文案与宗门的资源、境界文案。
const Journey = () => (
  <DungeonTextProvider>
    <SectTextProvider>
      <JourneyPage />
    </SectTextProvider>
  </DungeonTextProvider>
);

export default Journey;
