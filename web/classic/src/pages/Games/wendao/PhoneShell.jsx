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
import { Button, ConfigProvider, Spin } from '@douyinfe/semi-ui';
import LocaleContext from '@douyinfe/semi-ui/lib/es/locale/context';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Coins,
  Compass,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gamePostOnce } from '../common/api';
import {
  AnimatedBalance,
  WinBanner,
  setCelebrateContainer,
} from '../common/effects';
import { playSound } from '../common/sound';
import { DungeonTextProvider, useDungeonText } from '../dungeon/parts';
import { formatAmount, formatLeft } from '../sect/format';
import { SectTextProvider, useSectText } from '../sect/parts';
import {
  PILLS,
  RARES,
  RESOURCES,
  getPillText,
  getRareText,
  getRealmNames,
  getResourceNames,
} from '../sect/text';
import Agenda, { getGuideText, goalText } from './Agenda';
import {
  ReturnReport,
  agendaTarget,
  selectSummitRecommendation,
} from './AgendaReport';
import BottomDock from './BottomDock';
import CodexPanel from './CodexPanel';
import NewbieTrack from './NewbieTrack';
import RankingsPanel from './RankingsPanel';
import RoadPanel from './RoadPanel';
import PhoneSheet from './Sheet';
import TopHud from './TopHud';
import { REGION_IDS, getRegionText } from './duel/text';
import HeroCard from './journey/HeroCard';
import { heroEventLines } from './journey/lines';
import { getChapterText, getKeyText, getNodeText } from './journey/text';
import { useWendaoState, useWendaoNow } from './store';

const MOTION_LITE_KEY = 'wendao-motion-lite';
const HERO_SHEET_ID = 'hero';
const BAG_SHEET_ID = 'bag';
const AGENDA_SHEET_ID = 'agenda';
const ROAD_SHEET_ID = 'road';
const CODEX_SHEET_ID = 'codex';
const RETURN_SHEET_ID = 'return-report';
const TOAST_ARIA_LIVE = 'polite';

const isTravelViewEnvelope = (val) =>
  Boolean(
    val &&
    typeof val === 'object' &&
    ('active' in val ||
      Array.isArray(val.available) ||
      Array.isArray(val.rates)),
  );

const isMeditationViewEnvelope = (val) =>
  Boolean(
    val &&
    typeof val === 'object' &&
    ('active' in val ||
      Array.isArray(val.available) ||
      Array.isArray(val.bonuses) ||
      Array.isArray(val.rates)),
  );

const hasActiveSessionFields = (val) =>
  Boolean(
    val &&
    typeof val === 'object' &&
    (val.token != null ||
      val.started != null ||
      val.started_at != null ||
      val.at != null ||
      val.elapsed != null ||
      val.bonus_pct != null ||
      val.region != null),
  );

const PORTAL_CLAMP_PAD = 8;

// 将 Semi UI 挂载在 .wd-phone-portals 内的悬浮层水平约束在手机壳内，防止居中 Tooltip 在边缘被裁切。
export function clampPortalPopups(portalEl, pad = PORTAL_CLAMP_PAD) {
  if (
    !portalEl ||
    typeof portalEl.getBoundingClientRect !== 'function' ||
    typeof portalEl.querySelectorAll !== 'function'
  ) {
    return;
  }
  const nodes = portalEl.querySelectorAll('.semi-portal-inner');
  if (!nodes.length) return;
  const portalRect = portalEl.getBoundingClientRect();
  if (!portalRect || portalRect.width <= 0) return;

  const minLeft = portalRect.left + pad;
  const maxRight = portalRect.right - pad;
  // 先统一清理旧偏移，再批量读取位置，最后写入，避免每个弹层各触发一次布局。
  const shifts = [];
  for (const inner of nodes) {
    if (
      !inner ||
      !inner.style ||
      typeof inner.getBoundingClientRect !== 'function'
    ) {
      continue;
    }
    if (inner.dataset?.wdClampX) {
      inner.style.marginLeft = '';
      delete inner.dataset.wdClampX;
    }
    shifts.push({ inner, shift: 0 });
  }
  for (const item of shifts) {
    const rect = item.inner.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;

    let shift = 0;
    if (rect.right > maxRight) {
      shift = Math.floor(maxRight - rect.right);
    }
    if (rect.left + shift < minLeft) {
      shift = Math.ceil(minLeft - rect.left);
    }
    item.shift = shift;
  }
  for (const { inner, shift } of shifts) {
    if (shift !== 0) {
      inner.style.marginLeft = `${shift}px`;
      if (inner.dataset) inner.dataset.wdClampX = String(shift);
    }
  }
}

export const resolveActiveTravel = (hero, worldState) => {
  const raw = worldState?.travel;
  if (isTravelViewEnvelope(raw)) {
    return raw.active && hasActiveSessionFields(raw.active) ? raw.active : null;
  }
  if (hero?.travel && hasActiveSessionFields(hero.travel)) {
    return hero.travel;
  }
  if (!raw || typeof raw !== 'object') return null;
  return hasActiveSessionFields(raw) ? raw : null;
};

export const resolveActiveMeditation = (hero, worldState) => {
  const raw = worldState?.meditation;
  if (isMeditationViewEnvelope(raw)) {
    return raw.active && hasActiveSessionFields(raw.active) ? raw.active : null;
  }
  if (hero?.meditation && hasActiveSessionFields(hero.meditation)) {
    return hero.meditation;
  }
  if (!raw || typeof raw !== 'object') return null;
  return hasActiveSessionFields(raw) ? raw : null;
};

const TravelElapsed = ({ travel }) => {
  const { t } = useTranslation();
  const elapsedSec = useWendaoNow((now) => {
    const started = Number(
      travel.started ?? travel.started_at ?? travel.at ?? 0,
    );
    const baseElapsed = Number.isFinite(Number(travel.elapsed))
      ? Math.max(0, Number(travel.elapsed))
      : 0;
    const safeNow = Number.isFinite(Number(now)) ? Number(now) : 0;
    const rawElapsed =
      Number.isFinite(started) && started > 0 && safeNow > 0
        ? Math.max(baseElapsed, safeNow - started)
        : baseElapsed;
    const capSeconds = Number.isFinite(Number(travel.cap_seconds))
      ? Math.max(0, Number(travel.cap_seconds))
      : 0;
    return capSeconds > 0 ? Math.min(capSeconds, rawElapsed) : rawElapsed;
  });
  if (!elapsedSec) return null;
  return (
    <span className='wd-context-meta na-tabular-nums'>
      {formatLeft(elapsedSec, t)}
    </span>
  );
};

// 顶部紧贴 HUD 的可折叠单行动态条：优先展示未完战斗、游历、灵脉打坐，否则展示当前主目标，一键直达。
export const ContextStrip = () => {
  const { heroState, worldState, agenda, go } = useWendaoState();
  return (
    <ActivityStrip
      hero={heroState?.hero}
      worldState={worldState}
      agenda={agenda}
      go={go}
    />
  );
};

const ActivityStrip = React.memo(function ActivityStrip({
  hero,
  worldState,
  agenda,
  go,
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);

  const agendaText = useMemo(
    () => ({
      chapters: getChapterText(t),
      nodes: getNodeText(t),
      keys: getKeyText(t),
      realms: getRealmNames(t),
      guide: getGuideText(t),
      resources: getResourceNames(t),
      regions: getRegionText(t),
    }),
    [t],
  );

  const activeDuel = worldState?.duelBook?.active || null;
  const travel = resolveActiveTravel(hero, worldState);
  const meditation = resolveActiveMeditation(hero, worldState);

  let item = null;
  if (hero?.battle) {
    item = {
      urgent: true,
      Icon: Swords,
      text: t('有一场仗还没打完'),
      target: { part: 'journey' },
    };
  } else if (activeDuel) {
    item = {
      urgent: true,
      Icon: Swords,
      text: t('有一场斗法契约尚未结束'),
      target:
        activeDuel.kind === 'bounty'
          ? { part: 'world', view: 'bounties' }
          : { part: 'sect', tab: 'overview' },
    };
  } else if (worldState?.riftActive) {
    item = {
      urgent: true,
      Icon: Sparkles,
      text: t('九幽秘境探索中'),
      target: { part: 'abyss' },
    };
  } else if (travel) {
    const region =
      agendaText.regions[REGION_IDS[travel.region ?? 0]]?.name || '';
    item = {
      urgent: false,
      Icon: Compass,
      text: t('正在{{region}}游历，结束后领取收获', { region }),
      travel,
      target: { part: 'world', region: travel.region ?? 0, view: 'travel' },
    };
  } else if (meditation) {
    const regionIdx = meditation.region ?? 0;
    const region = agendaText.regions[REGION_IDS[regionIdx]]?.name || '';
    const bonusPct =
      meditation.bonus_pct ?? worldState?.meditation?.bonuses?.[regionIdx];
    item = {
      urgent: false,
      Icon: Sparkles,
      text: t('正在{{region}}灵脉打坐，离座后继续历练', { region }),
      meta: bonusPct > 0 ? `+${bonusPct}%` : '',
      target: {
        part: 'world',
        region: regionIdx,
        view: 'meditation',
      },
    };
  }

  // 战斗、游历与打坐保留原入口，其余时间新手引导与普通目标只显示一个。
  const hasActivity = Boolean(item);
  if (!hasActivity && agenda?.goal?.key === 'summit') {
    const summitRec = selectSummitRecommendation({
      agenda,
      hero,
      worldState,
      t,
      text: agendaText,
    });
    if (summitRec) {
      item = {
        urgent: Boolean(summitRec.primary.urgent),
        Icon: Compass,
        text: t('{{title}} · {{next}}', {
          title: summitRec.title,
          next: summitRec.primary.label,
        }),
        target: summitRec.primary.target,
      };
    }
  } else if (!hasActivity && agenda?.goal) {
    const text = goalText(agenda.goal, t, agendaText);
    if (text) {
      item = {
        urgent: false,
        Icon: Compass,
        text,
        target: agendaTarget(agenda.goal),
      };
    }
  }

  const Icon = item?.Icon;
  const strip = item && (
    <div
      className={`wd-context-strip${item.urgent ? ' is-urgent' : ''}${collapsed ? ' is-collapsed' : ''}`}
      data-testid='wendao-context-strip'
    >
      {!collapsed && (
        <button
          type='button'
          className='wd-context-action'
          onClick={() => go(item.target)}
        >
          <Icon size={13} className='wd-context-icon' aria-hidden />
          <span className='wd-context-text'>{item.text}</span>
          {item.travel && <TravelElapsed travel={item.travel} />}
          {item.meta && (
            <span className='wd-context-meta na-tabular-nums'>{item.meta}</span>
          )}
          <ChevronRight size={13} className='wd-context-go' aria-hidden />
        </button>
      )}
      <button
        type='button'
        className='wd-context-toggle'
        aria-expanded={!collapsed}
        aria-label={collapsed ? t('展开') : t('收起')}
        onClick={() => setCollapsed((prev) => !prev)}
      >
        {collapsed ? (
          <ChevronDown size={13} aria-hidden />
        ) : (
          <ChevronUp size={13} aria-hidden />
        )}
      </button>
    </div>
  );
  return (
    <NewbieTrack track={agenda?.newbie_track} go={go} paused={hasActivity}>
      {strip}
    </NewbieTrack>
  );
});

// 顶栏头像点开的快速角色抽屉：复用完整 HeroCard，支持实时修为、服丹与突破，并立即回写统一 Store。
const QuickHeroContent = ({ onClose, wardApi }) => {
  const { t } = useTranslation();
  const text = useDungeonText();
  const sectText = useSectText();
  const {
    info,
    heroState,
    sectState,
    patchState,
    syncTravelHero,
    refreshAgenda,
    go,
    notify,
    triggerCelebrate,
  } = useWendaoState();
  const now = useWendaoNow();
  const journeyInfo = useMemo(
    () => (info ? { ...info, ...info.journey } : null),
    [info],
  );
  const [busy, setBusy] = useState(false);
  const [breakCeremony, setBreakCeremony] = useState(false);
  const busyRef = useRef(false);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  useEffect(() => {
    if (!heroState?.loaded && !heroState?.loading && !heroState?.error) {
      syncTravelHero?.();
    }
  }, [heroState?.loaded, heroState?.loading, heroState?.error, syncTravelHero]);

  const hero = heroState?.hero || null;

  const act = useCallback(
    async (action, fields = {}) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      try {
        const response = await gamePostOnce(
          '/api/game/wendao/hero/action',
          { action, ...fields },
          t,
        );
        if (!response.data) {
          playSound('error');
          if (response.network || action.startsWith('tribulation_')) {
            await syncTravelHero?.();
          }
          if (response.error) notify?.(response.error, 'error');
          return null;
        }
        const data = response.data;
        patchState(data);
        if (data.replayed) {
          notify?.(t('网络刚才断了一下，这一步上次已经做完了'), 'info');
        }
        refreshAgenda();
        if (data.events?.length) {
          const summary = heroEventLines(data.events, t, text, sectText);
          const msg = [...summary.lines, ...summary.gains].join(' · ');
          if (msg) notify?.(msg, 'success');
          if (data.events.some((ev) => ev.k === 'hero_realm')) {
            setBreakCeremony(true);
            clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => setBreakCeremony(false), 1600);
            triggerCelebrate?.(1);
          } else if (
            data.events.some(
              (ev) => ev.k === 'hero_break_fail' || ev.k === 'tribulation_fail',
            )
          ) {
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
      refreshAgenda,
      sectText,
      syncTravelHero,
      t,
      text,
      triggerCelebrate,
    ],
  );

  if (!hero && !heroState?.loaded && !heroState?.error) {
    return (
      <div className='wd-quick-empty'>
        <Spin spinning />
      </div>
    );
  }

  if (!hero && !heroState?.loaded && heroState?.error) {
    return (
      <div className='wd-quick-empty'>
        <p role='alert'>{heroState.error}</p>
        <Button onClick={() => syncTravelHero?.()}>{t('重试')}</Button>
      </div>
    );
  }

  if (!hero) {
    return (
      <div className='wd-quick-empty'>
        <p>{t('选一条道途，开始历练')}</p>
        <Button
          theme='solid'
          onClick={() => {
            onClose();
            go({ part: 'journey' });
          }}
        >
          {t('踏入仙途')}
        </Button>
      </div>
    );
  }

  const syncedAt = Number.isFinite(
    Number(hero.now || heroState?.syncedAt || now),
  )
    ? Number(hero.now || heroState?.syncedAt || now)
    : 0;
  const safeNow = Number.isFinite(Number(now)) ? Number(now) : 0;
  const elapsed = hero.travel ? 0 : Math.max(0, safeNow - syncedAt);

  return (
    <HeroCard
      hero={hero}
      info={journeyInfo}
      pills={heroState?.pills ?? sectState?.sect?.pills}
      stone={heroState?.res?.stone ?? sectState?.sect?.res?.stone}
      wardApi={wardApi}
      onWardRefresh={syncTravelHero}
      onTribulation={act}
      onGo={go}
      elapsed={elapsed}
      now={now}
      busy={busy}
      breakCeremony={breakCeremony}
      onBreak={(usePill) => act('breakthrough', { use_pill: usePill })}
      onQi={(item) => act('qi', { item })}
      onJumpNode={(nodeId) => {
        onClose();
        go({ part: 'journey', tab: 'map', node: nodeId });
      }}
      onJumpCultivate={() => {
        onClose();
        go({ part: 'cave', view: 'rooms' });
      }}
    />
  );
};

// 顶栏资源胶囊点开的储物袋速览抽屉：游戏币余额、库房四资源、丹药、灵药、机缘与快捷跳转。
const QuickBagContent = ({ onClose }) => {
  const { t } = useTranslation();
  const { balance, symbol, heroState, sectState, go } = useWendaoState();

  const resNames = useMemo(() => getResourceNames(t), [t]);
  const pillText = useMemo(() => getPillText(t), [t]);
  const rareNames = useMemo(() => getRareText(t), [t]);
  const keyText = useMemo(() => getKeyText(t), [t]);

  const res = heroState?.res ?? sectState?.sect?.res ?? {};
  const pills = heroState?.pills ?? sectState?.sect?.pills ?? {};
  const rare = heroState?.rare ?? sectState?.sect?.rare ?? {};
  const keys = heroState?.hero?.keys || {};
  const ownedKeys = Object.entries(keys).filter(([, count]) => count > 0);

  const jump = (target) => {
    onClose();
    go(target);
  };

  return (
    <div className='wd-bag-sheet'>
      <div className='wd-bag-coin-card'>
        <span className='wd-bag-coin-label'>
          <Coins size={15} aria-hidden />
          <span>{t('游戏币余额')}</span>
        </span>
        <span className='wd-bag-coin-value na-tabular-nums'>
          <AnimatedBalance value={balance} />
          {symbol && <small>{symbol}</small>}
        </span>
      </div>

      <div className='wd-bag-res-grid'>
        {RESOURCES.map((key) => (
          <div key={key} className='wd-bag-res-item'>
            <span>{resNames[key]}</span>
            <strong className='na-tabular-nums'>
              {formatAmount(res?.[key] || 0)}
            </strong>
          </div>
        ))}
      </div>

      <div className='wd-bag-section'>
        <h4 className='wd-bag-heading'>{t('丹房')}</h4>
        <div className='wd-bag-chips'>
          {PILLS.map((key) => (
            <span key={key} className='wd-bag-chip na-tabular-nums'>
              <span>{pillText[key]?.name || key}</span>
              <strong>{pills?.[key] || 0}</strong>
            </span>
          ))}
        </div>
      </div>

      <div className='wd-bag-section'>
        <div className='wd-bag-chips'>
          {RARES.map((key) => (
            <span key={key} className='wd-bag-chip na-tabular-nums'>
              <span>{rareNames[key] || key}</span>
              <strong>{rare?.[key] || 0}</strong>
            </span>
          ))}
        </div>
      </div>

      <div className='wd-bag-section'>
        <h4 className='wd-bag-heading'>{t('机缘')}</h4>
        {ownedKeys.length > 0 ? (
          <div className='wd-bag-chips'>
            {ownedKeys.map(([key, count]) => (
              <span key={key} className='wd-bag-chip na-tabular-nums'>
                <span>{keyText[key]?.name || key}</span>
                <strong>{count}</strong>
              </span>
            ))}
          </div>
        ) : (
          <p className='wd-bag-empty'>{t('暂无')}</p>
        )}
      </div>

      <div className='wd-bag-jumps'>
        <Button
          size='small'
          onClick={() => jump({ part: 'journey', tab: 'gear' })}
        >
          {t('法宝与行囊')}
        </Button>
        <Button
          size='small'
          onClick={() => jump({ part: 'cave', view: 'furnace' })}
        >
          {t('洞府')}
        </Button>
        <Button
          size='small'
          onClick={() => jump({ part: 'sect', tab: 'shop' })}
        >
          {t('商店')}
        </Button>
      </div>
    </div>
  );
};

export const WendaoPhoneShell = React.memo(function WendaoPhoneShell({
  portalRef,
  toasts = [],
  onDismissToast,
  wardApi,
  showChrome = true,
  children,
}) {
  const { t } = useTranslation();
  const outerLocale = useContext(LocaleContext);
  const [motionQuery] = useState(() =>
    globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)'),
  );
  const [reducedMotion, setReducedMotion] = useState(!!motionQuery?.matches);
  const [lite, setLite] = useState(() => {
    try {
      return globalThis.localStorage?.getItem(MOTION_LITE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!motionQuery) return;
    const sync = () => setReducedMotion(motionQuery.matches);
    sync();
    if (motionQuery.addEventListener) {
      motionQuery.addEventListener('change', sync);
      return () => motionQuery.removeEventListener?.('change', sync);
    }
    motionQuery.addListener?.(sync);
    return () => motionQuery.removeListener?.(sync);
  }, [motionQuery]);

  const motionLite = reducedMotion || lite;
  const toggleMotion = useCallback(() => {
    setLite(!lite);
    try {
      globalThis.localStorage?.setItem(MOTION_LITE_KEY, String(!lite));
    } catch {
      // 禁用存储时仍保留本次会话的选择。
    }
  }, [lite]);

  const {
    symbol,
    agenda,
    agendaError,
    loadAgenda,
    unseenReturn,
    ackReturn,
    activeSheet,
    closeSheet,
    go,
    combatLock,
    immersiveNode,
    portalContainer,
  } = useWendaoState();

  const agendaText = useMemo(
    () => ({
      chapters: getChapterText(t),
      nodes: getNodeText(t),
      keys: getKeyText(t),
      realms: getRealmNames(t),
      guide: getGuideText(t),
      resources: getResourceNames(t),
      regions: getRegionText(t),
    }),
    [t],
  );

  const internalPortalRef = useRef(null);
  const clampingRef = useRef(false);
  const [portalEl, setPortalEl] = useState(null);
  const setPortalNode = useCallback(
    (node) => {
      internalPortalRef.current = node;
      if (typeof portalRef === 'function') {
        portalRef(node);
      } else if (portalRef && typeof portalRef === 'object') {
        portalRef.current = node;
      }
      setPortalEl((prev) => (prev === node ? prev : node));
    },
    [portalRef],
  );

  // 将所有 celebrate() 彩带(含公共 playSkillFeedback)自动限制在手机壳内，离开问道页面时恢复默认。
  useEffect(() => setCelebrateContainer(portalContainer), [portalContainer]);

  // 监听 .wd-phone-portals 内 Semi 悬浮层的挂载与定位更新，水平约束在手机壳左右边距内。
  useEffect(() => {
    if (
      !portalEl ||
      typeof MutationObserver === 'undefined' ||
      (typeof Node !== 'undefined' && !(portalEl instanceof Node))
    ) {
      return undefined;
    }
    let rafId = 0;
    let observer = null;
    const runClamp = () => {
      rafId = 0;
      clampingRef.current = true;
      try {
        clampPortalPopups(portalEl);
        observer?.takeRecords?.();
      } finally {
        clampingRef.current = false;
      }
    };
    const scheduleClamp = () => {
      if (clampingRef.current || rafId) return;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(runClamp);
      } else {
        runClamp();
      }
    };
    try {
      observer = new MutationObserver(() => {
        scheduleClamp();
      });
      observer.observe(portalEl, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class'],
      });
    } catch {
      return undefined;
    }
    scheduleClamp();
    return () => {
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      observer?.disconnect();
    };
  }, [portalEl]);

  const getPopupContainer = useCallback(
    () =>
      internalPortalRef.current ||
      portalRef?.current ||
      (typeof document !== 'undefined' ? document.body : null),
    [portalRef],
  );

  // .wd-phone-portals 采用绝对定位(z-index: 60)并置于 DOM 最前，确保其 ref 先于 {children} 内首帧 <PhoneSheet open> 挂接。
  const shellInterior = (
    <>
      <div
        ref={setPortalNode}
        className='wd-phone-portals'
        data-testid='wendao-phone-portals'
      >
        {immersiveNode && (
          <div
            className='wd-immersive-overlay'
            data-testid='wendao-immersive-overlay'
          >
            {immersiveNode}
          </div>
        )}
        {typeof document !== 'undefined' && (
          <WinBanner symbol={symbol} contained />
        )}
        {toasts.length > 0 && (
          <div
            className='wd-toast-stack'
            role='status'
            aria-live={TOAST_ARIA_LIVE}
          >
            {toasts.map((item) => (
              <button
                key={item.id}
                type='button'
                className={`wd-toast-pill is-${item.type || 'info'}`}
                onClick={() => onDismissToast?.(item.id)}
              >
                {item.message}
              </button>
            ))}
          </div>
        )}
      </div>

      <TopHud
        minimal={!showChrome}
        motionLite={motionLite}
        reducedMotion={reducedMotion}
        onToggleMotion={toggleMotion}
      />
      {showChrome && <ContextStrip />}
      {children}
      {showChrome && <BottomDock />}

      {showChrome && (
        <>
          <PhoneSheet
            open={activeSheet?.id === HERO_SHEET_ID}
            title={t('角色')}
            sheetId={HERO_SHEET_ID}
            onClose={closeSheet}
          >
            <DungeonTextProvider>
              <SectTextProvider>
                <QuickHeroContent onClose={closeSheet} wardApi={wardApi} />
              </SectTextProvider>
            </DungeonTextProvider>
          </PhoneSheet>

          <PhoneSheet
            open={activeSheet?.id === BAG_SHEET_ID}
            title={t('储物袋')}
            sheetId={BAG_SHEET_ID}
            onClose={closeSheet}
          >
            <QuickBagContent onClose={closeSheet} />
          </PhoneSheet>

          <PhoneSheet
            open={activeSheet?.id === AGENDA_SHEET_ID}
            title={t('待办')}
            sheetId={AGENDA_SHEET_ID}
            fullHeight
            onClose={closeSheet}
          >
            <div className='wd-agenda-sheet-body'>
              {agendaError && (
                <div className='wd-sheet-error' role='alert'>
                  <span>{agendaError}</span>
                  <Button
                    size='small'
                    onClick={() => loadAgenda({ syncHud: true })}
                  >
                    {t('重试')}
                  </Button>
                </div>
              )}
              <Agenda
                agenda={agenda}
                onGo={go}
                hideReturnReport
                defaultExpanded
              />
            </div>
          </PhoneSheet>

          <PhoneSheet
            open={activeSheet?.id === ROAD_SHEET_ID}
            title={t('问道路引')}
            sheetId={ROAD_SHEET_ID}
            fullHeight
            onClose={closeSheet}
          >
            <RoadPanel />
          </PhoneSheet>

          <PhoneSheet
            open={activeSheet?.id === CODEX_SHEET_ID}
            title={t('仙途图鉴')}
            sheetId={CODEX_SHEET_ID}
            fullHeight
            onClose={closeSheet}
          >
            <CodexPanel />
          </PhoneSheet>

          <RankingsPanel
            visible={activeSheet?.id === 'rankings'}
            onClose={closeSheet}
          />

          <PhoneSheet
            open={Boolean(unseenReturn) && !combatLock}
            title={t('收益')}
            sheetId={RETURN_SHEET_ID}
            zIndex={140}
            onClose={() => {
              if (unseenReturn?.id) ackReturn(unseenReturn.id);
            }}
          >
            {unseenReturn && (
              <ReturnReport
                report={unseenReturn}
                text={agendaText}
                t={t}
                onClose={() => ackReturn(unseenReturn.id)}
              />
            )}
          </PhoneSheet>
        </>
      )}
    </>
  );

  return (
    <div className='wd-phone-backdrop'>
      <div
        className={`wd-page wd-phone${showChrome ? ' has-chrome' : ''}`}
        data-testid='wendao-phone-shell'
        data-motion={motionLite ? 'lite' : 'standard'}
      >
        {ConfigProvider ? (
          <ConfigProvider
            locale={outerLocale}
            getPopupContainer={getPopupContainer}
          >
            {shellInterior}
          </ConfigProvider>
        ) : (
          shellInterior
        )}
      </div>
    </div>
  );
});

export default WendaoPhoneShell;
